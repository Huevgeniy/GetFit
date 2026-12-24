/**
 * ИИ-исследователь Лаборатории.
 *
 * Модель не пишет в данные напрямую: она возвращает строгий JSON с действиями.
 * Клиент показывает предпросмотр, пользователь подтверждает — только тогда
 * действия применяются. Всё, что можно проверить детерминированно (id, даты,
 * значения, источники), проверяется здесь ещё до предпросмотра.
 */
import type {
  CustomMetric,
  Experiment,
  ExperimentDesign,
  ExperimentMetric,
  ExperimentMetricValueType,
  ExperimentReminderSettings,
} from '../types';
import {
  EXPERIMENT_DESIGNS,
  EXPERIMENT_STATUSES,
  addDaysToKey,
  coerceMetricValue,
  daysBetweenKeys,
  inferMetricValueType,
  isDayKey,
  newLabId,
  normalizeCustomMetric,
  normalizeExperiment,
  normalizeExperimentMetric,
  roundNumber,
} from './labModel';
import { LAB_CONFOUNDERS, confounderLabel, normalizeConfounders } from './labCatalog';
import { LAB_AI_PROTOCOL_GUIDANCE } from './labGuide';
import { isKnownLabSourceId } from './labSources';
import { localDayKey } from './date';

export type LabAiActionType =
  | 'create_experiment'
  | 'update_experiment'
  | 'log_checkin'
  | 'create_metric'
  | 'analyze_experiment'
  | 'ask_clarification'
  | 'advice';

export interface LabAiMetricDraft {
  name: string;
  unit?: string;
  valueType?: ExperimentMetricValueType;
  type?: string;
  sourceId?: string;
  exercise?: string;
  variantId?: string;
  bodyKey?: string;
  customMetricId?: string;
  labMetricId?: string;
  lowerBetter?: boolean;
  required?: boolean;
  targetValue?: number | string;
  /** Цель на кг веса (например, белок 1.6 г/кг). */
  targetPerKg?: number;
}

export interface LabAiExperimentDraft {
  title: string;
  hypothesis?: string;
  design?: ExperimentDesign;
  startDate?: string;
  endDate?: string;
  durationDays?: number;
  baselineDays?: number;
  expectedEffect?: string;
  tags?: string[];
  notes?: string;
  /** Для create разрешены только черновик и активный эксперимент. */
  status?: 'draft' | 'active';
  dependentMetric: LabAiMetricDraft;
  /** Дополнительные результаты: другие упражнения, показатели InBody и т.п. */
  additionalMetrics?: LabAiMetricDraft[];
  independentMetrics?: LabAiMetricDraft[];
  /** Окно сравнения до старта (дней), например месяц поддержания до цикла. */
  comparisonDays?: number;
  reminders?: {
    enabled?: boolean;
    time?: string;
    schedule?: 'daily' | 'weekdays' | 'interval';
    weekdays?: number[];
    intervalDays?: number;
  };
  /** Пакет исследований, серия/повтор и связь с циклом. */
  bundleId?: string;
  bundleTitle?: string;
  seriesId?: string;
  seriesTitle?: string;
  repeatOf?: string;
  attemptNumber?: number;
  changeNote?: string;
  linkedCycleId?: string;
}

export interface LabAiExperimentPatch {
  title?: string;
  hypothesis?: string;
  design?: ExperimentDesign;
  startDate?: string;
  endDate?: string;
  durationDays?: number;
  baselineDays?: number;
  expectedEffect?: string;
  tags?: string[];
  notes?: string;
  status?: 'draft' | 'active' | 'paused' | 'completed';
  dependentMetric?: ExperimentMetric;
  independentMetrics?: ExperimentMetric[];
  additionalMetrics?: ExperimentMetric[];
  comparisonDays?: number;
  reminders?: ExperimentReminderSettings;
}

export interface LabAiCreateExperimentAction {
  id: string;
  type: 'create_experiment';
  experiment: LabAiExperimentDraft;
  rationale?: string;
}

export interface LabAiUpdateExperimentAction {
  id: string;
  type: 'update_experiment';
  experimentId: string;
  patch: LabAiExperimentPatch;
  rationale?: string;
}

export interface LabAiLogCheckinAction {
  id: string;
  type: 'log_checkin';
  experimentId: string;
  date?: string;
  dependentValue?: number | boolean | string;
  independentValues?: Record<string, number | boolean | string>;
  /** Дополнительные результаты: ключ — id или название из additionalMetrics. */
  outcomeValues?: Record<string, number | boolean | string>;
  notes?: string;
  /** Исказители дня (id из справочника). */
  confounders?: string[];
  rationale?: string;
}

export interface LabAiCreateMetricAction {
  id: string;
  type: 'create_metric';
  metric: {
    name: string;
    unit?: string;
    category?: string;
    trackingType?: 'number' | 'scale_1_10' | 'boolean';
    description?: string;
    isLowerBetter?: boolean;
    alsoInBodyProgress?: boolean;
  };
  rationale?: string;
}

export interface LabAiAnalyzeExperimentAction {
  id: string;
  type: 'analyze_experiment';
  experimentId: string;
  rationale?: string;
}

export interface LabAiClarificationAction {
  id: string;
  type: 'ask_clarification';
  question: string;
}

export interface LabAiAdviceAction {
  id: string;
  type: 'advice';
  text: string;
}

export type LabAiAction =
  | LabAiCreateExperimentAction
  | LabAiUpdateExperimentAction
  | LabAiLogCheckinAction
  | LabAiCreateMetricAction
  | LabAiAnalyzeExperimentAction
  | LabAiClarificationAction
  | LabAiAdviceAction;

export interface LabAiResponse {
  reply: string;
  actions: LabAiAction[];
  aiProvider?: string;
  today?: string;
  disclaimer?: string;
}

