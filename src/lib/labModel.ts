/**
 * Изоморфная модель Лаборатории N=1-исследований.
 *
 * Здесь нет фиктивных данных: нормализация, фазы, честная статистика,
 * корреляции и миграция старых форматов. Модуль используется и клиентом,
 * и сервером (POST /api/experiments, /api/ai/lab, /api/ai/experiment-analyze).
 */
import type {
  CustomMetric,
  CustomMetricValue,
  Experiment,
  ExperimentAiConclusion,
  ExperimentDailyLog,
  ExperimentDesign,
  ExperimentMetric,
  ExperimentMetricSource,
  ExperimentMetricValueType,
  ExperimentPhase,
  ExperimentStatus,
} from '../types';
import { localDayKey } from './date';
import { getLabConfounder, normalizeConfounders } from './labCatalog';
import type { LabResearchIdea } from './labCatalog';
import { resolveLabSourceSeries, type LabAppData } from './labSources';

export const EXPERIMENT_STATUSES: ExperimentStatus[] = ['draft', 'active', 'paused', 'completed', 'archived'];
export const EXPERIMENT_DESIGNS: ExperimentDesign[] = ['continuous', 'ab', 'aba'];
export const EXPERIMENT_METRIC_VALUE_TYPES: ExperimentMetricValueType[] = ['number', 'scale', 'boolean'];

export const EXPERIMENT_STATUS_LABELS: Record<ExperimentStatus, string> = {
  draft: 'Черновик',
  active: 'Активен',
  paused: 'На паузе',
  completed: 'Завершён',
  archived: 'В архиве',
};

export const EXPERIMENT_DESIGN_LABELS: Record<ExperimentDesign, string> = {
  continuous: 'Непрерывное наблюдение',
  ab: 'A–B',
  aba: 'A–B–A',
};

export const EXPERIMENT_DESIGN_HINTS: Record<ExperimentDesign, string> = {
  continuous: 'Просто наблюдаем показатель и факторы по дням. Базовый период опционален.',
  ab: 'Сначала базовый период A, затем вмешательство B. Можно сравнить средние до и после.',
  aba: 'A — база, B — вмешательство, A₂ — возврат. Помогает заметить эффект, который проходит после отмены.',
};

export const METRIC_CATEGORY_LABELS: Record<string, string> = {
  recovery: 'Восстановление',
  supplement: 'Добавки',
  lifestyle: 'Образ жизни',
  nutrition: 'Питание',
  performance: 'Результат',
  physical: 'Тело',
  sleep: 'Сон',
  hydration: 'Вода',
  training: 'Тренировки',
  mental: 'Самочувствие',
  custom: 'Своё',
};

export const METRIC_TRACKING_LABELS: Record<string, string> = {
  scale_1_10: 'Шкала 1–10',
  boolean: 'Да / нет',
  number: 'Число',
  numeric: 'Число',
  scale: 'Шкала 1–10',
};

export const METRIC_VALUE_TYPE_LABELS: Record<ExperimentMetricValueType, string> = {
  number: 'Число',
  scale: 'Шкала 1–10',
  boolean: 'Да / нет',
};

export const EXPERIMENT_MIN_PAIRS = 5;
export const EXPERIMENT_MIN_GROUP = 3;
export const EXPERIMENT_AI_DISCLAIMER =
  'Это личное наблюдение N=1, а не клиническое исследование: корреляция не доказывает причинность.';

export const TRACKING_TYPES = ['number', 'scale_1_10', 'boolean'] as const;
export const CUSTOM_METRIC_CATEGORIES = [
  'physical',
  'recovery',
  'nutrition_supps',
  'mental',
  'lifestyle',
  'performance',
  'supplement',
  'nutrition',
] as const;

