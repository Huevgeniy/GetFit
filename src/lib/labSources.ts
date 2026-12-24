/**
 * Источники реальных данных для Лаборатории.
 *
 * Те же данные, что видит «Прогресс»: сон, шаги, питание, тренировки,
 * упражнения из истории, кардио/комплексы, тело и свои показатели.
 * Никаких выдуманных значений: если за дату данных нет — возвращается пусто.
 */
import type {
  CustomMetric,
  DailyNutritionRecord,
  Experiment,
  ExperimentMetric,
  ExperimentMetricSource,
  PerformanceEntry,
  ProgressVariant,
  SleepRecord,
  UserProfile,
  WorkoutRecord,
} from '../types';
import {
  buildBodyProgressSeries,
  bodyProgressMetricInfo,
  listBodyProgressMetrics,
} from './bodyProgress';
import { normalizeBodyProfile } from './bodyModel';
import { localDayKey, localDayKeyFromValue } from './date';
import {
  buildExerciseSeries,
  buildPerformanceSeries,
  collectHistoryVariants,
  resolveProgressVariant,
} from './progress';

export type LabSourceGroup = 'recovery' | 'nutrition' | 'training' | 'performance' | 'body' | 'custom';

export interface LabSeriesPoint {
  date: string;
  value: number | boolean;
}

export interface LabAppData {
  today?: string;
  user?: UserProfile;
  /** Силовые тренировки (как в «Прогрессе»: buildExerciseSeries). */
  pastWorkouts?: WorkoutRecord[];
  /** Объединённая история для тоннажа/RPE/длительности. */
  trainingSessions?: WorkoutRecord[];
  performanceEntries?: PerformanceEntry[];
  sleepRecords?: SleepRecord[];
  nutritionRecords?: DailyNutritionRecord[];
  progressVariants?: ProgressVariant[];
  customMetrics?: CustomMetric[];
}

export interface LabSourceDefinition {
  id: string;
  label: string;
  group: LabSourceGroup;
  unit: string;
  valueType: 'number' | 'boolean';
  hint?: string;
  lowerBetter?: boolean;
  requires?: 'exercise' | 'performanceVariant' | 'bodyMetric';
}

