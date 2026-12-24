/**
 * Мастер создания и редактирования N=1-исследования.
 * Гибкие поля, дизайн continuous / A–B / A–B–A, свои и приложенческие источники.
 */
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  FlaskConical,
  Info,
  Plus,
  Trash2,
  ArrowRight,
  Layers,
  Clock,
  Repeat2,
  Sparkles,
} from 'lucide-react';
import type {
  Experiment,
  ExperimentDesign,
  ExperimentMetric,
  ExperimentMetricSource,
  ExperimentMetricValueType,
  ExperimentReminderSchedule,
} from '../../types';
import type { LabAppData } from '../../lib/labSources';
import {
  LAB_SOURCE_GROUP_LABELS,
  buildLabSourceSummary,
  labSourceChoiceFromSource,
  listAvailableSources,
  type LabSourceChoice,
  type LabSourceGroup,
} from '../../lib/labSources';
import { apiFetch } from '../../lib/api';
import { sanitizeLabAiActions } from '../../lib/labAi';
import {
  EXPERIMENT_DESIGNS,
  EXPERIMENT_DESIGN_HINTS,
  EXPERIMENT_DESIGN_LABELS,
  EXPERIMENT_TEMPLATES,
  METRIC_VALUE_TYPE_LABELS,
  addDaysToKey,
  computeExperimentPhases,
  createExperimentFromTemplate,
  daysBetweenKeys,
  defaultBaselineDays,
  experimentPhases,
  newLabId,
  normalizeExperiment,
} from '../../lib/labModel';
import {
  formatProfileBaseline,
  formatProfileDuration,
  getProtocolProfile,
  inferProtocolProfile,
  protocolWarnings,
} from '../../lib/labGuide';
import { LabModal } from './labUi';
import { LabFieldLabel } from './LabFieldHelp';

interface MetricRow {
  key: string;
  id?: string;
  name: string;
  unit: string;
  valueType: ExperimentMetricValueType;
  targetValue: string;
  /** Цель фактора на кг веса (например, белок 1.6 г/кг). */
  targetPerKg?: string;
  sourceKey: string;
  type: string;
  lowerBetter?: boolean;
  required?: boolean;
}

type MetricRole = 'outcome' | 'factor' | 'additional';

const REMINDER_WEEKDAYS: Array<{ value: number; label: string }> = [
  { value: 1, label: 'Пн' },
  { value: 2, label: 'Вт' },
  { value: 3, label: 'Ср' },
  { value: 4, label: 'Чт' },
  { value: 5, label: 'Пт' },
  { value: 6, label: 'Сб' },
  { value: 7, label: 'Вс' },
];

function normalizeWeekdays(raw: unknown): number[] {
  const set = new Set<number>();
  for (const item of Array.isArray(raw) ? raw : []) {
    const day = Math.round(Number(item));
    if (Number.isFinite(day) && day >= 1 && day <= 7) set.add(day);
  }
  if (!set.size) return [1, 2, 3, 4, 5, 6, 7];
  return Array.from(set).sort((a, b) => a - b);
}

function normalizeReminderSchedule(raw: unknown): ExperimentReminderSchedule {
  return raw === 'weekdays' || raw === 'interval' ? raw : 'daily';
}

interface WizardFormState {
  title: string;
  hypothesis: string;
  design: ExperimentDesign;
  startDate: string;
  durationDays: number;
  baselineDays: number;
  expectedEffect: string;
  tags: string;
  notes: string;
  reminderEnabled: boolean;
  reminderTime: string;
  reminderSchedule: ExperimentReminderSchedule;
  reminderWeekdays: number[];
  reminderIntervalDays: number;
  comparisonDays: number;
  status: 'draft' | 'active';
  dependent: MetricRow;
  additionalMetrics: MetricRow[];
  factors: MetricRow[];
  templateId?: string;
  changeNote: string;
  seriesTitle: string;
  attemptNumber: number;
  linkedCycleId: string;
  linkedCycleTitle: string;
  seriesId?: string;
  repeatOf?: string;
  protocolProfileId?: string;
}

export type LabExperimentWizardMode = 'new' | 'edit' | 'repeat' | 'cycle' | 'idea';

export interface LabRepeatContext {
  seriesId?: string;
  seriesTitle?: string;
  attemptNumber?: number;
  sourceTitle?: string;
}

export interface LabLinkedCycle {
  id: string;
  title: string;
  type?: string;
  startDate?: string;
  endDate?: string;
  goals?: string[];
  notes?: string;
}

export interface LabExperimentWizardProps {
  initial?: Experiment | null;
  /** id шаблона для быстрого старта нового исследования. */
  initialTemplateId?: string;
  /** Повтор: исходное исследование, с которого копируется протокол. */
  repeatFrom?: Experiment | null;
  repeatContext?: LabRepeatContext | null;
  /** Цикл тренировок, к которому привязывается исследование. */
  linkedCycle?: LabLinkedCycle | null;
  /** Предзаполненный черновик (например, из темы «Что проверить?»). */
  prefill?: Experiment | null;
  /** Профиль сроков из темы/каталога (например, «creatine»). */
  protocolProfileId?: string;
  mode?: LabExperimentWizardMode;
  today: string;
  labData: LabAppData;
  onClose: () => void;
  onSubmit: (experiment: Experiment) => Promise<void> | void;
}

const inputCls =
  'w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500';

let rowSeq = 0;
function nextRowKey(): string {
  rowSeq += 1;
  return `row_${Date.now().toString(36)}_${rowSeq}`;
}

function emptyRow(role: MetricRole): MetricRow {
  return {
    key: nextRowKey(),
    name: '',
    unit: '',
    valueType: 'number',
    targetValue: '',
    targetPerKg: '',
    sourceKey: '',
    type: role === 'factor' ? 'custom' : 'performance',
  };
}

function sourceChoiceKey(source: ExperimentMetricSource | undefined, choices: LabSourceChoice[]): string {
  if (!source || source.kind !== 'app' || !source.sourceId) return '';
  const found = choices.find((choice) => {
    const s = choice.source;
    return (
      s.sourceId === source.sourceId &&
      (s.variantId || '') === (source.variantId || '') &&
      (s.exercise || '') === (source.exercise || '') &&
      (s.labMetricId || '') === (source.labMetricId || '') &&
      (s.bodyKey || '') === (source.bodyKey || '') &&
      (s.customMetricId || '') === (source.customMetricId || '')
    );
  });
  return found?.key || '';
}

function metricToRow(
  metric: ExperimentMetric | undefined,
  role: MetricRole,
  choices: LabSourceChoice[],
): MetricRow {
  if (!metric) return emptyRow(role);
  return {
    key: nextRowKey(),
    id: metric.id,
    name: metric.name || '',
    unit: metric.unit || '',
    valueType: metric.valueType || 'number',
    targetValue: metric.targetValue !== undefined && metric.targetValue !== null ? String(metric.targetValue) : '',
    targetPerKg:
      metric.targetPerKg !== undefined && metric.targetPerKg !== null ? String(metric.targetPerKg) : '',
    sourceKey: sourceChoiceKey(metric.source, choices),
    type: metric.type || (role === 'factor' ? 'custom' : 'performance'),
    lowerBetter: metric.lowerBetter,
    required: metric.required,
  };
}

const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function clampAttempt(raw: unknown): number {
  const value = Math.round(Number(raw));
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(99, value));
}