export interface LabAiContext {
  experiments?: Experiment[];
  customMetrics?: CustomMetric[];
  today?: string;
  now?: Date;
}

export const LAB_AI_DISCLAIMER =
  'ИИ только помогает оформить наблюдение. Цифры берутся из ваших данных, а корреляция не доказывает причинность.';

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

function cleanId(value: unknown, max = 80): string {
  const text = String(value ?? '').trim();
  return /^[A-Za-z0-9_.:-]+$/.test(text) && text.length <= max ? text : '';
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const SOURCE_IDS = new Set([
  'sleep.duration',
  'sleep.quality',
  'steps.count',
  'nutrition.calories',
  'nutrition.protein',
  'nutrition.fat',
  'nutrition.carbs',
  'nutrition.fiber',
  'nutrition.water',
  'workout.count',
  'workout.tonnage',
  'workout.duration',
  'workout.rpe',
  'workout.sets',
  'exercise.one_rep_max',
  'exercise.max_weight',
  'exercise.reps',
  'exercise.tonnage',
  'performance.time',
  'performance.distance',
  'performance.pace',
  'performance.rounds',
  'body.metric',
  'custom.metric',
]);

function sourceFromDraft(raw: LabAiMetricDraft): any {
  // Повторная санитизация уже нормализованного действия (сервер → клиент):
  // источник может лежать вложенным объектом `source`, а поля — в плоском виде.
  const nested =
    raw && typeof (raw as any).source === 'object' && (raw as any).source
      ? (raw as any).source
      : null;
  if (nested && nested.kind && nested.kind !== 'app') return { kind: 'manual' };
  const candidate: any = nested && nested.kind === 'app' ? nested : raw || {};
  const sourceId = cleanText(candidate.sourceId, 60);
  if (!sourceId) return { kind: 'manual' };
  if (!SOURCE_IDS.has(sourceId) || !isKnownLabSourceId(sourceId)) return { kind: 'manual' };
  if (sourceId.startsWith('exercise.') && !cleanText(candidate.exercise, 80) && !cleanId(candidate.variantId)) {
    return { kind: 'manual' };
  }
  if (sourceId.startsWith('performance.') && !cleanId(candidate.variantId)) return { kind: 'manual' };
  if (sourceId === 'body.metric' && !cleanText(candidate.bodyKey, 100) && !cleanId(candidate.customMetricId)) {
    return { kind: 'manual' };
  }
  if (sourceId === 'custom.metric' && !cleanId(candidate.labMetricId)) return { kind: 'manual' };
  return {
    kind: 'app',
    sourceId,
    ...(cleanText(candidate.exercise, 80) ? { exercise: cleanText(candidate.exercise, 80) } : {}),
    ...(cleanId(candidate.variantId) ? { variantId: cleanId(candidate.variantId) } : {}),
    ...(cleanId(candidate.performanceMetric, 60)
      ? { performanceMetric: cleanId(candidate.performanceMetric, 60) }
      : {}),
    ...(cleanText(candidate.bodyKey, 100) ? { bodyKey: cleanText(candidate.bodyKey, 100) } : {}),
    ...(cleanId(candidate.customMetricId) ? { customMetricId: cleanId(candidate.customMetricId) } : {}),
    ...(cleanId(candidate.labMetricId) ? { labMetricId: cleanId(candidate.labMetricId) } : {}),
  };
}

function metricDraftToRaw(raw: LabAiMetricDraft, role: 'outcome' | 'factor', index: number): any {
  const name = cleanText(raw?.name, 80);
  if (!name) return null;
  return {
    id: newLabId(role === 'outcome' ? 'em_out' : 'em_f'),
    name,
    unit: cleanText(raw.unit, 24),
    valueType: raw.valueType,
    type: cleanText(raw.type, 32),
    source: sourceFromDraft(raw),
    targetValue: raw.targetValue,
    targetPerKg: raw.targetPerKg,
    required: raw.required,
    lowerBetter: raw.lowerBetter,
    __index: index,
  };
}

function sanitizeReminders(raw: any): { enabled: boolean; time: string; schedule?: 'daily' | 'weekdays' | 'interval'; weekdays?: number[]; intervalDays?: number } {
  const source = raw && typeof raw === 'object' ? raw : {};
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(source.time || '')) ? String(source.time) : '20:00';
  const schedule = ['daily', 'weekdays', 'interval'].includes(String(source.schedule))
    ? (String(source.schedule) as 'daily' | 'weekdays' | 'interval')
    : 'daily';
  const weekdayList: number[] = (Array.isArray(source.weekdays) ? source.weekdays : [])
    .map((day: any) => Math.round(Number(day)))
    .filter((day: number) => Number.isFinite(day) && day >= 1 && day <= 7);
  const weekdays = Array.from(new Set<number>(weekdayList)).sort((a, b) => a - b);
  const intervalRaw = Math.round(Number(source.intervalDays));
  const intervalDays = Number.isFinite(intervalRaw) && intervalRaw >= 1 && intervalRaw <= 30 ? intervalRaw : 2;
  return {
    enabled: source.enabled !== false,
    time,
    ...(schedule !== 'daily' ? { schedule } : {}),
    ...(schedule === 'weekdays' && weekdays.length ? { weekdays } : {}),
    ...(schedule === 'interval' ? { intervalDays } : {}),
  };
}

