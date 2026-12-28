/**
 * Разбор свободного текста про спортивные результаты.
 *
 * Числа берутся только из текста пользователя или считаются детерминированно
 * (например, оценка 1ПМ по весу и повторам). Модуль общий для клиента и сервера.
 */
import type { RankLookupOptions } from '../data/ranksData';
import { SPORT_MOVEMENTS, findMovementByText } from '../data/ranksData';
import { localDayKeyFromValue } from './date';

export interface RankParsedFinding {
  movementId: string;
  movementName: string;
  value: number;
  unit: string;
  quote: string;
  date?: string;
  /** Число из текста (вес/повторы/время) до расчёта. */
  rawValue?: number;
  /** true, если value — детерминированный расчёт из чисел цитаты (например, 1ПМ). */
  calculated?: boolean;
  reps?: number;
  weightKg?: number;
  groupOptions?: RankLookupOptions;
  note?: string;
}

export interface RankTextAnalysis {
  findings: RankParsedFinding[];
  questions: string[];
  summary: string;
  provider: 'gemini' | 'groq' | 'deepseek' | 'heuristic' | 'local';
  fallback?: boolean;
  error?: string;
}

interface MovementPick {
  movementId: string;
  displayName: string;
  kind: 'weight' | 'reps' | 'time' | 'steps';
  unit: string;
  fixedWeight?: number;
  addedWeight?: number;
  groupOptions?: RankLookupOptions;
  /** Семейство движения для продолжения записи без повторения названия. */
  family: 'pullups' | 'dips' | 'run' | 'swim' | 'steps' | 'other';
  /** Для бега/плавания — дистанция из записи или контекста. */
  distanceM?: number;
  poolM?: number;
  ambiguousQuestion?: string;
  multirep?: boolean;
}

type MovementMention =
  | { type: 'pick'; pick: MovementPick }
  | { type: 'pullups' }
  | { type: 'dips' }
  | { type: 'run'; distanceM?: number; unsupportedMeters?: number }
  | { type: 'swim'; movementId?: string; distanceM?: number; poolM?: 25 | 50; unsupportedReason?: string }
  | { type: 'steps' };

const FORMULA_REPS = (weight: number, reps: number) => {
  if (weight <= 0) return 0;
  if (reps <= 1) return Math.round(weight * 10) / 10;
  return Math.round(weight * (1 + Math.min(reps, 15) / 30) * 10) / 10;
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function norm(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[–—−]/g, '-')
    .replace(/[«»"'`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function movementById(id: string) {
  return SPORT_MOVEMENTS.find((movement) => movement.id === id) || null;
}

/* ------------------------------------------------------------------ */
/* Числительные и числа                                                */
/* ------------------------------------------------------------------ */

const NUMBER_WORDS: Record<string, number> = {
  ноль: 0,
  один: 1,
  одна: 1,
  одно: 1,
  два: 2,
  две: 2,
  три: 3,
  четыре: 4,
  пять: 5,
  шесть: 6,
  семь: 7,
  восемь: 8,
  девять: 9,
  десять: 10,
  одиннадцать: 11,
  двенадцать: 12,
  тринадцать: 13,
  четырнадцать: 14,
  пятнадцать: 15,
  шестнадцать: 16,
  семнадцать: 17,
  восемнадцать: 18,
  девятнадцать: 19,
  двадцать: 20,
  тридцать: 30,
  сорок: 40,
  пятьдесят: 50,
  шестьдесят: 60,
  семьдесят: 70,
  восемьдесят: 80,
  девяносто: 90,
  сто: 100,
  двести: 200,
  триста: 300,
  четыреста: 400,
  пятьсот: 500,
  шестьсот: 600,
  семьсот: 700,
  восемьсот: 800,
  девятьсот: 900,
  тысяча: 1000,
  тысячи: 1000,
  тысяч: 1000,
  тыс: 1000,
};

function evaluateNumberWordGroup(words: number[]): number {
  let total = 0;
  let current = 0;
  for (const value of words) {
    if (value === 1000) {
      total += (current || 1) * 1000;
      current = 0;
    } else {
      current += value;
    }
  }
  return total + current;
}

/** Заменяет числительные слова («сто двадцать пять», «десять тысяч») цифрами. */
function replaceNumberWords(text: string): string {
  const tokens = text.match(/[а-яa-z]+|[^а-яa-z]+/gi) || [];
  const out: string[] = [];
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    const lower = token.toLowerCase();
    if (/^[а-яa-z]+$/i.test(token) && Object.prototype.hasOwnProperty.call(NUMBER_WORDS, lower)) {
      const numbers = [NUMBER_WORDS[lower]];
      let lastIndex = index;
      while (
        lastIndex + 2 < tokens.length &&
        /^\s+$/.test(tokens[lastIndex + 1]) &&
        /^[а-яa-z]+$/i.test(tokens[lastIndex + 2]) &&
        Object.prototype.hasOwnProperty.call(NUMBER_WORDS, tokens[lastIndex + 2].toLowerCase())
      ) {
        numbers.push(NUMBER_WORDS[tokens[lastIndex + 2].toLowerCase()]);
        lastIndex += 2;
      }
      out.push(String(evaluateNumberWordGroup(numbers)));
      index = lastIndex + 1;
      continue;
    }
    out.push(token);
    index += 1;
  }
  return out.join('');
}

function normalizeThousands(text: string): string {
  return text
    .replace(/(\d+(?:[.,]\d+)?)\s+1000(?![а-яa-z0-9])/gi, (_match, raw: string) => {
      const value = Number(raw.replace(',', '.'));
      return Number.isFinite(value) ? String(Math.round(value * 1000)) : raw;
    })
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:к|k)(?=\s*(?:шаг|шагов))/gi, (_match, raw: string) => {
      const value = Number(raw.replace(',', '.'));
      return Number.isFinite(value) ? String(Math.round(value * 1000)) : raw;
    })
    .replace(/(\d{1,3})(?:\s+(\d{3}))+(?![0-9])/g, (match) => match.replace(/\s+/g, ''));
}

function normalizeForParse(raw: string): string {
  const base = norm(raw)
    .replace(/^(?:а|и|но)\s+/i, '')
    .replace(/[–—−]/g, ' - ');
  return normalizeThousands(replaceNumberWords(base)).replace(/\s+/g, ' ').trim();
}

function isBodyweightOnly(rawPiece: string): boolean {
  const p = normalizeForParse(rawPiece);
  return /^(?:(?:мой|текущий|собственный)\s+)?вес(?:а|ом|у)?(?:\s+тела)?\s*[:=-]?\s*\d+(?:[.,]\d+)?\s*(?:кг|kg)?$/i.test(
    p,
  );
}

/* ------------------------------------------------------------------ */
/* Даты                                                                */
/* ------------------------------------------------------------------ */

const FULL_DATE_RE = /(?<![\d.,])(\d{1,2})[./](\d{1,2})[./](\d{2,4})(?![\d.,a-zа-я])/i;
const SHORT_DATE_RE = /(?<![\d.,])(\d{1,2})[./](\d{2})(?![\d.,a-zа-я])/i;
const ISO_DATE_RE = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/;

function formatDateParts(year: number, month: number, day: number): string | undefined {
  if (year < 1900 || year > 2200 || day < 1 || day > 31 || month < 1 || month > 12) return undefined;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return undefined;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split('-').map(Number);
  return formatDateParts(parts[0], parts[1], parts[2]) === value;
}

