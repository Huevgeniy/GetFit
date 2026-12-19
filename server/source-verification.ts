/**
 * Честная проверка источников ИИ через открытые научные API.
 *
 * Используются бесплатные PubMed E-utilities (NCBI) и CrossRef Works API —
 * без API-ключей. Каждый источник либо подтверждается реальной записью
 * (тогда ссылка канонизируется на PubMed / DOI), либо помечается
 * `verified: false`, а выдуманные или нерабочие URL / PMID / DOI снимаются.
 *
 * Модуль не зависит от Express и хранилища: его можно вызывать из
 * эндпоинтов проверки заметок и тестировать отдельно.
 */
import type { KnowledgeSource } from '../src/types.ts';

export interface VerifiedWork {
  provider: 'pubmed' | 'crossref';
  title: string;
  pmid?: string;
  doi?: string;
  year?: string;
  url: string;
}

type LookupResult =
  | { state: 'found'; work: VerifiedWork }
  | { state: 'not_found' }
  | { state: 'unavailable' };

interface CachedLookup {
  expiresAt: number;
  result: LookupResult;
}

const REQUEST_TIMEOUT_MS = 6500;
const NCBI_MIN_INTERVAL_MS = 360;
const HOST_BREAKER_MS = 30_000;
const RATE_LIMIT_BREAKER_MS = 10_000;
const FOUND_TTL_MS = 24 * 60 * 60 * 1000;
const NOT_FOUND_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 600;
const MAX_SOURCES_TO_VERIFY = 16;
const TITLE_SEARCH_MIN_DICE = 0.55;
const CROSSREF_USER_AGENT = 'GetFit/1.0 (source-verification)';

const lookupCache = new Map<string, CachedLookup>();
const pendingLookups = new Map<string, Promise<LookupResult>>();
const hostUnavailableUntil = new Map<string, number>();

/** Сброс кэша — полезен в тестах. */
export function clearSourceVerificationCache(): void {
  lookupCache.clear();
  pendingLookups.clear();
  hostUnavailableUntil.clear();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cacheGet(key: string): LookupResult | null {
  const entry = lookupCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    lookupCache.delete(key);
    return null;
  }
  return entry.result;
}

function cacheSet(key: string, result: LookupResult, ttlMs: number): void {
  if (result.state === 'unavailable') return;
  if (lookupCache.size >= CACHE_MAX_ENTRIES) {
    const now = Date.now();
    for (const [entryKey, entry] of lookupCache) {
      if (entry.expiresAt <= now || lookupCache.size >= CACHE_MAX_ENTRIES) lookupCache.delete(entryKey);
      if (lookupCache.size < CACHE_MAX_ENTRIES) break;
    }
  }
  lookupCache.set(key, { expiresAt: Date.now() + ttlMs, result });
}

async function cachedLookup(key: string, loader: () => Promise<LookupResult>): Promise<LookupResult> {
  const cached = cacheGet(key);
  if (cached) return cached;
  const pending = pendingLookups.get(key);
  if (pending) return pending;
  const promise = loader()
    .then((result) => {
      cacheSet(key, result, result.state === 'found' ? FOUND_TTL_MS : NOT_FOUND_TTL_MS);
      return result;
    })
    .catch((): LookupResult => ({ state: 'unavailable' }))
    .finally(() => {
      pendingLookups.delete(key);
    });
  pendingLookups.set(key, promise);
  return promise;
}

type FetchJsonResult = {
  ok: boolean;
  data?: any;
  unavailable?: boolean;
};

async function fetchJson(
  hostKey: string,
  url: string,
  headers: Record<string, string> = {},
): Promise<FetchJsonResult> {
  const blockedUntil = hostUnavailableUntil.get(hostKey) || 0;
  if (blockedUntil > Date.now()) return { ok: false, unavailable: true };
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', ...headers },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      if (res.status === 404 || res.status === 400) return { ok: false, unavailable: false };
      if (res.status === 429) {
        hostUnavailableUntil.set(hostKey, Date.now() + RATE_LIMIT_BREAKER_MS);
      }
      return { ok: false, unavailable: true };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch {
    hostUnavailableUntil.set(hostKey, Date.now() + HOST_BREAKER_MS);
    return { ok: false, unavailable: true };
  }
}