/** Каталог простых источников (без выбора упражнения/варианта/метрики тела). */
export const LAB_SOURCE_CATALOG: LabSourceDefinition[] = [
  { id: 'sleep.duration', label: 'Сон · длительность', group: 'recovery', unit: 'ч', valueType: 'number', hint: 'Из записей сна' },
  { id: 'sleep.quality', label: 'Сон · качество', group: 'recovery', unit: 'баллы (1–10)', valueType: 'number', hint: 'Из записей сна' },
  { id: 'steps.count', label: 'Шаги за день', group: 'recovery', unit: 'шагов', valueType: 'number', hint: 'Из профиля' },
  { id: 'nutrition.calories', label: 'Калории', group: 'nutrition', unit: 'ккал', valueType: 'number', hint: 'Из дневника питания' },
  { id: 'nutrition.protein', label: 'Белок', group: 'nutrition', unit: 'г', valueType: 'number', hint: 'Из дневника питания' },
  { id: 'nutrition.fat', label: 'Жиры', group: 'nutrition', unit: 'г', valueType: 'number', hint: 'Из дневника питания' },
  { id: 'nutrition.carbs', label: 'Углеводы', group: 'nutrition', unit: 'г', valueType: 'number', hint: 'Из дневника питания' },
  { id: 'nutrition.fiber', label: 'Клетчатка', group: 'nutrition', unit: 'г', valueType: 'number', hint: 'Из дневника питания' },
  { id: 'nutrition.water', label: 'Вода', group: 'nutrition', unit: 'л', valueType: 'number', hint: 'Из дневника питания' },
  { id: 'workout.count', label: 'Тренировок за день', group: 'training', unit: 'шт', valueType: 'number', hint: 'Из истории тренировок' },
  { id: 'workout.tonnage', label: 'Тоннаж за день', group: 'training', unit: 'кг', valueType: 'number', hint: 'Сумма за тренировки дня' },
  { id: 'workout.duration', label: 'Длительность тренировок', group: 'training', unit: 'мин', valueType: 'number', hint: 'Из истории тренировок' },
  { id: 'workout.rpe', label: 'Средний RPE', group: 'training', unit: 'баллы (1–10)', valueType: 'number', hint: 'Средний RPE подходов за день', lowerBetter: true },
  { id: 'workout.sets', label: 'Рабочих подходов', group: 'training', unit: 'подходов', valueType: 'number', hint: 'Из истории тренировок' },
  { id: 'exercise.one_rep_max', label: 'Упражнение · расчётный 1ПМ', group: 'training', unit: 'кг', valueType: 'number', hint: 'Как в «Прогрессе»', requires: 'exercise' },
  { id: 'exercise.max_weight', label: 'Упражнение · лучший вес', group: 'training', unit: 'кг', valueType: 'number', hint: 'Как в «Прогрессе»', requires: 'exercise' },
  { id: 'exercise.reps', label: 'Упражнение · повторения', group: 'training', unit: 'повт.', valueType: 'number', hint: 'Сумма повторений за тренировку', requires: 'exercise' },
  { id: 'exercise.tonnage', label: 'Упражнение · тоннаж', group: 'training', unit: 'кг', valueType: 'number', hint: 'Сумма за тренировку', requires: 'exercise' },
  { id: 'performance.time', label: 'Кардио/комплекс · время', group: 'performance', unit: 'сек', valueType: 'number', hint: 'Из записей кардио и комплексов', lowerBetter: true, requires: 'performanceVariant' },
  { id: 'performance.distance', label: 'Кардио · дистанция', group: 'performance', unit: 'км', valueType: 'number', hint: 'Из записей кардио', requires: 'performanceVariant' },
  { id: 'performance.pace', label: 'Кардио · темп', group: 'performance', unit: 'сек', valueType: 'number', hint: 'Меньше — быстрее', lowerBetter: true, requires: 'performanceVariant' },
  { id: 'performance.rounds', label: 'Комплекс · раунды', group: 'performance', unit: 'раундов', valueType: 'number', hint: 'Из записей комплексов', requires: 'performanceVariant' },
  { id: 'body.metric', label: 'Тело · метрика', group: 'body', unit: '', valueType: 'number', hint: 'Вес, состав тела, замеры, свои метрики', requires: 'bodyMetric' },
  { id: 'custom.metric', label: 'Свой показатель', group: 'custom', unit: '', valueType: 'number', hint: 'Значения из каталога показателей' },
];

export const LAB_SOURCE_IDS = new Set<string>(LAB_SOURCE_CATALOG.map((item) => item.id));

export function isKnownLabSourceId(id: unknown): boolean {
  return LAB_SOURCE_IDS.has(String(id || ''));
}

export const LAB_SOURCE_GROUP_LABELS: Record<LabSourceGroup, string> = {
  recovery: 'Сон и активность',
  nutrition: 'Питание и вода',
  training: 'Тренировки и упражнения',
  performance: 'Кардио и комплексы',
  body: 'Тело',
  custom: 'Свои показатели',
};

export interface LabSourceChoice {
  /** Уникальный ключ для селектора. */
  key: string;
  label: string;
  group: LabSourceGroup;
  unit: string;
  valueType: 'number' | 'boolean';
  lowerBetter?: boolean;
  /** Сколько дат с реальными данными. */
  count: number;
  source: ExperimentMetricSource;
}

function dataToday(data: LabAppData): string {
  return data.today || localDayKey();
}

function pointsFromMap(
  map: Map<string, number | boolean>,
  filter?: (value: number | boolean) => boolean,
): LabSeriesPoint[] {
  const points: LabSeriesPoint[] = [];
  for (const [date, value] of map.entries()) {
    if (typeof value === 'number' && !Number.isFinite(value)) continue;
    if (filter && !filter(value)) continue;
    points.push({ date, value });
  }
  return points.sort((a, b) => a.date.localeCompare(b.date));
}

function workoutDateKey(workout: WorkoutRecord): string {
  return (
    localDayKeyFromValue(workout.date) ||
    localDayKeyFromValue(workout.completedAt) ||
    localDayKeyFromValue(workout.startedAt) ||
    ''
  );
}

