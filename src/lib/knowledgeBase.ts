import {
  KnowledgeAiReview,
  KnowledgeCategory,
  KnowledgeClaimReview,
  KnowledgeClaimVerdict,
  KnowledgeEvidenceLevel,
  KnowledgeNote,
  KnowledgeReminder,
  KnowledgeReminderKind,
  KnowledgeRevision,
  KnowledgeRevisionSnapshot,
  KnowledgeSource,
} from '../types';

/* ------------------------------------------------------------------ */
/* Справочники                                                         */
/* ------------------------------------------------------------------ */

export const KNOWLEDGE_CATEGORIES: Array<{
  id: KnowledgeCategory;
  label: string;
  short: string;
  description: string;
}> = [
  {
    id: 'recovery',
    label: 'Восстановление',
    short: 'Восстановление',
    description: 'Сауна, баня, сон, разгрузка, боль и самочувствие.',
  },
  {
    id: 'nutrition',
    label: 'Питание',
    short: 'Питание',
    description: 'Углеводы, белок, вода, клетчатка и режим приёмов пищи.',
  },
  {
    id: 'training',
    label: 'Тренировки',
    short: 'Тренировки',
    description: 'Техника, объём, разминка, подходы и планирование.',
  },
  {
    id: 'supplements',
    label: 'Добавки',
    short: 'Добавки',
    description: 'Креатин, кофеин, витамины и доказанные дозировки.',
  },
  {
    id: 'sleep',
    label: 'Сон',
    short: 'Сон',
    description: 'Гигиена сна, режим и связь с восстановлением.',
  },
  {
    id: 'health',
    label: 'Здоровье',
    short: 'Здоровье',
    description: 'Противопоказания, пульс, давление и красные флаги.',
  },
  {
    id: 'other',
    label: 'Другое',
    short: 'Другое',
    description: 'Всё, что не попало в другие разделы.',
  },
];

export const EVIDENCE_LABELS: Record<KnowledgeEvidenceLevel, string> = {
  high: 'Высокая',
  moderate: 'Средняя',
  low: 'Низкая',
  very_low: 'Очень низкая',
  unverified: 'Не проверено',
};

export const VERDICT_LABELS: Record<KnowledgeClaimVerdict, string> = {
  supported: 'Подтверждено',
  mixed: 'Частично',
  unsupported: 'Не подтверждено',
  personal: 'Личный опыт',
  unverified: 'Не проверено',
};

export const STATUS_LABELS: Record<KnowledgeNote['status'], string> = {
  draft: 'Черновик',
  ai_checked: 'Проверено ИИ',
  needs_review: 'Требует проверки',
};

export const REMINDER_KIND_LABELS: Record<KnowledgeReminderKind, string> = {
  daily: 'Каждый день',
  weekdays: 'По дням недели',
  pre_workout: 'Перед тренировкой',
  post_workout: 'После тренировки',
  once: 'Один раз',
};

export const WEEKDAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export const KNOWLEDGE_STORAGE_KEY = 'getfit_knowledge_notes';
export const KNOWLEDGE_REMINDERS_STORAGE_KEY = 'getfit_knowledge_reminders';

/* ------------------------------------------------------------------ */
/* Идентификаторы и нормализация                                       */
/* ------------------------------------------------------------------ */

let idCounter = 0;