/* ------------------------------------------------------------------ */
/* Даты и базовые утилиты                                              */
/* ------------------------------------------------------------------ */

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDayKey(value: unknown): boolean {
  const text = String(value ?? '').trim();
  const match = DAY_RE.exec(text);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function dayKeyToUtc(value: string): number {
  const [year, month, day] = String(value).split('-').map(Number);
  return Date.UTC(year, (month || 1) - 1, day || 1);
}

export function addDaysToKey(key: string, days: number): string {
  if (!isDayKey(key)) return key;
  const date = new Date(dayKeyToUtc(key) + Math.round(days) * DAY_MS);
  return date.toISOString().slice(0, 10);
}

/** Сколько календарных дней от `from` до `to` (to − from). */
export function daysBetweenKeys(from: string, to: string): number {
  if (!isDayKey(from) || !isDayKey(to)) return 0;
  return Math.round((dayKeyToUtc(to) - dayKeyToUtc(from)) / DAY_MS);
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundNumber(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

const cleanText = (value: unknown, max: number): string =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const cleanMultiline = (value: unknown, max: number): string =>
  String(value ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, max);

const isIsoLike = (value: unknown): boolean => {
  if (!value) return false;
  const parsed = new Date(String(value));
  return !Number.isNaN(parsed.getTime());
};

export function newLabId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function hashString(value: string): string {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

/** Короткая версия состава данных: меняется при изменении замеров. */
export function labDataVersion(experiment: Experiment): string {
  const logs = Object.keys(experiment.dailyLogs || {})
    .sort()
    .map((date) => {
      const log = experiment.dailyLogs[date];
      return [
        date,
        log?.dependentValue ?? '',
        ...Object.keys(log?.outcomeValues || {})
          .sort()
          .map((key) => `o:${key}=${String(log.outcomeValues![key])}`),
        ...Object.keys(log?.independentValues || {})
          .sort()
          .map((key) => `${key}=${String(log.independentValues[key])}`),
        ...normalizeConfounders(log?.confounders),
      ].join('|');
    })
    .join(';');
  const metrics = [
    experiment.dependentMetric?.id,
    experiment.dependentMetric?.name,
    ...(experiment.additionalMetrics || []).map((item) => `add:${item.id}:${item.name}`),
    ...(experiment.independentMetrics || []).map((item) => `${item.id}:${item.name}`),
  ].join(',');
  return hashString(`${experiment.startDate}|${experiment.endDate}|${metrics}|${logs}`);
}

/* ------------------------------------------------------------------ */
/* Нормализация метрик, логов, экспериментов и своих показателей       */
/* ------------------------------------------------------------------ */

export function inferMetricValueType(raw: any): ExperimentMetricValueType {
  const explicit = String(raw?.valueType || raw?.trackingType || '').toLowerCase();
  if (['boolean', 'bool', 'yesno', 'да/нет', 'да-нет'].includes(explicit)) return 'boolean';
  if (['scale', 'scale_1_10', 'шкала', 'шкала 1–10', 'шкала 1-10'].includes(explicit)) return 'scale';
  if (['number', 'numeric', 'число'].includes(explicit)) return 'number';
  const type = String(raw?.type || '').toLowerCase();
  if (type === 'boolean') return 'boolean';
  if (type === 'scale' || type === 'scale_1_10') return 'scale';
  const unit = String(raw?.unit || '').toLowerCase();
  if (/да\s*\/\s*нет|\bbool\b/.test(unit)) return 'boolean';
  if (/1\s*[–-]\s*10|балл/.test(unit)) return 'scale';
  return 'number';
}

function cleanId(value: unknown, pattern: RegExp, max = 80): string {
  const text = String(value ?? '').trim();
  return text && text.length <= max && pattern.test(text) ? text : '';
}

const SAFE_ID_RE = /^[A-Za-z0-9_.:-]+$/;
const SAFE_SOURCE_RE = /^[a-z][a-z0-9_.]*$/;

export function normalizeMetricSource(raw: any): ExperimentMetricSource {
  if (!raw || typeof raw !== 'object' || raw.kind !== 'app') {
    return { kind: 'manual' };
  }
  const sourceId = cleanId(raw.sourceId, SAFE_SOURCE_RE, 60);
  if (!sourceId) return { kind: 'manual' };
  const source: ExperimentMetricSource = { kind: 'app', sourceId };
  const exercise = cleanText(raw.exercise, 80);
  if (exercise) source.exercise = exercise;
  const variantId = cleanId(raw.variantId, SAFE_ID_RE, 80);
  if (variantId) source.variantId = variantId;
  const performanceMetric = cleanId(raw.performanceMetric, SAFE_ID_RE, 60);
  if (performanceMetric) source.performanceMetric = performanceMetric;
  const bodyKey = cleanId(raw.bodyKey, /^[A-Za-z0-9_.:-]+$/, 100);
  if (bodyKey) source.bodyKey = bodyKey;
  const customMetricId = cleanId(raw.customMetricId, SAFE_ID_RE, 80);
  if (customMetricId) source.customMetricId = customMetricId;
  const labMetricId = cleanId(raw.labMetricId, SAFE_ID_RE, 80);
  if (labMetricId) source.labMetricId = labMetricId;
  return source;
}

function normalizeTargetValue(value: unknown): number | string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'number') return Number.isFinite(value) ? roundNumber(value, 3) : undefined;
  const text = cleanText(value, 40);
  if (!text) return undefined;
  const numeric = Number(text.replace(',', '.'));
  if (/^-?\d+(?:[.,]\d+)?$/.test(text) && Number.isFinite(numeric)) return numeric;
  return text;
}

export function normalizeExperimentMetric(
  raw: any,
  index = 0,
  role: 'outcome' | 'factor' = 'factor',
): ExperimentMetric | null {
  const input = typeof raw === 'string' ? { name: raw } : raw;
  if (!input || typeof input !== 'object') return null;
  const name = cleanText(input.name, 80);
  if (!name) return null;
  const unit = cleanText(input.unit, 24) || (inferMetricValueType(input) === 'boolean' ? 'да/нет' : 'ед.');
  const valueType = inferMetricValueType(input);
  const rawId = cleanId(input.id, SAFE_ID_RE, 64);
  const id =
    rawId ||
    `em_${role === 'outcome' ? 'out' : `f${index}`}_${hashString(`${name}|${unit}|${valueType}`)}`;
  const type = cleanText(input.type, 32) || (role === 'outcome' ? 'performance' : 'custom');
  const metric: ExperimentMetric = {
    id,
    name,
    unit,
    type,
    valueType,
    source: normalizeMetricSource(input.source),
  };
  const targetValue = normalizeTargetValue(input.targetValue);
  if (targetValue !== undefined) metric.targetValue = targetValue;
  const rawPerKg = Number(input.targetPerKg);
  if (input.targetPerKg !== undefined && input.targetPerKg !== null && Number.isFinite(rawPerKg) && rawPerKg > 0 && rawPerKg <= 20) {
    metric.targetPerKg = roundNumber(rawPerKg, 2);
  }
  const baselineValue = normalizeTargetValue(input.baselineValue);
  if (baselineValue !== undefined) metric.baselineValue = baselineValue;
  if (input.required !== undefined) metric.required = Boolean(input.required);
  if (input.lowerBetter !== undefined) metric.lowerBetter = Boolean(input.lowerBetter);
  return metric;
}

/** Приводит значение метрики к числу/булеву/строке; null — если значение невалидно. */
export function coerceMetricValue(
  metric: Pick<ExperimentMetric, 'valueType' | 'unit' | 'name' | 'type'> | null | undefined,
  raw: unknown,
): number | boolean | string | null {
  if (raw === undefined || raw === null) return null;
  const valueType = metric ? inferMetricValueType(metric) : 'number';
  if (valueType === 'boolean') {
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'number') {
      if (raw === 1) return true;
      if (raw === 0) return false;
      return null;
    }
    const text = String(raw).trim().toLowerCase().replace(/ё/g, 'е');
    if (['да', 'true', 'yes', '1', 'есть', '+', 'выполнено'].includes(text)) return true;
    if (['нет', 'false', 'no', '0', 'нету', '-'].includes(text)) return false;
    return null;
  }
  let numeric: number;
  if (typeof raw === 'number') numeric = raw;
  else if (typeof raw === 'boolean') numeric = raw ? 1 : 0;
  else {
    const text = String(raw).trim().replace(',', '.');
    if (!text) return null;
    numeric = Number(text);
  }
  if (!Number.isFinite(numeric)) return null;
  if (valueType === 'scale' && metric) numeric = clampNumber(numeric, 1, 10);
  return roundNumber(numeric, 4);
}

export function normalizeDailyLog(raw: any, date: string): ExperimentDailyLog | null {
  if (!isDayKey(date)) return null;
  const input = raw && typeof raw === 'object' ? raw : {};
  const independentValues: Record<string, number | boolean | string> = {};
  const rawIndependent = input.independentValues && typeof input.independentValues === 'object' ? input.independentValues : {};
  for (const key of Object.keys(rawIndependent).slice(0, 40)) {
    const cleanKey = cleanId(key, SAFE_ID_RE, 100) || cleanText(key, 100);
    if (!cleanKey) continue;
    const value = rawIndependent[key];
    if (typeof value === 'boolean') independentValues[cleanKey] = value;
    else if (typeof value === 'number') {
      if (Number.isFinite(value)) independentValues[cleanKey] = roundNumber(value, 4);
    } else if (typeof value === 'string') {
      const text = value.trim().slice(0, 80);
      if (text) {
        const numeric = Number(text.replace(',', '.'));
        independentValues[cleanKey] = /^-?\d+(?:[.,]\d+)?$/.test(text) && Number.isFinite(numeric)
          ? roundNumber(numeric, 4)
          : text;
      }
    }
  }
  let dependentValue: number | boolean | string | undefined;
  if (typeof input.dependentValue === 'boolean') dependentValue = input.dependentValue;
  else if (typeof input.dependentValue === 'number' && Number.isFinite(input.dependentValue)) {
    dependentValue = roundNumber(input.dependentValue, 4);
  } else if (typeof input.dependentValue === 'string' && input.dependentValue.trim()) {
    const text = input.dependentValue.trim().slice(0, 80);
    const numeric = Number(text.replace(',', '.'));
    dependentValue = /^-?\d+(?:[.,]\d+)?$/.test(text) && Number.isFinite(numeric)
      ? roundNumber(numeric, 4)
      : text;
  }
  // Совместимость: старые логи могли хранить значение результата в `dependent`.
  if (dependentValue === undefined && typeof (input as any).dependent === 'number') {
    dependentValue = roundNumber((input as any).dependent, 4);
  }
  const outcomeValues: Record<string, number | boolean | string> = {};
  const rawOutcomes = input.outcomeValues && typeof input.outcomeValues === 'object' ? input.outcomeValues : {};
  for (const key of Object.keys(rawOutcomes).slice(0, 20)) {
    const cleanKey = cleanId(key, SAFE_ID_RE, 100) || cleanText(key, 100);
    if (!cleanKey) continue;
    const value = rawOutcomes[key];
    if (typeof value === 'boolean') outcomeValues[cleanKey] = value;
    else if (typeof value === 'number') {
      if (Number.isFinite(value)) outcomeValues[cleanKey] = roundNumber(value, 4);
    } else if (typeof value === 'string') {
      const text = value.trim().slice(0, 80);
      if (!text) continue;
      const numeric = Number(text.replace(',', '.'));
      outcomeValues[cleanKey] = /^-?\d+(?:[.,]\d+)?$/.test(text) && Number.isFinite(numeric)
        ? roundNumber(numeric, 4)
        : text;
    }
  }
  const notes = cleanMultiline(input.notes, 500);
  const confounders = normalizeConfounders(input.confounders);
  const hasValues = Object.keys(independentValues).length > 0 || Object.keys(outcomeValues).length > 0;
  if (dependentValue === undefined && !hasValues && !notes && !confounders.length) return null;

  const log: ExperimentDailyLog = {
    date,
    independentValues,
  };
  if (dependentValue !== undefined) log.dependentValue = dependentValue;
  if (Object.keys(outcomeValues).length) log.outcomeValues = outcomeValues;
  if (notes) log.notes = notes;
  if (confounders.length) log.confounders = confounders;
  const loggedAt = input.loggedAt && isIsoLike(input.loggedAt) ? new Date(input.loggedAt).toISOString() : undefined;
  if (loggedAt) log.loggedAt = loggedAt;
  if (input.sources && typeof input.sources === 'object') {
    const sources: Record<string, 'app' | 'manual' | 'ai'> = {};
    for (const key of Object.keys(input.sources).slice(0, 40)) {
      const value = input.sources[key];
      if (value === 'app' || value === 'manual' || value === 'ai') sources[key] = value;
    }
    if (Object.keys(sources).length) log.sources = sources;
  }
  return log;
}

export function defaultBaselineDays(design: ExperimentDesign, durationDays: number): number {
  const duration = Math.max(1, Math.round(durationDays) || 1);
  if (design === 'continuous') return 0;
  const raw = Math.round(duration * 0.25);
  const maxBaseline = design === 'aba' ? Math.max(1, Math.floor((duration - 1) / 2)) : Math.max(1, duration - 1);
  return clampNumber(Math.max(3, raw), 1, Math.max(1, maxBaseline));
}

/** Фазы эксперимента: считаются из дизайна и дат, чтобы не расходились с протоколом. */
export function computeExperimentPhases(
  design: ExperimentDesign,
  startDate: string,
  endDate: string,
  baselineDays?: number,
): ExperimentPhase[] {
  if (!isDayKey(startDate) || !isDayKey(endDate) || daysBetweenKeys(startDate, endDate) < 0) return [];
  const duration = daysBetweenKeys(startDate, endDate) + 1;
  const mode: ExperimentDesign = EXPERIMENT_DESIGNS.includes(design) ? design : 'continuous';
  const requestedBaseline =
    baselineDays === undefined || baselineDays === null || !Number.isFinite(Number(baselineDays))
      ? defaultBaselineDays(mode, duration)
      : Math.round(Number(baselineDays));
  const base = clampNumber(requestedBaseline, 0, duration);

  if (mode === 'continuous') {
    if (base > 0 && base < duration) {
      return [
        {
          id: 'phase_baseline',
          label: 'Базовый период',
          role: 'baseline',
          startDate,
          endDate: addDaysToKey(startDate, base - 1),
        },
        {
          id: 'phase_main',
          label: 'Наблюдение',
          role: 'intervention',
          startDate: addDaysToKey(startDate, base),
          endDate,
        },
      ];
    }
    return [{ id: 'phase_main', label: 'Наблюдение', role: 'intervention', startDate, endDate }];
  }

  if (duration < 2) {
    return [{ id: 'phase_a', label: 'A · базовый', role: 'baseline', startDate, endDate }];
  }

  if (mode === 'ab') {
    const aLen = clampNumber(base || defaultBaselineDays('ab', duration), 1, duration - 1);
    const aEnd = addDaysToKey(startDate, aLen - 1);
    const bStart = addDaysToKey(startDate, aLen);
    return [
      { id: 'phase_a', label: 'A · базовый', role: 'baseline', startDate, endDate: aEnd },
      { id: 'phase_b', label: 'B · вмешательство', role: 'intervention', startDate: bStart, endDate },
    ];
  }

  // A–B–A: A₁ и A₂ одинаковой длины, B — середина. Нужно минимум 3 дня.
  if (duration < 3) {
    return [
      { id: 'phase_b', label: 'B · вмешательство', role: 'intervention', startDate, endDate },
    ];
  }
  const maxA = Math.floor((duration - 1) / 2);
  const aLen = clampNumber(base || defaultBaselineDays('aba', duration), 1, Math.max(1, maxA));
  const bLen = duration - 2 * aLen;
  const a1End = addDaysToKey(startDate, aLen - 1);
  const bStart = addDaysToKey(startDate, aLen);
  const bEnd = addDaysToKey(bStart, bLen - 1);
  const a2Start = addDaysToKey(bStart, bLen);
  return [
    { id: 'phase_a1', label: 'A₁ · базовый', role: 'baseline', startDate, endDate: a1End },
    { id: 'phase_b', label: 'B · вмешательство', role: 'intervention', startDate: bStart, endDate: bEnd },
    { id: 'phase_a2', label: 'A₂ · возврат', role: 'withdrawal', startDate: a2Start, endDate },
  ];
}

export function experimentPhases(experiment: Pick<Experiment, 'design' | 'startDate' | 'endDate' | 'baselineDays' | 'phases'>): ExperimentPhase[] {
  const computed = computeExperimentPhases(
    (experiment.design || 'continuous') as ExperimentDesign,
    experiment.startDate,
    experiment.endDate,
    experiment.baselineDays,
  );
  const stored = Array.isArray(experiment.phases) ? experiment.phases : [];
  if (!stored.length) return computed;
  // Доверяем явным фазам только если они полностью покрывают период без разрывов.
  const sorted = [...stored].sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (sorted[0]?.startDate !== computed[0]?.startDate) return computed;
  if (sorted[sorted.length - 1]?.endDate !== computed[computed.length - 1]?.endDate) return computed;
  for (let i = 1; i < sorted.length; i += 1) {
    if (addDaysToKey(sorted[i - 1].endDate, 1) !== sorted[i].startDate) return computed;
  }
  return sorted;
}

export function phaseForDate(phases: ExperimentPhase[], date: string): ExperimentPhase | undefined {
  return phases.find((phase) => date >= phase.startDate && date <= phase.endDate);
}

export function experimentDays(experiment: Pick<Experiment, 'startDate' | 'endDate'>): string[] {
  if (!isDayKey(experiment.startDate) || !isDayKey(experiment.endDate)) return [];
  const span = daysBetweenKeys(experiment.startDate, experiment.endDate);
  if (span < 0) return [];
  const days: string[] = [];
  for (let i = 0; i <= Math.min(span, 400); i += 1) days.push(addDaysToKey(experiment.startDate, i));
  return days;
}

export function experimentElapsedDays(experiment: Pick<Experiment, 'startDate' | 'endDate'>, today = localDayKey()): number {
  if (!isDayKey(experiment.startDate) || !isDayKey(experiment.endDate)) return 0;
  const duration = daysBetweenKeys(experiment.startDate, experiment.endDate) + 1;
  if (duration <= 0) return 0;
  const elapsed = daysBetweenKeys(experiment.startDate, today) + 1;
  return clampNumber(elapsed, 0, duration);
}

export function experimentCurrentDay(experiment: Pick<Experiment, 'startDate' | 'endDate'>, today = localDayKey()): number {
  const elapsed = experimentElapsedDays(experiment, today);
  return elapsed > 0 ? Math.min(elapsed, daysBetweenKeys(experiment.startDate, experiment.endDate) + 1) : 0;
}

export function isExperimentDay(experiment: Pick<Experiment, 'startDate' | 'endDate'>, date: string): boolean {
  return isDayKey(date) && date >= experiment.startDate && date <= experiment.endDate;
}

export function isExperimentActiveOn(
  experiment: Pick<Experiment, 'startDate' | 'endDate' | 'status'>,
  date = localDayKey(),
): boolean {
  return experiment.status === 'active' && isExperimentDay(experiment, date);
}

function normalizeAiConclusions(rawList: any, fallback: any): ExperimentAiConclusion[] {
  const list: ExperimentAiConclusion[] = [];
  const push = (item: any) => {
    if (!item || typeof item !== 'object') return;
    const summary = cleanMultiline(item.summary, 2000);
    const statsText = cleanMultiline(item.statsText, 2000);
    if (!summary && !statsText) return;
    const calculatedAt = isIsoLike(item.calculatedAt) ? new Date(item.calculatedAt).toISOString() : new Date().toISOString();
    const verdict = ['supports', 'against', 'unclear', 'insufficient'].includes(String(item.verdict))
      ? (item.verdict as ExperimentAiConclusion['verdict'])
      : undefined;
    const conclusion: ExperimentAiConclusion = {
      id: cleanId(item.id, SAFE_ID_RE, 80) || `aic_${hashString(`${calculatedAt}|${summary}`)}`,
      summary: summary || statsText,
      statsText: statsText || summary,
      provider: cleanText(item.provider || item.aiProvider, 32) || 'heuristic',
      calculatedAt,
    };
    if (verdict) conclusion.verdict = verdict;
    if (typeof item.effectPercent === 'number' && Number.isFinite(item.effectPercent)) {
      conclusion.effectPercent = roundNumber(item.effectPercent, 1);
    } else if (item.effectPercent === null) {
      conclusion.effectPercent = null;
    }
    if (typeof item.correlationDetected === 'boolean') conclusion.correlationDetected = item.correlationDetected;
    const recommendations = cleanMultiline(item.recommendations, 2000);
    if (recommendations) conclusion.recommendations = recommendations;
    const dataVersion = cleanText(item.dataVersion, 32);
    if (dataVersion) conclusion.dataVersion = dataVersion;
    if (item.stats && typeof item.stats === 'object') conclusion.stats = item.stats;
    if (Array.isArray(item.warnings)) {
      conclusion.warnings = item.warnings.map((text: any) => cleanText(text, 300)).filter(Boolean).slice(0, 10);
    }
    if (item.kind === 'experiment' || item.kind === 'series') conclusion.kind = item.kind;
    list.push(conclusion);
  };
  if (Array.isArray(rawList)) rawList.slice(0, 20).forEach(push);
  if (fallback && typeof fallback === 'object') {
    const hasFallback = !list.some(
      (item) => item.summary === cleanMultiline(fallback.summary, 2000) && item.calculatedAt === (isIsoLike(fallback.calculatedAt) ? new Date(fallback.calculatedAt).toISOString() : ''),
    );
    if (hasFallback) push(fallback);
  }
  return list
    .sort((a, b) => b.calculatedAt.localeCompare(a.calculatedAt))
    .slice(0, 20);
}

export interface NormalizeExperimentOptions {
  today?: string;
  now?: Date;
}

/**
 * Приводит эксперимент (включая старые данные из localStorage) к актуальной
 * схеме. Возвращает null, если нет даже названия/объекта.
 */
export function normalizeExperiment(raw: any, options: NormalizeExperimentOptions = {}): Experiment | null {
  if (!raw || typeof raw !== 'object') return null;
  const now = options.now || new Date();
  const nowIso = now.toISOString();
  const today = isDayKey(options.today) ? String(options.today) : localDayKey(now);
  const rawTitle = cleanText(raw.title, 140);
  const hypothesis = cleanMultiline(raw.hypothesis, 800);
  if (!rawTitle && !hypothesis && !raw.dependentMetric) return null;

  const design: ExperimentDesign = EXPERIMENT_DESIGNS.includes(raw.design) ? raw.design : 'continuous';
  const startDate = isDayKey(raw.startDate) ? String(raw.startDate) : today;
  let durationDays = Number.isFinite(Number(raw.durationDays))
    ? clampNumber(Math.round(Number(raw.durationDays)), 1, 365)
    : 21;
  let endDate = isDayKey(raw.endDate) ? String(raw.endDate) : addDaysToKey(startDate, durationDays - 1);
  if (endDate < startDate) endDate = startDate;
  const actualDuration = daysBetweenKeys(startDate, endDate) + 1;
  if (actualDuration > 365) {
    endDate = addDaysToKey(startDate, 364);
  }
  durationDays = daysBetweenKeys(startDate, endDate) + 1;
  // Минимум для A–B–A: если пользователь выбрал дизайн и даты слишком короткие,
  // расширяем период до 3 дней, чтобы фазы имели смысл.
  if (design === 'aba' && durationDays < 3) {
    endDate = addDaysToKey(startDate, 2);
    durationDays = 3;
  }
  if (design === 'ab' && durationDays < 2) {
    endDate = addDaysToKey(startDate, 1);
    durationDays = 2;
  }

  let baselineDays: number;
  if (raw.baselineDays !== undefined && raw.baselineDays !== null && Number.isFinite(Number(raw.baselineDays))) {
    baselineDays = clampNumber(Math.round(Number(raw.baselineDays)), 0, durationDays);
  } else {
    baselineDays = defaultBaselineDays(design, durationDays);
  }
  const phases = computeExperimentPhases(design, startDate, endDate, baselineDays);
  // Для A–B–A фактическая длина A может отличаться от запрошенной — синхронизируем.
  if (design === 'aba' && phases[0]) {
    baselineDays = daysBetweenKeys(phases[0].startDate, phases[0].endDate) + 1;
  } else if (design === 'ab' && phases[0]) {
    baselineDays = daysBetweenKeys(phases[0].startDate, phases[0].endDate) + 1;
  }

  const dependentMetric =
    normalizeExperimentMetric(raw.dependentMetric, 0, 'outcome') ||
    normalizeExperimentMetric({ name: 'Показатель', unit: 'ед.', type: 'performance' }, 0, 'outcome')!;

  const additionalMetrics: ExperimentMetric[] = [];
  const rawAdditional = Array.isArray(raw.additionalMetrics) ? raw.additionalMetrics : [];
  for (let i = 0; i < rawAdditional.length && additionalMetrics.length < 6; i += 1) {
    const metric = normalizeExperimentMetric(rawAdditional[i], i, 'outcome');
    if (!metric) continue;
    if (metric.name.toLowerCase() === dependentMetric.name.toLowerCase()) continue;
    if (additionalMetrics.some((m) => m.name.toLowerCase() === metric.name.toLowerCase())) continue;
    additionalMetrics.push(metric);
  }

  const seenFactors = new Set<string>([`${dependentMetric.id}|${dependentMetric.name.toLowerCase()}`]);
  const independentMetrics: ExperimentMetric[] = [];
  const rawFactors = Array.isArray(raw.independentMetrics) ? raw.independentMetrics : [];
  for (let i = 0; i < rawFactors.length && independentMetrics.length < 10; i += 1) {
    const metric = normalizeExperimentMetric(rawFactors[i], i, 'factor');
    if (!metric) continue;
    const dedupeKey = `${metric.id}|${metric.name.toLowerCase()}`;
    if (seenFactors.has(metric.id) || independentMetrics.some((m) => m.name.toLowerCase() === metric.name.toLowerCase())) continue;
    seenFactors.add(dedupeKey);
    independentMetrics.push(metric);
  }

  const rawLogs = raw.dailyLogs && typeof raw.dailyLogs === 'object' ? raw.dailyLogs : {};
  const dailyLogs: Record<string, ExperimentDailyLog> = {};
  for (const date of Object.keys(rawLogs).sort().reverse()) {
    if (Object.keys(dailyLogs).length >= 400) break;
    if (!isDayKey(date)) continue;
    const log = normalizeDailyLog(rawLogs[date], date);
    if (log) dailyLogs[date] = log;
  }

  const status: ExperimentStatus = EXPERIMENT_STATUSES.includes(raw.status) ? raw.status : 'active';
  const createdAt = raw.createdAt && isIsoLike(raw.createdAt) ? new Date(raw.createdAt).toISOString() : nowIso;
  const updatedAt = raw.updatedAt && isIsoLike(raw.updatedAt) ? new Date(raw.updatedAt).toISOString() : createdAt;

  const tagSet = new Set<string>();
  if (Array.isArray(raw.tags)) {
    for (const tag of raw.tags) {
      const clean = cleanText(tag, 24).toLowerCase();
      if (clean) tagSet.add(clean);
    }
  }
  const tags: string[] = Array.from(tagSet).slice(0, 8);
  const reminderEnabled = raw.reminders?.enabled !== false;
  const reminderTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw.reminders?.time || ''))
    ? String(raw.reminders.time)
    : '20:00';
  const reminderSchedule = ['daily', 'weekdays', 'interval'].includes(String(raw.reminders?.schedule))
    ? (String(raw.reminders.schedule) as 'daily' | 'weekdays' | 'interval')
    : 'daily';
  const weekdayList: number[] = (Array.isArray(raw.reminders?.weekdays) ? raw.reminders.weekdays : [])
    .map((day: any) => Math.round(Number(day)))
    .filter((day: number) => Number.isFinite(day) && day >= 1 && day <= 7);
  const reminderWeekdays = Array.from(new Set<number>(weekdayList)).sort((a, b) => a - b);
  const reminderIntervalRaw = Math.round(Number(raw.reminders?.intervalDays));
  const reminderIntervalDays =
    Number.isFinite(reminderIntervalRaw) && reminderIntervalRaw >= 1 && reminderIntervalRaw <= 30
      ? reminderIntervalRaw
      : 2;
  const reminders: Experiment['reminders'] = {
    enabled: reminderEnabled,
    time: reminderTime,
    ...(reminderSchedule !== 'daily' ? { schedule: reminderSchedule } : {}),
    ...(reminderSchedule === 'weekdays' && reminderWeekdays.length ? { weekdays: reminderWeekdays } : {}),
    ...(reminderSchedule === 'interval' ? { intervalDays: reminderIntervalDays } : {}),
  };
  const comparisonRaw = Math.round(Number(raw.comparisonDays));
  const comparisonDays =
    raw.comparisonDays !== undefined && Number.isFinite(comparisonRaw) && comparisonRaw > 0
      ? clampNumber(comparisonRaw, 1, 90)
      : 0;

  const experiment: Experiment = {
    id: cleanId(raw.id, SAFE_ID_RE, 80) || newLabId('exp'),
    title: rawTitle || 'Эксперимент N=1',
    hypothesis,
    startDate,
    endDate,
    durationDays,
    design,
    baselineDays,
    phases,
    dependentMetric,
    ...(additionalMetrics.length ? { additionalMetrics } : {}),
    independentMetrics,
    ...(comparisonDays > 0 ? { comparisonDays } : {}),
    dailyLogs,
    status,
    reminders,
    tags,
    createdAt,
    updatedAt,
  };
  const baselineValue = normalizeTargetValue(raw.baselineValue);
  if (baselineValue !== undefined) experiment.baselineValue = baselineValue;
  const expectedEffect = cleanText(raw.expectedEffect, 300);
  if (expectedEffect) experiment.expectedEffect = expectedEffect;
  const notes = cleanMultiline(raw.notes, 2000);
  if (notes) experiment.notes = notes;
  const completedAt = raw.completedAt && isIsoLike(raw.completedAt) ? new Date(raw.completedAt).toISOString() : undefined;
  if (completedAt) experiment.completedAt = completedAt;
  const archivedAt = raw.archivedAt && isIsoLike(raw.archivedAt) ? new Date(raw.archivedAt).toISOString() : undefined;
  if (archivedAt) experiment.archivedAt = archivedAt;

  const bundleId = cleanId(raw.bundleId, SAFE_ID_RE, 80);
  if (bundleId) experiment.bundleId = bundleId;
  const bundleTitle = cleanText(raw.bundleTitle, 140);
  if (bundleTitle) experiment.bundleTitle = bundleTitle;
  const seriesId = cleanId(raw.seriesId, SAFE_ID_RE, 80);
  if (seriesId) experiment.seriesId = seriesId;
  const seriesTitle = cleanText(raw.seriesTitle, 140);
  if (seriesTitle) experiment.seriesTitle = seriesTitle;
  const repeatOf = cleanId(raw.repeatOf, SAFE_ID_RE, 80);
  if (repeatOf) experiment.repeatOf = repeatOf;
  if (raw.attemptNumber !== undefined && raw.attemptNumber !== null && raw.attemptNumber !== '') {
    const attempt = Number(raw.attemptNumber);
    if (Number.isFinite(attempt) && Math.round(attempt) === attempt && attempt >= 1 && attempt <= 99) {
      experiment.attemptNumber = attempt;
    }
  }
  const changeNote = cleanMultiline(raw.changeNote, 400);
  if (changeNote) experiment.changeNote = changeNote;
  const linkedCycleId = cleanId(raw.linkedCycleId, SAFE_ID_RE, 100);
  if (linkedCycleId) experiment.linkedCycleId = linkedCycleId;
  const rawChanges = Array.isArray(raw.protocolChanges) ? raw.protocolChanges : [];
  const protocolChanges: NonNullable<Experiment['protocolChanges']> = [];
  for (let i = 0; i < rawChanges.length && protocolChanges.length < 20; i += 1) {
    const item = rawChanges[i];
    const note = cleanMultiline(item?.note, 300);
    if (!note) continue;
    const date = isDayKey(item?.date) ? String(item.date) : startDate;
    protocolChanges.push({
      date,
      note,
      ...(item?.significant ? { significant: true } : {}),
    });
  }
  if (protocolChanges.length) experiment.protocolChanges = protocolChanges;
  const rawDecisions =
    raw.conflictDecisions && typeof raw.conflictDecisions === 'object' ? raw.conflictDecisions : {};
  const conflictDecisions: NonNullable<Experiment['conflictDecisions']> = {};
  for (const key of Object.keys(rawDecisions).slice(0, 80)) {
    if (!/^conflict_[A-Za-z0-9_-]{1,220}$/.test(key)) continue;
    const item = rawDecisions[key];
    if (!item || typeof item !== 'object') continue;
    const option = item.option === 'alternate' ? 'alternate' : item.option === 'proceed' ? 'proceed' : null;
    if (!option) continue;
    const fingerprint = cleanText(item.fingerprint, 300);
    if (!fingerprint) continue;
    conflictDecisions[key] = {
      option,
      date: isDayKey(item.date) ? String(item.date) : startDate,
      fingerprint,
    };
  }
  if (Object.keys(conflictDecisions).length) experiment.conflictDecisions = conflictDecisions;

  const conclusions = normalizeAiConclusions(raw.aiConclusions, raw.aiConclusion);
  if (conclusions.length) {
    experiment.aiConclusions = conclusions;
    const latest = conclusions[0];
    experiment.aiConclusion = {
      summary: latest.summary,
      statsText: latest.statsText,
      recommendations: latest.recommendations || '',
      calculatedAt: latest.calculatedAt,
      provider: latest.provider,
      ...(latest.correlationDetected !== undefined ? { correlationDetected: latest.correlationDetected } : {}),
      ...(latest.effectPercent !== undefined ? { effectPercent: latest.effectPercent } : {}),
      ...(latest.verdict ? { verdict: latest.verdict } : {}),
    };
  } else if (raw.aiConclusion === null) {
    experiment.aiConclusion = null;
  }
  return experiment;
}