function buildWorkoutDailyAggregates(data: LabAppData): Record<string, Map<string, number>> {
  const count = new Map<string, number>();
  const tonnage = new Map<string, number>();
  const duration = new Map<string, number>();
  const sets = new Map<string, number>();
  const rpeSum = new Map<string, number>();
  const rpeCount = new Map<string, number>();
  const sessions = (data.trainingSessions && data.trainingSessions.length
    ? data.trainingSessions
    : data.pastWorkouts) || [];
  const add = (map: Map<string, number>, date: string, value: number) => {
    map.set(date, (map.get(date) || 0) + value);
  };
  for (const workout of sessions) {
    if (!workout || workout.status === 'in_progress' || workout.status === 'abandoned') continue;
    const date = workoutDateKey(workout);
    if (!date) continue;
    add(count, date, 1);
    if (Number.isFinite(Number(workout.totalTonnageKg))) add(tonnage, date, Number(workout.totalTonnageKg));
    if (Number.isFinite(Number(workout.durationMinutes))) add(duration, date, Number(workout.durationMinutes));
    for (const exercise of workout.exercises || []) {
      for (const set of exercise.sets || []) {
        add(sets, date, 1);
        if (typeof set.rpe === 'number' && Number.isFinite(set.rpe) && set.rpe > 0) {
          add(rpeSum, date, set.rpe);
          add(rpeCount, date, 1);
        }
      }
    }
  }
  const rpe = new Map<string, number>();
  for (const [date, sum] of rpeSum.entries()) {
    const n = rpeCount.get(date) || 0;
    if (n > 0) rpe.set(date, Math.round((sum / n) * 100) / 100);
  }
  return { 'workout.count': count, 'workout.tonnage': tonnage, 'workout.duration': duration, 'workout.sets': sets, 'workout.rpe': rpe };
}

function sleepSeries(data: LabAppData, field: 'durationHours' | 'qualityScore'): LabSeriesPoint[] {
  const map = new Map<string, number | boolean>();
  const list = [...(data.sleepRecords || [])].reverse();
  for (const record of list) {
    if (!record) continue;
    const date = localDayKeyFromValue(record.date);
    const value = Number(record[field]);
    if (!date || !Number.isFinite(value)) continue;
    if (field === 'durationHours' && value <= 0) continue;
    if (field === 'qualityScore' && (value <= 0 || value > 10)) continue;
    map.set(date, value);
  }
  return pointsFromMap(map);
}

function nutritionSeries(data: LabAppData, field: 'calories' | 'protein' | 'fat' | 'carbs' | 'fiber' | 'water'): LabSeriesPoint[] {
  const map = new Map<string, number | boolean>();
  const list = [...(data.nutritionRecords || [])].reverse();
  for (const record of list) {
    if (!record) continue;
    const date = localDayKeyFromValue(record.date);
    if (!date) continue;
    let value: number;
    if (field === 'water') {
      if (record.waterMl === undefined || record.waterMl === null) continue;
      value = Number(record.waterMl) / 1000;
    } else if (field === 'calories') value = Number(record.totalCalories);
    else if (field === 'protein') value = Number(record.totalProtein);
    else if (field === 'fat') value = Number(record.totalFat);
    else if (field === 'carbs') value = Number(record.totalCarbs);
    else value = Number(record.totalFiber);
    if (!Number.isFinite(value) || value < 0) continue;
    map.set(date, Math.round(value * 100) / 100);
  }
  return pointsFromMap(map);
}

function stepsSeries(data: LabAppData): LabSeriesPoint[] {
  const map = new Map<string, number | boolean>();
  const steps = data.user?.dailySteps || {};
  for (const date of Object.keys(steps)) {
    const value = Number(steps[date]);
    if (!localDayKeyFromValue(date)) continue;
    if (!Number.isFinite(value) || value <= 0) continue;
    map.set(date, Math.round(value));
  }
  return pointsFromMap(map);
}

function historyVariants(data: LabAppData): ProgressVariant[] {
  return collectHistoryVariants(
    data.progressVariants || [],
    data.pastWorkouts || [],
    data.performanceEntries || [],
  );
}