function stateFromExperiment(
  experiment: Experiment,
  today: string,
  choices: LabSourceChoice[],
): WizardFormState {
  return {
    title: experiment.title || '',
    hypothesis: experiment.hypothesis || '',
    design: experiment.design || 'continuous',
    startDate: experiment.startDate || today,
    durationDays: experiment.durationDays || 14,
    baselineDays: experiment.baselineDays ?? 0,
    expectedEffect: experiment.expectedEffect || '',
    tags: (experiment.tags || []).join(', '),
    notes: experiment.notes || '',
    reminderEnabled: experiment.reminders?.enabled !== false,
    reminderTime: experiment.reminders?.time || '20:00',
    reminderSchedule: normalizeReminderSchedule(experiment.reminders?.schedule),
    reminderWeekdays: normalizeWeekdays(experiment.reminders?.weekdays),
    reminderIntervalDays: (() => {
      const raw = Math.round(Number(experiment.reminders?.intervalDays));
      return Number.isFinite(raw) && raw >= 1 && raw <= 30 ? raw : 2;
    })(),
    comparisonDays: (() => {
      const raw = Math.round(Number(experiment.comparisonDays));
      return Number.isFinite(raw) && raw > 0 ? Math.min(90, raw) : 0;
    })(),
    status: experiment.status === 'active' ? 'active' : 'draft',
    dependent: metricToRow(experiment.dependentMetric, 'outcome', choices),
    additionalMetrics: (experiment.additionalMetrics || []).map((metric) =>
      metricToRow(metric, 'additional', choices),
    ),
    factors: (experiment.independentMetrics || []).length
      ? experiment.independentMetrics.map((metric) => metricToRow(metric, 'factor', choices))
      : [emptyRow('factor')],
    templateId: undefined,
    changeNote: experiment.changeNote || '',
    seriesTitle: experiment.seriesTitle || '',
    attemptNumber: clampAttempt(experiment.attemptNumber ?? 1),
    linkedCycleId: experiment.linkedCycleId || '',
    linkedCycleTitle: '',
    ...(experiment.seriesId ? { seriesId: experiment.seriesId } : {}),
    ...(experiment.repeatOf ? { repeatOf: experiment.repeatOf } : {}),
  };
}

function cycleStartDate(cycle: LabLinkedCycle, today: string): string {
  const start = cycle.startDate && DAY_KEY_RE.test(cycle.startDate) ? cycle.startDate : today;
  return start < today ? today : start;
}

function cycleDurationDays(cycle: LabLinkedCycle, startDate: string): number {
  if (cycle.endDate && DAY_KEY_RE.test(cycle.endDate) && cycle.endDate >= startDate) {
    return Math.max(1, Math.min(365, daysBetweenKeys(startDate, cycle.endDate) + 1));
  }
  const rawStart = cycle.startDate && DAY_KEY_RE.test(cycle.startDate) ? cycle.startDate : startDate;
  const rawEnd = cycle.endDate && DAY_KEY_RE.test(cycle.endDate) ? cycle.endDate : '';
  if (rawEnd && rawEnd >= rawStart) {
    return Math.max(1, Math.min(365, daysBetweenKeys(rawStart, rawEnd) + 1));
  }
  return 28;
}

function cycleNotes(cycle: LabLinkedCycle, existing?: string): string {
  const period =
    cycle.startDate && cycle.endDate ? ` (${cycle.startDate} — ${cycle.endDate})` : '';
  const goalLine = (cycle.goals || []).filter(Boolean).length
    ? ` Цели цикла: ${(cycle.goals || []).filter(Boolean).join('; ')}.`
    : '';
  const cycleLine = `Связано с циклом тренировок «${cycle.title}»${period}.${goalLine} Главный результат — прогресс в тренировках; отмечайте сон, питание, добавки, процедуры, самочувствие, боль/крепатуру и заметки.`;
  const base = String(existing || '').trim();
  const combined = base ? `${cycleLine}\n\n${base}` : cycleLine;
  return combined.slice(0, 2000);
}

function applyCyclePrefill(
  state: WizardFormState,
  cycle: LabLinkedCycle,
  today: string,
): WizardFormState {
  const start = cycleStartDate(cycle, today);
  const duration = cycleDurationDays(cycle, start);
  const title = `Цикл «${cycle.title}» → сила и восстановление`.slice(0, 140);
  return {
    ...state,
    title,
    startDate: start,
    durationDays: duration,
    baselineDays: state.design === 'continuous' ? 0 : state.baselineDays,
    notes: cycleNotes(cycle, state.notes),
    linkedCycleId: cycle.id,
    linkedCycleTitle: cycle.title,
    templateId: state.templateId || 'tpl_training_cycle',
  };
}

function inferProfileIdFromExperiment(experiment: Experiment | null | undefined): string | undefined {
  if (!experiment) return undefined;
  return (
    inferProtocolProfile({
      title: experiment.title,
      tags: experiment.tags,
      outcomeType: experiment.dependentMetric?.type,
      factorTypes: (experiment.independentMetrics || []).map((metric) => metric.type),
    })?.id || undefined
  );
}

function initialFormState(
  initial: Experiment | null | undefined,
  today: string,
  choices: LabSourceChoice[],
  templateId?: string,
  options: {
    repeatFrom?: Experiment | null;
    repeatContext?: LabRepeatContext | null;
    linkedCycle?: LabLinkedCycle | null;
    prefill?: Experiment | null;
    mode?: LabExperimentWizardMode;
    protocolProfileId?: string;
  } = {},
): WizardFormState {
  const { repeatFrom, repeatContext, linkedCycle, prefill, mode, protocolProfileId } = options;
  if (initial) {
    const state = stateFromExperiment(initial, today, choices);
    const profileId = protocolProfileId || inferProfileIdFromExperiment(initial);
    const withProfile = profileId ? { ...state, protocolProfileId: profileId } : state;
    if (linkedCycle) {
      return { ...withProfile, linkedCycleId: linkedCycle.id, linkedCycleTitle: linkedCycle.title };
    }
    return withProfile;
  }
  if (repeatFrom) {
    const state = stateFromExperiment(repeatFrom, today, choices);
    const attemptNumber =
      repeatContext?.attemptNumber !== undefined
        ? clampAttempt(repeatContext.attemptNumber)
        : clampAttempt((repeatFrom.attemptNumber || 1) + 1);
    const cycleChanged = Boolean(
      linkedCycle && linkedCycle.id && linkedCycle.id !== (repeatFrom.linkedCycleId || ''),
    );
    const cycleTitle = linkedCycle?.title || linkedCycle?.id || '';
    return {
      ...state,
      ...(cycleChanged
        ? {
            title: `Цикл «${cycleTitle}» → сила и восстановление`.slice(0, 140),
            changeNote: `Новый цикл тренировок: «${cycleTitle}».`.slice(0, 400),
          }
        : {}),
      templateId: undefined,
      status: 'active',
      startDate: today,
      seriesId: repeatContext?.seriesId || repeatFrom.seriesId || newLabId('ser'),
      seriesTitle: repeatContext?.seriesTitle || repeatFrom.seriesTitle || repeatFrom.title || '',
      attemptNumber,
      repeatOf: repeatFrom.id,
      linkedCycleId: linkedCycle?.id || repeatFrom.linkedCycleId || state.linkedCycleId,
      linkedCycleTitle: linkedCycle?.title || state.linkedCycleTitle,
      protocolProfileId: protocolProfileId || inferProfileIdFromExperiment(repeatFrom),
    };
  }
  if (prefill) {
    const state = stateFromExperiment(prefill, today, choices);
    return {
      ...state,
      templateId: undefined,
      status: 'active',
      linkedCycleId: linkedCycle?.id || prefill.linkedCycleId || state.linkedCycleId,
      linkedCycleTitle: linkedCycle?.title || state.linkedCycleTitle,
      protocolProfileId: protocolProfileId || inferProfileIdFromExperiment(prefill),
    };
  }
  if (templateId) {
    const template = EXPERIMENT_TEMPLATES.find((item) => item.id === templateId);
    if (template) {
      const created = createExperimentFromTemplate(template, { today });
      const state = stateFromExperiment(created, today, choices);
      const base: WizardFormState = {
        ...state,
        status: 'active',
        templateId: template.id,
        protocolProfileId: template.protocolProfileId || protocolProfileId,
      };
      if (linkedCycle && (mode === 'cycle' || template.id === 'tpl_training_cycle')) {
        return applyCyclePrefill(base, linkedCycle, today);
      }
      if (linkedCycle) {
        return { ...base, linkedCycleId: linkedCycle.id, linkedCycleTitle: linkedCycle.title };
      }
      return base;
    }
  }
  const row = emptyRow('factor');
  const base: WizardFormState = {
    title: '',
    hypothesis: '',
    design: 'continuous',
    startDate: today,
    durationDays: 14,
    baselineDays: 0,
    expectedEffect: '',
    tags: '',
    notes: '',
    reminderEnabled: true,
    reminderTime: '20:00',
    reminderSchedule: 'daily',
    reminderWeekdays: [1, 2, 3, 4, 5, 6, 7],
    reminderIntervalDays: 2,
    comparisonDays: 0,
    status: 'draft',
    dependent: emptyRow('outcome'),
    additionalMetrics: [],
    factors: [row],
    templateId: undefined,
    changeNote: '',
    seriesTitle: '',
    attemptNumber: 1,
    linkedCycleId: '',
    linkedCycleTitle: '',
    protocolProfileId: undefined,
  };
  if (linkedCycle) {
    return applyCyclePrefill(base, linkedCycle, today);
  }
  return base;
}