/** Добавляет запись об изменении протокола, не теряя историю. */
export function addProtocolChangeNote(
  experiment: Experiment,
  change: { date?: string; note: string; significant?: boolean },
): Experiment {
  const date = isDayKey(change.date) ? String(change.date) : localDayKey();
  const note = cleanMultiline(change.note, 300) || 'Изменение протокола';
  const list: NonNullable<Experiment['protocolChanges']> = [
    ...(experiment.protocolChanges || []),
    { date, note, ...(change.significant ? { significant: true } : {}) },
  ].slice(-20);
  return {
    ...experiment,
    protocolChanges: list,
    changeNote: note.slice(0, 400),
    updatedAt: new Date().toISOString(),
  };
}

export function trackingTypeOf(raw: any): string {
  const tracking = String(raw?.trackingType || '').toLowerCase();
  if (tracking === 'boolean' || tracking === 'scale_1_10' || tracking === 'number' || tracking === 'numeric') {
    return tracking === 'numeric' ? 'number' : tracking;
  }
  const valueType = inferMetricValueType(raw);
  if (valueType === 'boolean') return 'boolean';
  if (valueType === 'scale') return 'scale_1_10';
  return 'number';
}

export function coerceCustomMetricValue(trackingType: string, raw: unknown): number | boolean | string | null {
  if (raw === undefined || raw === null) return null;
  if (trackingType === 'boolean') return coerceMetricValue({ valueType: 'boolean', unit: 'да/нет', name: '', type: '' }, raw);
  const text = typeof raw === 'string' ? raw.trim().replace(',', '.') : '';
  if (typeof raw === 'object' && raw !== null) return null;
  const numeric = typeof raw === 'number' ? raw : Number(text);
  if (!Number.isFinite(numeric)) return null;
  if (trackingType === 'scale_1_10') return clampNumber(roundNumber(numeric, 2), 1, 10);
  return roundNumber(numeric, 4);
}

export function normalizeCustomMetric(raw: any, options: { now?: Date } = {}): CustomMetric | null {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanText(raw.name, 80);
  if (!name) return null;
  const now = options.now || new Date();
  const nowIso = now.toISOString();
  const trackingType = trackingTypeOf(raw);
  const category = cleanText(raw.category, 32) || 'physical';
  const unit = trackingType === 'boolean' ? 'да/нет' : cleanText(raw.unit, 24) || (trackingType === 'scale_1_10' ? 'баллы (1–10)' : 'ед.');
  const createdAt = raw.createdAt && isIsoLike(raw.createdAt) ? new Date(raw.createdAt).toISOString() : nowIso;
  const updatedAt = raw.updatedAt && isIsoLike(raw.updatedAt) ? new Date(raw.updatedAt).toISOString() : createdAt;

  const values: Record<string, CustomMetricValue> = {};
  const pushValue = (date: any, rawValue: any, notes?: any) => {
    if (!isDayKey(date)) return;
    const value = coerceCustomMetricValue(trackingType, rawValue);
    if (value === null || value === '') return;
    const entry: CustomMetricValue = { date: String(date), value };
    const note = cleanText(notes, 200);
    if (note) entry.notes = note;
    values[String(date)] = entry;
  };

  if (raw.values && typeof raw.values === 'object' && !Array.isArray(raw.values)) {
    for (const date of Object.keys(raw.values).sort().reverse().slice(0, 400)) {
      const entry = raw.values[date];
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) pushValue(entry.date || date, entry.value, entry.notes);
      else pushValue(date, entry);
    }
  } else if (Array.isArray(raw.values)) {
    for (const entry of raw.values.slice(0, 400)) {
      if (entry && typeof entry === 'object') pushValue(entry.date, entry.value, entry.notes);
    }
  }
  // Старый локальный формат из глобального ИИ-чата: { history: [{ date, value }] }.
  if (Array.isArray(raw.history)) {
    for (const entry of raw.history.slice(0, 400)) {
      if (!entry || typeof entry !== 'object') continue;
      if (isDayKey(entry.date)) pushValue(entry.date, entry.value, entry.notes);
    }
  }

  const metric: CustomMetric = {
    id: cleanId(raw.id, SAFE_ID_RE, 80) || newLabId('cm'),
    name,
    category,
    type: trackingType === 'boolean' ? 'boolean' : trackingType === 'scale_1_10' ? 'scale' : 'numeric',
    trackingType,
    unit,
    values,
    createdAt,
    updatedAt,
  };
  const description = cleanMultiline(raw.description, 300);
  if (description) metric.description = description;
  if (raw.isLowerBetter !== undefined) metric.isLowerBetter = Boolean(raw.isLowerBetter);
  if (raw.alsoInBodyProgress !== undefined) metric.alsoInBodyProgress = Boolean(raw.alsoInBodyProgress);
  return metric;
}

/* ------------------------------------------------------------------ */
/* Статистика                                                          */
/* ------------------------------------------------------------------ */

export interface NumericSummary {
  n: number;
  mean: number;
  median: number;
  min: number;
  max: number;
}

export interface ExperimentOutcomeStat {
  metricId: string;
  name: string;
  unit: string;
  valueType: ExperimentMetricValueType;
  sourceKind: 'manual' | 'app';
  targetValue: number | null;
  lowerBetter: boolean;
  n: number;
  overall: NumericSummary | null;
  baseline: NumericSummary | null;
  current: NumericSummary | null;
  withdrawal: NumericSummary | null;
  changeAbs: number | null;
  changePercent: number | null;
  firstValue: number | null;
  lastValue: number | null;
  series: Array<{ date: string; value: number; phaseId?: string; source?: string }>;
}

export interface ExperimentNumericFactorStat {
  n: number;
  pairs: number;
  r: number | null;
  lagPairs: number;
  lagR: number | null;
  meetsMinimum: boolean;
  strength: 'strong' | 'moderate' | 'weak' | 'none' | 'insufficient';
  mean: number | null;
}

export interface ExperimentBooleanFactorStat {
  n: number;
  nTrue: number;
  nFalse: number;
  meanTrue: number | null;
  meanFalse: number | null;
  deltaAbs: number | null;
  deltaPercent: number | null;
  meetsMinimum: boolean;
  direction: 'higher_when_true' | 'lower_when_true' | 'no_difference' | 'insufficient';
}

export interface ExperimentFactorStat {
  metricId: string;
  metricName: string;
  unit: string;
  valueType: ExperimentMetricValueType;
  type: string;
  sourceKind: 'manual' | 'app';
  n: number;
  coveragePercent: number;
  targetValue: number | string | null;
  /** Цель на кг веса тела, если задана (например, 1.6 г/кг). */
  targetPerKg?: number | null;
  /** Пересчитанная цель (например, граммы белка от последнего веса). */
  targetResolved?: number | null;
  /** Сколько дней фактор соответствовал цели. */
  targetDays?: number | null;
  /** Доля дней с замером, где цель выполнена. */
  targetPercent?: number | null;
  mean: number | null;
  note: string;
  numeric: ExperimentNumericFactorStat | null;
  boolean: ExperimentBooleanFactorStat | null;
}

export interface ExperimentPhaseStat {
  id: string;
  label: string;
  role: ExperimentPhase['role'];
  startDate: string;
  endDate: string;
  days: number;
  loggedDays: number;
  outcome: NumericSummary | null;
  outcomeDays: number;
}

export type ExperimentStatsFlag =
  | 'no_data'
  | 'insufficient_data'
  | 'many_gaps'
  | 'no_baseline'
  | 'many_factors'
  | 'no_factors'
  | 'factor_insufficient'
  | 'confounders_present'
  | 'sensitivity_insufficient';

export interface ExperimentConfounderStat {
  id: string;
  label: string;
  shortLabel: string;
  /** Сколько дней отмечено этим исказителем. */
  days: number;
  /** Сколько из них дней с замером результата. */
  outcomeDays: number;
  outcomeMean: number | null;
}

export interface ExperimentConfoundersStat {
  /** Число дней периода, где отмечен хотя бы один исказитель. */
  days: number;
  totalMarks: number;
  items: ExperimentConfounderStat[];
}

/** Дополнительный расчёт «без явных исказителей» (дни не удаляются из основного). */
export interface ExperimentSensitivityStat {
  excludedDays: number;
  outcomeN: number;
  overall: NumericSummary | null;
  baseline: NumericSummary | null;
  current: NumericSummary | null;
  changeAbs: number | null;
  changePercent: number | null;
  insufficientData: boolean;
  note: string;
}

export interface ExperimentStats {
  experimentId: string;
  computedAt: string;
  today: string;
  startDate: string;
  endDate: string;
  design: ExperimentDesign;
  status: ExperimentStatus;
  durationDays: number;
  elapsedDays: number;
  loggedDays: number;
  outcomeDays: number;
  missingLogDays: number;
  missingOutcomeDays: number;
  adherencePercent: number | null;
  outcomeCoveragePercent: number | null;
  minPairs: number;
  minGroup: number;
  insufficientData: boolean;
  outcome: ExperimentOutcomeStat;
  /** Дополнительные результаты (другие упражнения, показатели InBody и т.п.). */
  additionalOutcomes: ExperimentOutcomeStat[];
  /** Сравнение с периодом до старта, если задано окно comparisonDays. */
  retrospective: ExperimentRetrospectiveStat | null;
  factors: ExperimentFactorStat[];
  phases: ExperimentPhaseStat[];
  flags: ExperimentStatsFlag[];
  warnings: string[];
  confounders: ExperimentConfoundersStat;
  sensitivity: ExperimentSensitivityStat;
  dataVersion: string;
  disclaimer: string;
}

