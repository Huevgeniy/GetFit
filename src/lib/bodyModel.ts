import type {
  BodyCustomMetric,
  BodyMeasurementEntry,
  BodyProfile,
  UserProfile,
  WorkoutRecord,
} from '../types';
import { localDayKey, localDayKeyOffset } from './date.ts';

/* ------------------------------------------------------------------ */
/* Замеры                                                              */
/* ------------------------------------------------------------------ */

export type BodyMetricKey =
  | 'neckCm'
  | 'shouldersCm'
  | 'chestCm'
  | 'waistCm'
  | 'hipsCm'
  | 'torsoLengthCm'
  | 'armLengthLCm'
  | 'armLengthRCm'
  | 'legLengthLCm'
  | 'legLengthRCm'
  | 'bicepLCm'
  | 'bicepRCm'
  | 'forearmLCm'
  | 'forearmRCm'
  | 'wristLCm'
  | 'wristRCm'
  | 'thighLCm'
  | 'thighRCm'
  | 'calfLCm'
  | 'calfRCm'
  | 'ankleLCm'
  | 'ankleRCm';

export type BodyMetricGroup = 'core' | 'arms' | 'legs';

export interface BodyMetricField {
  key: BodyMetricKey;
  label: string;
  short: string;
  group: BodyMetricGroup;
  min: number;
  max: number;
  placeholder: string;
}

export const BODY_METRIC_GROUPS: Array<{ id: BodyMetricGroup; label: string; hint: string }> = [
  { id: 'core', label: 'Корпус', hint: 'Обхваты и длина корпуса от плеча до таза' },
  { id: 'arms', label: 'Руки', hint: 'Обхваты и длина от плеча до запястья' },
  { id: 'legs', label: 'Ноги', hint: 'Обхваты и длина от таза до лодыжки' },
];

export const BODY_METRIC_FIELDS: BodyMetricField[] = [
  { key: 'neckCm', label: 'Шея', short: 'Шея', group: 'core', min: 20, max: 80, placeholder: '38' },
  { key: 'shouldersCm', label: 'Плечи (обхват)', short: 'Плечи', group: 'core', min: 50, max: 200, placeholder: '120' },
  { key: 'chestCm', label: 'Грудь', short: 'Грудь', group: 'core', min: 50, max: 200, placeholder: '102' },
  { key: 'waistCm', label: 'Талия', short: 'Талия', group: 'core', min: 40, max: 180, placeholder: '82' },
  { key: 'hipsCm', label: 'Бёдра (обхват)', short: 'Бёдра', group: 'core', min: 50, max: 200, placeholder: '98' },
  { key: 'torsoLengthCm', label: 'Длина корпуса', short: 'Корпус', group: 'core', min: 35, max: 80, placeholder: '52' },
  { key: 'armLengthLCm', label: 'Длина руки левой', short: 'Рука Л', group: 'arms', min: 40, max: 90, placeholder: '60' },
  { key: 'armLengthRCm', label: 'Длина руки правой', short: 'Рука П', group: 'arms', min: 40, max: 90, placeholder: '60' },
  { key: 'legLengthLCm', label: 'Длина ноги левой', short: 'Нога Л', group: 'legs', min: 60, max: 130, placeholder: '88' },
  { key: 'legLengthRCm', label: 'Длина ноги правой', short: 'Нога П', group: 'legs', min: 60, max: 130, placeholder: '88' },
  { key: 'bicepLCm', label: 'Бицепс левый', short: 'Бицепс Л', group: 'arms', min: 15, max: 80, placeholder: '38' },
  { key: 'bicepRCm', label: 'Бицепс правый', short: 'Бицепс П', group: 'arms', min: 15, max: 80, placeholder: '38' },
  { key: 'forearmLCm', label: 'Предплечье левое', short: 'Предплечье Л', group: 'arms', min: 15, max: 60, placeholder: '30' },
  { key: 'forearmRCm', label: 'Предплечье правое', short: 'Предплечье П', group: 'arms', min: 15, max: 60, placeholder: '30' },
  { key: 'wristLCm', label: 'Запястье левое', short: 'Запястье Л', group: 'arms', min: 10, max: 35, placeholder: '18' },
  { key: 'wristRCm', label: 'Запястье правое', short: 'Запястье П', group: 'arms', min: 10, max: 35, placeholder: '18' },
  { key: 'thighLCm', label: 'Бедро левое', short: 'Бедро Л', group: 'legs', min: 30, max: 110, placeholder: '58' },
  { key: 'thighRCm', label: 'Бедро правое', short: 'Бедро П', group: 'legs', min: 30, max: 110, placeholder: '58' },
  { key: 'calfLCm', label: 'Голень левая', short: 'Голень Л', group: 'legs', min: 20, max: 70, placeholder: '38' },
  { key: 'calfRCm', label: 'Голень правая', short: 'Голень П', group: 'legs', min: 20, max: 70, placeholder: '38' },
  { key: 'ankleLCm', label: 'Лодыжка левая', short: 'Лодыжка Л', group: 'legs', min: 12, max: 40, placeholder: '23' },
  { key: 'ankleRCm', label: 'Лодыжка правая', short: 'Лодыжка П', group: 'legs', min: 12, max: 40, placeholder: '23' },
];

