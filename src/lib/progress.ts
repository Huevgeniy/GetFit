/**
 * Расчёты раздела «Прогресс»: канонические названия упражнений, серия
 * результатов по тренировкам, собственный вес и ручные записи.
 *
 * Здесь нет React и DOM: всё покрывается обычными unit-тестами.
 */
import type {
  CompletedSet,
  ComplexComponent,
  ExerciseLog,
  PerformanceEntry,
  PersonalRecord,
  PersonalRecordMetric,
  ProgressVariant,
  ProgressVariantKind,
  UserProfile,
  WorkoutRecord,
} from '../types';
import { calculateNormalizedReps, calculateOneRepMax } from '../utils/oneRepMax';

export type ProgressMetric = 'one_rep_max' | 'max_weight' | 'reps' | 'tonnage';
export type RepsMode = 'total' | 'best_set';
export type BodyweightKind = 'pullup' | 'dip' | 'pushup' | 'other';

export interface BodyweightInfo {
  kind: BodyweightKind;
  /** Доля веса тела, которая реально участвует в движении. */
  defaultFactor: number;
  /** Для отжиманий от пола 1ПМ не считается: только повторы и тоннаж. */
  supportsOneRepMax: boolean;
  label: string;
}

export interface ExerciseOption {
  key: string;
  name: string;
  count: number;
  lastTimestamp: number;
  bodyweightKind: BodyweightKind | null;
}

export interface ProgressPoint {
  id: string;
  workoutId: string;
  timestamp: number;
  dateKey: string;
  dateLabel: string;
  fullDateLabel: string;
  timeLabel: string;
  workoutTitle: string;
  exerciseName: string;
  bestSetId: string;
  bestSetWeight: number;
  bestSetReps: number;
  bestSetLoadKg: number;
  /** Ключевой подход: первый рабочий, если пользователь не выбрал другой. */
  keySetId: string;
  keySetWeight: number;
  keySetReps: number;
  keySetLoadKg: number;
  bodyWeightKg: number;
  bodyweightFactor: number;
  usesBodyweight: boolean;
  oneRepMax: number;
  maxWeight: number;
  repsTotal: number;
  repsBestSet: number;
  tonnage: number;
  setCount: number;
  /** Средний фактический отдых между подходами, секунды. */
  restSeconds?: number;
  notes?: string;
  /** Источник записи: профиль или реальная тренировка. */
  source?: WorkoutRecord['source'];
}

export interface BuildSeriesOptions {
  user?: UserProfile;
  includeBodyweight?: boolean;
  bodyweightFactor?: number;
  /** Схлопывать дубли «профиль + тренировка» по варианту, дате и значению. */
  dedupe?: boolean;
  /** Старые названия после переименования/объединения варианта. */
  aliases?: string[];
  /** Стабильный id варианта: записи с ним находятся даже после переименования. */
  variantId?: string;
  /** Вариант целиком: нужен для своего веса после переименования. */
  variant?: ProgressVariant;
}

export interface ManualResultInput {
  exerciseName: string;
  /** Локальная дата YYYY-MM-DD. */
  dateKey: string;
  /** Рабочий вес: штанга/отягощение. Для своего веса это добавка. */
  weight: number;
  reps: number;
  note?: string;
  bodyWeightKg?: number;
  bodyweightFactor?: number;
  includeBodyweight?: boolean;
  /** Отжимания не считают 1ПМ даже после переименования варианта. */
  supportsOneRepMax?: boolean;
  title?: string;
}

export interface OneRepMaxRecordInput {
  exerciseName: string;
  /** Общая нагрузка системы: для своего веса — тело × доля + добавка. */
  oneRepMaxKg: number;
  dateKey?: string;
  bodyWeightKg?: number;
  bodyweightFactor?: number;
  note?: string;
}

export interface PersonalRecordUpdate {
  recordId: string;
  value: string;
  numericValue: number;
  note?: string;
}

const BODYWEIGHT_RULES: Array<{
  kind: BodyweightKind;
  pattern: RegExp;
  defaultFactor: number;
  supportsOneRepMax: boolean;
  label: string;
}> = [
  { kind: 'dip', pattern: /брус|dips?/i, defaultFactor: 1, supportsOneRepMax: true, label: 'Брусья' },
  {
    kind: 'pullup',
    pattern: /подтягиван|pull.?up|chin.?up/i,
    defaultFactor: 1,
    supportsOneRepMax: true,
    label: 'Подтягивания',
  },
  {
    kind: 'pushup',
    pattern: /отжимани|push.?up/i,
    defaultFactor: 0.65,
    supportsOneRepMax: false,
    label: 'Отжимания',
  },
];

/**
 * Приводит название к сравнимому виду, но не склеивает разные варианты.
 * Синонимы задаются только точным словарём ниже, без includes.
 */