export function summarizeNumbers(values: number[]): NumericSummary | null {
  const clean = values.filter((value) => typeof value === 'number' && Number.isFinite(value));
  if (!clean.length) return null;
  const sorted = [...clean].sort((a, b) => a - b);
  const sum = clean.reduce((acc, value) => acc + value, 0);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return {
    n: clean.length,
    mean: roundNumber(sum / clean.length, 2),
    median: roundNumber(median, 2),
    min: roundNumber(sorted[0], 2),
    max: roundNumber(sorted[sorted.length - 1], 2),
  };
}

/** Коэффициент корреляции Пирсона. null — если пар мало или нет вариации. */
export function pearsonCorrelation(xs: number[], ys: number[]): number | null {
  const pairs = xs
    .map((x, index) => [x, ys[index]] as [number, number])
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (pairs.length < 3) return null;
  const n = pairs.length;
  const meanX = pairs.reduce((acc, [x]) => acc + x, 0) / n;
  const meanY = pairs.reduce((acc, [, y]) => acc + y, 0) / n;
  let numerator = 0;
  let varianceX = 0;
  let varianceY = 0;
  for (const [x, y] of pairs) {
    const dx = x - meanX;
    const dy = y - meanY;
    numerator += dx * dy;
    varianceX += dx * dx;
    varianceY += dy * dy;
  }
  if (varianceX <= 0 || varianceY <= 0) return null;
  const r = numerator / Math.sqrt(varianceX * varianceY);
  if (!Number.isFinite(r)) return null;
  return roundNumber(clampNumber(r, -1, 1), 3);
}

export function correlationStrength(r: number | null, meetsMinimum: boolean): ExperimentNumericFactorStat['strength'] {
  if (!meetsMinimum || r === null) return 'insufficient';
  const abs = Math.abs(r);
  if (abs >= 0.7) return 'strong';
  if (abs >= 0.4) return 'moderate';
  if (abs >= 0.2) return 'weak';
  return 'none';
}

function outcomeNumericValue(experiment: Pick<Experiment, 'dependentMetric'>, log: ExperimentDailyLog): number | null {
  const metric = experiment.dependentMetric;
  const value = coerceMetricValue(metric, log?.dependentValue);
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return null;
}

export function metricRawValue(log: ExperimentDailyLog, metric: ExperimentMetric): unknown {
  if (!log || !metric) return undefined;
  const values = log.independentValues || {};
  if (metric.id && Object.prototype.hasOwnProperty.call(values, metric.id)) return values[metric.id];
  if (metric.name && Object.prototype.hasOwnProperty.call(values, metric.name)) return values[metric.name];
  return undefined;
}

/** Серия фактора по логам (для графиков и мини-статистики). */
export function buildFactorSeries(
  experiment: Experiment,
  metric: ExperimentMetric,
): Array<{ date: string; value: number | boolean }> {
  const points: Array<{ date: string; value: number | boolean }> = [];
  for (const date of Object.keys(experiment.dailyLogs || {}).sort()) {
    if (!isExperimentDay(experiment, date)) continue;
    const log = experiment.dailyLogs[date];
    const coerced = coerceMetricValue(metric, metricRawValue(log, metric));
    if (typeof coerced === 'number' || typeof coerced === 'boolean') points.push({ date, value: coerced });
  }
  return points;
}

/** Значение дополнительного результата из лога (по id или названию метрики). */
export function additionalOutcomeRawValue(log: ExperimentDailyLog | undefined, metric: ExperimentMetric): unknown {
  if (!log || !metric) return undefined;
  const values = log.outcomeValues || {};
  if (metric.id && Object.prototype.hasOwnProperty.call(values, metric.id)) return values[metric.id];
  if (metric.name && Object.prototype.hasOwnProperty.call(values, metric.name)) return values[metric.name];
  return undefined;
}

function outcomeNumericForMetric(
  metric: ExperimentMetric,
  log: ExperimentDailyLog | undefined,
  primary: boolean,
): number | null {
  const raw = primary ? log?.dependentValue : additionalOutcomeRawValue(log, metric);
  const value = coerceMetricValue(metric, raw);
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return null;
}

/** Статистика дополнительного результата (без факторов и фазовой разбивки флагов). */
function computeAdditionalOutcomeStat(
  metric: ExperimentMetric,
  logs: Record<string, ExperimentDailyLog>,
  phases: ExperimentPhase[],
  startDate: string,
  endDate: string,
  design: ExperimentDesign,
): ExperimentOutcomeStat {
  const series: ExperimentOutcomeStat['series'] = [];
  const byDate = new Map<string, number>();
  for (const date of Object.keys(logs).sort()) {
    if (date < startDate || date > endDate) continue;
    const log = logs[date];
    if (!log) continue;
    const value = outcomeNumericForMetric(metric, log, false);
    if (value === null) continue;
    byDate.set(date, value);
    const phase = phaseForDate(phases, date);
    series.push({
      date,
      value: roundNumber(value, 3),
      ...(phase ? { phaseId: phase.id } : {}),
      ...(log.sources?.[metric.id || metric.name]
        ? { source: log.sources[metric.id || metric.name] }
        : {}),
    });
  }
  const valuesForPhase = (phase?: ExperimentPhase): number[] => {
    if (!phase) return [];
    const values: number[] = [];
    for (const date of experimentDays(phase)) {
      const value = byDate.get(date);
      if (value !== undefined) values.push(value);
    }
    return values;
  };
  const baselinePhase = phases.find((phase) => phase.role === 'baseline');
  const interventionPhase = phases.find((phase) => phase.role === 'intervention');
  const withdrawalPhase = phases.find((phase) => phase.role === 'withdrawal');
  const overall = summarizeNumbers(series.map((point) => point.value));
  const baseline = baselinePhase ? summarizeNumbers(valuesForPhase(baselinePhase)) : null;
  const intervention = interventionPhase ? summarizeNumbers(valuesForPhase(interventionPhase)) : null;
  const withdrawal = withdrawalPhase ? summarizeNumbers(valuesForPhase(withdrawalPhase)) : null;
  const current = baselinePhase ? intervention || (design === 'continuous' ? overall : null) : overall;
  let changeAbs: number | null = null;
  let changePercent: number | null = null;
  if (baseline && current && baseline.n >= 1 && current.n >= 1) {
    changeAbs = roundNumber(current.mean - baseline.mean, 2);
    changePercent = baseline.mean !== 0 ? roundNumber((changeAbs / Math.abs(baseline.mean)) * 100, 1) : null;
  }
  return {
    metricId: metric.id || '',
    name: metric.name,
    unit: metric.unit,
    valueType: inferMetricValueType(metric),
    sourceKind: metric.source?.kind === 'app' ? 'app' : 'manual',
    targetValue: typeof metric.targetValue === 'number' && Number.isFinite(metric.targetValue) ? metric.targetValue : null,
    lowerBetter: Boolean(metric.lowerBetter),
    n: overall?.n || 0,
    overall,
    baseline,
    current,
    withdrawal,
    changeAbs,
    changePercent,
    firstValue: series.length ? series[0].value : null,
    lastValue: series.length ? series[series.length - 1].value : null,
    series,
  };
}

export interface ExperimentRetrospectiveOutcome {
  metricId: string;
  name: string;
  unit: string;
  lowerBetter: boolean;
  /** Замеров в окне «до старта». */
  n: number;
  before: NumericSummary | null;
  current: NumericSummary | null;
  changeAbs: number | null;
  changePercent: number | null;
}

/** Сравнение с периодом до старта (например, поддержание до цикла). */
export interface ExperimentRetrospectiveStat {
  days: number;
  startDate: string;
  endDate: string;
  outcomes: ExperimentRetrospectiveOutcome[];
}

/** Последний известный вес тела из данных приложения (для целей «на кг»). */
export function latestBodyWeightKg(labData?: LabAppData, today?: string): number | null {
  if (!labData) return null;
  const series = resolveLabSourceSeries(labData, {
    kind: 'app',
    sourceId: 'body.metric',
    bodyKey: 'body.weight',
  });
  let latest: { date: string; value: number } | null = null;
  for (const point of series) {
    if (typeof point.value !== 'number' || !Number.isFinite(point.value) || point.value <= 0) continue;
    if (today && point.date > today) continue;
    if (!latest || point.date >= latest.date) latest = { date: point.date, value: point.value };
  }
  return latest ? roundNumber(latest.value, 2) : null;
}

/** Итоговая цель фактора: обычная цель или цель на кг × последний вес. */
export function resolveMetricTarget(
  metric: Pick<ExperimentMetric, 'targetValue' | 'targetPerKg'>,
  weightKg: number | null,
): number | null {
  if (typeof metric.targetValue === 'number' && Number.isFinite(metric.targetValue)) return metric.targetValue;
  if (
    metric.targetPerKg !== undefined &&
    Number.isFinite(metric.targetPerKg) &&
    metric.targetPerKg > 0 &&
    weightKg !== null &&
    weightKg > 0
  ) {
    return roundNumber(metric.targetPerKg * weightKg, 1);
  }
  return null;
}

function formatTargetNumber(value: number, digits: number): string {
  return String(roundNumber(value, digits)).replace('.', ',');
}

/**
 * Текстовая цель метрики для экрана и чек-ина: обычная цель или цель на кг
 * с пересчётом от последнего известного веса тела (как resolveMetricTarget).
 */
export function describeMetricTarget(
  metric: Pick<ExperimentMetric, 'unit' | 'targetValue' | 'targetPerKg'>,
  weightKg: number | null,
): string | null {
  const unit = metric.unit || 'ед.';
  if (typeof metric.targetValue === 'number' && Number.isFinite(metric.targetValue)) {
    return `${formatTargetNumber(metric.targetValue, 2)} ${unit}`;
  }
  const perKg = Number(metric.targetPerKg);
  if (
    metric.targetPerKg !== undefined &&
    metric.targetPerKg !== null &&
    Number.isFinite(perKg) &&
    perKg > 0 &&
    perKg <= 20
  ) {
    const perKgText = formatTargetNumber(perKg, 2);
    if (weightKg !== null && Number.isFinite(weightKg) && weightKg > 0) {
      const resolved = roundNumber(perKg * weightKg, 1);
      return `${perKgText} ${unit}/кг ≈ ${formatTargetNumber(resolved, 1)} ${unit} (при весе ${formatTargetNumber(weightKg, 1)} кг)`;
    }
    return `${perKgText} ${unit}/кг (вес тела пока не известен)`;
  }
  if (metric.targetValue !== undefined && metric.targetValue !== null && String(metric.targetValue).trim()) {
    return `${String(metric.targetValue).trim()} ${unit}`.trim();
  }
  return null;
}

export interface ComputeStatsOptions {
  today?: string;
  minPairs?: number;
  minGroup?: number;
  now?: Date;
  /** Данные приложения — для сравнения с периодом до старта и целей на кг. */
  labData?: LabAppData;
}

/**
 * Детерминированная статистика эксперимента. Никаких «магических» чисел:
 * если данных мало, поля остаются null, а в warnings пишется причина.
 */
