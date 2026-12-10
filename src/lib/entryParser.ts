/**
 * Разбор свободного текста в черновик записи.
 *
 * Используется на сервере как fallback, когда Gemini/Groq недоступны,
 * и на клиенте, если запрос к ИИ не удался. Ничего не сохраняет:
 * результат только заполняет форму, которую подтверждает человек.
 */
import { localDayKey, localDayKeyOffset } from './date';

export type EntryParseContext =
  | 'progress'
  | 'workout'
  | 'record'
  | 'performance'
  | 'measurement'
  | 'inbody';

export type ParsedEntryKind =
  | 'workout'
  | 'record'
  | 'cardio'
  | 'complex'
  | 'measurement'
  | 'inbody';

export interface ParsedEntrySet {
  weightKg?: number;
  reps: number;
  /** Отдых после подхода, секунды. */
  restSeconds?: number;
}

export interface ParsedEntryExercise {
  name: string;
  sets: ParsedEntrySet[];
}

export interface ParsedComplexComponentDraft {
  kind: 'strength' | 'bodyweight' | 'cardio';
  name: string;
  sets?: number;
  reps?: number;
  totalReps?: number;
  weightKg?: number;
  addedWeightKg?: number;
  distanceM?: number;
  timeSeconds?: number;
  note?: string;
}

export type ParsedRecordCategory = 'strength' | 'cardio' | 'complex' | 'other';

export interface ParsedEntryDraft {
  kind: ParsedEntryKind;
  confidence: number;
  date?: string;
  title?: string;
  note?: string;
  /** Силовая тренировка. */
  exercises?: ParsedEntryExercise[];
  durationMinutes?: number;
  /** Кардио и комплексы. */
  variantName?: string;
  timeSeconds?: number;
  /** Отдых между подходами/блоками, секунды. */
  restSeconds?: number;
  distanceM?: number;
  rounds?: number;
  components?: ParsedComplexComponentDraft[];
  /** Рекорд профиля. */
  category?: ParsedRecordCategory;
  metric?: string;
  valueText?: string;
  targetReps?: number;
  targetWeightKg?: number;
  /** Замеры тела: ключи BodyMetricKey + weightKg. */
  measurements?: Record<string, number>;
  /** Показатели InBody. */
  inbody?: Record<string, number>;
}

const NUMBER_WORDS: Record<string, number> = {
  один: 1,
  одна: 1,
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
};

const MONTHS: Array<[RegExp, number]> = [
  [/январ/i, 0],
  [/феврал/i, 1],
  [/март/i, 2],
  [/апрел/i, 3],
  [/ма[йя]/i, 4],
  [/июн/i, 5],
  [/июл/i, 6],
  [/август/i, 7],
  [/сентябр/i, 8],
  [/октябр/i, 9],
  [/ноябр/i, 10],
  [/декабр/i, 11],
];

const BODYWEIGHT_WORDS =
  /подтягиван|отжиман|брусь|приседан|выпад|пресс|планк|турник|скакалк|берпи|burpee|dip|pull.?up|push.?up/i;

const CARDIO_WORDS =
  /бег|пробеж|забег|кросс|плаван|велос|велотренаж|ходьб|гребл|кардио|эллипс|скакалк|лыж|коньк|run|bike|swim|row/i;

const STRENGTH_WORDS =
  /жим|присед|станов|тяга|подъем|подъём|развод|сгибан|разгибан|подтягиван|отжиман|брусь|штанга|гантел|блок|трос|машина|смит|рывок|толчок/i;

const COMPLEX_WORDS = /комплекс|круг|раунд|cindy|амрап|amrap|wod|кроссфит|меткон/i;

const RECORD_WORDS = /рекорд|личн(?:ый|ого) максимум|лучш|побил|максимальн|макс(?![а-яё])|1пм|1 пм/i;

const INBODY_WORDS =
  /inbody|инбоди|биоимпеданс|висцерал|bmr|базальн|склетно|скелетно|smm|минерал|протеин|общая вода|жировая масс|процент жира/i;

const MEASUREMENT_WORDS = /талия|грудь|шея|плеч|бицепс|предплеч|бедро|бедра|голень|лодыжк|запяст|обхват|замер|см(?![а-яё])/i;

const cleanNumber = (value: string | undefined): number | undefined => {
  if (!value) return undefined;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : undefined;
};

const round = (value: number, digits = 1): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const wordsToDigits = (text: string): string => {
  let next = text;
  for (const [word, digit] of Object.entries(NUMBER_WORDS)) {
    next = next.replace(
      new RegExp(`(^|[^а-яё])${word}(?=[^а-яё]|$)`, 'gi'),
      (_, prefix: string) => `${prefix}${digit}`,
    );
  }
  return next;
};

export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
  }
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