function experimentDraftToExperiment(
  draft: LabAiExperimentDraft,
  context: LabAiContext,
): Experiment | null {
  if (!draft || typeof draft !== 'object') return null;
  const title = cleanText(draft.title, 140);
  const dependentRaw = metricDraftToRaw(draft.dependentMetric, 'outcome', 0);
  if (!title || !dependentRaw) return null;
  const today = context.today || localDayKey(context.now);
  const startDate = isDayKey(draft.startDate) ? String(draft.startDate) : today;
  const durationDays =
    Number.isFinite(Number(draft.durationDays)) && Number(draft.durationDays) > 0
      ? clampNumber(Math.round(Number(draft.durationDays)), 1, 365)
      : 21;
  const endDate = isDayKey(draft.endDate)
    ? String(draft.endDate)
    : addDaysToKey(startDate, durationDays - 1);
  const design: ExperimentDesign = EXPERIMENT_DESIGNS.includes(draft.design as ExperimentDesign)
    ? (draft.design as ExperimentDesign)
    : 'continuous';
  const additionalMetrics: any[] = [];
  for (let i = 0; i < (draft.additionalMetrics || []).length && additionalMetrics.length < 5; i += 1) {
    const metric = metricDraftToRaw((draft.additionalMetrics || [])[i], 'outcome', i + 1);
    if (!metric) continue;
    if (String(metric.name).toLowerCase() === String(dependentRaw.name).toLowerCase()) continue;
    if (additionalMetrics.some((item) => String(item.name).toLowerCase() === String(metric.name).toLowerCase())) continue;
    additionalMetrics.push(metric);
  }
  const factors: any[] = [];
  for (let i = 0; i < (draft.independentMetrics || []).length && factors.length < 5; i += 1) {
    const metric = metricDraftToRaw((draft.independentMetrics || [])[i], 'factor', i);
    if (metric) factors.push(metric);
  }
  const rawComparison = Math.round(Number(draft.comparisonDays));
  const comparisonDays =
    Number.isFinite(rawComparison) && rawComparison > 0 ? clampNumber(rawComparison, 1, 90) : 0;
  const bundleId = cleanId(draft.bundleId);
  const bundleTitle = cleanText(draft.bundleTitle, 140);
  const seriesId = cleanId(draft.seriesId);
  const seriesTitle = cleanText(draft.seriesTitle, 140);
  const rawRepeatOf = cleanId(draft.repeatOf);
  const repeatOf = rawRepeatOf && (context.experiments || []).some((item) => item.id === rawRepeatOf)
    ? rawRepeatOf
    : '';
  const rawAttempt = Number(draft.attemptNumber);
  const attemptNumber =
    draft.attemptNumber !== undefined &&
    Number.isFinite(rawAttempt) &&
    Math.round(rawAttempt) === rawAttempt &&
    rawAttempt >= 1 &&
    rawAttempt <= 99
      ? rawAttempt
      : undefined;
  const changeNote = cleanMultiline(draft.changeNote, 400);
  const linkedCycleId = cleanId(draft.linkedCycleId);
  return normalizeExperiment(
    {
      id: newLabId('exp'),
      title,
      hypothesis: cleanMultiline(draft.hypothesis, 800),
      design,
      startDate,
      endDate,
      durationDays: Math.max(1, daysBetweenKeys(startDate, endDate) + 1),
      baselineDays: draft.baselineDays,
      expectedEffect: cleanText(draft.expectedEffect, 300),
      tags: Array.isArray(draft.tags) ? draft.tags.slice(0, 8) : [],
      notes: cleanMultiline(draft.notes, 2000),
      status: draft.status === 'active' ? 'active' : 'draft',
      dependentMetric: dependentRaw,
      ...(additionalMetrics.length ? { additionalMetrics } : {}),
      independentMetrics: factors,
      ...(comparisonDays > 0 ? { comparisonDays } : {}),
      ...(bundleId ? { bundleId } : {}),
      ...(bundleTitle ? { bundleTitle } : {}),
      ...(seriesId ? { seriesId } : {}),
      ...(seriesTitle ? { seriesTitle } : {}),
      ...(repeatOf ? { repeatOf } : {}),
      ...(attemptNumber !== undefined ? { attemptNumber } : {}),
      ...(changeNote ? { changeNote } : {}),
      ...(linkedCycleId ? { linkedCycleId } : {}),
      dailyLogs: {},
      reminders: sanitizeReminders(draft.reminders),
      createdAt: (context.now || new Date()).toISOString(),
      updatedAt: (context.now || new Date()).toISOString(),
    },
    { today, now: context.now },
  );
}

function sanitizeCreateExperiment(
  raw: any,
  context: LabAiContext,
): LabAiCreateExperimentAction | null {
  const experiment = experimentDraftToExperiment(raw?.experiment, context);
  if (!experiment) return null;
  return {
    id: cleanId(raw?.id) || newLabId('act'),
    type: 'create_experiment',
    experiment: {
      title: experiment.title,
      hypothesis: experiment.hypothesis,
      design: experiment.design,
      startDate: experiment.startDate,
      endDate: experiment.endDate,
      durationDays: experiment.durationDays,
      baselineDays: experiment.baselineDays,
      expectedEffect: experiment.expectedEffect,
      tags: experiment.tags,
      notes: experiment.notes,
      status: experiment.status === 'active' ? 'active' : 'draft',
      dependentMetric: experiment.dependentMetric,
      ...(experiment.additionalMetrics?.length
        ? { additionalMetrics: experiment.additionalMetrics }
        : {}),
      independentMetrics: experiment.independentMetrics,
      ...(experiment.comparisonDays ? { comparisonDays: experiment.comparisonDays } : {}),
      ...(experiment.reminders ? { reminders: experiment.reminders } : {}),
      ...(experiment.bundleId ? { bundleId: experiment.bundleId } : {}),
      ...(experiment.bundleTitle ? { bundleTitle: experiment.bundleTitle } : {}),
      ...(experiment.seriesId ? { seriesId: experiment.seriesId } : {}),
      ...(experiment.seriesTitle ? { seriesTitle: experiment.seriesTitle } : {}),
      ...(experiment.repeatOf ? { repeatOf: experiment.repeatOf } : {}),
      ...(experiment.attemptNumber !== undefined ? { attemptNumber: experiment.attemptNumber } : {}),
      ...(experiment.changeNote ? { changeNote: experiment.changeNote } : {}),
      ...(experiment.linkedCycleId ? { linkedCycleId: experiment.linkedCycleId } : {}),
    } as any,
    rationale: cleanText(raw?.rationale, 400) || undefined,
  };
}