export function knowledgeId(prefix: string): string {
  idCounter = (idCounter + 1) % 1000;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

export function emptyKnowledgeNote(patch: Partial<KnowledgeNote> = {}): KnowledgeNote {
  const now = new Date().toISOString();
  const base: KnowledgeNote = {
    id: knowledgeId('note'),
    title: '',
    content: '',
    category: 'recovery',
    tags: [],
    status: 'draft',
    archived: false,
    pinned: false,
    linkedExerciseIds: [],
    linkedCycleIds: [],
    sources: [],
    aiReview: null,
    createdAt: now,
    updatedAt: now,
    revisions: [],
  };
  return {
    ...base,
    ...patch,
    tags: sanitizeTags(patch.tags ?? base.tags),
    sources: sanitizeSources(patch.sources ?? base.sources),
    linkedExerciseIds: Array.from(new Set(patch.linkedExerciseIds ?? base.linkedExerciseIds)),
    linkedCycleIds: Array.from(new Set(patch.linkedCycleIds ?? base.linkedCycleIds)),
  };
}

export function sanitizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return Array.from(
    new Set(
      tags
        .map((tag) => String(tag || '').trim().replace(/^#/, ''))
        .filter(Boolean)
        .slice(0, 20),
    ),
  );
}

export function sanitizeSources(sources: unknown): KnowledgeSource[] {
  if (!Array.isArray(sources)) return [];
  return sources
    .map((raw): KnowledgeSource | null => {
      if (!raw || typeof raw !== 'object') return null;
      const source = raw as Partial<KnowledgeSource>;
      const title = String(source.title || '').trim();
      if (!title) return null;
      const evidence = String(source.evidenceLevel || 'unverified') as KnowledgeEvidenceLevel;
      // Ссылки принимаем только http(s): javascript:/data: в заметках не нужны.
      const rawUrl = String(source.url || '').trim();
      const rawPmid = String(source.pmid || '').trim();
      const rawDoi = String(source.doi || '').trim();
      const verifiedBy =
        source.verifiedBy === 'pubmed' || source.verifiedBy === 'crossref'
          ? source.verifiedBy
          : undefined;
      const verifiedAt = source.verifiedAt ? String(source.verifiedAt).trim() : '';
      return {
        id: source.id || knowledgeId('src'),
        title,
        url: /^https?:\/\/[^\s]+$/i.test(rawUrl) ? rawUrl : undefined,
        pmid: /^\d{4,9}$/.test(rawPmid) ? rawPmid : undefined,
        doi: /^10\.\d{4,9}\/\S{3,200}$/i.test(rawDoi) ? rawDoi.slice(0, 160) : undefined,
        year: String(source.year || '').trim() || undefined,
        evidenceLevel: isEvidenceLevel(evidence) ? evidence : 'unverified',
        note: String(source.note || '').trim() || undefined,
        verified: typeof source.verified === 'boolean' ? source.verified : undefined,
        verifiedBy: verifiedBy && (source.verified !== false) ? verifiedBy : undefined,
        verifiedAt: verifiedAt || undefined,
        verificationNote: String(source.verificationNote || '').trim().slice(0, 400) || undefined,
      };
    })
    .filter((source): source is KnowledgeSource => Boolean(source))
    .slice(0, 30);
}

function isEvidenceLevel(value: string): value is KnowledgeEvidenceLevel {
  return ['high', 'moderate', 'low', 'very_low', 'unverified'].includes(value);
}

function isCategory(value: string): value is KnowledgeCategory {
  return KNOWLEDGE_CATEGORIES.some((category) => category.id === value);
}

/** Приводит заметку из localStorage/облака/Telegram к актуальному виду. */
export function normalizeKnowledgeNote(raw: unknown): KnowledgeNote | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Partial<KnowledgeNote>;
  const title = String(source.title || '').trim();
  const content = String(source.content || '').trim();
  if (!title && !content) return null;
  const now = new Date().toISOString();
  const category = String(source.category || 'other') as KnowledgeCategory;
  const status = ['draft', 'ai_checked', 'needs_review'].includes(String(source.status))
    ? (source.status as KnowledgeNote['status'])
    : 'draft';
  return {
    id: source.id || knowledgeId('note'),
    title: title || firstLine(content).slice(0, 80) || 'Без названия',
    content,
    category: isCategory(category) ? category : 'other',
    tags: sanitizeTags(source.tags),
    status,
    archived: Boolean(source.archived),
    pinned: Boolean(source.pinned),
    linkedExerciseIds: Array.isArray(source.linkedExerciseIds)
      ? source.linkedExerciseIds.map(String)
      : [],
    linkedCycleIds: Array.isArray(source.linkedCycleIds) ? source.linkedCycleIds.map(String) : [],
    sources: sanitizeSources(source.sources),
    aiReview: normalizeAiReview(source.aiReview),
    lastVerifiedAt: source.lastVerifiedAt ? String(source.lastVerifiedAt) : undefined,
    createdAt: source.createdAt || now,
    updatedAt: source.updatedAt || source.createdAt || now,
    revisions: Array.isArray(source.revisions)
      ? source.revisions
          .map(normalizeRevision)
          .filter((revision): revision is KnowledgeRevision => Boolean(revision))
      : [],
  };
}

function normalizeRevision(raw: unknown): KnowledgeRevision | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Partial<KnowledgeRevision>;
  if (!source.snapshot || typeof source.snapshot !== 'object') return null;
  const snap = source.snapshot as Partial<KnowledgeRevisionSnapshot>;
  return {
    id: source.id || knowledgeId('rev'),
    createdAt: source.createdAt || new Date().toISOString(),
    reason: ['created', 'edited', 'ai_applied', 'restored', 'imported'].includes(String(source.reason))
      ? (source.reason as KnowledgeRevision['reason'])
      : 'edited',
    snapshot: {
      title: String(snap.title || ''),
      content: String(snap.content || ''),
      category: isCategory(String(snap.category)) ? (snap.category as KnowledgeCategory) : 'other',
      tags: sanitizeTags(snap.tags),
      sources: sanitizeSources(snap.sources),
    },
  };
}