function computeExperimentStatsInternal(
  experiment: Experiment,
  options: ComputeStatsOptions,
  includeSensitivity: boolean,
): ExperimentStats {
  const now = options.now || new Date();
  const today = isDayKey(options.today) ? String(options.today) : localDayKey(now);
  const minPairs = Math.max(3, Math.round(Number(options.minPairs) || EXPERIMENT_MIN_PAIRS));
  const minGroup = Math.max(2, Math.round(Number(options.minGroup) || EXPERIMENT_MIN_GROUP));
  const design: ExperimentDesign = EXPERIMENT_DESIGNS.includes(experiment.design) ? experiment.design : 'continuous';
  const startDate = isDayKey(experiment.startDate) ? experiment.startDate : today;
  const endDate = isDayKey(experiment.endDate) && experiment.endDate >= startDate ? experiment.endDate : startDate;
  const durationDays = daysBetweenKeys(startDate, endDate) + 1;
  const elapsedDays = clampNumber(daysBetweenKeys(startDate, today) + 1, 0, durationDays);
  const phases = experimentPhases({ ...experiment, design, startDate, endDate });
  const elapsedEnd = elapsedDays > 0 ? addDaysToKey(startDate, elapsedDays - 1) : '';
  const logs = experiment.dailyLogs && typeof experiment.dailyLogs === 'object' ? experiment.dailyLogs : {};

  const outcomeSeries: ExperimentOutcomeStat['series'] = [];
  const outcomeByDate = new Map<string, number>();
  const factorNumericByDate = new Map<string, Map<string, number>>();
  const factorBooleanByDate = new Map<string, Map<string, boolean>>();
  const metrics = experiment.independentMetrics || [];
  const outcomeMetric = experiment.dependentMetric;

  for (const date of Object.keys(logs).sort()) {
    if (date < startDate || date > endDate) continue;
    const log = logs[date];
    if (!log) continue;
    const outcomeValue = outcomeNumericValue(experiment, log);
    if (outcomeValue !== null) {
      outcomeByDate.set(date, outcomeValue);
      const phase = phaseForDate(phases, date);
      outcomeSeries.push({
        date,
        value: roundNumber(outcomeValue, 3),
        ...(phase ? { phaseId: phase.id } : {}),
        ...(log.sources?.dependent || log.sources?.outcome
          ? { source: log.sources.dependent || log.sources.outcome }
          : {}),
      });
    }
    for (const metric of metrics) {
      if (!metric?.id) continue;
      const coerced = coerceMetricValue(metric, metricRawValue(log, metric));
      if (coerced === null) continue;
      if (typeof coerced === 'boolean') {
        if (!factorBooleanByDate.has(metric.id)) factorBooleanByDate.set(metric.id, new Map());
        factorBooleanByDate.get(metric.id)!.set(date, coerced);
      } else if (typeof coerced === 'number') {
        if (!factorNumericByDate.has(metric.id)) factorNumericByDate.set(metric.id, new Map());
        factorNumericByDate.get(metric.id)!.set(date, coerced);
      }
    }
  }

  const additionalList = experiment.additionalMetrics || [];
  const hasAnyOutcomeValue = (log: ExperimentDailyLog): boolean =>
    outcomeNumericValue(experiment, log) !== null ||
    additionalList.some((metric) => outcomeNumericForMetric(metric, log, false) !== null);
  const elapsedDates = elapsedDays > 0 ? experimentDays({ startDate, endDate: elapsedEnd }) : [];
  let loggedDays = 0;
  for (const date of elapsedDates) {
    const log = logs[date];
    if (!log) continue;
    const hasOutcome = hasAnyOutcomeValue(log);
    let hasFactor = false;
    for (const metric of metrics) {
      if (coerceMetricValue(metric, metricRawValue(log, metric)) !== null) {
        hasFactor = true;
        break;
      }
    }
    if (hasOutcome || hasFactor) loggedDays += 1;
  }
  const outcomeDays = outcomeSeries.filter((point) => point.date <= (elapsedEnd || startDate) && point.date >= startDate).length;
  const missingLogDays = Math.max(0, elapsedDays - loggedDays);
  const missingOutcomeDays = Math.max(0, elapsedDays - outcomeDays);
  // В день старта без единой отметки соблюдение ещё неизвестно (—), а не 0.
  const adherencePercent =
    elapsedDays > 0 && !(elapsedDays <= 1 && loggedDays === 0)
      ? roundNumber((loggedDays / elapsedDays) * 100, 1)
      : null;
  const outcomeCoveragePercent = elapsedDays > 0 ? roundNumber((outcomeDays / elapsedDays) * 100, 1) : null;

  const phaseStats: ExperimentPhaseStat[] = phases.map((phase) => {
    const values: number[] = [];
    let logged = 0;
    const phaseDays = experimentDays(phase);
    for (const date of phaseDays) {
      const value = outcomeByDate.get(date);
      if (value !== undefined) values.push(value);
      const log = logs[date];
      if (log) {
        const hasOutcome = hasAnyOutcomeValue(log);
        const hasFactor = metrics.some((metric) => coerceMetricValue(metric, metricRawValue(log, metric)) !== null);
        if (hasOutcome || hasFactor) logged += 1;
      }
    }
    return {
      id: phase.id,
      label: phase.label,
      role: phase.role,
      startDate: phase.startDate,
      endDate: phase.endDate,
      days: phaseDays.length,
      loggedDays: logged,
      outcome: summarizeNumbers(values),
      outcomeDays: values.length,
    };
  });

  const baselinePhase = phases.find((phase) => phase.role === 'baseline');
  const interventionPhase = phases.find((phase) => phase.role === 'intervention');
  const withdrawalPhase = phases.find((phase) => phase.role === 'withdrawal');
  const valuesForPhase = (phase?: ExperimentPhase): number[] => {
    if (!phase) return [];
    const values: number[] = [];
    for (const date of experimentDays(phase)) {
      const value = outcomeByDate.get(date);
      if (value !== undefined) values.push(value);
    }
    return values;
  };
  const overallSummary = summarizeNumbers(outcomeSeries.map((point) => point.value));
  const baselineSummary = baselinePhase ? summarizeNumbers(valuesForPhase(baselinePhase)) : null;
  const interventionSummary = interventionPhase ? summarizeNumbers(valuesForPhase(interventionPhase)) : null;
  const withdrawalSummary = withdrawalPhase ? summarizeNumbers(valuesForPhase(withdrawalPhase)) : null;
  // Для непрерывного наблюдения без базового периода «текущий» — это все данные.
  const currentSummary = baselinePhase
    ? interventionSummary || (design === 'continuous' ? overallSummary : null)
    : overallSummary;
  const baseForCompare = baselineSummary;

  let changeAbs: number | null = null;
  let changePercent: number | null = null;
  if (baseForCompare && currentSummary && baseForCompare.n >= 1 && currentSummary.n >= 1) {
    changeAbs = roundNumber(currentSummary.mean - baseForCompare.mean, 2);
    changePercent =
      baseForCompare.mean !== 0 ? roundNumber((changeAbs / Math.abs(baseForCompare.mean)) * 100, 1) : null;
  }

  const targetNumeric =
    typeof outcomeMetric.targetValue === 'number' && Number.isFinite(outcomeMetric.targetValue)
      ? outcomeMetric.targetValue
      : null;

  const weightKg = latestBodyWeightKg(options.labData, today);
  const factorStats: ExperimentFactorStat[] = metrics.map((metric) => {
    const valueType = inferMetricValueType(metric);
    const targetResolved = resolveMetricTarget(metric, weightKg);
    const base: ExperimentFactorStat = {
      metricId: metric.id || '',
      metricName: metric.name,
      unit: metric.unit,
      valueType,
      type: metric.type,
      sourceKind: metric.source?.kind === 'app' ? 'app' : 'manual',
      n: 0,
      coveragePercent: elapsedDays > 0 ? 0 : 0,
      targetValue: metric.targetValue ?? null,
      targetPerKg: metric.targetPerKg ?? null,
      targetResolved,
      targetDays: null,
      targetPercent: null,
      mean: null,
      note: '',
      numeric: null,
      boolean: null,
    };
    if (valueType === 'boolean') {
      const series = factorBooleanByDate.get(metric.id || '') || new Map<string, boolean>();
      base.n = series.size;
      base.coveragePercent = elapsedDays > 0 ? roundNumber((Math.min(series.size, elapsedDays) / elapsedDays) * 100, 1) : 0;
      if (series.size) {
        const wantTrue =
          metric.targetValue === undefined
            ? Boolean(metric.required)
            : !['нет', 'false', 'no', '0'].includes(String(metric.targetValue).trim().toLowerCase());
        const matched = Array.from(series.values()).filter((value) => (wantTrue ? value : !value)).length;
        base.targetDays = matched;
        base.targetPercent = roundNumber((matched / series.size) * 100, 1);
      }
      const trueValues: number[] = [];
      const falseValues: number[] = [];
      for (const [date, value] of series.entries()) {
        const outcome = outcomeByDate.get(date);
        if (outcome === undefined) continue;
        (value ? trueValues : falseValues).push(outcome);
      }
      const meanTrue = summarizeNumbers(trueValues)?.mean ?? null;
      const meanFalse = summarizeNumbers(falseValues)?.mean ?? null;
      const meets = trueValues.length >= minGroup && falseValues.length >= minGroup && meanTrue !== null && meanFalse !== null;
      const deltaAbs = meanTrue !== null && meanFalse !== null ? roundNumber(meanTrue - meanFalse, 2) : null;
      const deltaPercent =
        deltaAbs !== null && meanFalse !== null && meanFalse !== 0
          ? roundNumber((deltaAbs / Math.abs(meanFalse)) * 100, 1)
          : null;
      let direction: ExperimentBooleanFactorStat['direction'] = 'insufficient';
      if (meets && deltaAbs !== null) {
        if (Math.abs(deltaAbs) < 0.01) direction = 'no_difference';
        else direction = deltaAbs > 0 ? 'higher_when_true' : 'lower_when_true';
      }
      base.boolean = {
        n: series.size,
        nTrue: trueValues.length,
        nFalse: falseValues.length,
        meanTrue,
        meanFalse,
        deltaAbs: meets ? deltaAbs : deltaAbs,
        deltaPercent: meets ? deltaPercent : deltaPercent,
        meetsMinimum: meets,
        direction,
      };
      base.note = !series.size
        ? 'Фактор ещё не отмечен в замерах.'
        : !meets
          ? `Данных пока мало: «да» — ${trueValues.length}, «нет» — ${falseValues.length} (нужно минимум ${minGroup} в каждой группе).`
          : deltaAbs === null
            ? 'Недостаточно данных для сравнения.'
            : `При «да» результат в среднем ${deltaAbs > 0 ? 'выше' : deltaAbs < 0 ? 'ниже' : 'такой же'} на ${Math.abs(deltaAbs)} ${outcomeMetric.unit}.`;
      return base;
    }

    // Числовой фактор (число или шкала 1–10).
    const series = factorNumericByDate.get(metric.id || '') || new Map<string, number>();
    base.n = series.size;
    base.coveragePercent = elapsedDays > 0 ? roundNumber((Math.min(series.size, elapsedDays) / elapsedDays) * 100, 1) : 0;
    base.mean = summarizeNumbers(Array.from(series.values()))?.mean ?? null;
    if (series.size && targetResolved !== null) {
      const matched = Array.from(series.values()).filter((value) =>
        metric.lowerBetter ? value <= targetResolved : value >= targetResolved,
      ).length;
      base.targetDays = matched;
      base.targetPercent = roundNumber((matched / series.size) * 100, 1);
    }
    const xs: number[] = [];
    const ys: number[] = [];
    for (const [date, value] of series.entries()) {
      const outcome = outcomeByDate.get(date);
      if (outcome === undefined) continue;
      xs.push(value);
      ys.push(outcome);
    }
    const lagXs: number[] = [];
    const lagYs: number[] = [];
    for (const [date, value] of series.entries()) {
      const nextDate = addDaysToKey(date, 1);
      if (nextDate > endDate) continue;
      const nextOutcome = outcomeByDate.get(nextDate);
      if (nextOutcome === undefined) continue;
      lagXs.push(value);
      lagYs.push(nextOutcome);
    }
    const pairs = xs.length;
    const r = pairs >= 3 ? pearsonCorrelation(xs, ys) : null;
    const lagR = lagXs.length >= 3 ? pearsonCorrelation(lagXs, lagYs) : null;
    const meetsMinimum = pairs >= minPairs && r !== null;
    const strength = correlationStrength(r, meetsMinimum);
    base.numeric = {
      n: series.size,
      pairs,
      r: pairs >= 3 ? r : null,
      lagPairs: lagXs.length,
      lagR: lagXs.length >= 3 ? lagR : null,
      meetsMinimum,
      strength,
      mean: base.mean,
    };
    const constantFactor = pairs >= 3 && r === null;
    base.note = !series.size
      ? 'Фактор ещё не отмечен в замерах.'
      : constantFactor
        ? 'Фактор не менялся в дни с результатом — корреляцию не посчитать.'
        : pairs < minPairs
          ? `Данных пока мало: пар «фактор — результат» ${pairs} из ${minPairs} нужных.`
          : r === null
            ? 'Корреляция не рассчитана.'
            : `Связь ${strength === 'strong' ? 'сильная' : strength === 'moderate' ? 'умеренная' : strength === 'weak' ? 'слабая' : 'не выражена'} (r = ${r.toFixed(2)}, пар: ${pairs}). Это не доказывает причинность.`;
    return base;
  });

  const confounderDays = new Map<string, string[]>();
  const confounderCounts = new Map<string, { days: number; outcomeDays: number; outcomeValues: number[] }>();
  for (const date of Object.keys(logs).sort()) {
    if (date < startDate || date > endDate) continue;
    const log = logs[date];
    if (!log) continue;
    const marks = normalizeConfounders(log.confounders);
    if (!marks.length) continue;
    confounderDays.set(date, marks);
    for (const id of marks) {
      if (!confounderCounts.has(id)) {
        confounderCounts.set(id, { days: 0, outcomeDays: 0, outcomeValues: [] });
      }
      const entry = confounderCounts.get(id)!;
      entry.days += 1;
      const outcome = outcomeByDate.get(date);
      if (outcome !== undefined) {
        entry.outcomeDays += 1;
        entry.outcomeValues.push(outcome);
      }
    }
  }
  const confounderItems: ExperimentConfounderStat[] = Array.from(confounderCounts.entries())
    .map(([id, entry]) => {
      const info = getLabConfounder(id);
      return {
        id,
        label: info?.label || id,
        shortLabel: info?.shortLabel || id,
        days: entry.days,
        outcomeDays: entry.outcomeDays,
        outcomeMean: summarizeNumbers(entry.outcomeValues)?.mean ?? null,
      };
    })
    .sort((a, b) => b.days - a.days || a.label.localeCompare(b.label, 'ru'));
  const confounders: ExperimentConfoundersStat = {
    days: confounderDays.size,
    totalMarks: Array.from(confounderDays.values()).reduce((sum, marks) => sum + marks.length, 0),
    items: confounderItems,
  };

  const additionalOutcomes: ExperimentOutcomeStat[] = additionalList.map((metric) =>
    computeAdditionalOutcomeStat(metric, logs, phases, startDate, endDate, design),
  );

  let retrospective: ExperimentRetrospectiveStat | null = null;
  const comparisonDays = clampNumber(Math.round(Number(experiment.comparisonDays) || 0), 0, 90);
  if (includeSensitivity && comparisonDays > 0) {
    const beforeEnd = addDaysToKey(startDate, -1);
    const beforeStart = addDaysToKey(startDate, -comparisonDays);
    const defs: Array<{ metric: ExperimentMetric; current: NumericSummary | null; primary: boolean }> = [
      { metric: outcomeMetric, current: currentSummary, primary: true },
      ...additionalList.map((metric, index) => ({
        metric,
        current: additionalOutcomes[index]?.current || null,
        primary: false,
      })),
    ];
    const outcomes: ExperimentRetrospectiveOutcome[] = defs.map(({ metric, current, primary }) => {
      const valueByDate = new Map<string, number>();
      if (options.labData && metric.source?.kind === 'app') {
        for (const point of resolveLabSourceSeries(options.labData, metric.source)) {
          if (point.date < beforeStart || point.date > beforeEnd) continue;
          if (typeof point.value === 'number' && Number.isFinite(point.value)) valueByDate.set(point.date, point.value);
          else if (typeof point.value === 'boolean') valueByDate.set(point.date, point.value ? 1 : 0);
        }
      }
      for (const date of Object.keys(logs)) {
        if (date < beforeStart || date > beforeEnd) continue;
        const value = outcomeNumericForMetric(metric, logs[date], primary);
        if (value !== null) valueByDate.set(date, value);
      }
      const before = summarizeNumbers(Array.from(valueByDate.values()));
      let changeAbs: number | null = null;
      let changePercent: number | null = null;
      if (before && current && before.n >= 1 && current.n >= 1) {
        changeAbs = roundNumber(current.mean - before.mean, 2);
        changePercent = before.mean !== 0 ? roundNumber((changeAbs / Math.abs(before.mean)) * 100, 1) : null;
      }
      return {
        metricId: metric.id || '',
        name: metric.name,
        unit: metric.unit,
        lowerBetter: Boolean(metric.lowerBetter),
        n: before?.n || 0,
        before,
        current,
        changeAbs,
        changePercent,
      };
    });
    retrospective = {
      days: comparisonDays,
      startDate: beforeStart,
      endDate: beforeEnd,
      outcomes,
    };
  }

  let sensitivity: ExperimentSensitivityStat;
  if (includeSensitivity) {
    const filteredLogs: Record<string, ExperimentDailyLog> = {};
    for (const [date, log] of Object.entries(logs)) {
      if (!log) continue;
      if (normalizeConfounders(log.confounders).length) continue;
      filteredLogs[date] = log;
    }
    const cleanStats = computeExperimentStatsInternal(
      { ...experiment, dailyLogs: filteredLogs },
      options,
      false,
    );
    const cleanOutcome = cleanStats.outcome;
    const sensitivityInsufficient = cleanOutcome.n < minPairs;
    const fmtMean = (value: number | null | undefined) =>
      value === null || value === undefined || !Number.isFinite(value) ? '—' : String(value).replace('.', ',');
    sensitivity = {
      excludedDays: confounderDays.size,
      outcomeN: cleanOutcome.n,
      overall: cleanOutcome.overall,
      baseline: cleanOutcome.baseline,
      current: cleanOutcome.current,
      changeAbs: cleanOutcome.changeAbs,
      changePercent: cleanOutcome.changePercent,
      insufficientData: sensitivityInsufficient,
      note:
        confounderDays.size === 0
          ? 'Исказители не отмечены: расчёт без них совпадает с основным.'
          : cleanOutcome.n === 0
            ? `Данных пока мало: без явных исказителей нет ни одного замера результата (исключено дней: ${confounderDays.size}).`
            : sensitivityInsufficient
              ? `Данных пока мало: без явных исказителей ${cleanOutcome.n} из ${minPairs} замеров результата (исключено дней: ${confounderDays.size}).`
              : `Без явных исказителей: замеров ${cleanOutcome.n}, среднее ${fmtMean(cleanOutcome.overall?.mean)} ${cleanOutcome.unit}; исключено дней: ${confounderDays.size}.`,
    };
  } else {
    sensitivity = {
      excludedDays: 0,
      outcomeN: 0,
      overall: null,
      baseline: null,
      current: null,
      changeAbs: null,
      changePercent: null,
      insufficientData: true,
      note: '',
    };
  }

  const flags: ExperimentStatsFlag[] = [];
  const warnings: string[] = [];
  const outcomeN = overallSummary?.n || 0;
  if (outcomeN === 0) {
    flags.push('no_data');
    warnings.push('Замеров результата пока нет — вывод сделать нельзя.');
  } else if (outcomeN < minPairs) {
    flags.push('insufficient_data');
    warnings.push(`Данных пока мало: замеров результата ${outcomeN} из ${minPairs} нужных для минимального вывода.`);
  }
  if (elapsedDays >= 3 && missingOutcomeDays / elapsedDays > 0.4) {
    flags.push('many_gaps');
    warnings.push(`Много пропусков: результат отмечен в ${outcomeDays} из ${elapsedDays} прошедших дней.`);
  }
  if (!baselinePhase) {
    flags.push('no_baseline');
    warnings.push('Базовый период не задан — сравнение «до / после» недоступно, только общая динамика.');
  }
  if (!metrics.length) {
    flags.push('no_factors');
    warnings.push('Не заданы факторы влияния — оценивать связь не с чем.');
  } else if (metrics.length > 3) {
    flags.push('many_factors');
    warnings.push(`Факторов ${metrics.length}: при нескольких изменениях сразу сложнее понять, что именно повлияло.`);
  }
  if (metrics.some((metric) => {
    const factor = factorStats.find((item) => item.metricId === metric.id);
    return factor && factor.n > 0 && (factor.numeric ? !factor.numeric.meetsMinimum : !factor.boolean?.meetsMinimum);
  })) {
    flags.push('factor_insufficient');
  }
  if (confounders.days > 0) {
    flags.push('confounders_present');
    warnings.push(
      `Отмечены исказители в ${confounders.days} дн.: ${confounders.items
        .map((item) => `${item.label} — ${item.days}`)
        .join(', ')}. Дни не исключены из основной статистики; смотрите расчёт «без явных исказителей».`,
    );
    if (sensitivity.insufficientData) {
      flags.push('sensitivity_insufficient');
      warnings.push(
        outcomeN === 0
          ? 'Данных пока мало: без явных исказителей замеров результата нет.'
          : `Данных пока мало: без явных исказителей ${sensitivity.outcomeN} из ${minPairs} замеров результата.`,
      );
    }
  }

  const insufficientData = outcomeN < minPairs;

  return {
    experimentId: experiment.id,
    computedAt: now.toISOString(),
    today,
    startDate,
    endDate,
    design,
    status: experiment.status,
    durationDays,
    elapsedDays,
    loggedDays,
    outcomeDays,
    missingLogDays,
    missingOutcomeDays,
    adherencePercent,
    outcomeCoveragePercent,
    minPairs,
    minGroup,
    insufficientData,
    outcome: {
      metricId: outcomeMetric.id || '',
      name: outcomeMetric.name,
      unit: outcomeMetric.unit,
      valueType: inferMetricValueType(outcomeMetric),
      sourceKind: outcomeMetric.source?.kind === 'app' ? 'app' : 'manual',
      targetValue: targetNumeric,
      lowerBetter: Boolean(outcomeMetric.lowerBetter),
      n: outcomeN,
      overall: overallSummary,
      baseline: baselineSummary,
      current: currentSummary,
      withdrawal: withdrawalSummary,
      changeAbs,
      changePercent,
      firstValue: outcomeSeries.length ? outcomeSeries[0].value : null,
      lastValue: outcomeSeries.length ? outcomeSeries[outcomeSeries.length - 1].value : null,
      series: outcomeSeries,
    },
    additionalOutcomes,
    retrospective,
    factors: factorStats,
    phases: phaseStats,
    flags,
    warnings,
    confounders,
    sensitivity,
    dataVersion: labDataVersion(experiment),
    disclaimer: EXPERIMENT_AI_DISCLAIMER,
  };
}