function findExplicitDateMatch(text: string, now: Date = new Date()): { raw: string; date: string } | null {
  const iso = text.match(ISO_DATE_RE);
  if (iso) {
    const date = formatDateParts(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (date) return { raw: iso[0], date };
  }
  const full = text.match(FULL_DATE_RE);
  if (full) {
    const yearRaw = Number(full[3]);
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    const date = formatDateParts(year, Number(full[2]), Number(full[1]));
    if (date) return { raw: full[0], date };
  }
  const short = text.match(SHORT_DATE_RE);
  if (short) {
    const date = formatDateParts(now.getFullYear(), Number(short[2]), Number(short[1]));
    if (date) return { raw: short[0], date };
  }
  return null;
}

function maskDates(text: string): string {
  let result = text.replace(ISO_DATE_RE, (m) => ' '.repeat(m.length));
  result = result.replace(FULL_DATE_RE, (m) => ' '.repeat(m.length));
  // Короткую дату без года маскируем только если она не является десятичной дробью.
  result = result.replace(SHORT_DATE_RE, (m) => ' '.repeat(m.length));
  return result;
}

function resolveDate(clause: string, now: Date): string | undefined {
  const text = norm(clause);
  const today = localDayKeyFromValue(now.toISOString()) || '';
  // Явная дата конкретнее относительной («вчера 26.12.2026» → 26.12.2026).
  const explicit = findExplicitDateMatch(text, now);
  if (explicit) return explicit.date;
  if (text.includes('позавчера')) {
    const date = new Date(now);
    date.setDate(date.getDate() - 2);
    return localDayKeyFromValue(date.toISOString()) || undefined;
  }
  if (text.includes('вчера')) {
    const date = new Date(now);
    date.setDate(date.getDate() - 1);
    return localDayKeyFromValue(date.toISOString()) || undefined;
  }
  if (text.includes('сегодня')) return today || undefined;
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Время                                                               */
/* ------------------------------------------------------------------ */

function parseTimeFromText(maskedText: string, allowBare = true): number | null {
  const text = maskedText;
  const clock = text.match(/(?<!\d)(\d{1,2}):(\d{2})(?::(\d{2}))?(?!\d)/);
  if (clock) {
    const seconds = clock[3]
      ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3])
      : Number(clock[1]) * 60 + Number(clock[2]);
    if (seconds > 0) return round1(seconds);
  }
  const unitRe = /(\d+(?:[.,]\d+)?)\s*(час[а-яёa-z]*|ч\.?|минут[а-яёa-z]*|мин\.?|секунд[а-яёa-z]*|сек\.?|с)(?![а-яa-z])/gi;
  const parts: number[] = [];
  let unitMatch: RegExpExecArray | null;
  while ((unitMatch = unitRe.exec(text))) {
    const raw = Number(unitMatch[1].replace(',', '.'));
    if (!Number.isFinite(raw) || raw <= 0) continue;
    const unit = unitMatch[2].toLowerCase();
    if (/^час|^ч/.test(unit)) parts.push(raw * 3600);
    else if (/^мин/.test(unit)) parts.push(raw * 60);
    else parts.push(raw);
  }
  if (parts.length > 0) return round1(parts.reduce((sum, value) => sum + value, 0));

  const afterZa = text.match(
    /(?<![а-яa-z])за\s+(\d+(?:[.,]\d+)?)(?!\s*(?:кг|kg|кило|раз[а-яёa-z]*|повт[а-яёa-z]*|км|м(?![а-яёa-z])|метр[а-яёa-z]*))/i,
  );
  if (afterZa) {
    const value = Number(afterZa[1].replace(',', '.'));
    if (Number.isFinite(value) && value > 0) return round1(value);
  }
  if (!allowBare) return null;

  const cleaned = text
    .replace(/\d+(?:[.,]\d+)?\s*(?:км|километр[а-яёa-z]*|м|метр[а-яёa-z]*)(?![а-яa-z])/gi, ' ')
    .replace(/сотк[а-яёa-z]*|стометровк[а-яёa-z]*/gi, ' ');
  const numeric = Array.from(cleaned.matchAll(/\d+(?:[.,]\d+)?(?!\s*(?:кг|kg|кило|раз[а-яёa-z]*|повт[а-яёa-z]*|км|м(?![а-яёa-z])|метр[а-яёa-z]*|мин[а-яёa-z]*|сек[а-яёa-z]*|час[а-яёa-z]*))/gi))
    .map((item) => Number(item[0].replace(',', '.')))
    .filter((value) => Number.isFinite(value) && value > 0);
  if (numeric.length === 0) return null;
  const decimal = numeric.find((value) => !Number.isInteger(value));
  return round1(decimal ?? numeric[numeric.length - 1]);
}

/* ------------------------------------------------------------------ */
/* Движения и метрики                                                  */
/* ------------------------------------------------------------------ */

function extractDistanceMeters(text: string): { meters: number; raw: string } | null {
  const km = text.match(/(\d+(?:[.,]\d+)?)\s*(?:км|километр[а-яёa-z]*)(?![а-яa-z])/i);
  if (km) {
    const value = Number(km[1].replace(',', '.'));
    if (Number.isFinite(value) && value > 0) {
      return { meters: Math.round(value * 1000), raw: km[0] };
    }
  }
  const m = text.match(/(?<!\d)(\d+(?:[.,]\d+)?)\s*(?:м|метр[а-яёa-z]*)(?![а-яa-z])/i);
  if (m) {
    const value = Number(m[1].replace(',', '.'));
    if (Number.isFinite(value) && value > 0) return { meters: Math.round(value), raw: m[0] };
  }
  if (/сотк|стометровк/.test(text)) {
    const raw = text.match(/сотк[а-яёa-z]*|стометровк[а-яёa-z]*/)?.[0] || 'сотка';
    return { meters: 100, raw };
  }
  return null;
}

const RUN_DISTANCE_MAP: Record<number, string> = {
  60: 'run_60m',
  100: 'run_100m',
  400: 'run_400m',
  1000: 'run_1000m',
  1500: 'run_1500m',
};

const SWIM_MAP: Record<string, string> = {
  '50:freestyle': 'swim_50m',
  '100:freestyle': 'swim_100m_freestyle',
  '200:freestyle': 'swim_200m_freestyle',
  '50:backstroke': 'swim_50m_backstroke',
  '50:breaststroke': 'swim_50m_breaststroke',
  '100:breaststroke': 'swim_100m_breaststroke',
  '50:butterfly': 'swim_50m_butterfly',
};

function pickPoolLength(text: string): 25 | 50 | undefined {
  const matched = text.match(/(?:бассейн[а-яёa-z]*|дорожк[а-яёa-z]*)\s*(?:длиной\s*)?(25|50)\s*м|(25|50)[\s-]*метр[а-яёa-z]*\s*бассейн/i);
  if (!matched) return undefined;
  const value = Number(matched[1] || matched[2]);
  return value === 25 || value === 50 ? value : undefined;
}

function pickAddedWeight(text: string): number | null | null {
  const match = text.match(
    /(?:\+\s*|(?:(?:с|со)\s+(?:доп\.?\s*)?вес(?:ом|а)?\s*\+?\s*)|(?:доп\.?\s*вес(?:ом|а)?\s*\+?\s*))(\d+(?:[.,]\d+)?)/i,
  );
  if (!match) return null;
  if (/(?:без|нет)\s+(?:доп\.?\s*)?веса|свой\s+вес/i.test(text)) return 0;
  const value = Number(match[1].replace(',', '.'));
  return Number.isFinite(value) && value >= 0 ? value : null;
}

interface StrengthMetrics {
  weight?: number;
  reps?: number;
  sets?: number;
  explicitReps?: boolean;
  explicitWeight?: boolean;
}

const WEIGHT_UNIT = '(?:кг|kg|килограмм[а-яёa-z]*|кило|кил)';
const REPS_WORD = '(?:раз[а-яёa-z]*|повт[а-яёa-z]*|повтор[а-яёa-z]*)';