function exerciseSeries(
  data: LabAppData,
  source: ExperimentMetricSource,
  field: 'one_rep_max' | 'max_weight' | 'reps' | 'tonnage',
): LabSeriesPoint[] {
  const variants = historyVariants(data);
  const variant =
    resolveProgressVariant(variants, source.variantId || source.exercise || '') ||
    resolveProgressVariant(variants, source.exercise || '');
  const name = variant?.name || source.exercise || '';
  if (!name) return [];
  const points = buildExerciseSeries(data.pastWorkouts || [], name, {
    user: data.user,
    dedupe: true,
    aliases: variant?.aliases || [],
    variantId: variant?.id,
    variant,
  });
  const map = new Map<string, number | boolean>();
  for (const point of points) {
    const value =
      field === 'one_rep_max'
        ? point.oneRepMax
        : field === 'max_weight'
          ? point.maxWeight
          : field === 'reps'
            ? point.repsTotal
            : point.tonnage;
    if (!Number.isFinite(value) || value <= 0) continue;
    if (!localDayKeyFromValue(point.dateKey)) continue;
    map.set(point.dateKey, Math.round(value * 100) / 100);
  }
  return pointsFromMap(map);
}

function performanceSeries(
  data: LabAppData,
  source: ExperimentMetricSource,
  field: 'time' | 'distance' | 'pace' | 'rounds',
): LabSeriesPoint[] {
  const variant = resolveProgressVariant(data.progressVariants || [], source.variantId || '');
  if (!variant) return [];
  const points = buildPerformanceSeries(data.performanceEntries || [], variant.id, variant);
  const map = new Map<string, number | boolean>();
  for (const point of points) {
    let value: number | undefined;
    if (field === 'time') value = point.timeSeconds && point.timeSeconds > 0 ? point.timeSeconds : undefined;
    else if (field === 'distance') value = point.distanceM && point.distanceM > 0 ? point.distanceM / 1000 : undefined;
    else if (field === 'pace') value = point.pace && point.pace > 0 ? point.pace : undefined;
    else {
      const rounds = variant.kind === 'complex' ? Math.max(1, point.rounds || 1) : point.rounds || 0;
      value = rounds > 0 ? rounds : undefined;
    }
    if (value === undefined || !Number.isFinite(value) || !localDayKeyFromValue(point.dateKey)) continue;
    map.set(point.dateKey, Math.round(value * 100) / 100);
  }
  return pointsFromMap(map);
}

function bodyMetricSeries(data: LabAppData, source: ExperimentMetricSource): LabSeriesPoint[] {
  const key = source.bodyKey || (source.customMetricId ? `custom.${source.customMetricId}` : '');
  if (!key) return [];
  const profile = normalizeBodyProfile(data.user?.bodyProfile);
  const points = buildBodyProgressSeries(profile, data.user, key);
  const map = new Map<string, number | boolean>();
  for (const point of points) {
    if (!Number.isFinite(point.value) || !localDayKeyFromValue(point.date)) continue;
    map.set(point.date, Math.round(point.value * 100) / 100);
  }
  return pointsFromMap(map);
}

function customLabMetricSeries(data: LabAppData, source: ExperimentMetricSource): LabSeriesPoint[] {
  const metric = (data.customMetrics || []).find((item) => item.id === source.labMetricId);
  if (!metric) return [];
  const boolean = metric.trackingType === 'boolean';
  const map = new Map<string, number | boolean>();
  for (const date of Object.keys(metric.values || {})) {
    if (!localDayKeyFromValue(date)) continue;
    const raw = metric.values![date]?.value;
    if (boolean) {
      if (typeof raw === 'boolean') map.set(date, raw);
      else if (raw === 'да' || raw === 1 || raw === '1') map.set(date, true);
      else if (raw === 'нет' || raw === 0 || raw === '0') map.set(date, false);
      else continue;
    } else {
      const numeric = Number(typeof raw === 'string' ? raw.replace(',', '.') : raw);
      if (Number.isFinite(numeric)) map.set(date, Math.round(numeric * 100) / 100);
    }
  }
  return pointsFromMap(map);
}