function normalizeAiReview(raw: unknown): KnowledgeAiReview | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Partial<KnowledgeAiReview>;
  const claims = Array.isArray(source.claims)
    ? source.claims.map(normalizeClaimReview).filter((claim): claim is KnowledgeClaimReview => Boolean(claim))
    : [];
  if (!claims.length && !source.summary) return null;
  return {
    id: source.id || knowledgeId('review'),
    createdAt: source.createdAt || new Date().toISOString(),
    mode: source.mode === 'retrieval' ? 'retrieval' : 'model',
    provider: source.provider,
    summary: String(source.summary || ''),
    claims,
    disclaimer: source.disclaimer,
  };
}

function normalizeClaimReview(raw: unknown): KnowledgeClaimReview | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Partial<KnowledgeClaimReview>;
  const quote = String(source.quote || '').trim();
  if (!quote) return null;
  const verdict = ['supported', 'mixed', 'unsupported', 'personal', 'unverified'].includes(String(source.verdict))
    ? (source.verdict as KnowledgeClaimVerdict)
    : 'unverified';
  const evidence = String(source.evidenceLevel || 'unverified') as KnowledgeEvidenceLevel;
  return {
    id: source.id || knowledgeId('claim'),
    quote,
    verdict,
    evidenceLevel: isEvidenceLevel(evidence) ? evidence : 'unverified',
    explanation: String(source.explanation || '').trim(),
    suggestedRewrite: String(source.suggestedRewrite || '').trim() || undefined,
    sources: sanitizeSources(source.sources),
  };
}

export function normalizeKnowledgeReminder(raw: unknown): KnowledgeReminder | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Partial<KnowledgeReminder>;
  if (!source.noteId) return null;
  const kind = ['daily', 'weekdays', 'pre_workout', 'post_workout', 'once'].includes(String(source.kind))
    ? (source.kind as KnowledgeReminderKind)
    : 'daily';
  const now = new Date().toISOString();
  return {
    id: source.id || knowledgeId('rem'),
    noteId: String(source.noteId),
    kind,
    enabled: source.enabled !== false,
    time: normalizeTime(source.time),
    weekdays: Array.isArray(source.weekdays)
      ? Array.from(new Set(source.weekdays.map(Number).filter((d) => d >= 1 && d <= 7))).sort()
      : [],
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(source.date || '')) ? String(source.date) : undefined,
    leadMinutes: Number.isFinite(Number(source.leadMinutes)) ? Number(source.leadMinutes) : undefined,
    quietStart: normalizeTime(source.quietStart),
    quietEnd: normalizeTime(source.quietEnd),
    createdAt: source.createdAt || now,
    updatedAt: source.updatedAt || source.createdAt || now,
  };
}