export function normalizeExerciseName(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'`]/g, ' ')
    .replace(/[()[\]{}]/g, ' ')
    .replace(/[.,;:!?/\\|+*]/g, ' ')
    .replace(/[–—−]/g, '-')
    .replace(/-/g, ' ')
    .replace(/°/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Точные синонимы базовых движений. Ключи уже нормализованы.
 * Важно: «жим лёжа узким хватом» остаётся отдельным упражнением.
 */
const ALIAS_TO_CANON: Record<string, string> = {
  'жим штанги лежа': 'жим лежа',
  'жим лежа': 'жим лежа',
  'bench press': 'жим лежа',
  'жим штанги лежа узким хватом': 'жим лежа узким хватом',
  'жим лежа узким хватом': 'жим лежа узким хватом',
  'жим узким хватом': 'жим лежа узким хватом',

  'присед со штангой': 'присед со штангой',
  'приседания со штангой': 'присед со штангой',
  'приседания': 'присед со штангой',
  'присед': 'присед со штангой',
  'back squat': 'присед со штангой',
  'squat': 'присед со штангой',

  'классическая становая тяга': 'становая тяга',
  'становая тяга': 'становая тяга',
  'становая': 'становая тяга',
  'deadlift': 'становая тяга',

  'румынская становая тяга': 'румынская тяга',
  'румынская тяга': 'румынская тяга',
  'rdl': 'румынская тяга',

  'жим стоя': 'жим стоя',
  'жим штанги стоя': 'жим стоя',
  'армейский жим': 'жим стоя',
  'жим над головой': 'жим стоя',
  'overhead press': 'жим стоя',

  'тяга штанги в наклоне': 'тяга штанги в наклоне',
  'тяга в наклоне': 'тяга штанги в наклоне',
  'тяга штанги': 'тяга штанги в наклоне',
  'barbell row': 'тяга штанги в наклоне',

  'жим ногами': 'жим ногами',
  'жим ногами в тренажере': 'жим ногами',
  'leg press': 'жим ногами',

  'подтягивания': 'подтягивания',
  'подтягивания на перекладине': 'подтягивания',
  'подтягивания прямым хватом': 'подтягивания',
  'подтягивания с весом': 'подтягивания',
  'pull up': 'подтягивания',
  'pullup': 'подтягивания',
  'chin up': 'подтягивания',

  'подтягивания обратным хватом': 'подтягивания обратным хватом',
  'подтягивания узким хватом': 'подтягивания узким хватом',

  'отжимания на брусьях': 'отжимания на брусьях',
  'отжимания на брусьях с весом': 'отжимания на брусьях',
  'брусья': 'отжимания на брусьях',
  'dips': 'отжимания на брусьях',
  'dip': 'отжимания на брусьях',

  'отжимания от пола': 'отжимания от пола',
  'отжимания': 'отжимания от пола',
  'push up': 'отжимания от пола',
  'pushup': 'отжимания от пола',
};

/** Канонический ключ упражнения: синонимы сводятся к одному виду. */
export function canonicalExerciseKey(name: string): string {
  const normalized = normalizeExerciseName(name);
  if (!normalized) return '';
  const withoutWeightSuffix = normalized
    .replace(/\s+с (весом|отягощением|дополнительным весом|доп весом)$/i, '')
    .replace(/\s+со своим весом$/i, '');
  return ALIAS_TO_CANON[withoutWeightSuffix] || withoutWeightSuffix;
}

export function exerciseDisplayName(name: string): string {
  return String(name || '').replace(/\s+/g, ' ').trim();
}

export function bodyweightInfoFor(name: string): BodyweightInfo | null {
  const key = canonicalExerciseKey(name);
  if (!key) return null;
  const rule = BODYWEIGHT_RULES.find((item) => item.pattern.test(key));
  return rule
    ? {
        kind: rule.kind,
        defaultFactor: rule.defaultFactor,
        supportsOneRepMax: rule.supportsOneRepMax,
        label: rule.label,
      }
    : null;
}

/**
 * Свой вес определяется по названию, старым именам и виду варианта.
 * Это важно после переименования: «Турник» с kind=bodyweight остаётся
 * упражнением со своим весом, даже если правило по названию не сработало.
 */
export function bodyweightInfoForVariant(
  variant: Pick<ProgressVariant, 'name' | 'kind' | 'aliases'> | null | undefined,
): BodyweightInfo | null {
  if (!variant) return null;
  if (variant.kind === 'cardio' || variant.kind === 'complex') return null;
  const names = [variant.name, ...(variant.aliases || [])];
  for (const name of names) {
    const info = bodyweightInfoFor(name);
    if (info) return info;
  }
  if (variant.kind === 'bodyweight') {
    return {
      kind: 'other',
      defaultFactor: 1,
      supportsOneRepMax: true,
      label: 'Свой вес',
    };
  }
  return null;
}

/** Свой вес для записи: сначала вариант, затем название упражнения. */
export function bodyweightInfoForExercise(
  name: string,
  variant?: Pick<ProgressVariant, 'name' | 'kind' | 'aliases'> | null,
): BodyweightInfo | null {
  return bodyweightInfoForVariant(variant) || bodyweightInfoFor(name);
}

const parseTimestamp = (value?: string): number => {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Надёжный порядок: completedAt → startedAt → date. */
export function workoutTimestamp(workout: WorkoutRecord): number {
  return (
    parseTimestamp(workout.completedAt) ||
    parseTimestamp(workout.startedAt) ||
    parseTimestamp(workout.date) ||
    0
  );
}

export function isCompletedWorkout(workout: WorkoutRecord): boolean {
  return workout.status !== 'in_progress' && workout.status !== 'abandoned';
}

const pad = (value: number): string => String(value).padStart(2, '0');

export function localDateKey(timestamp: number): string {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayKey(): string {
  return localDateKey(Date.now());
}

export function formatDateLabel(timestamp: number): string {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

export function formatFullDateLabel(timestamp: number): string {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function formatTimeLabel(timestamp: number): string {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export function formatProgressNumber(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 10 ** digits) / 10 ** digits;
  return String(rounded).replace('.', ',');
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

/**
 * Ближайший известный вес тела к дате тренировки.
 * Сначала InBody и ручные замеры, затем текущий вес профиля.
 */
export function bodyWeightAt(user: UserProfile | undefined, timestamp: number): number {
  const candidates: Array<{ time: number; weight: number }> = [];

  for (const record of user?.inBodyRecords || []) {
    const time = parseTimestamp(record.date);
    if (time > 0 && Number(record.weightKg) > 0) {
      candidates.push({ time, weight: Number(record.weightKg) });
    }
  }

  for (const measurement of user?.bodyProfile?.measurements || []) {
    const time = parseTimestamp(measurement.date);
    if (time > 0 && Number(measurement.weightKg) > 0) {
      candidates.push({ time, weight: Number(measurement.weightKg) });
    }
  }

  if (candidates.length > 0) {
    let nearest = candidates[0];
    for (const candidate of candidates) {
      if (Math.abs(candidate.time - timestamp) <= Math.abs(nearest.time - timestamp)) {
        nearest = candidate;
      }
    }
    return round1(nearest.weight);
  }

  const current = Number(user?.currentWeight) || 0;
  return current > 0 ? round1(current) : 75;
}

/** Группирует историю по каноническим названиям, не смешивая варианты. */
export function buildExerciseOptions(workouts: WorkoutRecord[]): ExerciseOption[] {
  const map = new Map<
    string,
    { name: string; lastTimestamp: number; workoutIds: Set<string> }
  >();

  for (const workout of workouts || []) {
    if (!isCompletedWorkout(workout)) continue;
    const timestamp = workoutTimestamp(workout);
    for (const exercise of workout.exercises || []) {
      const name = exerciseDisplayName(exercise.name);
      const key = canonicalExerciseKey(name);
      if (!key) continue;
      const current = map.get(key);
      if (!current) {
        map.set(key, {
          name,
          lastTimestamp: timestamp,
          workoutIds: new Set([workout.id]),
        });
      } else {
        current.workoutIds.add(workout.id);
        if (timestamp >= current.lastTimestamp) {
          current.name = name;
          current.lastTimestamp = timestamp;
        }
      }
    }
  }

  return Array.from(map.entries())
    .map(([key, value]) => ({
      key,
      name: value.name,
      count: value.workoutIds.size,
      lastTimestamp: value.lastTimestamp,
      bodyweightKind: bodyweightInfoFor(key)?.kind || null,
    }))
    .sort((a, b) => b.lastTimestamp - a.lastTimestamp || a.name.localeCompare(b.name));
}

/**
 * Строит серию по возрастанию даты. Одна тренировка = одна точка,
 * даже если упражнение встречается в ней несколько раз: подходы складываются.
 * Для своего веса нагрузка = вес тела × доля + отягощение.
 */
export function buildExerciseSeries(
  workouts: WorkoutRecord[],
  exerciseKey: string,
  options: BuildSeriesOptions = {},
): ProgressPoint[] {
  const key = canonicalExerciseKey(exerciseKey);
  if (!key) return [];
  const aliasKeys = new Set(
    (options.aliases || []).map((alias) => canonicalExerciseKey(alias)).filter(Boolean),
  );

  const points: ProgressPoint[] = [];
  const includeBodyweight = options.includeBodyweight !== false;
  const variantInfo = bodyweightInfoForVariant(options.variant);

  for (const workout of workouts || []) {
    if (!isCompletedWorkout(workout)) continue;
    const timestamp = workoutTimestamp(workout);
    if (timestamp <= 0) continue;

    const matched: Array<{
      set: CompletedSet;
      info: BodyweightInfo | null;
      factor: number;
      bodyWeightKg: number;
      exerciseName: string;
      notes?: string;
    }> = [];

    for (const exercise of workout.exercises || []) {
      const exerciseKey = canonicalExerciseKey(exercise.name);
      const matches =
        exerciseKey === key ||
        aliasKeys.has(exerciseKey) ||
        (options.variantId ? exercise.variantId === options.variantId : false);
      if (!matches) continue;
      const info = variantInfo || bodyweightInfoFor(exercise.name);
      const usesBodyweight = Boolean(info) && includeBodyweight;
      const factor = usesBodyweight
        ? Math.max(0, options.bodyweightFactor ?? info?.defaultFactor ?? 0)
        : 0;
      const bodyWeightKg = usesBodyweight
        ? Math.max(0, Number(exercise.bodyWeightKg) || bodyWeightAt(options.user, timestamp))
        : 0;
      const sets = (exercise.sets || []).filter((set) => Number(set.reps) > 0);
      for (const set of sets) {
        matched.push({
          set,
          info,
          factor,
          bodyWeightKg,
          exerciseName: exerciseDisplayName(exercise.name),
          notes: exercise.notes,
        });
      }
    }

    if (matched.length === 0) continue;
    matched.sort(
      (a, b) =>
        (Number(a.set.setNumber) || 0) - (Number(b.set.setNumber) || 0) ||
        String(a.set.id).localeCompare(String(b.set.id)),
    );

    let bestSet: CompletedSet | null = null;
    let bestOneRepMax = 0;
    let bestLoad = 0;
    let keySet: CompletedSet | null = null;
    let keySetLoad = 0;
    let keySetEntry: (typeof matched)[number] | null = null;
    let maxWeight = 0;
    let tonnage = 0;
    let repsTotal = 0;
    let usableSets = 0;
    let restSum = 0;
    let restCount = 0;
    let bodyWeightKg = 0;
    let bodyweightFactor = 0;
    let usesBodyweight = false;
    let exerciseName = matched[0].exerciseName;
    let notes: string | undefined;

    for (const entry of matched) {
      const weight = Math.max(0, Number(entry.set.weight) || 0);
      const reps = Math.max(0, Math.round(Number(entry.set.reps) || 0));
      if (reps <= 0) continue;
      const load = entry.info && includeBodyweight
        ? round1(entry.bodyWeightKg * entry.factor + weight)
        : round1(weight);
      if (load <= 0) continue;

      const oneRepMax = calculateOneRepMax(load, reps).honestConsensus;
      tonnage += load * reps;
      repsTotal += reps;
      maxWeight = Math.max(maxWeight, load);
      usableSets += 1;
      if (Number(entry.set.actualRestSeconds) > 0) {
        restSum += Number(entry.set.actualRestSeconds);
        restCount += 1;
      }

      if (!keySet || (entry.set.isKey && !keySet.isKey)) {
        keySet = entry.set;
        keySetLoad = load;
        keySetEntry = entry;
      }

      if (oneRepMax > bestOneRepMax) {
        bestOneRepMax = oneRepMax;
        bestLoad = load;
        bestSet = entry.set;
      }

      if (entry.info && includeBodyweight) {
        usesBodyweight = true;
        bodyWeightKg = entry.bodyWeightKg;
        bodyweightFactor = entry.factor;
      }
      exerciseName = entry.exerciseName;
      notes = notes || entry.notes;
    }

    if (!bestSet || !keySet || !keySetEntry || usableSets === 0) continue;
    const supportsOneRepMax =
      (variantInfo || bodyweightInfoFor(exerciseName))?.supportsOneRepMax !== false;

    points.push({
      id: workout.id,
      workoutId: workout.id,
      timestamp,
      dateKey: localDateKey(timestamp),
      dateLabel: formatDateLabel(timestamp),
      fullDateLabel: formatFullDateLabel(timestamp),
      timeLabel: formatTimeLabel(timestamp),
      workoutTitle: workout.title || 'Тренировка',
      exerciseName,
      bestSetId: bestSet.id,
      bestSetWeight: round1(Number(bestSet.weight) || 0),
      bestSetReps: Math.max(0, Math.round(Number(bestSet.reps) || 0)),
      bestSetLoadKg: round1(bestLoad),
      keySetId: keySet.id,
      keySetWeight: round1(Number(keySet.weight) || 0),
      keySetReps: Math.max(0, Math.round(Number(keySet.reps) || 0)),
      keySetLoadKg: round1(keySetLoad),
      bodyWeightKg,
      bodyweightFactor,
      usesBodyweight,
      oneRepMax: supportsOneRepMax ? round1(bestOneRepMax) : 0,
      maxWeight: round1(maxWeight),
      repsTotal,
      repsBestSet: Math.max(0, Math.round(Number(bestSet.reps) || 0)),
      tonnage: round1(tonnage),
      setCount: usableSets,
      restSeconds: restCount > 0 ? Math.round(restSum / restCount) : undefined,
      notes,
      source: workout.source,
    });
  }

  const sorted = points.sort(
    (a, b) => a.timestamp - b.timestamp || a.workoutId.localeCompare(b.workoutId),
  );
  if (options.dedupe === false) return sorted;

  // Дубли «рекорд профиля + ручная/полная тренировка» склеиваем по дате
  // и значению топ-подхода. Оставляем более полную и реальную запись.
  const deduped = new Map<string, ProgressPoint>();
  for (const point of sorted) {
    const signature = `${point.dateKey}|${point.bestSetWeight}|${point.bestSetReps}`;
    const current = deduped.get(signature);
    if (!current || preferProgressPoint(point, current)) deduped.set(signature, point);
  }
  return Array.from(deduped.values()).sort(
    (a, b) => a.timestamp - b.timestamp || a.workoutId.localeCompare(b.workoutId),
  );
}

const progressSourceRank = (point: ProgressPoint): number => {
  const isProfileRecord =
    point.source === 'profile_record' ||
    (point.source === 'record' && /^Рекорд профиля:/i.test(point.workoutTitle));
  if (isProfileRecord) return 0;
  if (point.source === 'record' || point.source === 'manual') return 1;
  return 2;
};

const preferProgressPoint = (candidate: ProgressPoint, current: ProgressPoint): boolean => {
  if (candidate.setCount !== current.setCount) return candidate.setCount > current.setCount;
  if (candidate.tonnage !== current.tonnage) return candidate.tonnage > current.tonnage;
  return progressSourceRank(candidate) > progressSourceRank(current);
};

export function filterSeriesByPeriod(
  points: ProgressPoint[],
  days: number,
  now = Date.now(),
): ProgressPoint[] {
  if (!days || days <= 0) return points;
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  return points.filter((point) => point.timestamp >= cutoff);
}

export function metricValue(
  point: ProgressPoint,
  metric: ProgressMetric,
  repsMode: RepsMode = 'total',
): number {
  switch (metric) {
    case 'one_rep_max':
      return point.oneRepMax;
    case 'max_weight':
      return point.maxWeight;
    case 'reps':
      return repsMode === 'best_set' ? point.repsBestSet : point.repsTotal;
    case 'tonnage':
      return point.tonnage;
    default:
      return 0;
  }
}

export function metricUnit(metric: ProgressMetric): string {
  return metric === 'reps' ? 'повт.' : 'кг';
}

export function metricTitle(metric: ProgressMetric): string {
  switch (metric) {
    case 'one_rep_max':
      return '1ПМ';
    case 'max_weight':
      return 'Рабочий вес';
    case 'reps':
      return 'Повторения';
    case 'tonnage':
      return 'Тоннаж упражнения';
    default:
      return '';
  }
}

export function metricDescription(metric: ProgressMetric, repsMode: RepsMode = 'total'): string {
  switch (metric) {
    case 'one_rep_max':
      return 'Оценка по лучшему подходу';
    case 'max_weight':
      return 'Пиковая нагрузка подхода';
    case 'reps':
      return repsMode === 'best_set' ? 'Повторения в лучшем подходе' : 'Всего за тренировку';
    case 'tonnage':
      return 'Сумма вес × повторы';
    default:
      return '';
  }
}

export function seriesDelta(
  points: ProgressPoint[],
  metric: ProgressMetric,
  repsMode: RepsMode = 'total',
): number {
  if (points.length < 2) return 0;
  const first = metricValue(points[0], metric, repsMode);
  const last = metricValue(points[points.length - 1], metric, repsMode);
  return round1(last - first);
}

/** Индексы подписей дат, чтобы они не сливались при длинной истории. */
export function pickLabelIndices(length: number, maxLabels = 6): number[] {
  if (length <= 0) return [];
  if (length <= maxLabels) return Array.from({ length }, (_, index) => index);
  const indices = new Set<number>([0, length - 1]);
  const step = (length - 1) / (maxLabels - 1);
  for (let index = 1; index < maxLabels - 1; index += 1) {
    indices.add(Math.round(index * step));
  }
  return Array.from(indices).sort((a, b) => a - b);
}

function manualTimestamp(dateKey: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return Date.now();
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const local = new Date(year, month, day, 12, 0, 0, 0);
  if (!Number.isFinite(local.getTime())) return Date.now();
  // Сегодняшнюю запись ставим текущим временем, чтобы она была последней.
  if (localDateKey(local.getTime()) === todayKey()) return Date.now();
  return local.getTime();
}

const slugify = (value: string): string =>
  canonicalExerciseKey(value).replace(/\s+/g, '_').slice(0, 40) || 'exercise';

/** Ручной результат — обычная запись истории, а не отдельная сущность. */
export function buildManualWorkoutRecord(input: ManualResultInput): WorkoutRecord {
  const name = exerciseDisplayName(input.exerciseName) || 'Упражнение';
  const info = bodyweightInfoFor(name);
  // includeBodyweight может быть задан явно: после переименования варианта
  // правило по названию уже не сработает, но вид варианта сохраняет свой вес.
  const includeBodyweight = input.includeBodyweight ?? Boolean(info);
  const factor = includeBodyweight
    ? Math.max(0, input.bodyweightFactor ?? info?.defaultFactor ?? 1)
    : 0;
  const bodyWeightKg = includeBodyweight ? Math.max(0, Number(input.bodyWeightKg) || 0) : 0;
  const weight = Math.max(0, round1(Number(input.weight) || 0));
  const reps = Math.max(1, Math.round(Number(input.reps) || 1));
  const load = round1(includeBodyweight ? bodyWeightKg * factor + weight : weight);
  const supportsOneRepMax = includeBodyweight
    ? (input.supportsOneRepMax ?? info?.supportsOneRepMax !== false)
    : true;
  const oneRepMax = supportsOneRepMax
    ? calculateOneRepMax(load, reps).honestConsensus
    : 0;
  const timestamp = manualTimestamp(input.dateKey || todayKey());
  const iso = new Date(timestamp).toISOString();
  const id = `manual_${timestamp}_${slugify(name)}_${Math.random().toString(36).slice(2, 8)}`;

  const set: CompletedSet = {
    id: `${id}_set_1`,
    setNumber: 1,
    weight,
    reps,
    timestamp: iso,
    calculated1RM: oneRepMax,
    normalizedRepsAt100kg: calculateNormalizedReps(load, reps, 100),
  };

  return {
    id,
    title: input.title || `Ручной результат: ${name}`,
    date: formatDateLabel(timestamp),
    startedAt: iso,
    completedAt: iso,
    durationMinutes: 0,
    exercises: [
      {
        exerciseId: `manual_${slugify(name)}`,
        name,
        notes: input.note?.trim() || undefined,
        best1RM: supportsOneRepMax ? oneRepMax : undefined,
        bodyWeightKg: bodyWeightKg > 0 ? bodyWeightKg : undefined,
        sets: [set],
      },
    ],
    totalTonnageKg: round1(load * reps),
    status: 'completed',
  };
}

/**
 * Ручной 1ПМ из библиотеки упражнений: для своего веса сохраняем добавку так,
 * чтобы итог снова дал введённый максимум.
 */
export function buildOneRepMaxWorkoutRecord(input: OneRepMaxRecordInput): WorkoutRecord {
  const name = exerciseDisplayName(input.exerciseName) || 'Упражнение';
  const info = bodyweightInfoFor(name);
  const oneRepMax = Math.max(0, round1(Number(input.oneRepMaxKg) || 0));
  const bodyWeightKg = Math.max(0, Number(input.bodyWeightKg) || 0);
  const factor = info ? Math.max(0, input.bodyweightFactor ?? info.defaultFactor) : 0;
  const addedWeight = info
    ? Math.max(0, round1(oneRepMax - bodyWeightKg * factor))
    : oneRepMax;

  return buildManualWorkoutRecord({
    exerciseName: name,
    dateKey: input.dateKey || todayKey(),
    weight: addedWeight,
    reps: 1,
    bodyWeightKg,
    bodyweightFactor: factor,
    includeBodyweight: Boolean(info),
    note: input.note || 'Внесено вручную как 1ПМ',
    title: `Ручной 1ПМ: ${name}`,
  });
}

/** Вставляет запись в историю, сохраняя порядок «сначала новые». */
export function insertWorkoutByDate(
  workouts: WorkoutRecord[],
  record: WorkoutRecord,
): WorkoutRecord[] {
  return [...workouts, record].sort((a, b) => workoutTimestamp(b) - workoutTimestamp(a));
}

/** Личный рекорд считается совпавшим только по каноническому названию. */
export function findMatchingPersonalRecord(
  records: PersonalRecord[] | undefined,
  exerciseName: string,
): PersonalRecord | undefined {
  const key = canonicalExerciseKey(exerciseName);
  if (!key) return undefined;
  return (records || []).find((record) => {
    if (canonicalExerciseKey(record.title) === key) return true;
    const cleaned = canonicalExerciseKey(
      String(record.title || '')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s*(1\s*пм|1\s*rm|рекорд|максимум|макс)\s*$/i, ' '),
    );
    return cleaned === key;
  });
}

export function parseRecordNumericValue(record: PersonalRecord | undefined): number {
  if (!record) return 0;
  if (typeof record.numericValue === 'number' && Number.isFinite(record.numericValue)) {
    return Math.max(0, record.numericValue);
  }
  const text = String(record.currentBest || '').replace(',', '.');
  const duration = text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (duration) {
    return duration[3]
      ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3])
      : Number(duration[1]) * 60 + Number(duration[2]);
  }
  const match = text.match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : 0;
}

/* ------------------------------------------------------------------ */
/* Реестр вариантов                                                    */
/* ------------------------------------------------------------------ */

function shortHash(value: string): string {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash).toString(36).slice(0, 6);
}

export function progressVariantId(
  name: string,
  kind: ProgressVariantKind = 'strength',
  suffix = '',
): string {
  const slug = canonicalExerciseKey(name).replace(/\s+/g, '_').slice(0, 46) || 'variant';
  return `var_${kind}_${slug}${suffix ? `_${suffix}` : ''}`;
}

export function createProgressVariant(
  name: string,
  kind: ProgressVariantKind = 'strength',
  extras: Partial<ProgressVariant> = {},
): ProgressVariant {
  const cleanName = exerciseDisplayName(name) || 'Новый вариант';
  const info = kind === 'strength' || kind === 'bodyweight' ? bodyweightInfoFor(cleanName) : null;
  const resolvedKind =
    kind === 'strength' && info ? 'bodyweight' : kind;
  const isCardioLike = resolvedKind === 'cardio' || resolvedKind === 'complex';
  const isSwimming = /плав|swim|бассейн/i.test(cleanName);
  const isRunning = /бег|run|кросс/i.test(cleanName);
  const activity: ProgressVariant['activity'] = isCardioLike
    ? isSwimming
      ? 'swimming'
      : isRunning
        ? 'running'
        : undefined
    : undefined;
  const now = new Date().toISOString();
  const signature = extras.signature;
  return {
    id:
      extras.id ||
      progressVariantId(
        cleanName,
        resolvedKind,
        signature ? shortHash(signature) : '',
      ),
    name: cleanName,
    kind: resolvedKind,
    aliases: [],
    activity,
    paceUnit: resolvedKind === 'cardio' ? (isSwimming ? 'min_100m' : 'min_km') : undefined,
    isLowerBetter: extras.isLowerBetter ?? isCardioLike,
    isCustom: true,
    signature,
    formatNote: extras.formatNote,
    createdAt: now,
    updatedAt: now,
    ...extras,
  };
}

/**
 * Свободное имя для нового варианта: если базовое занято, добавляем
 * формат («на время», «подходы») и при необходимости номер.
 */
export function suggestProgressVariantName(
  baseName: string,
  formatNote: string | undefined,
  variants: ProgressVariant[],
  kind: ProgressVariantKind,
): string {
  const base = baseName.trim();
  const nameTaken = (candidate: string) =>
    variants.some(
      (variant) => variant.kind === kind && progressVariantMatchesName(variant, candidate),
    );
  if (!nameTaken(base)) return base;
  const suffix = formatNote?.trim() || 'другой формат';
  let candidate = `${base} · ${suffix}`;
  let index = 2;
  while (nameTaken(candidate)) {
    candidate = `${base} · ${suffix} #${index}`;
    index += 1;
  }
  return candidate;
}

export function variantKindForExercise(name: string): ProgressVariantKind {
  return bodyweightInfoFor(name) ? 'bodyweight' : 'strength';
}

export function progressVariantKeys(variant: ProgressVariant): string[] {
  return Array.from(
    new Set(
      [variant.name, ...(variant.aliases || [])]
        .map((name) => canonicalExerciseKey(name))
        .filter(Boolean),
    ),
  );
}

export function progressVariantMatchesName(variant: ProgressVariant, name: string): boolean {
  const key = canonicalExerciseKey(name);
  if (!key) return false;
  return progressVariantKeys(variant).includes(key);
}

export function resolveProgressVariant(
  variants: ProgressVariant[] | undefined,
  idOrName: string | undefined,
): ProgressVariant | undefined {
  const value = String(idOrName || '').trim();
  if (!value) return undefined;
  const list = variants || [];
  return (
    list.find((variant) => variant.id === value) ||
    list.find((variant) => progressVariantMatchesName(variant, value))
  );
}

/** Поиск только среди подходящих видов: не даёт сохранить кардио под силовым. */
export function resolveProgressVariantForKinds(
  variants: ProgressVariant[] | undefined,
  idOrName: string | undefined,
  kinds: ProgressVariantKind[],
): ProgressVariant | undefined {
  const list = (variants || []).filter((variant) => kinds.includes(variant.kind));
  return resolveProgressVariant(list, idOrName);
}

/** Добавляет варианты из истории, не перетирая пользовательские переименования. */
export function collectHistoryVariants(
  variants: ProgressVariant[],
  workouts: WorkoutRecord[],
  entries: PerformanceEntry[] = [],
): ProgressVariant[] {
  const result = [...variants];
  const add = (name: string, kind: ProgressVariantKind) => {
    if (!name.trim()) return;
    if (resolveProgressVariantForKinds(result, name, [kind])) return;
    result.push(createProgressVariant(name, kind));
  };
  for (const workout of workouts || []) {
    if (!isCompletedWorkout(workout)) continue;
    for (const exercise of workout.exercises || []) add(exercise.name, variantKindForExercise(exercise.name));
  }
  for (const entry of entries || []) {
    if (!entry.variantId && !entry.variantName) continue;
    const exists = result.some(
      (variant) =>
        variant.id === entry.variantId ||
        (variant.kind === entry.kind && progressVariantMatchesName(variant, entry.variantName)),
    );
    if (!exists) {
      result.push(
        createProgressVariant(entry.variantName || entry.variantId, entry.kind, {
          id: entry.variantId,
        }),
      );
    }
  }
  return result;
}

/** Сливает реестры без потери алиасов: одинаковые названия становятся алиасами. */
export function mergeProgressVariantRegistry(
  base: ProgressVariant[],
  incoming: ProgressVariant[],
): ProgressVariant[] {
  const result = [...base];
  for (const candidate of incoming || []) {
    const existing = result.find((variant) => {
      if (variant.id === candidate.id) return true;
      if (variant.kind !== candidate.kind) return false;
      const namesOverlap = progressVariantKeys(variant).some((key) =>
        progressVariantKeys(candidate).includes(key),
      );
      if (!namesOverlap) return false;
      // Одинаковое имя, но разная структура комплекса — это разные варианты.
      if (variant.signature && candidate.signature && variant.signature !== candidate.signature) {
        return false;
      }
      return true;
    });
    if (!existing) {
      result.push(candidate);
      continue;
    }
    const aliases = Array.from(
      new Set([...(existing.aliases || []), candidate.name, ...(candidate.aliases || [])]),
    ).filter((alias) => canonicalExerciseKey(alias) !== canonicalExerciseKey(existing.name));
    existing.aliases = aliases;
    if (!existing.signature && candidate.signature) existing.signature = candidate.signature;
    if (!existing.formatNote && candidate.formatNote) existing.formatNote = candidate.formatNote;
  }
  return result;
}

/** Объединение двух вариантов: история остаётся, записи перепривязываются по id. */
export function mergeProgressVariants(
  variants: ProgressVariant[],
  targetId: string,
  sourceId: string,
): ProgressVariant[] {
  const target = variants.find((variant) => variant.id === targetId);
  const source = variants.find((variant) => variant.id === sourceId);
  if (!target || !source || target.id === source.id) return variants;
  const aliases = Array.from(
    new Set([
      ...(target.aliases || []),
      source.name,
      ...(source.aliases || []),
    ]),
  ).filter((alias) => canonicalExerciseKey(alias) !== canonicalExerciseKey(target.name));
  return variants
    .filter((variant) => variant.id !== source.id)
    .map((variant) =>
      variant.id === target.id
        ? { ...variant, aliases, updatedAt: new Date().toISOString() }
        : variant,
    );
}

/* ------------------------------------------------------------------ */
/* Матрица рекордов                                                    */
/* ------------------------------------------------------------------ */

export type RecordEventType =
  | 'weight_for_reps'
  | 'reps_at_weight'
  | 'one_rep_max'
  | 'tonnage'
  | 'max_load';

export interface RecordEvent {
  id: string;
  type: RecordEventType;
  /** Числовое значение для сравнения: кг, повторы, кг·повторы. */
  value: number;
  reps?: number;
  weight?: number;
  dateKey: string;
  timestamp: number;
  workoutId: string;
  workoutTitle: string;
  setId?: string;
  isKey?: boolean;
}

export interface RecordMatrix {
  variantId: string;
  variantName: string;
  weightForReps: Record<number, RecordEvent>;
  repsAtWeight: Record<number, RecordEvent>;
  oneRepMax?: RecordEvent;
  tonnage?: RecordEvent;
  maxLoad?: RecordEvent;
  usesBodyweight: boolean;
  /** Сколько рабочих подходов участвовало в матрице. */
  setCount: number;
  lastUpdatedAt: number;
}

/**
 * Один подход обновляет сразу несколько рекордов:
 * вес на N повторов, повторы на X кг, 1ПМ. Тоннаж считается за тренировку.
 * Для своего веса «вес» — это доп. отягощение, а 1ПМ — полная нагрузка.
 */
export function buildRecordMatrix(
  workouts: WorkoutRecord[],
  variantIdOrName: string,
  options: BuildSeriesOptions = {},
): RecordMatrix {
  const key = canonicalExerciseKey(variantIdOrName);
  const aliasKeys = new Set(
    (options.aliases || []).map((alias) => canonicalExerciseKey(alias)).filter(Boolean),
  );
  const matrix: RecordMatrix = {
    variantId: options.variantId || variantIdOrName,
    variantName: exerciseDisplayName(variantIdOrName) || variantIdOrName,
    weightForReps: {},
    repsAtWeight: {},
    oneRepMax: undefined,
    tonnage: undefined,
    maxLoad: undefined,
    usesBodyweight: false,
    setCount: 0,
    lastUpdatedAt: 0,
  };
  if (!key) return matrix;
  const includeBodyweight = options.includeBodyweight !== false;
  const variantInfo = bodyweightInfoForVariant(options.variant);

  for (const workout of workouts || []) {
    if (!isCompletedWorkout(workout)) continue;
    const timestamp = workoutTimestamp(workout);
    if (timestamp <= 0) continue;
    const dateKey = localDateKey(timestamp);

    const matched: Array<{
      set: CompletedSet;
      info: BodyweightInfo | null;
      factor: number;
      bodyWeightKg: number;
      exerciseName: string;
    }> = [];

    for (const exercise of workout.exercises || []) {
      const exerciseKey = canonicalExerciseKey(exercise.name);
      const matches =
        exerciseKey === key ||
        aliasKeys.has(exerciseKey) ||
        (options.variantId ? exercise.variantId === options.variantId : false);
      if (!matches) continue;
      const info = variantInfo || bodyweightInfoFor(exercise.name);
      const usesBodyweight = Boolean(info) && includeBodyweight;
      const factor = usesBodyweight ? Math.max(0, info?.defaultFactor ?? 0) : 0;
      const bodyWeightKg = usesBodyweight
        ? Math.max(0, Number(exercise.bodyWeightKg) || bodyWeightAt(options.user, timestamp))
        : 0;
      for (const set of exercise.sets || []) {
        matched.push({
          set,
          info,
          factor,
          bodyWeightKg,
          exerciseName: exerciseDisplayName(exercise.name),
        });
      }
    }

    if (matched.length === 0) continue;
    matched.sort(
      (a, b) =>
        (Number(a.set.setNumber) || 0) - (Number(b.set.setNumber) || 0) ||
        String(a.set.id).localeCompare(String(b.set.id)),
    );

    let workoutTonnage = 0;
    for (const entry of matched) {
      const reps = Math.max(0, Math.round(Number(entry.set.reps) || 0));
      const weight = Math.max(0, Number(entry.set.weight) || 0);
      const usesBodyweight = Boolean(entry.info) && includeBodyweight;
      if (usesBodyweight) matrix.usesBodyweight = true;
      if (reps <= 0 || (weight <= 0 && !usesBodyweight)) continue;
      const fullLoad = round1(
        usesBodyweight ? entry.bodyWeightKg * entry.factor + weight : weight,
      );
      if (fullLoad <= 0) continue;
      const recordWeight = round1(weight);
      workoutTonnage += fullLoad * reps;
      matrix.setCount += 1;
      matrix.variantName = options.variant?.name || entry.exerciseName;

      const base = {
        timestamp,
        dateKey,
        workoutId: workout.id,
        workoutTitle: workout.title || 'Тренировка',
        setId: entry.set.id,
        isKey: Boolean(entry.set.isKey),
      };

      const weightEvent = matrix.weightForReps[reps];
      if (!weightEvent || recordWeight > weightEvent.value) {
        matrix.weightForReps[reps] = {
          ...base,
          id: `${workout.id}_${entry.set.id}_weight_${reps}`,
          type: 'weight_for_reps',
          value: recordWeight,
          reps,
          weight: recordWeight,
        };
      }

      const repsEvent = matrix.repsAtWeight[recordWeight];
      if (!repsEvent || reps > repsEvent.value) {
        matrix.repsAtWeight[recordWeight] = {
          ...base,
          id: `${workout.id}_${entry.set.id}_reps_${recordWeight}`,
          type: 'reps_at_weight',
          value: reps,
          reps,
          weight: recordWeight,
        };
      }

      if (entry.info?.supportsOneRepMax !== false) {
        const oneRepMax = round1(calculateOneRepMax(fullLoad, reps).honestConsensus);
        if (!matrix.oneRepMax || oneRepMax > matrix.oneRepMax.value) {
          matrix.oneRepMax = {
            ...base,
            id: `${workout.id}_${entry.set.id}_1rm`,
            type: 'one_rep_max',
            value: oneRepMax,
            reps,
            weight: round1(fullLoad),
          };
        }
      }

      if (!matrix.maxLoad || fullLoad > matrix.maxLoad.value) {
        matrix.maxLoad = {
          ...base,
          id: `${workout.id}_${entry.set.id}_max_load`,
          type: 'max_load',
          value: fullLoad,
          reps,
          weight: round1(fullLoad),
        };
      }
    }

    if (workoutTonnage > 0) {
      const tonnage = round1(workoutTonnage);
      if (!matrix.tonnage || tonnage > matrix.tonnage.value) {
        matrix.tonnage = {
          timestamp,
          dateKey,
          workoutId: workout.id,
          workoutTitle: workout.title || 'Тренировка',
          id: `${workout.id}_tonnage`,
          type: 'tonnage',
          value: tonnage,
        };
      }
    }
  }

  matrix.lastUpdatedAt = Math.max(
    matrix.lastUpdatedAt,
    matrix.oneRepMax?.timestamp || 0,
    matrix.tonnage?.timestamp || 0,
    ...Object.values(matrix.weightForReps).map((event) => event.timestamp),
  );
  return matrix;
}

export function formatRecordEvent(event: RecordEvent | undefined): string {
  if (!event) return '—';
  switch (event.type) {
    case 'weight_for_reps':
      return `${formatProgressNumber(event.value)} кг × ${event.reps} повт.`;
    case 'reps_at_weight':
      return `${event.value} повт. × ${formatProgressNumber(event.weight || 0)} кг`;
    case 'one_rep_max':
      return `${formatProgressNumber(event.value)} кг (1ПМ)`;
    case 'tonnage':
      return event.value >= 1000
        ? `${formatProgressNumber(event.value / 1000, 2)} т`
        : `${formatProgressNumber(event.value, 0)} кг`;
    case 'max_load':
      return `${formatProgressNumber(event.value)} кг`;
    default:
      return formatProgressNumber(event.value);
  }
}

/* ------------------------------------------------------------------ */
/* Кардио и комплексы                                                  */
/* ------------------------------------------------------------------ */

export function dateKeyToTimestamp(dateKey: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return Date.now();
  const local = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
  return Number.isFinite(local.getTime()) ? local.getTime() : Date.now();
}

export function formatDuration(seconds: number | undefined): string {
  if (!Number.isFinite(Number(seconds)) || Number(seconds) < 0) return '—';
  const total = Math.round(Number(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(secs)}`;
  return `${minutes}:${pad(secs)}`;
}

/** Принимает «24:10», «1:02:03» или число минут. */
export function parseDuration(value: string): number {
  const text = String(value || '').trim();
  if (!text) return 0;
  const parts = text.split(':').map((part) => Number(part.replace(',', '.')));
  if (parts.length === 3 && parts.every((part) => Number.isFinite(part))) {
    return Math.max(0, Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]));
  }
  if (parts.length === 2 && parts.every((part) => Number.isFinite(part))) {
    return Math.max(0, Math.round(parts[0] * 60 + parts[1]));
  }
  const numeric = Number(text.replace(',', '.'));
  return Number.isFinite(numeric) ? Math.max(0, Math.round(numeric * 60)) : 0;
}

export function paceSecPerKm(
  timeSeconds: number | undefined,
  distanceM: number | undefined,
): number | undefined {
  const time = Number(timeSeconds);
  const distance = Number(distanceM);
  if (!Number.isFinite(time) || !Number.isFinite(distance) || time <= 0 || distance <= 0) return undefined;
  return Math.round((time / (distance / 1000)) * 10) / 10;
}

export function performancePace(
  entry: PerformanceEntry | undefined,
  variant?: ProgressVariant,
): number | undefined {
  if (!entry) return undefined;
  const perKm = entry.paceSecPerKm || paceSecPerKm(entry.timeSeconds, entry.distanceM);
  if (!perKm) return undefined;
  return variant?.paceUnit === 'min_100m' ? Math.round((perKm / 10) * 10) / 10 : perKm;
}

export function formatPace(seconds: number | undefined, unit: 'min_km' | 'min_100m' = 'min_km'): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '—';
  const minutes = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${minutes}:${pad(secs)} ${unit === 'min_100m' ? '/100 м' : '/км'}`;
}

export function performanceTimestamp(entry: PerformanceEntry): number {
  return parseTimestamp(entry.date) || dateKeyToTimestamp(entry.date) || parseTimestamp(entry.createdAt);
}

export interface PerformancePoint {
  id: string;
  entry: PerformanceEntry;
  timestamp: number;
  dateKey: string;
  dateLabel: string;
  fullDateLabel: string;
  timeSeconds?: number;
  distanceM?: number;
  pace?: number;
  rounds?: number;
}

export function performanceEntryMatchesVariant(
  entry: PerformanceEntry,
  variant?: ProgressVariant,
): boolean {
  if (!variant) return false;
  return (
    entry.variantId === variant.id ||
    (!entry.variantId && entry.variantName === variant.name)
  );
}

/**
 * Подпись записи для склейки дублей. В отличие от старой версии учитывает
 * состав комплекса: запись с теми же временем и кругами, но другими
 * повторами — это не дубль, а новый результат.
 */
export function performanceEntrySignature(entry: PerformanceEntry): string {
  const components = (entry.components || [])
    .map((component) =>
      [
        component.kind,
        canonicalExerciseKey(component.name),
        component.sets || 0,
        component.reps || 0,
        component.totalReps || 0,
        component.weightKg || 0,
        component.addedWeightKg || 0,
        component.distanceM || 0,
        component.timeSeconds || 0,
      ].join(':'),
    )
    .sort()
    .join('|');
  return [
    entry.variantId,
    entry.date,
    entry.timeSeconds || 0,
    entry.distanceM || 0,
    entry.rounds || 0,
    components,
  ].join('#');
}

export function buildPerformanceSeries(
  entries: PerformanceEntry[],
  variantId: string,
  variant?: ProgressVariant,
  dedupe = true,
): PerformancePoint[] {
  const filtered = (entries || []).filter(
    (entry) => entry.variantId === variantId || (!entry.variantId && entry.variantName === variant?.name),
  );
  const seen = new Set<string>();
  const points: PerformancePoint[] = [];
  for (const entry of filtered) {
    if (dedupe) {
      const signature = performanceEntrySignature(entry);
      if (seen.has(signature)) continue;
      seen.add(signature);
    }
    const timestamp = performanceTimestamp(entry);
    points.push({
      id: entry.id,
      entry,
      timestamp,
      dateKey: entry.date || localDateKey(timestamp),
      dateLabel: formatDateLabel(timestamp),
      fullDateLabel: formatFullDateLabel(timestamp),
      timeSeconds: entry.timeSeconds,
      distanceM: entry.distanceM,
      pace: performancePace(entry, variant),
      rounds: entry.rounds,
    });
  }
  return points.sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id));
}

export function performanceMetricValue(
  point: PerformancePoint,
  metric: PersonalRecordMetric,
  variant?: ProgressVariant,
): number {
  switch (metric) {
    case 'time':
    case 'complex_time':
      return point.timeSeconds || 0;
    case 'distance':
      return point.distanceM ? Math.round((point.distanceM / 1000) * 100) / 100 : 0;
    case 'pace':
      return point.pace || 0;
    case 'rounds':
      return point.rounds || 0;
    default:
      return point.timeSeconds || point.distanceM || point.rounds || 0;
  }
}

/* ------------------------------------------------------------------ */
/* Метрики комплексов и кардио для графиков                            */
/* ------------------------------------------------------------------ */

export type PerformanceChartMetricKind =
  | 'time'
  | 'rounds'
  | 'distance'
  | 'pace'
  | 'reps'
  | 'added_weight'
  | 'weight'
  | 'overall';

export interface PerformanceChartMetric {
  id: string;
  kind: PerformanceChartMetricKind;
  label: string;
  description: string;
  unit: 'duration' | 'count' | 'kg' | 'km' | 'pace' | 'percent';
  lowerBetter: boolean;
  componentKey?: string;
}

export interface PerformanceComponentSummary {
  key: string;
  name: string;
  kind: ComplexComponent['kind'];
  reps: number;
  addedWeightKg: number;
  weightKg: number;
  distanceM: number;
  timeSeconds: number;
}

export interface PerformanceConditions {
  summary: string;
  componentLines: string[];
}

const componentReps = (component: ComplexComponent): number => {
  if (component.kind === 'cardio') return 0;
  if (component.totalReps && component.totalReps > 0) return component.totalReps;
  if (component.sets && component.reps) return component.sets * component.reps;
  return component.reps || 0;
};

const componentKey = (component: ComplexComponent): string =>
  canonicalExerciseKey(component.name) || component.name.toLowerCase();

export function performanceComponents(entry: PerformanceEntry): PerformanceComponentSummary[] {
  const map = new Map<string, PerformanceComponentSummary>();
  for (const component of entry.components || []) {
    const key = componentKey(component);
    const current = map.get(key);
    const reps = componentReps(component);
    if (!current) {
      map.set(key, {
        key,
        name: component.name,
        kind: component.kind,
        reps,
        addedWeightKg: component.addedWeightKg || 0,
        weightKg: component.weightKg || 0,
        distanceM: component.distanceM || 0,
        timeSeconds: component.timeSeconds || 0,
      });
    } else {
      current.reps += reps;
      current.addedWeightKg = Math.max(current.addedWeightKg, component.addedWeightKg || 0);
      current.weightKg = Math.max(current.weightKg, component.weightKg || 0);
      current.distanceM += component.distanceM || 0;
      current.timeSeconds += component.timeSeconds || 0;
    }
  }
  return [...map.values()];
}

const roundsLabel = (rounds: number): string => {
  const value = Math.abs(rounds) % 100;
  const last = value % 10;
  if (value > 10 && value < 20) return `${rounds} кругов`;
  if (last === 1) return `${rounds} круг`;
  if (last >= 2 && last <= 4) return `${rounds} круга`;
  return `${rounds} кругов`;
};

/** Человекочитаемые условия комплекса: круги, упражнения, время. */
export function performanceEntryConditions(entry: PerformanceEntry): PerformanceConditions {
  const components = performanceComponents(entry);
  const componentLines = components.map((component) => {
    if (component.kind === 'cardio') {
      const distance = component.distanceM
        ? `${formatProgressNumber(component.distanceM / 1000, 2)} км`
        : '';
      const time = component.timeSeconds ? formatDuration(component.timeSeconds) : '';
      return `${component.name}: ${[distance, time].filter(Boolean).join(' · ') || 'кардио'}`;
    }
    const parts = [`${component.reps} повт.`];
    if (component.addedWeightKg > 0) parts.push(`+${component.addedWeightKg} кг`);
    if (component.weightKg > 0) parts.push(`${component.weightKg} кг`);
    return `${component.name}: ${parts.join(' · ')}`;
  });
  const rounds =
    (entry.rounds || 1) > 1 ? roundsLabel(entry.rounds as number) : '';
  const time = entry.timeSeconds ? formatDuration(entry.timeSeconds) : '';
  const distance = entry.distanceM
    ? `${formatProgressNumber(entry.distanceM / 1000, 2)} км`
    : '';
  const componentShort = components
    .map((component) =>
      component.kind === 'cardio' ? component.name : `${component.name} ${component.reps}`,
    )
    .join(' · ');
  const summary = [rounds, componentShort, time, !components.length ? distance : '']
    .filter(Boolean)
    .join(' · ');
  return { summary, componentLines };
}

/** Структура комплекса без значений: повторы, вес, время и круги не входят. */
export function performanceStructureSignature(entry: PerformanceEntry): string {
  if (entry.kind !== 'complex') return '';
  const components = (entry.components || [])
    .map((component) => {
      const volume =
        component.kind === 'cardio'
          ? 'cardio'
          : component.sets
            ? 'sets'
            : component.totalReps
              ? 'total'
              : component.reps
                ? 'reps'
                : 'none';
      return `${component.kind}:${canonicalExerciseKey(component.name)}:${volume}`;
    })
    .sort()
    .join('|');
  const shape = [entry.timeSeconds ? 'timed' : '', entry.distanceM ? 'distance' : '']
    .filter(Boolean)
    .join('+');
  return `${components}#${shape}`;
}

/** Короткий суффикс для названия варианта: «на время», «подходы» и т.п. */
export function performanceFormatNote(entry: PerformanceEntry): string {
  if (entry.kind !== 'complex') return '';
  const parts: string[] = [];
  if (entry.timeSeconds) parts.push('на время');
  if (entry.distanceM) parts.push('с дистанцией');
  const components = entry.components || [];
  if (components.some((component) => component.kind === 'cardio')) parts.push('с кардио');
  if (components.some((component) => component.kind !== 'cardio' && component.sets)) {
    parts.push('подходы');
  } else if (components.some((component) => component.kind !== 'cardio' && component.totalReps)) {
    parts.push('общий объём');
  }
  return parts.slice(0, 2).join(' · ') || 'другой формат';
}

export interface PerformanceOverallPoint extends PerformancePoint {
  value: number;
  baselineId: string;
}

/**
 * Общий прогресс комплекса в процентах от первой записи.
 * Для каждого упражнения базовой записи берётся отношение повторов,
 * затем среднее умножается на отношение количества кругов.
 */
export function buildPerformanceOverallSeries(
  entries: PerformanceEntry[],
  variant?: ProgressVariant,
): PerformanceOverallPoint[] {
  if (!variant || variant.kind !== 'complex') return [];
  const relevant = (entries || []).filter((entry) => performanceEntryMatchesVariant(entry, variant));
  const compositionKey = (entry: PerformanceEntry): string =>
    performanceComponents(entry)
      .map((component) => `${component.kind}:${component.key}`)
      .sort()
      .join('|');
  const groups = new Map<string, PerformanceEntry[]>();
  for (const entry of relevant) {
    if (!entry.components?.length) continue;
    const key = compositionKey(entry);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) || []), entry]);
  }
  const bestGroup = [...groups.values()].sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    return (
      Math.max(...b.map(performanceTimestamp)) - Math.max(...a.map(performanceTimestamp))
    );
  })[0];
  if (!bestGroup || bestGroup.length < 2) return [];
  const sorted = [...bestGroup].sort(
    (a, b) => performanceTimestamp(a) - performanceTimestamp(b) || a.id.localeCompare(b.id),
  );
  const baseline = sorted[0];
  const baselineReps = new Map(
    performanceComponents(baseline)
      .filter((component) => component.reps > 0)
      .map((component) => [component.key, component.reps]),
  );
  if (baselineReps.size < 2) return [];
  const baselineRounds = Math.max(1, baseline.rounds || 1);
  const baselineId = baseline.id;
  return sorted.map((entry) => {
    const current = new Map(
      performanceComponents(entry).map((component) => [component.key, component.reps]),
    );
    let ratioSum = 0;
    for (const [key, baseReps] of baselineReps) {
      ratioSum += baseReps > 0 ? (current.get(key) || 0) / baseReps : 0;
    }
    const roundsFactor = Math.max(1, entry.rounds || 1) / baselineRounds;
    const timestamp = performanceTimestamp(entry);
    return {
      id: entry.id,
      entry,
      timestamp,
      dateKey: entry.date || localDateKey(timestamp),
      dateLabel: formatDateLabel(timestamp),
      fullDateLabel: formatFullDateLabel(timestamp),
      timeSeconds: entry.timeSeconds,
      distanceM: entry.distanceM,
      pace: performancePace(entry, variant),
      rounds: entry.rounds,
      value: round1((ratioSum / baselineReps.size) * roundsFactor * 100),
      baselineId,
    };
  });
}