function normalizePatchMetric(
  rawDraft: any,
  base: ExperimentMetric | undefined,
  role: 'outcome' | 'factor',
  index: number,
): ExperimentMetric | null {
  const draft =
    typeof rawDraft === 'string'
      ? { name: rawDraft }
      : rawDraft && typeof rawDraft === 'object'
        ? rawDraft
        : null;
  if (!draft || !cleanText(draft.name, 80)) return null;
  const has = (key: string) => draft[key] !== undefined;
  const merged: any = base ? { ...base, ...draft } : { ...draft };
  if (base) {
    const hasSourceObject = has('source') && draft.source && typeof draft.source === 'object';
    const hasFlatSource = [
      'sourceId',
      'exercise',
      'variantId',
      'bodyKey',
      'customMetricId',
      'labMetricId',
      'performanceMetric',
    ].some(has);
    if (!hasSourceObject) {
      // Если модель не уточнила источник, сохраняем прежний источник фактора.
      if (hasFlatSource) delete merged.source;
      else merged.source = base.source;
    }
  }
  const raw = metricDraftToRaw(merged, role, index);
  if (!raw) return null;
  if (base?.id) raw.id = base.id;
  return normalizeExperimentMetric(raw, index, role);
}

function metricListFromPatch(
  rawList: unknown,
  existing: ExperimentMetric[] | undefined,
  role: 'outcome' | 'factor',
  max: number,
): ExperimentMetric[] | null {
  if (!Array.isArray(rawList)) return null;
  const result: ExperimentMetric[] = [];
  const used = new Set<string>();
  for (let i = 0; i < rawList.length && result.length < max; i += 1) {
    const rawDraft = rawList[i];
    const name =
      typeof rawDraft === 'string'
        ? cleanText(rawDraft, 80).toLowerCase()
        : cleanText(rawDraft?.name, 80).toLowerCase();
    if (!name || used.has(name)) continue;
    const base = (existing || []).find((metric) => metric.name.toLowerCase() === name);
    const metric = normalizePatchMetric(rawDraft, base, role, i);
    if (!metric) continue;
    used.add(name);
    result.push(metric);
  }
  return result;
}

function sanitizeUpdateExperiment(
  raw: any,
  context: LabAiContext,
): LabAiUpdateExperimentAction | null {
  const experimentId = cleanId(raw?.experimentId);
  const experiment = (context.experiments || []).find((item) => item.id === experimentId);
  if (!experiment) return null;
  const source = raw?.patch && typeof raw.patch === 'object' ? raw.patch : {};
  const patch: LabAiExperimentPatch = {};
  const title = cleanText(source.title, 140);
  if (title) patch.title = title;
  const hypothesis = cleanMultiline(source.hypothesis, 800);
  if (hypothesis) patch.hypothesis = hypothesis;
  if (EXPERIMENT_DESIGNS.includes(source.design)) patch.design = source.design;
  if (isDayKey(source.startDate)) patch.startDate = source.startDate;
  if (isDayKey(source.endDate)) patch.endDate = source.endDate;
  if (Number.isFinite(Number(source.durationDays))) {
    patch.durationDays = clampNumber(Math.round(Number(source.durationDays)), 1, 365);
  }
  if (Number.isFinite(Number(source.baselineDays))) {
    patch.baselineDays = clampNumber(Math.round(Number(source.baselineDays)), 0, 365);
  }
  const expectedEffect = cleanText(source.expectedEffect, 300);
  if (expectedEffect) patch.expectedEffect = expectedEffect;
  if (Array.isArray(source.tags)) {
    const tagSet = new Set<string>();
    for (const tag of source.tags) {
      const clean = cleanText(tag, 24).toLowerCase();
      if (clean) tagSet.add(clean);
    }
    patch.tags = Array.from(tagSet).slice(0, 8);
  }
  const notes = cleanMultiline(source.notes, 2000);
  if (notes) patch.notes = notes;
  if (['draft', 'active', 'paused', 'completed'].includes(String(source.status))) {
    patch.status = source.status;
  }
  if (source.dependentMetric !== undefined) {
    const currentMetric = experiment.dependentMetric;
    const draftName =
      typeof source.dependentMetric === 'string'
        ? cleanText(source.dependentMetric, 80).toLowerCase()
        : cleanText(source.dependentMetric?.name, 80).toLowerCase();
    const base =
      currentMetric && draftName && currentMetric.name.toLowerCase() === draftName
        ? currentMetric
        : undefined;
    const metric = normalizePatchMetric(source.dependentMetric, base, 'outcome', 0);
    if (metric) patch.dependentMetric = metric;
  }
  if (source.independentMetrics !== undefined) {
    const metrics = metricListFromPatch(
      source.independentMetrics,
      experiment.independentMetrics,
      'factor',
      10,
    );
    if (metrics) patch.independentMetrics = metrics;
  }
  if (source.additionalMetrics !== undefined) {
    const metrics = metricListFromPatch(
      source.additionalMetrics,
      experiment.additionalMetrics,
      'outcome',
      6,
    );
    if (metrics) {
      const dependentName = (patch.dependentMetric || experiment.dependentMetric)?.name.toLowerCase();
      patch.additionalMetrics = metrics.filter(
        (metric) => metric.name.toLowerCase() !== dependentName,
      );
    }
  }
  if (
    source.comparisonDays !== undefined &&
    source.comparisonDays !== null &&
    source.comparisonDays !== '' &&
    Number.isFinite(Number(source.comparisonDays))
  ) {
    patch.comparisonDays = clampNumber(Math.round(Number(source.comparisonDays)), 0, 90);
  }
  if (source.reminders && typeof source.reminders === 'object') {
    patch.reminders = sanitizeReminders(source.reminders);
  }
  if (!Object.keys(patch).length) return null;
  // Даты не должны разваливать период: если патч ломает порядок, снимаем
  // только дату(ы) из патча; если других изменений не осталось — действие не нужно.
  if (patch.startDate || patch.endDate) {
    const start = patch.startDate || experiment.startDate;
    const end = patch.endDate || experiment.endDate;
    if (end < start) {
      delete patch.endDate;
      delete patch.startDate;
    }
  }
  if (!Object.keys(patch).length) return null;
  return {
    id: cleanId(raw?.id) || newLabId('act'),
    type: 'update_experiment',
    experimentId,
    patch,
    rationale: cleanText(raw?.rationale, 400) || undefined,
  };
}

