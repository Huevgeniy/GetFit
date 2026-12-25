/**
 * Ежедневный чек-ин: один или сразу все активные эксперименты за дату.
 * Значения из приложения подставляются автоматически, но пользователь
 * видит их, может поправить вручную или оставить пустыми. Сохраняется
 * только подтверждённое; удаление логов — только вручную.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ClipboardCheck, RefreshCw, Trash2 } from 'lucide-react';
import type { Experiment, ExperimentMetric, ExperimentMetricValueType } from '../../types';
import type { LabAppData } from '../../lib/labSources';
import { autofillExperimentForDate } from '../../lib/labSources';
import { apiFetch } from '../../lib/api';
import {
  EXPERIMENT_STATUS_LABELS,
  additionalOutcomeRawValue,
  coerceMetricValue,
  describeMetricTarget,
  isExperimentDay,
  latestBodyWeightKg,
  metricRawValue,
} from '../../lib/labModel';
import {
  LAB_CONFOUNDERS,
  LAB_CONFOUNDER_GROUPS,
  getLabConfounder,
  normalizeConfounders,
  type LabConfounderGroup,
} from '../../lib/labCatalog';
import { formatLongDate } from './labUi';
import { LabModal } from './labUi';

type DraftSource = 'app' | 'manual' | 'ai';

interface DraftField {
  raw: string;
  source?: DraftSource;
}

interface ExperimentDraft {
  outcome: DraftField;
  /** Дополнительные результаты (упражнения, показатели InBody и т.п.). */
  outcomes: Record<string, DraftField>;
  factors: Record<string, DraftField>;
  notes: string;
  confounders: string[];
}

interface ConfounderSuggestion {
  id: string;
  label: string;
  shortLabel: string;
  question: string;
  hint?: string;
  groupLabel?: string;
}

interface ConfounderSuggestionState {
  loading: boolean;
  items: ConfounderSuggestion[];
  note: string;
  aiAvailable?: boolean;
  aiProvider?: string;
  error?: string;
}

export interface LabCheckinSavePayload {
  experimentId: string;
  date: string;
  independentValues: Record<string, number | boolean | string>;
  dependentValue?: number | boolean | string;
  outcomeValues?: Record<string, number | boolean | string>;
  notes?: string;
  sources?: Record<string, 'app' | 'manual' | 'ai'>;
  confounders?: string[];
}

export interface LabCheckinModalProps {
  experiments: Experiment[];
  initialDate: string;
  today: string;
  labData: LabAppData;
  onClose: () => void;
  onSave: (payload: LabCheckinSavePayload) => Promise<void> | void;
  onDeleteLog?: (experimentId: string, date: string) => Promise<void> | void;
  onSaved?: (savedCount: number, removedCount: number) => void;
}

function factorKey(metric: ExperimentMetric): string {
  return metric.id || metric.name;
}

function rawFromValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

function valueTypeOf(metric: ExperimentMetric): ExperimentMetricValueType {
  return metric.valueType || 'number';
}

function blankDraft(experiment: Experiment): ExperimentDraft {
  const factors: Record<string, DraftField> = {};
  for (const metric of experiment.independentMetrics || []) {
    factors[factorKey(metric)] = { raw: '' };
  }
  const outcomes: Record<string, DraftField> = {};
  for (const metric of experiment.additionalMetrics || []) {
    outcomes[factorKey(metric)] = { raw: '' };
  }
  return { outcome: { raw: '' }, outcomes, factors, notes: '', confounders: [] };
}