export const BODY_METRIC_BY_KEY: Record<BodyMetricKey, BodyMetricField> =
  BODY_METRIC_FIELDS.reduce((acc, field) => {
    acc[field.key] = field;
    return acc;
  }, {} as Record<BodyMetricKey, BodyMetricField>);

export const BODY_METRIC_KEYS = BODY_METRIC_FIELDS.map((field) => field.key);

const AVATAR_LIMIT = 2_500_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function cleanNumber(value: unknown, min: number, max: number): number | undefined {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value.replace(',', '.').replace(/[^\d.\-]/g, ''))
        : NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return Math.round(clampNumber(parsed, min, max) * 10) / 10;
}

function cleanText(value: unknown, limit = 500): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, limit);
  return trimmed || undefined;
}

/** Приводит сохранённый профиль тела к безопасному виду после облака или импорта. */
export function normalizeBodyProfile(raw: unknown): BodyProfile {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const height = cleanNumber(source.heightCm, 100, 250);
  const sex = source.sex === 'female' ? 'female' : source.sex === 'male' ? 'male' : undefined;
  const avatarRaw = typeof source.avatarUrl === 'string' ? source.avatarUrl.trim() : '';
  const avatarUrl =
    avatarRaw && avatarRaw.length <= AVATAR_LIMIT && /^(data:image\/|https?:\/\/)/i.test(avatarRaw)
      ? avatarRaw
      : undefined;

  const rawMeasurements = Array.isArray(source.measurements) ? source.measurements : [];
  const seenIds = new Set<string>();
  const measurements: BodyMeasurementEntry[] = [];
  const oneRepMaxKg: Record<string, number> = {};
  if (source.oneRepMaxKg && typeof source.oneRepMaxKg === 'object') {
    for (const [key, value] of Object.entries(source.oneRepMaxKg as Record<string, unknown>)) {
      const clean = cleanNumber(value, 10, 500);
      if (clean !== undefined && /^[a-z0-9_-]{2,40}$/i.test(key)) oneRepMaxKg[key] = clean;
    }
  }

  // Пользовательские метрики тела: свои названия, единицы и точки по датам.
  const rawCustomMetrics = Array.isArray(source.customMetrics) ? source.customMetrics : [];
  const customMetrics: BodyCustomMetric[] = [];
  const seenMetricIds = new Set<string>();
  rawCustomMetrics.slice(0, 100).forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const metric = item as Record<string, unknown>;
    const name = cleanText(metric.name, 80);
    if (!name) return;
    let id =
      typeof metric.id === 'string' && metric.id.trim()
        ? metric.id.trim().slice(0, 80)
        : `bm_custom_${index}`;
    if (seenMetricIds.has(id)) id = `${id}_${index}`;
    seenMetricIds.add(id);

    const rawValues = Array.isArray(metric.values) ? metric.values : [];
    const seenDates = new Set<string>();
    const values = rawValues
      .slice(0, 500)
      .map((valueItem, valueIndex) => {
        if (!valueItem || typeof valueItem !== 'object') return null;
        const point = valueItem as Record<string, unknown>;
        const rawDate = typeof point.date === 'string' ? point.date.slice(0, 10) : '';
        const date = DATE_RE.test(rawDate) ? rawDate : '';
        const value =
          typeof point.value === 'number'
            ? point.value
            : typeof point.value === 'string'
              ? Number(point.value.replace(',', '.'))
              : NaN;
        if (!date || !Number.isFinite(value) || seenDates.has(date)) return null;
        seenDates.add(date);
        return {
          id:
            typeof point.id === 'string' && point.id.trim()
              ? point.id.trim().slice(0, 80)
              : `bm_custom_value_${index}_${valueIndex}`,
          date,
          value: Math.round(value * 100) / 100,
          note: cleanText(point.note, 300),
          createdAt:
            typeof point.createdAt === 'string' && !Number.isNaN(Date.parse(point.createdAt))
              ? point.createdAt
              : `${date}T12:00:00.000Z`,
        };
      })
      .filter((point): point is NonNullable<typeof point> => Boolean(point))
      .sort((a, b) => b.date.localeCompare(a.date));

    customMetrics.push({
      id,
      name,
      unit: cleanText(metric.unit, 20) || '',
      isLowerBetter: Boolean(metric.isLowerBetter),
      values,
      createdAt:
        typeof metric.createdAt === 'string' && !Number.isNaN(Date.parse(metric.createdAt))
          ? metric.createdAt
          : new Date().toISOString(),
    });
  });

  rawMeasurements.slice(0, 500).forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const entry = item as Record<string, unknown>;
    const rawDate = typeof entry.date === 'string' ? entry.date.slice(0, 10) : '';
    const date = DATE_RE.test(rawDate) ? rawDate : localDayKey();
    let id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim().slice(0, 80) : `bm_${date}_${index}`;
    if (seenIds.has(id)) id = `${id}_${index}`;
    seenIds.add(id);

    const cleaned: BodyMeasurementEntry = {
      id,
      date,
      createdAt:
        typeof entry.createdAt === 'string' && !Number.isNaN(Date.parse(entry.createdAt))
          ? entry.createdAt
          : `${date}T12:00:00.000Z`,
    };

    const weight = cleanNumber(entry.weightKg, 30, 350);
    if (weight !== undefined) cleaned.weightKg = weight;
    for (const field of BODY_METRIC_FIELDS) {
      const value = cleanNumber(entry[field.key], field.min, field.max);
      if (value !== undefined) cleaned[field.key] = value;
    }
    const notes = cleanText(entry.notes);
    if (notes) cleaned.notes = notes;

    // Пустой замер без веса и обхватов не нужен.
    if (cleaned.weightKg !== undefined || BODY_METRIC_KEYS.some((key) => cleaned[key] !== undefined)) {
      measurements.push(cleaned);
    }
  });

  return { heightCm: height, sex, avatarUrl, measurements, customMetrics, oneRepMaxKg };
}

