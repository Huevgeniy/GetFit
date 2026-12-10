/**
 * Серии «Своего тела» для раздела «Прогресс».
 *
 * Данные не копируются: состав берётся из InBody, обхваты — из замеров
 * раздела «Тело», а свои показатели живут в bodyProfile.customMetrics.
 */
import type {
  BodyCustomMetric,
  BodyProfile,
  InBodyRecord,
  UserProfile,
} from '../types';
import { BODY_METRIC_FIELDS, type BodyMetricKey } from './bodyModel';
import { formatLocalDayLabel, localDayKey } from './date';

export type BodyProgressGroup = 'composition' | 'measurements' | 'custom';

export interface BodyProgressMetricInfo {
  key: string;
  label: string;
  short: string;
  unit: string;
  group: BodyProgressGroup;
  /** Меньше — лучше (жир, висцеральный жир и т.п.). */
  lowerBetter?: boolean;
  customMetricId?: string;
}

export interface BodyProgressPoint {
  id: string;
  date: string;
  dateLabel: string;
  value: number;
  source: 'inbody' | 'measurement' | 'custom';
  note?: string;
}

type CompositionField = {
  key: string;
  label: string;
  short: string;
  unit: string;
  lowerBetter?: boolean;
  inbodyKey?: keyof InBodyRecord;
  /** Для веса — запасной источник из замеров. */
  measurementKey?: BodyMetricKey | 'weightKg';
};

export const BODY_COMPOSITION_FIELDS: CompositionField[] = [
  {
    key: 'body.weight',
    label: 'Вес',
    short: 'Вес',
    unit: 'кг',
    inbodyKey: 'weightKg',
    measurementKey: 'weightKg',
  },
  {
    key: 'body.skeletalMuscleMass',
    label: 'Скелетно-мышечная масса (SMM)',
    short: 'SMM',
    unit: 'кг',
    inbodyKey: 'skeletalMuscleMassKg',
  },
  {
    key: 'body.fatMass',
    label: 'Жировая масса',
    short: 'Жир',
    unit: 'кг',
    lowerBetter: true,
    inbodyKey: 'bodyFatMassKg',
  },
  {
    key: 'body.fatPercent',
    label: 'Процент жира',
    short: 'Жир %',
    unit: '%',
    lowerBetter: true,
    inbodyKey: 'bodyFatPercent',
  },
  {
    key: 'body.water',
    label: 'Вода в организме',
    short: 'Вода',
    unit: 'л',
    inbodyKey: 'totalBodyWaterL',
  },
  {
    key: 'body.protein',
    label: 'Белок',
    short: 'Белок',
    unit: 'кг',
    inbodyKey: 'proteinKg',
  },
  {
    key: 'body.minerals',
    label: 'Минералы',
    short: 'Минералы',
    unit: 'кг',
    inbodyKey: 'mineralsKg',
  },
  {
    key: 'body.visceralFat',
    label: 'Висцеральный жир',
    short: 'Висцеральный',
    unit: 'ур.',
    lowerBetter: true,
    inbodyKey: 'visceralFatLevel',
  },
  {
    key: 'body.bmr',
    label: 'Базальный метаболизм (BMR)',
    short: 'BMR',
    unit: 'ккал',
    inbodyKey: 'bmrKcal',
  },
  {
    key: 'body.score',
    label: 'Оценка InBody',
    short: 'InBody',
    unit: 'балл',
    inbodyKey: 'inBodyScore',
  },
];

const COMPOSITION_BY_KEY = new Map(BODY_COMPOSITION_FIELDS.map((field) => [field.key, field]));

export const BODY_MEASURE_PREFIX = 'measure.';
export const BODY_CUSTOM_PREFIX = 'custom.';

const measurementMetricInfo = (field: (typeof BODY_METRIC_FIELDS)[number]): BodyProgressMetricInfo => ({
  key: `${BODY_MEASURE_PREFIX}${field.key}`,
  label: field.label,
  short: field.short,
  unit: 'см',
  group: 'measurements',
});

const CUSTOM_MEASUREMENT_NAME =
  /обхват|ше[яию]|тали[яию]|груд[ьи]|плеч|бёдр|бедр|голен|лодыжк|запяст|бицепс|предплеч|длина\s*(?:рук|ног|корпуса)/i;

const customMetricInfo = (metric: BodyCustomMetric): BodyProgressMetricInfo => ({
  key: `${BODY_CUSTOM_PREFIX}${metric.id}`,
  label: metric.name,
  short: metric.name,
  unit: metric.unit || '',
  // Своя метрика с названием замера (например, «Обхват шеи») живёт
  // в группе «Замеры», а не в «Другом».
  group: CUSTOM_MEASUREMENT_NAME.test(metric.name) ? 'measurements' : 'custom',
  lowerBetter: metric.isLowerBetter,
  customMetricId: metric.id,
});