/** Только те метрики, по которым у выбранного варианта реально есть данные. */
export function performanceChartMetrics(
  entries: PerformanceEntry[],
  variant?: ProgressVariant,
): PerformanceChartMetric[] {
  if (!variant) return [];
  const relevant = (entries || []).filter((entry) => performanceEntryMatchesVariant(entry, variant));
  const options: PerformanceChartMetric[] = [];
  const add = (option: PerformanceChartMetric) => {
    if (!options.some((item) => item.id === option.id)) options.push(option);
  };

  if (relevant.some((entry) => (entry.timeSeconds || 0) > 0)) {
    add({
      id: 'time',
      kind: 'time',
      label: 'Время',
      description: 'Лучшее время',
      unit: 'duration',
      lowerBetter: true,
    });
  }
  const hasRounds =
    variant.kind === 'complex'
      ? relevant.some((entry) => (entry.rounds || 1) > 1)
      : relevant.some((entry) => (entry.rounds || 0) > 0);
  if (hasRounds) {
    add({
      id: 'rounds',
      kind: 'rounds',
      label: 'Раунды',
      description: 'Больше — лучше',
      unit: 'count',
      lowerBetter: false,
    });
  }
  if (variant.kind === 'cardio') {
    if (relevant.some((entry) => (entry.distanceM || 0) > 0)) {
      add({
        id: 'distance',
        kind: 'distance',
        label: 'Дистанция',
        description: 'Больше — лучше',
        unit: 'km',
        lowerBetter: false,
      });
    }
    if (relevant.some((entry) => performancePace(entry, variant) > 0)) {
      add({
        id: 'pace',
        kind: 'pace',
        label: 'Темп',
        description: 'Минус на километр',
        unit: 'pace',
        lowerBetter: true,
      });
    }
  }
  if (buildPerformanceOverallSeries(relevant, variant).length >= 2) {
    add({
      id: 'overall',
      kind: 'overall',
      label: 'Общий прогресс',
      description: 'От первой записи',
      unit: 'percent',
      lowerBetter: false,
    });
  }

  const componentMap = new Map<string, PerformanceComponentSummary>();
  for (const entry of relevant) {
    for (const component of performanceComponents(entry)) {
      if (component.kind === 'cardio') continue;
      if (!componentMap.has(component.key)) componentMap.set(component.key, component);
    }
  }
  for (const component of componentMap.values()) {
    if (relevant.some((entry) =>
      performanceComponents(entry).some(
        (item) => item.key === component.key && item.reps > 0,
      ),
    )) {
      add({
        id: `reps:${component.key}`,
        kind: 'reps',
        label: `${component.name} · повторения`,
        description: variant.kind === 'complex' ? 'За круг' : 'Повторения',
        unit: 'count',
        lowerBetter: false,
        componentKey: component.key,
      });
    }
    if (relevant.some((entry) =>
      performanceComponents(entry).some(
        (item) => item.key === component.key && item.addedWeightKg > 0,
      ),
    )) {
      add({
        id: `added:${component.key}`,
        kind: 'added_weight',
        label: `${component.name} · доп. вес`,
        description: 'Отягощение',
        unit: 'kg',
        lowerBetter: false,
        componentKey: component.key,
      });
    }
    if (relevant.some((entry) =>
      performanceComponents(entry).some(
        (item) => item.key === component.key && item.weightKg > 0,
      ),
    )) {
      add({
        id: `weight:${component.key}`,
        kind: 'weight',
        label: `${component.name} · вес`,
        description: 'Вес снаряда',
        unit: 'kg',
        lowerBetter: false,
        componentKey: component.key,
      });
    }
  }

  if (options.length === 0) {
    options.push({
      id: 'time',
      kind: 'time',
      label: 'Время',
      description: 'Лучшее время',
      unit: 'duration',
      lowerBetter: true,
    });
  }
  return options;
}