function parseStrengthMetrics(maskedText: string): StrengthMetrics {
  const text = maskedText.replace(/\s+/g, ' ').trim();
  const metrics: StrengthMetrics = {};

  const setsPattern = text.match(/(\d+(?:[.,]\d+)?)\s+(\d{1,2})\s+по\s+(\d{1,2})(?![а-яёa-z0-9])/i);
  if (setsPattern) {
    metrics.weight = Number(setsPattern[1].replace(',', '.'));
    metrics.sets = Number(setsPattern[2]);
    metrics.reps = Number(setsPattern[3]);
    metrics.explicitReps = true;
    metrics.explicitWeight = true;
    return metrics;
  }

  const setsByReps = text.match(/(\d{1,2})\s*подход[а-яёa-z]*\s*(?:по|на)\s*(\d{1,3})(?![а-яёa-z0-9])/i);
  if (setsByReps) {
    metrics.sets = Number(setsByReps[1]);
    metrics.reps = Number(setsByReps[2]);
    metrics.explicitReps = true;
  }

  const weightKg = text.match(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${WEIGHT_UNIT}(?![а-яёa-z])`, 'i'));
  if (weightKg) {
    metrics.weight = Number(weightKg[1].replace(',', '.'));
    metrics.explicitWeight = true;
  }

  const weightByReps = text.match(
    /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:×|x|х|\*)\s*(\d{1,3})(?![\d.,])/i,
  );
  if (weightByReps) {
    let first = Number(weightByReps[1].replace(',', '.'));
    let second = Number(weightByReps[2]);
    if (first > 0 && first <= 30 && second > 40 && !weightKg) {
      const tmp = first;
      first = second;
      second = tmp;
    }
    if (metrics.weight === undefined) metrics.weight = first;
    if (metrics.reps === undefined) metrics.reps = second;
    metrics.explicitReps = true;
    metrics.explicitWeight = true;
  }

  const weightUnitByReps = text.match(
    new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${WEIGHT_UNIT}\\s*(?:×|x|х|\\*|на|по)\\s*(\\d{1,3})(?![а-яёa-z0-9])`, 'i'),
  );
  if (weightUnitByReps) {
    if (metrics.weight === undefined) metrics.weight = Number(weightUnitByReps[1].replace(',', '.'));
    if (metrics.reps === undefined) metrics.reps = Number(weightUnitByReps[2]);
    metrics.explicitReps = true;
    metrics.explicitWeight = true;
  }

  const repsByWeight = text.match(
    new RegExp(`(?<![\\d.,])(\\d{1,3})\\s*(?:×|x|х|\\*)\\s*(\\d+(?:[.,]\\d+)?)\\s*${WEIGHT_UNIT}`, 'i'),
  );
  if (repsByWeight) {
    metrics.weight = Number(repsByWeight[2].replace(',', '.'));
    metrics.reps = Number(repsByWeight[1]);
    metrics.explicitReps = true;
    metrics.explicitWeight = true;
  }

  const weightNaReps = text.match(
    new RegExp(
      `(?<![\\d.,])(\\d+(?:[.,]\\d+)?)\\s*${WEIGHT_UNIT}?\\s*(?:на|по)\\s+(\\d{1,3}|раз[а-яёa-z]*)(?![а-яёa-z0-9])`,
      'i',
    ),
  );
  if (weightNaReps) {
    if (metrics.weight === undefined) metrics.weight = Number(weightNaReps[1].replace(',', '.'));
    if (metrics.reps === undefined) {
      metrics.reps = /^раз/i.test(weightNaReps[2]) ? 1 : Number(weightNaReps[2]);
      metrics.explicitReps = true;
    }
    metrics.explicitWeight = true;
  }

  const repsWord = text.match(new RegExp(`(\\d+)\\s*${REPS_WORD}`, 'i'));
  if (repsWord) {
    const value = Number(repsWord[1]);
    if (Number.isFinite(value) && value > 0) {
      if (metrics.reps === undefined) metrics.reps = value;
      metrics.explicitReps = true;
    }
  }
  const naRaz = text.match(/(?<![а-яёa-z])на\s+раз(?![а-яёa-z])/i);
  if (naRaz && metrics.reps === undefined) {
    metrics.reps = 1;
    metrics.explicitReps = true;
  }
  if (metrics.reps === undefined) {
    const dashReps = text.match(
      new RegExp(`${WEIGHT_UNIT}\\s*-\\s*(\\d{1,3})(?![а-яёa-z0-9])`, 'i'),
    );
    if (dashReps) {
      metrics.reps = Number(dashReps[1]);
      metrics.explicitReps = true;
    }
  }

  if (metrics.weight === undefined) {
    const numberRe = /\d+(?:[.,]\d+)?/g;
    const candidates: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = numberRe.exec(text))) {
      const after = text.slice(match.index + match[0].length, match.index + match[0].length + 18);
      if (/^\s*(?:раз|повт|повтор|мин|сек|сек\.|час|шаг|км|м(?![а-яёa-z])|метр|подход)/i.test(after)) continue;
      const value = Number(match[0].replace(',', '.'));
      if (Number.isFinite(value) && value > 0) candidates.push(value);
    }
    if (candidates.length > 0) {
      metrics.weight = candidates[0];
      if (candidates.length >= 2 && metrics.reps === undefined) {
        const second = candidates[1];
        if (Number.isInteger(second) && second >= 1 && second <= 30) {
          metrics.reps = second;
          metrics.explicitReps = true;
        }
      }
    }
  }

  if (metrics.weight !== undefined && !Number.isFinite(metrics.weight)) {
    delete metrics.weight;
  }
  if (metrics.reps !== undefined && (!Number.isFinite(metrics.reps) || metrics.reps <= 0)) {
    delete metrics.reps;
  }
  return metrics;
}

function pickRepsFromText(maskedText: string, excludeNumbers: number[] = []): number | null {
  const text = maskedText.replace(/\s+/g, ' ').trim();
  const patterns = [
    new RegExp(`(?:на|по|x|х|×|\\*)\\s*(\\d{1,3})(?![\\d.,])`, 'i'),
    new RegExp(`(\\d{1,3})\\s*${REPS_WORD}`, 'i'),
    /(\d{1,3})\s*(?:×|x|х|\*)\s*\d+(?:[.,]\d+)?\s*(?:кг|kg|килограмм[а-яёa-z]*|кило|кил)/i,
    /(\d+(?:[.,]\d+)?)\s*(?:кг|kg|килограмм[а-яёa-z]*|кило|кил)\s*(?:×|x|х|\*)\s*(\d{1,3})/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const candidate = Number(match[match.length - 1]);
    if (Number.isFinite(candidate) && candidate > 0) return Math.round(candidate);
  }
  if (/(?<![а-яёa-z])на\s+раз(?![а-яёa-z])/i.test(text)) return 1;
  const numbers = Array.from(text.matchAll(/\d+(?:[.,]\d+)?/g))
    .map((item) => Number(item[0].replace(',', '.')))
    .filter((value) => Number.isFinite(value) && value > 0 && !excludeNumbers.some((ex) => Math.abs(ex - value) < 0.01));
  if (numbers.length === 1) return Math.round(numbers[0]);
  if (numbers.length > 1) return Math.round(Math.max(...numbers));
  return null;
}

function buildStrengthPick(
  movementId: string,
  kind: MovementPick['kind'],
  extra: Partial<MovementPick> = {},
): MovementPick | null {
  const movement = movementById(movementId);
  if (!movement) return null;
  return {
    movementId: movement.id,
    displayName: movement.name,
    kind,
    unit: movement.unit,
    family: 'other',
    ...extra,
  };
}

