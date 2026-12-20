/**
 * Мастер создания и редактирования N=1-исследования.
 * Гибкие поля, дизайн continuous / A–B / A–B–A, свои и приложенческие источники.
 */
import React, { useMemo, useState } from 'react';
import { FlaskConical, Plus, Trash2, ArrowRight, Layers, Clock } from 'lucide-react';
import type {
  Experiment,
  ExperimentDesign,
  ExperimentMetric,
  ExperimentMetricSource,
  ExperimentMetricValueType,
} from '../../types';
import type { LabAppData } from '../../lib/labSources';
import {
  LAB_SOURCE_GROUP_LABELS,
  labSourceChoiceFromSource,
  listAvailableSources,
  type LabSourceChoice,
  type LabSourceGroup,
} from '../../lib/labSources';
import {
  EXPERIMENT_DESIGNS,
  EXPERIMENT_DESIGN_HINTS,
  EXPERIMENT_DESIGN_LABELS,
  EXPERIMENT_TEMPLATES,
  METRIC_VALUE_TYPE_LABELS,
  addDaysToKey,
  computeExperimentPhases,
  createExperimentFromTemplate,
  defaultBaselineDays,
  experimentPhases,
} from '../../lib/labModel';
import { LabModal } from './labUi';

interface MetricRow {
  key: string;
  id?: string;
  name: string;
  unit: string;
  valueType: ExperimentMetricValueType;
  targetValue: string;
  sourceKey: string;
  type: string;
  lowerBetter?: boolean;
  required?: boolean;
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
  status: 'draft' | 'active';
  dependent: MetricRow;
  factors: MetricRow[];
  templateId?: string;
}

export interface LabExperimentWizardProps {
  initial?: Experiment | null;
  /** id шаблона для быстрого старта нового исследования. */
  initialTemplateId?: string;
  today: string;
  labData: LabAppData;
  onClose: () => void;
  onSubmit: (experiment: Experiment) => Promise<void> | void;
}

const inputCls =
  'w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500';
const labelCls = 'text-[10px] uppercase font-bold text-slate-400 block mb-1';

let rowSeq = 0;
function nextRowKey(): string {
  rowSeq += 1;
  return `row_${Date.now().toString(36)}_${rowSeq}`;
}

function emptyRow(role: 'outcome' | 'factor'): MetricRow {
  return {
    key: nextRowKey(),
    name: '',
    unit: '',
    valueType: 'number',
    targetValue: '',
    sourceKey: '',
    type: role === 'outcome' ? 'performance' : 'custom',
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
  role: 'outcome' | 'factor',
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
    sourceKey: sourceChoiceKey(metric.source, choices),
    type: metric.type || (role === 'outcome' ? 'performance' : 'custom'),
    lowerBetter: metric.lowerBetter,
    required: metric.required,
  };
}

function stateFromExperiment(
  experiment: Experiment,
  today: string,
  choices: LabSourceChoice[],
  includeStatus: boolean,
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
    status: experiment.status === 'active' ? 'active' : 'draft',
    dependent: metricToRow(experiment.dependentMetric, 'outcome', choices),
    factors: (experiment.independentMetrics || []).length
      ? experiment.independentMetrics.map((metric) => metricToRow(metric, 'factor', choices))
      : [emptyRow('factor')],
    templateId: undefined,
  };
}