/** Значение метрики для записи; undefined — метрики в этой записи нет. */
export function performanceChartMetricValue(
  entry: PerformanceEntry,
  metric: PerformanceChartMetric,
  variant?: ProgressVariant,
): number | undefined {
  switch (metric.kind) {
    case 'time':
      return (entry.timeSeconds || 0) > 0 ? entry.timeSeconds : undefined;
    case 'rounds':
      if (variant?.kind === 'complex') return Math.max(1, entry.rounds || 1);
      return (entry.rounds || 0) > 0 ? entry.rounds : undefined;
    case 'distance':
      return (entry.distanceM || 0) > 0
        ? Math.round((entry.distanceM! / 1000) * 100) / 100
        : undefined;
    case 'pace': {
      const pace = performancePace(entry, variant);
      return pace > 0 ? pace : undefined;
    }
    case 'reps': {
      const component = performanceComponents(entry).find(
        (item) => item.key === metric.componentKey,
      );
      return component && component.reps > 0 ? component.reps : undefined;
    }
    case 'added_weight': {
      const component = performanceComponents(entry).find(
        (item) => item.key === metric.componentKey,
      );
      return component ? component.addedWeightKg : undefined;
    }
    case 'weight': {
      const component = performanceComponents(entry).find(
        (item) => item.key === metric.componentKey,
      );
      return component && component.weightKg > 0 ? component.weightKg : undefined;
    }
    default:
      return undefined;
  }
}