/**
 * Профиль тела с подстановкой роста и пола из общего профиля пользователя.
 * Во вкладке «Состав тела» поля роста/пола не редактируются отдельно: если в
 * bodyProfile они не заданы, берём их из UserProfile.
 */
export function effectiveBodyProfile(
  profile: BodyProfile | null | undefined,
  user?: Pick<UserProfile, 'heightCm' | 'gender'> | null,
): BodyProfile {
  const normalized = normalizeBodyProfile(profile);
  const heightCm = normalized.heightCm ?? cleanNumber(user?.heightCm, 100, 250);
  const rawSex = normalized.sex ?? user?.gender;
  const sex = rawSex === 'female' ? 'female' : rawSex === 'male' ? 'male' : undefined;
  return { ...normalized, heightCm, sex };
}

/** Свежие замеры первыми. */
export function sortMeasurements(entries: BodyMeasurementEntry[]): BodyMeasurementEntry[] {
  return [...entries].sort((a, b) => {
    const byDate = String(b.date).localeCompare(String(a.date));
    if (byDate !== 0) return byDate;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

export function latestMeasurement(profile: BodyProfile): BodyMeasurementEntry | null {
  return sortMeasurements(profile.measurements)[0] || null;
}

export function previousMeasurement(profile: BodyProfile): BodyMeasurementEntry | null {
  return sortMeasurements(profile.measurements)[1] || null;
}

export function measurementValue(entry: BodyMeasurementEntry | null, key: BodyMetricKey): number | undefined {
  if (!entry) return undefined;
  const value = entry[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function metricDelta(
  profile: BodyProfile,
  key: BodyMetricKey,
): { current?: number; previous?: number; delta?: number } {
  const current = measurementValue(latestMeasurement(profile), key);
  const previous = measurementValue(previousMeasurement(profile), key);
  return {
    current,
    previous,
    delta:
      current !== undefined && previous !== undefined
        ? Math.round((current - previous) * 10) / 10
        : undefined,
  };
}

export type TrendKey = BodyMetricKey | 'weightKg';

export interface TrendPoint {
  date: string;
  value: number;
}

export function measurementSeries(profile: BodyProfile, key: TrendKey): TrendPoint[] {
  return [...profile.measurements]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((entry) => {
      const raw = key === 'weightKg' ? entry.weightKg : entry[key];
      return typeof raw === 'number' && Number.isFinite(raw) ? { date: entry.date, value: raw } : null;
    })
    .filter((point): point is TrendPoint => point !== null);
}

export const BODY_TREND_OPTIONS: Array<{ key: TrendKey; label: string; unit: string }> = [
  { key: 'weightKg', label: 'Вес', unit: 'кг' },
  { key: 'waistCm', label: 'Талия', unit: 'см' },
  { key: 'chestCm', label: 'Грудь', unit: 'см' },
  { key: 'shouldersCm', label: 'Плечи', unit: 'см' },
  { key: 'hipsCm', label: 'Бёдра', unit: 'см' },
  { key: 'bicepLCm', label: 'Бицепс Л', unit: 'см' },
  { key: 'thighLCm', label: 'Бедро Л', unit: 'см' },
  { key: 'calfLCm', label: 'Голень Л', unit: 'см' },
];

/* ------------------------------------------------------------------ */
/* Объём тренировок по группам мышц                                    */
/* ------------------------------------------------------------------ */

export type MuscleGroup =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'biceps'
  | 'triceps'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'calves'
  | 'core';

export const MUSCLE_GROUPS: Array<{ id: MuscleGroup; label: string; color: string }> = [
  { id: 'chest', label: 'Грудь', color: '#34d399' },
  { id: 'back', label: 'Спина', color: '#38bdf8' },
  { id: 'shoulders', label: 'Плечи', color: '#a78bfa' },
  { id: 'biceps', label: 'Бицепс', color: '#fbbf24' },
  { id: 'triceps', label: 'Трицепс', color: '#fb923c' },
  { id: 'quads', label: 'Квадрицепс', color: '#f472b6' },
  { id: 'hamstrings', label: 'Задняя цепь', color: '#2dd4bf' },
  { id: 'glutes', label: 'Ягодицы', color: '#facc15' },
  { id: 'calves', label: 'Голени', color: '#a3e635' },
  { id: 'core', label: 'Кор', color: '#94a3b8' },
];

const MUSCLE_LABEL = MUSCLE_GROUPS.reduce((acc, group) => {
  acc[group.id] = group.label;
  return acc;
}, {} as Record<MuscleGroup, string>);

function normalizeName(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .trim();
}

/** Упражнение → основная группа мышц. Порядок проверок важен. */
export function muscleGroupForExercise(name: string): MuscleGroup | null {
  const text = normalizeName(name);
  if (!text) return null;

  if (/(становая|румынская|deadlift|good morning|наклон вперед со штангой)/.test(text)) return 'hamstrings';
  if (/(присед|приседан|выпад|жим ногами|разгибан.*ног|leg press|squat|lunge|step up|зашагиван)/.test(text)) return 'quads';
  if (/(ягодич|hip thrust|мост|отведен.*ног|glute)/.test(text)) return 'glutes';
  if (/(подъем.*нос|подьем.*нос|голен|calf|икры)/.test(text)) return 'calves';
  if (/(жим.*лежа|жим лежа|отжиман|разводк|грудь|bench|push up|брусь)/.test(text)) return 'chest';
  if (/(трицепс|французск|разгибан.*рук|triceps|close grip|узким хватом)/.test(text)) return 'triceps';
  if (/(бицепс|сгибан.*рук|curl|подъем.*бицепс|подьем.*бицепс)/.test(text)) return 'biceps';
  if (/(жим.*стоя|жим.*сидя|жим гантел|махи|дельт|overhead|армейск|shoulder press)/.test(text)) return 'shoulders';
  if (/(тяга|подтягиван|греб|шраг|row|pull up|chin up|lat pulldown|верхн.*блок)/.test(text)) return 'back';
  if (/(планк|пресс|скручиван|подъем.*ног|подьем.*ног|core|abs|кор)/.test(text)) return 'core';
  return null;
}

export interface MuscleVolume {
  group: MuscleGroup;
  label: string;
  color: string;
  volumeKg: number;
  sessions: number;
}

interface VolumeAccumulator {
  volumeKg: number;
  sessionIds: Set<string>;
}

function workoutTimestamp(workout: WorkoutRecord): number {
  const candidates = [workout.completedAt, workout.startedAt, workout.date ? `${workout.date}T12:00:00` : ''];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const parsed = Date.parse(candidate);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

export function muscleVolumesFromWorkouts(
  workouts: WorkoutRecord[],
  days: number,
  bodyWeightKg: number,
  now = Date.now(),
): MuscleVolume[] {
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  const acc = new Map<MuscleGroup, VolumeAccumulator>();
  const bodyweightFactor = bodyWeightKg > 0 ? bodyWeightKg * 0.65 : 0;

  for (const workout of workouts) {
    const timestamp = workoutTimestamp(workout);
    if (!timestamp || timestamp < cutoff) continue;
    for (const exercise of workout.exercises || []) {
      const group = muscleGroupForExercise(exercise.name);
      if (!group) continue;
      const isBodyweight = /(подтяг|отжим|брус|планк|пресс|выпад|присед|push up|pull up|dip)/i.test(
        exercise.name,
      );
      const current = acc.get(group) || { volumeKg: 0, sessionIds: new Set<string>() };
      for (const set of exercise.sets || []) {
        const weight = Number(set.weight) || 0;
        const reps = Number(set.reps) || 0;
        if (reps <= 0) continue;
        const load = weight > 0 ? weight : isBodyweight ? bodyweightFactor : 0;
        current.volumeKg += load * reps;
      }
      current.sessionIds.add(workout.id);
      acc.set(group, current);
    }
  }

  return MUSCLE_GROUPS.map((group) => {
    const current = acc.get(group.id);
    return {
      group: group.id,
      label: group.label,
      color: group.color,
      volumeKg: Math.round((current?.volumeKg || 0) * 10) / 10,
      sessions: current?.sessionIds.size || 0,
    };
  }).sort((a, b) => b.volumeKg - a.volumeKg);
}

export interface GrowthRow {
  key: BodyMetricKey;
  label: string;
  baselineCm: number;
  currentCm: number;
  deltaCm: number;
  baselineDate: string;
  currentDate: string;
  volumeKg: number;
  ratioCmPerTon: number;
  status: 'grow' | 'stable' | 'down';
}

const METRIC_MUSCLE_MAP: Record<BodyMetricKey, MuscleGroup[]> = {
  neckCm: ['shoulders', 'back'],
  shouldersCm: ['shoulders'],
  chestCm: ['chest'],
  waistCm: ['core'],
  hipsCm: ['glutes', 'hamstrings'],
  torsoLengthCm: ['core', 'back'],
  armLengthLCm: ['biceps'],
  armLengthRCm: ['biceps'],
  legLengthLCm: ['quads', 'hamstrings'],
  legLengthRCm: ['quads', 'hamstrings'],
  bicepLCm: ['biceps'],
  bicepRCm: ['biceps'],
  forearmLCm: ['biceps'],
  forearmRCm: ['biceps'],
  wristLCm: ['biceps'],
  wristRCm: ['biceps'],
  thighLCm: ['quads', 'hamstrings', 'glutes'],
  thighRCm: ['quads', 'hamstrings', 'glutes'],
  calfLCm: ['calves'],
  calfRCm: ['calves'],
  ankleLCm: ['calves'],
  ankleRCm: ['calves'],
};

export function buildGrowthRows(
  profile: BodyProfile,
  workouts: WorkoutRecord[],
  days: number,
  bodyWeightKg: number,
): GrowthRow[] {
  const sorted = sortMeasurements(profile.measurements);
  const latest = sorted[0];
  if (!latest) return [];
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const inPeriod = sorted.filter((entry) => Date.parse(`${entry.date}T12:00:00`) >= cutoff);
  const baseline = inPeriod[inPeriod.length - 1] || sorted[sorted.length - 1];
  if (!baseline || baseline.id === latest.id) return [];

  const volumes = muscleVolumesFromWorkouts(workouts, days, bodyWeightKg)
    .reduce((acc, item) => {
      acc[item.group] = item.volumeKg;
      return acc;
    }, {} as Record<MuscleGroup, number>);

  return BODY_METRIC_FIELDS.map((field) => {
    const first = measurementValue(baseline, field.key);
    const current = measurementValue(latest, field.key);
    if (first === undefined || current === undefined) return null;
    const delta = Math.round((current - first) * 10) / 10;
    const volume = METRIC_MUSCLE_MAP[field.key].reduce((sum, group) => sum + (volumes[group] || 0), 0);
    return {
      key: field.key,
      label: field.label,
      baselineCm: first,
      currentCm: current,
      deltaCm: delta,
      baselineDate: baseline.date,
      currentDate: latest.date,
      volumeKg: Math.round(volume * 10) / 10,
      ratioCmPerTon: volume > 0 ? Math.round((delta / (volume / 1000)) * 100) / 100 : 0,
      status: delta >= 0.3 ? 'grow' : delta <= -0.3 ? 'down' : 'stable',
    } as GrowthRow;
  }).filter((row): row is GrowthRow => row !== null);
}

/* ------------------------------------------------------------------ */
/* Пропорции и сильные / слабые стороны                                */
/* ------------------------------------------------------------------ */

export type InsightStatus = 'strong' | 'balanced' | 'grow';

export interface ProportionInsight {
  id: string;
  title: string;
  value: string;
  hint: string;
  status: InsightStatus;
}

function averagePair(left?: number, right?: number): number | undefined {
  if (left !== undefined && right !== undefined) return (left + right) / 2;
  return left ?? right;
}

function symmetryPercent(left?: number, right?: number): number | undefined {
  if (left === undefined || right === undefined || Math.max(left, right) <= 0) return undefined;
  return Math.round((Math.abs(left - right) / Math.max(left, right)) * 1000) / 10;
}

export function buildProportionInsights(profile: BodyProfile): ProportionInsight[] {
  const latest = latestMeasurement(profile);
  if (!latest) return [];
  const insights: ProportionInsight[] = [];
  const shoulders = latest.shouldersCm;
  const chest = latest.chestCm;
  const waist = latest.waistCm;
  const hips = latest.hipsCm;

  if (shoulders && waist) {
    const ratio = shoulders / waist;
    const status: InsightStatus = ratio >= 1.4 ? 'strong' : ratio >= 1.25 ? 'balanced' : 'grow';
    insights.push({
      id: 'v-taper',
      title: 'V-образный силуэт',
      value: `${ratio.toFixed(2)} : 1`,
      hint:
        status === 'strong'
          ? 'Плечи заметно шире талии — сильная визуальная база.'
          : status === 'balanced'
            ? 'Хороший баланс; можно добавить объём плечам или держать талию.'
            : 'Плечи близки к талии: стоит добавить дельты и среднюю часть спины.',
      status,
    });
  }

  if (shoulders && hips) {
    const ratio = shoulders / hips;
    const status: InsightStatus = ratio >= 1.3 ? 'strong' : ratio >= 1.15 ? 'balanced' : 'grow';
    insights.push({
      id: 'shoulder-hip',
      title: 'Плечи к тазу',
      value: `${ratio.toFixed(2)} : 1`,
      hint:
        status === 'strong'
          ? 'Верх тела визуально доминирует — хорошая пропорция для силовых видов.'
          : status === 'balanced'
            ? 'Пропорция в рабочей зоне, без выраженного перекоса.'
            : 'Верх пока уже таза: добавьте плечи и широчайшие.',
      status,
    });
  }

  if (chest && waist) {
    const ratio = chest / waist;
    const status: InsightStatus = ratio >= 1.3 ? 'strong' : ratio >= 1.12 ? 'balanced' : 'grow';
    insights.push({
      id: 'chest-waist',
      title: 'Грудь к талии',
      value: `${ratio.toFixed(2)} : 1`,
      hint:
        status === 'strong'
          ? 'Грудная клетка хорошо выражена относительно талии.'
          : status === 'balanced'
            ? 'Нормальный баланс; следите за динамикой талии.'
            : 'Можно добавить объём груди и спины без роста талии.',
      status,
    });
  }

  const pairSymmetry = [
    { id: 'arms', label: 'Симметрия рук', left: latest.bicepLCm, right: latest.bicepRCm },
    { id: 'forearms', label: 'Симметрия предплечий', left: latest.forearmLCm, right: latest.forearmRCm },
    { id: 'thighs', label: 'Симметрия бёдер', left: latest.thighLCm, right: latest.thighRCm },
    { id: 'calves', label: 'Симметрия голеней', left: latest.calfLCm, right: latest.calfRCm },
  ];
  const symmetryValues = pairSymmetry
    .map((pair) => ({ ...pair, value: symmetryPercent(pair.left, pair.right) }))
    .filter((pair): pair is typeof pair & { value: number } => pair.value !== undefined);
  if (symmetryValues.length > 0) {
    const worst = symmetryValues.reduce((max, item) => (item.value > max.value ? item : max));
    const status: InsightStatus = worst.value <= 3 ? 'strong' : worst.value <= 6 ? 'balanced' : 'grow';
    insights.push({
      id: 'symmetry',
      title: 'Симметрия сторон',
      value: `${worst.id === 'arms' ? 'руки' : worst.id === 'forearms' ? 'предплечья' : worst.id === 'thighs' ? 'бёдра' : 'голени'} ${worst.value.toFixed(1)}%`,
      hint:
        status === 'strong'
          ? 'Разница сторон минимальна — хорошая база для симметричной нагрузки.'
          : status === 'balanced'
            ? 'Небольшая асимметрия допустима; следите за динамикой.'
            : 'Разница больше 6%: добавьте односторонние упражнения на слабую сторону.',
      status,
    });
  }

  const thigh = averagePair(latest.thighLCm, latest.thighRCm);
  const calf = averagePair(latest.calfLCm, latest.calfRCm);
  if (thigh && calf) {
    const ratio = thigh / calf;
    const status: InsightStatus =
      ratio >= 1.55 && ratio <= 2.05 ? 'strong' : ratio >= 1.4 && ratio <= 2.25 ? 'balanced' : 'grow';
    insights.push({
      id: 'thigh-calf',
      title: 'Бедро к голени',
      value: `${ratio.toFixed(2)} : 1`,
      hint:
        status === 'strong'
          ? 'Классическая пропорция ног, без провала по голени.'
          : ratio < 1.4
            ? 'Голени крупные относительно бёдер — проверьте тренировки ног.'
            : 'Голень отстаёт: добавьте подъёмы на носки.',
      status,
    });
  }

  const bicep = averagePair(latest.bicepLCm, latest.bicepRCm);
  const forearm = averagePair(latest.forearmLCm, latest.forearmRCm);
  if (bicep && forearm) {
    const ratio = bicep / forearm;
    const status: InsightStatus =
      ratio >= 1.25 && ratio <= 1.65 ? 'strong' : ratio >= 1.15 && ratio <= 1.8 ? 'balanced' : 'grow';
    insights.push({
      id: 'bicep-forearm',
      title: 'Бицепс к предплечью',
      value: `${ratio.toFixed(2)} : 1`,
      hint:
        status === 'strong'
          ? 'Хорошая пропорция руки: бицепс выражен без провала предплечья.'
          : ratio > 1.8
            ? 'Предплечье отстаёт — добавьте хват и сгибания.'
            : 'Бицепс пока меньше предплечья — добавьте объём руки.',
      status,
    });
  }

  return insights;
}

export function muscleGroupLabel(group: MuscleGroup): string {
  return MUSCLE_LABEL[group] || group;
}

export function formatDateShort(date: string): string {
  if (!DATE_RE.test(date)) return date;
  const [, month, day] = date.split('-');
  return `${day}.${month}`;
}

export function formatDateLong(date: string): string {
  if (!DATE_RE.test(date)) return date;
  const [year, month, day] = date.split('-');
  return `${day}.${month}.${year}`;
}

export function daysAgoKey(days: number): string {
  return localDayKeyOffset(-days);
}

export function todayKey(): string {
  return localDayKey();
}
