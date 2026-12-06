/**
 * Расчёты раздела «Прогресс»: канонические названия упражнений, серия
 * результатов по тренировкам, собственный вес и ручные записи.
 *
 * Здесь нет React и DOM: всё покрывается обычными unit-тестами.
 */
import type {
  CompletedSet,
  PersonalRecord,
  UserProfile,
  WorkoutRecord,
} from '../types';
import { calculateNormalizedReps, calculateOneRepMax } from '../utils/oneRepMax';

export type ProgressMetric = 'one_rep_max' | 'max_weight' | 'reps' | 'tonnage';
export type RepsMode = 'total' | 'best_set';
export type BodyweightKind = 'pullup' | 'dip' | 'pushup';

export interface BodyweightInfo {
  kind: BodyweightKind;
  /** Доля веса тела, которая реально участвует в движении. */
  defaultFactor: number;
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
  bodyWeightKg: number;
  bodyweightFactor: number;
  usesBodyweight: boolean;
  oneRepMax: number;
  maxWeight: number;
  repsTotal: number;
  repsBestSet: number;
  tonnage: number;
  setCount: number;
  notes?: string;
}

export interface BuildSeriesOptions {
  user?: UserProfile;
  includeBodyweight?: boolean;
  bodyweightFactor?: number;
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
  label: string;
}> = [
  { kind: 'dip', pattern: /брус|dips?/i, defaultFactor: 1, label: 'Брусья' },
  { kind: 'pullup', pattern: /подтягиван|pull.?up|chin.?up/i, defaultFactor: 1, label: 'Подтягивания' },
  { kind: 'pushup', pattern: /отжимани|push.?up/i, defaultFactor: 0.65, label: 'Отжимания' },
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
  return rule ? { kind: rule.kind, defaultFactor: rule.defaultFactor, label: rule.label } : null;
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
 * Строит серию по возрастанию даты. Одна тренировка = одна точка.
 * Для своего веса нагрузка = вес тела × доля + отягощение.
 */
export function buildExerciseSeries(
  workouts: WorkoutRecord[],
  exerciseKey: string,
  options: BuildSeriesOptions = {},
): ProgressPoint[] {
  const key = canonicalExerciseKey(exerciseKey);
  if (!key) return [];

  const points: ProgressPoint[] = [];
  const includeBodyweight = options.includeBodyweight !== false;

  for (const workout of workouts || []) {
    if (!isCompletedWorkout(workout)) continue;
    const timestamp = workoutTimestamp(workout);
    if (timestamp <= 0) continue;

    for (const exercise of workout.exercises || []) {
      if (canonicalExerciseKey(exercise.name) !== key) continue;
      const sets = (exercise.sets || []).filter((set) => Number(set.reps) > 0);
      if (sets.length === 0) continue;

      const bodyweight = bodyweightInfoFor(exercise.name);
      const usesBodyweight = Boolean(bodyweight) && includeBodyweight;
      const factor = usesBodyweight
        ? Math.max(0, options.bodyweightFactor ?? bodyweight?.defaultFactor ?? 0)
        : 0;
      const bodyWeightKg = usesBodyweight ? bodyWeightAt(options.user, timestamp) : 0;
      const loadFor = (weight: number): number =>
        usesBodyweight ? round1(bodyWeightKg * factor + Number(weight || 0)) : round1(Number(weight || 0));

      let bestSet: CompletedSet | null = null;
      let bestOneRepMax = 0;
      let bestLoad = 0;
      let maxWeight = 0;
      let tonnage = 0;
      let repsTotal = 0;
      let usableSets = 0;

      for (const set of sets) {
        const weight = Math.max(0, Number(set.weight) || 0);
        const reps = Math.max(0, Math.round(Number(set.reps) || 0));
        if (reps <= 0) continue;
        const load = loadFor(weight);
        if (load <= 0) continue;

        const oneRepMax = calculateOneRepMax(load, reps).honestConsensus;
        tonnage += load * reps;
        repsTotal += reps;
        maxWeight = Math.max(maxWeight, load);
        usableSets += 1;

        if (oneRepMax > bestOneRepMax) {
          bestOneRepMax = oneRepMax;
          bestLoad = load;
          bestSet = set;
        }
      }

      if (!bestSet || usableSets === 0) continue;

      points.push({
        id: workout.id,
        workoutId: workout.id,
        timestamp,
        dateKey: localDateKey(timestamp),
        dateLabel: formatDateLabel(timestamp),
        fullDateLabel: formatFullDateLabel(timestamp),
        timeLabel: formatTimeLabel(timestamp),
        workoutTitle: workout.title || 'Тренировка',
        exerciseName: exerciseDisplayName(exercise.name),
        bestSetId: bestSet.id,
        bestSetWeight: round1(Number(bestSet.weight) || 0),
        bestSetReps: Math.max(0, Math.round(Number(bestSet.reps) || 0)),
        bestSetLoadKg: round1(bestLoad),
        bodyWeightKg,
        bodyweightFactor: factor,
        usesBodyweight,
        oneRepMax: round1(bestOneRepMax),
        maxWeight: round1(maxWeight),
        repsTotal,
        repsBestSet: Math.max(0, Math.round(Number(bestSet.reps) || 0)),
        tonnage: round1(tonnage),
        setCount: usableSets,
        notes: exercise.notes,
      });
    }
  }

  return points.sort((a, b) => a.timestamp - b.timestamp || a.workoutId.localeCompare(b.workoutId));
}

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
  const includeBodyweight = Boolean(info) && input.includeBodyweight !== false;
  const factor = includeBodyweight
    ? Math.max(0, input.bodyweightFactor ?? info?.defaultFactor ?? 0)
    : 0;
  const bodyWeightKg = includeBodyweight ? Math.max(0, Number(input.bodyWeightKg) || 0) : 0;
  const weight = Math.max(0, round1(Number(input.weight) || 0));
  const reps = Math.max(1, Math.round(Number(input.reps) || 1));
  const load = round1(includeBodyweight ? bodyWeightKg * factor + weight : weight);
  const oneRepMax = calculateOneRepMax(load, reps).honestConsensus;
  const timestamp = manualTimestamp(input.dateKey || todayKey());
  const iso = new Date(timestamp).toISOString();
  const id = `manual_${timestamp}_${slugify(name)}`;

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
        best1RM: oneRepMax,
        sets: [set],
      },
    ],
    totalTonnageKg: round1(load * reps),
    status: 'completed',
  };
}

/**
 * Ручной 1ПМ из «Тела»: для своего веса сохраняем добавку так,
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
  const match = String(record.currentBest || '')
    .replace(',', '.')
    .match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : 0;
}