function parseDate(text: string, today: string): string | undefined {
  const iso = text.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) {
    return `${iso[1]}-${String(Number(iso[2])).padStart(2, '0')}-${String(Number(iso[3])).padStart(2, '0')}`;
  }
  if (/позавчера/i.test(text)) return localDayKeyOffset(-2);
  if (/вчера/i.test(text)) return localDayKeyOffset(-1);
  if (/сегодня/i.test(text)) return today;

  const dotted = text.match(/\b(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\b/);
  if (dotted) {
    const after = text.slice((dotted.index || 0) + dotted[0].length);
    // «10/8/6» в подходе — это повторения, а не дата.
    const looksLikeSetSequence = !dotted[3] && /^\s*[./]\s*\d/.test(after);
    if (!looksLikeSetSequence) {
      const day = Number(dotted[1]);
      const month = Number(dotted[2]);
      let year = dotted[3] ? Number(dotted[3]) : Number(today.slice(0, 4));
      if (year < 100) year += 2000;
      if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
        return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
  }

  const named = text.match(/\b(\d{1,2})\s+([а-яё]+)/i);
  if (named) {
    const month = MONTHS.find(([pattern]) => pattern.test(named[2]))?.[1];
    if (month !== undefined) {
      const day = Number(named[1]);
      const year = Number(today.slice(0, 4));
      if (day >= 1 && day <= 31) {
        return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
  }
  return undefined;
}

function parseTimeSeconds(text: string): number | undefined {
  const clock = text.match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/);
  if (clock) {
    const first = Number(clock[1]);
    const second = Number(clock[2]);
    const third = clock[3] ? Number(clock[3]) : undefined;
    if (third !== undefined) return first * 3600 + second * 60 + third;
    return first * 60 + second;
  }

  let seconds = 0;
  let matched = false;
  const hourMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:час[а-яё]*|ч)(?![а-яё])/i);
  if (hourMatch) {
    seconds += (cleanNumber(hourMatch[1]) || 0) * 3600;
    matched = true;
  }
  const minuteMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:мин[а-яё]*|минут[а-яё]*)(?![а-яё])/i);
  if (minuteMatch) {
    seconds += (cleanNumber(minuteMatch[1]) || 0) * 60;
    matched = true;
  }
  const secondMatch = text.match(/(\d+)\s*(?:сек[а-яё]*|с)(?![а-яё])/i);
  if (secondMatch) {
    seconds += Number(secondMatch[1]) || 0;
    matched = true;
  }
  return matched && seconds > 0 ? Math.round(seconds) : undefined;
}

function parseDistanceM(text: string): number | undefined {
  const km = text.match(/(\d+(?:[.,]\d+)?)\s*(?:км|km)(?![а-яёa-z])/i);
  if (km) {
    const value = cleanNumber(km[1]);
    return value !== undefined ? Math.round(value * 1000) : undefined;
  }
  const meters = text.match(/(\d+(?:[.,]\d+)?)\s*(?:м|m)(?![а-яёa-z])/i);
  if (meters) {
    const value = cleanNumber(meters[1]);
    return value !== undefined ? Math.round(value) : undefined;
  }
  return undefined;
}

function parseRounds(text: string): number | undefined {
  const match = text.match(/(\d+)\s*(?:раунд[а-яё]*|круг[а-яё]*|rounds?)(?![а-яёa-z])/i);
  if (match) return Number(match[1]);
  return undefined;
}

function parseDurationMinutes(text: string): number | undefined {
  const hours = text.match(/(\d+(?:[.,]\d+)?)\s*(?:час[а-яё]*|ч)(?![а-яё])/i);
  const minutes = text.match(/(\d+)\s*(?:мин[а-яё]*|минут[а-яё]*)(?![а-яё])/i);
  if (!hours && !minutes) return undefined;
  const total = (cleanNumber(hours?.[1]) || 0) * 60 + (Number(minutes?.[1]) || 0);
  return total > 0 ? Math.round(total) : undefined;
}

const restSecondsFrom = (match: RegExpMatchArray | null): number | undefined => {
  if (!match) return undefined;
  const value = cleanNumber(match[1]);
  if (value === undefined || value <= 0) return undefined;
  const unit = (match[2] || '').toLowerCase();
  const seconds = unit.startsWith('час')
    ? value * 3600
    : unit.startsWith('сек') || unit === 'с'
      ? value
      : value * 60;
  return Math.round(seconds);
};

/** «4 мин отдых», «отдых 90 секунд», «перерыв между подходами 2 минуты». */
function parseRestSeconds(text: string): number | undefined {
  return (
    restSecondsFrom(
      text.match(
        /(\d+(?:[.,]\d+)?)\s*(час[а-яё]*|мин[а-яё]*|сек[а-яё]*|с)(?![а-яёa-z])[^.;\n]{0,25}?(?:отдых|перерыв|rest)/i,
      ),
    ) ||
    restSecondsFrom(
      text.match(
        /(?:отдых|перерыв|rest)[^.;\d\n]{0,35}(\d+(?:[.,]\d+)?)\s*(час[а-яё]*|мин[а-яё]*|сек[а-яё]*|с)(?![а-яёa-z])/i,
      ),
    )
  );
}