function buildDraft(experiment: Experiment, date: string, labData: LabAppData): ExperimentDraft {
  const log = experiment.dailyLogs?.[date];
  const autofill = autofillExperimentForDate(experiment, date, labData);
  const existingOutcome = rawFromValue(log?.dependentValue);
  const outcome: DraftField =
    existingOutcome !== ''
      ? { raw: existingOutcome, source: log?.sources?.outcome || 'manual' }
      : autofill.dependentValue !== undefined
        ? { raw: rawFromValue(autofill.dependentValue), source: 'app' }
        : { raw: '' };

  const outcomes: Record<string, DraftField> = {};
  for (const metric of experiment.additionalMetrics || []) {
    const key = factorKey(metric);
    const existing = log ? rawFromValue(additionalOutcomeRawValue(log, metric)) : '';
    if (existing !== '') {
      outcomes[key] = { raw: existing, source: log?.sources?.[key] || 'manual' };
      continue;
    }
    const autoValue = autofill.additionalValues?.[key];
    if (autoValue !== undefined) {
      outcomes[key] = { raw: rawFromValue(autoValue), source: 'app' };
      continue;
    }
    outcomes[key] = { raw: '' };
  }

  const factors: Record<string, DraftField> = {};
  for (const metric of experiment.independentMetrics || []) {
    const key = factorKey(metric);
    const existing = log ? rawFromValue(metricRawValue(log, metric)) : '';
    if (existing !== '') {
      factors[key] = { raw: existing, source: log?.sources?.[key] || 'manual' };
      continue;
    }
    const autoValue = autofill.independentValues[key];
    if (autoValue !== undefined) {
      factors[key] = { raw: rawFromValue(autoValue), source: 'app' };
      continue;
    }
    factors[key] = { raw: '' };
  }
  return {
    outcome,
    outcomes,
    factors,
    notes: log?.notes || '',
    confounders: normalizeConfounders(log?.confounders),
  };
}

function buildAllDrafts(experiments: Experiment[], date: string, labData: LabAppData): Record<string, ExperimentDraft> {
  const drafts: Record<string, ExperimentDraft> = {};
  for (const experiment of experiments) {
    drafts[experiment.id] = buildDraft(experiment, date, labData);
  }
  return drafts;
}

function draftHasContent(draft: ExperimentDraft | undefined): boolean {
  if (!draft) return false;
  if (draft.outcome.raw !== '') return true;
  if (Object.values(draft.outcomes || {}).some((field) => field?.raw !== '')) return true;
  if (Object.values(draft.factors).some((field) => field.raw !== '')) return true;
  if (draft.notes.trim() !== '') return true;
  return draft.confounders.length > 0;
}

function collectPayload(experiment: Experiment, draft: ExperimentDraft) {
  const independentValues: Record<string, number | boolean | string> = {};
  const outcomeValues: Record<string, number | boolean | string> = {};
  const sources: Record<string, 'app' | 'manual' | 'ai'> = {};
  for (const metric of experiment.independentMetrics || []) {
    const key = factorKey(metric);
    const field = draft.factors[key];
    if (!field || field.raw === '') continue;
    const coerced = coerceMetricValue(metric, field.raw);
    if (coerced === null) continue;
    independentValues[key] = coerced;
    if (field.source) sources[key] = field.source;
  }
  for (const metric of experiment.additionalMetrics || []) {
    const key = factorKey(metric);
    const field = draft.outcomes?.[key];
    if (!field || field.raw === '') continue;
    const coerced = coerceMetricValue(metric, field.raw);
    if (coerced === null) continue;
    outcomeValues[key] = coerced;
    if (field.source) sources[key] = field.source;
  }
  let dependentValue: number | boolean | string | undefined;
  if (draft.outcome.raw !== '') {
    const coerced = coerceMetricValue(experiment.dependentMetric, draft.outcome.raw);
    if (coerced !== null) {
      dependentValue = coerced;
      if (draft.outcome.source) sources.outcome = draft.outcome.source;
    }
  }
  const notes = draft.notes.trim();
  const confounders = normalizeConfounders(draft.confounders);
  return {
    independentValues,
    ...(dependentValue !== undefined ? { dependentValue } : {}),
    ...(Object.keys(outcomeValues).length ? { outcomeValues } : {}),
    ...(notes ? { notes } : {}),
    ...(Object.keys(sources).length ? { sources } : {}),
    confounders,
  };
}

const inputCls =
  'w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500 disabled:opacity-50';

const SourceHint: React.FC<{ source?: DraftSource }> = ({ source }) => {
  if (source === 'app') {
    return (
      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0">
        из приложения
      </span>
    );
  }
  if (source === 'ai') {
    return (
      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 shrink-0">
        из ИИ
      </span>
    );
  }
  if (source === 'manual') {
    return (
      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 shrink-0">
        вручную
      </span>
    );
  }
  return null;
};

