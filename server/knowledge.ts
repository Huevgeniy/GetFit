/**
 * Чистые функции заметок для Telegram-бота.
 *
 * Здесь нет обращений к сети и хранилищу: только поиск, разбор команды
 * «запиши в заметки» (и старая формулировка «в базу знаний») и
 * человекочитаемое расписание напоминаний.
 * Это позволяет тестировать логику отдельно от Express и Telegram API.
 */
import crypto from 'node:crypto';

export const KNOWLEDGE_CATEGORY_LABELS: Record<string, string> = {
  recovery: 'Восстановление',
  nutrition: 'Питание',
  training: 'Тренировки',
  supplements: 'Добавки',
  sleep: 'Сон',
  health: 'Здоровье',
  other: 'Другое',
};

const WEEKDAY_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export function knowledgeSearchText(value: unknown): string {
  return String(value || '')
    .toLocaleLowerCase('ru-RU')
    .replace(/ё/g, 'е')
    .trim();
}

/** Поиск по заголовку, тексту, тегам и названиям источников. */
export function noteMatchesText(note: any, query: string): boolean {
  const needle = knowledgeSearchText(query);
  if (!needle) return true;
  const sources = Array.isArray(note?.sources)
    ? note.sources.map((source: any) => source?.title || '').join(' ')
    : '';
  const haystack = knowledgeSearchText(
    [note?.title, note?.content, Array.isArray(note?.tags) ? note.tags.join(' ') : '', sources].join(' '),
  );
  return needle.split(/\s+/).every((part) => haystack.includes(part));
}

/** Короткое описание расписания для /remind. */
export function knowledgeScheduleLabel(reminder: any): string {
  const time = String(reminder?.time || '').trim();
  if (reminder?.kind === 'pre_workout') return 'перед тренировкой';
  if (reminder?.kind === 'post_workout') return 'после тренировки';
  if (reminder?.kind === 'once') return `разово ${reminder?.date || '—'}${time ? ` в ${time}` : ''}`;
  if (reminder?.kind === 'weekdays') {
    const days = Array.isArray(reminder?.weekdays)
      ? reminder.weekdays.map((day: number) => WEEKDAY_SHORT[day - 1]).filter(Boolean).join(', ')
      : '';
    return `${days || 'каждый день'}${time ? ` в ${time}` : ''}`;
  }
  return `каждый день${time ? ` в ${time}` : ''}`;
}

export function knowledgeNoteId(): string {
  return `note_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

/**
 * «Запиши в заметки: …» (или «в базу знаний») → текст черновика.
 * null — это не команда создания заметки; пустая строка — команда без текста.
 */
export function parseKnowledgeDraftCommand(text: string): string | null {
  const match = text.match(
    /^(?:запиши|запишите|сохрани|сохраните|добавь|добавьте|зафиксируй|зафиксируйте|создай|создайте)\s+(?:в\s+)?(?:баз[а-яё]*\s+знаний|шпаргалк[уе]|заметк[уи])\s*[:,—–-]?\s*([\s\S]*)$/i,
  );
  if (!match) return null;
  return String(match[1] || '').trim();
}

export function knowledgeCategoryFor(text: string): string {
  if (/саун|бан[яю]|хамам|восстанов|расслаб|пульс/i.test(text)) return 'recovery';
  if (/углевод|белк|жир|клетчат|вод[аыу]|еда|питан|калор/i.test(text)) return 'nutrition';
  if (/креатин|кофеин|витамин|добавк|протеин|омега/i.test(text)) return 'supplements';
  if (/сон|спать|бессонниц/i.test(text)) return 'sleep';
  if (/врач|давлен|болезн|температур|травм|противопоказ|здоров/i.test(text)) return 'health';
  if (/жим|присед|тяг|подход|техник|трениров|цикл|размин/i.test(text)) return 'training';
  return 'other';
}

/** Черновик в формате KnowledgeNote: клиент нормализует его при синхронизации. */
export function buildKnowledgeDraft(text: string): any {
  const content = text.trim();
  const firstLine = content.split(/\r?\n/).find((line) => line.trim())?.trim() || content;
  const firstSentence = firstLine.split(/(?<=[.!?])\s/)[0].replace(/[.!?]+$/, '').trim();
  const title = (firstSentence || 'Заметка из Telegram').slice(0, 80);
  const category = knowledgeCategoryFor(content);
  const now = new Date().toISOString();
  const tags = ['из telegram'];
  return {
    id: knowledgeNoteId(),
    title,
    content,
    category,
    tags,
    status: 'draft',
    archived: false,
    pinned: false,
    linkedExerciseIds: [],
    linkedCycleIds: [],
    sources: [],
    aiReview: null,
    createdAt: now,
    updatedAt: now,
    revisions: [
      {
        id: `rev_${Date.now().toString(36)}`,
        createdAt: now,
        reason: 'created',
        snapshot: { title, content, category, tags, sources: [] },
      },
    ],
  };
}