export function defaultRecordMetric(record: PersonalRecord): PersonalRecordMetric {
  if (record.metric) return record.metric;
  if (record.category === 'cardio') return 'time';
  if (record.category === 'complex') return 'complex_time';
  if (record.category === 'strength') return 'one_rep_max';
  return 'best_value';
}

/** Метрики, допустимые для категории: не предлагаем тоннаж кардио. */
export function recordMetricsForCategory(
  category: PersonalRecord['category'],
): PersonalRecordMetric[] {
  switch (category) {
    case 'strength':
      return ['weight_for_reps', 'reps_at_weight', 'one_rep_max', 'tonnage'];
    case 'cardio':
      return ['time', 'distance', 'pace', 'rounds'];
    case 'complex':
      return ['complex_time', 'rounds'];
    default:
      return ['best_value'];
  }
}

export function defaultRecordMetricForCategory(
  category: PersonalRecord['category'],
): PersonalRecordMetric {
  return recordMetricsForCategory(category)[0] || 'best_value';
}

export function isLowerBetterMetric(metric: PersonalRecordMetric, record?: PersonalRecord): boolean {
  if (typeof record?.isLowerBetter === 'boolean') return record.isLowerBetter;
  return metric === 'time' || metric === 'pace' || metric === 'complex_time';
}

