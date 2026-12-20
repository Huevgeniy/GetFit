/**
 * Экран одного N=1-исследования: протокол, фазы, календарь замеров,
 * детерминированная статистика, честный вывод, ИИ-разбор и дневник.
 * Удаление замеров доступно только вручную и с подтверждением.
 */
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FlaskConical,
  History,
  Info,
  LineChart,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import type {
  Experiment,
  ExperimentAiConclusion,
  ExperimentMetric,
  ExperimentStatus,
  ProgressOpenTarget,
} from '../../types';
import type { LabAppData } from '../../lib/labSources';
import {
  EXPERIMENT_AI_DISCLAIMER,
  EXPERIMENT_DESIGN_LABELS,
  EXPERIMENT_MIN_GROUP,
  EXPERIMENT_MIN_PAIRS,
  EXPERIMENT_STATUS_LABELS,
  buildFactorSeries,
  buildHonestExperimentConclusion,
  coerceMetricValue,
  computeExperimentStats,
  experimentExportBundle,
  experimentPhases,
  experimentToCsv,
  inferMetricValueType,
  isExperimentDay,
  metricRawValue,
  phaseForDate,
  type ExperimentBooleanFactorStat,
  type ExperimentFactorStat,
  type ExperimentNumericFactorStat,
  type ExperimentStats,
} from '../../lib/labModel';
import {
  LabBadge,
  LabLineChart,
  LabModal,
  LabStatTile,
  booleanSeriesToPoints,
  downloadTextFile,
  formatCustomValue,
  formatLongDate,
  formatMetricValue,
  formatRuNumber,
  formatShortDate,
  formatSignedNumber,
  metricTypeLabel,
  progressTargetForSource,
  sourceSummary,
  weekdayShort,
  type LabChartBand,
  type LabChartPoint,
} from './labUi';

export interface LabExperimentScreenProps {
  experiment: Experiment;
  labData: LabAppData;
  today: string;
  aiAvailable?: boolean;
  analyzing?: boolean;
  onBack: () => void;
  onCheckin: (experimentId: string, date?: string) => void;
  onEdit: (experiment: Experiment) => void;
  onDuplicate: (experimentId: string) => void;
  onSetStatus: (experimentId: string, status: ExperimentStatus) => void;
  onDelete: (experiment: Experiment) => void;
  onDeleteLog: (experimentId: string, date: string) => void;
  onAnalyze: (experiment: Experiment) => void;
  onOpenProgress?: (target: Omit<ProgressOpenTarget, 'nonce'>) => void;
  onNotify?: (text: string, tone?: 'ok' | 'error' | 'info') => void;
}

const STATUS_TONES: Record<ExperimentStatus, 'cyan' | 'emerald' | 'amber' | 'slate'> = {
  draft: 'slate',
  active: 'emerald',
  paused: 'amber',
  completed: 'cyan',
  archived: 'slate',
};

const VERDICT_LABELS: Record<string, string> = {
  supports: 'Данные согласуются с гипотезой',
  against: 'Данные не согласуются с гипотезой',
  unclear: 'Описательное наблюдение',
  insufficient: 'Данных пока мало',
};

const VERDICT_TONES: Record<string, 'emerald' | 'amber' | 'cyan' | 'slate'> = {
  supports: 'emerald',
  against: 'amber',
  unclear: 'cyan',
  insufficient: 'slate',
};

const STRENGTH_LABELS: Record<string, string> = {
  strong: 'сильная',
  moderate: 'умеренная',
  weak: 'слабая',
  none: 'не выражена',
  insufficient: 'данных пока мало',
};

function phaseColor(role: string | undefined): string {
  if (role === 'baseline') return '#22d3ee';
  if (role === 'intervention') return '#a78bfa';
  if (role === 'withdrawal') return '#f59e0b';
  return '#64748b';
}

function verdictLabel(verdict: string | undefined): string {
  if (!verdict) return VERDICT_LABELS.unclear;
  return VERDICT_LABELS[verdict] || VERDICT_LABELS.unclear;
}

function verdictTone(verdict: string | undefined): 'emerald' | 'amber' | 'cyan' | 'slate' {
  if (!verdict) return VERDICT_TONES.unclear;
  return VERDICT_TONES[verdict] || VERDICT_TONES.unclear;
}

function conclusionVerdict(conclusion: ExperimentAiConclusion): string {
  if (conclusion.verdict) return conclusion.verdict;
  const statsVerdict = (conclusion.stats as ExperimentStats | undefined)?.insufficientData;
  return statsVerdict ? 'insufficient' : 'unclear';
}

function buildBands(stats: ExperimentStats): LabChartBand[] {
  return stats.phases.map((phase) => ({
    startDate: phase.startDate,
    endDate: phase.endDate,
    color: phaseColor(phase.role),
    label: `${phase.label}: ${formatShortDate(phase.startDate)} — ${formatShortDate(phase.endDate, true)}`,
  }));
}