/** Детерминированная статистика эксперимента (с чувствительностью без исказителей). */
export function computeExperimentStats(experiment: Experiment, options: ComputeStatsOptions = {}): ExperimentStats {
  return computeExperimentStatsInternal(experiment, options, true);
}

export interface HonestConclusion {
  summary: string;
  verdict: 'supports' | 'against' | 'unclear' | 'insufficient';
  correlationDetected: boolean;
  effectPercent: number | null;
  statsText: string;
  recommendations: string;
}

const formatStatNumber = (value: number | null | undefined): string =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : String(value).replace('.', ',');

/** Текстовый вывод без ИИ: только реальные цифры из stats. */
export function buildHonestExperimentConclusion(stats: ExperimentStats): HonestConclusion {
  const outcome = stats.outcome;
  const unit = outcome.unit || '';
  const warnings = stats.warnings;
  const baseText =
    outcome.baseline && outcome.current
      ? `База: ${formatStatNumber(outcome.baseline.mean)} ${unit} (n=${outcome.baseline.n}); сейчас: ${formatStatNumber(outcome.current.mean)} ${unit} (n=${outcome.current.n}).`
      : outcome.overall
        ? `Среднее по всем замерам: ${formatStatNumber(outcome.overall.mean)} ${unit} (n=${outcome.overall.n}, медиана ${formatStatNumber(outcome.overall.median)}).`
        : 'Замеров результата пока нет.';
  const changeText =
    stats.outcome.changePercent !== null
      ? `Изменение к базе: ${stats.outcome.changeAbs! > 0 ? '+' : ''}${formatStatNumber(stats.outcome.changeAbs)} ${unit} (${stats.outcome.changePercent > 0 ? '+' : ''}${formatStatNumber(stats.outcome.changePercent)}%).`
      : '';
  const confoundersStat = stats.confounders;
  const sensitivity = stats.sensitivity;
  const confoundersItems = confoundersStat?.items || [];
  const confoundersText =
    confoundersStat && confoundersStat.days > 0
      ? ` Исказители отмечены в ${confoundersStat.days} дн. (${confoundersItems
          .map((item) => `${item.label} — ${item.days}`)
          .join(', ')}); дни не исключены из основной статистики. Расчёт без явных исказителей: n=${sensitivity?.outcomeN ?? 0}${
          sensitivity?.insufficientData
            ? ' — данных пока мало'
            : sensitivity?.overall
              ? `, среднее ${formatStatNumber(sensitivity.overall.mean)} ${unit}, изменение ${formatStatNumber(sensitivity.changeAbs)} ${unit}${sensitivity.changePercent !== null && sensitivity.changePercent !== undefined ? ` (${formatStatNumber(sensitivity.changePercent)}%)` : ''}`
              : ''
        }.`
      : '';
  const adherenceText =
    stats.adherencePercent === null
      ? 'соблюдение протокола: — (отметок пока нет)'
      : `соблюдение протокола: ${formatStatNumber(stats.adherencePercent)}%`;
  const statsText = [
    `Замеров: ${outcome.n}; пройдено дней: ${stats.elapsedDays}; ${adherenceText}.`,
    baseText,
    changeText,
  ]
    .filter(Boolean)
    .join(' ') + confoundersText;

  const sufficient = !stats.insufficientData;
  const usableFactors = stats.factors.filter((factor) =>
    factor.numeric ? factor.numeric.meetsMinimum : Boolean(factor.boolean?.meetsMinimum),
  );
  const correlations = usableFactors.map((factor) => {
    if (factor.numeric && factor.numeric.r !== null) {
      return `${factor.metricName}: r = ${formatStatNumber(factor.numeric.r)} (пар: ${factor.numeric.pairs})`;
    }
    if (factor.boolean) {
      const delta = factor.boolean.deltaAbs;
      return `${factor.metricName}: при «да» результат ${delta! > 0 ? 'выше' : delta! < 0 ? 'ниже' : 'такой же'} на ${Math.abs(delta || 0)} ${unit}`;
    }
    return '';
  }).filter(Boolean);

  if (!sufficient) {
    const summary = outcome.n === 0
      ? 'Данных пока мало: нет ни одного замера результата. Вывод сделать нельзя — начните с ежедневных замеров.'
      : `Данных пока мало: ${outcome.n} из ${stats.minPairs} минимальных замеров результата. Пока это только предварительные наблюдения, а не вывод.`;
    return {
      summary,
      verdict: 'insufficient',
      correlationDetected: false,
      effectPercent: outcome.n > 0 ? outcome.changePercent : null,
      statsText,
      recommendations:
        'Продолжайте отмечать результат и факторы по дням, не меняя несколько условий одновременно. Когда наберётся достаточно пар наблюдений, разбор можно повторить.',
    };
  }

  const summary =
    `Наблюдение N=1: ${statsText} ` +
    (correlations.length
      ? `Связи с факторами: ${correlations.join('; ')}.`
      : 'Связи с факторами пока не рассчитаны: не хватает пар наблюдений.') +
    ' Это описательная статистика, а не доказательство причинности.';

  return {
    summary,
    verdict: 'unclear',
    correlationDetected: usableFactors.some(
      (factor) => factor.numeric?.meetsMinimum && (factor.numeric.strength === 'moderate' || factor.numeric.strength === 'strong'),
    ),
    effectPercent: outcome.changePercent,
    statsText: `${statsText}${warnings.length ? ` Замечания: ${warnings.join(' ')}` : ''}`.trim(),
    recommendations:
      'Сохраняйте протокол и добирайте данные. Если меняете несколько факторов сразу, эффект сложнее отнести к одному из них; ориентируйтесь на динамику и самочувствие, а не только на корреляцию.',
  };
}

/** Собирает компактный текстовый бриф по статистике для ИИ. */
export function describeStatsForAi(stats: ExperimentStats): string {
  const outcome = stats.outcome;
  const fmt = (value: number | null | undefined) => (value === null || value === undefined ? '—' : String(value));
  const factors = stats.factors.length
    ? stats.factors
        .map((factor) => {
          if (factor.numeric) {
            return `${factor.metricName}: n=${factor.numeric.n}, пар=${factor.numeric.pairs}, r=${fmt(factor.numeric.r)}, лаг1=${fmt(factor.numeric.lagR)} (пар=${factor.numeric.lagPairs}), достаточно=${factor.numeric.meetsMinimum}`;
          }
          if (factor.boolean) {
            return `${factor.metricName}: n=${factor.boolean.n}, да=${factor.boolean.nTrue} (среднее ${fmt(factor.boolean.meanTrue)}), нет=${factor.boolean.nFalse} (среднее ${fmt(factor.boolean.meanFalse)}), разница=${fmt(factor.boolean.deltaAbs)}, достаточно=${factor.boolean.meetsMinimum}`;
          }
          return factor.metricName;
        })
        .join('; ')
    : 'нет';
  const phases = stats.phases
    .map((phase) => `${phase.label} (${phase.startDate}..${phase.endDate}): n=${phase.outcome?.n || 0}, среднее=${fmt(phase.outcome?.mean)}`)
    .join('; ');
  const confounders = stats.confounders;
  const sensitivity = stats.sensitivity;
  const confounderLine = confounders?.days
    ? `исказители: дней=${confounders.days}, отметок=${confounders.totalMarks}, ${confounders.items
        .map((item) => `${item.label} (${item.id})=${item.days} дн., с результатом=${item.outcomeDays}, среднее=${fmt(item.outcomeMean)}`)
        .join('; ')}`
    : 'исказители: нет';
  const sensitivityLine = sensitivity
    ? `без явных исказителей: исключено дней=${sensitivity.excludedDays}, n=${sensitivity.outcomeN}, среднее=${fmt(sensitivity.overall?.mean)}, изменение=${fmt(sensitivity.changeAbs)} (${fmt(sensitivity.changePercent)}%), данных пока мало=${sensitivity.insufficientData ? 'да' : 'нет'}`
    : 'без явных исказителей: нет данных';
  const additionalLine = (stats.additionalOutcomes || []).length
    ? `дополнительные результаты: ${stats.additionalOutcomes
        .map(
          (item) =>
            `«${item.name}» (${item.unit}): n=${item.n}, среднее=${fmt(item.overall?.mean)}, изменение к базе=${fmt(item.changeAbs)} (${fmt(item.changePercent)}%)`,
        )
        .join('; ')}`
    : 'дополнительные результаты: нет';
  const retrospectiveLine = stats.retrospective
    ? `сравнение с периодом до старта (${stats.retrospective.startDate}..${stats.retrospective.endDate}): ${stats.retrospective.outcomes
        .map(
          (item) =>
            `«${item.name}»: до=${fmt(item.before?.mean)} (n=${item.before?.n || 0}), сейчас=${fmt(item.current?.mean)}, изменение=${fmt(item.changeAbs)} (${fmt(item.changePercent)}%)`,
        )
        .join('; ')}`
    : 'сравнение с периодом до старта: не задано';
  return [
    `design=${stats.design}; status=${stats.status}; период ${stats.startDate}..${stats.endDate}; прошло дней=${stats.elapsedDays}/${stats.durationDays}`,
    `результат="${outcome.name}" (${outcome.unit}), n=${outcome.n}, среднее=${fmt(outcome.overall?.mean)}, медиана=${fmt(outcome.overall?.median)}, мин=${fmt(outcome.overall?.min)}, макс=${fmt(outcome.overall?.max)}`,
    `база=${outcome.baseline ? `${fmt(outcome.baseline.mean)} (n=${outcome.baseline.n})` : 'нет'}; текущий=${outcome.current ? `${fmt(outcome.current.mean)} (n=${outcome.current.n})` : 'нет'}; изменение=${fmt(outcome.changeAbs)} (${fmt(outcome.changePercent)}%); цель=${fmt(outcome.targetValue)}`,
    additionalLine,
    retrospectiveLine,
    `пропуски: замеров результата ${outcome.n}, дней с любым замером ${stats.loggedDays}, пропущено дней без результата ${stats.missingOutcomeDays}; соблюдение ${stats.adherencePercent === null ? '—' : `${fmt(stats.adherencePercent)}%`}`,
    `фазы: ${phases || 'нет'}`,
    `факторы: ${factors}`,
    confounderLine,
    sensitivityLine,
    `предупреждения: ${stats.warnings.join(' ') || 'нет'}`,
    `dataVersion=${stats.dataVersion}`,
  ].join('\n');
}

/* ------------------------------------------------------------------ */
/* Серии попыток: детерминированное сравнение и гипотезы               */
/* ------------------------------------------------------------------ */

export interface SeriesAttemptSummary {
  id: string;
  title: string;
  status: ExperimentStatus;
  attemptNumber: number;
  startDate: string;
  endDate: string;
  durationDays: number;
  design: ExperimentDesign;
  repeatOf?: string;
  changeNote?: string;
  linkedCycleId?: string;
  outcomeName: string;
  outcomeUnit: string;
  outcomeN: number;
  outcomeMean: number | null;
  outcomeBaselineMean: number | null;
  outcomeCurrentMean: number | null;
  changeAbs: number | null;
  changePercent: number | null;
  interventionDays: number;
  confoundersCount: number;
  confoundersDays: number;
  confounders: Array<{ id: string; label: string; days: number }>;
  insufficientData: boolean;
}

export interface SeriesAttemptDelta {
  fromId: string;
  toId: string;
  fromAttemptNumber: number;
  toAttemptNumber: number;
  outcomeMeanDelta: number | null;
  outcomeNDelta: number;
  durationDaysDelta: number;
  interventionDaysDelta: number;
  changeAbsDelta: number | null;
  protocolChanged: boolean;
}

export interface SeriesProtocolChange {
  fromId: string;
  toId: string;
  fromAttemptNumber: number;
  toAttemptNumber: number;
  fields: string[];
  changeNote?: string;
  summary: string;
}

export interface SeriesComparison {
  seriesId: string;
  seriesTitle: string;
  attempts: SeriesAttemptSummary[];
  deltas: SeriesAttemptDelta[];
  protocolChanges: SeriesProtocolChange[];
  hypotheses: string[];
  warnings: string[];
  insufficient: boolean;
  disclaimer: string;
}

export interface ComputeSeriesOptions {
  seriesId?: string;
  today?: string;
  now?: Date;
  minPairs?: number;
  minGroup?: number;
}