function initialFormState(
  initial: Experiment | null | undefined,
  today: string,
  choices: LabSourceChoice[],
  templateId?: string,
): WizardFormState {
  if (initial) return stateFromExperiment(initial, today, choices, false);
  if (templateId) {
    const template = EXPERIMENT_TEMPLATES.find((item) => item.id === templateId);
    if (template) {
      const created = createExperimentFromTemplate(template, { today });
      const state = stateFromExperiment(created, today, choices, true);
      return { ...state, status: 'active', templateId: template.id };
    }
  }
  const row = emptyRow('factor');
  return {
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
    status: 'draft',
    dependent: emptyRow('outcome'),
    factors: [row],
    templateId: undefined,
  };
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
    ? [initial.dependentMetric, ...(initial.independentMetrics || [])].filter(Boolean)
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
  today,
  labData,
  onClose,
  onSubmit,
}) => {
  const choices = useMemo(() => buildWizardChoices(labData, initial), [labData, initial]);
  const choicesByKey = useMemo(() => new Map(choices.map((choice) => [choice.key, choice])), [choices]);
  const [form, setForm] = useState<WizardFormState>(() =>
    initialFormState(initial, today, choices, initialTemplateId),
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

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

  const applySource = (role: 'outcome' | 'factor', rowKey: string, sourceKey: string) => {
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
    else update({ factors: form.factors.map((row) => (row.key === rowKey ? applyRow(row) : row)) });
  };

  const updateRow = (role: 'outcome' | 'factor', rowKey: string, patch: Partial<MetricRow>) => {
    if (role === 'outcome') update({ dependent: { ...form.dependent, ...patch } });
    else update({ factors: form.factors.map((row) => (row.key === rowKey ? { ...row, ...patch } : row)) });
  };

  const addFactor = () => {
    if (form.factors.length >= 5) return;
    update({ factors: [...form.factors, emptyRow('factor')] });
  };

  const removeFactor = (rowKey: string) => {
    update({ factors: form.factors.filter((row) => row.key !== rowKey) });
  };

  const applyTemplate = (templateId: string) => {
    const template = EXPERIMENT_TEMPLATES.find((item) => item.id === templateId);
    if (!template) return;
    const created = createExperimentFromTemplate(template, { today });
    const next = stateFromExperiment(created, today, choices, true);
    setForm({ ...next, status: 'active', templateId });
    setError('');
  };

  const changeDesign = (design: ExperimentDesign) => {
    update({
      design,
      baselineDays: design === 'continuous' ? 0 : defaultBaselineDays(design, Math.max(1, form.durationDays || 1)),
    });
  };

  const renderMetricFields = (role: 'outcome' | 'factor', row: MetricRow, index: number) => {
    const grouped = GROUP_ORDER.map((group) => ({
      group,
      items: choices.filter((choice) => choice.group === group),
    })).filter((entry) => entry.items.length > 0);
    const canRemove = role === 'factor' && form.factors.length > 1;
    return (
      <div
        key={row.key}
        className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2"
      >
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold text-slate-500 shrink-0">
            {role === 'outcome' ? '🎯' : `${index + 1}.`}
          </span>
          <input
            type="text"
            value={row.name}
            onChange={(event) => updateRow(role, row.key, { name: event.target.value })}
            placeholder={
              role === 'outcome'
                ? 'Например: Жим лёжа · 1ПМ, качество сна, боль в плече'
                : 'Например: сон, вода, креатин, кофеин'
            }
            aria-label={role === 'outcome' ? 'Название показателя результата' : `Название фактора ${index + 1}`}
            className={inputCls}
          />
          {canRemove && (
            <button
              type="button"
              onClick={() => removeFactor(row.key)}
              aria-label={`Удалить фактор ${index + 1}`}
              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-900 shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className={labelCls}>Единица</label>
            <input
              type="text"
              value={row.unit}
              onChange={(event) => updateRow(role, row.key, { unit: event.target.value })}
              placeholder={row.valueType === 'boolean' ? 'да/нет' : 'кг, ч, баллы'}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Тип</label>
            <select
              value={row.valueType}
              onChange={(event) => {
                const valueType = event.target.value as ExperimentMetricValueType;
                updateRow(role, row.key, {
                  valueType,
                  unit: valueType === 'boolean' ? 'да/нет' : row.unit === 'да/нет' ? '' : row.unit,
                });
              }}
              aria-label={role === 'outcome' ? 'Тип значения результата' : `Тип фактора ${index + 1}`}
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
            <label className={labelCls}>Цель / ориентир</label>
            <input
              type="text"
              value={row.targetValue}
              onChange={(event) => updateRow(role, row.key, { targetValue: event.target.value })}
              placeholder="необязательно"
              className={inputCls}
            />
          </div>
        </div>
        <div>
          <label className={labelCls}>Источник данных</label>
          <select
            value={row.sourceKey}
            onChange={(event) => applySource(role, row.key, event.target.value)}
            aria-label={role === 'outcome' ? 'Источник результата' : `Источник фактора ${index + 1}`}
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
          <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={Boolean(row.lowerBetter)}
              onChange={(event) => updateRow(role, row.key, { lowerBetter: event.target.checked })}
              className="accent-cyan-500"
            />
            Меньше — лучше (боль, время, пульс)
          </label>
        )}
        {role === 'factor' && (
          <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={Boolean(row.required)}
              onChange={(event) => updateRow(role, row.key, { required: event.target.checked })}
              className="accent-cyan-500"
            />
            Отмечать обязательно в ежедневном чек-ине
          </label>
        )}
      </div>
    );
  };

  const toMetric = (row: MetricRow, role: 'outcome' | 'factor'): ExperimentMetric => {
    const choice = choicesByKey.get(row.sourceKey);
    const source: ExperimentMetricSource = choice ? { ...choice.source } : { kind: 'manual' };
    const rawTarget = row.targetValue.trim();
    let targetValue: number | string | undefined;
    if (rawTarget) {
      const numeric = Number(rawTarget.replace(',', '.'));
      targetValue = Number.isFinite(numeric) && /^-?\d+(?:[.,]\d+)?$/.test(rawTarget) ? numeric : rawTarget;
    }
    const unit = row.unit.trim() || (row.valueType === 'boolean' ? 'да/нет' : 'ед.');
    const metric: ExperimentMetric = {
      ...(row.id ? { id: row.id } : {}),
      name: row.name.trim(),
      unit,
      type: row.type || (role === 'outcome' ? 'performance' : 'custom'),
      valueType: row.valueType,
      source,
      ...(targetValue !== undefined ? { targetValue } : {}),
      ...(row.lowerBetter !== undefined ? { lowerBetter: Boolean(row.lowerBetter) } : {}),
      ...(role === 'factor' && row.required ? { required: true } : {}),
    };
    return metric;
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
    const next: Experiment = {
      id: initial?.id || `exp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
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
      independentMetrics: factors.map((row) => toMetric(row, 'factor')),
      dailyLogs: initial?.dailyLogs || {},
      status: initial ? initial.status : form.status,
      reminders: { enabled: form.reminderEnabled, time: form.reminderTime || '20:00' },
      ...(initial?.baselineValue !== undefined ? { baselineValue: initial.baselineValue } : {}),
      ...(initial?.aiConclusion !== undefined ? { aiConclusion: initial.aiConclusion } : {}),
      ...(initial?.aiConclusions ? { aiConclusions: initial.aiConclusions } : {}),
      ...(initial?.completedAt ? { completedAt: initial.completedAt } : {}),
      ...(initial?.archivedAt ? { archivedAt: initial.archivedAt } : {}),
      createdAt: initial?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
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
      title={initial ? 'Изменить исследование' : 'Новое исследование N=1'}
      subtitle="Опишите гипотезу, выберите срок, результат и факторы. Всё можно изменить позже."
      icon={<FlaskConical className="w-4 h-4 text-cyan-400" />}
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
              : initial
                ? 'Сохранить изменения'
                : form.status === 'active'
                  ? 'Создать и начать'
                  : 'Сохранить черновик'}
          </button>
        </div>
      }
    >
      <form id="lab-experiment-form" onSubmit={handleSubmit} className="space-y-4 text-xs">
        {!initial && (
          <div>
            <div className={labelCls}>Быстрый старт из шаблона (можно поправить)</div>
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

        <div>
          <label className={labelCls} htmlFor="lab-wizard-title">Название исследования</label>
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
          <label className={labelCls} htmlFor="lab-wizard-hypothesis">Гипотеза: если …, то …</label>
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
          <div className={labelCls}>Дизайн исследования</div>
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
            <label className={labelCls} htmlFor="lab-wizard-start">Старт</label>
            <input
              id="lab-wizard-start"
              type="date"
              value={form.startDate}
              onChange={(event) => update({ startDate: event.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="lab-wizard-duration">Длительность, дней</label>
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
            <div className={labelCls}>Финиш</div>
            <div className="px-3 py-2 rounded-xl bg-slate-900/70 border border-slate-800 text-xs text-slate-300 font-mono">
              {endDate}
            </div>
          </div>
          {form.design === 'continuous' ? (
            <div>
              <div className={labelCls}>Базовый период</div>
              <div className="px-3 py-2 rounded-xl bg-slate-900/70 border border-slate-800 text-[11px] text-slate-400">
                не нужен
              </div>
            </div>
          ) : (
            <div>
              <label className={labelCls} htmlFor="lab-wizard-baseline">База (A), дней</label>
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
          <div className="flex items-center justify-between">
            <div className={labelCls}>Результат (зависимый показатель)</div>
            <span className="text-[10px] text-slate-500">что измеряем</span>
          </div>
          {renderMetricFields('outcome', form.dependent, 0)}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className={labelCls}>Факторы (что проверяем / наблюдаем)</div>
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label className={labelCls} htmlFor="lab-wizard-effect">Ожидаемый эффект</label>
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
            <label className={labelCls} htmlFor="lab-wizard-tags">Теги (через запятую)</label>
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
          <label className={labelCls} htmlFor="lab-wizard-notes">Заметки к протоколу</label>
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

        <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-wrap items-center gap-3">
          <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.reminderEnabled}
              onChange={(event) => update({ reminderEnabled: event.target.checked })}
              className="accent-cyan-500"
            />
            Напоминать в Telegram, если день не отмечен
          </label>
          <input
            type="time"
            value={form.reminderTime}
            onChange={(event) => update({ reminderTime: event.target.value })}
            aria-label="Время напоминания"
            disabled={!form.reminderEnabled}
            className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-white disabled:opacity-40"
          />
        </div>

        {!initial && (
          <div>
            <div className={labelCls}>После создания</div>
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