function sanitizeLogCheckin(raw: any, context: LabAiContext): LabAiLogCheckinAction | null {
  const experimentId = cleanId(raw?.experimentId);
  const experiment = (context.experiments || []).find((item) => item.id === experimentId);
  if (!experiment) return null;
  const today = context.today || localDayKey(context.now);
  const date = isDayKey(raw?.date) ? String(raw.date) : today;
  if (date < experiment.startDate || date > experiment.endDate) return null;

  const independentValues: Record<string, number | boolean | string> = {};
  const rawValues = raw?.independentValues && typeof raw.independentValues === 'object'
    ? raw.independentValues
    : {};
  for (const metric of experiment.independentMetrics || []) {
    const keys = [metric.id, metric.name].filter(Boolean) as string[];
    const rawValue = keys.map((key) => rawValues[key]).find((value) => value !== undefined);
    if (rawValue === undefined) continue;
    const coerced = coerceMetricValue(metric, rawValue);
    if (coerced === null) continue;
    independentValues[metric.id || metric.name] = coerced;
  }
  let dependentValue: number | boolean | string | undefined;
  if (raw?.dependentValue !== undefined) {
    const coerced = coerceMetricValue(experiment.dependentMetric, raw.dependentValue);
    if (coerced !== null) dependentValue = coerced;
  }
  const outcomeValues: Record<string, number | boolean | string> = {};
  const rawOutcomes =
    raw?.outcomeValues && typeof raw.outcomeValues === 'object' ? raw.outcomeValues : {};
  for (const metric of experiment.additionalMetrics || []) {
    const keys = [metric.id, metric.name].filter(Boolean) as string[];
    const rawValue = keys.map((key) => rawOutcomes[key]).find((value) => value !== undefined);
    if (rawValue === undefined) continue;
    const coerced = coerceMetricValue(metric, rawValue);
    if (coerced === null) continue;
    outcomeValues[metric.id || metric.name] = coerced;
  }
  const notes = cleanMultiline(raw?.notes, 500);
  const confounders = normalizeConfounders(raw?.confounders);
  if (
    dependentValue === undefined &&
    !Object.keys(independentValues).length &&
    !Object.keys(outcomeValues).length &&
    !notes &&
    !confounders.length
  ) {
    return null;
  }
  return {
    id: cleanId(raw?.id) || newLabId('act'),
    type: 'log_checkin',
    experimentId,
    date,
    ...(dependentValue !== undefined ? { dependentValue } : {}),
    ...(Object.keys(independentValues).length ? { independentValues } : {}),
    ...(Object.keys(outcomeValues).length ? { outcomeValues } : {}),
    ...(notes ? { notes } : {}),
    ...(confounders.length ? { confounders } : {}),
    rationale: cleanText(raw?.rationale, 400) || undefined,
  };
}

function sanitizeCreateMetric(raw: any, context: LabAiContext): LabAiCreateMetricAction | null {
  const source = raw?.metric && typeof raw.metric === 'object' ? raw.metric : raw;
  const name = cleanText(source?.name, 80);
  if (!name) return null;
  const exists = (context.customMetrics || []).some(
    (metric) => metric.name.toLowerCase() === name.toLowerCase(),
  );
  if (exists) return null;
  const trackingType = ['number', 'scale_1_10', 'boolean'].includes(String(source?.trackingType))
    ? (source.trackingType as 'number' | 'scale_1_10' | 'boolean')
    : 'number';
  const metric = normalizeCustomMetric(
    {
      id: newLabId('cm'),
      name,
      unit: cleanText(source?.unit, 24),
      category: cleanText(source?.category, 32) || 'physical',
      trackingType,
      description: cleanMultiline(source?.description, 300),
      isLowerBetter: source?.isLowerBetter,
      alsoInBodyProgress: source?.alsoInBodyProgress,
      values: {},
      createdAt: (context.now || new Date()).toISOString(),
      updatedAt: (context.now || new Date()).toISOString(),
    },
    { now: context.now },
  );
  if (!metric) return null;
  return {
    id: cleanId(raw?.id) || newLabId('act'),
    type: 'create_metric',
    metric: {
      name: metric.name,
      unit: metric.unit,
      category: metric.category,
      trackingType: (metric.trackingType || 'number') as any,
      description: metric.description,
      isLowerBetter: metric.isLowerBetter,
      alsoInBodyProgress: metric.alsoInBodyProgress,
    },
    rationale: cleanText(raw?.rationale, 400) || undefined,
  };
}

/**
 * Проверяет действия ИИ по реальным данным пользователя.
 * Возвращает только то, что можно безопасно показать в предпросмотре.
 */