/** Ряд реальных значений источника по датам (по возрастанию даты). */
export function resolveLabSourceSeries(
  data: LabAppData,
  source?: ExperimentMetricSource | null,
): LabSeriesPoint[] {
  if (!source || source.kind !== 'app' || !source.sourceId) return [];
  const id = source.sourceId;
  switch (id) {
    case 'sleep.duration':
      return sleepSeries(data, 'durationHours');
    case 'sleep.quality':
      return sleepSeries(data, 'qualityScore');
    case 'steps.count':
      return stepsSeries(data);
    case 'nutrition.calories':
      return nutritionSeries(data, 'calories');
    case 'nutrition.protein':
      return nutritionSeries(data, 'protein');
    case 'nutrition.fat':
      return nutritionSeries(data, 'fat');
    case 'nutrition.carbs':
      return nutritionSeries(data, 'carbs');
    case 'nutrition.fiber':
      return nutritionSeries(data, 'fiber');
    case 'nutrition.water':
      return nutritionSeries(data, 'water');
    case 'workout.count':
    case 'workout.tonnage':
    case 'workout.duration':
    case 'workout.sets':
    case 'workout.rpe': {
      const aggregates = buildWorkoutDailyAggregates(data);
      return pointsFromMap(aggregates[id] || new Map());
    }
    case 'exercise.one_rep_max':
      return exerciseSeries(data, source, 'one_rep_max');
    case 'exercise.max_weight':
      return exerciseSeries(data, source, 'max_weight');
    case 'exercise.reps':
      return exerciseSeries(data, source, 'reps');
    case 'exercise.tonnage':
      return exerciseSeries(data, source, 'tonnage');
    case 'performance.time':
      return performanceSeries(data, source, 'time');
    case 'performance.distance':
      return performanceSeries(data, source, 'distance');
    case 'performance.pace':
      return performanceSeries(data, source, 'pace');
    case 'performance.rounds':
      return performanceSeries(data, source, 'rounds');
    case 'body.metric':
      return bodyMetricSeries(data, source);
    case 'custom.metric':
      return customLabMetricSeries(data, source);
    default:
      return [];
  }
}

/** Значение источника на конкретную дату; undefined — данных нет. */
export function labSourceValueOn(
  data: LabAppData,
  source: ExperimentMetricSource | null | undefined,
  date: string,
): number | boolean | undefined {
  const point = resolveLabSourceSeries(data, source).find((item) => item.date === date);
  return point?.value;
}

/** Человекочитаемое описание источника и число дат с данными. */
export function describeLabSource(
  data: LabAppData,
  source?: ExperimentMetricSource | null,
): { label: string; unit: string; count: number; valueType: 'number' | 'boolean'; sound: boolean } {
  if (!source || source.kind !== 'app' || !source.sourceId) {
    return { label: 'Вручную', unit: '', count: 0, valueType: 'number', sound: false };
  }
  const id = source.sourceId;
  const base = LAB_SOURCE_CATALOG.find((item) => item.id === id);
  let label = base?.label || id;
  let unit = base?.unit || '';
  let valueType: 'number' | 'boolean' = base?.valueType || 'number';
  if (id.startsWith('exercise.')) {
    label = `${source.exercise || 'Упражнение'} · ${label.replace('Упражнение · ', '')}`;
  } else if (id.startsWith('performance.')) {
    const variant = resolveProgressVariant(data.progressVariants || [], source.variantId || '');
    label = `${variant?.name || 'Кардио/комплекс'} · ${label.replace('Кардио/комплекс · ', '').replace('Кардио · ', '').replace('Комплекс · ', '')}`;
    if (id === 'performance.pace' && variant?.paceUnit === 'min_100m') unit = 'сек/100м';
    else if (id === 'performance.pace') unit = 'сек/км';
  } else if (id === 'body.metric') {
    const profile = normalizeBodyProfile(data.user?.bodyProfile);
    const info = bodyProgressMetricInfo(profile, source.bodyKey || `custom.${source.customMetricId || ''}`);
    label = `Тело · ${info?.label || 'метрика'}`;
    unit = info?.unit || '';
  } else if (id === 'custom.metric') {
    const metric = (data.customMetrics || []).find((item) => item.id === source.labMetricId);
    label = `Свой показатель · ${metric?.name || 'не найден'}`;
    unit = metric?.unit || '';
    valueType = metric?.trackingType === 'boolean' ? 'boolean' : 'number';
  }
  const count = resolveLabSourceSeries(data, source).length;
  return { label, unit, count, valueType, sound: count > 0 };
}