/** Все метрики тела: базовые, замеры и свои. Свои — всегда доступны для выбора. */
export function listBodyProgressMetrics(profile?: BodyProfile): BodyProgressMetricInfo[] {
  const metrics: BodyProgressMetricInfo[] = BODY_COMPOSITION_FIELDS.map((field) => ({
    key: field.key,
    label: field.label,
    short: field.short,
    unit: field.unit,
    group: 'composition',
    lowerBetter: field.lowerBetter,
  }));
  metrics.push(...BODY_METRIC_FIELDS.map(measurementMetricInfo));
  for (const metric of profile?.customMetrics || []) {
    metrics.push(customMetricInfo(metric));
  }
  return metrics;
}

export function bodyProgressMetricInfo(
  profile: BodyProfile | undefined,
  key: string,
): BodyProgressMetricInfo | undefined {
  const composition = COMPOSITION_BY_KEY.get(key);
  if (composition) {
    return {
      key: composition.key,
      label: composition.label,
      short: composition.short,
      unit: composition.unit,
      group: 'composition',
      lowerBetter: composition.lowerBetter,
    };
  }
  if (key.startsWith(BODY_MEASURE_PREFIX)) {
    const metricKey = key.slice(BODY_MEASURE_PREFIX.length) as BodyMetricKey;
    const field = BODY_METRIC_FIELDS.find((item) => item.key === metricKey);
    return field ? measurementMetricInfo(field) : undefined;
  }
  if (key.startsWith(BODY_CUSTOM_PREFIX)) {
    const id = key.slice(BODY_CUSTOM_PREFIX.length);
    const metric = (profile?.customMetrics || []).find((item) => item.id === id);
    return metric ? customMetricInfo(metric) : undefined;
  }
  return undefined;
}

const sortPoints = (points: BodyProgressPoint[]): BodyProgressPoint[] =>
  [...points].sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    return byDate !== 0 ? byDate : a.id.localeCompare(b.id);
  });

const makePoint = (
  source: BodyProgressPoint['source'],
  id: string,
  date: string,
  value: number,
  note?: string,
): BodyProgressPoint | null => {
  if (!Number.isFinite(value)) return null;
  return {
    id: `${source}_${id}_${date}`,
    date,
    dateLabel: formatLocalDayLabel(date),
    value: Math.round(value * 100) / 100,
    source,
    note,
  };
};

function dedupeByDate(points: Array<BodyProgressPoint | null>): BodyProgressPoint[] {
  const byDate = new Map<string, BodyProgressPoint>();
  for (const point of points) {
    if (!point) continue;
    // Записи приходят от новых к старым: первая запись за дату — самая свежая.
    if (!byDate.has(point.date)) byDate.set(point.date, point);
  }
  return sortPoints(Array.from(byDate.values()));
}

function inBodyNumber(record: InBodyRecord, key: keyof InBodyRecord): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function compositionPoints(
  profile: BodyProfile | undefined,
  user: UserProfile | undefined,
  field: CompositionField,
): BodyProgressPoint[] {
  const byDate = new Map<string, BodyProgressPoint>();

  // Сначала замеры: для веса InBody заменит точку за ту же дату.
  if (field.measurementKey) {
    for (const measurement of profile?.measurements || []) {
      const value = measurement[field.measurementKey];
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      const point = makePoint('measurement', measurement.id, measurement.date, value);
      if (point && !byDate.has(measurement.date)) byDate.set(measurement.date, point);
    }
  }

  // Профиль хранит актуальный вес, даже если замеров ещё не было.
  if (field.key === 'body.weight') {
    const fallback = Number(user?.currentWeight) || 0;
    if (fallback > 0) {
      const today = localDayKey();
      if (!byDate.has(today)) {
        byDate.set(today, makePoint('measurement', 'profile-weight', today, fallback)!);
      }
    }
  }

  if (field.inbodyKey) {
    for (const record of user?.inBodyRecords || []) {
      const value = inBodyNumber(record, field.inbodyKey);
      // Старые записи могли сохранить 0 для незаполненного показателя:
      // такая точка не должна появляться на графике.
      if (value === undefined || value <= 0) continue;
      const date = record.date || localDayKey();
      // InBody важнее замера за ту же дату.
      const point = makePoint('inbody', record.id, date, value, record.coachNotes);
      if (point) byDate.set(date, point);
    }
  }

  return sortPoints(Array.from(byDate.values()));
}