export function recordMetricLabel(metric: PersonalRecordMetric): string {
  switch (metric) {
    case 'weight_for_reps':
      return 'Вес на N повторов';
    case 'reps_at_weight':
      return 'Повторы на X кг';
    case 'one_rep_max':
      return '1ПМ';
    case 'tonnage':
      return 'Тоннаж за тренировку';
    case 'time':
      return 'Время';
    case 'distance':
      return 'Дистанция';
    case 'pace':
      return 'Темп';
    case 'rounds':
      return 'Раунды';
    case 'complex_time':
      return 'Время комплекса';
    default:
      return 'Лучшее значение';
  }
}

export interface AutoRecordContext {
  variantId: string;
  variantName: string;
  dateKey: string;
  matrix?: RecordMatrix;
  tonnage?: number;
  performance?: PerformanceEntry;
  /** Для плавания темп хранится в мин/100 м, для остальных — мин/км. */
  paceUnit?: 'min_km' | 'min_100m';
  entryId?: string;
  note?: string;
}

export interface AutoRecordResult {
  records: PersonalRecord[];
  updatedIds: string[];
}

function pickBestWeightEvent(matrix: RecordMatrix, targetReps?: number): RecordEvent | undefined {
  if (targetReps && matrix.weightForReps[targetReps]) return matrix.weightForReps[targetReps];
  return Object.values(matrix.weightForReps).sort((a, b) => b.value - a.value)[0];
}