function formatDateTime(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString('ru-RU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function safeFilePart(title: string): string {
  const clean = String(title || '')
    .toLowerCase()
    .replace(/[^a-zа-я0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return clean || 'experiment';
}

const NumericFactorBody: React.FC<{
  factor: ExperimentNumericFactorStat;
  stat: ExperimentFactorStat;
  unit: string;
}> = ({ factor, stat, unit }) => {
  const minPairs = EXPERIMENT_MIN_PAIRS;
  const rReady = factor.meetsMinimum && factor.r !== null;
  const lagReady = factor.lagPairs >= minPairs && factor.lagR !== null;
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-1.5 text-[10px]">
        <div className="p-2 rounded-lg bg-slate-900/70 border border-slate-800">
          <div className="text-slate-500">Пар «фактор — результат»</div>
          <div className="text-slate-200 font-bold">
            {factor.pairs} <span className="text-slate-500 font-normal">из {minPairs} нужных</span>
          </div>
        </div>
        <div className="p-2 rounded-lg bg-slate-900/70 border border-slate-800">
          <div className="text-slate-500">Среднее фактора</div>
          <div className="text-slate-200 font-bold">
            {formatRuNumber(factor.mean, 2)} {stat.unit}
          </div>
        </div>
      </div>
      {rReady ? (
        <div className="p-2.5 rounded-lg bg-violet-500/10 border border-violet-500/30 text-[11px] text-slate-200 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span>Корреляция Пирсона:</span>
            <strong className={factor.r! >= 0 ? 'text-cyan-300' : 'text-amber-300'}>
              r = {formatSignedNumber(factor.r, 2)}
            </strong>
            <LabBadge tone={factor.strength === 'strong' || factor.strength === 'moderate' ? 'violet' : 'slate'}>
              {STRENGTH_LABELS[factor.strength] || factor.strength}
            </LabBadge>
            <span className="text-slate-400">
              {factor.r! > 0 ? 'рост фактора — рост результата' : 'рост фактора — снижение результата'}
            </span>
          </div>
          <div className="text-[10px] text-slate-400">
            Лаг 1 день:{' '}
            {lagReady
              ? `r = ${formatSignedNumber(factor.lagR, 2)} (пар: ${factor.lagPairs})`
              : `данных пока мало (пар: ${factor.lagPairs} из ${minPairs})`}
            {' · '}Это связь, а не доказательство причинности.
          </div>
        </div>
      ) : (
        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 leading-relaxed">
          {stat.note || `Данных пока мало: пар ${factor.pairs} из ${minPairs} нужных.`}
          {factor.r !== null && factor.pairs >= 3 && (
            <span className="block text-[10px] text-amber-200/70 mt-1">
              Предварительно r = {formatSignedNumber(factor.r, 2)}, но для вывода пар пока мало.
            </span>
          )}
        </div>
      )}
    </div>
  );
};

const BooleanFactorBody: React.FC<{
  factor: ExperimentBooleanFactorStat;
  stat: ExperimentFactorStat;
  unit: string;
}> = ({ factor, stat, unit }) => {
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-1.5 text-[10px]">
        <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25">
          <div className="text-emerald-300/80">«Да» · {factor.nTrue} дн</div>
          <div className="text-slate-100 font-bold">
            {factor.meanTrue === null ? '—' : `${formatRuNumber(factor.meanTrue, 2)} ${unit}`}
          </div>
          <div className="text-slate-500">среднее результата</div>
        </div>
        <div className="p-2 rounded-lg bg-slate-900/70 border border-slate-800">
          <div className="text-slate-400">«Нет» · {factor.nFalse} дн</div>
          <div className="text-slate-100 font-bold">
            {factor.meanFalse === null ? '—' : `${formatRuNumber(factor.meanFalse, 2)} ${unit}`}
          </div>
          <div className="text-slate-500">среднее результата</div>
        </div>
      </div>
      {factor.meetsMinimum && factor.deltaAbs !== null ? (
        <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-slate-200 space-y-1">
          <div>
            При «да» результат{' '}
            <strong className={factor.deltaAbs >= 0 ? 'text-emerald-300' : 'text-amber-300'}>
              {factor.deltaAbs > 0 ? 'выше' : factor.deltaAbs < 0 ? 'ниже' : 'такой же'}
              {factor.deltaAbs !== 0
                ? ` на ${formatRuNumber(Math.abs(factor.deltaAbs), 2)} ${unit}`
                : ''}
            </strong>
            {factor.deltaPercent !== null && factor.deltaAbs !== 0
              ? ` (${formatSignedNumber(factor.deltaPercent, 1)}%)`
              : ''}
            {factor.direction === 'no_difference' ? ' — разница не выражена' : ''}.
          </div>
          <div className="text-[10px] text-slate-400">
            В каждой группе минимум {EXPERIMENT_MIN_GROUP} дней. Это сравнение групп, а не доказательство причинности.
          </div>
        </div>
      ) : (
        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 leading-relaxed">
          {stat.note || `Данных пока мало: нужно минимум ${EXPERIMENT_MIN_GROUP} дней «да» и ${EXPERIMENT_MIN_GROUP} дней «нет» с результатом.`}
        </div>
      )}
    </div>
  );
};

export const LabExperimentScreen: React.FC<LabExperimentScreenProps> = ({
  experiment,
  labData,
  today,
  aiAvailable,
  analyzing,
  onBack,
  onCheckin,
  onEdit,
  onDuplicate,
  onSetStatus,
  onDelete,
  onDeleteLog,
  onAnalyze,
  onOpenProgress,
  onNotify,
}) => {
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [showAllLogs, setShowAllLogs] = useState(false);

  const stats = useMemo(
    () => computeExperimentStats(experiment, { today }),
    [experiment, today],
  );
  const honest = useMemo(() => buildHonestExperimentConclusion(stats), [stats]);
  const bands = useMemo(() => buildBands(stats), [stats]);
  const outcome = stats.outcome;
  const phases = useMemo(() => experimentPhases(experiment), [experiment]);
  const outcomePoints = useMemo<LabChartPoint[]>(
    () => outcome.series.map((point) => ({ date: point.date, value: point.value })),
    [outcome.series],
  );
  const factorSeries = useMemo(() => {
    const map: Record<string, Array<{ date: string; value: number | boolean }>> = {};
    for (const metric of experiment.independentMetrics || []) {
      map[metric.id || metric.name] = buildFactorSeries(experiment, metric);
    }
    return map;
  }, [experiment]);

  const logs = useMemo(
    () =>
      Object.keys(experiment.dailyLogs || {})
        .sort()
        .reverse(),
    [experiment],
  );
  const visibleLogs = showAllLogs ? logs : logs.slice(0, 7);

  const conclusions = experiment.aiConclusions || [];
  const latest = conclusions[0];
  const latestStale = Boolean(latest?.dataVersion && latest.dataVersion !== stats.dataVersion);

  const elapsedPercent = Math.min(
    100,
    Math.round((stats.elapsedDays / Math.max(1, stats.durationDays)) * 100),
  );
  const notStarted = today < experiment.startDate;
  const periodFinished = today > experiment.endDate;
  const outcomeValueType = inferMetricValueType(experiment.dependentMetric);

  const outcomeProgressTarget = progressTargetForSource(
    experiment.dependentMetric.source,
    labData,
    labData.user,
  );

  const days = useMemo(() => {
    const list: string[] = [];
    const startMs = new Date(`${experiment.startDate}T00:00:00`).getTime();
    if (!Number.isFinite(startMs)) return list;
    for (let i = 0; i < stats.durationDays; i += 1) {
      const d = new Date(startMs + i * 86_400_000);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      list.push(key);
    }
    return list;
  }, [experiment.startDate, stats.durationDays]);

  const handleDelete = () => {
    const count = logs.length;
    const ok = window.confirm(
      `Удалить исследование «${experiment.title}»${count ? ` и все его замеры (${count})` : ''}? Это действие нельзя отменить.`,
    );
    if (ok) onDelete(experiment);
  };

  const handleDeleteLog = (date: string) => {
    const ok = window.confirm(
      `Удалить замер за ${formatLongDate(date)}? Это действие нельзя отменить.`,
    );
    if (ok) onDeleteLog(experiment.id, date);
  };

  const handleExportCsv = () => {
    try {
      downloadTextFile(
        `${safeFilePart(experiment.title)}-${today}.csv`,
        experimentToCsv(experiment),
        'text/csv;charset=utf-8',
      );
      onNotify?.('CSV с замерами скачан.', 'ok');
    } catch (err: any) {
      onNotify?.(err?.message || 'Не удалось выгрузить CSV.', 'error');
    }
  };

  const handleExportJson = () => {
    try {
      downloadTextFile(
        `${safeFilePart(experiment.title)}-${today}.json`,
        JSON.stringify(experimentExportBundle(experiment, stats), null, 2),
        'application/json;charset=utf-8',
      );
      onNotify?.('JSON с исследованием и статистикой скачан.', 'ok');
    } catch (err: any) {
      onNotify?.(err?.message || 'Не удалось выгрузить JSON.', 'error');
    }
  };

  const renderStatusButton = (
    status: ExperimentStatus,
    label: string,
    icon: React.ReactNode,
    className: string,
  ) => (
    <button
      key={status + label}
      type="button"
      onClick={() => onSetStatus(experiment.id, status)}
      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition flex items-center gap-1 ${className}`}
    >
      {icon}
      {label}
    </button>
  );

  const renderOutcomeValue = (value: unknown): string => {
    const coerced = coerceMetricValue(experiment.dependentMetric, value);
    return coerced === null ? '—' : formatMetricValue(coerced, experiment.dependentMetric);
  };

  return (
    <div className="space-y-4 animate-fade-in" data-experiment-id={experiment.id}>
      {/* Шапка */}
      <div className="rounded-2xl bg-[#0e141b] border border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="text-[11px] font-bold text-slate-400 hover:text-white flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-800 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            К исследованиям
          </button>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onEdit(experiment)}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 transition flex items-center gap-1"
            >
              <Pencil className="w-3 h-3" />
              Изменить
            </button>
            <button
              type="button"
              onClick={() => onDuplicate(experiment.id)}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 transition flex items-center gap-1"
            >
              <Copy className="w-3 h-3" />
              Дублировать
            </button>
            <button
              type="button"
              onClick={handleDelete}
              aria-label={`Удалить исследование «${experiment.title}»`}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-rose-500/10 text-rose-300 border border-rose-500/30 hover:bg-rose-500/20 transition flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" />
              Удалить
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <LabBadge tone={STATUS_TONES[experiment.status]}>
            <FlaskConical className="w-2.5 h-2.5" />
            {EXPERIMENT_STATUS_LABELS[experiment.status] || experiment.status}
          </LabBadge>
          <LabBadge tone="violet">
            {EXPERIMENT_DESIGN_LABELS[experiment.design || 'continuous']}
          </LabBadge>
          {experiment.tags?.map((tag) => (
            <span
              key={tag}
              className="px-2 py-0.5 rounded-full text-[10px] bg-slate-800 text-slate-300 border border-slate-700"
            >
              #{tag}
            </span>
          ))}
        </div>

        <div>
          <h1 className="text-lg font-extrabold text-white leading-tight">{experiment.title}</h1>
          {experiment.hypothesis && (
            <p className="text-xs text-slate-300 mt-1.5 italic leading-relaxed">
              «{experiment.hypothesis}»
            </p>
          )}
          {experiment.expectedEffect && (
            <p className="text-[11px] text-cyan-300/90 mt-1.5">
              Ожидаемый эффект: {experiment.expectedEffect}
            </p>
          )}
          {experiment.notes && (
            <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed whitespace-pre-line">
              Заметки к протоколу: {experiment.notes}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
          <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800">
            <div className="text-[10px] uppercase font-bold text-slate-500">Период</div>
            <div className="text-slate-200 font-bold mt-0.5">
              {formatShortDate(experiment.startDate)} — {formatShortDate(experiment.endDate, true)}
            </div>
            <div className="text-[10px] text-slate-500">{stats.durationDays} дн</div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800">
            <div className="text-[10px] uppercase font-bold text-slate-500">Прогресс периода</div>
            <div className="text-slate-200 font-bold mt-0.5">
              {notStarted
                ? `Старт ${formatShortDate(experiment.startDate, true)}`
                : periodFinished
                  ? 'Период завершён'
                  : `День ${stats.elapsedDays} из ${stats.durationDays}`}
            </div>
            <div className="h-1.5 mt-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400"
                style={{ width: `${elapsedPercent}%` }}
              />
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800">
            <div className="text-[10px] uppercase font-bold text-slate-500">Сейчас измеряем</div>
            <div className="text-cyan-300 font-bold mt-0.5 truncate">
              🎯 {experiment.dependentMetric.name}
            </div>
            <div className="text-[10px] text-slate-500">
              {metricTypeLabel(experiment.dependentMetric)}
              {experiment.dependentMetric.unit ? ` · ${experiment.dependentMetric.unit}` : ''}
              {experiment.dependentMetric.targetValue !== undefined
                ? ` · цель: ${formatCustomValue(experiment.dependentMetric.targetValue)}`
                : ''}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => onCheckin(experiment.id, today)}
            disabled={!isExperimentDay(experiment, today)}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-400 to-emerald-400 text-slate-950 hover:brightness-110 disabled:opacity-40 transition flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {experiment.dailyLogs?.[today] ? 'Изменить замер за сегодня' : 'Отметить день'}
          </button>

          {experiment.status === 'draft' &&
            renderStatusButton(
              'active',
              'Запустить',
              <Play className="w-3 h-3" />,
              'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25',
            )}
          {experiment.status === 'active' && (
            <>
              {renderStatusButton(
                'paused',
                'Пауза',
                <Pause className="w-3 h-3" />,
                'bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25',
              )}
              {renderStatusButton(
                'completed',
                'Завершить',
                <CheckCircle2 className="w-3 h-3" />,
                'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25',
              )}
            </>
          )}
          {experiment.status === 'paused' && (
            <>
              {renderStatusButton(
                'active',
                'Продолжить',
                <Play className="w-3 h-3" />,
                'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25',
              )}
              {renderStatusButton(
                'completed',
                'Завершить',
                <CheckCircle2 className="w-3 h-3" />,
                'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25',
              )}
            </>
          )}
          {experiment.status === 'completed' && (
            <>
              {renderStatusButton(
                'active',
                'Вернуть в работу',
                <RotateCcw className="w-3 h-3" />,
                'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25',
              )}
              {renderStatusButton(
                'archived',
                'В архив',
                <Archive className="w-3 h-3" />,
                'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700',
              )}
            </>
          )}
          {experiment.status === 'archived' &&
            renderStatusButton(
              'draft',
              'Вернуть в черновики',
              <RotateCcw className="w-3 h-3" />,
              'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700',
            )}

          <span className="flex-1" />
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-900 text-slate-300 border border-slate-700 hover:bg-slate-800 transition flex items-center gap-1"
          >
            <Download className="w-3 h-3" />
            CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-900 text-slate-300 border border-slate-700 hover:bg-slate-800 transition flex items-center gap-1"
          >
            <Download className="w-3 h-3" />
            JSON
          </button>
        </div>
        {!isExperimentDay(experiment, today) && experiment.status !== 'archived' && (
          <p className="text-[10px] text-amber-300/90 flex items-center gap-1.5">
            <Info className="w-3 h-3 shrink-0" />
            {notStarted
              ? 'Исследование ещё не началось — отметить сегодняшний день нельзя, но можно заполнить пропущенные даты после старта.'
              : 'Период исследования завершён — новые отметки за сегодня недоступны, но пропущенные дни можно заполнить.'}
          </p>
        )}
      </div>

      {/* Протокол: результат и факторы с источниками */}
      <section className="rounded-2xl bg-[#0e141b] border border-slate-800 p-4 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <Target className="w-3.5 h-3.5 text-cyan-400" />
          Протокол и источники данных
        </h2>
        <div className="p-3 rounded-xl bg-cyan-950/20 border border-cyan-500/25 space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] uppercase font-bold text-cyan-400">Результат</div>
              <div className="text-sm font-bold text-white">
                {experiment.dependentMetric.name}
                {experiment.dependentMetric.unit ? (
                  <span className="text-slate-400 font-normal text-xs"> · {experiment.dependentMetric.unit}</span>
                ) : null}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {metricTypeLabel(experiment.dependentMetric)}
                {experiment.dependentMetric.targetValue !== undefined
                  ? ` · цель: ${formatCustomValue(experiment.dependentMetric.targetValue)}`
                  : ''}
                {experiment.dependentMetric.lowerBetter ? ' · меньше — лучше' : ''}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Источник: {sourceSummary(labData, experiment.dependentMetric.source)}
              </div>
            </div>
            {outcomeProgressTarget && onOpenProgress && (
              <button
                type="button"
                onClick={() => onOpenProgress(outcomeProgressTarget)}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25 transition flex items-center gap-1 shrink-0"
              >
                <ArrowUpRight className="w-3 h-3" />
                Открыть в «Прогрессе»
              </button>
            )}
          </div>
        </div>

        {(experiment.independentMetrics || []).length === 0 ? (
          <div className="p-3 rounded-xl border border-dashed border-slate-700 text-[11px] text-slate-400">
            Факторы не заданы — оценивать связь не с чем. Добавьте факторы в редактировании исследования.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {(experiment.independentMetrics || []).map((metric) => {
              const target = progressTargetForSource(metric.source, labData, labData.user);
              const series = factorSeries[metric.id || metric.name] || [];
              const numericPoints = series
                .filter((point) => typeof point.value === 'number')
                .map((point) => ({ date: point.date, value: point.value as number }));
              const isBoolean = inferMetricValueType(metric) === 'boolean';
              const boolPoints = isBoolean ? booleanSeriesToPoints(series) : [];
              return (
                <div
                  key={metric.id || metric.name}
                  className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">
                        {metric.name}
                        {metric.required && <span className="text-rose-400"> *</span>}
                        {metric.unit ? (
                          <span className="text-slate-400 font-normal text-[10px]"> · {metric.unit}</span>
                        ) : null}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {metricTypeLabel(metric)}
                        {metric.targetValue !== undefined
                          ? ` · ориентир: ${formatCustomValue(metric.targetValue)}`
                          : ''}
                        {' · '}источник: {sourceSummary(labData, metric.source)}
                      </div>
                    </div>
                    {target && onOpenProgress && (
                      <button
                        type="button"
                        onClick={() => onOpenProgress(target)}
                        aria-label={`Открыть источник фактора «${metric.name}» в Прогрессе`}
                        className="p-1.5 rounded-lg bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/20 transition shrink-0"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {isBoolean
                    ? boolPoints.length >= 2 && (
                        <LabLineChart
                          points={boolPoints}
                          ariaLabel={`Фактор «${metric.name}» по дням`}
                          height={70}
                          rangeStart={experiment.startDate}
                          rangeEnd={experiment.endDate}
                          bands={bands}
                          valueFormatter={(value) => (value >= 0.5 ? 'да' : 'нет')}
                        />
                      )
                    : numericPoints.length >= 2 && (
                        <LabLineChart
                          points={numericPoints}
                          ariaLabel={`Фактор «${metric.name}» по дням`}
                          unit={metric.unit}
                          height={70}
                          rangeStart={experiment.startDate}
                          rangeEnd={experiment.endDate}
                          bands={bands}
                        />
                      )}
                  {series.length === 0 && (
                    <p className="text-[10px] text-slate-500">
                      Значений фактора пока нет — они появятся после чек-инов.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* График результата с фазами */}
      <section className="rounded-2xl bg-[#0e141b] border border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <LineChart className="w-3.5 h-3.5 text-cyan-400" />
            Динамика результата
          </h2>
          <span className="text-[10px] text-slate-500">
            Точек: {outcomePoints.length} из {stats.durationDays} дней периода
          </span>
        </div>
        <LabLineChart
          points={outcomePoints}
          ariaLabel={`График результата «${outcome.name}» по фазам`}
          unit={outcome.unit}
          rangeStart={experiment.startDate}
          rangeEnd={experiment.endDate}
          bands={bands}
          height={160}
          valueFormatter={
            outcomeValueType === 'boolean' ? (value) => (value >= 0.5 ? 'да (1)' : 'нет (0)') : undefined
          }
          emptyText="Замеров результата пока нет — отметьте первый день, и график появится."
        />
        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
          {stats.phases.map((phase) => (
            <span key={phase.id} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm inline-block"
                style={{ background: phaseColor(phase.role) }}
              />
              {phase.label}: {formatShortDate(phase.startDate)} — {formatShortDate(phase.endDate, true)}
            </span>
          ))}
        </div>
      </section>

      {/* Календарь дней */}
      <section className="rounded-2xl bg-[#0e141b] border border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <CalendarDays className="w-3.5 h-3.5 text-cyan-400" />
            Календарь замеров
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/70 inline-block" /> результат
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500/40 inline-block" /> только факторы
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm border border-amber-500/60 inline-block" /> пропуск
            </span>
          </div>
        </div>
        <p className="text-[10px] text-slate-500">
          Нажмите на день до {formatShortDate(today, true)}, чтобы внести или поправить замер. Будущие дни
          недоступны; пустые поля не сохраняются.
        </p>
        <div className="max-h-72 overflow-y-auto pr-1">
          <div className="grid grid-cols-7 sm:grid-cols-10 md:grid-cols-12 gap-1">
            {days.map((date) => {
              const log = experiment.dailyLogs?.[date];
              const coercedOutcome = log
                ? coerceMetricValue(experiment.dependentMetric, log.dependentValue)
                : null;
              const hasOutcome = coercedOutcome !== null;
              const hasFactor =
                Boolean(log) &&
                (experiment.independentMetrics || []).some(
                  (metric) => coerceMetricValue(metric, metricRawValue(log!, metric)) !== null,
                );
              const hasAny = Boolean(log) && (hasOutcome || hasFactor || Boolean(log?.notes));
              const isFuture = date > today;
              const isToday = date === today;
              const isMissed = !isFuture && !hasAny && date < today;
              const phase = phaseForDate(stats.phases, date);
              const dayNumber = Number(date.slice(8, 10));
              const valuePreview = hasOutcome
                ? formatMetricValue(coercedOutcome, experiment.dependentMetric, false)
                : hasAny
                  ? '•'
                  : '';
              const title = `${formatLongDate(date)}${phase ? ` · ${phase.label}` : ''}${
                hasOutcome
                  ? ` · ${experiment.dependentMetric.name}: ${formatMetricValue(coercedOutcome, experiment.dependentMetric)}`
                  : hasAny
                    ? ' · есть замер факторов'
                    : isFuture
                      ? ' · будущий день'
                      : isMissed
                        ? ' · пропуск'
                        : ''
              }`;
              return (
                <button
                  key={date}
                  type="button"
                  disabled={isFuture}
                  onClick={() => onCheckin(experiment.id, date)}
                  title={title}
                  aria-label={`${formatShortDate(date, true)}: ${
                    hasOutcome
                      ? formatMetricValue(coercedOutcome, experiment.dependentMetric)
                      : hasAny
                        ? 'есть замер'
                        : isFuture
                          ? 'будущий день'
                          : 'нет замера — отметить'
                  }`}
                  className={`relative p-1 rounded-lg border text-center transition min-h-[46px] flex flex-col items-center justify-center gap-0.5 ${
                    isFuture
                      ? 'bg-slate-950/30 border-slate-800/70 text-slate-600 cursor-not-allowed'
                      : hasOutcome
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25'
                        : hasAny
                          ? 'bg-cyan-500/10 border-cyan-500/35 text-cyan-200 hover:bg-cyan-500/20'
                          : isMissed
                            ? 'bg-slate-950/50 border-amber-500/25 text-slate-400 hover:border-amber-400/60'
                            : 'bg-slate-900/70 border-slate-700 text-slate-300 hover:border-cyan-500/50'
                  } ${isToday ? 'ring-2 ring-cyan-400/70' : ''}`}
                >
                  <span className="text-[9px] leading-none opacity-70">
                    {weekdayShort(date).slice(0, 2)}
                  </span>
                  <span className="text-[11px] font-bold leading-none">{dayNumber}</span>
                  <span className="text-[8px] leading-none font-semibold max-w-full truncate px-0.5">
                    {valuePreview}
                  </span>
                  {phase && (
                    <span
                      className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full"
                      style={{ background: phaseColor(phase.role) }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {stats.phases.map((phase) => (
            <div
              key={phase.id}
              className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 text-[10px]"
            >
              <div className="flex items-center gap-1.5 font-bold text-slate-200">
                <span
                  className="w-2 h-2 rounded-full inline-block shrink-0"
                  style={{ background: phaseColor(phase.role) }}
                />
                {phase.label}
              </div>
              <div className="text-slate-500 mt-0.5">
                {formatShortDate(phase.startDate)} — {formatShortDate(phase.endDate, true)} · {phase.days} дн
              </div>
              <div className="text-slate-400 mt-1">Отмечено дней: {phase.loggedDays}</div>
              <div className="text-slate-400">
                Среднее результата:{' '}
                {phase.outcome
                  ? `${formatRuNumber(phase.outcome.mean, 2)} ${outcome.unit} (n=${phase.outcome.n})`
                  : 'данных пока мало'}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Детерминированная статистика */}
      <section className="rounded-2xl bg-[#0e141b] border border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Статистика по реальным замерам
          </h2>
          <span className="text-[10px] text-slate-500 font-mono">версия данных: {stats.dataVersion}</span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
          <LabStatTile
            label="Замеров результата"
            value={outcome.overall?.n ?? 0}
            hint={`из ${stats.durationDays} дн · пропущено ${stats.missingOutcomeDays} дн`}
          />
          <LabStatTile
            label="Соблюдение протокола"
            value={stats.adherencePercent === null ? '—' : `${formatRuNumber(stats.adherencePercent, 1)}%`}
            hint={`дней с замером: ${stats.loggedDays} из ${stats.elapsedDays} прошедших`}
          />
          <LabStatTile
            label="Среднее результата"
            value={
              outcome.overall
                ? `${formatRuNumber(outcome.overall.mean, 2)} ${outcome.unit}`.trim()
                : '—'
            }
            hint={
              outcome.overall
                ? `медиана ${formatRuNumber(outcome.overall.median, 2)} · мин ${formatRuNumber(outcome.overall.min, 2)} · макс ${formatRuNumber(outcome.overall.max, 2)}`
                : 'данных пока мало'
            }
          />
          <LabStatTile
            label="База"
            value={
              outcome.baseline
                ? `${formatRuNumber(outcome.baseline.mean, 2)} ${outcome.unit}`.trim()
                : '—'
            }
            hint={
              outcome.baseline
                ? `n=${outcome.baseline.n}${outcome.withdrawal ? ` · возврат A₂: ${formatRuNumber(outcome.withdrawal.mean, 2)} ${outcome.unit}` : ''}`
                : stats.design === 'continuous'
                  ? 'базовый период не задан'
                  : 'в базовом периоде нет замеров'
            }
          />
          <LabStatTile
            label="Текущее / B"
            value={
              outcome.current
                ? `${formatRuNumber(outcome.current.mean, 2)} ${outcome.unit}`.trim()
                : '—'
            }
            hint={outcome.current ? `n=${outcome.current.n}` : 'данных пока мало'}
          />
          <LabStatTile
            label="Изменение к базе"
            value={
              outcome.changeAbs === null
                ? '—'
                : `${formatSignedNumber(outcome.changeAbs, 2)} ${outcome.unit}`.trim()
            }
            hint={
              outcome.changeAbs === null
                ? 'нужны замеры в базе и после неё'
                : `${outcome.changePercent === null ? 'процент не рассчитан (база = 0)' : `${formatSignedNumber(outcome.changePercent, 1)}%`} · описательно, без вывода о причинности`
            }
          />
        </div>

        {outcome.targetValue !== null && (
          <p className="text-[11px] text-slate-400">
            Цель по результату:{' '}
            <strong className="text-slate-200">
              {formatRuNumber(outcome.targetValue, 2)} {outcome.unit}
            </strong>
            {outcome.lowerBetter ? ' (меньше — лучше)' : ''}
            {outcome.current
              ? ` · текущее среднее ${formatRuNumber(outcome.current.mean, 2)} ${outcome.unit}`
              : ' · текущее среднее пока не рассчитано'}
          </p>
        )}

        {stats.warnings.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1">
            {stats.warnings.map((warning, index) => (
              <p key={index} className="text-[11px] text-amber-200 flex items-start gap-1.5 leading-relaxed">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                {warning}
              </p>
            ))}
          </div>
        )}

        {stats.factors.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
              Факторы и связи
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {stats.factors.map((stat) => (
                <div
                  key={stat.metricId || stat.metricName}
                  className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">
                        {stat.metricName}
                        {stat.unit && (
                          <span className="text-slate-400 font-normal text-[10px]"> · {stat.unit}</span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        замерено дней: {stat.n} · покрытие: {formatRuNumber(stat.coveragePercent, 1)}%
                        {' · '}
                        {stat.sourceKind === 'app' ? 'из приложения' : 'вручную'}
                      </div>
                    </div>
                    <LabBadge tone={stat.valueType === 'boolean' ? 'cyan' : 'violet'}>
                      {stat.valueType === 'boolean' ? 'да / нет' : stat.valueType === 'scale' ? 'шкала' : 'число'}
                    </LabBadge>
                  </div>
                  {stat.numeric && (
                    <NumericFactorBody factor={stat.numeric} stat={stat} unit={outcome.unit} />
                  )}
                  {stat.boolean && (
                    <BooleanFactorBody factor={stat.boolean} stat={stat} unit={outcome.unit} />
                  )}
                  {!stat.numeric && !stat.boolean && (
                    <p className="text-[11px] text-amber-200">{stat.note}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-700/80 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-white">Вывод по данным (без ИИ)</h3>
            <LabBadge tone={verdictTone(honest.verdict)}>{verdictLabel(honest.verdict)}</LabBadge>
          </div>
          <p className="text-xs text-slate-200 leading-relaxed">{honest.summary}</p>
          <div className="text-[10px] text-slate-400 font-mono bg-slate-950/60 p-2 rounded-lg border border-slate-800 leading-relaxed">
            {honest.statsText}
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">{honest.recommendations}</p>
          <p className="text-[10px] text-slate-500 leading-relaxed flex items-start gap-1.5">
            <Info className="w-3 h-3 shrink-0 mt-0.5" />
            {stats.disclaimer || EXPERIMENT_AI_DISCLAIMER}
          </p>
        </div>
      </section>

      {/* ИИ-разбор — только интерпретация готовых цифр */}
      <section className="rounded-2xl bg-[#0e141b] border border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-violet-300" />
            ИИ-разбор исследования
          </h2>
          <button
            type="button"
            onClick={() => onAnalyze(experiment)}
            disabled={Boolean(analyzing)}
            className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-violet-500/15 text-violet-200 border border-violet-500/40 hover:bg-violet-500/25 disabled:opacity-50 transition flex items-center gap-1.5"
          >
            {analyzing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {analyzing ? 'Анализируем…' : latest ? 'Обновить разбор' : 'Сделать разбор'}
          </button>
        </div>
        {aiAvailable === false && (
          <p className="text-[10px] text-amber-200/90 flex items-start gap-1.5 leading-relaxed">
            <Info className="w-3 h-3 shrink-0 mt-0.5" />
            ИИ-провайдер не настроен: сервер вернёт только детерминированный расчёт по вашим замерам, без
            выдуманных выводов.
          </p>
        )}

        {!latest && (
          <div className="p-4 rounded-xl border border-dashed border-slate-700 text-[11px] text-slate-400 text-center leading-relaxed">
            Разборов пока нет. Цифры считаются детерминированно по вашим замерам; ИИ только комментирует
            готовую статистику и сохраняет вывод с датой и версией данных.
          </div>
        )}

        {latest && (
          <div className="p-3.5 rounded-xl bg-gradient-to-br from-violet-950/30 to-slate-950/60 border border-violet-500/30 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <LabBadge tone={verdictTone(conclusionVerdict(latest))}>
                {verdictLabel(conclusionVerdict(latest))}
              </LabBadge>
              <LabBadge tone="violet">
                {latest.provider && latest.provider !== 'heuristic'
                  ? `ИИ · ${latest.provider}`
                  : 'без ИИ (статистика)'}
              </LabBadge>
              <span className="text-[10px] text-slate-500">{formatDateTime(latest.calculatedAt)}</span>
              {latestStale && (
                <LabBadge tone="amber">
                  <AlertTriangle className="w-2.5 h-2.5" />
                  данные изменились — разбор устарел
                </LabBadge>
              )}
            </div>
            <p className="text-xs text-slate-100 leading-relaxed">{latest.summary}</p>
            {latest.statsText && (
              <div className="text-[10px] text-cyan-200/90 font-mono bg-cyan-950/30 p-2 rounded-lg border border-cyan-800/40 leading-relaxed">
                📊 Что показали замеры: {latest.statsText}
              </div>
            )}
            {latest.recommendations && (
              <div className="text-[11px] text-slate-300 leading-relaxed">
                <strong className="text-white block mb-0.5">Что можно сделать дальше:</strong>
                {latest.recommendations}
              </div>
            )}
            {Array.isArray(latest.warnings) && latest.warnings.length > 0 && (
              <ul className="space-y-0.5">
                {latest.warnings.map((warning, index) => (
                  <li key={index} className="text-[10px] text-amber-200/90 leading-relaxed">
                    • {warning}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[10px] text-slate-500 leading-relaxed flex items-start gap-1.5">
              <Info className="w-3 h-3 shrink-0 mt-0.5" />
              {EXPERIMENT_AI_DISCLAIMER}
              {latest.dataVersion ? ` Версия данных разбора: ${latest.dataVersion}.` : ''}
            </p>
          </div>
        )}

        {conclusions.length > 1 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-bold text-slate-400 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" />
                История разборов ({conclusions.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowAllHistory((prev) => !prev)}
                className="text-[11px] font-bold text-cyan-300 hover:text-cyan-200"
              >
                {showAllHistory ? 'Свернуть' : `Показать все (${conclusions.length})`}
              </button>
            </div>
            <div className="space-y-1.5">
              {(showAllHistory ? conclusions.slice(1) : conclusions.slice(1, 4)).map((conclusion, index) => {
                const stale = Boolean(
                  conclusion.dataVersion && conclusion.dataVersion !== stats.dataVersion,
                );
                return (
                  <details
                    key={conclusion.id || `${conclusion.calculatedAt}-${index}`}
                    className="rounded-xl bg-slate-950/50 border border-slate-800 px-3 py-2"
                  >
                    <summary className="cursor-pointer text-[11px] text-slate-300 flex flex-wrap items-center gap-1.5">
                      <span className="font-bold">{formatDateTime(conclusion.calculatedAt)}</span>
                      <span className="text-slate-500">
                        {conclusion.provider && conclusion.provider !== 'heuristic'
                          ? conclusion.provider
                          : 'без ИИ'}
                      </span>
                      <LabBadge tone={verdictTone(conclusionVerdict(conclusion))}>
                        {verdictLabel(conclusionVerdict(conclusion))}
                      </LabBadge>
                      {stale && <LabBadge tone="amber">устарел</LabBadge>}
                    </summary>
                    <div className="mt-2 space-y-1.5 text-[11px] text-slate-300 leading-relaxed">
                      <p>{conclusion.summary}</p>
                      {conclusion.statsText && (
                        <div className="text-[10px] text-slate-400 font-mono bg-slate-950/60 p-2 rounded-lg border border-slate-800">
                          {conclusion.statsText}
                        </div>
                      )}
                      {conclusion.recommendations && (
                        <p className="text-slate-400">{conclusion.recommendations}</p>
                      )}
                    </div>
                  </details>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Дневник замеров */}
      <section className="rounded-2xl bg-[#0e141b] border border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-cyan-400" />
            Дневник замеров ({logs.length})
          </h2>
          {logs.length > 0 && (
            <button
              type="button"
              onClick={() => onCheckin(experiment.id, today)}
              disabled={!isExperimentDay(experiment, today)}
              className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25 disabled:opacity-40 transition flex items-center gap-1"
            >
              <CheckCircle2 className="w-3 h-3" />
              Отметить день
            </button>
          )}
        </div>

        {logs.length === 0 && (
          <div className="p-4 rounded-xl border border-dashed border-slate-700 text-[11px] text-slate-400 text-center leading-relaxed">
            Замеров пока нет. Отметьте первый день — значения из приложения подставятся автоматически, но
            их можно поправить вручную.
          </div>
        )}

        {logs.length > 0 && (
          <div className="space-y-1.5">
            {visibleLogs.map((date) => {
              const log = experiment.dailyLogs[date];
              if (!log) return null;
              const coercedOutcome = coerceMetricValue(
                experiment.dependentMetric,
                log.dependentValue,
              );
              const inPeriod = date >= experiment.startDate && date <= experiment.endDate;
              const phase = phaseForDate(stats.phases, date);
              const factorParts = (experiment.independentMetrics || [])
                .map((metric) => {
                  const raw = metricRawValue(log, metric);
                  const coerced = coerceMetricValue(metric, raw);
                  if (coerced === null) return '';
                  const display = formatMetricValue(coerced, metric);
                  return `${metric.name}: ${display}`;
                })
                .filter(Boolean);
              const sourceKinds = Array.from(new Set(Object.values(log.sources || {}).filter(Boolean)));
              return (
                <div
                  key={date}
                  className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-white">
                          {formatLongDate(date)}
                        </span>
                        <span className="text-[10px] text-slate-500">{weekdayShort(date)}</span>
                        {phase && <LabBadge tone="violet">{phase.label}</LabBadge>}
                        {!inPeriod && <LabBadge tone="amber">вне периода</LabBadge>}
                        {log.sources?.outcome === 'app' || Object.values(log.sources || {}).includes('app') ? (
                          <LabBadge tone="cyan">из приложения</LabBadge>
                        ) : null}
                        {Object.values(log.sources || {}).includes('ai') && (
                          <LabBadge tone="violet">из ИИ</LabBadge>
                        )}
                        {sourceKinds.length > 0 && !sourceKinds.includes('app') && !sourceKinds.includes('ai') && (
                          <LabBadge tone="slate">вручную</LabBadge>
                        )}
                      </div>
                      <div className="text-[11px] text-cyan-200 mt-1">
                        🎯 {experiment.dependentMetric.name}:{' '}
                        <strong>
                          {coercedOutcome === null
                            ? 'не указан'
                            : formatMetricValue(coercedOutcome, experiment.dependentMetric)}
                        </strong>
                      </div>
                      {factorParts.length > 0 ? (
                        <div className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
                          {factorParts.join(' · ')}
                        </div>
                      ) : (
                        <div className="text-[10px] text-slate-500 mt-0.5">Факторы не заполнены</div>
                      )}
                      {log.notes && (
                        <div className="text-[11px] text-slate-300 mt-1 italic">«{log.notes}»</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onCheckin(experiment.id, date)}
                        aria-label={`Изменить замер за ${date}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-slate-800 transition"
                        title="Изменить замер"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteLog(date)}
                        aria-label={`Удалить замер за ${date}`}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition"
                        title="Удалить замер"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            {logs.length > 7 && (
              <button
                type="button"
                onClick={() => setShowAllLogs((prev) => !prev)}
                className="w-full py-2 rounded-xl text-[11px] font-bold bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 transition"
              >
                {showAllLogs ? 'Показать последние 7' : `Показать все замеры (${logs.length})`}
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