export const LabCheckinModal: React.FC<LabCheckinModalProps> = ({
  experiments,
  initialDate,
  today,
  labData,
  onClose,
  onSave,
  onDeleteLog,
  onSaved,
}) => {
  const maxDate = today || initialDate;
  const safeInitialDate = initialDate <= maxDate ? initialDate : maxDate;
  const [date, setDate] = useState(safeInitialDate);
  const [drafts, setDrafts] = useState<Record<string, ExperimentDraft>>(() =>
    buildAllDrafts(experiments, safeInitialDate, labData),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [suggestionsByExperiment, setSuggestionsByExperiment] = useState<
    Record<string, ConfounderSuggestionState>
  >({});
  const suggestionSeqRef = useRef(0);

  const existingByExperiment = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const experiment of experiments) map[experiment.id] = Boolean(experiment.dailyLogs?.[date]);
    return map;
  }, [experiments, date]);

  const autofillByExperiment = useMemo(() => {
    const map: Record<string, ReturnType<typeof autofillExperimentForDate>> = {};
    for (const experiment of experiments) map[experiment.id] = autofillExperimentForDate(experiment, date, labData);
    return map;
  }, [experiments, date, labData]);

  const weightKg = useMemo(() => latestBodyWeightKg(labData, today), [labData, today]);

  // Подсказки исказителей по реальным данным дня (заметка и значения).
  // Сервер только предлагает вопросы; отметка ставится в черновик и
  // сохраняется лишь после подтверждения кнопкой «Сохранить».
  const draftSignature = useMemo(
    () =>
      experiments
        .map((experiment) => {
          const draft = drafts[experiment.id];
          if (!draft) return `${experiment.id}:`;
          const payload = collectPayload(experiment, draft);
          return JSON.stringify([
            experiment.id,
            date,
            payload.notes || '',
            payload.dependentValue ?? null,
            payload.outcomeValues || {},
            payload.independentValues,
            payload.confounders,
          ]);
        })
        .join('|'),
    [experiments, drafts, date],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const seq = ++suggestionSeqRef.current;
    const targets: Array<{ experiment: Experiment; payload: ReturnType<typeof collectPayload> }> = [];
    for (const experiment of experiments) {
      if (!isExperimentDay(experiment, date)) continue;
      const draft = drafts[experiment.id];
      if (!draft) continue;
      const payload = collectPayload(experiment, draft);
      const hasData =
        payload.dependentValue !== undefined ||
        Object.keys(payload.outcomeValues || {}).length > 0 ||
        Object.keys(payload.independentValues).length > 0 ||
        Boolean(payload.notes) ||
        payload.confounders.length > 0;
      if (hasData) targets.push({ experiment, payload });
    }
    setSuggestionsByExperiment((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const experiment of experiments) {
        const hasTarget = targets.some((item) => item.experiment.id === experiment.id);
        const current = prev[experiment.id];
        if (hasTarget) {
          if (!current || !current.loading) {
            next[experiment.id] = {
              ...(current || { items: [], note: '' }),
              loading: true,
              error: undefined,
            };
            changed = true;
          }
        } else if (current && (current.items.length > 0 || current.loading || current.note)) {
          next[experiment.id] = { loading: false, items: [], note: '' };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    if (!targets.length) return;
    const timer = window.setTimeout(async () => {
      for (const target of targets) {
        try {
          const res = await apiFetch('/api/ai/lab/confounders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              experimentId: target.experiment.id,
              experiment: target.experiment,
              date,
              today,
              notes: target.payload.notes || '',
              dependentValue: target.payload.dependentValue,
              independentValues: target.payload.independentValues,
              confounders: target.payload.confounders,
              userProfile: labData?.user,
            }),
          });
          const data = await res.json().catch(() => null);
          if (seq !== suggestionSeqRef.current) return;
          if (!res.ok) {
            setSuggestionsByExperiment((prev) => ({
              ...prev,
              [target.experiment.id]: {
                loading: false,
                items: [],
                note: '',
                ...(res.status >= 500
                  ? { error: String(data?.message || 'Не удалось получить подсказки.') }
                  : {}),
              },
            }));
            continue;
          }
          const items: ConfounderSuggestion[] = Array.isArray(data?.suggestions)
            ? data.suggestions
                .filter(
                  (item: any) =>
                    item && typeof item.id === 'string' && typeof item.question === 'string',
                )
                .map((item: any) => ({
                  id: item.id,
                  label: String(item.label || item.shortLabel || item.id),
                  shortLabel: String(item.shortLabel || item.label || item.id),
                  question: String(item.question || '').slice(0, 240),
                  hint: typeof item.hint === 'string' ? item.hint : undefined,
                  groupLabel: typeof item.groupLabel === 'string' ? item.groupLabel : undefined,
                }))
                .slice(0, 8)
            : [];
          setSuggestionsByExperiment((prev) => ({
            ...prev,
            [target.experiment.id]: {
              loading: false,
              items,
              note: String(data?.note || '').slice(0, 400),
              aiAvailable: Boolean(data?.aiAvailable),
              aiProvider: String(data?.aiProvider || ''),
            },
          }));
        } catch {
          if (seq !== suggestionSeqRef.current) return;
          setSuggestionsByExperiment((prev) => ({
            ...prev,
            [target.experiment.id]: { loading: false, items: [], note: '' },
          }));
        }
      }
    }, 500);
    return () => window.clearTimeout(timer);
    // Зависимость — сигнатура реальных данных черновика; объекты experiments/labData стабильны при вводе.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftSignature]);

  const changeDate = (nextDate: string) => {
    if (!nextDate) return;
    const next = nextDate > maxDate ? maxDate : nextDate;
    setDate(next);
    setDrafts(buildAllDrafts(experiments, next, labData));
    setError('');
  };

  const updateOutcome = (experimentId: string, raw: string) => {
    setDrafts((prev) => ({
      ...prev,
      [experimentId]: {
        ...(prev[experimentId] || {
          outcome: { raw: '' },
          outcomes: {},
          factors: {},
          notes: '',
          confounders: [],
        }),
        outcome: { raw, source: raw === '' ? undefined : 'manual' },
      },
    }));
    setError('');
  };

  const updateOutcomeValue = (experimentId: string, key: string, raw: string) => {
    setDrafts((prev) => {
      const current = prev[experimentId] || {
        outcome: { raw: '' },
        outcomes: {},
        factors: {},
        notes: '',
        confounders: [],
      };
      return {
        ...prev,
        [experimentId]: {
          ...current,
          outcomes: { ...(current.outcomes || {}), [key]: { raw, source: raw === '' ? undefined : 'manual' } },
        },
      };
    });
    setError('');
  };

  const updateFactor = (experimentId: string, key: string, raw: string) => {
    setDrafts((prev) => {
      const current = prev[experimentId] || {
        outcome: { raw: '' },
        outcomes: {},
        factors: {},
        notes: '',
        confounders: [],
      };
      return {
        ...prev,
        [experimentId]: {
          ...current,
          factors: { ...current.factors, [key]: { raw, source: raw === '' ? undefined : 'manual' } },
        },
      };
    });
    setError('');
  };

  const updateNotes = (experimentId: string, notes: string) => {
    setDrafts((prev) => {
      const current = prev[experimentId] || {
        outcome: { raw: '' },
        outcomes: {},
        factors: {},
        notes: '',
        confounders: [],
      };
      return { ...prev, [experimentId]: { ...current, notes } };
    });
  };

  const toggleConfounder = (experimentId: string, id: string) => {
    setDrafts((prev) => {
      const current = prev[experimentId] || {
        outcome: { raw: '' },
        outcomes: {},
        factors: {},
        notes: '',
        confounders: [],
      };
      const selected = current.confounders.includes(id)
        ? current.confounders.filter((item) => item !== id)
        : normalizeConfounders([...current.confounders, id]);
      return { ...prev, [experimentId]: { ...current, confounders: selected } };
    });
    setError('');
  };

  const handleDeleteCard = async (experiment: Experiment) => {
    if (!onDeleteLog) return;
    const ok = window.confirm(
      `Удалить замер «${experiment.title}» за ${formatLongDate(date)}? Это действие нельзя отменить.`,
    );
    if (!ok) return;
    setBusy(true);
    setError('');
    try {
      await onDeleteLog(experiment.id, date);
      setDrafts((prev) => ({ ...prev, [experiment.id]: blankDraft(experiment) }));
      onSaved?.(0, 1);
    } catch (err: any) {
      setError(err?.message || 'Не удалось удалить замер.');
    } finally {
      setBusy(false);
    }
  };

  const pendingCount = experiments.filter((experiment) => {
    if (!isExperimentDay(experiment, date)) return false;
    const draft = drafts[experiment.id];
    return draftHasContent(draft) || Boolean(existingByExperiment[experiment.id]);
  }).length;

  const handleSave = async () => {
    if (busy) return;
    setError('');
    let savedCount = 0;
    let removedCount = 0;
    setBusy(true);
    try {
      for (const experiment of experiments) {
        if (!isExperimentDay(experiment, date)) continue;
        const draft = drafts[experiment.id];
        if (!draft) continue;
        const existing = Boolean(existingByExperiment[experiment.id]);
        const hasContent = draftHasContent(draft);
        if (!hasContent && !existing) continue;
        if (!hasContent && existing) {
          if (!onDeleteLog) continue;
          await onDeleteLog(experiment.id, date);
          removedCount += 1;
          continue;
        }
        const payload = collectPayload(experiment, draft);
        const hasAnyValue =
          payload.dependentValue !== undefined ||
          Object.keys(payload.outcomeValues || {}).length > 0 ||
          Object.keys(payload.independentValues).length > 0 ||
          Boolean(payload.notes) ||
          payload.confounders.length > 0;
        if (!hasAnyValue) continue;
        await onSave({ experimentId: experiment.id, date, ...payload });
        savedCount += 1;
      }
      if (!savedCount && !removedCount) {
        setError('Пока нечего сохранять: заполните хотя бы одно поле.');
        setBusy(false);
        return;
      }
      onSaved?.(savedCount, removedCount);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Не удалось сохранить замеры.');
      setBusy(false);
    }
  };

  const renderValueControl = (
    experiment: Experiment,
    metric: ExperimentMetric,
    field: DraftField | undefined,
    onChange: (raw: string) => void,
    ariaLabel: string,
    disabled: boolean,
    compact?: boolean,
  ) => {
    const current = field?.raw || '';
    const valueType = valueTypeOf(metric);
    if (valueType === 'boolean') {
      return (
        <select
          value={current}
          onChange={(event) => onChange(event.target.value)}
          aria-label={ariaLabel}
          disabled={disabled}
          className={`${inputCls} ${compact ? '' : 'text-center'} font-bold ${current !== '' ? 'text-cyan-300' : 'text-slate-500'}`}
        >
          <option value="">—</option>
          <option value="true">Да</option>
          <option value="false">Нет</option>
        </select>
      );
    }
    return (
      <input
        type="number"
        inputMode="decimal"
        step="any"
        value={current}
        onChange={(event) => onChange(event.target.value)}
        aria-label={ariaLabel}
        placeholder={valueType === 'scale' ? '1–10' : '—'}
        disabled={disabled}
        className={`${inputCls} font-bold ${compact ? '' : ''} ${
          current !== '' ? 'text-cyan-300' : 'text-slate-400'
        }`}
      />
    );
  };

  const single = experiments.length === 1;

  return (
    <LabModal
      title={single ? 'Замер за дату' : 'Ежедневный чек-ин'}
      subtitle="Проверьте автозаполнение, поправьте вручную и подтвердите. Пустые поля не сохраняются."
      icon={<ClipboardCheck className="w-4 h-4 text-cyan-400" />}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      footer={
        <div className="space-y-2">
          {error && <p className="text-[11px] text-rose-400 font-semibold">{error}</p>}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-500">
              {pendingCount > 0
                ? `К сохранению: ${pendingCount} ${pendingCount === 1 ? 'исследование' : 'исследований'}`
                : 'Нет заполненных полей'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={busy}
                className="px-5 py-2 rounded-xl text-xs font-bold text-slate-950 bg-cyan-400 hover:bg-cyan-300 disabled:opacity-60 transition flex items-center gap-1.5"
              >
                {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                {busy ? 'Сохраняем…' : single ? 'Сохранить замер' : 'Сохранить отмеченные'}
              </button>
            </div>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-slate-900/70 border border-slate-800">
          <label htmlFor="lab-checkin-date" className="text-[11px] font-bold text-slate-300">
            Дата замера
          </label>
          <input
            id="lab-checkin-date"
            type="date"
            value={date}
            max={maxDate}
            onChange={(event) => changeDate(event.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
          />
          <span className="text-[10px] text-slate-500">
            {formatLongDate(date)} · можно заполнить пропущенный день
          </span>
        </div>

        {experiments.map((experiment) => {
          const draft = drafts[experiment.id] || blankDraft(experiment);
          const inRange = isExperimentDay(experiment, date);
          const existing = Boolean(existingByExperiment[experiment.id]);
          const auto = autofillByExperiment[experiment.id];
          const autoCount =
            (draft.outcome.source === 'app' ? 1 : 0) +
            Object.values(draft.factors).filter((field) => field?.source === 'app').length +
            Object.values(draft.outcomes || {}).filter((field) => field?.source === 'app').length;
          const missingNames = [
            ...(draft.outcome.raw === '' && auto?.missing.includes(experiment.dependentMetric.name)
              ? [experiment.dependentMetric.name]
              : []),
            ...(experiment.independentMetrics || [])
              .filter((metric) => {
                const field = draft.factors[factorKey(metric)];
                return (field?.raw || '') === '' && auto?.missing.includes(metric.name);
              })
              .map((metric) => metric.name),
            ...(experiment.additionalMetrics || [])
              .filter((metric) => {
                const field = draft.outcomes?.[factorKey(metric)];
                return (field?.raw || '') === '' && auto?.missing.includes(metric.name);
              })
              .map((metric) => metric.name),
          ];
          const outcomeValueType = valueTypeOf(experiment.dependentMetric);
          const outcomeTargetText = describeMetricTarget(experiment.dependentMetric, weightKg);

          return (
            <div
              key={experiment.id}
              className={`p-3.5 rounded-2xl border space-y-3 ${
                inRange ? 'bg-[#0e141b] border-slate-800' : 'bg-slate-900/40 border-slate-800/70 opacity-80'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-xs font-bold text-white leading-snug">{experiment.title}</h4>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                      {EXPERIMENT_STATUS_LABELS[experiment.status] || experiment.status}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {experiment.startDate} — {experiment.endDate}
                    </span>
                    {existing && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        уже есть замер за эту дату
                      </span>
                    )}
                  </div>
                </div>
                {existing && onDeleteLog && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteCard(experiment)}
                    disabled={busy}
                    aria-label={`Удалить замер «${experiment.title}» за ${date}`}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800 shrink-0 disabled:opacity-50"
                    title="Удалить замер за эту дату"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {!inRange && (
                <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300">
                  Дата {formatLongDate(date)} вне периода исследования ({experiment.startDate} — {experiment.endDate}). Выберите другую дату, чтобы отметить этот эксперимент.
                </div>
              )}

              {inRange && (
                <>
                  {(autoCount > 0 || missingNames.length > 0) && (
                    <div className="text-[10px] text-slate-400 leading-relaxed flex flex-wrap gap-x-3 gap-y-1">
                      {autoCount > 0 && (
                        <span className="text-cyan-300">Автозаполнено из приложения: {autoCount} пол.</span>
                      )}
                      {missingNames.length > 0 && (
                        <span>Нет данных приложения: {missingNames.join(', ')} — можно вписать вручную.</span>
                      )}
                    </div>
                  )}

                  <div className="space-y-2">
                    {(experiment.independentMetrics || []).map((metric) => {
                      const key = factorKey(metric);
                      const field = draft.factors[key];
                      const targetText = describeMetricTarget(metric, weightKg);
                      const label = `${metric.name}${metric.unit ? `, ${metric.unit}` : ''}${
                        targetText ? ` · цель: ${targetText}` : ''
                      }`;
                      return (
                        <div key={key} className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`lab-checkin-${experiment.id}-${key}`}
                            className="text-[11px] text-slate-300 font-medium min-w-0 flex-1"
                            title={label}
                          >
                            <span className="block truncate">
                              {metric.name}
                              {metric.required && <span className="text-rose-400"> *</span>}
                              {metric.unit && <span className="text-slate-500"> · {metric.unit}</span>}
                            </span>
                            {targetText && (
                              <span className="block text-[10px] text-slate-500 truncate" title={targetText}>
                                Цель: {targetText}
                              </span>
                            )}
                          </label>
                          <div className="flex items-center gap-1.5 w-[58%] max-w-[230px] shrink-0">
                            <SourceHint source={field?.source} />
                            <div className="flex-1 min-w-0">
                              {renderValueControl(
                                experiment,
                                metric,
                                field,
                                (raw) => updateFactor(experiment.id, key, raw),
                                `Фактор: ${metric.name}`,
                                busy,
                                true,
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {(experiment.additionalMetrics || []).length > 0 && (
                    <div
                      data-checkin-additional-list
                      className="pt-2 border-t border-slate-800 space-y-2"
                    >
                      <div className="text-[10px] uppercase font-bold text-slate-500">
                        Дополнительные результаты
                      </div>
                      {(experiment.additionalMetrics || []).map((metric) => {
                        const key = factorKey(metric);
                        const field = draft.outcomes?.[key];
                        const targetText = describeMetricTarget(metric, weightKg);
                        const label = `${metric.name}${metric.unit ? `, ${metric.unit}` : ''}${
                          targetText ? ` · цель: ${targetText}` : ''
                        }`;
                        return (
                          <div
                            key={key}
                            data-checkin-additional={key}
                            className="flex items-center justify-between gap-2"
                          >
                            <label
                              htmlFor={`lab-checkin-additional-${experiment.id}-${key}`}
                              className="text-[11px] text-slate-300 font-medium min-w-0 flex-1"
                              title={label}
                            >
                              <span className="block truncate">
                                {metric.name}
                                {metric.unit && <span className="text-slate-500"> · {metric.unit}</span>}
                              </span>
                              {targetText && (
                                <span className="block text-[10px] text-slate-500 truncate" title={targetText}>
                                  Цель: {targetText}
                                </span>
                              )}
                            </label>
                            <div className="flex items-center gap-1.5 w-[58%] max-w-[230px] shrink-0">
                              <SourceHint source={field?.source} />
                              <div className="flex-1 min-w-0">
                                {renderValueControl(
                                  experiment,
                                  metric,
                                  field,
                                  (raw) => updateOutcomeValue(experiment.id, key, raw),
                                  `Доп. результат: ${metric.name}`,
                                  busy,
                                  true,
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-800 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`lab-checkin-outcome-${experiment.id}`}
                        className="text-[11px] font-bold text-cyan-300 min-w-0 flex-1"
                        title={
                          outcomeTargetText
                            ? `${experiment.dependentMetric.name} · цель: ${outcomeTargetText}`
                            : experiment.dependentMetric.name
                        }
                      >
                        <span className="block truncate">
                          🎯 {experiment.dependentMetric.name}
                          {experiment.dependentMetric.unit && (
                            <span className="text-slate-500 font-normal"> · {experiment.dependentMetric.unit}</span>
                          )}
                        </span>
                        {outcomeTargetText && (
                          <span className="block text-[10px] font-normal text-slate-400 truncate">
                            Цель: {outcomeTargetText}
                          </span>
                        )}
                      </label>
                      <div className="flex items-center gap-1.5 w-[58%] max-w-[230px] shrink-0">
                        <SourceHint source={draft.outcome.source} />
                        <div className="flex-1 min-w-0" id={`lab-checkin-outcome-${experiment.id}`}>
                          {renderValueControl(
                            experiment,
                            experiment.dependentMetric,
                            draft.outcome,
                            (raw) => updateOutcome(experiment.id, raw),
                            `Результат: ${experiment.dependentMetric.name}`,
                            busy,
                            true,
                          )}
                        </div>
                      </div>
                    </div>
                    {outcomeValueType === 'scale' && (
                      <p className="text-[10px] text-slate-500 text-right">Шкала 1–10</p>
                    )}

                    <div>
                      <label
                        htmlFor={`lab-checkin-notes-${experiment.id}`}
                        className="text-[10px] uppercase font-bold text-slate-500 block mb-1"
                      >
                        Заметка о дне
                      </label>
                      <input
                        id={`lab-checkin-notes-${experiment.id}`}
                        type="text"
                        value={draft.notes}
                        onChange={(event) => updateNotes(experiment.id, event.target.value)}
                        placeholder="Самочувствие, условия, что могло повлиять…"
                        maxLength={500}
                        disabled={busy}
                        className={inputCls}
                      />
                    </div>

                    <div className="space-y-2 rounded-xl bg-slate-900/60 border border-slate-800 p-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-[10px] uppercase font-bold text-slate-400">
                          Что могло повлиять (исказители)
                        </span>
                        {draft.confounders.length > 0 && (
                          <span className="text-[10px] text-amber-300 font-semibold">
                            отмечено: {draft.confounders.length}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-500 leading-relaxed">
                        Дни с исказителями не исключаются из основной статистики — помечаются и
                        учитываются отдельно в дополнительном расчёте «без явных исказителей».
                      </p>
                      <div className="space-y-2">
                        {(
                          Object.keys(LAB_CONFOUNDER_GROUPS) as LabConfounderGroup[]
                        ).map((group) => {
                          const items = LAB_CONFOUNDERS.filter((item) => item.group === group);
                          if (!items.length) return null;
                          return (
                            <div key={group} className="space-y-1">
                              <div className="text-[9px] uppercase font-bold text-slate-500">
                                {LAB_CONFOUNDER_GROUPS[group]}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {items.map((item) => {
                                  const selected = draft.confounders.includes(item.id);
                                  return (
                                    <button
                                      key={item.id}
                                      type="button"
                                      data-confounder-id={item.id}
                                      aria-pressed={selected}
                                      aria-label={`Исказитель: ${item.label}`}
                                      title={`${item.label}: ${item.hint}`}
                                      onClick={() => toggleConfounder(experiment.id, item.id)}
                                      disabled={busy}
                                      className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition disabled:opacity-50 ${
                                        selected
                                          ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                                          : 'bg-slate-950/60 border-slate-700 text-slate-300 hover:border-amber-500/40 hover:text-amber-200'
                                      }`}
                                    >
                                      {item.shortLabel}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {draft.confounders.length > 0 && (
                        <ul className="space-y-0.5">
                          {draft.confounders.map((id) => {
                            const info = getLabConfounder(id);
                            if (!info) return null;
                            return (
                              <li key={id} className="text-[10px] text-amber-200/90 leading-relaxed">
                                <strong className="text-amber-200">{info.label}:</strong> {info.hint}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    {(() => {
                      const suggestion = suggestionsByExperiment[experiment.id];
                      if (!suggestion) return null;
                      if (suggestion.loading && suggestion.items.length === 0) {
                        return (
                          <div
                            data-confounder-suggestions-loading
                            className="flex items-center gap-1.5 text-[10px] text-slate-500 px-1"
                          >
                            <RefreshCw className="w-3 h-3 animate-spin" />
                            Подбираем вопросы по данным дня…
                          </div>
                        );
                      }
                      if (suggestion.items.length === 0) {
                        if (!suggestion.note && !suggestion.error) return null;
                        return (
                          <div
                            data-confounder-suggestions
                            className="rounded-xl bg-slate-900/50 border border-slate-800 p-2.5 space-y-1"
                          >
                            {suggestion.note && (
                              <p className="text-[10px] text-slate-400 leading-relaxed">
                                {suggestion.note}
                              </p>
                            )}
                            {suggestion.error && (
                              <p className="text-[10px] text-amber-200/90 leading-relaxed">
                                {suggestion.error}
                              </p>
                            )}
                          </div>
                        );
                      }
                      return (
                        <div
                          data-confounder-suggestions
                          data-suggestions-ai={suggestion.aiAvailable ? 'true' : 'false'}
                          className="rounded-xl bg-slate-900/60 border border-cyan-500/25 p-2.5 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-[10px] uppercase font-bold text-cyan-300">
                              Подсказки по данным дня
                            </span>
                            <span className="text-[9px] text-slate-500">
                              {suggestion.aiAvailable
                                ? `ИИ · ${suggestion.aiProvider || 'ai'}`
                                : 'правила без ИИ'}
                              {' · '}ничего не сохраняется без подтверждения
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            {suggestion.items.map((item) => {
                              const selected = draft.confounders.includes(item.id);
                              const info = getLabConfounder(item.id);
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  data-suggestion-id={item.id}
                                  aria-pressed={selected}
                                  onClick={() => toggleConfounder(experiment.id, item.id)}
                                  disabled={busy}
                                  title={info?.hint || item.hint || item.label}
                                  className={`w-full text-left px-2.5 py-2 rounded-lg border transition disabled:opacity-50 ${
                                    selected
                                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-100'
                                      : 'bg-slate-950/60 border-slate-700 text-slate-200 hover:border-cyan-500/40'
                                  }`}
                                >
                                  <span className="block text-[11px] font-bold">
                                    {selected ? '✓ ' : ''}
                                    {item.label}
                                    {item.groupLabel ? (
                                      <span className="text-[9px] font-normal text-slate-500">
                                        {' '}
                                        · {item.groupLabel}
                                      </span>
                                    ) : null}
                                  </span>
                                  <span className="block text-[10px] text-slate-300 mt-0.5 leading-relaxed">
                                    {item.question}
                                  </span>
                                  <span className="block text-[9px] text-slate-500 mt-0.5">
                                    {selected
                                      ? 'Отмечено — нажмите, чтобы снять'
                                      : 'Нажмите, чтобы отметить исказитель в черновике'}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          {suggestion.note && (
                            <p className="text-[10px] text-slate-500 leading-relaxed">{suggestion.note}</p>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </LabModal>
  );
};