/** Убирает отдых из текста, чтобы «4 мин отдых» не стала длительностью. */
function stripRestClauses(text: string): string {
  return text
    .replace(
      /\d+(?:[.,]\d+)?\s*(?:час[а-яё]*|мин[а-яё]*|сек[а-яё]*|с)\s*(?:отдых[а-яё]*|перерыв[а-яё]*|rest)/gi,
      ' ',
    )
    .replace(
      /(?:отдых[а-яё]*|перерыв[а-яё]*|rest)[^,;.\n]{0,45}?\d+(?:[.,]\d+)?\s*(?:час[а-яё]*|мин[а-яё]*|сек[а-яё]*|с)(?![а-яёa-z])/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalName(raw: string, fallback = 'Упражнение'): string {
  let text = raw
    .replace(/^(?:я\s+)?(?:сделал[аи]?|выполнил[аи]?|записал[аи]?|добавь|добавить|внес[её]м?)\s+/i, '')
    .replace(/^[:;,.\s-]+|[:;,.\s-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return fallback;
  if (/подтягиван|турник|pull.?up/i.test(text)) return 'Подтягивания';
  if (/отжиман|push.?up/i.test(text)) return 'Отжимания';
  if (/брусь|dip/i.test(text)) return 'Брусья';
  if (/приседан|squat/i.test(text)) return 'Приседания';
  if (/выпад|lunge/i.test(text)) return 'Выпады';
  if (/планк|plank/i.test(text)) return 'Планка';
  if (/пресс|скручиван|sit.?up/i.test(text)) return 'Пресс';
  if (/берпи|burpee/i.test(text)) return 'Берпи';
  if (/скакалк|jump.?rope/i.test(text)) return 'Скакалка';
  if (/станов|deadlift/i.test(text)) return 'Становая тяга';
  if (/^бег|пробеж|забег|кросс(?![а-яё])|run(?![a-z])/i.test(text)) return 'Бег';
  if (/плаван|swim/i.test(text)) return 'Плавание';
  if (/велос|велотренаж|bike|cycling/i.test(text)) return 'Велосипед';
  if (/ходьб|walk/i.test(text)) return 'Ходьба';
  if (/гребл|row/i.test(text) && !/штан|блок/i.test(text)) return 'Гребля';
  if (/жим/i.test(text)) {
    const cleaned = text
      .replace(/\b\d+(?:[.,]\d+)?\b/g, '')
      .replace(/(?:кг|kg|повт[а-яё]*|раз(?:а|ов)?|подход[а-яё]*|на|x|х|×|\*)(?![а-яёa-z])/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : 'Жим';
  }
  text = text
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:кг|kg|повтор[а-яё]*|раз(?:а|ов)?|подход[а-яё]*|сек[а-яё]*|мин[а-яё]*)(?![а-яёa-z])/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return fallback;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function parseReps(text: string): number | undefined {
  const explicit = text.match(/(\d+)\s*(?:повтор[а-яё]*|раз(?:а|ов)?|reps?)(?![а-яёa-z])/i);
  if (explicit) return Number(explicit[1]);
  return undefined;
}

function parseSets(text: string): number | undefined {
  const explicit = text.match(/(\d+)\s*(?:подход[а-яё]*|sets?)(?![а-яёa-z])/i);
  if (explicit) return Number(explicit[1]);
  return undefined;
}

/** «3×10», «3 х 10», «3 подхода по 10». */
function parseSetsAndReps(text: string): { sets?: number; reps?: number } {
  const pairs = [
    text.match(/(\d+)\s*[xх×*]\s*(\d+)/i),
    text.match(/(\d+)\s*(?:подход[а-я]*)\s*(?:по|на)?\s*(\d+)/i),
  ];
  for (const match of pairs) {
    if (!match) continue;
    const sets = Number(match[1]);
    const reps = Number(match[2]);
    if (sets > 0 && sets <= 50 && reps > 0 && reps <= 500) return { sets, reps };
  }
  return {};
}

/**
 * Последовательность подходов: «1 подход 10 раз, потом 7 и потом 6»,
 * «3 подхода: 10/8/6», «подходы 12, 10, 8». Возвращает только явный
 * список из двух и более чисел, иначе пусто — сработает обычный разбор.
 */
function parseSetSequence(text: string): number[] {
  const normalized = stripRestClauses(text).toLowerCase();
  const markers = [...normalized.matchAll(/(?:подход[а-яё]*|сет[а-яё]*)\s*[:№]?\s*/g)];
  if (markers.length === 0) return [];
  const marker = markers[markers.length - 1];
  let tail = normalized.slice((marker.index || 0) + marker[0].length);
  // Не захватываем вес и отдых, если они оказались после списка.
  tail = tail.split(/\d+(?:[.,]\d+)?\s*(?:кг|kg)/)[0];
  tail = tail.split(/(?:\d+(?:[.,]\d+)?\s*)?(?:мин[а-яё]*|сек[а-яё]*|час[а-яё]*)(?![а-яёa-z])/)[0];
  const numbers = [...tail.matchAll(/\d{1,3}/g)]
    .map((match) => Number(match[0]))
    .filter((value) => value > 0 && value <= 500);
  return numbers.length >= 2 ? numbers.slice(0, 30) : [];
}

interface WeightReps {
  weightKg?: number;
  reps?: number;
  setCount?: number;
}

function parseWeightAndReps(text: string): WeightReps {
  const normalized = text.replace(/×/g, 'x');
  const weightFirst = normalized.match(
    /(\d+(?:[.,]\d+)?)\s*(?:кг|kg)\s*(?:x|х|\*|на)\s*(\d+)/i,
  );
  if (weightFirst) {
    return {
      weightKg: cleanNumber(weightFirst[1]),
      reps: Number(weightFirst[2]),
    };
  }
  const weightSecond = normalized.match(
    /(\d+)\s*(?:повт|раз)\s*(?:с|на)?\s*(\d+(?:[.,]\d+)?)\s*(?:кг|kg)/i,
  );
  if (weightSecond) {
    return {
      reps: Number(weightSecond[1]),
      weightKg: cleanNumber(weightSecond[2]),
    };
  }
  const pair = normalized.match(
    /(\d+(?:[.,]\d+)?)\s*(?:x|х|\*|на)\s*(\d+)/i,
  );
  if (pair) {
    const left = cleanNumber(pair[1]);
    const right = Number(pair[2]);
    if (left !== undefined && right > 0) {
      // 80×8 — вес и повторы; 3×10 — подходы и повторы.
      if (left > 0 && left <= 20 && right >= 3 && /подход/i.test(normalized)) {
        return { setCount: left, reps: right };
      }
      return { weightKg: left, reps: right };
    }
  }
  const weightOnly = normalized.match(/(\d+(?:[.,]\d+)?)\s*(?:кг|kg)(?![а-яёa-z])/i);
  const repsOnly = parseReps(normalized);
  return {
    weightKg: cleanNumber(weightOnly?.[1]),
    reps: repsOnly,
  };
}

function looksLikeDescriptor(chunk: string): boolean {
  const text = chunk.trim();
  if (!text) return false;
  return (
    /^(?:отдых|перерыв|темп|пульс|самочувств|заметк|коммент)/i.test(text) ||
    /^\d+\s*(?:подход|сет)/i.test(text) ||
    /^\d+\s*(?:мин|сек|час)/i.test(text)
  );
}

function splitChunks(text: string): string[] {
  return text
    .split(/[\n;]+/)
    .flatMap((part) =>
      part.split(/,(?=\s*(?!(?:потом|затем|далее|ещ[её])(?![а-яёa-z]))(?:[а-яёa-z]|$))/i),
    )
    .map((part) => part.trim())
    .filter(Boolean);
}

function reconstructChunks(text: string): string[] {
  const result: string[] = [];
  for (const chunk of splitChunks(text)) {
    if (result.length > 0 && looksLikeDescriptor(chunk)) {
      result[result.length - 1] = `${result[result.length - 1]} ${chunk}`;
    } else {
      result.push(chunk);
    }
  }
  return result;
}

const COMPOUND_EXERCISE_WORDS =
  /подтягиван|отжиман|брусь|присед|выпад|пресс|планк|турник|скакалк|берпи|жим|станов|тяг|подъем|подъём|развод|сгибан|разгибан/gi;

const LISTED_EXERCISE_START =
  'брусь|подтягиван|отжиман|присед[а-яё]*|выпад|пресс|планк|турник|скакалк|берпи|жим|станов|тяг|подъем|подъём|развод|сгибан|разгибан';

const EXERCISE_WORD_FULL = new RegExp(
  `(?:брусь[а-яё]*|подтягиван[а-яё]*|отжиман[а-яё]*|присед[а-яё]*|выпад[а-яё]*|пресс[а-яё]*|планк[а-яё]*|турник[а-яё]*|скакалк[а-яё]*|берпи|жим[а-яё]*|станов[а-яё]*|тяг[а-яё]*|подъем[а-яё]*|подъём[а-яё]*|развод[а-яё]*|сгибан[а-яё]*|разгибан[а-яё]*)`,
  'gi',
);

// «100кг + брусья», «50 подтягиваний и 100 брусьев», «жим 80 и присед 100».
const SEPARATOR_BEFORE_EXERCISE = new RegExp(
  `\\s*(?:\\+|(?:\\s+(?:и|плюс|затем|потом)\\s+))\\s*(?=(?:\\d{1,4}\\s*(?:повтор[а-яё]*|раз(?:а|ов)?)?\\s*)?(?:${LISTED_EXERCISE_START}))`,
  'iu',
);

// «15 подтягиваний 30 брусьев» — без «и», запятой и плюса.
// Разбирается в splitAdjacentExercises с учётом порядка «число до/после».

// Запятая перед количеством и упражнением: «100 брусьев, 50 подтягиваний».
// Пробел после запятой обязателен, чтобы не разрезать десятичные «82,5».
const COMMA_BEFORE_EXERCISE = new RegExp(
  `,\\s+(?=(?:\\d{1,4}\\s*(?:повтор[а-яё]*|раз(?:а|ов)?)?\\s*)?(?:${LISTED_EXERCISE_START}))`,
  'iu',
);

/**
 * «100 отжиманий и 50 подтягиваний», «100 брусьев, 50 подтягиваний» или
 * «жим 80 на 8 и присед 100 на 5» — два упражнения в одном предложении.
 * Разделяем только когда слов упражнений действительно несколько,
 * чтобы не разрезать обычные описания.
 */
function splitAdjacentExercises(chunk: string): string[] {
  const matches = [...chunk.matchAll(EXERCISE_WORD_FULL)];
  if (matches.length < 2) return [chunk];
  const first = matches[0];
  const firstBefore = chunk.slice(0, first.index).trim();
  // Если первое упражнение записано как «15 подтягиваний», то и следующие
  // части начинаем с их числа: «30 брусьев». Если «жим 80», делим по названию.
  const includeNumberBeforeExercise = /(\d{1,4})\s*(?:повтор[а-яё]*|раз(?:а|ов)?)?\s*$/i.test(
    firstBefore,
  );
  const positions: number[] = [];
  for (let index = 1; index < matches.length; index += 1) {
    const match = matches[index];
    let position = match.index || 0;
    while (position > 0 && /\s/.test(chunk[position - 1])) position -= 1;
    if (includeNumberBeforeExercise) {
      const before = chunk.slice(0, position);
      const quantity = before.match(
        /(?:^|\s)(\d{1,4}\s*(?:повтор[а-яё]*|раз(?:а|ов)?)?)\s*$/i,
      );
      if (quantity) {
        position = before.length - quantity[0].length;
        if (chunk[position] === ' ') position += 1;
      }
    }
    if (position > 0) positions.push(position);
  }
  if (positions.length === 0) return [chunk];
  const parts: string[] = [];
  let start = 0;
  for (const position of positions) {
    const part = chunk.slice(start, position).trim();
    if (part) parts.push(part);
    start = position;
  }
  const last = chunk.slice(start).trim();
  if (last) parts.push(last);
  return parts.length > 1 ? parts : [chunk];
}

/**
 * «100 отжиманий и 50 подтягиваний», «100 брусьев, 50 подтягиваний»,
 * «жим 100кг на 10 + брусья 60кг 10» или «15 подтягиваний 30 брусьев».
 * Делим на упражнения только когда слов упражнений действительно несколько.
 */
function splitCompoundExercises(chunks: string[]): string[] {
  return chunks.flatMap((chunk) => {
    const matches = chunk.match(COMPOUND_EXERCISE_WORDS);
    if (!matches || matches.length < 2) return [chunk];
    return chunk
      .split(SEPARATOR_BEFORE_EXERCISE)
      .flatMap(splitAdjacentExercises)
      .flatMap((part) => part.split(COMMA_BEFORE_EXERCISE))
      .map((part) => part.trim())
      .filter(Boolean);
  });
}

function parseWorkoutExercises(text: string): ParsedEntryExercise[] {
  const chunks = splitCompoundExercises(reconstructChunks(wordsToDigits(text)));
  const exercises: ParsedEntryExercise[] = [];
  for (const chunk of chunks) {
    if (
      /^(?:тренировк|дата|сегодня|вчера|заметк|самочувств|отдых)/i.test(chunk) &&
      !STRENGTH_WORDS.test(chunk)
    ) {
      continue;
    }
    if (!STRENGTH_WORDS.test(chunk) && !BODYWEIGHT_WORDS.test(chunk)) continue;
    const { weightKg, reps, setCount } = parseWeightAndReps(chunk);
    const setInfo = parseSetsAndReps(chunk);
    const setSequence = parseSetSequence(chunk);
    const restSeconds = parseRestSeconds(chunk);
    const sets = setSequence.length || setCount || setInfo.sets || parseSets(chunk) || 1;
    const finalReps = setSequence[0] || reps || setInfo.reps || parseReps(chunk) || 1;
    if (sets < 1 || finalReps < 1) continue;
    const name = canonicalName(
      chunk
        .replace(/(\d+(?:[.,]\d+)?)\s*(?:кг|kg)/gi, ' ')
        .replace(/(\d+)\s*(?:повт|раз|подход[а-я]*|сет[а-я]*)/gi, ' ')
        .replace(/\b\d+\s*[xх×*]\s*\d+\b/gi, ' ')
        .replace(/(?:на|по)(?![а-яё])\s*\d+/gi, ' ')
        .replace(/\b\d+(?:[.,]\d+)?\b/g, ' ')
        .replace(/\s+/g, ' '),
    );
    const repsList =
      setSequence.length > 0
        ? setSequence
        : Array.from({ length: Math.min(sets, 30) }, () => finalReps);
    const setList: ParsedEntrySet[] = repsList.map((setReps) => ({
      weightKg,
      reps: setReps,
      ...(restSeconds ? { restSeconds } : {}),
    }));
    exercises.push({ name, sets: setList });
  }
  return exercises;
}

function extractComplexComponents(text: string): ParsedComplexComponentDraft[] {
  const chunks = splitCompoundExercises(reconstructChunks(wordsToDigits(text)));
  const components: ParsedComplexComponentDraft[] = [];

  for (const chunk of chunks) {
    if (/^(?:комплекс|wod|кроссфит)\b/i.test(chunk) && !BODYWEIGHT_WORDS.test(chunk) && !STRENGTH_WORDS.test(chunk)) {
      continue;
    }
    if (
      /^(?:общее время|время|раунд|круг|отдых|заметк|дата|сегодня|вчера)/i.test(chunk) &&
      !BODYWEIGHT_WORDS.test(chunk) &&
      !STRENGTH_WORDS.test(chunk) &&
      !CARDIO_WORDS.test(chunk)
    ) {
      continue;
    }

    // Кардио-блок: «100 м бег», «бег 400 м», «велосипед 5 км».
    if (CARDIO_WORDS.test(chunk) && !STRENGTH_WORDS.test(chunk)) {
      const distanceM = parseDistanceM(chunk);
      const timeSeconds = parseTimeSeconds(chunk);
      const name = canonicalName(chunk);
      if (distanceM || timeSeconds) {
        components.push({ kind: 'cardio', name, distanceM, timeSeconds });
        continue;
      }
    }

    const weight = parseWeightAndReps(chunk);
    const setInfo = parseSetsAndReps(chunk);
    const sets = weight.setCount || setInfo.sets || parseSets(chunk);
    const reps = weight.reps || setInfo.reps || parseReps(chunk);
    const totalReps = !sets && !reps ? parseReps(chunk) : undefined;
    // «100 отжиманий» без слова «повторения» — это количество, а не вес.
    const bodyweightCount = chunk.match(
      /(\d{1,4})\s*(?:повтор[а-яё]*|раз(?:а|ов)?)?\s*(?:подтягиван|отжиман|брусь|приседан|выпад|пресс|планк|турник|скакалк|берпи)/i,
    );

    if (BODYWEIGHT_WORDS.test(chunk) || STRENGTH_WORDS.test(chunk)) {
      const name = canonicalName(
        chunk
          .replace(/(\d+(?:[.,]\d+)?)\s*(?:кг|kg)/gi, ' ')
          .replace(/\b\d+\s*[xх×*]\s*\d+\b/gi, ' ')
          .replace(/\b\d+\s*(?:повтор[а-яё]*|раз(?:а|ов)?|подход[а-яё]*|сет[а-яё]*)(?![а-яёa-z])/gi, ' ')
          .replace(/\s+/g, ' '),
      );
      const isBodyweight = BODYWEIGHT_WORDS.test(name);
      components.push({
        kind: isBodyweight ? 'bodyweight' : 'strength',
        name,
        sets,
        reps: sets ? reps : undefined,
        totalReps: !sets
          ? reps || (bodyweightCount ? Number(bodyweightCount[1]) : undefined)
          : undefined,
        weightKg: isBodyweight ? undefined : weight.weightKg,
        addedWeightKg: isBodyweight ? weight.weightKg : undefined,
      });
      continue;
    }

    const total = reps || totalReps;
    if (total && !sets) {
      components.push({
        kind: 'bodyweight',
        name: canonicalName(chunk),
        totalReps: total,
      });
    }
  }

  return components.slice(0, 20);
}

function parseMeasurements(text: string): Record<string, number> {
  const result: Record<string, number> = {};
  const add = (key: string, pattern: RegExp) => {
    const match = text.match(pattern);
    const value = cleanNumber(match?.[1]);
    if (value !== undefined && value > 0) result[key] = round(value, 1);
  };
  add('weightKg', /(?:вес|масса тела|вешу)\D{0,10}(\d+(?:[.,]\d+)?)\s*(?:кг|kg)?/i);
  add('neckCm', /(?:шея|шеи|шею)\D{0,10}(\d+(?:[.,]\d+)?)/i);
  add('shouldersCm', /(?:плечи|плеч|плечо)\D{0,12}(\d+(?:[.,]\d+)?)/i);
  add('chestCm', /(?:грудь|груди|груд[ья])\D{0,12}(\d+(?:[.,]\d+)?)/i);
  add('waistCm', /(?:талия|талии|талию)\D{0,12}(\d+(?:[.,]\d+)?)/i);
  add('hipsCm', /(?:бедра|бёдра|таз)\D{0,12}(\d+(?:[.,]\d+)?)/i);
  add('bicepLCm', /(?:бицепс|бицепса)\D{0,12}(\d+(?:[.,]\d+)?)/i);
  add('forearmLCm', /(?:предплечь[ея])\D{0,12}(\d+(?:[.,]\d+)?)/i);
  add('thighLCm', /(?:бедро|бедра)\D{0,12}(\d+(?:[.,]\d+)?)/i);
  add('calfLCm', /(?:голень|голени)\D{0,12}(\d+(?:[.,]\d+)?)/i);
  add('wristLCm', /(?:запястье|запястья)\D{0,12}(\d+(?:[.,]\d+)?)/i);
  add('ankleLCm', /(?:лодыжк[аи])\D{0,12}(\d+(?:[.,]\d+)?)/i);
  return result;
}

function parseInBody(text: string): Record<string, number> {
  const result: Record<string, number> = {};
  const add = (key: string, pattern: RegExp) => {
    const match = text.match(pattern);
    const value = cleanNumber(match?.[1]);
    if (value !== undefined && value >= 0) result[key] = round(value, 1);
  };
  add('weightKg', /(?:вес|масса тела)\D{0,10}(\d+(?:[.,]\d+)?)\s*(?:кг|kg)?/i);
  add(
    'skeletalMuscleMassKg',
    /(?:smm|скелетно[- ]?мышечная|скелетная мышц|мышечная масса|мышц[ыа])\D{0,12}(\d+(?:[.,]\d+)?)\s*(?:кг|kg)?/i,
  );
  add('bodyFatMassKg', /(?:жировая масса|масса жира|жир[а]?\s*\(кг\))\D{0,12}(\d+(?:[.,]\d+)?)\s*(?:кг|kg)?/i);
  add('bodyFatPercent', /(?:процент жира|% жира|жир[а]?\s*\(%\)|pbf)\D{0,12}(\d+(?:[.,]\d+)?)\s*%?/i);
  if (result.bodyFatPercent === undefined) {
    const simpleFatPercent = text.match(/жир[а]?\s*(\d+(?:[.,]\d+)?)\s*%/i);
    const value = cleanNumber(simpleFatPercent?.[1]);
    if (value !== undefined && value > 0) result.bodyFatPercent = round(value, 1);
  }
  add('totalBodyWaterL', /(?:вода|общая вода|tbw)\D{0,12}(\d+(?:[.,]\d+)?)\s*(?:л|l|кг|kg)?/i);
  add('proteinKg', /(?:белок|протеин)\D{0,12}(\d+(?:[.,]\d+)?)\s*(?:кг|kg)?/i);
  add('mineralsKg', /(?:минерал[ыа]?)\D{0,12}(\d+(?:[.,]\d+)?)\s*(?:кг|kg)?/i);
  add('visceralFatLevel', /(?:висцеральн[а-я]* жир)\D{0,12}(\d+(?:[.,]\d+)?)/i);
  add('bmrKcal', /(?:bmr|базальн[а-я]* метаболизм)\D{0,12}(\d+(?:[.,]\d+)?)\s*(?:ккал|kcal)?/i);
  add('inBodyScore', /(?:оценка inbody|inbody score|балл inbody)\D{0,12}(\d+(?:[.,]\d+)?)/i);
  return result;
}

function detectKind(text: string, context: EntryParseContext): ParsedEntryKind {
  if (context === 'measurement') return 'measurement';
  if (context === 'inbody') return 'inbody';
  if (INBODY_WORDS.test(text) && /\d/.test(text)) return 'inbody';
  if (MEASUREMENT_WORDS.test(text) && /(?:талия|грудь|шея|плеч|бицепс|предплеч|бедро|голень|лодыжк|запяст|обхват|замер)/i.test(text)) {
    return 'measurement';
  }
  if (COMPLEX_WORDS.test(text)) return 'complex';
  if (context === 'record' || RECORD_WORDS.test(text)) return 'record';
  if (context === 'performance') {
    const components = extractComplexComponents(text);
    if (components.length > 1) return 'complex';
    // Одно упражнение со своим весом («100 подтягиваний за 5 минут») —
    // это тоже комплекс, а не кардио.
    if (components.length === 1 && components[0]?.kind !== 'cardio' && BODYWEIGHT_WORDS.test(text)) {
      return 'complex';
    }
    return 'cardio';
  }
  if (CARDIO_WORDS.test(text) && !STRENGTH_WORDS.test(text)) return 'cardio';
  if (STRENGTH_WORDS.test(text) || BODYWEIGHT_WORDS.test(text)) return 'workout';
  return context === 'workout' ? 'workout' : 'cardio';
}

function buildRecordDraft(
  text: string,
  kind: ParsedEntryKind,
  date: string | undefined,
): ParsedEntryDraft {
  const timeSeconds = parseTimeSeconds(text);
  const distanceM = parseDistanceM(text);
  const rounds = parseRounds(text);
  const { weightKg, reps, setCount } = parseWeightAndReps(text);
  const setInfo = parseSetsAndReps(text);
  const finalReps = reps || setInfo.reps;
  const finalSets = setCount || setInfo.sets;
  const isComplex = kind === 'complex' || COMPLEX_WORDS.test(text);
  const isCardio = kind === 'cardio' || CARDIO_WORDS.test(text);
  const category: ParsedRecordCategory = isComplex
    ? 'complex'
    : isCardio && (distanceM || timeSeconds)
      ? 'cardio'
      : weightKg !== undefined
        ? 'strength'
        : 'other';

  let metric = 'one_rep_max';
  let valueText = '';
  let targetReps: number | undefined;
  let targetWeightKg: number | undefined;

  if (category === 'complex' || category === 'cardio') {
    if (timeSeconds) {
      metric = 'time';
      valueText = formatClock(timeSeconds);
    } else if (distanceM) {
      metric = 'distance';
      valueText = `${round(distanceM / 1000, 2)} км`;
    } else if (rounds) {
      metric = 'rounds';
      valueText = `${rounds} раунд.`;
    }
  } else if (finalReps && weightKg !== undefined) {
    metric = 'weight_for_reps';
    targetReps = finalReps;
    valueText = `${round(weightKg, 1)} кг × ${finalReps}`;
  } else if (weightKg !== undefined) {
    metric = 'one_rep_max';
    valueText = `${round(weightKg, 1)} кг`;
  } else if (REGEXP_REPS_AT_WEIGHT(text)) {
    const repsMatch = text.match(/(\d+)\s*(?:повт|раз)/i);
    const weightMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:кг|kg)/i);
    metric = 'reps_at_weight';
    targetReps = repsMatch ? Number(repsMatch[1]) : undefined;
    targetWeightKg = cleanNumber(weightMatch?.[1]);
    valueText = targetReps ? `${targetReps} повт.` : '';
  } else if (finalReps) {
    metric = 'reps_at_weight';
    targetReps = finalReps;
    targetWeightKg = 0;
    valueText = `${finalReps} повт.`;
  }

  const title = canonicalName(
    text
      .replace(/^рекорд[а-я]*[:\s-]*/i, '')
      .replace(/\b\d{1,2}\s+(?:январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр)[а-яё]*/gi, ' ')
      .replace(/(?:январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр)[а-яё]*\s*\d{1,2}/gi, ' ')
      .replace(/\b\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?\b/g, ' ')
      .replace(/\b(?:сегодня|вчера|позавчера|завтра)\b/gi, ' ')
      .replace(/(\d+(?:[.,]\d+)?)\s*(?:кг|kg)/gi, ' ')
      .replace(/\b\d+\s*[xх×*]\s*\d+\b/gi, ' ')
      .replace(/\b\d+\s*(?:повтор[а-яё]*|раз(?:а|ов)?|подход[а-яё]*)(?![а-яёa-z])/gi, ' ')
      .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/gi, ' ')
      .replace(/\b\d+(?:[.,]\d+)?\s*(?:км|м)(?![а-яёa-z])/gi, ' ')
      .replace(/\s+/g, ' '),
    category === 'cardio' ? 'Кардио' : 'Рекорд',
  );

  return {
    kind: 'record',
    confidence: valueText ? 0.7 : 0.35,
    date,
    title,
    category,
    metric,
    valueText,
    targetReps,
    targetWeightKg,
    note: finalSets ? `Подходов: ${finalSets}` : undefined,
  };
}

const REGEXP_REPS_AT_WEIGHT = (text: string): boolean =>
  /(?:повт|раз).{0,12}(?:кг|kg)|(?:кг|kg).{0,12}(?:повт|раз)/i.test(text);

export function parseEntryText(
  rawText: string,
  context: EntryParseContext = 'progress',
  today = localDayKey(),
): ParsedEntryDraft {
  const original = String(rawText || '').trim();
  if (!original) return { kind: 'workout', confidence: 0 };
  const text = wordsToDigits(original.replace(/ё/gi, 'е'));
  const textWithoutRest = stripRestClauses(text);
  const date = parseDate(text, today);
  const kind = detectKind(text, context);
  const timeSeconds = parseTimeSeconds(textWithoutRest);
  const distanceM = parseDistanceM(text);
  const rounds = parseRounds(textWithoutRest);
  const restSeconds = parseRestSeconds(text);

  if (kind === 'inbody') {
    const inbody = parseInBody(text);
    return {
      kind,
      confidence: Object.keys(inbody).length > 0 ? 0.75 : 0.3,
      date,
      inbody,
      note: original,
    };
  }

  if (kind === 'measurement') {
    const measurements = parseMeasurements(text);
    return {
      kind,
      confidence: Object.keys(measurements).length > 0 ? 0.7 : 0.3,
      date,
      measurements,
      note: original,
    };
  }

  if (kind === 'record') {
    return buildRecordDraft(text, kind, date);
  }

  if (kind === 'complex' || kind === 'cardio') {
    const components = kind === 'complex' ? extractComplexComponents(text) : [];
    const titleText = text
      .replace(/^(?:я\s+)?(?:сделал[аи]?|выполнил[аи]?|записал[аи]?|добавь|добавить|внес[её]м?)\s+/i, '')
      .trim();
    const variantName = canonicalName(
      titleText
        .replace(/^(?:комплекс|кардио|wod)[:\s-]*/i, '')
        .split(/[:\n;]/)[0]
        .replace(/\b\d+(?:[.,]\d+)?\s*(?:км|м|мин[а-яё]*|сек[а-яё]*|час[а-яё]*|кг|повтор[а-яё]*|раз(?:а|ов)?|круг[а-яё]*|раунд[а-яё]*)(?![а-яёa-z])/gi, ' ')
        .replace(/\s+/g, ' '),
      kind === 'complex' ? 'Комплекс' : 'Кардио',
    );
    const title = components.length > 1 && kind === 'complex'
      ? components.map((component) => component.name).slice(0, 3).join(' + ')
      : /^комплекс$/i.test(variantName) && components.length > 0
        ? components.map((component) => component.name).slice(0, 3).join(' + ')
        : kind === 'complex' &&
            /^(?:комплекс|wod|кроссфит|круг[а-яё]*)/i.test(titleText) &&
            components.length > 0
          ? components.map((component) => component.name).slice(0, 3).join(' + ')
          : variantName;
    return {
      kind,
      confidence: Math.min(
        0.9,
        0.35 +
          (timeSeconds ? 0.2 : 0) +
          (distanceM ? 0.15 : 0) +
          (rounds ? 0.1 : 0) +
          (components.length ? 0.1 : 0),
      ),
      date,
      variantName: title,
      title,
      timeSeconds,
      restSeconds,
      distanceM,
      rounds,
      components,
      note: original,
    };
  }

  const exercises = parseWorkoutExercises(text);
  return {
    kind: 'workout',
    confidence: exercises.length > 0 ? 0.65 : 0.3,
    date,
    title: /тренировк/i.test(text) ? 'Тренировка' : undefined,
    durationMinutes: parseDurationMinutes(textWithoutRest),
    restSeconds,
    exercises,
    note: original,
  };
}

const num = (value: unknown, min = 0, max = 100000): number | undefined => {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return undefined;
  return Math.round(parsed * 100) / 100;
};

const str = (value: unknown, limit = 200): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, limit);
  return trimmed || undefined;
};

