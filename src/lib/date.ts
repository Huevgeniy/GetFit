/**
 * Локальные даты пользователя.
 *
 * Раньше ключи дней брались из `toISOString()` — это UTC. В Красноярске
 * (UTC+7) утренняя запись попадала во «вчера», а вечерняя — в «завтра».
 * Теперь весь дневник, сон, тренировки, замеры и напоминания используют
 * один и тот же локальный ключ YYYY-MM-DD.
 */

const pad = (value: number): string => String(value).padStart(2, '0');

/** Локальная дата в формате YYYY-MM-DD. */
export function localDayKey(value: Date = new Date()): string {
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

/** Дата на N дней раньше/позже локального дня. */
export function addLocalDays(value: Date, days: number): Date {
  const next = new Date(value.getFullYear(), value.getMonth(), value.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

/** Локальный ключ дня со сдвигом в днях. */
export function localDayKeyOffset(days: number, from: Date = new Date()): string {
  return localDayKey(addLocalDays(from, days));
}

/** Разбирает YYYY-MM-DD как локальную полночь, а не UTC. */
export function parseLocalDayKey(key: string | null | undefined): Date | null {
  if (!key) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(key));
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** ISO-строка или ключ дня → локальный ключ дня. */
export function localDayKeyFromValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : localDayKey(parsed);
}

/** ISO-день недели: 1 — понедельник, 7 — воскресенье. */
export function isoWeekday(value: Date = new Date()): number {
  const day = value.getDay();
  return day === 0 ? 7 : day;
}

const WEEKDAYS_RU = [
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
  'Воскресенье',
];

const WEEKDAY_ALIASES: Record<string, number> = {
  пн: 1,
  понедельник: 1,
  вт: 2,
  вторник: 2,
  ср: 3,
  среда: 3,
  чт: 4,
  четверг: 4,
  пт: 5,
  пятница: 5,
  сб: 6,
  суббота: 6,
  вс: 7,
  воскресенье: 7,
};

/** Название сегодняшнего дня по-русски. */
export function todayWeekdayRu(value: Date = new Date()): string {
  return WEEKDAYS_RU[isoWeekday(value) - 1];
}

/**
 * Подходит ли план на сегодня. Понимает названия дней, «Сегодня»,
 * «Любой день» и списки через запятую/слэш.
 */
export function scheduledDayMatches(
  scheduledDay: string | undefined,
  value: Date = new Date(),
): boolean {
  const raw = String(scheduledDay || '').trim().toLowerCase();
  if (!raw) return true;
  if (raw.includes('любой') || raw.includes('каждый') || raw.includes('сегодня')) return true;

  const today = isoWeekday(value);
  const tokens = raw
    .replace(/ё/g, 'е')
    .split(/[,/|]+|\s+и\s+/)
    .map((token) => token.trim())
    .filter(Boolean);

  return tokens.some((token) => {
    const normalized = token.replace(/ё/g, 'е');
    if (WEEKDAY_ALIASES[normalized] === today) return true;
    // «Понедельник/Четверг» уже разбит, но на всякий случай ищем вхождение.
    return Object.entries(WEEKDAY_ALIASES).some(
      ([name, day]) => day === today && normalized.includes(name),
    );
  });
}

/** Дата для input[type=date] — всегда локальный день. */
export function localDateInputValue(value: Date = new Date()): string {
  return localDayKey(value);
}

/** Человекочитаемая локальная дата: «4 декабря». */
export function formatLocalDayLabel(key: string, withYear = false): string {
  const date = parseLocalDayKey(key);
  if (!date) return key;
  try {
    return date.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      ...(withYear ? { year: 'numeric' } : {}),
    });
  } catch {
    return key;
  }
}

/** Часовой пояс устройства. */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Смещение устройства от UTC в минутах (Красноярск = +420). */
export function deviceUtcOffsetMinutes(value: Date = new Date()): number {
  return -value.getTimezoneOffset();
}