/** Все источники с данными для выпадающих списков мастера и каталога. */
export function listAvailableSources(data: LabAppData): LabSourceChoice[] {
  const choices: LabSourceChoice[] = [];
  const push = (choice: LabSourceChoice) => {
    if (choice.count > 0) choices.push(choice);
  };
  for (const def of LAB_SOURCE_CATALOG) {
    if (def.requires) continue;
    const series = resolveLabSourceSeries(data, { kind: 'app', sourceId: def.id });
    push({
      key: def.id,
      label: def.label,
      group: def.group,
      unit: def.unit,
      valueType: def.valueType,
      lowerBetter: def.lowerBetter,
      count: series.length,
      source: { kind: 'app', sourceId: def.id },
    });
  }

  const variants = historyVariants(data);
  for (const variant of variants) {
    if (variant.kind === 'strength' || variant.kind === 'bodyweight') {
      for (const id of ['exercise.one_rep_max', 'exercise.max_weight', 'exercise.reps', 'exercise.tonnage']) {
        const def = LAB_SOURCE_CATALOG.find((item) => item.id === id)!;
        const source: ExperimentMetricSource = {
          kind: 'app',
          sourceId: id,
          exercise: variant.name,
          variantId: variant.id,
        };
        const count = resolveLabSourceSeries(data, source).length;
        push({
          key: `${id}::${variant.id}`,
          label: `${variant.name} · ${def.label.replace('Упражнение · ', '')}`,
          group: 'training',
          unit: def.unit,
          valueType: 'number',
          count,
          source,
        });
      }
    } else {
      for (const id of ['performance.time', 'performance.distance', 'performance.pace', 'performance.rounds']) {
        if ((id === 'performance.distance' || id === 'performance.pace') && variant.kind !== 'cardio') continue;
        const def = LAB_SOURCE_CATALOG.find((item) => item.id === id)!;
        const source: ExperimentMetricSource = {
          kind: 'app',
          sourceId: id,
          variantId: variant.id,
          performanceMetric: id.replace('performance.', ''),
        };
        const count = resolveLabSourceSeries(data, source).length;
        let unit = def.unit;
        if (id === 'performance.pace') unit = variant.paceUnit === 'min_100m' ? 'сек/100м' : 'сек/км';
        push({
          key: `${id}::${variant.id}`,
          label: `${variant.name} · ${id === 'performance.time' ? 'время' : id === 'performance.distance' ? 'дистанция' : id === 'performance.pace' ? 'темп' : 'раунды'}`,
          group: 'performance',
          unit,
          valueType: 'number',
          lowerBetter: def.lowerBetter,
          count,
          source,
        });
      }
    }
  }

  const profile = normalizeBodyProfile(data.user?.bodyProfile);
  const bodyMetrics = listBodyProgressMetrics(profile);
  for (const info of bodyMetrics) {
    const source: ExperimentMetricSource = { kind: 'app', sourceId: 'body.metric', bodyKey: info.key };
    const count = buildBodyProgressSeries(profile, data.user, info.key).length;
    push({
      key: `body.metric::${info.key}`,
      label: `Тело · ${info.label}`,
      group: 'body',
      unit: info.unit,
      valueType: 'number',
      lowerBetter: info.lowerBetter,
      count,
      source,
    });
  }

  for (const metric of data.customMetrics || []) {
    const valueType = metric.trackingType === 'boolean' ? 'boolean' : 'number';
    const source: ExperimentMetricSource = { kind: 'app', sourceId: 'custom.metric', labMetricId: metric.id };
    const count = resolveLabSourceSeries(data, source).length;
    push({
      key: `custom.metric::${metric.id}`,
      label: `Свой показатель · ${metric.name}`,
      group: 'custom',
      unit: metric.unit,
      valueType,
      lowerBetter: Boolean(metric.isLowerBetter),
      count,
      source,
    });
  }
  return choices;
}

/**
 * Описание выбранного app-источника даже при нуле дат с данными.
 * Нужно при редактировании исследования, чтобы сохранённый источник не
 * превращался в ручной ввод, если данные временно отсутствуют.
 */
export function labSourceChoiceFromSource(
  data: LabAppData,
  source: ExperimentMetricSource | null | undefined,
): LabSourceChoice | null {
  if (!source || source.kind !== 'app' || !source.sourceId) return null;
  if (!isKnownLabSourceId(source.sourceId)) return null;
  const def = LAB_SOURCE_CATALOG.find((item) => item.id === source.sourceId);
  const info = describeLabSource(data, source);
  const suffix =
    source.variantId ||
    source.exercise ||
    source.labMetricId ||
    source.bodyKey ||
    source.customMetricId ||
    source.performanceMetric ||
    '';
  return {
    key: suffix ? `${source.sourceId}::${suffix}` : source.sourceId,
    label: info.label,
    group: def?.group || 'custom',
    unit: info.unit || def?.unit || '',
    valueType: def?.valueType || info.valueType,
    lowerBetter: def?.lowerBetter,
    count: info.count,
    source: { ...source },
  };
}