const validDate = (value: unknown): string | undefined =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;

/** Приводит ответ модели к безопасному черновику, сохраняя локальные подсказки. */
export function normalizeParsedDraft(
  raw: unknown,
  fallback?: ParsedEntryDraft,
): ParsedEntryDraft {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const kinds: ParsedEntryKind[] = [
    'workout',
    'record',
    'cardio',
    'complex',
    'measurement',
    'inbody',
  ];
  const kind = kinds.includes(source.kind as ParsedEntryKind)
    ? (source.kind as ParsedEntryKind)
    : fallback?.kind || 'workout';

  const exercises: ParsedEntryExercise[] = Array.isArray(source.exercises)
    ? source.exercises
        .slice(0, 50)
        .map((item): ParsedEntryExercise | null => {
          if (!item || typeof item !== 'object') return null;
          const exercise = item as Record<string, unknown>;
          const name = str(exercise.name, 120);
          if (!name) return null;
          const rawSets = Array.isArray(exercise.sets) ? exercise.sets : [];
          const sets = rawSets
            .slice(0, 50)
            .map((setItem): ParsedEntrySet | null => {
              if (typeof setItem === 'number') return { reps: Math.round(setItem) };
              if (!setItem || typeof setItem !== 'object') return null;
              const set = setItem as Record<string, unknown>;
              const reps = num(set.reps, 1, 1000);
              if (!reps) return null;
              return {
                weightKg: num(set.weightKg, 0, 2000),
                reps: Math.round(reps),
                restSeconds: num(set.restSeconds, 0, 36000),
              };
            })
            .filter((set): set is ParsedEntrySet => Boolean(set));
          return sets.length > 0 ? { name, sets } : null;
        })
        .filter((exercise): exercise is ParsedEntryExercise => Boolean(exercise))
    : fallback?.exercises;

  const components: ParsedComplexComponentDraft[] = Array.isArray(source.components)
    ? source.components
        .slice(0, 30)
        .map((item): ParsedComplexComponentDraft | null => {
          if (!item || typeof item !== 'object') return null;
          const component = item as Record<string, unknown>;
          const name = str(component.name, 120);
          if (!name) return null;
          const kindValue =
            component.kind === 'strength' || component.kind === 'bodyweight' || component.kind === 'cardio'
              ? component.kind
              : 'strength';
          return {
            kind: kindValue,
            name,
            sets: num(component.sets, 0, 100),
            reps: num(component.reps, 0, 2000),
            totalReps: num(component.totalReps, 0, 5000),
            weightKg: num(component.weightKg, 0, 2000),
            addedWeightKg: num(component.addedWeightKg, 0, 2000),
            distanceM: num(component.distanceM, 0, 1000000),
            timeSeconds: num(component.timeSeconds, 0, 360000),
            note: str(component.note, 300),
          };
        })
        .filter((component): component is ParsedComplexComponentDraft => Boolean(component))
    : fallback?.components;

  const measurements: Record<string, number> = {};
  if (source.measurements && typeof source.measurements === 'object') {
    for (const [key, value] of Object.entries(source.measurements as Record<string, unknown>)) {
      const number = num(value, 0, 10000);
      if (number !== undefined && /^(weightKg|[a-zA-Z]+Cm)$/.test(key)) measurements[key] = number;
    }
  }

  const inbody: Record<string, number> = {};
  if (source.inbody && typeof source.inbody === 'object') {
    const inbodyKeys = new Set([
      'weightKg',
      'skeletalMuscleMassKg',
      'bodyFatMassKg',
      'bodyFatPercent',
      'totalBodyWaterL',
      'proteinKg',
      'mineralsKg',
      'visceralFatLevel',
      'bmrKcal',
      'inBodyScore',
    ]);
    for (const [key, value] of Object.entries(source.inbody as Record<string, unknown>)) {
      const number = num(value, 0, 100000);
      if (number !== undefined && inbodyKeys.has(key)) inbody[key] = number;
    }
  }

  const categoryValues: ParsedRecordCategory[] = ['strength', 'cardio', 'complex', 'other'];
  const merged: ParsedEntryDraft = {
    kind,
    confidence: Math.max(0, Math.min(1, num(source.confidence, 0, 1) ?? fallback?.confidence ?? 0.5)),
    date: validDate(source.date) || fallback?.date,
    title: str(source.title, 160) || fallback?.title,
    note: str(source.note, 1000) || fallback?.note,
    exercises: exercises && exercises.length > 0 ? exercises : fallback?.exercises,
    durationMinutes: num(source.durationMinutes, 0, 600) ?? fallback?.durationMinutes,
    variantName: str(source.variantName, 160) || fallback?.variantName,
    timeSeconds: num(source.timeSeconds, 0, 360000) ?? fallback?.timeSeconds,
    restSeconds: num(source.restSeconds, 0, 86400) ?? fallback?.restSeconds,
    distanceM: num(source.distanceM, 0, 1000000) ?? fallback?.distanceM,
    rounds: num(source.rounds, 0, 1000) ?? fallback?.rounds,
    components: components && components.length > 0 ? components : fallback?.components,
    category: categoryValues.includes(source.category as ParsedRecordCategory)
      ? (source.category as ParsedRecordCategory)
      : fallback?.category,
    metric: str(source.metric, 40) || fallback?.metric,
    valueText: str(source.valueText, 120) || fallback?.valueText,
    targetReps: num(source.targetReps, 0, 10000) ?? fallback?.targetReps,
    targetWeightKg: num(source.targetWeightKg, 0, 2000) ?? fallback?.targetWeightKg,
    measurements:
      Object.keys(measurements).length > 0 ? measurements : fallback?.measurements,
    inbody: Object.keys(inbody).length > 0 ? inbody : fallback?.inbody,
  };

  const hasContent =
    (merged.exercises || []).length > 0 ||
    (merged.components || []).length > 0 ||
    Boolean(merged.valueText) ||
    Boolean(merged.timeSeconds) ||
    Boolean(merged.distanceM) ||
    Boolean(merged.rounds) ||
    Object.keys(merged.measurements || {}).length > 0 ||
    Object.keys(merged.inbody || {}).length > 0;

  return hasContent ? merged : fallback || merged;
}