function measurementPoints(
  profile: BodyProfile | undefined,
  metricKey: BodyMetricKey,
): BodyProgressPoint[] {
  const points = (profile?.measurements || []).map((measurement) =>
    makePoint('measurement', measurement.id, measurement.date, Number(measurement[metricKey])),
  );
  return dedupeByDate(points);
}

function customPoints(
  profile: BodyProfile | undefined,
  metricId: string,
): BodyProgressPoint[] {
  const metric = (profile?.customMetrics || []).find((item) => item.id === metricId);
  if (!metric) return [];
  const points = (metric.values || []).map((value) =>
    makePoint('custom', value.id, value.date, Number(value.value), value.note),
  );
  return dedupeByDate(points);
}

/** Точки выбранной метрики тела по возрастанию даты. */
export function buildBodyProgressSeries(
  profile: BodyProfile | undefined,
  user: UserProfile | undefined,
  key: string,
): BodyProgressPoint[] {
  if (key.startsWith(BODY_CUSTOM_PREFIX)) {
    return customPoints(profile, key.slice(BODY_CUSTOM_PREFIX.length));
  }
  if (key.startsWith(BODY_MEASURE_PREFIX)) {
    return measurementPoints(profile, key.slice(BODY_MEASURE_PREFIX.length) as BodyMetricKey);
  }
  const field = COMPOSITION_BY_KEY.get(key);
  return field ? compositionPoints(profile, user, field) : [];
}

/** Сколько уникальных дат есть у метрики. */
export function bodyProgressPointCount(
  profile: BodyProfile | undefined,
  user: UserProfile | undefined,
  key: string,
): number {
  return buildBodyProgressSeries(profile, user, key).length;
}

function makeCustomMetricId(): string {
  return `bm_custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Создаёт пользовательскую метрику с пустой историей. */
export function createBodyCustomMetric(input: {
  name: string;
  unit?: string;
  isLowerBetter?: boolean;
}): BodyCustomMetric {
  return {
    id: makeCustomMetricId(),
    name: input.name.trim().slice(0, 80),
    unit: (input.unit || '').trim().slice(0, 20),
    isLowerBetter: Boolean(input.isLowerBetter),
    values: [],
    createdAt: new Date().toISOString(),
  };
}

/** Добавляет метрику в профиль, не дублируя одинаковые названия. */
export function addBodyCustomMetric(
  profile: BodyProfile,
  input: { name: string; unit?: string; isLowerBetter?: boolean },
): { profile: BodyProfile; metric?: BodyCustomMetric } {
  const name = input.name.trim();
  if (!name) return { profile };
  const existing = (profile.customMetrics || []).find(
    (metric) => metric.name.toLowerCase() === name.toLowerCase(),
  );
  if (existing) return { profile, metric: existing };
  const metric = createBodyCustomMetric(input);
  return {
    profile: {
      ...profile,
      customMetrics: [...(profile.customMetrics || []), metric],
    },
    metric,
  };
}

/** Ставит значение метрики на дату; повторная запись за дату обновляет точку. */
export function setBodyCustomMetricValue(
  profile: BodyProfile,
  metricId: string,
  input: { date: string; value: number; note?: string },
): BodyProfile {
  if (!Number.isFinite(input.value)) return profile;
  return {
    ...profile,
    customMetrics: (profile.customMetrics || []).map((metric) => {
      if (metric.id !== metricId) return metric;
      const point = {
        id: `bm_custom_value_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        date: input.date || localDayKey(),
        value: Math.round(input.value * 100) / 100,
        note: input.note?.trim() || undefined,
        createdAt: new Date().toISOString(),
      };
      const values = [
        point,
        ...(metric.values || []).filter((item) => item.date !== point.date),
      ];
      return { ...metric, values };
    }),
  };
}

/** Удаляет метрику целиком вместе с историей. */
export function removeBodyCustomMetric(profile: BodyProfile, metricId: string): BodyProfile {
  return {
    ...profile,
    customMetrics: (profile.customMetrics || []).filter((metric) => metric.id !== metricId),
  };
}

/** Переименование своей метрики. */
export function renameBodyCustomMetric(
  profile: BodyProfile,
  metricId: string,
  name: string,
): BodyProfile {
  const nextName = name.trim().slice(0, 80);
  if (!nextName) return profile;
  return {
    ...profile,
    customMetrics: (profile.customMetrics || []).map((metric) =>
      metric.id === metricId ? { ...metric, name: nextName } : metric,
    ),
  };
}