export function sanitizeLabAiActions(rawActions: any, context: LabAiContext = {}): LabAiAction[] {
  // Сначала отсеиваем невалидные/запрещённые действия, и только потом
  // ограничиваем итог восемью: иначе удаление или мусор в начале ответа
  // «съедали» бы лимит и валидные действия терялись.
  const list = Array.isArray(rawActions) ? rawActions.slice(0, 40) : [];
  const result: LabAiAction[] = [];
  for (const raw of list) {
    if (result.length >= 8) break;
    if (!raw || typeof raw !== 'object') continue;
    const type = String(raw.type || '');
    let action: LabAiAction | null = null;
    if (type === 'create_experiment') action = sanitizeCreateExperiment(raw, context);
    else if (type === 'update_experiment') action = sanitizeUpdateExperiment(raw, context);
    else if (type === 'log_checkin') action = sanitizeLogCheckin(raw, context);
    else if (type === 'create_metric') action = sanitizeCreateMetric(raw, context);
    else if (type === 'analyze_experiment') {
      const experimentId = cleanId(raw.experimentId);
      if ((context.experiments || []).some((item) => item.id === experimentId)) {
        action = {
          id: cleanId(raw.id) || newLabId('act'),
          type: 'analyze_experiment',
          experimentId,
          rationale: cleanText(raw.rationale, 400) || undefined,
        };
      }
    } else if (type === 'ask_clarification') {
      const question = cleanMultiline(raw.question, 600);
      if (question) {
        action = { id: cleanId(raw.id) || newLabId('act'), type: 'ask_clarification', question };
      }
    } else if (type === 'advice') {
      const text = cleanMultiline(raw.text, 1200);
      if (text) action = { id: cleanId(raw.id) || newLabId('act'), type: 'advice', text };
    }
    if (action) result.push(action);
  }
  return result;
}

/** Разбор ответа модели: строгий JSON, без «магии» и без применения действий. */
export function parseLabAiResponse(raw: string): { reply: string; actions: any[] } | null {
  if (!raw) return null;
  const text = String(raw).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
      parsed = JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const reply = cleanMultiline(parsed.reply || parsed.message || parsed.summary, 2000);
  const actions: any[] = Array.isArray(parsed.actions) ? parsed.actions : [];
  if (!reply && !actions.length) return null;
  return { reply, actions };
}

export interface LabAiActionPreview {
  title: string;
  lines: string[];
  changesData: boolean;
  tone: 'create' | 'update' | 'log' | 'metric' | 'analyze' | 'info';
}

function formatValue(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'да' : 'нет';
  if (typeof value === 'number') return String(roundNumber(value, 2)).replace('.', ',');
  return String(value ?? '—');
}