function buildWizardChoices(labData: LabAppData, initial?: Experiment | null): LabSourceChoice[] {
  const choices: LabSourceChoice[] = [...listAvailableSources(labData)];
  const keys = new Set(choices.map((choice) => choice.key));
  for (const metric of labData.customMetrics || []) {
    const key = `custom.metric::${metric.id}`;
    if (keys.has(key)) continue;
    keys.add(key);
    choices.push({
      key,
      label: `Свой показатель · ${metric.name}`,
      group: 'custom',
      unit: metric.unit,
      valueType: metric.trackingType === 'boolean' ? 'boolean' : 'number',
      count: 0,
      lowerBetter: Boolean(metric.isLowerBetter),
      source: { kind: 'app', sourceId: 'custom.metric', labMetricId: metric.id },
    });
  }
  // При редактировании сохраняем и источники с нулём дат: иначе строка
  // потеряет выбранный источник и при сохранении молча станет ручной.
  const initialMetrics = initial
    ? [
        initial.dependentMetric,
        ...(initial.additionalMetrics || []),
        ...(initial.independentMetrics || []),
      ].filter(Boolean)
    : [];
  for (const metric of initialMetrics) {
    const source = metric.source;
    if (!source || source.kind !== 'app' || !source.sourceId) continue;
    if (sourceChoiceKey(source, choices)) continue;
    const choice = labSourceChoiceFromSource(labData, source);
    if (!choice) continue;
    let key = choice.key;
    let seq = 1;
    while (keys.has(key)) {
      seq += 1;
      key = `${choice.key}::initial${seq}`;
    }
    keys.add(key);
    choices.push({ ...choice, key });
  }
  return choices;
}

const GROUP_ORDER: LabSourceGroup[] = ['recovery', 'nutrition', 'training', 'performance', 'body', 'custom'];

