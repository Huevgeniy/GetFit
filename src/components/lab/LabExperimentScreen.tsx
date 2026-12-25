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
  ArrowLeftRight,
  ArrowUpRight,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  FileText,
  FlaskConical,
  History,
  Info,
  Layers,
  LineChart,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Repeat2,
  RotateCcw,
  ShieldAlert,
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
import { collectConflictDecisions, type LabConflict, type LabConflictOptionId } from '../../lib/labConflicts';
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
  computeSeriesComparison,
  describeMetricTarget,
  experimentExportBundle,
  experimentPhases,
  experimentToCsv,
  inferMetricValueType,
  isExperimentDay,
  latestBodyWeightKg,
  metricRawValue,
  phaseForDate,
  type ExperimentBooleanFactorStat,
  type ExperimentFactorStat,
  type ExperimentNumericFactorStat,
  type ExperimentStats,
  type SeriesComparison,
} from '../../lib/labModel';
import {
  confounderLabel,
  getLabConfounder,
  normalizeConfounders,
} from '../../lib/labCatalog';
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
import { LabConflictsPanel } from './LabConflictsPanel';
import { formatExperimentReminders } from '../../lib/labPlan';
import { buildExperimentReportMarkdown, experimentReportFilename } from '../../lib/labReport';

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
  /** Все попытки той же серии (включая текущее исследование). */
  seriesAttempts?: Experiment[];
  /** Открыть повтор: мастер новой попытки на основе этого исследования. */
  onRepeat?: (experiment: Experiment) => void;
  /** Перейти к другой попытке серии. */
  onOpenAttempt?: (experimentId: string) => void;
  /** Сравнительный ИИ-разбор серии попыток. */
  onAnalyzeSeries?: (experiment: Experiment) => void;
  onOpenProgress?: (target: Omit<ProgressOpenTarget, 'nonce'>) => void;
  onNotify?: (text: string, tone?: 'ok' | 'error' | 'info') => void;
  /** Пересечения этого исследования с другими активными. */
  conflicts?: LabConflict[];
  /** Пересечения, по которым уже сохранено решение пользователя. */
  acknowledgedConflicts?: LabConflict[];
  onResolveConflict?: (conflict: LabConflict, optionId: LabConflictOptionId) => void | Promise<void>;
  /** Перезапустить с сохранением прошлых данных (новая попытка серии). */
  onRestart?: (experiment: Experiment) => void | Promise<void>;
  /** Другие исследования того же пакета (для отчёта). */
  bundleExperiments?: Experiment[];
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
  seriesAttempts,
  onRepeat,
  onOpenAttempt,
  onAnalyzeSeries,
  onOpenProgress,
  onNotify,
  conflicts,
  acknowledgedConflicts,
  onResolveConflict,
  onRestart,
  bundleExperiments,
}) => {
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [showAllLogs, setShowAllLogs] = useState(false);
  const [showSeriesDetails, setShowSeriesDetails] = useState(true);

  const stats = useMemo(
    () => computeExperimentStats(experiment, { today, labData }),
    [experiment, today, labData],
  );
  const honest = useMemo(() => buildHonestExperimentConclusion(stats), [stats]);

  const seriesList = useMemo<Experiment[]>(() => {
    const byId = new Map<string, Experiment>();
    byId.set(experiment.id, experiment);
    for (const item of Array.isArray(seriesAttempts) ? seriesAttempts : []) {
      if (item && typeof item === 'object' && item.id) byId.set(item.id, item);
    }
    return Array.from(byId.values());
  }, [experiment, seriesAttempts]);
  const hasSeries = Boolean(
    experiment.seriesId ||
      experiment.repeatOf ||
      (Number(experiment.attemptNumber) || 0) > 1 ||
      seriesList.length > 1,
  );
  const seriesComparison = useMemo<SeriesComparison | null>(() => {
    if (!hasSeries) return null;
    return computeSeriesComparison(seriesList, {
      seriesId: experiment.seriesId,
      today,
      now: new Date(),
    });
  }, [hasSeries, seriesList, experiment.seriesId, today]);

  const seriesConclusions = useMemo(() => {
    if (!hasSeries) return [] as Array<{ conclusion: ExperimentAiConclusion; experimentId: string; experimentTitle: string }>;
    const found: Array<{ conclusion: ExperimentAiConclusion; experimentId: string; experimentTitle: string }> = [];
    for (const item of seriesList) {
      for (const conclusion of item.aiConclusions || []) {
        if (conclusion && conclusion.kind === 'series') {
          found.push({ conclusion, experimentId: item.id, experimentTitle: item.title });
        }
      }
    }
    found.sort((a, b) => {
      const ta = Date.parse(a.conclusion.calculatedAt || '');
      const tb = Date.parse(b.conclusion.calculatedAt || '');
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
    return found;
  }, [hasSeries, seriesList]);
  const latestSeriesConclusion = seriesConclusions[0] || null;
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

  const weightKg = useMemo(() => latestBodyWeightKg(labData, today), [labData, today]);

  const metricTargetText = (metric: ExperimentMetric, label: string): string => {
    if (metric.targetPerKg !== undefined && metric.targetPerKg !== null) {
      const text = describeMetricTarget(metric, weightKg);
      return text ? ` · ${label}: ${text}` : '';
    }
    if (
      metric.targetValue !== undefined &&
      metric.targetValue !== null &&
      String(metric.targetValue).trim()
    ) {
      return ` · ${label}: ${formatCustomValue(metric.targetValue)}`;
    }
    return '';
  };

  const remindersText = formatExperimentReminders(experiment);
  const acknowledgedBadges = useMemo(() => {
    const list = Array.isArray(acknowledgedConflicts) ? acknowledgedConflicts : [];
    const decisions = collectConflictDecisions([experiment]);
    let hasParallel = false;
    let hasAlternate = false;
    for (const conflict of list) {
      const option = decisions[conflict.id]?.option;
      if (option === 'alternate') hasAlternate = true;
      else if (option === 'proceed') hasParallel = true;
    }
    const labels: string[] = [];
    if (hasAlternate) labels.push('пересечение: чередование');
    if (hasParallel) labels.push('пересечение: параллельно');
    if (labels.length === 0 && list.length > 0) labels.push('пересечение: решение сохранено');
    return labels;
  }, [acknowledgedConflicts, experiment]);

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
        JSON.stringify(
          experimentExportBundle(experiment, stats, {
            attempts: seriesList,
            today,
          }),
          null,
          2,
        ),
        'application/json;charset=utf-8',
      );
      onNotify?.(
        seriesList.length > 1
          ? 'JSON с исследованием, статистикой и серией попыток скачан.'
          : 'JSON с исследованием и статистикой скачан.',
        'ok',
      );
    } catch (err: any) {
      onNotify?.(err?.message || 'Не удалось выгрузить JSON.', 'error');
    }
  };

  const handleExportReport = () => {
    try {
      const markdown = buildExperimentReportMarkdown(experiment, {
        today,
        stats,
        seriesAttempts: seriesList,
        seriesComparison,
        bundleExperiments,
        conflicts,
        acknowledgedConflicts,
        labData,
      });
      downloadTextFile(
        experimentReportFilename(experiment, today),
        markdown,
        'text/markdown;charset=utf-8',
      );
      onNotify?.('Markdown-отчёт по исследованию скачан.', 'ok');
    } catch (err: any) {
      onNotify?.(err?.message || 'Не удалось собрать отчёт.', 'error');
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
              onClick={() => onRepeat?.(experiment)}
              data-repeat-experiment
              title="Запустить новую попытку с изменённым протоколом"
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-violet-500/15 text-violet-200 border border-violet-500/30 hover:bg-violet-500/25 transition flex items-center gap-1"
            >
              <Repeat2 className="w-3 h-3" />
              Повторить
            </button>
            {onRestart && (
              <button
                type="button"
                onClick={() => void onRestart(experiment)}
                data-restart-attempt
                title="Новая попытка серии с сохранением прошлых замеров как базы"
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500/15 text-emerald-200 border border-emerald-500/30 hover:bg-emerald-500/25 transition flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Перезапустить с сохранением
              </button>
            )}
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
          <LabBadge tone={experiment.reminders?.enabled === false ? 'slate' : 'cyan'}>
            <Bell className="w-2.5 h-2.5" />
            {remindersText}
          </LabBadge>
          {experiment.bundleTitle && (
            <LabBadge tone="slate">
              <Layers className="w-2.5 h-2.5" />
              Пакет: {experiment.bundleTitle}
            </LabBadge>
          )}
          {(experiment.seriesTitle || experiment.seriesId || experiment.repeatOf) && (
            <LabBadge tone="violet">
              <Repeat2 className="w-2.5 h-2.5" />
              {experiment.seriesTitle || 'Серия попыток'}
              {experiment.attemptNumber ? ` · попытка ${experiment.attemptNumber}` : ''}
            </LabBadge>
          )}
          {experiment.linkedCycleId && (
            <LabBadge tone="emerald">
              <Layers className="w-2.5 h-2.5" />
              Цикл: {experiment.linkedCycleId}
            </LabBadge>
          )}
          {acknowledgedBadges.map((label) => (
            <LabBadge key={label} tone="amber">
              <ShieldAlert className="w-2.5 h-2.5" />
              {label}
            </LabBadge>
          ))}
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
          {experiment.changeNote && (
            <p className="text-[11px] text-violet-200/90 mt-1.5 leading-relaxed">
              Что изменилось в протоколе: {experiment.changeNote}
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
              {metricTargetText(experiment.dependentMetric, 'цель')}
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
          <button
            type="button"
            data-lab-report
            onClick={handleExportReport}
            title="Markdown-отчёт по исследованию, серии и пакету"
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-900 text-slate-300 border border-slate-700 hover:bg-slate-800 transition flex items-center gap-1"
          >
            <FileText className="w-3 h-3" />
            Отчёт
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

      {Array.isArray(conflicts) && conflicts.length > 0 && (
        <LabConflictsPanel
          conflicts={conflicts}
          onResolve={onResolveConflict}
          title="Пересечения с другими исследованиями"
        />
      )}

      {/* Серия попыток: список, изменения протокола, сравнение и ИИ-разбор серии */}
      {seriesComparison && (
        <section
          id="lab-series-section"
          data-series-section
          data-series-id={seriesComparison.seriesId}
          className="rounded-2xl bg-[#0e141b] border border-violet-500/30 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-xs font-bold uppercase tracking-wider text-violet-200 flex flex-wrap items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                Серия попыток: {seriesComparison.seriesTitle}
                {seriesComparison.insufficient && (
                  <LabBadge tone="amber">данных пока мало</LabBadge>
                )}
              </h2>
              <p className="text-[10px] text-slate-500 mt-0.5 leading-relaxed">
                Попыток: {seriesComparison.attempts.length}. Прошлые попытки сохраняются; сравнение описательное —
                это гипотезы и вопросы для проверки, а не утверждения о доказанности.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {onAnalyzeSeries && (
                <button
                  type="button"
                  data-analyze-series
                  onClick={() => onAnalyzeSeries(experiment)}
                  disabled={Boolean(analyzing)}
                  className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-violet-500/15 text-violet-200 border border-violet-500/40 hover:bg-violet-500/25 disabled:opacity-50 transition flex items-center gap-1.5"
                >
                  {analyzing ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {analyzing
                    ? 'Сравниваем…'
                    : latestSeriesConclusion
                      ? 'Обновить ИИ-сравнение'
                      : 'ИИ-сравнение попыток'}
                </button>
              )}
              <button
                type="button"
                onClick={() => onRepeat?.(experiment)}
                className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-violet-500/15 text-violet-200 border border-violet-500/40 hover:bg-violet-500/25 transition flex items-center gap-1.5"
              >
                <Repeat2 className="w-3.5 h-3.5" />
                Повторить
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {seriesComparison.attempts.map((attempt) => {
              const isCurrent = attempt.id === experiment.id;
              return (
                <div
                  key={attempt.id}
                  data-series-attempt={attempt.id}
                  data-attempt-number={attempt.attemptNumber}
                  className={`p-3 rounded-xl border space-y-1.5 ${
                    isCurrent
                      ? 'bg-violet-500/10 border-violet-500/40'
                      : 'bg-slate-950/60 border-slate-800'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <LabBadge tone="violet">Попытка {attempt.attemptNumber}</LabBadge>
                    <LabBadge tone={STATUS_TONES[attempt.status] || 'slate'}>
                      {EXPERIMENT_STATUS_LABELS[attempt.status] || attempt.status}
                    </LabBadge>
                    {isCurrent && <LabBadge tone="cyan">текущая</LabBadge>}
                    {attempt.insufficientData && <LabBadge tone="amber">данных пока мало</LabBadge>}
                  </div>
                  <div className="text-xs font-bold text-white leading-snug">{attempt.title}</div>
                  <div className="text-[10px] text-slate-400">
                    {formatShortDate(attempt.startDate)} — {formatShortDate(attempt.endDate, true)} ·{' '}
                    {attempt.durationDays} дн · {EXPERIMENT_DESIGN_LABELS[attempt.design]}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                    <div className="p-1.5 rounded-lg bg-slate-900/70 border border-slate-800">
                      <div className="text-slate-500">{attempt.outcomeName}</div>
                      <div className="text-slate-100 font-bold">
                        {attempt.outcomeMean === null
                          ? '—'
                          : `${formatRuNumber(attempt.outcomeMean, 2)} ${attempt.outcomeUnit}`.trim()}
                      </div>
                      <div className="text-slate-500">среднее · n={attempt.outcomeN}</div>
                    </div>
                    <div className="p-1.5 rounded-lg bg-slate-900/70 border border-slate-800">
                      <div className="text-slate-500">Изменение к базе</div>
                      <div className="text-slate-100 font-bold">
                        {attempt.changeAbs === null
                          ? '—'
                          : `${formatSignedNumber(attempt.changeAbs, 2)} ${attempt.outcomeUnit}`.trim()}
                      </div>
                      <div className="text-slate-500">
                        {attempt.changePercent === null
                          ? 'процент не рассчитан'
                          : `${formatSignedNumber(attempt.changePercent, 1)}%`}
                      </div>
                    </div>
                  </div>
                  {attempt.changeNote && (
                    <div className="text-[10px] text-violet-200/90 leading-relaxed">
                      Изменение протокола: {attempt.changeNote}
                    </div>
                  )}
                  {attempt.confoundersDays > 0 && (
                    <div className="flex flex-wrap items-center gap-1 text-[10px] text-amber-200/90">
                      <span className="font-semibold">Исказители:</span>
                      {attempt.confounders.map((item) => (
                        <span
                          key={item.id}
                          className="px-1.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30"
                        >
                          {item.label} — {item.days} дн.
                        </span>
                      ))}
                    </div>
                  )}
                  {attempt.linkedCycleId && (
                    <div className="text-[10px] text-emerald-300/90">
                      Цикл тренировок: {attempt.linkedCycleId}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {!isCurrent && onOpenAttempt && (
                      <button
                        type="button"
                        onClick={() => onOpenAttempt(attempt.id)}
                        data-open-attempt={attempt.id}
                        className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25 transition"
                      >
                        Открыть попытку
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRepeat?.(experiment)}
                      className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 transition"
                    >
                      Повторить
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
              Сравнение попыток
            </h3>
            <button
              type="button"
              data-toggle-series-comparison
              onClick={() => setShowSeriesDetails((prev) => !prev)}
              aria-expanded={showSeriesDetails}
              className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-slate-900 text-slate-300 border border-slate-700 hover:bg-slate-800 transition flex items-center gap-1"
            >
              {showSeriesDetails ? (
                <>
                  Свернуть <ChevronUp className="w-3 h-3" />
                </>
              ) : (
                <>
                  Показать сравнение <ChevronDown className="w-3 h-3" />
                </>
              )}
            </button>
          </div>

          {showSeriesDetails && (
            <div className="space-y-2" data-series-comparison>
              {seriesComparison.warnings.length > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1">
                  {seriesComparison.warnings.map((warning, index) => (
                    <p
                      key={index}
                      className="text-[11px] text-amber-200 flex items-start gap-1.5 leading-relaxed"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      {warning}
                    </p>
                  ))}
                </div>
              )}

              {seriesComparison.deltas.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-[10px] border-collapse">
                    <thead>
                      <tr className="text-slate-500 text-left">
                        <th className="py-1 pr-2 font-semibold">Попытки</th>
                        <th className="py-1 pr-2 font-semibold">Δ среднего</th>
                        <th className="py-1 pr-2 font-semibold">Δ замеров</th>
                        <th className="py-1 pr-2 font-semibold">Δ дней</th>
                        <th className="py-1 pr-2 font-semibold">Δ фазы B</th>
                        <th className="py-1 font-semibold">Протокол</th>
                      </tr>
                    </thead>
                    <tbody>
                      {seriesComparison.deltas.map((delta) => (
                        <tr
                          key={`${delta.fromId}-${delta.toId}`}
                          className="border-t border-slate-800 text-slate-300"
                        >
                          <td className="py-1 pr-2 whitespace-nowrap">
                            {delta.fromAttemptNumber} → {delta.toAttemptNumber}
                          </td>
                          <td className="py-1 pr-2 whitespace-nowrap">
                            {delta.outcomeMeanDelta === null
                              ? '—'
                              : formatSignedNumber(delta.outcomeMeanDelta, 2)}
                          </td>
                          <td className="py-1 pr-2 whitespace-nowrap">
                            {delta.outcomeNDelta >= 0 ? '+' : ''}
                            {delta.outcomeNDelta}
                          </td>
                          <td className="py-1 pr-2 whitespace-nowrap">
                            {delta.durationDaysDelta >= 0 ? '+' : ''}
                            {delta.durationDaysDelta}
                          </td>
                          <td className="py-1 pr-2 whitespace-nowrap">
                            {delta.interventionDaysDelta >= 0 ? '+' : ''}
                            {delta.interventionDaysDelta}
                          </td>
                          <td className="py-1 whitespace-nowrap">
                            {delta.protocolChanged ? (
                              <span className="text-amber-300">менялся</span>
                            ) : (
                              <span className="text-slate-500">без изменений</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {seriesComparison.protocolChanges.length > 0 && (
                <div className="p-2.5 rounded-xl bg-violet-500/5 border border-violet-500/25 space-y-1">
                  <div className="text-[10px] uppercase font-bold text-violet-300">
                    Изменения протокола между попытками
                  </div>
                  {seriesComparison.protocolChanges.map((change, index) => (
                    <p key={index} className="text-[11px] text-slate-300 leading-relaxed">
                      • {change.summary}
                    </p>
                  ))}
                </div>
              )}

              {seriesComparison.hypotheses.length > 0 && (
                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1">
                  <div className="text-[10px] uppercase font-bold text-slate-400">
                    Гипотезы и вопросы для проверки
                  </div>
                  {seriesComparison.hypotheses.map((hypothesis, index) => (
                    <p key={index} className="text-[11px] text-slate-300 leading-relaxed">
                      • {hypothesis}
                    </p>
                  ))}
                </div>
              )}

              <p className="text-[10px] text-slate-500 leading-relaxed flex items-start gap-1.5">
                <Info className="w-3 h-3 shrink-0 mt-0.5" />
                {seriesComparison.disclaimer}
              </p>
            </div>
          )}

          {latestSeriesConclusion && (
            <div
              data-series-ai-conclusion
              className="p-3.5 rounded-xl bg-gradient-to-br from-violet-950/30 to-slate-950/60 border border-violet-500/30 space-y-2.5"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <LabBadge tone="violet">сравнение попыток</LabBadge>
                <LabBadge tone={verdictTone(conclusionVerdict(latestSeriesConclusion.conclusion))}>
                  {verdictLabel(conclusionVerdict(latestSeriesConclusion.conclusion))}
                </LabBadge>
                <LabBadge tone="violet">
                  {latestSeriesConclusion.conclusion.provider &&
                  latestSeriesConclusion.conclusion.provider !== 'heuristic'
                    ? `ИИ · ${latestSeriesConclusion.conclusion.provider}`
                    : 'без ИИ (статистика)'}
                </LabBadge>
                <span className="text-[10px] text-slate-500">
                  {formatDateTime(latestSeriesConclusion.conclusion.calculatedAt)}
                </span>
              </div>
              <p className="text-xs text-slate-100 leading-relaxed">
                {latestSeriesConclusion.conclusion.summary}
              </p>
              {latestSeriesConclusion.conclusion.statsText && (
                <div className="text-[10px] text-cyan-200/90 font-mono bg-cyan-950/30 p-2 rounded-lg border border-cyan-800/40 leading-relaxed">
                  📊 Что показали попытки: {latestSeriesConclusion.conclusion.statsText}
                </div>
              )}
              {latestSeriesConclusion.conclusion.recommendations && (
                <div className="text-[11px] text-slate-300 leading-relaxed">
                  <strong className="text-white block mb-0.5">Что можно проверить дальше:</strong>
                  {latestSeriesConclusion.conclusion.recommendations}
                </div>
              )}
              {Array.isArray(latestSeriesConclusion.conclusion.warnings) &&
                latestSeriesConclusion.conclusion.warnings.length > 0 && (
                  <ul className="space-y-0.5">
                    {latestSeriesConclusion.conclusion.warnings.map((warning, index) => (
                      <li key={index} className="text-[10px] text-amber-200/90 leading-relaxed">
                        • {warning}
                      </li>
                    ))}
                  </ul>
                )}
              <p className="text-[10px] text-slate-500 leading-relaxed">
                Сохранено в «{latestSeriesConclusion.experimentTitle}». Вывод сравнительный и
                описательный: он не доказывает причинность и не гарантирует повторение эффекта.
              </p>
            </div>
          )}
        </section>
      )}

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
                {metricTargetText(experiment.dependentMetric, 'цель')}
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
                        {metricTargetText(metric, 'ориентир')}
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
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" /> исказители
            </span>
          </div>
        </div>
        <p className="text-[10px] text-slate-500">
          Нажмите на день до {formatShortDate(today, true)}, чтобы внести или поправить замер. Будущие дни
          недоступны; пустые поля не сохраняются. Янтарная точка — в этот день отмечены исказители.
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
              const dayConfounders = normalizeConfounders(log?.confounders);
              const hasConfounders = dayConfounders.length > 0;
              const confoundersText = hasConfounders
                ? dayConfounders.map((id) => confounderLabel(id)).join(', ')
                : '';
              const hasAny =
                Boolean(log) && (hasOutcome || hasFactor || Boolean(log?.notes) || hasConfounders);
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
              }${hasConfounders ? ` · исказители: ${confoundersText}` : ''}`;
              return (
                <button
                  key={date}
                  type="button"
                  disabled={isFuture}
                  onClick={() => onCheckin(experiment.id, date)}
                  title={title}
                  data-date={date}
                  data-confounders={hasConfounders ? dayConfounders.join(',') : undefined}
                  aria-label={`${formatShortDate(date, true)}: ${
                    hasOutcome
                      ? formatMetricValue(coercedOutcome, experiment.dependentMetric)
                      : hasAny
                        ? 'есть замер'
                        : isFuture
                          ? 'будущий день'
                          : 'нет замера — отметить'
                  }${hasConfounders ? ` · исказители: ${confoundersText}` : ''}`}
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
                  {hasConfounders && (
                    <span
                      data-confounder-marker
                      title={`Исказители: ${confoundersText}`}
                      className="absolute bottom-0.5 left-0.5 w-1.5 h-1.5 rounded-full bg-amber-400"
                    />
                  )}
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

        {stats.additionalOutcomes.length > 0 && (
          <div data-additional-outcomes className="space-y-2">
            <h3 className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
              Дополнительные результаты
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {stats.additionalOutcomes.map((item) => (
                <div
                  key={item.metricId || item.name}
                  data-additional-outcome={item.metricId || item.name}
                  className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-100 truncate">
                      {item.name}
                      {item.unit ? <span className="text-slate-500"> · {item.unit}</span> : null}
                    </span>
                    <span className="text-[10px] text-slate-500">n={item.n}</span>
                  </div>
                  {item.overall ? (
                    <div className="text-[11px] text-slate-300">
                      среднее {formatRuNumber(item.overall.mean, 2)} {item.unit}
                      {item.current
                        ? ` · сейчас ${formatRuNumber(item.current.mean, 2)} ${item.unit}`
                        : ''}
                    </div>
                  ) : (
                    <div className="text-[10px] text-amber-200/90">данных пока мало</div>
                  )}
                  {item.changeAbs !== null && (
                    <div className="text-[10px] text-slate-400">
                      изменение к базе {formatSignedNumber(item.changeAbs, 2)} {item.unit}
                      {item.changePercent !== null
                        ? ` (${formatSignedNumber(item.changePercent, 1)}%)`
                        : ''}
                    </div>
                  )}
                  {item.targetValue !== null && (
                    <div className="text-[10px] text-slate-500">
                      цель: {formatRuNumber(item.targetValue, 2)} {item.unit}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {stats.retrospective && (
          <div
            data-retrospective
            className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1.5"
          >
            <div className="text-[11px] font-bold text-slate-200">
              Сравнение с периодом до старта ({stats.retrospective.startDate} —{' '}
              {stats.retrospective.endDate}, {stats.retrospective.days} дн до начала)
            </div>
            {stats.retrospective.outcomes.map((item) => (
              <div
                key={item.metricId || item.name}
                data-retrospective-outcome={item.metricId || item.name}
                className="text-[11px] text-slate-300 leading-relaxed"
              >
                <strong className="text-slate-100">{item.name}:</strong>{' '}
                {item.before && item.current ? (
                  <>
                    до старта {formatRuNumber(item.before.mean, 2)} {item.unit} (n={item.n}) → сейчас{' '}
                    {formatRuNumber(item.current.mean, 2)} {item.unit}
                    {item.changeAbs !== null
                      ? ` · ${formatSignedNumber(item.changeAbs, 2)} ${item.unit}`
                      : ''}
                    {item.changePercent !== null
                      ? ` (${formatSignedNumber(item.changePercent, 1)}%)`
                      : ''}
                  </>
                ) : (
                  <span className="text-slate-500">
                    {item.n === 0
                      ? 'нет данных приложения за период до старта'
                      : 'пока мало текущих замеров'}
                  </span>
                )}
              </div>
            ))}
            <p className="text-[10px] text-slate-500 leading-relaxed">
              Ретроспективное сравнение описательное: прошлые данные могли собираться иначе, оно не
              доказывает причинность.
            </p>
          </div>
        )}

        {(experiment.protocolChanges || []).length > 0 && (
          <div
            data-protocol-changes
            className="p-3 rounded-xl bg-slate-950/60 border border-violet-500/25 space-y-1"
          >
            <div className="text-[11px] font-bold text-violet-200">История изменений протокола</div>
            {(experiment.protocolChanges || []).map((change, index) => (
              <div key={index} className="text-[11px] text-slate-300 leading-relaxed">
                <span className="text-slate-500">{change.date}:</span> {change.note}
                {change.significant ? (
                  <span className="text-amber-300"> (существенное изменение)</span>
                ) : null}
              </div>
            ))}
          </div>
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

        <div
          data-confounders-block
          className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/25 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[11px] font-bold text-amber-200 uppercase tracking-wider">
              Исказители
            </h3>
            <span className="text-[10px] text-slate-400">
              дней с исказителями: {stats.confounders.days} · отметок: {stats.confounders.totalMarks}
            </span>
          </div>
          {stats.confounders.items.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {stats.confounders.items.map((item) => (
                <span
                  key={item.id}
                  data-confounder-stat={item.id}
                  title={getLabConfounder(item.id)?.hint || item.label}
                  className="px-2 py-1 rounded-lg bg-slate-950/70 border border-amber-500/25 text-[10px] text-amber-100"
                >
                  <strong>{item.label}</strong> · {item.days} дн.
                  {item.outcomeMean !== null && (
                    <span className="text-slate-400">
                      {' '}
                      · среднее результата {formatRuNumber(item.outcomeMean, 2)} {outcome.unit}
                    </span>
                  )}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Исказители пока не отмечены. В чек-ине можно отметить стресс, недосып, простуду, боль, алкоголь
              и другие события — они помогают увидеть контекст дня.
            </p>
          )}
          <p className="text-[10px] text-slate-400 leading-relaxed">
            Исказители не исключаются из основной статистики: дни остаются в расчёте, а ниже показан
            дополнительный расчёт без явных исказителей.
          </p>
          <div
            data-sensitivity-block
            className="p-2.5 rounded-lg bg-slate-950/60 border border-slate-800 space-y-1"
          >
            <div className="text-[11px] font-bold text-slate-200">Без явных исказителей</div>
            {stats.sensitivity.insufficientData || stats.sensitivity.excludedDays === 0 ? (
              <p className="text-[11px] text-amber-200/90 leading-relaxed">
                {stats.sensitivity.insufficientData
                  ? stats.sensitivity.note || 'Данных пока мало.'
                  : stats.sensitivity.note || 'Исказители не отмечены.'}
              </p>
            ) : (
              <div className="text-[11px] text-slate-300 leading-relaxed space-y-0.5">
                <div>
                  Исключено дней: {stats.sensitivity.excludedDays} · замеров результата:{' '}
                  {stats.sensitivity.outcomeN}
                  {stats.sensitivity.overall
                    ? ` · среднее ${formatRuNumber(stats.sensitivity.overall.mean, 2)} ${outcome.unit}`.trimEnd()
                    : ''}
                  {stats.sensitivity.changeAbs !== null
                    ? ` · изменение к базе ${formatSignedNumber(stats.sensitivity.changeAbs, 2)} ${outcome.unit}`.trimEnd()
                    : ''}
                  {stats.sensitivity.changePercent !== null
                    ? ` (${formatSignedNumber(stats.sensitivity.changePercent, 1)}%)`
                    : ''}
                </div>
                <div className="text-[10px] text-slate-500">{stats.sensitivity.note}</div>
              </div>
            )}
          </div>
        </div>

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
          <div
            data-ai-conclusion
            data-ai-conclusion-kind={latest.kind || 'experiment'}
            className="p-3.5 rounded-xl bg-gradient-to-br from-violet-950/30 to-slate-950/60 border border-violet-500/30 space-y-2.5"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <LabBadge tone={verdictTone(conclusionVerdict(latest))}>
                {verdictLabel(conclusionVerdict(latest))}
              </LabBadge>
              <LabBadge tone="violet">
                {latest.provider && latest.provider !== 'heuristic'
                  ? `ИИ · ${latest.provider}`
                  : 'без ИИ (статистика)'}
              </LabBadge>
              {latest.kind === 'series' && <LabBadge tone="violet">сравнение попыток</LabBadge>}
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
                      {conclusion.kind === 'series' && (
                        <LabBadge tone="violet">сравнение попыток</LabBadge>
                      )}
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
              const dayConfounders = normalizeConfounders(log.confounders);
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
                      {dayConfounders.length > 0 && (
                        <div
                          className="flex flex-wrap items-center gap-1 mt-1.5"
                          data-log-confounders={dayConfounders.join(',')}
                        >
                          <span className="text-[10px] font-semibold text-amber-300/90">Исказители:</span>
                          {dayConfounders.map((id) => {
                            const info = getLabConfounder(id);
                            return (
                              <span
                                key={id}
                                title={info?.hint || info?.label || id}
                                className="px-1.5 py-0.5 rounded-full text-[10px] bg-amber-500/15 text-amber-200 border border-amber-500/30"
                              >
                                {info?.shortLabel || confounderLabel(id)}
                              </span>
                            );
                          })}
                        </div>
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