export function normalizeTime(value: unknown): string | undefined {
  const text = String(value || '').trim();
  if (!/^\d{1,2}:\d{2}$/.test(text)) return undefined;
  const [hours, minutes] = text.split(':').map(Number);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return undefined;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Ревизии                                                             */
/* ------------------------------------------------------------------ */

export function snapshotOf(note: KnowledgeNote): KnowledgeRevisionSnapshot {
  return {
    title: note.title,
    content: note.content,
    category: note.category,
    tags: [...note.tags],
    sources: note.sources.map((source) => ({ ...source })),
  };
}

export function makeRevision(
  note: KnowledgeNote,
  reason: KnowledgeRevision['reason'] = 'edited',
): KnowledgeRevision {
  return {
    id: knowledgeId('rev'),
    createdAt: new Date().toISOString(),
    reason,
    snapshot: snapshotOf(note),
  };
}

/**
 * Обновляет заметку и сохраняет предыдущую версию в историю.
 * Пустой патч или изменения только в служебных полях ревизию не создают.
 */
export function updateKnowledgeNote(
  note: KnowledgeNote,
  patch: Partial<KnowledgeNote>,
  reason: KnowledgeRevision['reason'] = 'edited',
): KnowledgeNote {
  const next: KnowledgeNote = {
    ...note,
    ...patch,
    tags: patch.tags ? sanitizeTags(patch.tags) : note.tags,
    sources: patch.sources ? sanitizeSources(patch.sources) : note.sources,
    linkedExerciseIds: patch.linkedExerciseIds
      ? Array.from(new Set(patch.linkedExerciseIds))
      : note.linkedExerciseIds,
    linkedCycleIds: patch.linkedCycleIds
      ? Array.from(new Set(patch.linkedCycleIds))
      : note.linkedCycleIds,
    updatedAt: new Date().toISOString(),
  };
  const changed =
    next.title !== note.title ||
    next.content !== note.content ||
    next.category !== note.category ||
    next.tags.join('\u0001') !== note.tags.join('\u0001') ||
    JSON.stringify(next.sources) !== JSON.stringify(note.sources) ||
    next.linkedExerciseIds.join('\u0001') !== note.linkedExerciseIds.join('\u0001') ||
    next.linkedCycleIds.join('\u0001') !== note.linkedCycleIds.join('\u0001');
  if (!changed) return next;
  return { ...next, revisions: [makeRevision(note, reason), ...note.revisions].slice(0, 50) };
}

export function restoreKnowledgeRevision(note: KnowledgeNote, revisionId: string): KnowledgeNote {
  const revision = note.revisions.find((item) => item.id === revisionId);
  if (!revision) return note;
  const current = makeRevision(note, 'restored');
  return {
    ...note,
    ...revision.snapshot,
    tags: sanitizeTags(revision.snapshot.tags),
    sources: sanitizeSources(revision.snapshot.sources),
    status: 'draft',
    // Старый разбор относился к другому тексту — не выдаём его за проверку
    // восстановленной версии.
    aiReview: null,
    lastVerifiedAt: undefined,
    updatedAt: new Date().toISOString(),
    revisions: [current, ...note.revisions].slice(0, 50),
  };
}

/* ------------------------------------------------------------------ */
/* Поиск и фильтры                                                     */
/* ------------------------------------------------------------------ */

function firstLine(value: string): string {
  return String(value || '').split(/\r?\n/).find((line) => line.trim())?.trim() || '';
}

function normalizeSearch(value: string): string {
  return value.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е').trim();
}

export function noteMatchesQuery(note: KnowledgeNote, query: string): boolean {
  const needle = normalizeSearch(query);
  if (!needle) return true;
  const haystack = normalizeSearch(
    [note.title, note.content, note.tags.join(' '), note.sources.map((s) => s.title).join(' ')].join(' '),
  );
  return needle.split(/\s+/).every((part) => haystack.includes(part));
}

export function filterKnowledgeNotes(
  notes: KnowledgeNote[],
  options: {
    query?: string;
    category?: KnowledgeCategory | 'all';
    tag?: string | null;
    archived?: boolean;
    status?: KnowledgeNote['status'] | 'all';
  } = {},
): KnowledgeNote[] {
  const archived = Boolean(options.archived);
  return notes
    .filter((note) => note.archived === archived)
    .filter((note) => (options.category && options.category !== 'all' ? note.category === options.category : true))
    .filter((note) => (options.tag ? note.tags.includes(options.tag) : true))
    .filter((note) => (options.status && options.status !== 'all' ? note.status === options.status : true))
    .filter((note) => noteMatchesQuery(note, options.query || ''))
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
}

export function knowledgeTags(notes: KnowledgeNote[]): string[] {
  const counts = new Map<string, number>();
  for (const note of notes) {
    if (note.archived) continue;
    for (const tag of note.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru')).map(([tag]) => tag);
}

export function knowledgeCounts(notes: KnowledgeNote[]) {
  const active = notes.filter((note) => !note.archived);
  return {
    total: active.length,
    checked: active.filter((note) => note.status === 'ai_checked').length,
    needsReview: active.filter(
      (note) => note.status === 'needs_review' || note.aiReview?.claims.some((claim) => claim.verdict === 'unsupported' || claim.verdict === 'mixed'),
    ).length,
    archived: notes.filter((note) => note.archived).length,
  };
}

/* ------------------------------------------------------------------ */
/* Напоминания                                                         */
/* ------------------------------------------------------------------ */

import { localDayKey } from './date';

export { localDayKey } from './date';

function minutesOfDay(value?: string): number | null {
  const time = normalizeTime(value);
  if (!time) return null;
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

/** ISO-день недели: 1 — понедельник, 7 — воскресенье. */
function isoWeekday(date: Date): number {
  return date.getDay() === 0 ? 7 : date.getDay();
}

export function isWithinQuietHours(reminder: KnowledgeReminder, date = new Date()): boolean {
  const start = minutesOfDay(reminder.quietStart);
  const end = minutesOfDay(reminder.quietEnd);
  if (start === null || end === null || start === end) return false;
  const now = date.getHours() * 60 + date.getMinutes();
  if (start < end) return now >= start && now < end;
  return now >= start || now < end;
}

function reminderOccursOn(reminder: KnowledgeReminder, date: Date): boolean {
  if (reminder.kind === 'once') return reminder.date === localDayKey(date);
  if (reminder.kind === 'weekdays') {
    const days = reminder.weekdays?.length ? reminder.weekdays : [isoWeekday(date)];
    return days.includes(isoWeekday(date));
  }
  return true;
}

export interface DueKnowledgeReminder {
  reminder: KnowledgeReminder;
  note: KnowledgeNote;
  /** Стабильный ключ для «показано/пропущено» в рамках дня. */
  key: string;
  lateMinutes: number;
}

/**
 * Напоминания, которые пора показать. Для daily/weekdays/once учитывается
 * время и окно 3 часа после него. pre_workout/post_workout показываются
 * отдельно по фазе тренировки, поэтому здесь по умолчанию не участвуют.
 */
export function getDueKnowledgeReminders(
  notes: KnowledgeNote[],
  reminders: KnowledgeReminder[],
  now = new Date(),
  options: { phase?: 'pre_workout' | 'post_workout'; includeWorkoutPhase?: boolean; windowMinutes?: number } = {},
): DueKnowledgeReminder[] {
  const noteById = new Map(notes.filter((note) => !note.archived).map((note) => [note.id, note]));
  const windowMinutes = Math.max(1, options.windowMinutes ?? 180);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const due: DueKnowledgeReminder[] = [];

  for (const reminder of reminders) {
    if (!reminder.enabled) continue;
    const note = noteById.get(reminder.noteId);
    if (!note) continue;
    if (isWithinQuietHours(reminder, now)) continue;

    const isWorkoutReminder = reminder.kind === 'pre_workout' || reminder.kind === 'post_workout';
    if (isWorkoutReminder) {
      if (!options.includeWorkoutPhase || options.phase !== reminder.kind) continue;
      due.push({
        reminder,
        note,
        key: `${reminder.id}:${localDayKey(now)}`,
        lateMinutes: 0,
      });
      continue;
    }

    if (!reminderOccursOn(reminder, now)) continue;
    const scheduled = minutesOfDay(reminder.time);
    if (scheduled === null) {
      due.push({ reminder, note, key: `${reminder.id}:${localDayKey(now)}`, lateMinutes: 0 });
      continue;
    }
    const late = nowMinutes - scheduled;
    if (late < 0 || late > windowMinutes) continue;
    due.push({ reminder, note, key: `${reminder.id}:${localDayKey(now)}`, lateMinutes: late });
  }

  return due.sort((a, b) => a.lateMinutes - b.lateMinutes || a.note.title.localeCompare(b.note.title, 'ru'));
}

export function workoutChecklist(notes: KnowledgeNote[], reminders: KnowledgeReminder[]): KnowledgeNote[] {
  const enabled = new Set(
    reminders
      .filter((reminder) => reminder.enabled && reminder.kind === 'pre_workout')
      .map((reminder) => reminder.noteId),
  );
  return notes
    .filter((note) => !note.archived && enabled.has(note.id))
    .sort((a, b) => (a.pinned === b.pinned ? a.title.localeCompare(b.title, 'ru') : a.pinned ? -1 : 1));
}

/* ------------------------------------------------------------------ */
/* Батч-проверка заметок                                               */
/* ------------------------------------------------------------------ */

export const KNOWLEDGE_VERIFY_BATCH_LIMIT = 5;

/** Заметка менялась после последней проверки ИИ (или её ещё не проверяли). */
export function needsKnowledgeVerification(
  note: Pick<KnowledgeNote, 'lastVerifiedAt' | 'updatedAt'>,
): boolean {
  if (!note.lastVerifiedAt) return true;
  const verified = Date.parse(note.lastVerifiedAt);
  if (!Number.isFinite(verified)) return true;
  const updated = Date.parse(note.updatedAt || '');
  if (!Number.isFinite(updated)) return false;
  return updated > verified;
}

export function changedKnowledgeNotes(notes: KnowledgeNote[]): KnowledgeNote[] {
  return notes.filter((note) => !note.archived && needsKnowledgeVerification(note));
}

export function chunkKnowledgeBatch<T>(items: T[], size = KNOWLEDGE_VERIFY_BATCH_LIMIT): T[][] {
  const limit = Math.max(1, Math.min(KNOWLEDGE_VERIFY_BATCH_LIMIT, Math.floor(size) || KNOWLEDGE_VERIFY_BATCH_LIMIT));
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += limit) {
    chunks.push(items.slice(index, index + limit));
  }
  return chunks;
}

export function buildBatchVerificationPayload(notes: KnowledgeNote[]) {
  return {
    notes: notes.slice(0, KNOWLEDGE_VERIFY_BATCH_LIMIT).map((note) => ({
      id: note.id,
      ...buildVerificationPayload(note),
    })),
  };
}

export interface KnowledgeBatchVerifyResult {
  id: string;
  ok: boolean;
  review?: KnowledgeAiReview;
  error?: string;
  message?: string;
}

export function normalizeBatchVerificationResponse(raw: any): KnowledgeBatchVerifyResult[] {
  const results = Array.isArray(raw?.results) ? raw.results : [];
  return results
    .map((entry: any): KnowledgeBatchVerifyResult | null => {
      const id = String(entry?.id || '').trim();
      if (!id) return null;
      if (entry?.ok) {
        const review = normalizeAiReviewResponse(
          entry.review ?? entry,
          entry.review?.aiProvider || entry.review?.provider || entry.aiProvider,
        );
        if (review) return { id, ok: true, review };
        return {
          id,
          ok: false,
          error: 'bad_ai_response',
          message: String(entry?.message || 'ИИ вернул ответ в неожиданном формате.'),
        };
      }
      return {
        id,
        ok: false,
        error: String(entry?.error || 'verify_failed'),
        message: String(entry?.message || 'Не удалось проверить заметку.'),
      };
    })
    .filter((entry: KnowledgeBatchVerifyResult | null): entry is KnowledgeBatchVerifyResult => Boolean(entry));
}

/** Применяет успешный разбор к заметке, отмечая время проверки. */
export function applyKnowledgeVerification(
  note: KnowledgeNote,
  review: KnowledgeAiReview,
): KnowledgeNote {
  return {
    ...note,
    aiReview: review,
    lastVerifiedAt: review.createdAt,
    status: reviewHasConcerns(review) ? 'needs_review' : 'ai_checked',
  };
}

/* ------------------------------------------------------------------ */
/* Проверка ИИ: нормализация ответа сервера                            */
/* ------------------------------------------------------------------ */

export function buildVerificationPayload(note: Pick<KnowledgeNote, 'title' | 'content' | 'category' | 'tags'>) {
  return {
    title: note.title,
    content: note.content,
    category: note.category,
    tags: note.tags,
  };
}

/** Мягко чистит ответ ИИ: не доверяем форме, но сохраняем смысл. */
export function normalizeAiReviewResponse(raw: any, provider?: string): KnowledgeAiReview | null {
  if (!raw || typeof raw !== 'object') return null;
  const claims = Array.isArray(raw.claims) ? raw.claims : [];
  const normalizedClaims: KnowledgeClaimReview[] = claims
    .map((claim: any, index: number): KnowledgeClaimReview | null => {
      const quote = String(claim?.quote || '').trim();
      if (!quote) return null;
      const verdict = ['supported', 'mixed', 'unsupported', 'personal', 'unverified'].includes(String(claim?.verdict))
        ? (claim.verdict as KnowledgeClaimVerdict)
        : 'unverified';
      const evidence = String(claim?.evidenceLevel || 'unverified') as KnowledgeEvidenceLevel;
      return {
        id: knowledgeId(`claim${index}`),
        quote: quote.slice(0, 500),
        verdict,
        evidenceLevel: isEvidenceLevel(evidence) ? evidence : 'unverified',
        explanation: String(claim?.explanation || '').trim().slice(0, 2000),
        suggestedRewrite: String(claim?.suggestedRewrite || '').trim().slice(0, 2000) || undefined,
        sources: sanitizeSources(claim?.sources),
      };
    })
    .filter((claim: KnowledgeClaimReview | null): claim is KnowledgeClaimReview => Boolean(claim))
    .slice(0, 20);

  if (!normalizedClaims.length && !raw.summary) return null;
  return {
    id: knowledgeId('review'),
    createdAt: new Date().toISOString(),
    mode: raw.mode === 'retrieval' ? 'retrieval' : 'model',
    provider: provider || (raw.aiProvider ? String(raw.aiProvider) : raw.provider ? String(raw.provider) : undefined),
    summary: String(raw.summary || '').trim().slice(0, 3000),
    claims: normalizedClaims,
    disclaimer: String(raw.disclaimer || '').trim().slice(0, 1000) || undefined,
  };
}

export function reviewHasConcerns(review?: KnowledgeAiReview | null): boolean {
  if (!review) return false;
  return review.claims.some(
    (claim) => claim.verdict === 'mixed' || claim.verdict === 'unsupported' || claim.verdict === 'unverified',
  );
}

/* ------------------------------------------------------------------ */
/* Примеры для пустого экрана                                          */
/* ------------------------------------------------------------------ */

export interface KnowledgeStarter {
  id: string;
  label: string;
  title: string;
  content: string;
  category: KnowledgeCategory;
  tags: string[];
}

/**
 * Не научные «истины», а черновики для проверки: формулировки намеренно
 * осторожные, чтобы ИИ и пользователь могли уточнить детали.
 */
export const KNOWLEDGE_STARTERS: KnowledgeStarter[] = [
  {
    id: 'starter_sauna',
    label: 'Сауна после лёгкой тренировки',
    title: 'Сауна после лёгкой тренировки',
    content:
      'После лёгкой тренировки сауна может быть способом расслабиться и улучшить субъективное восстановление. Тепловое воздействие повышает пульс и потоотделение, поэтому важно восполнить воду и электролиты.\n\nНе стоит идти в сауну при температуре, признаках болезни, сильном обезвоживании, алкогольном опьянении или плохом самочувствии. Если после тренировки были тяжёлые нагрузки, лучше сначала отдохнуть и поесть.\n\nЛичный опыт: 2 захода по 10–15 минут с перерывом помогают мне расслабиться. Это не «лечит» микротравмы и не заменяет сон и питание.',
    category: 'recovery',
    tags: ['сауна', 'восстановление', 'вода'],
  },
  {
    id: 'starter_hamam',
    label: 'Хамам после тяжёлой тренировки',
    title: 'Хамам после тяжёлой тренировки',
    content:
      'После тяжёлой тренировки хамам может помочь расслабиться и снизить субъективное напряжение. Однако утверждение, что он «разгружает ЦНС» или ускоряет восстановление мышц, требует осторожности: доказательства в основном касаются ощущений и кровотока, а не ускоренного восстановления.\n\nЕсли пульс в покое повышен, есть головокружение, тошнота, признаки обезвоживания или недомогание, баню лучше отложить. После очень тяжёлой сессии разумнее сначала поесть, попить и отдохнуть.',
    category: 'recovery',
    tags: ['хамам', 'баня', 'восстановление'],
  },
  {
    id: 'starter_carbs',
    label: 'Углеводы перед тренировкой',
    title: 'Углеводы перед тренировкой',
    content:
      'Углеводы перед тренировкой помогают поддержать уровень глюкозы и запасы гликогена. Если тренировка длинная или интенсивная, а приём пищи был давно, небольшой перекус за 1–2 часа может улучшить самочувствие и работоспособность.\n\nПри дефиците углеводов и гликогена организм сильнее полагается на другие источники энергии, а уровень кортизола может расти. Но фраза «кортизол разрушает белки» — упрощение: гормональный ответ — часть нормальной адаптации, а не катастрофа. Важнее общий рацион, сон и восстановление.',
    category: 'nutrition',
    tags: ['углеводы', 'гликоген', 'кортизол'],
  },
];