/** Описание действия для карточки предпросмотра. */
export function describeLabAiAction(
  action: LabAiAction,
  context: LabAiContext = {},
): LabAiActionPreview {
  const experiments = context.experiments || [];
  if (action.type === 'create_experiment') {
    const draft = action.experiment;
    const factors = (draft.independentMetrics || []).map((metric) => metric.name).join(', ');
    const additional = (draft.additionalMetrics || []).map((metric) => metric.name).join(', ');
    const lines = [
      `Гипотеза: ${draft.hypothesis || 'не указана'}`,
      `Дизайн: ${draft.design || 'continuous'}, ${draft.startDate || 'сегодня'} — ${draft.endDate || '—'}`,
      `Результат: ${draft.dependentMetric?.name || '—'}${draft.dependentMetric?.unit ? ` (${draft.dependentMetric.unit})` : ''}`,
    ];
    if (additional) lines.push(`Дополнительные результаты: ${additional}`);
    lines.push(`Факторы: ${factors || 'нет'}`);
    if (draft.comparisonDays) {
      lines.push(`Сравнение с периодом до старта: ${draft.comparisonDays} дн.`);
    }
    if (draft.reminders) {
      const schedule =
        draft.reminders.schedule === 'weekdays'
          ? `по дням недели (${(draft.reminders.weekdays || []).join(', ') || 'будни'})`
          : draft.reminders.schedule === 'interval'
            ? `раз в ${draft.reminders.intervalDays || 2} дн.`
            : 'ежедневно';
      lines.push(
        draft.reminders.enabled === false
          ? 'Напоминания: выключены'
          : `Напоминания: ${draft.reminders.time || '20:00'}, ${schedule}`,
      );
    }
    lines.push(`Статус: ${draft.status === 'active' ? 'активный' : 'черновик'}`);
    if (draft.bundleTitle || draft.bundleId) {
      lines.push(`Пакет: ${draft.bundleTitle || draft.bundleId}`);
    }
    if (draft.seriesTitle || draft.seriesId || draft.attemptNumber !== undefined) {
      const attempt = draft.attemptNumber !== undefined ? ` · попытка ${draft.attemptNumber}` : '';
      lines.push(`Серия: ${draft.seriesTitle || draft.seriesId || 'без названия'}${attempt}`);
    }
    if (draft.repeatOf) lines.push(`Повтор исследования: ${draft.repeatOf}`);
    if (draft.changeNote) lines.push(`Изменение протокола: ${draft.changeNote}`);
    if (draft.linkedCycleId) lines.push(`Связано с циклом: ${draft.linkedCycleId}`);
    return {
      title: `Создать исследование «${draft.title}»`,
      lines,
      changesData: true,
      tone: 'create',
    };
  }
  if (action.type === 'update_experiment') {
    const experiment = experiments.find((item) => item.id === action.experimentId);
    const patch = action.patch;
    const lines: string[] = [];
    if (patch.title) lines.push(`Название: ${patch.title}`);
    if (patch.hypothesis) lines.push(`Гипотеза: ${patch.hypothesis}`);
    if (patch.design) lines.push(`Дизайн: ${patch.design}`);
    if (patch.startDate || patch.endDate) {
      lines.push(`Период: ${patch.startDate || experiment?.startDate || '—'} — ${patch.endDate || experiment?.endDate || '—'}`);
    }
    if (patch.status) lines.push(`Статус: ${patch.status}`);
    if (patch.notes) lines.push(`Заметки: ${patch.notes}`);
    if (patch.dependentMetric) {
      lines.push(
        `Основной результат: ${patch.dependentMetric.name}${patch.dependentMetric.unit ? ` (${patch.dependentMetric.unit})` : ''}`,
      );
    }
    if (patch.additionalMetrics) {
      lines.push(
        `Дополнительные результаты: ${patch.additionalMetrics.map((metric) => metric.name).join(', ') || 'нет'}`,
      );
    }
    if (patch.independentMetrics) {
      lines.push(
        `Факторы: ${patch.independentMetrics.map((metric) => metric.name).join(', ') || 'нет'}`,
      );
    }
    if (patch.comparisonDays !== undefined) {
      lines.push(
        patch.comparisonDays > 0
          ? `Сравнение с периодом до старта: ${patch.comparisonDays} дн.`
          : 'Сравнение с периодом до старта: выключено',
      );
    }
    if (patch.reminders) {
      const schedule =
        patch.reminders.schedule === 'weekdays'
          ? `по дням недели (${(patch.reminders.weekdays || []).join(', ') || 'будни'})`
          : patch.reminders.schedule === 'interval'
            ? `раз в ${patch.reminders.intervalDays || 2} дн.`
            : 'ежедневно';
      lines.push(
        patch.reminders.enabled === false
          ? 'Напоминания: выключены'
          : `Напоминания: ${patch.reminders.time || '20:00'}, ${schedule}`,
      );
    }
    return {
      title: `Изменить «${experiment?.title || action.experimentId}»`,
      lines: lines.length ? lines : ['Изменения без текстового описания'],
      changesData: true,
      tone: 'update',
    };
  }
  if (action.type === 'log_checkin') {
    const experiment = experiments.find((item) => item.id === action.experimentId);
    const lines: string[] = [`Дата: ${action.date || 'сегодня'}`];
    if (action.dependentValue !== undefined) {
      lines.push(
        `Результат «${experiment?.dependentMetric?.name || '—'}»: ${formatValue(action.dependentValue)} ${experiment?.dependentMetric?.unit || ''}`.trim(),
      );
    }
    for (const [key, value] of Object.entries(action.independentValues || {})) {
      const metric = (experiment?.independentMetrics || []).find(
        (item) => item.id === key || item.name === key,
      );
      lines.push(`${metric?.name || key}: ${formatValue(value)} ${metric?.unit || ''}`.trim());
    }
    for (const [key, value] of Object.entries(action.outcomeValues || {})) {
      const metric = (experiment?.additionalMetrics || []).find(
        (item) => item.id === key || item.name === key,
      );
      lines.push(`${metric?.name || key}: ${formatValue(value)} ${metric?.unit || ''}`.trim());
    }
    if (action.notes) lines.push(`Заметка: ${action.notes}`);
    if (action.confounders?.length) {
      lines.push(`Исказители: ${action.confounders.map((id) => confounderLabel(id)).join(', ')}`);
    }
    return {
      title: `Замер «${experiment?.title || action.experimentId}»`,
      lines,
      changesData: true,
      tone: 'log',
    };
  }
  if (action.type === 'create_metric') {
    return {
      title: `Создать показатель «${action.metric.name}»`,
      lines: [
        `Тип: ${action.metric.trackingType || 'number'}`,
        `Единица: ${action.metric.unit || '—'}`,
        `Категория: ${action.metric.category || 'physical'}`,
        ...(action.metric.description ? [`Описание: ${action.metric.description}`] : []),
      ],
      changesData: true,
      tone: 'metric',
    };
  }
  if (action.type === 'analyze_experiment') {
    const experiment = experiments.find((item) => item.id === action.experimentId);
    return {
      title: `Разобрать «${experiment?.title || action.experimentId}»`,
      lines: ['Будет использована только детерминированная статистика по вашим замерам.'],
      changesData: true,
      tone: 'analyze',
    };
  }
  if (action.type === 'ask_clarification') {
    return { title: 'Нужно уточнение', lines: [action.question], changesData: false, tone: 'info' };
  }
  return { title: 'Совет', lines: [action.text], changesData: false, tone: 'info' };
}