function metricSignature(metric: ExperimentMetric | null | undefined): string {
  if (!metric) return '';
  const source = metric.source?.kind === 'app'
    ? [metric.source.sourceId || '', metric.source.exercise || '', metric.source.variantId || '', metric.source.performanceMetric || '', metric.source.bodyKey || '', metric.source.customMetricId || '', metric.source.labMetricId || ''].join(':')
    : 'manual';
  return [metric.name, metric.unit, metric.valueType || '', metric.type || '', source].join('|').toLowerCase();
}

function protocolFieldDiff(previous: Experiment, next: Experiment): string[] {
  const fields: string[] = [];
  if (metricSignature(previous.dependentMetric) !== metricSignature(next.dependentMetric)) {
    fields.push('результат');
  }
  const prevFactors = (previous.independentMetrics || []).map(metricSignature).sort().join(';');
  const nextFactors = (next.independentMetrics || []).map(metricSignature).sort().join(';');
  if (prevFactors !== nextFactors) fields.push('факторы');
  if ((previous.design || 'continuous') !== (next.design || 'continuous')) fields.push('дизайн');
  if (Number(previous.durationDays) !== Number(next.durationDays)) fields.push('длительность');
  if (Number(previous.baselineDays || 0) !== Number(next.baselineDays || 0)) fields.push('базовая фаза');
  return fields;
}

/**
 * Сравнивает попытки одной серии. Никаких утверждений о доказанности:
 * только реальные сводки, разницы и список гипотез-вопросов для проверки.
 */
export function computeSeriesComparison(
  experiments: Experiment[],
  options: ComputeSeriesOptions = {},
): SeriesComparison {
  const now = options.now || new Date();
  const today = isDayKey(options.today) ? String(options.today) : localDayKey(now);
  const fmt = (value: number | null | undefined): string =>
    value === null || value === undefined || !Number.isFinite(value)
      ? '—'
      : String(value).replace('.', ',');

  let selected = (Array.isArray(experiments) ? experiments : []).filter(
    (item): item is Experiment => Boolean(item && typeof item === 'object' && item.id),
  );
  if (options.seriesId) {
    const direct = selected.filter((item) => item.seriesId === options.seriesId);
    if (direct.length) {
      const ids = new Set(direct.map((item) => item.id));
      let changed = true;
      while (changed) {
        changed = false;
        for (const item of selected) {
          if (ids.has(item.id)) continue;
          const parentOfKnown = Array.from(ids).some((knownId) => {
            const known = selected.find((candidate) => candidate.id === knownId);
            return Boolean(known && known.repeatOf === item.id);
          });
          if (
            (item.seriesId && item.seriesId === options.seriesId) ||
            (item.repeatOf && ids.has(item.repeatOf)) ||
            parentOfKnown
          ) {
            ids.add(item.id);
            changed = true;
          }
        }
      }
      selected = selected.filter((item) => ids.has(item.id));
    }
  }

  const prepared = selected.map((experiment, index) => {
    const rawAttempt = Number(experiment.attemptNumber);
    const attemptNumber =
      Number.isFinite(rawAttempt) && Math.round(rawAttempt) === rawAttempt && rawAttempt >= 1
        ? rawAttempt
        : index + 1;
    return { experiment, attemptNumber };
  });
  prepared.sort(
    (a, b) =>
      a.attemptNumber - b.attemptNumber ||
      String(a.experiment.startDate || '').localeCompare(String(b.experiment.startDate || '')) ||
      String(a.experiment.createdAt || '').localeCompare(String(b.experiment.createdAt || '')) ||
      a.experiment.id.localeCompare(b.experiment.id),
  );

  const attempts: SeriesAttemptSummary[] = prepared.map(({ experiment, attemptNumber }) => {
    const stats = computeExperimentStats(experiment, {
      today,
      now,
      minPairs: options.minPairs,
      minGroup: options.minGroup,
    });
    const interventionPhase = stats.phases.find((phase) => phase.role === 'intervention');
    const interventionDays = interventionPhase
      ? daysBetweenKeys(interventionPhase.startDate, interventionPhase.endDate) + 1
      : 0;
    return {
      id: experiment.id,
      title: experiment.title,
      status: experiment.status,
      attemptNumber,
      startDate: experiment.startDate,
      endDate: experiment.endDate,
      durationDays: stats.durationDays,
      design: stats.design,
      ...(experiment.repeatOf ? { repeatOf: experiment.repeatOf } : {}),
      ...(experiment.changeNote ? { changeNote: experiment.changeNote } : {}),
      ...(experiment.linkedCycleId ? { linkedCycleId: experiment.linkedCycleId } : {}),
      outcomeName: stats.outcome.name,
      outcomeUnit: stats.outcome.unit,
      outcomeN: stats.outcome.n,
      outcomeMean: stats.outcome.overall?.mean ?? null,
      outcomeBaselineMean: stats.outcome.baseline?.mean ?? null,
      outcomeCurrentMean: stats.outcome.current?.mean ?? null,
      changeAbs: stats.outcome.changeAbs,
      changePercent: stats.outcome.changePercent,
      interventionDays,
      confoundersCount: stats.confounders.totalMarks,
      confoundersDays: stats.confounders.days,
      confounders: stats.confounders.items.map((item) => ({
        id: item.id,
        label: item.label,
        days: item.days,
      })),
      insufficientData: stats.insufficientData,
    };
  });

  const deltas: SeriesAttemptDelta[] = [];
  const protocolChanges: SeriesProtocolChange[] = [];
  for (let i = 1; i < prepared.length; i += 1) {
    const previous = prepared[i - 1];
    const current = prepared[i];
    const prev = attempts[i - 1];
    const cur = attempts[i];
    const fields = protocolFieldDiff(previous.experiment, current.experiment);
    const changeNote = cur.changeNote?.trim() || '';
    const protocolChanged = fields.length > 0 || Boolean(changeNote);
    deltas.push({
      fromId: prev.id,
      toId: cur.id,
      fromAttemptNumber: prev.attemptNumber,
      toAttemptNumber: cur.attemptNumber,
      outcomeMeanDelta:
        prev.outcomeMean !== null && cur.outcomeMean !== null
          ? roundNumber(cur.outcomeMean - prev.outcomeMean, 2)
          : null,
      outcomeNDelta: cur.outcomeN - prev.outcomeN,
      durationDaysDelta: cur.durationDays - prev.durationDays,
      interventionDaysDelta: cur.interventionDays - prev.interventionDays,
      changeAbsDelta:
        prev.changeAbs !== null && cur.changeAbs !== null
          ? roundNumber(cur.changeAbs - prev.changeAbs, 2)
          : null,
      protocolChanged,
    });
    if (protocolChanged) {
      const parts: string[] = [];
      if (fields.length) parts.push(`изменились: ${fields.join(', ')}`);
      if (changeNote) parts.push(`комментарий: ${changeNote}`);
      protocolChanges.push({
        fromId: prev.id,
        toId: cur.id,
        fromAttemptNumber: prev.attemptNumber,
        toAttemptNumber: cur.attemptNumber,
        fields,
        ...(changeNote ? { changeNote } : {}),
        summary: `Попытка ${cur.attemptNumber} против ${prev.attemptNumber}: ${parts.join('; ')}.`,
      });
    }
  }

  const hypotheses: string[] = [];
  const warnings: string[] = [];
  if (attempts.length < 2) {
    warnings.push('Для сравнения попыток нужно минимум две попытки серии.');
  }
  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    if (attempt.insufficientData) {
      warnings.push(
        `Попытка ${attempt.attemptNumber}: данных пока мало (${attempt.outcomeN} замеров результата).`,
      );
    }
  }
  for (const delta of deltas) {
    const to = attempts.find((item) => item.id === delta.toId);
    const unit = to?.outcomeUnit || '';
    if (delta.outcomeMeanDelta !== null) {
      if (Math.abs(delta.outcomeMeanDelta) >= 0.01) {
        hypotheses.push(
          `Попытка ${delta.toAttemptNumber}: среднее результата изменилось на ${delta.outcomeMeanDelta > 0 ? '+' : ''}${fmt(delta.outcomeMeanDelta)} ${unit} относительно попытки ${delta.fromAttemptNumber}. Это может быть связано с вмешательством, адаптацией, изменением протокола или контекстом — это гипотеза для проверки, а не вывод.`,
        );
      } else {
        hypotheses.push(
          `Попытка ${delta.toAttemptNumber}: среднее результата почти не отличается от попытки ${delta.fromAttemptNumber}. Проверьте, хватает ли чувствительности показателя и не мешают ли исказители.`,
        );
      }
    }
  }
  for (const change of protocolChanges) {
    hypotheses.push(
      `${change.summary} Учитывайте изменение протокола при сравнении: различия могут объясняться не только самим вмешательством.`,
    );
  }
  for (const attempt of attempts) {
    if (attempt.confoundersDays > 0) {
      hypotheses.push(
        `Попытка ${attempt.attemptNumber}: отмечены исказители (${attempt.confounders
          .map((item) => `${item.label} — ${item.days} дн.`)
          .join(', ')}). Сравните вывод с расчётом без явных исказителей.`,
      );
    }
  }
  const cycleIds = new Set(attempts.map((item) => item.linkedCycleId || ''));
  if (attempts.length >= 2 && (cycleIds.size > 1 || cycleIds.has(''))) {
    hypotheses.push(
      'Попытки привязаны к разным циклам тренировок или частично без цикла — учитывайте контекст нагрузки и периода.',
    );
  }
  const unchangedProtocol =
    attempts.length >= 2 &&
    deltas.length > 0 &&
    deltas.every((delta) => !delta.protocolChanged) &&
    protocolChanges.length === 0;
  if (unchangedProtocol) {
    hypotheses.push(
      'Протокол между попытками не менялся: различия могут отражать адаптацию, сезонность или накопление тренированности. Это гипотеза, а не установленная причина.',
    );
  }
  if (attempts.length >= 2 && hypotheses.length === 0) {
    hypotheses.push(
      'Сравните средние и число замеров между попытками: для содержательного вывода может не хватать данных.',
    );
  }

  const first = prepared[0]?.experiment;
  const seriesTitle =
    first?.seriesTitle ||
    prepared.find((item) => item.experiment.seriesTitle)?.experiment.seriesTitle ||
    first?.title ||
    'Серия попыток';
  const seriesId =
    options.seriesId ||
    prepared.find((item) => item.experiment.seriesId)?.experiment.seriesId ||
    first?.id ||
    '';
  const insufficient =
    attempts.length < 2 || attempts.every((attempt) => attempt.insufficientData);

  return {
    seriesId,
    seriesTitle,
    attempts,
    deltas,
    protocolChanges,
    hypotheses,
    warnings,
    insufficient,
    disclaimer: EXPERIMENT_AI_DISCLAIMER,
  };
}