export const LabExperimentWizard: React.FC<LabExperimentWizardProps> = ({
  initial,
  initialTemplateId,
  repeatFrom,
  repeatContext,
  linkedCycle,
  prefill,
  protocolProfileId,
  mode,
  today,
  labData,
  onClose,
  onSubmit,
}) => {
  const sourceExperiment = initial || repeatFrom || prefill || null;
  const choices = useMemo(
    () => buildWizardChoices(labData, sourceExperiment),
    [labData, sourceExperiment],
  );
  const choicesByKey = useMemo(() => new Map(choices.map((choice) => [choice.key, choice])), [choices]);
  const [form, setForm] = useState<WizardFormState>(() =>
    initialFormState(initial, today, choices, initialTemplateId, {
      repeatFrom,
      repeatContext,
      linkedCycle,
      prefill,
      mode,
      protocolProfileId,
    }),
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [showProtocolWhy, setShowProtocolWhy] = useState(false);
  const [aiIdea, setAiIdea] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiAssembled, setAiAssembled] = useState(false);
  const effectiveMode: LabExperimentWizardMode =
    mode || (initial ? 'edit' : repeatFrom ? 'repeat' : prefill ? 'idea' : linkedCycle ? 'cycle' : 'new');
  const isRepeat = effectiveMode === 'repeat' && Boolean(repeatFrom);
  const isEdit = Boolean(initial) && effectiveMode !== 'repeat';
  const wizardTitle =
    effectiveMode === 'edit'
      ? 'Изменить исследование'
      : effectiveMode === 'repeat'
        ? 'Повторить исследование'
        : effectiveMode === 'cycle'
          ? 'Исследование цикла тренировок'
          : effectiveMode === 'idea'
            ? 'Исследование из темы'
            : 'Новое исследование N=1';
  const wizardSubtitle =
    effectiveMode === 'repeat'
      ? 'Скопируйте протокол и поправьте то, что изменилось. Прошлые замеры останутся в исходном исследовании.'
      : effectiveMode === 'cycle'
        ? 'Проверяем, как сон, питание, добавки, процедуры и самочувствие связаны с прогрессом в цикле.'
        : 'Опишите гипотезу, выберите срок, результат и факторы. Всё можно изменить позже.';

  const update = (patch: Partial<WizardFormState>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setError('');
  };

  const endDate = useMemo(() => {
    const days = Math.max(1, Math.min(365, Math.round(Number(form.durationDays) || 1)));
    return addDaysToKey(form.startDate || today, days - 1);
  }, [form.durationDays, form.startDate, today]);

  const phasesPreview = useMemo(
    () => computeExperimentPhases(form.design, form.startDate || today, endDate, form.baselineDays),
    [form.baselineDays, form.design, form.startDate, endDate, today],
  );

  const protocolProfile = useMemo(() => {
    const direct = getProtocolProfile(form.protocolProfileId);
    if (direct) return direct;
    return inferProtocolProfile({
      title: form.title,
      tags: form.tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      outcomeType: form.dependent.type,
      factorTypes: form.factors.map((factor) => factor.type),
    });
  }, [form.protocolProfileId, form.title, form.tags, form.dependent.type, form.factors]);

  const activeFactorCount = form.factors.filter((row) => row.name.trim()).length;
  const warnings = useMemo(
    () =>
      protocolWarnings({
        design: form.design,
        durationDays: form.durationDays,
        baselineDays: form.baselineDays,
        profile: protocolProfile,
        factorCount: activeFactorCount,
      }),
    [form.design, form.durationDays, form.baselineDays, protocolProfile, activeFactorCount],
  );

  const applyRecommendation = () => {
    if (!protocolProfile) return;
    const nextDuration = Math.min(365, Math.max(1, protocolProfile.recommendedDays));
    const nextBaseline =
      protocolProfile.design === 'continuous'
        ? 0
        : Math.max(0, Math.min(protocolProfile.recommendedBaselineDays, nextDuration - 1));
    update({
      design: protocolProfile.design,
      durationDays: nextDuration,
      baselineDays: nextBaseline,
    });
  };

  const applySource = (role: MetricRole, rowKey: string, sourceKey: string) => {
    const choice = choicesByKey.get(sourceKey);
    const applyRow = (row: MetricRow): MetricRow => {
      if (!choice) return { ...row, sourceKey: '' };
      return {
        ...row,
        sourceKey,
        name: choice.label,
        unit: choice.unit || (choice.valueType === 'boolean' ? 'да/нет' : 'ед.'),
        valueType: choice.valueType,
        lowerBetter: choice.lowerBetter,
        type:
          choice.group === 'recovery'
            ? 'recovery'
            : choice.group === 'nutrition'
              ? 'nutrition'
              : choice.group === 'training'
                ? 'training'
                : choice.group === 'performance'
                  ? 'performance'
                  : choice.group === 'body'
                    ? 'physical'
                    : 'custom',
      };
    };
    if (role === 'outcome') update({ dependent: applyRow(form.dependent) });
    else if (role === 'additional')
      update({
        additionalMetrics: form.additionalMetrics.map((row) => (row.key === rowKey ? applyRow(row) : row)),
      });
    else update({ factors: form.factors.map((row) => (row.key === rowKey ? applyRow(row) : row)) });
  };

  const updateRow = (role: MetricRole, rowKey: string, patch: Partial<MetricRow>) => {
    if (role === 'outcome') update({ dependent: { ...form.dependent, ...patch } });
    else if (role === 'additional')
      update({
        additionalMetrics: form.additionalMetrics.map((row) =>
          row.key === rowKey ? { ...row, ...patch } : row,
        ),
      });
    else update({ factors: form.factors.map((row) => (row.key === rowKey ? { ...row, ...patch } : row)) });
  };

  const addFactor = () => {
    if (form.factors.length >= 5) return;
    update({ factors: [...form.factors, emptyRow('factor')] });
  };

  const removeFactor = (rowKey: string) => {
    update({ factors: form.factors.filter((row) => row.key !== rowKey) });
  };

  const addAdditional = () => {
    if (form.additionalMetrics.length >= 5) return;
    update({ additionalMetrics: [...form.additionalMetrics, emptyRow('additional')] });
  };

  const removeAdditional = (rowKey: string) => {
    update({ additionalMetrics: form.additionalMetrics.filter((row) => row.key !== rowKey) });
  };

  const toggleReminderWeekday = (day: number) => {
    const current = normalizeWeekdays(form.reminderWeekdays);
    const next = current.includes(day)
      ? current.filter((item) => item !== day)
      : [...current, day].sort((a, b) => a - b);
    update({ reminderWeekdays: next.length ? next : [day] });
  };

  const applyTemplate = (templateId: string) => {
    const template = EXPERIMENT_TEMPLATES.find((item) => item.id === templateId);
    if (!template) return;
    const created = createExperimentFromTemplate(template, { today });
    const next = stateFromExperiment(created, today, choices);
    const base: WizardFormState = {
      ...next,
      status: 'active',
      templateId,
      protocolProfileId: template.protocolProfileId || inferProfileIdFromExperiment(created),
      changeNote: '',
      seriesId: undefined,
      repeatOf: undefined,
      attemptNumber: clampAttempt(next.attemptNumber || 1),
      linkedCycleId: '',
      linkedCycleTitle: '',
    };
    if (linkedCycle && (effectiveMode === 'cycle' || template.id === 'tpl_training_cycle')) {
      setForm(applyCyclePrefill(base, linkedCycle, today));
    } else if (linkedCycle) {
      setForm({ ...base, linkedCycleId: linkedCycle.id, linkedCycleTitle: linkedCycle.title });
    } else {
      setForm(base);
    }
    setError('');
  };

  const changeDesign = (design: ExperimentDesign) => {
    update({
      design,
      baselineDays: design === 'continuous' ? 0 : defaultBaselineDays(design, Math.max(1, form.durationDays || 1)),
    });
  };

  const renderMetricFields = (role: MetricRole, row: MetricRow, index: number) => {
    const grouped = GROUP_ORDER.map((group) => ({
      group,
      items: choices.filter((choice) => choice.group === group),
    })).filter((entry) => entry.items.length > 0);
    const canRemove =
      role === 'additional' || (role === 'factor' && form.factors.length > 1);
    const roleTitle =
      role === 'outcome' ? 'результат' : role === 'additional' ? 'доп. результат' : 'фактор';
    const rowLabel = `${roleTitle} ${index + 1}`;
    const removeRow = () => {
      if (role === 'factor') removeFactor(row.key);
      else if (role === 'additional') removeAdditional(row.key);
    };
    return (
      <div
        key={row.key}
        {...(role === 'additional' ? { 'data-additional-metric': row.key } : {})}
        className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2"
      >
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold text-slate-500 shrink-0">
            {role === 'outcome' ? '🎯' : role === 'additional' ? '📌' : `${index + 1}.`}
          </span>
          <input
            type="text"
            value={row.name}
            onChange={(event) => updateRow(role, row.key, { name: event.target.value })}
            placeholder={
              role === 'outcome'
                ? 'Например: Жим лёжа · 1ПМ, качество сна, боль в плече'
                : role === 'additional'
                  ? 'Например: жим ногами, подтягивания, вес тела, % жира (InBody)'
                  : 'Например: сон, вода, креатин, белок, кофеин'
            }
            aria-label={
              role === 'outcome'
                ? 'Название показателя результата'
                : `Название: ${rowLabel}`
            }
            className={inputCls}
          />
          {canRemove && (
            <button
              type="button"
              onClick={removeRow}
              aria-label={`Удалить: ${rowLabel}`}
              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-900 shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <LabFieldLabel label="Единица" helpKey="metricUnit" />
            <input
              type="text"
              value={row.unit}
              onChange={(event) => updateRow(role, row.key, { unit: event.target.value })}
              placeholder={row.valueType === 'boolean' ? 'да/нет' : 'кг, ч, баллы'}
              className={inputCls}
            />
          </div>
          <div>
            <LabFieldLabel label="Тип" helpKey="metricType" />
            <select
              value={row.valueType}
              onChange={(event) => {
                const valueType = event.target.value as ExperimentMetricValueType;
                updateRow(role, row.key, {
                  valueType,
                  unit: valueType === 'boolean' ? 'да/нет' : row.unit === 'да/нет' ? '' : row.unit,
                });
              }}
              aria-label={role === 'outcome' ? 'Тип значения результата' : `Тип: ${rowLabel}`}
              className={inputCls}
            >
              {(['number', 'scale', 'boolean'] as ExperimentMetricValueType[]).map((type) => (
                <option key={type} value={type}>
                  {METRIC_VALUE_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <LabFieldLabel label="Цель / ориентир" helpKey="metricTarget" />
            <input
              type="text"
              value={row.targetValue}
              onChange={(event) => updateRow(role, row.key, { targetValue: event.target.value })}
              placeholder="необязательно"
              className={inputCls}
            />
          </div>
        </div>
        {role === 'factor' && (
          <div>
            <LabFieldLabel label="Цель на кг веса (для норм вроде белка)" helpKey="factorTarget" />
            <input
              type="number"
              step="any"
              min={0}
              value={row.targetPerKg || ''}
              onChange={(event) => updateRow(role, row.key, { targetPerKg: event.target.value })}
              placeholder="например, 1.6 г/кг — пересчитается от последнего веса"
              aria-label={`Цель на кг веса: ${rowLabel}`}
              className={inputCls}
            />
          </div>
        )}
        <div>
          <LabFieldLabel label="Источник данных" helpKey="metricSource" />
          <select
            value={row.sourceKey}
            onChange={(event) => applySource(role, row.key, event.target.value)}
            aria-label={role === 'outcome' ? 'Источник результата' : `Источник: ${rowLabel}`}
            className={inputCls}
          >
            <option value="">Вручную (ввожу сам)</option>
            {grouped.map(({ group, items }) => (
              <optgroup key={group} label={LAB_SOURCE_GROUP_LABELS[group]}>
                {items.map((choice) => (
                  <option key={choice.key} value={choice.key}>
                    {choice.label}
                    {choice.count > 0 ? ` · ${choice.count} дат` : ' · пока без данных'}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        {role === 'outcome' && row.valueType !== 'boolean' && (
          <div className="flex items-center gap-2">
            <input
              id={`lab-metric-${row.key}-lower`}
              type="checkbox"
              checked={Boolean(row.lowerBetter)}
              onChange={(event) => updateRow(role, row.key, { lowerBetter: event.target.checked })}
              className="accent-cyan-500 shrink-0"
            />
            <LabFieldLabel
              className="min-w-0 flex-1"
              labelClassName="text-[11px] text-slate-400 select-none"
              helpKey="lowerBetter"
              label={
                <label htmlFor={`lab-metric-${row.key}-lower`} className="cursor-pointer">
                  Меньше — лучше (боль, время, пульс)
                </label>
              }
            />
          </div>
        )}
        {role === 'factor' && (
          <div className="flex items-center gap-2">
            <input
              id={`lab-metric-${row.key}-required`}
              type="checkbox"
              checked={Boolean(row.required)}
              onChange={(event) => updateRow(role, row.key, { required: event.target.checked })}
              className="accent-cyan-500 shrink-0"
            />
            <LabFieldLabel
              className="min-w-0 flex-1"
              labelClassName="text-[11px] text-slate-400 select-none"
              helpKey="factorRequired"
              label={
                <label htmlFor={`lab-metric-${row.key}-required`} className="cursor-pointer">
                  Отмечать обязательно в ежедневном чек-ине
                </label>
              }
            />
          </div>
        )}
      </div>
    );
  };

  const toMetric = (row: MetricRow, role: MetricRole): ExperimentMetric => {
    const choice = choicesByKey.get(row.sourceKey);
    const source: ExperimentMetricSource = choice ? { ...choice.source } : { kind: 'manual' };
    const rawTarget = row.targetValue.trim();
    let targetValue: number | string | undefined;
    if (rawTarget) {
      const numeric = Number(rawTarget.replace(',', '.'));
      targetValue = Number.isFinite(numeric) && /^-?\d+(?:[.,]\d+)?$/.test(rawTarget) ? numeric : rawTarget;
    }
    const rawTargetPerKg = (row.targetPerKg || '').trim().replace(',', '.');
    const numericTargetPerKg = rawTargetPerKg ? Number(rawTargetPerKg) : NaN;
    const targetPerKg =
      Number.isFinite(numericTargetPerKg) && numericTargetPerKg > 0
        ? Math.round(numericTargetPerKg * 1000) / 1000
        : undefined;
    const unit = row.unit.trim() || (row.valueType === 'boolean' ? 'да/нет' : 'ед.');
    const metric: ExperimentMetric = {
      ...(row.id ? { id: row.id } : {}),
      name: row.name.trim(),
      unit,
      type: row.type || (role === 'factor' ? 'custom' : 'performance'),
      valueType: row.valueType,
      source,
      ...(targetValue !== undefined ? { targetValue } : {}),
      ...(role === 'factor' && targetPerKg !== undefined ? { targetPerKg } : {}),
      ...(row.lowerBetter !== undefined ? { lowerBetter: Boolean(row.lowerBetter) } : {}),
      ...(role === 'factor' && row.required ? { required: true } : {}),
    };
    return metric;
  };

  const assembleFromDescription = async () => {
    const text = aiIdea.trim();
    if (!text) {
      setAiError('Опишите идею или протокол: что проверяете, на какой срок, какие факторы и напоминания.');
      return;
    }
    if (aiBusy) return;
    setAiBusy(true);
    setAiError('');
    try {
      const res = await apiFetch('/api/ai/lab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          today,
          userProfile: labData.user,
          experiments: initial ? [initial] : [],
          customMetrics: labData.customMetrics || [],
          sourcesSummary: buildLabSourceSummary(labData),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const fallback =
          res.status === 503
            ? 'ИИ недоступен: на сервере не настроен ключ. Поля ниже работают вручную.'
            : res.status === 502
              ? 'ИИ вернул ответ в неожиданном формате. Попробуйте ещё раз или заполните поля вручную.'
              : 'Не удалось получить ответ ИИ. Поля ниже работают вручную.';
        setAiError(String(data?.message || fallback));
        return;
      }
      const actions = sanitizeLabAiActions(Array.isArray(data?.actions) ? data.actions : [], {
        experiments: initial ? [initial] : [],
        customMetrics: labData.customMetrics || [],
        today,
      });
      const createAction = actions.find(
        (action): action is Extract<typeof action, { type: 'create_experiment' }> =>
          action.type === 'create_experiment',
      );
      const updateAction = actions.find(
        (action): action is Extract<typeof action, { type: 'update_experiment' }> =>
          action.type === 'update_experiment' && Boolean(initial) && action.experimentId === initial?.id,
      );
      let rawExperiment: Partial<Experiment> | null = null;
      if (createAction) {
        rawExperiment = createAction.experiment as unknown as Partial<Experiment>;
      } else if (updateAction && initial) {
        const patch = updateAction.patch;
        rawExperiment = {
          ...initial,
          ...patch,
          title: patch.title || initial.title,
          hypothesis: patch.hypothesis !== undefined ? patch.hypothesis : initial.hypothesis,
          design: patch.design || initial.design,
          startDate: patch.startDate || initial.startDate,
          endDate: patch.endDate || initial.endDate,
          durationDays: patch.durationDays ?? initial.durationDays,
          baselineDays: patch.baselineDays ?? initial.baselineDays,
          expectedEffect:
            patch.expectedEffect !== undefined ? patch.expectedEffect : initial.expectedEffect,
          tags: patch.tags || initial.tags,
          notes: patch.notes !== undefined ? patch.notes : initial.notes,
          status: patch.status || initial.status,
          dependentMetric: patch.dependentMetric || initial.dependentMetric,
          independentMetrics: patch.independentMetrics || initial.independentMetrics,
          additionalMetrics:
            patch.additionalMetrics !== undefined ? patch.additionalMetrics : initial.additionalMetrics,
          comparisonDays:
            patch.comparisonDays !== undefined ? patch.comparisonDays : initial.comparisonDays,
          reminders: patch.reminders || initial.reminders,
        };
      }
      if (!rawExperiment) {
        const reply = String(data?.reply || '').trim().slice(0, 500);
        setAiError(
          reply
            ? `ИИ не собрал исследование, а ответил: «${reply}». Уточните описание или заполните поля вручную.`
            : 'ИИ не собрал параметры исследования. Опишите подробнее или заполните поля вручную.',
        );
        return;
      }
      const normalized =
        normalizeExperiment(
          {
            ...rawExperiment,
            id: initial?.id || rawExperiment.id || newLabId('exp'),
            status: rawExperiment.status === 'active' ? 'active' : initial ? initial.status : 'active',
            dailyLogs: initial?.dailyLogs || {},
            phases: undefined,
            createdAt: initial?.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          { today },
        ) || null;
      if (!normalized || !normalized.dependentMetric?.name) {
        setAiError('ИИ вернул неполные параметры (нет названия или результата). Заполните поля вручную.');
        return;
      }
      const assembled = stateFromExperiment(normalized, today, choices);
      setForm({
        ...assembled,
        templateId: undefined,
        status: initial ? (initial.status === 'active' ? 'active' : 'draft') : 'active',
        ...(isRepeat && repeatFrom
          ? {
              seriesId: form.seriesId || repeatFrom.seriesId || newLabId('ser'),
              seriesTitle: form.seriesTitle || repeatFrom.seriesTitle || repeatFrom.title || '',
              attemptNumber: clampAttempt(form.attemptNumber || 2),
              repeatOf: repeatFrom.id,
              status: 'active' as const,
            }
          : {}),
        linkedCycleId: form.linkedCycleId || assembled.linkedCycleId,
        linkedCycleTitle: form.linkedCycleTitle || assembled.linkedCycleTitle,
      });
      setAiAssembled(true);
      setError('');
    } catch (err: any) {
      setAiError(err?.message || 'Не удалось связаться с ИИ. Поля ниже работают вручную.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const title = form.title.trim();
    if (!title) {
      setError('Введите название исследования.');
      return;
    }
    if (!form.dependent.name.trim()) {
      setError('Укажите результат — что вы измеряете.');
      return;
    }
    const factors = form.factors.filter((row) => row.name.trim());
    const additionalMetrics = form.additionalMetrics
      .filter((row) => row.name.trim())
      .slice(0, 5)
      .map((row) => toMetric(row, 'additional'));
    const comparisonDays = Math.min(
      90,
      Math.max(0, Math.round(Number(form.comparisonDays) || 0)),
    );
    const reminderIntervalDays = Math.min(
      30,
      Math.max(1, Math.round(Number(form.reminderIntervalDays) || 2)),
    );
    const reminderWeekdays = normalizeWeekdays(form.reminderWeekdays);
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(form.startDate) ? form.startDate : today;
    const duration = Math.min(365, Math.max(1, Math.round(Number(form.durationDays) || 1)));
    const end = addDaysToKey(startDate, duration - 1);
    const tags = Array.from(
      new Set(
        form.tags
          .split(/[,\n]/)
          .map((tag) => tag.trim().toLowerCase())
          .filter(Boolean),
      ),
    ).slice(0, 8);
    const baselineDays =
      form.design === 'continuous'
        ? 0
        : Math.min(
            duration,
            Math.max(0, Math.round(Number(form.baselineDays) || defaultBaselineDays(form.design, duration))),
          );
    const nowIso = new Date().toISOString();
    const effectiveSeriesTitle = form.seriesTitle.replace(/\s+/g, ' ').trim().slice(0, 140);
    const effectiveChangeNote = form.changeNote.replace(/\s+/g, ' ').trim().slice(0, 400);
    const linkedCycleIdValue = form.linkedCycleId.trim().slice(0, 100) || undefined;

    let seriesIdValue: string | undefined;
    let seriesTitleValue: string;
    if (isRepeat) {
      seriesIdValue =
        form.seriesId || repeatContext?.seriesId || repeatFrom?.seriesId || newLabId('ser');
      seriesTitleValue =
        effectiveSeriesTitle || repeatFrom?.seriesTitle || repeatFrom?.title || '';
    } else {
      seriesIdValue = initial?.seriesId || prefill?.seriesId || form.seriesId || undefined;
      seriesTitleValue = effectiveSeriesTitle || initial?.seriesTitle || prefill?.seriesTitle || '';
    }
    const repeatOfValue = isRepeat
      ? repeatFrom?.id
      : initial?.repeatOf || prefill?.repeatOf || form.repeatOf || undefined;
    const seriesActive = Boolean(
      isRepeat || repeatOfValue || seriesIdValue || seriesTitleValue,
    );
    const attemptNumberValue = seriesActive
      ? clampAttempt(initial?.attemptNumber ?? form.attemptNumber)
      : undefined;
    const changeNoteValue =
      effectiveChangeNote || initial?.changeNote || prefill?.changeNote || undefined;
    const bundleId = initial?.bundleId || (!isRepeat ? prefill?.bundleId : undefined);
    const bundleTitle = initial?.bundleTitle || (!isRepeat ? prefill?.bundleTitle : undefined);

    const next: Experiment = {
      id: isEdit && initial ? initial.id : newLabId('exp'),
      title: title.slice(0, 140),
      hypothesis: form.hypothesis.trim().slice(0, 800),
      design: form.design,
      startDate,
      endDate: end,
      durationDays: duration,
      baselineDays,
      phases: computeExperimentPhases(form.design, startDate, end, baselineDays),
      expectedEffect: form.expectedEffect.trim().slice(0, 300),
      tags,
      notes: form.notes.trim().slice(0, 2000),
      dependentMetric: toMetric(form.dependent, 'outcome'),
      additionalMetrics,
      independentMetrics: factors.map((row) => toMetric(row, 'factor')),
      comparisonDays,
      dailyLogs: isEdit && initial ? initial.dailyLogs || {} : {},
      status: isEdit && initial ? initial.status : form.status,
      reminders: {
        enabled: form.reminderEnabled,
        time: form.reminderTime || '20:00',
        ...(form.reminderSchedule !== 'daily' ? { schedule: form.reminderSchedule } : {}),
        ...(form.reminderSchedule === 'weekdays' ? { weekdays: reminderWeekdays } : {}),
        ...(form.reminderSchedule === 'interval' ? { intervalDays: reminderIntervalDays } : {}),
      },
      ...(isEdit && initial?.protocolChanges?.length ? { protocolChanges: initial.protocolChanges } : {}),
      ...(isEdit && initial?.baselineValue !== undefined ? { baselineValue: initial.baselineValue } : {}),
      ...(isEdit && initial?.aiConclusion !== undefined ? { aiConclusion: initial.aiConclusion } : {}),
      ...(isEdit && initial?.aiConclusions ? { aiConclusions: initial.aiConclusions } : {}),
      ...(isEdit && initial?.completedAt ? { completedAt: initial.completedAt } : {}),
      ...(isEdit && initial?.archivedAt ? { archivedAt: initial.archivedAt } : {}),
      ...(bundleId ? { bundleId } : {}),
      ...(bundleTitle ? { bundleTitle } : {}),
      ...(seriesIdValue ? { seriesId: seriesIdValue } : {}),
      ...(seriesTitleValue ? { seriesTitle: seriesTitleValue } : {}),
      ...(repeatOfValue ? { repeatOf: repeatOfValue } : {}),
      ...(attemptNumberValue !== undefined ? { attemptNumber: attemptNumberValue } : {}),
      ...(changeNoteValue ? { changeNote: changeNoteValue } : {}),
      ...(linkedCycleIdValue ? { linkedCycleId: linkedCycleIdValue } : {}),
      createdAt: isEdit && initial?.createdAt ? initial.createdAt : nowIso,
      updatedAt: nowIso,
    };
    setSaving(true);
    try {
      await onSubmit(next);
    } catch (err: any) {
      setError(err?.message || 'Не удалось сохранить исследование.');
      setSaving(false);
    }
  };

  const designLabel = EXPERIMENT_DESIGN_LABELS[form.design] || form.design;

  return (
    <LabModal
      title={wizardTitle}
      subtitle={wizardSubtitle}
      icon={
        isRepeat ? (
          <Repeat2 className="w-4 h-4 text-cyan-400" />
        ) : (
          <FlaskConical className="w-4 h-4 text-cyan-400" />
        )
      }
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      footer={
        <div className="flex items-center justify-between gap-2">
          {error ? (
            <p className="text-[11px] text-rose-400 font-semibold flex-1">{error}</p>
          ) : (
            <p className="text-[10px] text-slate-500 flex-1">
              Данные сохраняются в облаке; расчёты идут только по реальным замерам.
            </p>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white"
          >
            Отмена
          </button>
          <button
            type="submit"
            form="lab-experiment-form"
            disabled={saving}
            className="px-5 py-2 rounded-xl text-xs font-bold text-slate-950 bg-cyan-400 hover:bg-cyan-300 disabled:opacity-60 transition"
          >
            {saving
              ? 'Сохраняем…'
              : isEdit
                ? 'Сохранить изменения'
                : isRepeat
                  ? `Запустить попытку ${clampAttempt(form.attemptNumber)}`
                  : form.status === 'active'
                    ? 'Создать и начать'
                    : 'Сохранить черновик'}
          </button>
        </div>
      }
    >
      <form id="lab-experiment-form" onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div
          data-wizard-ai
          className="p-3 rounded-xl bg-indigo-500/[0.07] border border-indigo-500/25 space-y-2"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-200">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            Собрать по описанию (ИИ)
          </div>
          <textarea
            value={aiIdea}
            onChange={(event) => {
              setAiIdea(event.target.value);
              setAiError('');
            }}
            rows={2}
            maxLength={2000}
            data-wizard-ai-input
            placeholder="Например: цикл Смолова по жиму 8 недель, питание с белком 1.6 г/кг, сон 7.5+ часов, креатин и кофеин; сравнить жим, приседания, подтягивания и вес тела с последним месяцем"
            aria-label="Описание исследования для ИИ"
            className={`${inputCls} resize-none`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-wizard-ai-assemble
              onClick={() => void assembleFromDescription()}
              disabled={aiBusy || saving}
              className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-400 text-slate-950 hover:bg-indigo-300 disabled:opacity-50 transition flex items-center gap-1.5"
            >
              {aiBusy ? 'Собираем…' : 'Заполнить поля'}
            </button>
            <span className="text-[10px] text-slate-400 leading-relaxed">
              ИИ заполнит название, срок, результат, факторы, доп. результаты и напоминания — вы сможете всё
              поправить. Если ИИ недоступен, заполните поля вручную ниже.
            </span>
          </div>
          {aiError && (
            <p data-wizard-ai-error className="text-[11px] text-amber-200 leading-relaxed">
              {aiError}
            </p>
          )}
          {aiAssembled && !aiError && (
            <p data-wizard-ai-done className="text-[11px] text-emerald-300 leading-relaxed">
              Поля заполнены из описания — проверьте и поправьте ниже перед сохранением.
            </p>
          )}
        </div>

        {effectiveMode === 'new' && (
          <div>
            <LabFieldLabel
              label="Быстрый старт из шаблона (можно поправить)"
              helpKey="template"
              className="mb-1"
            />
            <div className="flex flex-wrap gap-1.5">
              {EXPERIMENT_TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => applyTemplate(template.id)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition text-left ${
                    form.templateId === template.id
                      ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {template.title}
                </button>
              ))}
            </div>
          </div>
        )}

        {isRepeat && repeatFrom && (
          <div
            data-repeat-block
            className="p-3 rounded-xl bg-cyan-500/5 border border-cyan-500/25 space-y-2.5"
          >
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-cyan-200">
              <Repeat2 className="w-3.5 h-3.5 shrink-0" />
              Повтор серии
              <span className="text-slate-400 font-normal truncate">
                · исходное исследование: «{repeatFrom.title}»
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <LabFieldLabel
                  label="Название серии"
                  htmlFor="lab-wizard-series-title"
                  helpKey="repeatSeries"
                />
                <input
                  id="lab-wizard-series-title"
                  type="text"
                  value={form.seriesTitle}
                  onChange={(event) => update({ seriesTitle: event.target.value })}
                  maxLength={140}
                  placeholder="Например: Сон и сила жима"
                  className={inputCls}
                />
              </div>
              <div>
                <LabFieldLabel
                  label="Номер попытки"
                  htmlFor="lab-wizard-attempt"
                  helpKey="repeatAttempt"
                />
                <input
                  id="lab-wizard-attempt"
                  type="number"
                  min={1}
                  max={99}
                  value={form.attemptNumber}
                  onChange={(event) => update({ attemptNumber: clampAttempt(event.target.value) })}
                  className={inputCls}
                />
              </div>
            </div>
            <div>
              <LabFieldLabel
                label="Что изменилось в протоколе (необязательно)"
                htmlFor="lab-wizard-change-note"
                helpKey="changeNote"
              />
              <textarea
                id="lab-wizard-change-note"
                value={form.changeNote}
                onChange={(event) => update({ changeNote: event.target.value })}
                rows={2}
                maxLength={400}
                placeholder="Например: увеличил длительность до 21 дня, добавил фактор «кофеин»…"
                className={`${inputCls} resize-none`}
              />
            </div>
            <p className="text-[10px] text-slate-400 leading-relaxed">
              Новая попытка сохранится в той же серии; изменение протокола и комментарий попадут в
              сравнение попыток. Прошлые замеры не копируются.
            </p>
          </div>
        )}

        {form.linkedCycleId && (
          <div
            data-linked-cycle-id={form.linkedCycleId}
            className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/25 flex flex-wrap items-start justify-between gap-2 text-[11px] text-emerald-200"
          >
            <div className="flex items-start gap-1.5 min-w-0 flex-1">
              <Layers className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <LabFieldLabel
                className="min-w-0 flex-1"
                labelClassName="text-[11px] text-emerald-200 truncate"
                helpKey="linkedCycle"
                label={
                  <span className="truncate">
                    Связано с циклом: <strong>{form.linkedCycleTitle || form.linkedCycleId}</strong>
                  </span>
                }
              />
            </div>
            {!isRepeat && (
              <button
                type="button"
                onClick={() => update({ linkedCycleId: '', linkedCycleTitle: '' })}
                className="text-[10px] font-semibold text-slate-400 hover:text-white px-2 py-1 rounded-lg hover:bg-slate-800"
              >
                Отвязать
              </button>
            )}
          </div>
        )}

        {isEdit &&
          initial &&
          (initial.bundleTitle || initial.seriesTitle || initial.linkedCycleId) && (
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
              {initial.bundleTitle && (
                <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700">
                  Пакет: {initial.bundleTitle}
                </span>
              )}
              {initial.seriesTitle && (
                <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700">
                  Серия: {initial.seriesTitle} · попытка {initial.attemptNumber || 1}
                </span>
              )}
              {initial.linkedCycleId && (
                <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700">
                  Цикл: {initial.linkedCycleId}
                </span>
              )}
            </div>
          )}

        <div>
          <LabFieldLabel label="Название исследования" htmlFor="lab-wizard-title" helpKey="title" />
          <input
            id="lab-wizard-title"
            type="text"
            value={form.title}
            onChange={(event) => update({ title: event.target.value })}
            placeholder="Например: Сон 7,5+ часов → сила в жиме лёжа"
            className={inputCls}
            maxLength={140}
            autoFocus
          />
        </div>

        <div>
          <LabFieldLabel
            label="Гипотеза: если …, то …"
            htmlFor="lab-wizard-hypothesis"
            helpKey="hypothesis"
          />
          <textarea
            id="lab-wizard-hypothesis"
            value={form.hypothesis}
            onChange={(event) => update({ hypothesis: event.target.value })}
            placeholder="Если спать не меньше 7,5 часов, то расчётный 1ПМ в жиме лёжа будет выше."
            rows={2}
            className={`${inputCls} resize-none`}
            maxLength={800}
          />
        </div>

        <div>
          <LabFieldLabel label="Дизайн исследования" helpKey="design" className="mb-1" />
          <div className="grid grid-cols-3 gap-1.5">
            {EXPERIMENT_DESIGNS.map((design) => (
              <button
                key={design}
                type="button"
                onClick={() => changeDesign(design)}
                className={`px-2 py-2 rounded-xl border text-[11px] font-bold transition ${
                  form.design === design
                    ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {EXPERIMENT_DESIGN_LABELS[design]}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-slate-400 mt-1.5 leading-relaxed">
            {EXPERIMENT_DESIGN_HINTS[form.design]}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div>
            <LabFieldLabel label="Старт" htmlFor="lab-wizard-start" helpKey="start" />
            <input
              id="lab-wizard-start"
              type="date"
              value={form.startDate}
              onChange={(event) => update({ startDate: event.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <LabFieldLabel
              label="Длительность, дней"
              htmlFor="lab-wizard-duration"
              helpKey="duration"
            />
            <input
              id="lab-wizard-duration"
              type="number"
              min={1}
              max={365}
              value={form.durationDays}
              onChange={(event) => {
                const value = Math.max(1, Math.min(365, Math.round(Number(event.target.value) || 1)));
                update({ durationDays: value });
              }}
              className={inputCls}
            />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 mb-1">Финиш</div>
            <div className="px-3 py-2 rounded-xl bg-slate-900/70 border border-slate-800 text-xs text-slate-300 font-mono">
              {endDate}
            </div>
          </div>
          {form.design === 'continuous' ? (
            <div>
              <LabFieldLabel label="Базовый период" helpKey="baseline" />
              <div className="px-3 py-2 rounded-xl bg-slate-900/70 border border-slate-800 text-[11px] text-slate-400">
                не нужен
              </div>
            </div>
          ) : (
            <div>
              <LabFieldLabel
                label="База (A), дней"
                htmlFor="lab-wizard-baseline"
                helpKey="baseline"
              />
              <input
                id="lab-wizard-baseline"
                type="number"
                min={form.design === 'aba' ? 1 : 1}
                max={Math.max(1, form.durationDays - 1)}
                value={form.baselineDays}
                onChange={(event) =>
                  update({ baselineDays: Math.max(0, Math.round(Number(event.target.value) || 0)) })
                }
                className={inputCls}
              />
            </div>
          )}
        </div>

        {protocolProfile && (
          <div
            data-protocol-recommendation={protocolProfile.id}
            className="p-3 rounded-xl bg-cyan-500/[0.06] border border-cyan-500/25 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-cyan-200">
                <Info className="w-3.5 h-3.5 shrink-0" />
                Рекомендация: {protocolProfile.label}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={applyRecommendation}
                  data-apply-recommendation
                  className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 transition"
                >
                  Поставить рекомендованные
                </button>
                <button
                  type="button"
                  onClick={() => setShowProtocolWhy((value) => !value)}
                  aria-expanded={showProtocolWhy}
                  data-protocol-why-toggle
                  className="px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-slate-900 text-slate-300 border border-slate-700 hover:border-cyan-500/50 hover:text-cyan-200 transition"
                >
                  Почему столько?
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-200 leading-relaxed">
              {EXPERIMENT_DESIGN_LABELS[protocolProfile.design]} ·{' '}
              {formatProfileDuration(protocolProfile)}
              {protocolProfile.design === 'continuous'
                ? ' · база не нужна'
                : ` · база ${formatProfileBaseline(protocolProfile)}`}
            </p>
            <p className="text-[10px] text-slate-500 leading-relaxed">
              Ориентир для планирования наблюдения, а не медицинская рекомендация и не гарантия эффекта.
            </p>
            {showProtocolWhy && (
              <div
                data-protocol-why
                className="pt-2 border-t border-cyan-500/20 space-y-1.5 text-[11px] text-slate-300 leading-relaxed"
              >
                <p>{protocolProfile.why}</p>
                <p>{protocolProfile.baselineWhy}</p>
              </div>
            )}
          </div>
        )}

        {warnings.length > 0 && (
          <div data-protocol-warnings className="space-y-1.5">
            {warnings.map((warning) => (
              <div
                key={warning.id}
                data-protocol-warning={warning.id}
                className={`flex items-start gap-2 p-2.5 rounded-xl border text-[11px] leading-relaxed ${
                  warning.tone === 'amber'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    : 'bg-slate-900/60 border-slate-700 text-slate-300'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{warning.text}</span>
              </div>
            ))}
          </div>
        )}

        {phasesPreview.length > 0 && (
          <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800">
            <div className="flex items-center gap-1.5 text-[10px] uppercase font-bold text-slate-400 mb-1.5">
              <Layers className="w-3.5 h-3.5 text-cyan-400" />
              Фазы · {designLabel}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {phasesPreview.map((phase) => (
                <span
                  key={phase.id}
                  className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[10px] text-slate-300"
                >
                  <strong className="text-cyan-300">{phase.label}</strong>: {phase.startDate} — {phase.endDate}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <LabFieldLabel
              label="Результат (зависимый показатель)"
              helpKey="outcome"
              className="mb-0"
            />
            <span className="text-[10px] text-slate-500 shrink-0">что измеряем</span>
          </div>
          {renderMetricFields('outcome', form.dependent, 0)}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <LabFieldLabel
              label="Факторы (что проверяем / наблюдаем)"
              helpKey="factors"
              className="mb-0"
            />
            <button
              type="button"
              onClick={addFactor}
              disabled={form.factors.length >= 5}
              className="text-[10px] font-bold px-2 py-1 rounded-lg bg-slate-800 text-cyan-300 hover:bg-slate-700 disabled:opacity-40 flex items-center gap-1"
            >
              <Plus className="w-3 h-3" />
              Фактор
            </button>
          </div>
          {form.factors.length === 0 && (
            <p className="text-[11px] text-slate-500 p-3 rounded-xl border border-dashed border-slate-800">
              Факторов нет — можно просто наблюдать результат и добавлять заметки. Для проверки связи добавьте хотя бы один фактор.
            </p>
          )}
          {form.factors.map((row, index) => renderMetricFields('factor', row, index))}
        </div>

        <div className="space-y-2" data-additional-metrics>
          <div className="flex items-center justify-between gap-2">
            <LabFieldLabel
              label="Дополнительные результаты (упражнения, InBody)"
              helpKey="additionalMetrics"
              className="mb-0"
            />
            <button
              type="button"
              data-add-additional
              onClick={addAdditional}
              disabled={form.additionalMetrics.length >= 5}
              className="text-[10px] font-bold px-2 py-1 rounded-lg bg-slate-800 text-cyan-300 hover:bg-slate-700 disabled:opacity-40 flex items-center gap-1"
            >
              <Plus className="w-3 h-3" />
              Результат
            </button>
          </div>
          <p className="text-[10px] text-slate-500 leading-relaxed">
            Например, жим ногами, подтягивания и ключевые показатели InBody (вес, мышцы, процент жира).
            Они считаются отдельно от основного результата; для сравнения с периодом до старта укажите
            окно ниже.
          </p>
          {form.additionalMetrics.length === 0 && (
            <p className="text-[11px] text-slate-500 p-2.5 rounded-xl border border-dashed border-slate-800">
              Доп. результатов пока нет — добавлять необязательно.
            </p>
          )}
          {form.additionalMetrics.map((row, index) => renderMetricFields('additional', row, index))}
        </div>

        <div>
          <LabFieldLabel
            label="Сравнить с периодом до старта, дней (0 — не сравнивать)"
            htmlFor="lab-wizard-comparison-days"
            helpKey="comparisonDays"
          />
          <input
            id="lab-wizard-comparison-days"
            type="number"
            min={0}
            max={90}
            value={form.comparisonDays}
            onChange={(event) =>
              update({
                comparisonDays: Math.max(0, Math.min(90, Math.round(Number(event.target.value) || 0))),
              })
            }
            className={inputCls}
          />
          <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
            Данные приложения (вес, обхваты, замеры InBody и т.п.) за указанное число дней до старта
            станут базой для описательного сравнения. Прошлые условия могли отличаться.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <LabFieldLabel
              label="Ожидаемый эффект"
              htmlFor="lab-wizard-effect"
              helpKey="expectedEffect"
            />
            <input
              id="lab-wizard-effect"
              type="text"
              value={form.expectedEffect}
              onChange={(event) => update({ expectedEffect: event.target.value })}
              placeholder="Например: рост 1ПМ в дни хорошего сна"
              className={inputCls}
              maxLength={300}
            />
          </div>
          <div>
            <LabFieldLabel
              label="Теги (через запятую)"
              htmlFor="lab-wizard-tags"
              helpKey="tags"
            />
            <input
              id="lab-wizard-tags"
              type="text"
              value={form.tags}
              onChange={(event) => update({ tags: event.target.value })}
              placeholder="сон, сила, добавки"
              className={inputCls}
            />
          </div>
        </div>

        <div>
          <LabFieldLabel
            label="Заметки к протоколу"
            htmlFor="lab-wizard-notes"
            helpKey="notes"
          />
          <textarea
            id="lab-wizard-notes"
            value={form.notes}
            onChange={(event) => update({ notes: event.target.value })}
            placeholder="Что нельзя менять по ходу, как считать дни, особенности замера…"
            rows={2}
            className={`${inputCls} resize-none`}
            maxLength={2000}
          />
        </div>

        <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <input
              id="lab-wizard-reminder"
              type="checkbox"
              checked={form.reminderEnabled}
              onChange={(event) => update({ reminderEnabled: event.target.checked })}
              className="accent-cyan-500 shrink-0"
            />
            <LabFieldLabel
              className="min-w-0 flex-1"
              labelClassName="text-[11px] text-slate-300 select-none"
              helpKey="reminder"
              label={
                <label htmlFor="lab-wizard-reminder" className="cursor-pointer">
                  Напоминать в Telegram, если день не отмечен
                </label>
              }
            />
            <input
              type="time"
              value={form.reminderTime}
              onChange={(event) => update({ reminderTime: event.target.value })}
              aria-label="Время напоминания"
              disabled={!form.reminderEnabled}
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-white disabled:opacity-40"
            />
          </div>
          {form.reminderEnabled && (
            <div className="pl-5 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="lab-wizard-reminder-schedule" className="text-[10px] text-slate-400">
                  Расписание
                </label>
                <select
                  id="lab-wizard-reminder-schedule"
                  value={form.reminderSchedule}
                  onChange={(event) =>
                    update({
                      reminderSchedule: normalizeReminderSchedule(event.target.value),
                    })
                  }
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-white"
                >
                  <option value="daily">Каждый день</option>
                  <option value="weekdays">По дням недели</option>
                  <option value="interval">Каждые N дней</option>
                </select>
                {form.reminderSchedule === 'interval' && (
                  <span className="flex items-center gap-1 text-[10px] text-slate-400">
                    раз в
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={form.reminderIntervalDays}
                      onChange={(event) =>
                        update({
                          reminderIntervalDays: Math.max(
                            1,
                            Math.min(30, Math.round(Number(event.target.value) || 2)),
                          ),
                        })
                      }
                      aria-label="Интервал напоминаний в днях"
                      className="w-14 bg-slate-950 border border-slate-700 rounded-lg px-1.5 py-1 text-[11px] text-white"
                    />
                    дн.
                  </span>
                )}
              </div>
              {form.reminderSchedule === 'weekdays' && (
                <div className="flex flex-wrap gap-1">
                  {REMINDER_WEEKDAYS.map((day) => {
                    const active = normalizeWeekdays(form.reminderWeekdays).includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        aria-pressed={active}
                        data-reminder-weekday={day.value}
                        onClick={() => toggleReminderWeekday(day.value)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition ${
                          active
                            ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                            : 'bg-slate-950 border-slate-700 text-slate-400'
                        }`}
                      >
                        {day.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {!initial && (
          <div>
            <LabFieldLabel label="После создания" helpKey="afterCreate" className="mb-1" />
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => update({ status: 'draft' })}
                className={`px-2 py-2 rounded-xl border text-[11px] font-bold transition ${
                  form.status === 'draft'
                    ? 'bg-slate-700/50 border-slate-500 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}
              >
                Черновик
              </button>
              <button
                type="button"
                onClick={() => update({ status: 'active' })}
                className={`px-2 py-2 rounded-xl border text-[11px] font-bold transition flex items-center justify-center gap-1 ${
                  form.status === 'active'
                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                    : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}
              >
                <ArrowRight className="w-3 h-3" />
                Активный — начать сегодня
              </button>
            </div>
          </div>
        )}
      </form>
    </LabModal>
  );
};