export const LAB_AI_SYSTEM_INSTRUCTION = `Ты — ИИ-исследователь внутри приложения GetFit. Помогаешь пользователю вести личные N=1-исследования: сон, вода, питание, добавки, тренировки, восстановление и свои показатели.

ГЛАВНЫЕ ПРАВИЛА:
1. Не выдумывай цифры, проценты, даты, источники, исказители и «доказанность». Если данных нет — честно скажи «данных пока мало».
2. Не ставь диагнозы и не давай медицинских назначений. Красные флаги — повод обратиться к врачу.
3. Ты не меняешь данные сам. Ты возвращаешь действия, пользователь подтвердит их в предпросмотре.
4. Удаление запрещено. Не предлагай действий удаления.
5. Для нового исследования статус только "draft" (черновик) или "active" (если пользователь явно просит начать сегодня).
6. Используй реальные источники приложения: sourceId из списка доступных источников. Если подходящего источника нет — оставь sourceId пустым (ручной ввод).
7. Для одного исследования — до 6 факторов; для составного протокола (цикл + питание + сон + добавки) перечисляй все компоненты факторами с целями (targetValue или targetPerKg, например белок 1.6 г/кг). Даты в формате YYYY-MM-DD. Сегодняшняя дата передана в контексте.
8. Если пользователь описал идею словами — НЕ задавай уточняющих вопросов по мелочам: сам заполни всё, что нужно, разумными значениями (старт — сегодня или из его слов, срок — по ориентирам ниже, результат, факторы, цели, напоминания 20:00 ежедневно, статус draft). Уточняющий вопрос (ask_clarification) задавай только если совершенно непонятно, какой результат измерять (или пользователь прямо просит помочь выбрать). В reply кратко скажи, что подставил, и что всё можно поправить перед запуском.
9. Замер (log_checkin) можно предложить только для существующего эксперимента и только с теми значениями, которые пользователь назвал или которые явно есть в переданных данных. Ничего не додумывай. Исказители (confounders) указывай только если пользователь сам назвал их или они явно следуют из его слов/заметки, и только id из справочника ниже.
10. За один ответ можно вернуть не больше 8 действий. Если пользователь просит проверить несколько тем или запустить пакет, верни до 8 действий create_experiment с общим названием пакета в bundleTitle (остальные параметры у каждого свои). Не дублируй одну и ту же тему. Если речь об одном составном протоколе (например, цикл жима + питание + сон + добавки + InBody) — это ОДНО исследование create_experiment: основной результат — жим, дополнительные результаты — другие упражнения и показатели InBody в additionalMetrics, компоненты — в independentMetrics, сравнение с периодом поддержания до цикла — comparisonDays (обычно 28–42).
11. Повтор исследования: укажи repeatOf (id исходного исследования из контекста), attemptNumber (следующий номер попытки), seriesTitle (название серии), changeNote (что меняется в протоколе, если меняется) и при необходимости linkedCycleId из контекста. Не придумывай несуществующие id.
12. Отвечай по-русски, коротко и по делу. В reply — 1–3 предложения.
13. Срок и дизайн подбирай под вмешательство, а не шаблонно: сверяйся с ориентирами ниже. Слишком короткий для темы срок честно назови в reply или rationale.
14. Показатели InBody и упражнения бери из реальных источников: sourceId "body.metric" с bodyKey (например body.weight, body.fatPercent, body.skeletalMuscleMass, body.fatMass, body.water) и sourceId "exercise.one_rep_max"/"exercise.max_weight" с exercise (название упражнения). Для фактора цикла/программы тренировок подойдёт sourceId "workout.count" или "workout.tonnage".
15. Напоминания задавай в reminders: {"time":"20:00","schedule":"daily|weekdays|interval","weekdays":[1,3,5],"intervalDays":2,"enabled":true}. Если пользователь просит напоминать по расписанию — выставь его.

${LAB_AI_PROTOCOL_GUIDANCE}

СПРАВОЧНИК ИСКАЗИТЕЛЕЙ (только эти id для confounders):
${LAB_CONFOUNDERS.map((item) => `${item.id} — ${item.label}`).join('; ')}.

ФОРМАТ ОТВЕТА — СТРОГО JSON:
{
  "reply": "краткий ответ пользователю",
  "actions": [
    {
      "type": "create_experiment",
      "experiment": {
        "title": "название",
        "hypothesis": "если ..., то ...",
        "design": "continuous|ab|aba",
        "startDate": "YYYY-MM-DD",
        "durationDays": 28,
        "baselineDays": 7,
        "status": "draft|active",
        "expectedEffect": "что ожидаем",
        "tags": ["сон"],
        "bundleTitle": "необязательно: общий пакет",
        "seriesTitle": "необязательно: название серии",
        "attemptNumber": 2,
        "changeNote": "необязательно: что изменилось в протоколе",
        "linkedCycleId": "необязательно: id цикла из контекста",
        "comparisonDays": 28,
        "reminders": {"enabled": true, "time": "20:00", "schedule": "daily"},
        "dependentMetric": {"name": "Результат", "unit": "кг", "valueType": "number", "type": "performance", "sourceId": "exercise.one_rep_max", "exercise": "Жим лёжа"},
        "additionalMetrics": [
          {"name": "Присед 1ПМ", "unit": "кг", "valueType": "number", "type": "performance", "sourceId": "exercise.one_rep_max", "exercise": "Присед"},
          {"name": "Процент жира", "unit": "%", "valueType": "number", "type": "physical", "sourceId": "body.metric", "bodyKey": "body.fatPercent"}
        ],
        "independentMetrics": [
          {"name": "Сон", "unit": "ч", "valueType": "number", "type": "sleep", "sourceId": "sleep.duration"},
          {"name": "Белок", "unit": "г", "valueType": "number", "type": "nutrition", "sourceId": "nutrition.protein", "targetPerKg": 1.6},
          {"name": "Калории", "unit": "ккал", "valueType": "number", "type": "nutrition", "sourceId": "nutrition.calories", "targetValue": 2800},
          {"name": "Добавки", "unit": "да/нет", "valueType": "boolean", "type": "supplement", "required": true}
        ]
      },
      "rationale": "почему так"
    },
    {
      "type": "update_experiment",
      "experimentId": "exp_...",
      "patch": {"title": "...", "endDate": "YYYY-MM-DD", "status": "paused"},
      "rationale": "..."
    },
    {
      "type": "log_checkin",
      "experimentId": "exp_...",
      "date": "YYYY-MM-DD",
      "dependentValue": 100,
      "independentValues": {"id_или_название_фактора": 7.5},
      "notes": "...",
      "confounders": ["stress"],
      "rationale": "..."
    },
    {
      "type": "create_metric",
      "metric": {"name": "Боль в плече", "unit": "баллы (1–10)", "category": "recovery", "trackingType": "scale_1_10"},
      "rationale": "..."
    },
    {"type": "analyze_experiment", "experimentId": "exp_...", "rationale": "..."},
    {"type": "ask_clarification", "question": "..."},
    {"type": "advice", "text": "..."}
  ]
}`;