function pickBestRepsEvent(matrix: RecordMatrix, targetWeight?: number): RecordEvent | undefined {
  if (targetWeight && matrix.repsAtWeight[targetWeight]) return matrix.repsAtWeight[targetWeight];
  return Object.values(matrix.repsAtWeight).sort((a, b) => b.value - a.value)[0];
}

/**
 * Обновляет только те рекорды, которые уже есть в профиле.
 * Новые рекорды из прогресса автоматически не создаются.
 */
export function applyAutoRecordUpdates(
  records: PersonalRecord[],
  context: AutoRecordContext,
): AutoRecordResult {
  const updatedIds: string[] = [];
  const next = (records || []).map((record) => {
    if (record.autoUpdate === false) return record;
    if (context.entryId && (record.linkedEntryIds || []).includes(context.entryId)) return record;
    const matches =
      record.variantId === context.variantId ||
      progressVariantMatchesName(
        {
          id: context.variantId,
          name: context.variantName,
          kind: 'strength',
          aliases: [],
          createdAt: '',
        },
        record.title,
      ) ||
      canonicalExerciseKey(record.title) === canonicalExerciseKey(context.variantName);
    if (!matches) return record;

    if (context.performance && record.category === 'strength') return record;
    if (context.matrix && (record.category === 'cardio' || record.category === 'complex')) return record;

    const metric = defaultRecordMetric(record);
    let candidate = 0;
    let valueText = '';
    let entryId = context.entryId;
    let entryDateKey = context.dateKey;

    if (context.performance) {
      const entry = context.performance;
      entryId = entryId || entry.id;
      entryDateKey = entry.date || context.dateKey;
      if (metric === 'time' || metric === 'complex_time') {
        candidate = entry.timeSeconds || 0;
        valueText = candidate > 0 ? formatDuration(candidate) : '';
      } else if (metric === 'distance') {
        candidate = entry.distanceM ? Math.round((entry.distanceM / 1000) * 100) / 100 : 0;
        valueText = candidate > 0 ? `${formatProgressNumber(candidate, 2)} км` : '';
      } else if (metric === 'pace') {
        const perKm = performancePace(entry);
        candidate =
          perKm && context.paceUnit === 'min_100m'
            ? Math.round((perKm / 10) * 10) / 10
            : perKm || 0;
        valueText = candidate > 0 ? formatPace(candidate, context.paceUnit || 'min_km') : '';
      } else if (metric === 'rounds') {
        candidate = entry.rounds || 0;
        valueText = candidate > 0 ? `${candidate} раундов` : '';
      } else {
        candidate = performanceMetricValue(
          {
            id: entry.id,
            entry,
            timestamp: 0,
            dateKey: entry.date,
            dateLabel: '',
            fullDateLabel: '',
            timeSeconds: entry.timeSeconds,
            distanceM: entry.distanceM,
            pace: performancePace(entry),
            rounds: entry.rounds,
          },
          metric,
        );
        valueText = formatProgressNumber(candidate);
      }
    } else if (context.matrix) {
      const matrix = context.matrix;
      let event: RecordEvent | undefined;
      if (metric === 'one_rep_max') event = matrix.oneRepMax;
      else if (metric === 'weight_for_reps') event = pickBestWeightEvent(matrix, record.targetReps);
      else if (metric === 'reps_at_weight') event = pickBestRepsEvent(matrix, record.targetWeightKg);
      else if (metric === 'tonnage') event = matrix.tonnage;
      else if (metric === 'best_value') event = matrix.oneRepMax || matrix.maxLoad;
      if (!event) return record;
      candidate = event.value;
      valueText =
        metric === 'tonnage'
          ? event.value >= 1000
            ? `${formatProgressNumber(event.value / 1000, 2)} т`
            : `${formatProgressNumber(event.value, 0)} кг`
          : metric === 'reps_at_weight'
            ? `${event.value} повт. × ${formatProgressNumber(event.weight || 0)} кг`
            : metric === 'weight_for_reps'
              ? `${formatProgressNumber(event.value)} кг × ${event.reps} повт.`
              : `${formatProgressNumber(event.value)} кг (1ПМ)`;
      entryId = entryId || event.workoutId;
      entryDateKey = event.dateKey || context.dateKey;
    }

    if (!candidate || candidate <= 0 || !valueText) return record;
    const existing = parseRecordNumericValue(record);
    const lowerBetter = isLowerBetterMetric(metric, record);
    const improved = existing <= 0 || (lowerBetter ? candidate < existing : candidate > existing);
    if (!improved) return record;

    updatedIds.push(record.id);
    return {
      ...record,
      currentBest: valueText,
      numericValue: candidate,
      recordDate: entryDateKey,
      linkedEntryIds: entryId
        ? Array.from(new Set([...(record.linkedEntryIds || []), entryId]))
        : record.linkedEntryIds,
      history: [
        {
          id: `hist_${Date.now()}_${record.id}`,
          date: formatFullDateLabel(dateKeyToTimestamp(entryDateKey)),
          value: valueText,
          numericValue: candidate,
          notes: context.note,
        },
        ...(record.history || []),
      ],
      updatedAt: new Date().toISOString(),
    };
  });
  return { records: next, updatedIds };
}

/* ------------------------------------------------------------------ */
/* Создание записей из рекорда профиля                                 */
/* ------------------------------------------------------------------ */

export interface ParsedRecordPerformance {
  timeSeconds?: number;
  distanceM?: number;
  rounds?: number;
  /** Темп в секундах на километр (для плавания уже пересчитан со 100 м). */
  paceSecPerKm?: number;
}