let ncbiTail: Promise<unknown> = Promise.resolve();
let ncbiLastCallAt = 0;

/** NCBI просит не чаще ~3 запросов/с без ключа — выдерживаем паузу. */
function ncbiJson(url: string): Promise<FetchJsonResult> {
  const task = async (): Promise<FetchJsonResult> => {
    const blockedUntil = hostUnavailableUntil.get('ncbi') || 0;
    if (blockedUntil > Date.now()) return { ok: false, unavailable: true };
    const wait = Math.max(0, ncbiLastCallAt + NCBI_MIN_INTERVAL_MS - Date.now());
    if (wait > 0) await sleep(wait);
    ncbiLastCallAt = Date.now();
    return fetchJson('ncbi', url);
  };
  const next = ncbiTail.then(task, task);
  ncbiTail = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/* ------------------------------------------------------------------ */
/* Нормализация идентификаторов и названий                             */
/* ------------------------------------------------------------------ */

export function normalizePmid(raw: unknown): string | undefined {
  const value = String(raw || '')
    .trim()
    .replace(/^pmid\s*[:#]?\s*/i, '');
  return /^\d{4,9}$/.test(value) ? value : undefined;
}

export function normalizeDoi(raw: unknown): string | undefined {
  let value = String(raw || '').trim();
  if (!value) return undefined;
  value = value.replace(/^doi\s*:\s*/i, '').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
  try {
    value = decodeURIComponent(value);
  } catch {
    // оставляем как есть, если процентная кодировка битая
  }
  value = value.replace(/[.,;)\]]+$/, '').trim();
  return /^10\.\d{4,9}\/\S{3,200}$/i.test(value) ? value.slice(0, 160) : undefined;
}

export function extractSourceIdentifiers(source: {
  url?: string;
  pmid?: string;
  doi?: string;
  title?: string;
}): { pmid?: string; doi?: string; url?: string } {
  let pmid = normalizePmid(source?.pmid);
  let doi = normalizeDoi(source?.doi);
  const rawUrl = String(source?.url || '').trim();
  const url = /^https?:\/\/[^\s]+$/i.test(rawUrl) ? rawUrl.slice(0, 500) : undefined;

  if (url) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      const path = decodeURIComponent(parsed.pathname);
      const isPubmedHost = /(^|\.)pubmed\.ncbi\.nlm\.nih\.gov$/.test(host);
      const isNcbiHost = /(^|\.)ncbi\.nlm\.nih\.gov$/.test(host);
      if (isPubmedHost || isNcbiHost) {
        const direct = path.match(/^\/(\d{4,9})\/?$/);
        const legacy = path.match(/\/pubmed\/(\d{4,9})(?:\/|$)/i);
        const queryPmid = parsed.searchParams.get('pmid') || parsed.searchParams.get('id');
        if (!pmid && direct) pmid = normalizePmid(direct[1]);
        if (!pmid && legacy) pmid = normalizePmid(legacy[1]);
        if (!pmid && queryPmid) pmid = normalizePmid(queryPmid);
      }
      if (!doi) {
        if (/(^|\.)(dx\.)?doi\.org$/.test(host)) {
          doi = normalizeDoi(path.replace(/^\/+/, ''));
        }
      }
      // DOI может встречаться в пути издательских ссылок (Springer, Wiley и т.п.).
      if (!doi) {
        const match = decodeURIComponent(url).match(/\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/i);
        if (match) doi = normalizeDoi(match[0]);
      }
    } catch {
      // некорректный URL просто не даёт идентификаторов
    }
  }

  if (!doi) {
    const fromTitle = String(source?.title || '').match(/\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/i);
    if (fromTitle) doi = normalizeDoi(fromTitle[0]);
  }

  return { pmid, doi, url };
}

const TITLE_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'among', 'after', 'before', 'during',
  'of', 'in', 'on', 'at', 'to', 'a', 'an', 'by', 'or', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'its',
  'и', 'в', 'во', 'на', 'с', 'со', 'по', 'для', 'от', 'из', 'к', 'ко', 'у', 'о', 'об', 'при', 'что', 'как',
  'это', 'его', 'ее', 'их', 'или', 'не', 'но', 'а', 'также',
]);