/** Подбирает источник по названию для старых экспериментов без `source`. */
export function guessSourceForMetricName(name: string, data: LabAppData): ExperimentMetricSource | null {
  const text = String(name || '').toLowerCase().replace(/ё/g, 'е');
  if (!text.trim()) return null;
  const app = (sourceId: string, extra: Partial<ExperimentMetricSource> = {}): ExperimentMetricSource => ({
    kind: 'app',
    sourceId,
    ...extra,
  });

  // Сначала свои показатели и упражнения — по точному вхождению названия.
  for (const metric of data.customMetrics || []) {
    if (metric.name && text.includes(metric.name.toLowerCase().replace(/ё/g, 'е'))) {
      return app('custom.metric', { labMetricId: metric.id });
    }
  }
  const variants = historyVariants(data);
  for (const variant of variants) {
    const variantName = variant.name.toLowerCase().replace(/ё/g, 'е');
    if (!variantName || !text.includes(variantName)) continue;
    if (variant.kind === 'cardio' || variant.kind === 'complex') {
      if (/врем|time|секунд/.test(text)) return app('performance.time', { variantId: variant.id });
      if (/дистанц|distance|км/.test(text)) return app('performance.distance', { variantId: variant.id });
      if (/темп|pace/.test(text)) return app('performance.pace', { variantId: variant.id });
      if (/раунд|круг|round/.test(text)) return app('performance.rounds', { variantId: variant.id });
      return app('performance.time', { variantId: variant.id });
    }
    if (/тоннаж|объем|объём/.test(text)) return app('exercise.tonnage', { exercise: variant.name, variantId: variant.id });
    if (/повтор|reps/.test(text)) return app('exercise.reps', { exercise: variant.name, variantId: variant.id });
    if (/1пм|1rm|расчетн|расчётн|сил/.test(text)) return app('exercise.one_rep_max', { exercise: variant.name, variantId: variant.id });
    return app('exercise.max_weight', { exercise: variant.name, variantId: variant.id });
  }

  if (/качеств[оа] сна|sleep quality/.test(text)) return app('sleep.quality');
  if (/сон|sleep|спал/.test(text)) return app('sleep.duration');
  if (/шаг|steps/.test(text)) return app('steps.count');
  if (/вода|water|гидрат/.test(text)) return app('nutrition.water');
  if (/белок|protein/.test(text)) return app('nutrition.protein');
  if (/клетчат|fiber/.test(text)) return app('nutrition.fiber');
  if (/углевод|carb/.test(text)) return app('nutrition.carbs');
  if (/жир|fat|калори|ккал|calorie/.test(text) && !/процент жира|% жира/.test(text)) {
    return /жир|fat/.test(text) && !/калори|ккал|calorie/.test(text) ? app('nutrition.fat') : app('nutrition.calories');
  }
  if (/rpe|тяжест|усили/.test(text)) return app('workout.rpe');
  if (/тоннаж|объем трениров|объём трениров/.test(text)) return app('workout.tonnage');
  if (/длительност.*трениров|время тренировк/.test(text)) return app('workout.duration');
  if (/подход/.test(text)) return app('workout.sets');
  if (/кол-во трениров|количество трениров|тренировок/.test(text)) return app('workout.count');
  if (/вес тела|вес, кг|^вес$|масса тела/.test(text)) return app('body.metric', { bodyKey: 'body.weight' });
  return null;
}

export interface LabAutofillResult {
  date: string;
  independentValues: Record<string, number | boolean>;
  dependentValue?: number | boolean;
  /** Дополнительные результаты этого дня: упражнения, показатели InBody и т.п. */
  additionalValues: Record<string, number | boolean>;
  sources: Record<string, 'app'>;
  matched: string[];
  missing: string[];
  hasAny: boolean;
}

/**
 * Предлагает значения из реальных данных приложения на дату.
 * Возвращает только то, что действительно есть в данных.
 */