/** Компактный бриф сравнения попыток для ИИ. */
export function describeSeriesForAi(comparison: SeriesComparison): string {
  const fmt = (value: number | null | undefined): string =>
    value === null || value === undefined || !Number.isFinite(value) ? '—' : String(value).replace('.', ',');
  const lines = [
    `серия="${comparison.seriesTitle}" (${comparison.seriesId}), попыток=${comparison.attempts.length}, данных пока мало=${comparison.insufficient ? 'да' : 'нет'}`,
    ...comparison.attempts.map(
      (attempt) =>
        `попытка ${attempt.attemptNumber} (${attempt.id}): "${attempt.title}", статус=${attempt.status}, период ${attempt.startDate}..${attempt.endDate} (${attempt.durationDays} дн., фаза вмешательства ${attempt.interventionDays} дн.), дизайн=${attempt.design}, n=${attempt.outcomeN}, среднее=${fmt(attempt.outcomeMean)} ${attempt.outcomeUnit}, изменение=${fmt(attempt.changeAbs)} (${fmt(attempt.changePercent)}%), исказителей=${attempt.confoundersCount} (дней=${attempt.confoundersDays}), данных пока мало=${attempt.insufficientData ? 'да' : 'нет'}${attempt.changeNote ? `, комментарий к протоколу: ${attempt.changeNote}` : ''}${attempt.linkedCycleId ? `, цикл=${attempt.linkedCycleId}` : ''}`,
    ),
    ...comparison.deltas.map(
      (delta) =>
        `разница ${delta.fromAttemptNumber}→${delta.toAttemptNumber}: среднее=${fmt(delta.outcomeMeanDelta)}, n=${delta.outcomeNDelta >= 0 ? '+' : ''}${delta.outcomeNDelta}, длительность=${delta.durationDaysDelta >= 0 ? '+' : ''}${delta.durationDaysDelta} дн., фаза B=${delta.interventionDaysDelta >= 0 ? '+' : ''}${delta.interventionDaysDelta} дн., протокол менялся=${delta.protocolChanged ? 'да' : 'нет'}`,
    ),
    ...comparison.protocolChanges.map((change) => `изменение протокола: ${change.summary}`),
    `гипотезы-вопросы: ${comparison.hypotheses.join(' | ') || 'нет'}`,
    `предупреждения: ${comparison.warnings.join(' ') || 'нет'}`,
  ];
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* Слияние и экспорт                                                   */
/* ------------------------------------------------------------------ */

export interface LabMergeResult<T> {
  items: T[];
  /** Локальные записи, которых нет в облаке или которые новее облачных. */
  toPush: T[];
}

function itemTimestamp(item: any): number {
  // Для выбора свежей версии важнее updatedAt: createdAt может быть позже
  // из-за миграции/часов, но не должен перекрывать реальное обновление.
  const updated = item?.updatedAt ? new Date(item.updatedAt).getTime() : NaN;
  if (Number.isFinite(updated) && updated > 0) return updated;
  const created = item?.createdAt ? new Date(item.createdAt).getTime() : NaN;
  return Number.isFinite(created) && created > 0 ? created : 0;
}

/** Объединяет локальный кэш и облако по id, выбирая более свежую версию. */
export function mergeLabCollections<T extends { id: string }>(
  localRaw: T[],
  cloudRaw: T[],
  normalize: (raw: any) => T | null,
): LabMergeResult<T> {
  const map = new Map<string, { item: T; source: 'local' | 'cloud' | 'both'; localTs: number; cloudTs: number }>();
  const cloudMap = new Map<string, T>();
  for (const raw of Array.isArray(cloudRaw) ? cloudRaw : []) {
    const item = normalize(raw);
    if (item) cloudMap.set(item.id, item);
  }
  for (const raw of Array.isArray(localRaw) ? localRaw : []) {
    const item = normalize(raw);
    if (!item) continue;
    const cloud = cloudMap.get(item.id);
    if (!cloud) {
      map.set(item.id, { item, source: 'local', localTs: itemTimestamp(item), cloudTs: 0 });
      continue;
    }
    const localTs = itemTimestamp(item);
    const cloudTs = itemTimestamp(cloud);
    const localWins = localTs > cloudTs;
    map.set(item.id, {
      item: localWins ? item : cloud,
      source: 'both',
      localTs,
      cloudTs,
    });
  }
  for (const [id, cloud] of cloudMap.entries()) {
    if (map.has(id)) continue;
    map.set(id, { item: cloud, source: 'cloud', localTs: 0, cloudTs: itemTimestamp(cloud) });
  }
  const entries = Array.from(map.values());
  const items = entries
    .map((entry) => entry.item)
    .sort((a, b) => itemTimestamp(b) - itemTimestamp(a) || a.id.localeCompare(b.id));
  const toPush = entries
    .filter((entry) => entry.source === 'local' || (entry.source === 'both' && entry.localTs > entry.cloudTs))
    .map((entry) => entry.item);
  return { items, toPush };
}

function csvEscape(value: unknown): string {
  const text = String(value ?? '').replace(/\r?\n/g, ' ');
  return /[",;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV по дням: дата, фаза, результат, факторы, исказители, заметка. */
export function experimentToCsv(experiment: Experiment): string {
  const phases = experimentPhases(experiment);
  const factors = experiment.independentMetrics || [];
  const outcome = experiment.dependentMetric;
  const header = [
    'date',
    'phase',
    `outcome:${outcome.name}${outcome.unit ? ` (${outcome.unit})` : ''}`,
    ...factors.map((metric) => `factor:${metric.name}${metric.unit ? ` (${metric.unit})` : ''}`),
    'confounders',
    'notes',
  ];
  const rows = [header.map(csvEscape).join(';')];
  const dates = new Set<string>([
    ...Object.keys(experiment.dailyLogs || {}),
    ...experimentDays(experiment),
  ]);
  for (const date of Array.from(dates).sort()) {
    const log = experiment.dailyLogs?.[date];
    if (!log && !experimentDays(experiment).includes(date)) continue;
    const phase = phaseForDate(phases, date);
    const outcomeValue = log ? coerceMetricValue(outcome, log.dependentValue) : null;
    const factorValues = factors.map((metric) => {
      const coerced = log ? coerceMetricValue(metric, metricRawValue(log, metric)) : null;
      if (coerced === null) return '';
      if (typeof coerced === 'boolean') return coerced ? 'да' : 'нет';
      return coerced;
    });
    rows.push(
      [
        date,
        phase?.label || '',
        outcomeValue === null ? '' : typeof outcomeValue === 'boolean' ? (outcomeValue ? 'да' : 'нет') : outcomeValue,
        ...factorValues,
        normalizeConfounders(log?.confounders).join(','),
        log?.notes || '',
      ]
        .map(csvEscape)
        .join(';'),
    );
  }
  return rows.join('\n');
}

export interface ExperimentExportSeriesOptions {
  attempts?: Experiment[];
  today?: string;
  now?: Date;
}

export function experimentExportBundle(
  experiment: Experiment,
  stats: ExperimentStats,
  seriesInput?: Experiment[] | ExperimentExportSeriesOptions,
) {
  const attempts = Array.isArray(seriesInput)
    ? seriesInput
    : Array.isArray(seriesInput?.attempts)
      ? seriesInput.attempts
      : [];
  const today = Array.isArray(seriesInput) ? undefined : seriesInput?.today;
  const now = Array.isArray(seriesInput) ? undefined : seriesInput?.now;
  const series =
    attempts.length > 1 || (attempts.length === 1 && (attempts[0].seriesId || attempts[0].repeatOf))
      ? computeSeriesComparison(attempts, { seriesId: experiment.seriesId, today, now })
      : undefined;
  return {
    exportedAt: new Date().toISOString(),
    format: 'getfit-lab-experiment-v1',
    experiment,
    stats,
    confounders: stats.confounders,
    sensitivity: stats.sensitivity,
    ...(series ? { series } : {}),
    disclaimer: EXPERIMENT_AI_DISCLAIMER,
  };
}

/* ------------------------------------------------------------------ */
/* Шаблоны старта (все с реальными источниками приложения)              */
/* ------------------------------------------------------------------ */

export interface ExperimentTemplate {
  id: string;
  title: string;
  hypothesis: string;
  design: ExperimentDesign;
  durationDays: number;
  baselineDays?: number;
  expectedEffect: string;
  dependentMetric: ExperimentMetric;
  independentMetrics: ExperimentMetric[];
  tags: string[];
  /** Категория темы для группировки в мастере. */
  category?: string;
  /** Предлагаемое название серии при повторе. */
  suggestedSeriesTitle?: string;
  /** Профиль сроков и дизайна из labGuide (для подсказок в мастере). */
  protocolProfileId?: string;
}

export const EXPERIMENT_TEMPLATES: ExperimentTemplate[] = [
  {
    id: 'tpl_sleep_bench',
    title: 'Сон 7,5+ ч → жим лёжа (1ПМ)',
    hypothesis: 'Если спать не меньше 7,5 часов, расчётный 1ПМ в жиме лёжа будет выше, чем в недосып.',
    design: 'continuous',
    durationDays: 28,
    protocolProfileId: 'sleep_strength',
    expectedEffect: 'Рост 1ПМ в дни хорошего сна',
    dependentMetric: {
      id: 'em_out_bench_1rm',
      name: 'Жим лёжа · 1ПМ',
      unit: 'кг',
      type: 'performance',
      valueType: 'number',
      source: { kind: 'app', sourceId: 'exercise.one_rep_max', exercise: 'Жим лёжа' },
    },
    independentMetrics: [
      {
        id: 'em_f_sleep_duration',
        name: 'Сон',
        unit: 'ч',
        type: 'sleep',
        valueType: 'number',
        source: { kind: 'app', sourceId: 'sleep.duration' },
      },
    ],
    tags: ['сон', 'сила'],
  },
  {
    id: 'tpl_creatine_volume',
    title: 'Креатин 5 г → объём тренировок',
    hypothesis: 'Если принимать креатин 5 г каждый день, общий тоннаж за тренировку вырастет.',
    design: 'ab',
    durationDays: 42,
    baselineDays: 7,
    protocolProfileId: 'creatine',
    expectedEffect: 'Рост тоннажа к фазе B',
    dependentMetric: {
      id: 'em_out_workout_tonnage',
      name: 'Тоннаж за тренировку',
      unit: 'кг',
      type: 'volume',
      valueType: 'number',
      source: { kind: 'app', sourceId: 'workout.tonnage' },
    },
    independentMetrics: [
      {
        id: 'em_f_creatine',
        name: 'Креатин 5 г',
        unit: 'да/нет',
        type: 'supplement',
        valueType: 'boolean',
        source: { kind: 'manual' },
      },
    ],
    tags: ['добавки', 'объём'],
  },
  {
    id: 'tpl_protein_sleep',
    title: 'Белок 1,8 г/кг → качество сна',
    hypothesis: 'Если добрать белок до 1,8 г на кг веса, субъективное качество сна улучшится.',
    design: 'aba',
    durationDays: 28,
    baselineDays: 7,
    protocolProfileId: 'nutrition_body',
    expectedEffect: 'Рост оценки сна в фазе B',
    dependentMetric: {
      id: 'em_out_sleep_quality',
      name: 'Качество сна',
      unit: 'баллы (1–10)',
      type: 'recovery',
      valueType: 'scale',
      source: { kind: 'app', sourceId: 'sleep.quality' },
    },
    independentMetrics: [
      {
        id: 'em_f_protein',
        name: 'Белок',
        unit: 'г',
        type: 'nutrition',
        valueType: 'number',
        source: { kind: 'app', sourceId: 'nutrition.protein' },
      },
    ],
    tags: ['питание', 'сон'],
  },
  {
    id: 'tpl_water_steps',
    title: 'Вода 2,5 л → шаги за день',
    hypothesis: 'В дни, когда выпиваю не меньше 2,5 л воды, прохожу больше шагов.',
    design: 'continuous',
    durationDays: 21,
    protocolProfileId: 'daily_activity',
    expectedEffect: 'Больше шагов в дни с нормой воды',
    dependentMetric: {
      id: 'em_out_steps',
      name: 'Шаги за день',
      unit: 'шагов',
      type: 'physical',
      valueType: 'number',
      source: { kind: 'app', sourceId: 'steps.count' },
    },
    independentMetrics: [
      {
        id: 'em_f_water',
        name: 'Вода',
        unit: 'л',
        type: 'hydration',
        valueType: 'number',
        source: { kind: 'app', sourceId: 'nutrition.water' },
      },
    ],
    tags: ['вода', 'активность'],
  },
  {
    id: 'tpl_sauna_recovery',
    title: 'Сауна или хамам → сон и восстановление',
    hypothesis: 'Если посещать сауну или хамам, качество сна и утреннее восстановление могут измениться — проверяем на своих данных.',
    design: 'continuous',
    durationDays: 28,
    protocolProfileId: 'sauna_recovery',
    expectedEffect: 'Изменение качества сна и самочувствия в дни после процедуры',
    dependentMetric: {
      id: 'em_out_sleep_quality_sauna',
      name: 'Качество сна',
      unit: 'баллы (1–10)',
      type: 'sleep',
      valueType: 'scale',
      source: { kind: 'app', sourceId: 'sleep.quality' },
    },
    independentMetrics: [
      {
        id: 'em_f_sauna',
        name: 'Сауна или хамам',
        unit: 'да/нет',
        type: 'recovery',
        valueType: 'boolean',
        source: { kind: 'manual' },
      },
      {
        id: 'em_f_water_sauna',
        name: 'Вода',
        unit: 'л',
        type: 'hydration',
        valueType: 'number',
        source: { kind: 'app', sourceId: 'nutrition.water' },
      },
    ],
    tags: ['восстановление', 'сон', 'сауна'],
    category: 'recovery',
    suggestedSeriesTitle: 'Сауна или хамам → сон и восстановление',
  },
  {
    id: 'tpl_training_cycle',
    title: 'Цикл тренировок → сила и восстановление',
    hypothesis: 'В течение тренировочного цикла сон, питание и самочувствие могут быть связаны с прогрессом силы — проверяем без предположений о причине.',
    design: 'continuous',
    durationDays: 28,
    protocolProfileId: 'training_cycle',
    expectedEffect: 'Динамика силы в базовом упражнении и восстановления по дням цикла',
    dependentMetric: {
      id: 'em_out_cycle_bench',
      name: 'Жим лёжа · 1ПМ',
      unit: 'кг',
      type: 'performance',
      valueType: 'number',
      source: { kind: 'app', sourceId: 'exercise.one_rep_max', exercise: 'Жим лёжа' },
    },
    independentMetrics: [
      {
        id: 'em_f_cycle_sleep',
        name: 'Сон',
        unit: 'ч',
        type: 'sleep',
        valueType: 'number',
        source: { kind: 'app', sourceId: 'sleep.duration' },
      },
      {
        id: 'em_f_cycle_protein',
        name: 'Белок',
        unit: 'г',
        type: 'nutrition',
        valueType: 'number',
        source: { kind: 'app', sourceId: 'nutrition.protein' },
      },
      {
        id: 'em_f_cycle_water',
        name: 'Вода',
        unit: 'л',
        type: 'hydration',
        valueType: 'number',
        source: { kind: 'app', sourceId: 'nutrition.water' },
      },
      {
        id: 'em_f_cycle_wellbeing',
        name: 'Самочувствие',
        unit: 'баллы (1–10)',
        type: 'mental',
        valueType: 'scale',
        source: { kind: 'manual' },
      },
      {
        id: 'em_f_cycle_soreness',
        name: 'Крепатура',
        unit: 'баллы (1–10)',
        type: 'recovery',
        valueType: 'scale',
        source: { kind: 'manual' },
        lowerBetter: true,
      },
    ],
    tags: ['цикл', 'сила', 'восстановление'],
    category: 'cycle',
    suggestedSeriesTitle: 'Цикл тренировок → сила и восстановление',
  },
];

export function createExperimentFromTemplate(template: ExperimentTemplate, options: { today?: string; now?: Date } = {}): Experiment {
  const now = options.now || new Date();
  const today = isDayKey(options.today) ? String(options.today) : localDayKey(now);
  const endDate = addDaysToKey(today, template.durationDays - 1);
  const base: Experiment = {
    id: newLabId('exp'),
    title: template.title,
    hypothesis: template.hypothesis,
    startDate: today,
    endDate,
    durationDays: template.durationDays,
    design: template.design,
    baselineDays: template.baselineDays,
    dependentMetric: { ...template.dependentMetric, id: template.dependentMetric.id || undefined },
    independentMetrics: template.independentMetrics.map((metric) => ({ ...metric })),
    expectedEffect: template.expectedEffect,
    tags: [...template.tags],
    dailyLogs: {},
    status: 'active',
    reminders: { enabled: true, time: '20:00' },
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  if (template.suggestedSeriesTitle) {
    base.seriesTitle = template.suggestedSeriesTitle;
    base.attemptNumber = 1;
  }
  return normalizeExperiment(base, { today, now })!;
}

function metricFromIdeaSpec(
  spec: LabResearchIdea['suggestedOutcome'],
  role: 'outcome' | 'factor',
  index: number,
): ExperimentMetric | null {
  const source: ExperimentMetricSource = spec.sourceId
    ? {
        kind: 'app',
        sourceId: spec.sourceId,
        ...(spec.exercise ? { exercise: spec.exercise } : {}),
      }
    : { kind: 'manual' };
  const raw: any = {
    name: spec.name,
    unit: spec.unit,
    type: spec.type,
    valueType: spec.valueType,
    source,
  };
  if (spec.targetValue !== undefined) raw.targetValue = spec.targetValue;
  if (spec.lowerBetter !== undefined) raw.lowerBetter = spec.lowerBetter;
  return normalizeExperimentMetric(raw, index, role);
}

export interface CreateExperimentFromIdeaOptions {
  today?: string;
  now?: Date;
  linkedCycleId?: string;
  prefill?: {
    title?: string;
    startDate?: string;
    durationDays?: number;
    design?: ExperimentDesign;
    baselineDays?: number;
    hypothesis?: string;
    expectedEffect?: string;
    notes?: string;
    tags?: string[];
    seriesTitle?: string;
  };
}

/** Создаёт черновик/активное исследование из карточки каталога тем. */
export function createExperimentFromIdea(
  idea: LabResearchIdea,
  options: CreateExperimentFromIdeaOptions = {},
): Experiment | null {
  if (!idea || typeof idea !== 'object') return null;
  const now = options.now || new Date();
  const today = isDayKey(options.today) ? String(options.today) : localDayKey(now);
  const prefill = options.prefill || {};
  const startDate = isDayKey(prefill.startDate) ? String(prefill.startDate) : today;
  const durationDays = Number.isFinite(Number(prefill.durationDays))
    ? clampNumber(Math.round(Number(prefill.durationDays)), 1, 365)
    : clampNumber(Math.round(Number(idea.durationDays) || 21), 1, 365);
  const design: ExperimentDesign = prefill.design && EXPERIMENT_DESIGNS.includes(prefill.design)
    ? prefill.design
    : idea.suggestedDesign;
  const dependentMetric = metricFromIdeaSpec(idea.suggestedOutcome, 'outcome', 0);
  if (!dependentMetric) return null;
  const independentMetrics = (idea.suggestedFactors || [])
    .map((spec, index) => metricFromIdeaSpec(spec, 'factor', index))
    .filter((metric): metric is ExperimentMetric => Boolean(metric))
    .slice(0, 10);
  const nowIso = now.toISOString();
  const base: any = {
    id: newLabId('exp'),
    title: cleanText(prefill.title, 140) || idea.title,
    hypothesis: cleanMultiline(prefill.hypothesis, 800) || cleanMultiline(idea.summary, 800),
    startDate,
    endDate: addDaysToKey(startDate, durationDays - 1),
    durationDays,
    design,
    ...(prefill.baselineDays !== undefined ? { baselineDays: prefill.baselineDays } : idea.baselineDays !== undefined ? { baselineDays: idea.baselineDays } : {}),
    dependentMetric,
    independentMetrics,
    expectedEffect: cleanText(prefill.expectedEffect, 300) || cleanText(idea.whatToMeasure, 300),
    tags: prefill.tags || idea.keywords.slice(0, 4),
    ...(prefill.notes ? { notes: prefill.notes } : {}),
    ...(prefill.seriesTitle ? { seriesTitle: prefill.seriesTitle, attemptNumber: 1 } : {}),
    ...(options.linkedCycleId ? { linkedCycleId: options.linkedCycleId } : {}),
    dailyLogs: {},
    status: 'active',
    reminders: { enabled: true, time: '20:00' },
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return normalizeExperiment(base, { today, now });
}

export { DAY_MS };