export function parsePerformanceFromRecord(record: PersonalRecord): ParsedRecordPerformance {
  const text = String(record.currentBest || '').replace(',', '.');
  const pace = text.match(
    /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(?:мин)?\s*\/\s*(100\s*м|100m|км|km)/i,
  );
  let paceSecPerKm: number | undefined;
  if (pace) {
    const seconds = pace[3]
      ? Number(pace[1]) * 3600 + Number(pace[2]) * 60 + Number(pace[3])
      : Number(pace[1]) * 60 + Number(pace[2]);
    const per100 = /100/i.test(pace[4]);
    paceSecPerKm = per100 ? Math.round(seconds * 10) : seconds;
  }
  const duration = pace ? null : text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  const timeSeconds = duration
    ? duration[3]
      ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3])
      : Number(duration[1]) * 60 + Number(duration[2])
    : undefined;
  const distance = text.match(/(\d+(?:\.\d+)?)\s*(км|km|м|m)(?![а-яa-z])/i);
  const distanceM = distance
    ? /км|km/i.test(distance[2])
      ? Math.round(Number(distance[1]) * 1000)
      : Math.round(Number(distance[1]))
    : undefined;
  const rounds = text.match(/(\d+)\s*(раунд|круг)/i);
  return {
    timeSeconds,
    distanceM,
    rounds: rounds ? Number(rounds[1]) : undefined,
    paceSecPerKm,
  };
}

export function buildPerformanceEntryFromRecord(
  record: PersonalRecord,
  variant: ProgressVariant,
): PerformanceEntry | null {
  const parsed = parsePerformanceFromRecord(record);
  if (
    !parsed.timeSeconds &&
    !parsed.distanceM &&
    !parsed.rounds &&
    !parsed.paceSecPerKm
  ) {
    return null;
  }
  const dateKey = record.recordDate || todayKey();
  return {
    id: `perf_record_${record.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    variantId: variant.id,
    variantName: variant.name,
    kind: variant.kind === 'complex' ? 'complex' : 'cardio',
    date: dateKey,
    timeSeconds: parsed.timeSeconds,
    distanceM: parsed.distanceM,
    paceSecPerKm:
      parsed.paceSecPerKm ?? paceSecPerKm(parsed.timeSeconds, parsed.distanceM),
    rounds: parsed.rounds,
    note: record.history?.[0]?.notes,
    source: 'record',
    linkedRecordId: record.id,
    createdAt: new Date().toISOString(),
  };
}

/** Силовой рекорд профиля превращается в одно-подходную запись прогресса. */
export function buildWorkoutFromPersonalRecord(
  record: PersonalRecord,
  variant: ProgressVariant,
  user?: UserProfile,
): WorkoutRecord | null {
  if (record.category !== 'strength') return null;
  const text = String(record.currentBest || '').replace(',', '.').trim();
  const info = bodyweightInfoForVariant(variant) || bodyweightInfoFor(record.title);
  const dateKey = record.recordDate || todayKey();
  const explicitMetric = record.metric;
  let metric = defaultRecordMetric(record);
  // Старые рекорды без metric часто записаны как «120 кг × 3».
  // Для них это вес на повторения, а не 1ПМ.
  if (!explicitMetric && /(?:кг|kg)\s*(?:×|x|\*|на)\s*\d+/i.test(text)) {
    metric = 'weight_for_reps';
  }

  const bodyWeightKg = info
    ? Math.max(0, bodyWeightAt(user, dateKeyToTimestamp(dateKey)))
    : 0;
  const factor = info ? Math.max(0, info.defaultFactor) : 0;
  const supportsOneRepMax = info?.supportsOneRepMax !== false;

  let weight = 0;
  let reps = 1;

  const repsFirst = text.match(
    /(\d+)\s*(?:повт|раз)[^\d]*(\d+(?:\.\d+)?)\s*(?:кг|kg)/i,
  );
  const weightFirst = text.match(
    /(\d+(?:\.\d+)?)\s*(?:кг|kg)[^\d]*(\d+)\s*(?:повт|раз)/i,
  );
  const pair = text.match(
    /(\d+(?:\.\d+)?)\s*(?:кг|kg)?\s*(?:×|x|\*|на)\s*(\d+)/i,
  );
  const kgValue = text.match(/(\d+(?:\.\d+)?)\s*(?:кг|kg)/i);
  const repWord = text.match(/(\d+)\s*(?:повт|раз)/i);
  const firstNumber = text.match(/\d+(?:\.\d+)?/);

  if (metric === 'tonnage') {
    // Тоннаж нельзя честно превратить в один подход: не создаём «5000 кг × 1».
    return null;
  }

  if (metric === 'one_rep_max') {
    if (info && !supportsOneRepMax) return null;
    const numeric = Number(record.numericValue) || Number(firstNumber?.[0]) || 0;
    const repsOnly =
      Boolean(info) &&
      !/(?:кг|kg)/i.test(text) &&
      (/повт|раз/i.test(text) ||
        (!explicitMetric && numeric > 0 && numeric < bodyWeightKg * 1.5));
    if (repsOnly) {
      reps = Math.max(1, Math.round(Number(repWord?.[1]) || numeric || 1));
      weight = Math.max(0, Number(record.targetWeightKg) || 0);
    } else {
      const fullLoad = Math.max(0, numeric || Number(kgValue?.[1]) || 0);
      if (fullLoad <= 0) return null;
      reps = 1;
      weight = info
        ? Math.max(0, round1(fullLoad - bodyWeightKg * factor))
        : round1(fullLoad);
    }
  } else if (metric === 'reps_at_weight') {
    reps = Math.max(
      1,
      Math.round(Number(record.numericValue) || Number(repsFirst?.[1]) || Number(repWord?.[1]) || 1),
    );
    weight = Math.max(
      0,
      Number(record.targetWeightKg) ||
        Number(repsFirst?.[2]) ||
        Number(weightFirst?.[1]) ||
        Number(kgValue?.[1]) ||
        0,
    );
    if (repsFirst) reps = Math.max(1, Number(repsFirst[1]));
    if (weightFirst && !record.targetWeightKg) {
      weight = Math.max(0, Number(weightFirst[1]));
      reps = Math.max(1, Number(weightFirst[2]));
    }
  } else if (metric === 'weight_for_reps') {
    reps = Math.max(
      1,
      Math.round(
        Number(record.targetReps) ||
          Number(pair?.[2]) ||
          Number(record.numericValue) ||
          1,
      ),
    );
    weight = Math.max(0, Number(kgValue?.[1]) || Number(pair?.[1]) || 0);
    if (pair && !kgValue) weight = Math.max(0, Number(pair[1]));
    if (info && weight <= 0) weight = Math.max(0, Number(record.targetWeightKg) || 0);
  } else {
    // Старые записи и произвольные значения.
    if (pair) {
      weight = Math.max(0, Number(pair[1]));
      reps = Math.max(1, Number(pair[2]));
    } else if (info) {
      reps = Math.max(1, Math.round(Number(repWord?.[1]) || Number(record.numericValue) || 1));
      weight = Math.max(0, Number(record.targetWeightKg) || 0);
    } else if (kgValue) {
      weight = Math.max(0, Number(kgValue[1]));
      reps = Math.max(1, Number(repWord?.[1]) || 1);
    } else {
      return null;
    }
  }

  if ((!info && weight <= 0) || reps <= 0) return null;
  const workout = buildManualWorkoutRecord({
    exerciseName: variant.name,
    dateKey,
    weight,
    reps,
    bodyWeightKg: info ? bodyWeightKg : undefined,
    bodyweightFactor: factor,
    includeBodyweight: Boolean(info),
    supportsOneRepMax,
    note: record.history?.[0]?.notes || 'Внесено из личного рекорда',
    title: `Рекорд профиля: ${variant.name}`,
  });
  workout.source = 'profile_record';
  workout.exercises[0].variantId = variant.id;
  return workout;
}

export interface ProfileProgressBackfillResult {
  records: PersonalRecord[];
  variants: ProgressVariant[];
  workouts: WorkoutRecord[];
  entries: PerformanceEntry[];
  changed: boolean;
}

function backfillRecordDateKey(record: PersonalRecord): string {
  if (record.recordDate) return record.recordDate;
  const created = parseTimestamp(record.createdAt);
  return created > 0 ? localDateKey(created) : todayKey();
}

/**
 * Одноразовый перенос старых рекордов профиля в прогресс.
 * Идемпотентность держится на linkedEntryIds: записи со ссылкой не трогаем.
 * Для тоннажа синтетический подход не создаём — вернуть честную точку нельзя.
 */
export function backfillProgressFromPersonalRecords(
  records: PersonalRecord[],
  variants: ProgressVariant[],
  user?: UserProfile,
): ProfileProgressBackfillResult {
  const nextVariants = [...(variants || [])];
  const workouts: WorkoutRecord[] = [];
  const entries: PerformanceEntry[] = [];
  let changed = false;

  const nextRecords = (records || []).map((record) => {
    if ((record.linkedEntryIds || []).length > 0) return record;

    const kind: ProgressVariantKind =
      record.category === 'cardio'
        ? 'cardio'
        : record.category === 'complex'
          ? 'complex'
          : variantKindForExercise(record.title);
    const existing =
      resolveProgressVariantForKinds(nextVariants, record.variantId, [kind]) ||
      resolveProgressVariantForKinds(nextVariants, record.title, [kind]);
    const variant = existing || createProgressVariant(record.title, kind);
    const normalized: PersonalRecord = {
      ...record,
      variantId: variant.id,
      metric: record.metric || defaultRecordMetric(record),
      recordDate: backfillRecordDateKey(record),
      autoUpdate: record.autoUpdate ?? true,
    };

    let linkedId: string | undefined;
    if (normalized.category === 'strength') {
      const workout = buildWorkoutFromPersonalRecord(normalized, variant, user);
      if (workout) {
        workouts.push(workout);
        linkedId = workout.id;
      }
    } else if (normalized.category === 'cardio' || normalized.category === 'complex') {
      const entry = buildPerformanceEntryFromRecord(normalized, variant);
      if (entry) {
        entries.push(entry);
        linkedId = entry.id;
      }
    }

    if (!linkedId) return record;
    changed = true;
    if (!existing) nextVariants.push(variant);
    return {
      ...normalized,
      linkedEntryIds: Array.from(new Set([...(record.linkedEntryIds || []), linkedId])),
    };
  });

  return { records: nextRecords, variants: nextVariants, workouts, entries, changed };
}