export function autofillExperimentForDate(
  experiment: Pick<Experiment, 'dependentMetric' | 'independentMetrics' | 'additionalMetrics'>,
  date: string,
  data: LabAppData,
): LabAutofillResult {
  const result: LabAutofillResult = {
    date,
    independentValues: {},
    additionalValues: {},
    sources: {},
    matched: [],
    missing: [],
    hasAny: false,
  };
  const hasExplicitSource = (metric: ExperimentMetric) =>
    Boolean(metric.source && metric.source.kind === 'app' && metric.source.sourceId);

  for (const metric of experiment.independentMetrics || []) {
    const key = metric.id || metric.name;
    const source = hasExplicitSource(metric) ? metric.source! : guessSourceForMetricName(metric.name, data);
    const value = source ? labSourceValueOn(data, source, date) : undefined;
    if (value === undefined) {
      result.missing.push(metric.name);
      continue;
    }
    const valueType = metric.valueType || (typeof value === 'boolean' ? 'boolean' : 'number');
    if (valueType === 'boolean') {
      if (typeof value === 'boolean') {
        result.independentValues[key] = value;
        result.sources[key] = 'app';
        result.matched.push(metric.name);
      } else {
        result.independentValues[key] = Number(value) > 0;
        result.sources[key] = 'app';
        result.matched.push(metric.name);
      }
    } else {
      const numeric = typeof value === 'boolean' ? (value ? 1 : 0) : Number(value);
      if (!Number.isFinite(numeric)) {
        result.missing.push(metric.name);
        continue;
      }
      result.independentValues[key] = numeric;
      result.sources[key] = 'app';
      result.matched.push(metric.name);
    }
  }

  const outcome = experiment.dependentMetric;
  const outcomeSource = outcome ? (hasExplicitSource(outcome) ? outcome.source! : guessSourceForMetricName(outcome.name, data)) : null;
  const outcomeValue = outcomeSource ? labSourceValueOn(data, outcomeSource, date) : undefined;
  if (outcomeValue !== undefined) {
    if (outcome.valueType === 'boolean') {
      result.dependentValue = typeof outcomeValue === 'boolean' ? outcomeValue : Number(outcomeValue) > 0;
    } else {
      const numeric = typeof outcomeValue === 'boolean' ? (outcomeValue ? 1 : 0) : Number(outcomeValue);
      if (Number.isFinite(numeric)) result.dependentValue = numeric;
    }
    if (result.dependentValue !== undefined) {
      result.sources.outcome = 'app';
      result.matched.push(outcome.name);
    }
  } else if (outcome) {
    result.missing.push(outcome.name);
  }

  for (const metric of experiment.additionalMetrics || []) {
    const key = metric.id || metric.name;
    const metricSource = hasExplicitSource(metric) ? metric.source! : guessSourceForMetricName(metric.name, data);
    const rawValue = metricSource ? labSourceValueOn(data, metricSource, date) : undefined;
    if (rawValue === undefined) {
      result.missing.push(metric.name);
      continue;
    }
    if (metric.valueType === 'boolean') {
      result.additionalValues[key] = typeof rawValue === 'boolean' ? rawValue : Number(rawValue) > 0;
    } else {
      const numeric = typeof rawValue === 'boolean' ? (rawValue ? 1 : 0) : Number(rawValue);
      if (!Number.isFinite(numeric)) {
        result.missing.push(metric.name);
        continue;
      }
      result.additionalValues[key] = numeric;
    }
    result.sources[key] = 'app';
    result.matched.push(metric.name);
  }
  result.hasAny =
    result.dependentValue !== undefined ||
    Object.keys(result.independentValues).length > 0 ||
    Object.keys(result.additionalValues).length > 0;
  return result;
}

/** Компактная сводка доступных источников для ИИ-контекста. */
export function buildLabSourceSummary(data: LabAppData): string {
  const choices = listAvailableSources(data);
  if (!choices.length) return 'В приложении пока нет данных для автозаполнения (сон, питание, тренировки, тело не заполнены).';
  const latest = dataToday(data);
  return choices
    .slice(0, 60)
    .map((choice) => `${choice.group}: ${choice.label} (${choice.unit || 'без единицы'}, дат: ${choice.count})`)
    .join('; ')
    .concat(`. Сегодня: ${latest}.`);
}

/** Последние значения своих показателей лаборатории для контекста ИИ. */
export function customMetricRecentValues(metric: CustomMetric, limit = 7): Array<{ date: string; value: number | boolean | string }> {
  const entries = Object.keys(metric.values || {})
    .sort()
    .slice(-limit)
    .map((date) => ({ date, value: metric.values![date].value }));
  return entries;
}