function detectMention(rawText: string): MovementMention | null {
  const text = rawText;

  // Плавание: стиль и дистанция важнее общего «плавание».
  if (/плава|проплыл|проплыла|плыл|плыла|плыву|поплыл|бассейн|заплыв|swim|крол|вольн|брасс|баттерфляй|дельфин|на\s+спине|спиной|backstroke/.test(text)) {
    const distance = extractDistanceMeters(text);
    let style: string | null = null;
    if (/брасс|breast/.test(text)) style = 'breaststroke';
    else if (/баттерфл|butterfly|дельфин/.test(text)) style = 'butterfly';
    else if (/на\s+спине|спиной|backstroke/.test(text)) style = 'backstroke';
    else if (/вольн|крол|freestyle/.test(text)) style = 'freestyle';
    if (!distance) return { type: 'swim', unsupportedReason: 'distance' };
    const key = `${distance.meters}:${style || 'freestyle'}`;
    const movement = movementById(SWIM_MAP[key] || '');
    if (!movement) {
      return { type: 'swim', distanceM: distance.meters, unsupportedReason: 'combination' };
    }
    return {
      type: 'swim',
      movementId: movement.id,
      distanceM: distance.meters,
      poolM: pickPoolLength(text),
    };
  }

  // Шаги / дневная активность.
  if (/(?<![а-яa-z])шаг|ходьб|прош[её]л|про[йи]ден/.test(text)) {
    return { type: 'steps' };
  }

  // Подтягивания и брусья: решаем вес/повторы позже по метрикам.
  if (/подтяг|подтян|турник|pull.?up/.test(text)) return { type: 'pullups' };
  if (/брус|dips|дожим|отжим[а-яёa-z]*\s+на\s+брус/.test(text)) return { type: 'dips' };

  // Бег: явные слова или дистанция + время.
  const runWord = /бег|пробеж|пробежал|пробежала|пробег|run|спринт|кросс|стадион|стометровк|сотк/.test(text);
  const distance = extractDistanceMeters(text);
  const timeSignal = /за\s+\d|секунд|сек\b|(?<![а-яa-z])с(?![а-яa-z])|:\d{2}|минут|час/.test(text);
  if (runWord || (distance && timeSignal)) {
    if (!distance) return { type: 'run' };
    if (!RUN_DISTANCE_MAP[distance.meters]) {
      return { type: 'run', distanceM: distance.meters, unsupportedMeters: distance.meters };
    }
    return { type: 'run', distanceM: distance.meters };
  }

  // Специальные силовые движения (многоповторный жим, бицепс, пауза).
  if (/русск.*(?<![а-яa-z])жим|(?<![а-яa-z])жим.*многоповтор|(?<![а-яa-z])жим\s+на\s+повторени|(?<![а-яa-z])жим\s+на\s+повтор/.test(text)) {
    const weight = parseStrengthMetrics(text).weight;
    const pick = buildStrengthPick('strongman_bench_multirep', 'reps', {
      fixedWeight: weight,
      groupOptions: weight ? { implementWeightKg: weight } : undefined,
    });
    if (pick) return { type: 'pick', pick };
  }
  if (/(?<![а-яa-z])жим/.test(text) && /пауз/.test(text)) {
    const pick = buildStrengthPick('strongman_bench_pause', 'weight');
    if (pick) return { type: 'pick', pick };
  }

  if (/бицепс|curl/.test(text) && /подъем|подъём|сгибан/.test(text)) {
    if (/экстрем/.test(text)) {
      const pick = buildStrengthPick('strongman_biceps_curl_extreme', 'weight');
      if (pick) return { type: 'pick', pick };
    }
    if (/многоповтор|на повтор|на максимум/i.test(text) && /штанга|штанг|гриф|вес/i.test(text)) {
      const implement = parseStrengthMetrics(text).weight;
      const allowed = [20, 30, 40];
      const matched = implement
        ? allowed.find((item) => Math.abs(item - implement) <= 2.5)
        : undefined;
      const pick = buildStrengthPick('strongman_biceps_curl_multirep', 'reps', {
        fixedWeight: matched || implement || undefined,
        groupOptions: matched
          ? { implementWeightKg: matched }
          : implement
            ? { implementWeightKg: implement }
            : undefined,
      });
      if (pick) return { type: 'pick', pick };
    }
    const pick = buildStrengthPick('strongman_biceps_curl_classic', 'weight');
    if (pick) return { type: 'pick', pick };
  }

  // Разговорные формы приседа («присел 120 кг на 5»).
  if (
    /(?<![а-яa-z])(?:присел|присела|присели|присяд|присест)/.test(text) &&
    !/гантел|смит|болгар|выпад|пистолет|фронталь/.test(text)
  ) {
    const pick = buildStrengthPick('wrpf_squat', 'weight');
    if (pick) return { type: 'pick', pick };
  }

  // Разговорная «тяга» без уточнения — становая тяга (WRPF), а не силовое многоборье.
  if (
    /(?<![а-яёa-z])тяга(?![а-яёa-z])/.test(text) &&
    !/становая|классическая|румынская|сумо|мертвая|дедлифт|deadlift|блок|пояс|наклон|вертикальн|горизонтальн|гантел|резин|канат|трос|тренажер/.test(
      text,
    )
  ) {
    const pick = buildStrengthPick('wrpf_deadlift', 'weight', {
      ambiguousQuestion:
        '«Тяга» распознана как становая тяга (WRPF). Если это силовое многоборье или ФПР — измените движение вручную.',
    });
    if (pick) return { type: 'pick', pick };
  }

  // Варианты, которых нет в справочнике: не подменяем их похожим движением.
  if (
    /фронтальн[а-яёa-z]*\s+присед|присед[а-яёa-z]*[^,;]{0,18}фронтальн|присед[а-яёa-z]*\s+с\s+гантел|(?<![а-яa-z])выпад|болгарск|пистолет|жим[а-яёa-z]*\s+(?:узк|в\s+смит|смит|гантел|из-за\s+головы|наклон)|отжимания\s+от\s+пола|брусья[а-яёa-z]*\s+обратн/i.test(
      text,
    )
  ) {
    return null;
  }

  const found = findMovementByText(text);
  if (found) {
    const kind: MovementPick['kind'] =
      found.valueKind === 'time'
        ? 'time'
        : found.valueKind === 'reps'
          ? 'reps'
          : found.valueKind === 'steps'
            ? 'steps'
            : 'weight';
    return {
      type: 'pick',
      pick: {
        movementId: found.id,
        displayName: found.name,
        kind,
        unit: found.unit,
        addedWeight: found.addedWeightKg,
        fixedWeight: found.addedWeightKg || found.implementWeightKg,
        family: found.id === 'daily_steps' ? 'steps' : 'other',
      },
    };
  }

  // Разговорное «жим» без уточнения: считаем жимом лёжа, но просим проверить вид.
  if (/(?<![а-яa-z])жим|пожал|пожму|выжал/.test(text)) {
    const excludedPress =
      /ногами|сидя|гантел|тренажер|блок|смит|из-за головы|узким|обратн|наклон|на плечи|над головой/.test(text);
    if (!excludedPress) {
      const pick = buildStrengthPick('wrpf_bench_press', 'weight', {
        ambiguousQuestion:
          'Уточните вид жима: результат распознан как жим лёжа. Если это был другой жим — измените движение вручную.',
      });
      if (pick) return { type: 'pick', pick };
    }
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* Разбор одного фрагмента                                             */
/* ------------------------------------------------------------------ */

interface ClauseContext {
  mention: MovementMention | null;
  lastPick: MovementPick | null;
}

function splitSentences(text: string): string[] {
  return String(text || '')
    .replace(/\r/g, '')
    .split(/\n+|(?<=[.!?])\s+|;\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function splitParts(sentence: string): string[] {
  const byComma = sentence
    .split(/,(?!\d)\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  const result: string[] = [];
  for (const part of byComma) {
    const pieces = part
      .split(/\s+(?:и|а)\s+/i)
      .map((item) => item.trim())
      .filter(Boolean);
    if (pieces.length > 1 && pieces.every((item) => /\d/.test(item))) {
      result.push(...pieces);
    } else {
      result.push(part);
    }
  }
  return result;
}

function isPureNumbersPiece(rawPiece: string): boolean {
  const p = normalizeForParse(rawPiece);
  return /^[\d\s,./-]+$/.test(p);
}

// Слова-связки и единицы, после которых фрагмент без названия упражнения
// продолжает предыдущее движение («потом 110 кг на 3», «чисто 12 раз»).
const CONTINUATION_WORDS = new Set([
  'и', 'а', 'но', 'потом', 'затем', 'еще', 'также', 'плюс', 'с', 'со', 'в', 'во', 'на', 'по', 'за', 'из', 'от', 'до',
  'раз', 'раза', 'повтор', 'повторы', 'повторов', 'повторение', 'повторения', 'повторений', 'подход', 'подхода',
  'подходов', 'вес', 'весом', 'всего', 'итого', 'чисто', 'без', 'паузы', 'пауза', 'отдых', 'примерно', 'около',
  'сделал', 'сделала', 'сделали', 'поднял', 'подняла', 'подняли', 'выжал', 'выжала', 'выжали', 'получилось', 'вышло',
  'личный', 'рекорд', 'новый', 'каждой', 'каждую', 'стороне', 'сторону', 'обе', 'обеих', 'первый', 'второй', 'третий',
  'сегодня', 'вчера', 'позавчера', 'утром', 'днем', 'вечером', 'ночью',
  'кг', 'kg', 'кило', 'килограмм', 'килограмма', 'килограммов', 'сек', 'секунд', 'секунда', 'секунды', 'секунду',
  'мин', 'минут', 'минута', 'минуты', 'минуту', 'час', 'часа', 'часов', 'шаг', 'шага', 'шагов', 'м', 'метр', 'метра',
  'метров', 'км', 'километр', 'километра', 'километров', 'x', 'х',
]);

function isContinuationPiece(masked: string): boolean {
  const tokens = masked
    .replace(/\d+(?:[.,]\d+)?/g, ' ')
    .match(/[a-zа-я]+/gi);
  if (!tokens || tokens.length === 0) return true;
  return tokens.every((token) => CONTINUATION_WORDS.has(token.toLowerCase()));
}

function parseStepsValue(masked: string): number | null {
  const withUnit = masked.match(/(\d+(?:[.,]\d+)?)\s*(?:шаг[а-яёa-z]*|шагов)/i);
  if (withUnit) {
    const value = Number(withUnit[1].replace(',', '.'));
    if (Number.isFinite(value) && value > 0) return Math.round(value);
  }
  const after = masked.match(/(?:шаг[а-яёa-z]*|ходьб[а-яёa-z]*)\D{0,12}(\d+(?:[.,]\d+)?)/i);
  if (after) {
    const value = Number(after[1].replace(',', '.'));
    if (Number.isFinite(value) && value > 0) return Math.round(value);
  }
  const numbers = Array.from(masked.matchAll(/\d+(?:[.,]\d+)?/g))
    .map((item) => Number(item[0].replace(',', '.')))
    .filter((value) => Number.isFinite(value) && value > 0);
  if (numbers.length === 0) return null;
  return Math.round(Math.max(...numbers));
}

interface PartialFinding {
  finding: RankParsedFinding;
  sentenceIndex: number;
}

function parsePiece(
  rawPiece: string,
  sentenceIndex: number,
  context: ClauseContext,
  now: Date,
  inheritedDate: string | undefined,
  questions: string[],
): RankParsedFinding[] {
  if (isBodyweightOnly(rawPiece)) return [];
  const normalized = normalizeForParse(rawPiece);
  if (!normalized) return [];

  const masked = maskDates(normalized);
  const date = resolveDate(normalized, now) || inheritedDate;
  const mention = detectMention(normalized);

  const pureNumbers = isPureNumbersPiece(rawPiece) && Boolean(context.lastPick);
  const continuation = pureNumbers || isContinuationPiece(masked);
  // Новое незнакомое упражнение не должно «наследовать» предыдущее движение.
  if (!mention && !continuation) {
    if (/\d/.test(masked)) {
      questions.push(
        `Не удалось определить упражнение в «${rawPiece.trim().slice(0, 120)}». Укажите движение вручную.`,
      );
    }
    context.mention = null;
    context.lastPick = null;
    return [];
  }
  let activeMention: MovementMention | null = mention || (continuation ? context.mention : null);
  if (pureNumbers && context.lastPick) {
    activeMention = { type: 'pick', pick: context.lastPick };
  }

  if (mention) {
    context.mention = mention;
  }
  if (!activeMention) {
    if (/\d/.test(normalized)) {
      // Ни упражнение, ни контекст не определены — попросим уточнить ниже.
    }
    return [];
  }

  // Хвост вроде «3 подхода» или «3х5» без нового веса/времени — это детали
  // подходов, а не отдельный результат: не спрашиваем вес и не плодим записи.
  if (continuation && !mention) {
    if (!/\d/.test(masked)) return [];
    const activeKind =
      activeMention.type === 'pick'
        ? activeMention.pick.kind
        : activeMention.type === 'pullups' || activeMention.type === 'dips'
          ? 'reps'
          : activeMention.type === 'run' || activeMention.type === 'swim'
            ? 'time'
            : activeMention.type === 'steps'
              ? 'steps'
              : 'weight';
    const setRepWords = /(?:подход|повтор|раз)(?:а|ов|ы|у)?(?![а-яё])/i.test(masked);
    const weightUnit = /кг|килограмм|кило|\bkg\b/i.test(masked);
    const pureSetScheme = /^\s*\d+(?:[.,]\d+)?\s*(?:по|[xх×*])\s*\d+(?:[.,]\d+)?\s*$/i.test(
      masked,
    );
    if (activeKind === 'weight' && (pureSetScheme || (setRepWords && !weightUnit))) {
      return [];
    }
    if (activeKind === 'time' && setRepWords) return [];
  }

  const findings: RankParsedFinding[] = [];

  if (activeMention.type === 'pullups' || activeMention.type === 'dips') {
    const isPullups = activeMention.type === 'pullups';
    const added = pickAddedWeight(masked);
    const addedWeight = added !== null && added > 0 ? added : null;
    const explicitMultirep = /мультиреп|многоповтор|на максимум|максимум повтор|на повтор|макс\.?\s*повтор/i.test(
      masked,
    );
    let reps = pickRepsFromText(masked, addedWeight ? [addedWeight] : []);
    if (!reps && pureNumbers) {
      reps = pickRepsFromText(masked, []);
    }
    if (!reps) {
      const numbers = Array.from(masked.matchAll(/\d+(?:[.,]\d+)?/g))
        .map((item) => Number(item[0].replace(',', '.')))
        .filter((value) => Number.isFinite(value) && value > 0 && Number.isInteger(value));
      const candidates = addedWeight
        ? numbers.filter((value) => Math.abs(value - addedWeight) > 0.01)
        : numbers;
      if (candidates.length === 1) reps = candidates[0];
    }
    if (addedWeight) {
      const allowed = [10, 15, 20, 25, 30];
      const fixed = allowed.find((item) => Math.abs(item - addedWeight) < 0.01);
      const autoMultirep = Boolean(fixed) && (explicitMultirep || (reps !== null && reps >= 8));
      if (autoMultirep && fixed) {
        const movementId = `${isPullups ? 'wsf_pullups' : 'wsf_dips'}_multirep_${fixed}`;
        const movement = movementById(movementId);
        if (!reps) {
          questions.push(
            `Сколько повторений в «${movement?.name || (isPullups ? 'Подтягивания с весом' : 'Отжимания на брусьях с весом')}»?`,
          );
          return findings;
        }
        if (movement) {
          const pick: MovementPick = {
            movementId: movement.id,
            displayName: movement.name,
            kind: 'reps',
            unit: movement.unit,
            addedWeight: fixed,
            fixedWeight: fixed,
            family: isPullups ? 'pullups' : 'dips',
            groupOptions: { addedWeightKg: fixed },
            multirep: true,
          };
          context.lastPick = pick;
          findings.push({
            movementId: movement.id,
            movementName: movement.name,
            value: reps,
            unit: movement.unit,
            quote: rawPiece,
            date,
            rawValue: reps,
            reps,
            weightKg: fixed,
            groupOptions: { addedWeightKg: fixed },
            note: `+${fixed} кг × ${reps} повторений`,
          });
          return findings;
        }
      }
      const classicId = isPullups ? 'wsf_pullups' : 'wsf_dips';
      const movement = movementById(classicId);
      if (!movement) return findings;
      const useReps = reps || 1;
      const value = FORMULA_REPS(addedWeight, useReps);
      const pick: MovementPick = {
        movementId: movement.id,
        displayName: movement.name,
        kind: 'weight',
        unit: movement.unit,
        addedWeight,
        fixedWeight: addedWeight,
        family: isPullups ? 'pullups' : 'dips',
      };
      context.lastPick = pick;
      findings.push({
        movementId: movement.id,
        movementName: movement.name,
        value,
        unit: movement.unit,
        quote: rawPiece,
        date,
        rawValue: addedWeight,
        reps: useReps,
        weightKg: addedWeight,
        calculated: useReps > 1,
        note: useReps > 1 ? `+${addedWeight} кг × ${useReps} → расчётный 1ПМ ${value} кг` : undefined,
      });
      return findings;
    }

    if (!reps) {
      const movementName = isPullups
        ? 'Подтягивания на максимум (общая форма)'
        : 'Отжимания на брусьях на максимум (общая форма)';
      questions.push(`Сколько повторений в «${movementName}»?`);
      return findings;
    }
    const movementId = isPullups ? 'bodyweight_pullups' : 'bodyweight_dips';
    const movement = movementById(movementId);
    if (!movement) return findings;
    const pick: MovementPick = {
      movementId: movement.id,
      displayName: movement.name,
      kind: 'reps',
      unit: movement.unit,
      family: isPullups ? 'pullups' : 'dips',
    };
    context.lastPick = pick;
    findings.push({
      movementId: movement.id,
      movementName: movement.name,
      value: reps,
      unit: movement.unit,
      quote: rawPiece,
      date,
      rawValue: reps,
      reps,
    });
    return findings;
  }

  if (activeMention.type === 'run') {
    if (!activeMention.distanceM) {
      questions.push('Укажите дистанцию бега: 60, 100, 400, 1000 или 1500 м.');
      return findings;
    }
    const movementId = RUN_DISTANCE_MAP[activeMention.distanceM];
    if (!movementId) {
      questions.push(
        `Для дистанции ${activeMention.distanceM} м нет норматива в справочнике — доступны 60, 100, 400, 1000 и 1500 м.`,
      );
      return findings;
    }
    const movement = movementById(movementId);
    if (!movement) return findings;
    const time = parseTimeFromText(masked);
    if (time === null) {
      questions.push(`Укажите время результата для «${movement.name}».`);
      return findings;
    }
    const pick: MovementPick = {
      movementId: movement.id,
      displayName: movement.name,
      kind: 'time',
      unit: movement.unit,
      family: 'run',
      distanceM: activeMention.distanceM,
    };
    context.lastPick = pick;
    if (!mention && context.mention?.type === 'run' && !context.mention.distanceM) {
      context.mention = { type: 'run', distanceM: activeMention.distanceM };
    }
    findings.push({
      movementId: movement.id,
      movementName: movement.name,
      value: time,
      unit: movement.unit,
      quote: rawPiece,
      date,
      rawValue: time,
    });
    return findings;
  }

  if (activeMention.type === 'swim') {
    const movement = activeMention.movementId ? movementById(activeMention.movementId) : null;
    if (!movement) {
      if (activeMention.unsupportedReason === 'distance') {
        questions.push('Укажите дистанцию и стиль плавания — например, 50 м вольным стилем.');
      } else if (activeMention.distanceM) {
        questions.push(
          `Для плавания на ${activeMention.distanceM} м в этом стиле нет норматива в справочнике.`,
        );
      }
      return findings;
    }
    const time = parseTimeFromText(masked);
    if (time === null) {
      questions.push(`Укажите время результата для «${movement.name}».`);
      return findings;
    }
    const pick: MovementPick = {
      movementId: movement.id,
      displayName: movement.name,
      kind: 'time',
      unit: movement.unit,
      family: 'swim',
      distanceM: activeMention.distanceM,
      poolM: activeMention.poolM,
      groupOptions: activeMention.poolM ? { poolM: activeMention.poolM } : undefined,
    };
    context.lastPick = pick;
    findings.push({
      movementId: movement.id,
      movementName: movement.name,
      value: time,
      unit: movement.unit,
      quote: rawPiece,
      date,
      rawValue: time,
      groupOptions: pick.groupOptions,
    });
    return findings;
  }

  if (activeMention.type === 'steps') {
    const steps = parseStepsValue(masked);
    if (steps === null) {
      questions.push('Сколько шагов за день? Укажите число из записи.');
      return findings;
    }
    const movement = movementById('daily_steps');
    if (!movement) return findings;
    const pick: MovementPick = {
      movementId: movement.id,
      displayName: movement.name,
      kind: 'steps',
      unit: movement.unit,
      family: 'steps',
    };
    context.lastPick = pick;
    findings.push({
      movementId: movement.id,
      movementName: movement.name,
      value: steps,
      unit: movement.unit,
      quote: rawPiece,
      date,
      rawValue: steps,
    });
    return findings;
  }

  const pick = pureNumbers && context.lastPick ? context.lastPick : activeMention.pick;
  if (pick.ambiguousQuestion) questions.push(pick.ambiguousQuestion);

  if (pick.kind === 'time') {
    const time = parseTimeFromText(masked);
    if (time === null) {
      questions.push(`Укажите время результата для «${pick.displayName}».`);
      return findings;
    }
    context.lastPick = pick;
    findings.push({
      movementId: pick.movementId,
      movementName: pick.displayName,
      value: time,
      unit: pick.unit,
      quote: rawPiece,
      date,
      rawValue: time,
      groupOptions: pick.groupOptions,
    });
    return findings;
  }

  if (pick.kind === 'steps') {
    const steps = parseStepsValue(masked);
    if (steps === null) {
      questions.push('Сколько шагов за день? Укажите число из записи.');
      return findings;
    }
    context.lastPick = pick;
    findings.push({
      movementId: pick.movementId,
      movementName: pick.displayName,
      value: steps,
      unit: pick.unit,
      quote: rawPiece,
      date,
      rawValue: steps,
      groupOptions: pick.groupOptions,
    });
    return findings;
  }

  if (pick.kind === 'reps') {
    const metrics = parseStrengthMetrics(masked);
    let reps = metrics.reps;
    if (reps === undefined && pureNumbers) {
      reps = pickRepsFromText(masked, []) || undefined;
    }
    if (!reps) {
      reps = pickRepsFromText(masked, metrics.weight ? [metrics.weight] : []) || undefined;
    }
    if (!reps) {
      questions.push(`Сколько повторений в «${pick.displayName}»?`);
      return findings;
    }
    const weight =
      pick.fixedWeight !== undefined
        ? pick.fixedWeight
        : metrics.explicitWeight
          ? metrics.weight
          : undefined;
    const groupOptions: RankLookupOptions | undefined =
      pick.groupOptions ||
      (weight && pick.movementId.includes('strongman_biceps')
        ? { implementWeightKg: weight }
        : weight && pick.movementId === 'strongman_bench_multirep'
          ? { implementWeightKg: weight }
          : weight && pick.addedWeight !== undefined
            ? { addedWeightKg: weight }
            : undefined);
    context.lastPick = pick;
    findings.push({
      movementId: pick.movementId,
      movementName: pick.displayName,
      value: reps,
      unit: pick.unit,
      quote: rawPiece,
      date,
      rawValue: reps,
      reps,
      weightKg: weight,
      groupOptions,
    });
    return findings;
  }

  // Силовое движение: вес и, возможно, повторы.
  const metrics = parseStrengthMetrics(masked);
  const weight = metrics.weight;
  if (weight === undefined) {
    questions.push(`Какой вес в «${pick.displayName}»? Укажите число из записи.`);
    return findings;
  }
  const reps = metrics.reps && metrics.reps > 0 ? metrics.reps : 1;
  const value = FORMULA_REPS(weight, reps);
  context.lastPick = { ...pick, kind: 'weight' };
  const noteParts = [`${weight} кг × ${reps}`];
  if (metrics.sets && metrics.sets > 1) noteParts.push(`${metrics.sets} подхода`);
  findings.push({
    movementId: pick.movementId,
    movementName: pick.displayName,
    value,
    unit: pick.unit,
    quote: rawPiece,
    date,
    rawValue: weight,
    reps,
    weightKg: weight,
    calculated: reps > 1,
    note: reps > 1 || metrics.sets ? `${noteParts.join(' · ')} → расчётный 1ПМ ${value} кг` : undefined,
    groupOptions: pick.groupOptions,
  });
  return findings;
}

export function analyzeRankTextLocal(text: string, now: Date = new Date()): RankTextAnalysis {
  const original = String(text || '').trim();
  const rawFindings: PartialFinding[] = [];
  const questions: string[] = [];
  const sentences = splitSentences(original);
  const context: ClauseContext = { mention: null, lastPick: null };

  sentences.forEach((sentence, sentenceIndex) => {
    const pieces = splitParts(sentence);
    let sentenceDate: string | undefined;
    for (const piece of pieces) {
      const parsed = parsePiece(piece, sentenceIndex, context, now, sentenceDate, questions);
      for (const finding of parsed) rawFindings.push({ finding, sentenceIndex });
      // Дата из записи действует на следующие фрагменты этого же предложения,
      // но не задним числом на предыдущие.
      const ownDate = resolveDate(normalizeForParse(piece), now);
      if (ownDate) sentenceDate = ownDate;
    }
  });

  // Несколько подходов на повторы в одном предложении («подтягивания 12, 10, 8»)
  // сворачиваем в лучший результат, чтобы не сохранять перебивающие друг друга записи.
  const mergedFindings: PartialFinding[] = [];
  const grouped = new Map<string, PartialFinding[]>();
  for (const item of rawFindings) {
    const find = item.finding;
    const movement = movementById(find.movementId);
    const isRepsFinding = movement?.valueKind === 'reps';
    if (!isRepsFinding) {
      mergedFindings.push(item);
      continue;
    }
    const key = `${item.sentenceIndex}_${find.movementId}_${find.date || ''}_${find.weightKg ?? ''}`;
    const list = grouped.get(key) || [];
    list.push(item);
    grouped.set(key, list);
  }
  for (const list of grouped.values()) {
    if (list.length === 1) {
      mergedFindings.push(list[0]);
      continue;
    }
    const best = list.reduce((top, item) => (item.finding.value > top.finding.value ? item : top), list[0]);
    const quote = best.finding.quote;
    mergedFindings.push({
      ...best,
      finding: {
        ...best.finding,
        quote,
      },
    });
  }
  // Сохраняем исходный порядок предложений/подходов.
  mergedFindings.sort((a, b) => a.sentenceIndex - b.sentenceIndex);
  const findings = mergedFindings.map((item) => item.finding);

  const uniqueQuestions = Array.from(new Set(questions)).slice(0, 6);

  if (findings.length === 0 && uniqueQuestions.length === 0) {
    if (/\d/.test(normalizeForParse(original))) {
      uniqueQuestions.push(
        'Не нашёл упражнение в записи. Укажите движение — например, жим лёжа, приседания, бег 100 м или подтягивания.',
      );
    } else {
      uniqueQuestions.push(
        'Не нашёл в тексте упражнение и результат. Напишите, например: «жим лёжа 100 кг на 5» или «пробежал 100 м за 13,2 с».',
      );
    }
  }

  const summary = findings.length
    ? `Найдено результатов: ${findings.length}. Проверьте значения и выберите, что сохранить или открыть в проверке.`
    : 'Результаты не найдены — уточните запись.';

  return {
    findings,
    questions: uniqueQuestions,
    summary,
    provider: 'local',
    fallback: true,
  };
}

/* ------------------------------------------------------------------ */
/* Серверная проверка ответа ИИ                                        */
/* ------------------------------------------------------------------ */

function quoteFromText(original: string, quote: string): string {
  const cleanQuote = String(quote || '').trim();
  if (!cleanQuote) return '';
  if (original.includes(cleanQuote)) return cleanQuote;
  const normalizedOriginal = norm(original);
  const normalizedQuote = norm(cleanQuote);
  if (normalizedQuote && normalizedOriginal.includes(normalizedQuote)) return cleanQuote;
  return '';
}

function numbersIn(text: string): number[] {
  return (String(text).match(/\d+(?:[.,]\d+)?/g) || [])
    .map((item) => Number(item.replace(',', '.')))
    .filter((value) => Number.isFinite(value));
}

interface QuoteEvidence {
  numbers: number[];
  computed: number[];
  times: number[];
  reps: number[];
  weight?: number;
}

function evidenceForQuote(quote: string): QuoteEvidence {
  const normalized = normalizeForParse(quote);
  const masked = maskDates(normalized);
  const numbers = numbersIn(masked);
  const computed: number[] = [];
  const reps: number[] = [];
  const metrics = parseStrengthMetrics(masked);
  if (metrics.weight !== undefined && metrics.reps !== undefined) {
    computed.push(FORMULA_REPS(metrics.weight, metrics.reps));
  }
  if (metrics.reps !== undefined) reps.push(metrics.reps);
  const time = parseTimeFromText(masked);
  const times = time !== null ? [time] : [];
  return {
    numbers,
    computed,
    times,
    reps,
    weight: metrics.weight !== undefined && metrics.reps !== undefined ? metrics.weight : undefined,
  };
}

/** Проверяет, что цитата подтверждает значение указанного движения. */
function quoteSupportsFinding(quote: string, movementId: string, value: number): boolean {
  if (!quote) return false;
  const evidence = evidenceForQuote(quote);
  if (evidenceMatchesMovement(evidence, value, movementId)) return true;
  const parsed = analyzeRankTextLocal(quote);
  return parsed.findings.some(
    (finding) => finding.movementId === movementId && valuesCompatible(finding, value),
  );
}

function quoteMentionsMovement(quote: string, movementId: string): boolean {
  const movement = movementById(movementId);
  if (!movement) return false;
  const text = norm(quote);
  const aliases = [movement.name, ...(movement.aliases || [])]
    .map((alias) => norm(alias))
    .filter(Boolean);
  if (aliases.some((alias) => text.includes(alias))) return true;
  const detected = detectMention(normalizeForParse(quote));
  if (detected) {
    if (detected.type === 'pick' && detected.pick.movementId === movementId) return true;
    if (detected.type === 'run') {
      const id = detected.distanceM ? RUN_DISTANCE_MAP[detected.distanceM] : '';
      if (id === movementId) return true;
    }
    if (detected.type === 'swim' && detected.movementId === movementId) return true;
    if (detected.type === 'steps' && movementId === 'daily_steps') return true;
    if (detected.type === 'pullups' && movementId.includes('pullups')) return true;
    if (detected.type === 'dips' && movementId.includes('dips')) return true;
  }
  return findMovementByText(text)?.id === movementId;
}

function valuesCompatible(local: RankParsedFinding, value: number): boolean {
  if (!Number.isFinite(value) || value <= 0) return false;
  const movement = movementById(local.movementId);
  const isTime = movement?.valueKind === 'time' || local.unit === 'сек';
  if (isTime) return Math.abs(local.value - value) <= 0.25;
  if (movement?.valueKind === 'reps' || local.unit === 'раз') {
    return Math.abs(local.value - Math.round(value)) <= 0.01;
  }
  return Math.abs(local.value - value) <= Math.max(0.6, Math.abs(local.value) * 0.02);
}

function evidenceMatchesMovement(evidence: QuoteEvidence, value: number, movementId: string): boolean {
  const movement = movementById(movementId);
  if (!movement) return false;
  if (movement.valueKind === 'time' || movement.category === 'swimming') {
    if (evidence.times.some((time) => Math.abs(time - value) <= 0.25)) return true;
    return (
      evidence.times.length === 0 &&
      evidence.numbers.some((number) => Math.abs(number - value) <= 0.11)
    );
  }
  if (movement.valueKind === 'reps') {
    return (
      evidence.reps.some((reps) => Math.abs(reps - Math.round(value)) <= 0.01) ||
      evidence.numbers.some((number) => Math.abs(number - Math.round(value)) <= 0.11)
    );
  }
  if (evidence.computed.some((number) => Math.abs(number - value) <= Math.max(0.6, Math.abs(number) * 0.02))) {
    return true;
  }
  // Для силовых движений число повторов не может быть весом, если в цитате есть отдельный вес.
  const repsValues = evidence.reps;
  const weightCandidates = evidence.numbers.filter(
    (number) =>
      !repsValues.some((reps) => Math.abs(reps - number) <= 0.01 && evidence.weight !== undefined && Math.abs(evidence.weight - number) > 0.01),
  );
  if (weightCandidates.some((number) => Math.abs(number - value) <= 0.11)) return true;
  return false;
}

/**
 * Серверная проверка ответа ИИ: движение существует, цитата есть в тексте,
 * значение выводится из цитаты (включая числительные и время без единиц),
 * дата подтверждается текстом. Локальные находки, которые ИИ пропустил,
 * не теряются, а добавляются к проверенному ответу.
 */
export function validateRankAnalysis(
  raw: any,
  originalText: string,
  provider: string,
  now: Date = new Date(),
): RankTextAnalysis {
  const fallback = analyzeRankTextLocal(originalText, now);
  const accepted: RankParsedFinding[] = [];
  const inputFindings = Array.isArray(raw?.findings) ? raw.findings : [];
  const original = String(originalText || '');
  let conflictCount = 0;
  let rejectedCount = 0;

  for (const item of inputFindings) {
    if (!item || typeof item !== 'object') continue;
    const movementId = String(item.movementId || '').trim();
    const movement = movementById(movementId);
    if (!movement) {
      rejectedCount += 1;
      continue;
    }
    const value = Number(item.value);
    if (!Number.isFinite(value) || value <= 0) {
      rejectedCount += 1;
      continue;
    }
    const rawQuote = typeof item.quote === 'string' ? item.quote.trim() : '';
    const quote = rawQuote ? quoteFromText(original, rawQuote) : '';
    if (rawQuote && !quote) {
      rejectedCount += 1;
      continue;
    }
    const localMatches = fallback.findings.filter((finding) => finding.movementId === movementId);
    let matchedLocal: RankParsedFinding | undefined;
    if (localMatches.length > 0) {
      matchedLocal = localMatches.find((local) => valuesCompatible(local, value));
      if (!matchedLocal) {
        conflictCount += 1;
        rejectedCount += 1;
        continue;
      }
      // Значение совпало с локальным расчётом, но цитата должна его подтверждать.
      const checkQuote = quote || matchedLocal.quote;
      if (!quoteSupportsFinding(checkQuote, movementId, value)) {
        rejectedCount += 1;
        continue;
      }
    } else {
      if (!quote || !quoteMentionsMovement(quote, movementId)) {
        rejectedCount += 1;
        continue;
      }
      if (!quoteSupportsFinding(quote, movementId, value)) {
        rejectedCount += 1;
        continue;
      }
    }

    let groupOptions: RankLookupOptions | undefined;
    if (matchedLocal?.groupOptions) {
      groupOptions = { ...matchedLocal.groupOptions };
    } else if (item.groupOptions && typeof item.groupOptions === 'object') {
      const next: RankLookupOptions = {};
      if (typeof item.groupOptions.poolM === 'number') next.poolM = item.groupOptions.poolM;
      if (typeof item.groupOptions.implementWeightKg === 'number') {
        next.implementWeightKg = item.groupOptions.implementWeightKg;
      }
      if (typeof item.groupOptions.addedWeightKg === 'number') {
        next.addedWeightKg = item.groupOptions.addedWeightKg;
      }
      if (typeof item.groupOptions.groupId === 'string') next.groupId = item.groupOptions.groupId;
      if (Object.keys(next).length > 0) groupOptions = next;
    }

    const quoteDate = resolveDate(normalizeForParse(quote || original), now);
    const date = matchedLocal?.date ?? quoteDate;
    const useLocal = Boolean(matchedLocal);
    const rawValue =
      useLocal && matchedLocal?.rawValue !== undefined
        ? matchedLocal.rawValue
        : typeof item.rawValue === 'number' && Number.isFinite(item.rawValue)
          ? item.rawValue
          : undefined;
    const reps =
      useLocal && matchedLocal?.reps !== undefined
        ? matchedLocal.reps
        : typeof item.reps === 'number' && Number.isFinite(item.reps)
          ? Math.round(item.reps)
          : undefined;
    const weightKg =
      useLocal && matchedLocal?.weightKg !== undefined
        ? matchedLocal.weightKg
        : typeof item.weightKg === 'number' && Number.isFinite(item.weightKg)
          ? item.weightKg
          : undefined;
    const calculated = useLocal
      ? Boolean(matchedLocal?.calculated)
      : Boolean(item.calculated);
    const note =
      useLocal && matchedLocal?.note
        ? matchedLocal.note
        : typeof item.note === 'string'
          ? item.note.slice(0, 160)
          : matchedLocal?.note;

    accepted.push({
      movementId,
      movementName: movement.name,
      value: round1(value),
      unit: movement.unit,
      quote: quote || matchedLocal?.quote || original.slice(0, 160),
      date,
      rawValue,
      calculated,
      reps,
      weightKg,
      groupOptions: groupOptions || matchedLocal?.groupOptions,
      note,
    });
  }

  if (accepted.length === 0) {
    if (rejectedCount > 0) {
      const note =
        conflictCount > 0
          ? 'Ответ ИИ разошёлся с текстом — показан проверенный разбор вашей записи.'
          : 'Часть ответа ИИ не подтвердилась текстом — показан проверенный разбор вашей записи.';
      return {
        ...fallback,
        questions: [note, ...fallback.questions]
          .filter((item, index, list) => list.indexOf(item) === index)
          .slice(0, 6),
      };
    }
    return fallback;
  }

  const extraLocal = fallback.findings.filter(
    (local) =>
      !accepted.some(
        (finding) =>
          finding.movementId === local.movementId && valuesCompatible(local, finding.value),
      ),
  );
  const findings = [...accepted, ...extraLocal];

  const rawQuestions = Array.isArray(raw?.questions)
    ? raw.questions
        .map((item: any) => String(item || '').trim().slice(0, 220))
        .filter(Boolean)
        .slice(0, 4)
    : fallback.questions;
  const questions = rawQuestions.filter(
    (item: string) =>
      !/\d+\s*(?:кг|%|сек|раз)/i.test(item) ||
      numbersIn(item).every((n) => numbersIn(original).includes(n)),
  );
  if (conflictCount > 0) {
    questions.unshift(
      'Ответ ИИ разошёлся с текстом по части результатов — показан проверенный расчёт по вашей записи.',
    );
  } else if (rejectedCount > 0) {
    questions.unshift(
      `Часть ответа ИИ не подтвердилась текстом — отклонено записей: ${rejectedCount}.`,
    );
  }
  if (extraLocal.length > 0) {
    questions.push(
      `ИИ пропустил часть результатов — добавлены проверенные находки из текста: ${extraLocal.length}.`,
    );
  }

  const rawSummary =
    typeof raw?.summary === 'string' && raw.summary.trim()
      ? raw.summary.trim().slice(0, 360)
      : `Найдено результатов: ${findings.length}.`;
  const summary = extraLocal.length > 0 ? `${rawSummary} Добавлено по тексту: ${extraLocal.length}.` : rawSummary;

  return {
    findings,
    questions: questions.slice(0, 6),
    summary: summary.slice(0, 400),
    provider: provider === 'gemini' || provider === 'groq' || provider === 'deepseek' ? provider : 'local',
    fallback: false,
  };
}

export function estimateRankOneRepMax(weightKg: number, reps: number): number {
  return FORMULA_REPS(weightKg, reps);
}