function titleTokens(title: string): string[] {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]+/gi, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3 && !TITLE_STOPWORDS.has(token));
}

function tokenSet(title: string): Set<string> {
  return new Set(titleTokens(title));
}

/** Dice-схожесть значимых слов двух названий (0..1). */
export function titleSimilarity(a: string, b: string): number {
  const left = tokenSet(a);
  const right = tokenSet(b);
  if (!left.size || !right.size) return 0;
  let overlap = 0;
  for (const token of left) if (right.has(token)) overlap += 1;
  return (2 * overlap) / (left.size + right.size);
}

function hasLatinLetters(text: string): boolean {
  return /[a-z]/i.test(String(text || ''));
}

/** Проверка, что название из ответа ИИ не противоречит найденной статье. */
function explicitIdTitleMatches(inputTitle: string, workTitle: string): boolean {
  if (!hasLatinLetters(inputTitle) || !hasLatinLetters(workTitle)) return true;
  const query = tokenSet(inputTitle);
  const candidate = tokenSet(workTitle);
  if (!query.size || !candidate.size) return true;
  let overlap = 0;
  for (const token of query) if (candidate.has(token)) overlap += 1;
  if (overlap / query.size >= 0.75) return true;
  return (2 * overlap) / (query.size + candidate.size) >= 0.3;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function cleanWorkTitle(raw: unknown): string {
  return decodeEntities(String(raw || ''))
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
}

function titleKey(title: string): string {
  return titleTokens(title).sort().join(' ').slice(0, 400);
}

/* ------------------------------------------------------------------ */
/* PubMed E-utilities                                                  */
/* ------------------------------------------------------------------ */

const NCBI_BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';

function pubmedWorkFromSummary(pmid: string, item: any): VerifiedWork | null {
  const title = cleanWorkTitle(item?.title);
  if (!title) return null;
  const articleIds = Array.isArray(item?.articleids) ? item.articleids : [];
  const doiEntry = articleIds.find(
    (entry: any) => String(entry?.idtype || '').toLowerCase() === 'doi' && entry?.value,
  );
  const doi = normalizeDoi(doiEntry?.value);
  const yearMatch = String(item?.pubdate || item?.sortpubdate || '').match(/(?:19|20)\d{2}/);
  return {
    provider: 'pubmed',
    title,
    pmid,
    doi,
    year: yearMatch ? yearMatch[0] : undefined,
    url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
  };
}

function lookupPubMedById(pmid: string): Promise<LookupResult> {
  return cachedLookup(`pubmed:id:${pmid}`, async () => {
    const url = `${NCBI_BASE}/esummary.fcgi?db=pubmed&id=${encodeURIComponent(pmid)}&retmode=json&tool=getfit`;
    const response = await ncbiJson(url);
    if (!response.ok) {
      return response.unavailable ? { state: 'unavailable' } : { state: 'not_found' };
    }
    const result = response.data?.result;
    const item = result?.[pmid] || (Array.isArray(result?.uids) ? result[result.uids[0]] : null);
    if (!item || item.error) return { state: 'not_found' };
    const work = pubmedWorkFromSummary(pmid, item);
    return work ? { state: 'found', work } : { state: 'not_found' };
  });
}

function lookupPubMedByTitle(title: string): Promise<LookupResult> {
  const key = `pubmed:title:${titleKey(title)}`;
  return cachedLookup(key, async () => {
    const cleaned = title.replace(/["[\]]/g, ' ').replace(/\s+/g, ' ').trim();
    const tokens = titleTokens(cleaned);
    if (tokens.length < 2) return { state: 'not_found' };

    const searchTerms = [cleaned.slice(0, 300), tokens.slice(0, 10).join(' ')].filter(
      (term, index, list) => term && list.indexOf(term) === index,
    );

    let searchUnavailable = false;
    let ids: string[] = [];
    for (const term of searchTerms) {
      const search = await ncbiJson(
        `${NCBI_BASE}/esearch.fcgi?db=pubmed&term=${encodeURIComponent(`${term}[Title]`)}&retmode=json&retmax=5&tool=getfit`,
      );
      if (!search.ok) {
        if (search.unavailable) searchUnavailable = true;
        continue;
      }
      const found = search.data?.esearchresult?.idlist;
      if (Array.isArray(found) && found.length) {
        ids = found.map((id: any) => String(id)).filter((id) => /^\d{4,9}$/.test(id));
        break;
      }
    }

    if (!ids.length) {
      return searchUnavailable ? { state: 'unavailable' } : { state: 'not_found' };
    }

    const summary = await ncbiJson(
      `${NCBI_BASE}/esummary.fcgi?db=pubmed&id=${ids.join(',')}&retmode=json&tool=getfit`,
    );
    if (!summary.ok) {
      return summary.unavailable ? { state: 'unavailable' } : { state: 'not_found' };
    }

    const results = summary.data?.result;
    let best: { work: VerifiedWork; score: number } | null = null;
    for (const id of ids) {
      const item = results?.[id];
      if (!item || item.error) continue;
      const work = pubmedWorkFromSummary(id, item);
      if (!work) continue;
      const score = titleSimilarity(title, work.title);
      if (score >= TITLE_SEARCH_MIN_DICE && (!best || score > best.score)) {
        best = { work, score };
      }
    }
    return best ? { state: 'found', work: best.work } : { state: 'not_found' };
  });
}

/* ------------------------------------------------------------------ */
/* CrossRef Works API                                                  */
/* ------------------------------------------------------------------ */

function crossrefWorkFromItem(item: any, fallbackDoi?: string): VerifiedWork | null {
  if (!item || typeof item !== 'object') return null;
  const rawTitle = Array.isArray(item.title) ? item.title[0] : item.title;
  const title = cleanWorkTitle(rawTitle);
  const doi = normalizeDoi(item.DOI) || normalizeDoi(fallbackDoi);
  if (!title || !doi) return null;
  const dateContainer =
    item['published-print'] || item['published-online'] || item.issued || item.created || null;
  const yearValue = Number(dateContainer?.['date-parts']?.[0]?.[0]);
  const year = Number.isFinite(yearValue) && yearValue > 1800 ? String(yearValue) : undefined;
  return {
    provider: 'crossref',
    title,
    doi,
    year,
    url: `https://doi.org/${doi}`,
  };
}

function lookupCrossRefByDoi(doi: string): Promise<LookupResult> {
  const key = `crossref:doi:${doi.toLowerCase()}`;
  return cachedLookup(key, async () => {
    const response = await fetchJson(
      'crossref',
      `https://api.crossref.org/works/${encodeURIComponent(doi)}`,
      { 'User-Agent': CROSSREF_USER_AGENT },
    );
    if (!response.ok) {
      return response.unavailable ? { state: 'unavailable' } : { state: 'not_found' };
    }
    const work = crossrefWorkFromItem(response.data?.message, doi);
    return work ? { state: 'found', work } : { state: 'not_found' };
  });
}

function lookupCrossRefByTitle(title: string): Promise<LookupResult> {
  const key = `crossref:title:${titleKey(title)}`;
  return cachedLookup(key, async () => {
    if (titleTokens(title).length < 2) return { state: 'not_found' };
    const response = await fetchJson(
      'crossref',
      `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(title.slice(0, 300))}&rows=5`,
      { 'User-Agent': CROSSREF_USER_AGENT },
    );
    if (!response.ok) {
      return response.unavailable ? { state: 'unavailable' } : { state: 'not_found' };
    }
    const items = Array.isArray(response.data?.message?.items) ? response.data.message.items : [];
    let best: { work: VerifiedWork; score: number } | null = null;
    for (const item of items) {
      const work = crossrefWorkFromItem(item);
      if (!work) continue;
      const score = titleSimilarity(title, work.title);
      if (score >= TITLE_SEARCH_MIN_DICE && (!best || score > best.score)) {
        best = { work, score };
      }
    }
    return best ? { state: 'found', work: best.work } : { state: 'not_found' };
  });
}

/* ------------------------------------------------------------------ */
/* Публичная проверка источников                                      */
/* ------------------------------------------------------------------ */

function acceptSource(
  source: KnowledgeSource,
  work: VerifiedWork,
  checkedAt: string,
  note: string,
): KnowledgeSource {
  return {
    ...source,
    title: String(source.title || '').trim() || work.title,
    url: work.url,
    pmid: work.pmid,
    doi: work.doi,
    year: String(source.year || '').trim() || work.year,
    evidenceLevel: source.evidenceLevel || 'unverified',
    verified: true,
    verifiedBy: work.provider,
    verifiedAt: checkedAt,
    verificationNote: note,
  };
}

function stripSource(source: KnowledgeSource, checkedAt: string, note: string): KnowledgeSource {
  const next: KnowledgeSource = {
    ...source,
    title: String(source.title || '').trim(),
    verified: false,
    verifiedBy: undefined,
    verifiedAt: checkedAt,
    verificationNote: note,
  };
  delete next.url;
  delete next.pmid;
  delete next.doi;
  return next;
}

/** Проверяет один источник: подтверждает по PubMed / CrossRef либо снимает ссылки. */
export async function verifyKnowledgeSource(source: KnowledgeSource): Promise<KnowledgeSource> {
  const checkedAt = new Date().toISOString();
  if (!source || typeof source !== 'object') {
    return {
      title: '',
      verified: false,
      verifiedAt: checkedAt,
      verificationNote: 'Некорректный источник — ссылка снята.',
    };
  }

  const title = String(source.title || '').trim();
  const { pmid, doi } = extractSourceIdentifiers(source);
  let sawUnavailable = false;
  let sawMismatch = false;

  const tryLookup = async (
    providerNote: string,
    explicitIdentifier: boolean,
    loader: () => Promise<LookupResult>,
  ): Promise<KnowledgeSource | null> => {
    const result = await loader();
    if (result.state === 'unavailable') {
      sawUnavailable = true;
      return null;
    }
    if (result.state !== 'found') return null;
    if (explicitIdentifier && !explicitIdTitleMatches(title, result.work.title)) {
      sawMismatch = true;
      return null;
    }
    return acceptSource(source, result.work, checkedAt, providerNote);
  };

  if (pmid) {
    const verified = await tryLookup('Подтверждено в PubMed', true, () => lookupPubMedById(pmid));
    if (verified) return verified;
  }

  if (doi) {
    const verified = await tryLookup('Подтверждено в CrossRef', true, () => lookupCrossRefByDoi(doi));
    if (verified) return verified;
  }

  if (title.length >= 8 && titleTokens(title).length >= 2) {
    const verifiedByTitle = await tryLookup('Найдено в PubMed по названию', false, () =>
      lookupPubMedByTitle(title),
    );
    if (verifiedByTitle) return verifiedByTitle;

    const verifiedByCrossref = await tryLookup('Найдено в CrossRef по названию', false, () =>
      lookupCrossRefByTitle(title),
    );
    if (verifiedByCrossref) return verifiedByCrossref;
  }

  if (sawUnavailable) {
    return stripSource(
      source,
      checkedAt,
      'Не удалось проверить источник: сервис PubMed / CrossRef временно недоступен.',
    );
  }
  if (sawMismatch) {
    return stripSource(source, checkedAt, 'PMID / DOI не совпадает с названием — ссылка снята.');
  }
  return stripSource(source, checkedAt, 'Не найдено подтверждение в PubMed / CrossRef — ссылка снята.');
}

/** Проверяет список источников одного ответа ИИ (с ограничением на объём). */
export async function verifyKnowledgeSources(
  sources: KnowledgeSource[] | undefined | null,
): Promise<KnowledgeSource[]> {
  if (!Array.isArray(sources) || !sources.length) return [];
  const checkedAt = new Date().toISOString();
  return Promise.all(
    sources.slice(0, 40).map((source, index) => {
      if (index >= MAX_SOURCES_TO_VERIFY) {
        return Promise.resolve(
          stripSource(source, checkedAt, 'Слишком много источников для проверки за один раз — ссылка снята.'),
        );
      }
      return verifyKnowledgeSource(source);
    }),
  );
}
