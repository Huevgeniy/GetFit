import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calculator,
  Calendar,
  ChevronRight,
  Dumbbell,
  GitMerge,
  HeartPulse,
  Info,
  LineChart as LineChartIcon,
  ListChecks,
  Plus,
  Scale,
  Star,
  Trophy,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  PerformanceEntry,
  PersonalRecord,
  PersonalRecordMetric,
  ProgressVariant,
  ProgressVariantKind,
  UserProfile,
  WorkoutRecord,
} from '../types';
import {
  bodyweightInfoForVariant,
  buildExerciseSeries,
  buildPerformanceSeries,
  buildRecordMatrix,
  collectHistoryVariants,
  dateKeyToTimestamp,
  defaultRecordMetric,
  filterSeriesByPeriod,
  formatDuration,
  formatFullDateLabel,
  formatPace,
  formatProgressNumber,
  formatRecordEvent,
  isLowerBetterMetric,
  progressVariantMatchesName,
  recordMetricLabel,
  resolveProgressVariant,
  todayKey,
  type ProgressMetric,
  type RepsMode,
} from '../lib/progress';
import { OneRepMaxCalculator } from './OneRepMaxCalculator';
import { ManualResultModal } from './ManualResultModal';
import { PerformanceEntryModal } from './PerformanceEntryModal';
import { ProgressVariantManager } from './ProgressVariantManager';
import { ProgressVariantPicker } from './ProgressVariantPicker';

interface ProgressChartsProps {
  pastWorkouts: WorkoutRecord[];
  user?: UserProfile;
  personalRecords?: PersonalRecord[];
  variants?: ProgressVariant[];
  performanceEntries?: PerformanceEntry[];
  /** Открывает модальный отчёт по периодам. */
  onOpenStats?: () => void;
  /** Добавляет ручной результат в общую историю и синхронизирует рекорды профиля. */
  onAddManualResult?: (record: WorkoutRecord, variant?: ProgressVariant) => void;
  /** Кардио и комплексы живут отдельно от силовых тренировок. */
  onAddPerformanceEntry?: (entry: PerformanceEntry, variant?: ProgressVariant) => void;
  onCreateVariant?: (name: string, kind: ProgressVariantKind) => ProgressVariant | undefined;
  onRenameVariant?: (id: string, name: string) => void;
  onMergeVariants?: (targetId: string, sourceId: string) => void;
  /** Дата рекорда профиля правится и здесь, и в профиле. */
  onUpdatePersonalRecord?: (id: string, update: Partial<PersonalRecord>) => void;
  /** Полный ручной ввод тренировки — общий мастер с «Тренировками». */
  onOpenFullWorkout?: () => void;
  /** Переключает на историю и раскрывает нужную запись. */
  onOpenWorkout?: (workoutId: string) => void;
  initialTab?: 'chart' | 'records' | 'calculator';
}

const PERIODS = [
  { days: 30, label: '30 дней' },
  { days: 90, label: '90 дней' },
  { days: 365, label: 'Год' },
  { days: 0, label: 'Всё' },
];

const STRENGTH_METRICS: ProgressMetric[] = ['one_rep_max', 'max_weight', 'reps', 'tonnage'];
const PERFORMANCE_METRICS: PersonalRecordMetric[] = ['time', 'distance', 'pace', 'rounds'];

const round1 = (value: number): number => Math.round(value * 10) / 10;

const formatTonnage = (kg: number): string =>
  kg >= 1000 ? `${formatProgressNumber(kg / 1000, 2)} т` : `${formatProgressNumber(kg, 0)} кг`;

const formatMetricValue = (value: number, metric: ProgressMetric): string =>
  metric === 'tonnage'
    ? formatTonnage(value)
    : `${formatProgressNumber(value)} ${metric === 'reps' ? 'повт.' : 'кг'}`;

const metricTitle = (metric: ProgressMetric): string => {
  switch (metric) {
    case 'one_rep_max':
      return '1ПМ';
    case 'max_weight':
      return 'Рабочий вес';
    case 'reps':
      return 'Повторения';
    case 'tonnage':
      return 'Тоннаж упражнения';
    default:
      return '';
  }
};

const metricDescription = (metric: ProgressMetric, repsMode: RepsMode): string => {
  switch (metric) {
    case 'one_rep_max':
      return 'Оценка по лучшему подходу';
    case 'max_weight':
      return 'Пиковая нагрузка подхода';
    case 'reps':
      return repsMode === 'best_set' ? 'Повторения в лучшем подходе' : 'Всего за тренировку';
    case 'tonnage':
      return 'Сумма вес × повторы';
    default:
      return '';
  }
};

const performanceMetricTitle = (metric: PersonalRecordMetric): string => {
  switch (metric) {
    case 'time':
      return 'Время';
    case 'distance':
      return 'Дистанция';
    case 'pace':
      return 'Темп';
    case 'rounds':
      return 'Раунды';
    default:
      return 'Результат';
  }
};

const performanceMetricDescription = (metric: PersonalRecordMetric): string => {
  switch (metric) {
    case 'time':
      return 'Лучшее время';
    case 'distance':
      return 'Максимальная дистанция';
    case 'pace':
      return 'Мин/км или мин/100 м';
    case 'rounds':
      return 'Больше — лучше';
    default:
      return '';
  }
};

const formatPerformanceValue = (
  value: number,
  metric: PersonalRecordMetric,
  unit: 'min_km' | 'min_100m' = 'min_km',
): string => {
  switch (metric) {
    case 'time':
      return formatDuration(value);
    case 'distance':
      return `${formatProgressNumber(value, 2)} км`;
    case 'pace':
      return formatPace(value, unit);
    case 'rounds':
      return `${value} раунд.`;
    default:
      return formatProgressNumber(value);
  }
};

const formatRest = (seconds: number | undefined): string => {
  if (!seconds || seconds <= 0) return '—';
  const min = Math.floor(seconds / 60);
  const sec = Math.round(seconds % 60);
  return `${min}:${String(sec).padStart(2, '0')}`;
};

const ChangeBadge: React.FC<{ value: number; unit: string; lowerBetter?: boolean }> = ({
  value,
  unit,
  lowerBetter,
}) => {
  const up = value > 0;
  const good = lowerBetter ? !up : up;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] font-bold ${
        good
          ? 'border-emerald-500/40 bg-emerald-950/80 text-emerald-400'
          : 'border-rose-500/40 bg-rose-950/70 text-rose-300'
      }`}
    >
      {up ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
      <span>
        {up ? '+' : ''}
        {formatProgressNumber(value)} {unit}
      </span>
    </span>
  );
};

const SummaryCard: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div className="rounded-xl border border-[#1e293b] bg-[#101820] p-2.5">
    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
    <div className="mt-0.5 font-mono text-sm font-bold text-slate-100">{children}</div>
  </div>
);

interface ChartSeriesPoint {
  id: string;
  label: string;
  value: number;
}

const ProgressLineChart: React.FC<{
  id: string;
  points: ChartSeriesPoint[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  formatValue: (value: number) => string;
}> = ({ id, points, selectedId, onSelect, formatValue }) => {
  if (points.length === 0) return null;
  const values = points.map((point) => point.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = rawMax - rawMin;
  const padding = span > 0 ? span * 0.18 : Math.max(1, rawMax * 0.1);
  const chartMinY = Math.max(0, Math.floor((rawMin - padding) * 10) / 10);
  const chartMaxY = Math.max(chartMinY + 1, Math.ceil((rawMax + padding) * 10) / 10);
  const plotX = (index: number): number =>
    points.length <= 1 ? 170 : 20 + (index / (points.length - 1)) * 300;
  const plotY = (value: number): number =>
    120 - ((value - chartMinY) / Math.max(0.1, chartMaxY - chartMinY)) * 100;
  const coords = points.map((point, index) => ({
    x: plotX(index),
    y: plotY(point.value),
  }));
  const linePath = coords
    .map((coord, index) => `${index === 0 ? 'M' : 'L'} ${coord.x} ${coord.y}`)
    .join(' ');
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x} 130 L ${coords[0].x} 130 Z`
      : '';
  const activeIndex = selectedId ? points.findIndex((point) => point.id === selectedId) : -1;
  const resolvedActive = activeIndex >= 0 ? activeIndex : points.length - 1;
  const labelIndices =
    points.length <= 6
      ? points.map((_, index) => index)
      : Array.from(
          new Set([
            0,
            points.length - 1,
            ...Array.from({ length: 4 }, (_, index) =>
              Math.round((index + 1) * ((points.length - 1) / 5)),
            ),
          ]),
        ).sort((a, b) => a - b);

  return (
    <div id={id} className="relative select-none">
      <div className="relative h-44 w-full">
        <div className="absolute left-1 top-0 z-10 font-mono text-[9px] text-slate-500">
          {formatValue(chartMaxY)}
        </div>
        <div className="absolute bottom-0 left-1 z-10 font-mono text-[9px] text-slate-500">
          {formatValue(chartMinY)}
        </div>
        <svg
          className="h-full w-full overflow-visible"
          viewBox="0 0 340 140"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="progressMintGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
            </linearGradient>
          </defs>

          <line x1="0" y1="20" x2="340" y2="20" stroke="#1f2937" strokeDasharray="3 3" />
          <line x1="0" y1="70" x2="340" y2="70" stroke="#1f2937" strokeDasharray="3 3" />
          <line x1="0" y1="120" x2="340" y2="120" stroke="#1f2937" strokeDasharray="3 3" />

          {coords.length > 1 && (
            <>
              <path d={areaPath} fill="url(#progressMintGradient)" />
              <path
                d={linePath}
                fill="none"
                stroke="#10b981"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}

          {resolvedActive >= 0 && coords[resolvedActive] && (
            <line
              x1={coords[resolvedActive].x}
              y1="10"
              x2={coords[resolvedActive].x}
              y2="130"
              stroke="#10b981"
              strokeOpacity="0.18"
              strokeWidth="1"
            />
          )}

          {coords.map((coord, index) => {
            const isSelected = index === resolvedActive;
            return (
              <g key={points[index].id} onClick={() => onSelect(points[index].id)} className="cursor-pointer">
                <circle cx={coord.x} cy={coord.y} r="11" fill="transparent" />
                <circle
                  cx={coord.x}
                  cy={coord.y}
                  r={isSelected ? 6 : 4}
                  fill={isSelected ? '#34d399' : '#059669'}
                  stroke="#0b0f12"
                  strokeWidth="2"
                />
              </g>
            );
          })}
        </svg>
      </div>

      <div className="relative mt-2 h-5">
        {labelIndices.map((index) => {
          const point = points[index];
          const left = (plotX(index) / 340) * 100;
          const isFirst = index === 0;
          const isLast = index === points.length - 1;
          return (
            <button
              key={point.id}
              type="button"
              onClick={() => onSelect(point.id)}
              style={{
                left: `${left}%`,
                transform: isFirst
                  ? 'translateX(0)'
                  : isLast
                    ? 'translateX(-100%)'
                    : 'translateX(-50%)',
              }}
              className={`absolute whitespace-nowrap font-mono text-[9px] transition-colors hover:text-emerald-400 ${
                index === resolvedActive ? 'font-bold text-emerald-400' : 'text-slate-500'
              }`}
            >
              {point.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};

const RecordValueCard: React.FC<{
  label: string;
  value: string;
  date?: string;
  hint?: string;
  tone?: 'emerald' | 'cyan' | 'amber' | 'violet';
}> = ({ label, value, date, hint, tone = 'emerald' }) => {
  const toneClass =
    tone === 'cyan'
      ? 'text-cyan-300 border-cyan-500/25 bg-cyan-500/5'
      : tone === 'amber'
        ? 'text-amber-300 border-amber-500/25 bg-amber-500/5'
        : tone === 'violet'
          ? 'text-violet-300 border-violet-500/25 bg-violet-500/5'
          : 'text-emerald-300 border-emerald-500/25 bg-emerald-500/5';
  return (
    <div className={`rounded-xl border p-2.5 ${toneClass}`}>
      <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="mt-0.5 font-mono text-sm font-bold">{value}</div>
      {hint && <div className="mt-0.5 text-[9px] text-slate-500">{hint}</div>}
      {date && <div className="mt-0.5 text-[9px] text-slate-500">{date}</div>}
    </div>
  );
};

export const ProgressCharts: React.FC<ProgressChartsProps> = ({
  pastWorkouts,
  user,
  personalRecords,
  variants,
  performanceEntries,
  onOpenStats,
  onAddManualResult,
  onAddPerformanceEntry,
  onCreateVariant,
  onRenameVariant,
  onMergeVariants,
  onUpdatePersonalRecord,
  onOpenFullWorkout,
  onOpenWorkout,
  initialTab = 'chart',
}) => {
  const userDisciplines = user?.selectedDisciplines || [
    'powerlifting',
    'streetlifting',
    'fitness',
  ];
  const hasStrengthDiscipline = userDisciplines.some((discipline) =>
    ['powerlifting', 'streetlifting', 'bodybuilding', 'weightlifting', 'crossfit'].includes(
      discipline,
    ),
  );

  const entries = Array.isArray(performanceEntries) ? performanceEntries : [];
  const incomingVariants = Array.isArray(variants) ? variants : [];
  const availableVariants = useMemo(
    () => collectHistoryVariants(incomingVariants, pastWorkouts, entries),
    [incomingVariants, pastWorkouts, entries],
  );
  const preferredVariant =
    resolveProgressVariant(availableVariants, 'Жим штанги лежа') || availableVariants[0];

  const [activeTab, setActiveTab] = useState<'chart' | 'records' | 'calculator'>(initialTab);
  const [selectedVariantId, setSelectedVariantId] = useState(preferredVariant?.id || '');
  const [strengthMetric, setStrengthMetric] = useState<ProgressMetric>('one_rep_max');
  const [performanceMetric, setPerformanceMetric] = useState<PersonalRecordMetric>('time');
  const [repsMode, setRepsMode] = useState<RepsMode>('total');
  const [periodDays, setPeriodDays] = useState(0);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [isManualOpen, setIsManualOpen] = useState(false);
  const [isPerformanceOpen, setIsPerformanceOpen] = useState(false);
  const [isManagerOpen, setIsManagerOpen] = useState(false);
  const [comparableRestOnly, setComparableRestOnly] = useState(false);

  const selectedVariant =
    availableVariants.find((variant) => variant.id === selectedVariantId) || preferredVariant;
  const selectedKind: ProgressVariantKind = selectedVariant?.kind || 'strength';
  const isPerformance = selectedKind === 'cardio' || selectedKind === 'complex';

  useEffect(() => {
    if (!selectedVariantId && preferredVariant) {
      setSelectedVariantId(preferredVariant.id);
      return;
    }
    if (
      selectedVariantId &&
      !availableVariants.some((variant) => variant.id === selectedVariantId) &&
      preferredVariant
    ) {
      setSelectedVariantId(preferredVariant.id);
    }
  }, [availableVariants, preferredVariant, selectedVariantId]);

  useEffect(() => {
    setSelectedPointId(null);
    setComparableRestOnly(false);
  }, [selectedVariantId]);

  const allStrengthPoints = useMemo(() => {
    if (!selectedVariant || isPerformance) return [];
    return buildExerciseSeries(pastWorkouts, selectedVariant.name, {
      user,
      dedupe: true,
      aliases: selectedVariant.aliases,
      variantId: selectedVariant.id,
      variant: selectedVariant,
    });
  }, [pastWorkouts, selectedVariant, isPerformance, user]);

  const allPerformancePoints = useMemo(() => {
    if (!selectedVariant || !isPerformance) return [];
    return buildPerformanceSeries(entries, selectedVariant.id, selectedVariant);
  }, [entries, selectedVariant, isPerformance]);

  const periodStrength = useMemo(
    () => filterSeriesByPeriod(allStrengthPoints, periodDays),
    [allStrengthPoints, periodDays],
  );
  const periodPerformance = useMemo(
    () =>
      periodDays > 0
        ? allPerformancePoints.filter(
            (point) => point.timestamp >= Date.now() - periodDays * 24 * 60 * 60 * 1000,
          )
        : allPerformancePoints,
    [allPerformancePoints, periodDays],
  );

  const latestRest = periodStrength[periodStrength.length - 1]?.restSeconds;
  const comparableThreshold = latestRest ? latestRest * 0.3 : 0;
  const chartStrengthPoints =
    comparableRestOnly && latestRest
      ? periodStrength.filter(
          (point) =>
            point.restSeconds !== undefined &&
            Math.abs(point.restSeconds - latestRest) <= comparableThreshold,
        )
      : periodStrength;

  const activePoint =
    chartStrengthPoints.find((point) => point.id === selectedPointId) ||
    chartStrengthPoints[chartStrengthPoints.length - 1];
  const activePerformance =
    periodPerformance.find((point) => point.id === selectedPointId) ||
    periodPerformance[periodPerformance.length - 1];

  const strengthSeriesPoints: ChartSeriesPoint[] = chartStrengthPoints.map((point) => ({
    id: point.id,
    label: point.dateLabel,
    value:
      strengthMetric === 'one_rep_max'
        ? point.oneRepMax
        : strengthMetric === 'max_weight'
          ? point.maxWeight
          : strengthMetric === 'reps'
            ? repsMode === 'best_set'
              ? point.repsBestSet
              : point.repsTotal
            : point.tonnage,
  }));

  const performanceSeriesPoints: ChartSeriesPoint[] = periodPerformance.map((point) => {
    const value =
      performanceMetric === 'distance'
        ? Math.round(((point.distanceM || 0) / 1000) * 100) / 100
        : performanceMetric === 'pace'
          ? point.pace || 0
          : performanceMetric === 'rounds'
            ? point.rounds || 0
            : point.timeSeconds || 0;
    return { id: point.id, label: point.dateLabel, value };
  });

  const strengthDelta =
    chartStrengthPoints.length > 1
      ? round1(
          strengthSeriesPoints[strengthSeriesPoints.length - 1].value -
            strengthSeriesPoints[0].value,
        )
      : 0;
  const performanceDelta =
    performanceSeriesPoints.length > 1
      ? round1(
          performanceSeriesPoints[performanceSeriesPoints.length - 1].value -
            performanceSeriesPoints[0].value,
        )
      : 0;
  const lowerBetter = isLowerBetterMetric(performanceMetric);
  const activeMetricValue = isPerformance
    ? performanceSeriesPoints.find((point) => point.id === activePerformance?.id)?.value || 0
    : strengthSeriesPoints.find((point) => point.id === activePoint?.id)?.value || 0;

  const matrix = useMemo(
    () =>
      selectedVariant && !isPerformance
        ? buildRecordMatrix(pastWorkouts, selectedVariant.name, {
            user,
            aliases: selectedVariant.aliases,
            variantId: selectedVariant.id,
            variant: selectedVariant,
          })
        : undefined,
    [pastWorkouts, selectedVariant, isPerformance, user],
  );

  const weightRows = matrix
    ? Object.values(matrix.weightForReps).sort((a, b) => (a.reps || 0) - (b.reps || 0))
    : [];
  const repsRows = matrix
    ? Object.values(matrix.repsAtWeight).sort((a, b) => (a.weight || 0) - (b.weight || 0))
    : [];

  const matchedRecords = useMemo(() => {
    if (!selectedVariant) return [];
    return (personalRecords || []).filter(
      (record) =>
        record.variantId === selectedVariant.id ||
        progressVariantMatchesName(selectedVariant, record.title),
    );
  }, [personalRecords, selectedVariant]);

  const bestPerformance = useMemo(() => {
    if (!selectedVariant) return undefined;
    const values = periodPerformance.filter((point) => point.timeSeconds);
    if (values.length === 0) return undefined;
    return values.reduce((best, point) =>
      (point.timeSeconds || Infinity) < (best.timeSeconds || Infinity) ? point : best,
    );
  }, [periodPerformance, selectedVariant]);

  const handleManualSave = (record: WorkoutRecord, variant: ProgressVariant) => {
    onAddManualResult?.(record, variant);
    setSelectedVariantId(variant.id);
    setSelectedPointId(record.id);
    setActiveTab('chart');
  };

  const handlePerformanceSave = (entry: PerformanceEntry, variant: ProgressVariant) => {
    onAddPerformanceEntry?.(entry, variant);
    setSelectedVariantId(variant.id);
    setSelectedPointId(entry.id);
    setActiveTab('records');
  };

  return (
    <div className="space-y-4 pb-20">
      {onOpenStats && (
        <button
          type="button"
          id="open-period-stats"
          onClick={onOpenStats}
          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-cyan-500/30 bg-gradient-to-r from-cyan-950/60 via-[#12181f] to-emerald-950/60 p-3.5 text-left transition-all hover:border-cyan-400/60 active:scale-[0.99]"
        >
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/20 p-2 text-cyan-400">
              <BarChart3 className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-100">Отчёт за период</div>
              <div className="text-[11px] text-slate-400">
                Тренировки, общий вес, шаги, сон, питание и вес тела — выберите 7, 30 или 90 дней
              </div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-cyan-400" />
        </button>
      )}

      <div className="flex gap-1 rounded-xl border border-[#1e293b] bg-[#12181f] p-1">
        <button
          id="progress-chart-tab"
          type="button"
          onClick={() => setActiveTab('chart')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-all ${
            activeTab === 'chart'
              ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <LineChartIcon className="h-3.5 w-3.5" />
          <span>Динамика</span>
        </button>
        <button
          id="progress-records-tab"
          type="button"
          onClick={() => setActiveTab('records')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-all ${
            activeTab === 'records'
              ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Trophy className="h-3.5 w-3.5" />
          <span>Рекорды</span>
        </button>
        {hasStrengthDiscipline && (
          <button
            id="progress-calculator-tab"
            type="button"
            onClick={() => setActiveTab('calculator')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-all ${
              activeTab === 'calculator'
                ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            <span>Калькулятор 1ПМ</span>
          </button>
        )}
      </div>

      {activeTab === 'calculator' ? (
        <OneRepMaxCalculator user={user} />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1.5">
            {onAddManualResult && (
              <button
                id="progress-add-manual"
                type="button"
                onClick={() => setIsManualOpen(true)}
                className="flex flex-col items-start justify-center gap-0.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-2 text-left text-xs font-bold text-emerald-300 transition-colors hover:bg-emerald-500/15"
              >
                <span className="flex items-center gap-1.5">
                  <Plus className="h-4 w-4" />
                  Добавить рекорд
                </span>
                <span className="text-[9px] font-normal text-emerald-200/60">
                  Добавить результат вручную
                </span>
              </button>
            )}
            {onOpenFullWorkout && (
              <button
                id="progress-add-workout"
                type="button"
                onClick={onOpenFullWorkout}
                className="flex flex-col items-start justify-center gap-0.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-2 text-left text-xs font-bold text-cyan-300 transition-colors hover:bg-cyan-500/15"
              >
                <span className="flex items-center gap-1.5">
                  <Dumbbell className="h-4 w-4" />
                  Добавить тренировку
                </span>
                <span className="text-[9px] font-normal text-cyan-200/60">
                  Несколько упражнений и подходов
                </span>
              </button>
            )}
            {onAddPerformanceEntry && (
              <button
                id="progress-add-performance"
                type="button"
                onClick={() => setIsPerformanceOpen(true)}
                className="flex flex-col items-start justify-center gap-0.5 rounded-xl border border-violet-500/35 bg-violet-500/10 px-2.5 py-2 text-left text-xs font-bold text-violet-300 transition-colors hover:bg-violet-500/15"
              >
                <span className="flex items-center gap-1.5">
                  <HeartPulse className="h-4 w-4" />
                  Кардио / комплекс
                </span>
                <span className="text-[9px] font-normal text-violet-200/60">
                  Время, дистанция, темп, раунды
                </span>
              </button>
            )}
            {(onCreateVariant || onRenameVariant || onMergeVariants) && (
              <button
                id="progress-variant-manager-open"
                type="button"
                onClick={() => setIsManagerOpen(true)}
                className="flex flex-col items-start justify-center gap-0.5 rounded-xl border border-amber-500/30 bg-amber-500/8 px-2.5 py-2 text-left text-xs font-bold text-amber-300 transition-colors hover:bg-amber-500/12"
              >
                <span className="flex items-center gap-1.5">
                  <GitMerge className="h-4 w-4" />
                  Реестр вариантов
                </span>
                <span className="text-[9px] font-normal text-amber-200/60">
                  Создать, переименовать, объединить
                </span>
              </button>
            )}
          </div>

          <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Вариант для анализа
              </span>
              <span className="font-mono text-[11px] text-emerald-400">
                {isPerformance ? periodPerformance.length : periodStrength.length} записей
              </span>
            </div>
            {availableVariants.length > 0 ? (
              <ProgressVariantPicker
                variants={availableVariants}
                value={selectedVariant?.name || ''}
                selectedVariantId={selectedVariant?.id}
                onChange={(text) => {
                  const resolved = resolveProgressVariant(availableVariants, text);
                  if (resolved) setSelectedVariantId(resolved.id);
                }}
                onSelect={(variant) => setSelectedVariantId(variant.id)}
                onCreate={onCreateVariant}
                allowCreate={Boolean(onCreateVariant)}
                inputId="progress-variant-picker"
                listId="progress-variant-picker-list"
                label="Упражнение или кардио"
                placeholder="Найти упражнение, кардио или комплекс"
              />
            ) : (
              <div className="rounded-lg border border-[#223040] bg-[#0d141b] p-3 text-center text-[11px] text-slate-400">
                Пока нет данных. Добавьте рекорд, тренировку или кардио — вариант появится здесь.
              </div>
            )}
            {selectedVariant && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="rounded-lg bg-[#18232f] px-2 py-0.5 text-[9px] font-bold text-slate-300">
                  {selectedKind === 'bodyweight'
                    ? 'Своё тело'
                    : selectedKind === 'cardio'
                      ? 'Кардио'
                      : selectedKind === 'complex'
                        ? 'Комплекс'
                        : 'Силовое'}
                </span>
                {selectedVariant.isLowerBetter && (
                  <span className="rounded-lg bg-blue-500/15 px-2 py-0.5 text-[9px] font-bold text-blue-300">
                    меньше = лучше
                  </span>
                )}
                {matchedRecords.length > 0 && (
                  <span className="rounded-lg bg-amber-500/15 px-2 py-0.5 text-[9px] font-bold text-amber-300">
                    рекордов профиля: {matchedRecords.length}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Период
              </span>
              <div className="flex gap-1">
                {PERIODS.map((period) => (
                  <button
                    key={period.days}
                    id={`progress-period-${period.days}`}
                    type="button"
                    onClick={() => setPeriodDays(period.days)}
                    className={`rounded-lg px-2 py-1 text-[10px] font-bold transition-colors ${
                      periodDays === period.days
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-[#151c24] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {period.label}
                  </button>
                ))}
              </div>
            </div>

            {!isPerformance ? (
              <>
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Тип графика прогресса
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {STRENGTH_METRICS.map((metric) => (
                    <button
                      key={metric}
                      id={`progress-metric-${metric}`}
                      type="button"
                      onClick={() => setStrengthMetric(metric)}
                      className={`rounded-lg p-2 text-left transition-all ${
                        strengthMetric === metric
                          ? 'border border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                          : 'border border-transparent bg-[#151c24] text-slate-400 hover:text-slate-300'
                      }`}
                    >
                      <div className="text-[10px] font-bold uppercase">{metricTitle(metric)}</div>
                      <div className="mt-0.5 text-xs font-semibold">
                        {metricDescription(metric, repsMode)}
                      </div>
                    </button>
                  ))}
                </div>

                {strengthMetric === 'reps' && (
                  <div className="mt-2 flex gap-1 rounded-lg border border-[#223040] bg-[#0d141b] p-1">
                    <button
                      type="button"
                      onClick={() => setRepsMode('total')}
                      className={`flex-1 rounded-md px-2 py-1 text-[10px] font-bold ${
                        repsMode === 'total'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Всего за тренировку
                    </button>
                    <button
                      type="button"
                      onClick={() => setRepsMode('best_set')}
                      className={`flex-1 rounded-md px-2 py-1 text-[10px] font-bold ${
                        repsMode === 'best_set'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Лучший подход
                    </button>
                  </div>
                )}

                {bodyweightInfoForVariant(selectedVariant) && (
                  <div className="mt-2 rounded-xl border border-[#223442] bg-[#0d151c] p-2.5 text-[10px] leading-relaxed text-cyan-200">
                    <span className="inline-flex items-center gap-1 font-bold">
                      <Scale className="h-3 w-3" />
                      Свой вес
                    </span>{' '}
                    подставляется из ближайшего замера или профиля. Для подтягиваний и брусьев
                    учитывается 100% веса тела, добавляйте только доп. отягощение.
                  </div>
                )}

                <label className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-[#223442] bg-[#0d151c] px-2.5 py-2 text-[10px] font-semibold text-slate-300">
                  <span>
                    Сопоставимые условия
                    <span className="ml-1 font-normal text-slate-500">
                      отдых ±30% от последнего
                    </span>
                  </span>
                  <input
                    id="progress-comparable-rest"
                    type="checkbox"
                    checked={comparableRestOnly}
                    disabled={!latestRest}
                    onChange={(event) => setComparableRestOnly(event.target.checked)}
                    className="h-4 w-4 accent-emerald-500 disabled:opacity-30"
                  />
                </label>
                <p className="mt-1 text-[9px] text-slate-500">
                  {latestRest
                    ? `Последний отдых: ${formatRest(latestRest)}. Записи с другим отдыхом не скрываются, пока фильтр выключен.`
                    : 'Отдых появится, если указать его в полной тренировке.'}
                </p>
              </>
            ) : (
              <>
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Метрика
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PERFORMANCE_METRICS.map((metric) => (
                    <button
                      key={metric}
                      type="button"
                      onClick={() => setPerformanceMetric(metric)}
                      className={`rounded-lg p-2 text-left transition-all ${
                        performanceMetric === metric
                          ? 'border border-cyan-500/50 bg-cyan-500/20 text-cyan-300'
                          : 'border border-transparent bg-[#151c24] text-slate-400 hover:text-slate-300'
                      }`}
                    >
                      <div className="text-[10px] font-bold uppercase">
                        {performanceMetricTitle(metric)}
                      </div>
                      <div className="mt-0.5 text-xs font-semibold">
                        {performanceMetricDescription(metric)}
                      </div>
                    </button>
                  ))}
                </div>
                {isLowerBetterMetric(performanceMetric) && (
                  <p className="mt-2 text-[9px] text-blue-300">Для этой метрики меньше = лучше.</p>
                )}
              </>
            )}
          </div>

          {activeTab === 'chart' ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {isPerformance ? (
                  <>
                    <SummaryCard label="Лучшее время">
                      {bestPerformance?.timeSeconds ? formatDuration(bestPerformance.timeSeconds) : '—'}
                    </SummaryCard>
                    <SummaryCard label="Изменение">
                      {Math.abs(performanceDelta) > 0.05 ? (
                        <ChangeBadge
                          value={lowerBetter ? -performanceDelta : performanceDelta}
                          unit={performanceMetric === 'rounds' ? 'раунд.' : performanceMetric === 'distance' ? 'км' : performanceMetric === 'pace' ? 'темп' : 'сек'}
                          lowerBetter={lowerBetter}
                        />
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </SummaryCard>
                    <SummaryCard label="Записей">{periodPerformance.length}</SummaryCard>
                    <SummaryCard label="Последняя">
                      {activePerformance?.dateLabel || '—'}
                    </SummaryCard>
                  </>
                ) : (
                  <>
                    <SummaryCard label="Лучший 1ПМ">
                      {chartStrengthPoints.length > 0
                        ? `${formatProgressNumber(Math.max(...chartStrengthPoints.map((point) => point.oneRepMax)))} кг`
                        : '—'}
                    </SummaryCard>
                    <SummaryCard label="Изменение">
                      {Math.abs(strengthDelta) > 0.05 ? (
                        <ChangeBadge
                          value={strengthDelta}
                          unit={strengthMetric === 'reps' ? 'повт.' : strengthMetric === 'tonnage' ? 'кг' : 'кг'}
                        />
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </SummaryCard>
                    <SummaryCard label="Тренировок">
                      {chartStrengthPoints.length}
                      <span className="ml-1 text-[9px] font-normal text-slate-500">
                        / {allStrengthPoints.length}
                      </span>
                    </SummaryCard>
                    <SummaryCard label="Последняя">
                      {activePoint?.dateLabel || '—'}
                    </SummaryCard>
                  </>
                )}
              </div>

              <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-4">
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      {isPerformance ? performanceMetricTitle(performanceMetric) : metricTitle(strengthMetric)}
                      {!isPerformance && strengthMetric === 'reps' && (
                        <span className="ml-1 text-slate-600">
                          · {repsMode === 'best_set' ? 'лучший подход' : 'всего'}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 font-mono text-xl font-bold text-emerald-400">
                      {activeMetricValue > 0
                        ? isPerformance
                          ? formatPerformanceValue(
                              activeMetricValue,
                              performanceMetric,
                              selectedVariant?.paceUnit || 'min_km',
                            )
                          : formatMetricValue(activeMetricValue, strengthMetric)
                        : '—'}
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-slate-400">
                      {isPerformance
                        ? activePerformance
                          ? `${activePerformance.fullDateLabel}`
                          : 'Нет записей'
                        : activePoint
                          ? `${activePoint.workoutTitle} · ${activePoint.fullDateLabel}${activePoint.timeLabel ? ` · ${activePoint.timeLabel}` : ''}`
                          : 'Нет записей'}
                    </div>
                  </div>
                  {Math.abs(isPerformance ? performanceDelta : strengthDelta) > 0.05 && (
                    <ChangeBadge
                      value={isPerformance ? (lowerBetter ? -performanceDelta : performanceDelta) : strengthDelta}
                      unit={
                        isPerformance
                          ? performanceMetric === 'rounds'
                            ? 'раунд.'
                            : performanceMetric === 'distance'
                              ? 'км'
                              : performanceMetric === 'pace'
                                ? 'темп'
                                : 'сек'
                          : strengthMetric === 'reps'
                            ? 'повт.'
                            : 'кг'
                      }
                      lowerBetter={isPerformance && lowerBetter}
                    />
                  )}
                </div>

                {(isPerformance ? periodPerformance.length : chartStrengthPoints.length) > 0 ? (
                  <ProgressLineChart
                    id={isPerformance ? 'progress-performance-chart' : 'progress-chart'}
                    points={isPerformance ? performanceSeriesPoints : strengthSeriesPoints}
                    selectedId={selectedPointId}
                    onSelect={setSelectedPointId}
                    formatValue={(value) =>
                      isPerformance
                        ? formatPerformanceValue(
                            value,
                            performanceMetric,
                            selectedVariant?.paceUnit || 'min_km',
                          )
                        : formatMetricValue(value, strengthMetric)
                    }
                  />
                ) : (
                  <div className="flex h-40 flex-col items-center justify-center gap-2 text-center text-xs text-slate-400">
                    <Dumbbell className="h-6 w-6 text-slate-600" />
                    <span>
                      {isPerformance
                        ? 'Нет кардио или комплексов для этого варианта.'
                        : allStrengthPoints.length > 0
                          ? 'За выбранный период нет данных. Попробуйте «Всё».'
                          : 'Нет данных для выбранного упражнения.'}
                    </span>
                  </div>
                )}

                {!isPerformance && activePoint && (
                  <div className="mt-4 rounded-xl border border-[#1f2a37] bg-[#0d141b] p-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                          <Calendar className="h-3.5 w-3.5 text-emerald-400" />
                          <span className="truncate">{activePoint.workoutTitle}</span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {activePoint.fullDateLabel}
                          {activePoint.timeLabel ? ` · ${activePoint.timeLabel}` : ''}
                        </div>
                      </div>
                      {onOpenWorkout && (
                        <button
                          type="button"
                          onClick={() => onOpenWorkout(activePoint.workoutId)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-300"
                        >
                          Открыть в истории
                          <ChevronRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>

                    <div className="mt-2 grid grid-cols-2 gap-2 font-mono sm:grid-cols-4">
                      <div className="rounded-lg bg-[#141d27] p-2">
                        <div className="text-[9px] uppercase text-slate-400">1ПМ</div>
                        <div className="mt-0.5 text-sm font-bold text-emerald-400">
                          {activePoint.oneRepMax > 0
                            ? `${formatProgressNumber(activePoint.oneRepMax)} кг`
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#141d27] p-2">
                        <div className="text-[9px] uppercase text-slate-400">
                          {activePoint.usesBodyweight ? 'Рабочий вес (итого)' : 'Рабочий вес'}
                        </div>
                        <div className="mt-0.5 text-sm font-bold text-cyan-300">
                          {formatProgressNumber(activePoint.maxWeight)} кг
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#141d27] p-2">
                        <div className="text-[9px] uppercase text-slate-400">Ключевой подход</div>
                        <div className="mt-0.5 text-sm font-bold text-amber-300">
                          {formatProgressNumber(activePoint.keySetWeight)} кг × {activePoint.keySetReps}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#141d27] p-2">
                        <div className="text-[9px] uppercase text-slate-400">Тоннаж</div>
                        <div className="mt-0.5 text-sm font-bold text-slate-100">
                          {formatTonnage(activePoint.tonnage)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <ListChecks className="h-3 w-3" />
                        Подходов: {activePoint.setCount}
                      </span>
                      <span>Всего повторений: {activePoint.repsTotal}</span>
                      <span className="inline-flex items-center gap-1 text-cyan-300">
                        <Star className="h-3 w-3" />
                        Ключевой: первый рабочий по умолчанию
                      </span>
                      <span className="inline-flex items-center gap-1 text-violet-300">
                        Отдых: {formatRest(activePoint.restSeconds)}
                      </span>
                    </div>

                    {activePoint.usesBodyweight && (
                      <div className="mt-1 text-[10px] text-cyan-300">
                        {formatProgressNumber(activePoint.bodyWeightKg)} кг ×{' '}
                        {Math.round(activePoint.bodyweightFactor * 100)}% +{' '}
                        {formatProgressNumber(activePoint.keySetWeight)} кг
                      </div>
                    )}

                    {activePoint.notes && (
                      <p className="mt-2 rounded-lg border border-[#223040] bg-[#101820] px-2 py-1.5 text-[10px] text-slate-400">
                        {activePoint.notes}
                      </p>
                    )}
                  </div>
                )}

                {isPerformance && activePerformance && (
                  <div className="mt-4 rounded-xl border border-[#1f2a37] bg-[#0d141b] p-3 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                      <Calendar className="h-3.5 w-3.5 text-cyan-400" />
                      {activePerformance.fullDateLabel}
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2 font-mono sm:grid-cols-4">
                      <div className="rounded-lg bg-[#141d27] p-2">
                        <div className="text-[9px] uppercase text-slate-400">Время</div>
                        <div className="mt-0.5 text-sm font-bold text-cyan-300">
                          {formatDuration(activePerformance.timeSeconds)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#141d27] p-2">
                        <div className="text-[9px] uppercase text-slate-400">Дистанция</div>
                        <div className="mt-0.5 text-sm font-bold text-slate-100">
                          {activePerformance.distanceM
                            ? `${formatProgressNumber(activePerformance.distanceM / 1000, 2)} км`
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#141d27] p-2">
                        <div className="text-[9px] uppercase text-slate-400">Темп</div>
                        <div className="mt-0.5 text-sm font-bold text-emerald-400">
                          {formatPace(
                            activePerformance.pace,
                            selectedVariant?.paceUnit || 'min_km',
                          )}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#141d27] p-2">
                        <div className="text-[9px] uppercase text-slate-400">Раунды</div>
                        <div className="mt-0.5 text-sm font-bold text-violet-300">
                          {activePerformance.rounds || '—'}
                        </div>
                      </div>
                    </div>
                    {activePerformance.entry.note && (
                      <p className="mt-2 rounded-lg border border-[#223040] bg-[#101820] px-2 py-1.5 text-[10px] text-slate-400">
                        {activePerformance.entry.note}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {!isPerformance && chartStrengthPoints.length > 0 && (
                <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <Star className="h-3.5 w-3.5 text-amber-400" />
                    Серия ключевых подходов
                  </div>
                  <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
                    {chartStrengthPoints.map((point) => (
                      <div
                        key={`key_${point.id}`}
                        className="min-w-[108px] shrink-0 rounded-lg border border-amber-500/20 bg-amber-500/5 px-2 py-1.5"
                      >
                        <div className="font-mono text-[10px] text-slate-500">{point.dateLabel}</div>
                        <div className="font-mono text-xs font-bold text-amber-300">
                          {formatProgressNumber(point.keySetWeight)} × {point.keySetReps}
                        </div>
                        <div className="text-[9px] text-slate-500">
                          {point.setCount} подх. · отдых {formatRest(point.restSeconds)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              {selectedVariant && isPerformance ? (
                <>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <RecordValueCard
                      label="Лучшее время"
                      value={
                        bestPerformance?.timeSeconds
                          ? formatDuration(bestPerformance.timeSeconds)
                          : '—'
                      }
                      date={bestPerformance?.fullDateLabel}
                      tone="cyan"
                      hint="меньше = лучше"
                    />
                    <RecordValueCard
                      label="Макс. дистанция"
                      value={
                        periodPerformance.length > 0
                          ? `${formatProgressNumber(
                              Math.max(...periodPerformance.map((point) => point.distanceM || 0)) / 1000,
                              2,
                            )} км`
                          : '—'
                      }
                      tone="emerald"
                    />
                    <RecordValueCard
                      label="Лучший темп"
                      value={formatPace(
                        periodPerformance.reduce(
                          (best, point) =>
                            point.pace && (!best || point.pace < best) ? point.pace : best,
                          0,
                        ),
                        selectedVariant.paceUnit || 'min_km',
                      )}
                      tone="violet"
                      hint="меньше = лучше"
                    />
                    <RecordValueCard
                      label="Раунды"
                      value={
                        periodPerformance.length > 0
                          ? String(
                              Math.max(...periodPerformance.map((point) => point.rounds || 0)),
                            )
                          : '—'
                      }
                      tone="amber"
                    />
                  </div>

                  <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Все метрики и история
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {periodPerformance.length} записей
                      </span>
                    </div>
                    {periodPerformance.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">
                        Пока нет записей. Добавьте кардио или комплекс.
                      </p>
                    ) : (
                      <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
                        {[...periodPerformance].reverse().map((point) => (
                          <div
                            key={point.id}
                            className="rounded-lg border border-[#223040] bg-[#0d141b] px-2.5 py-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-200">
                                {point.fullDateLabel}
                              </span>
                              <span className="font-mono text-xs font-bold text-cyan-300">
                                {formatDuration(point.timeSeconds)}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-slate-400">
                              <span>
                                {point.distanceM
                                  ? `${formatProgressNumber(point.distanceM / 1000, 2)} км`
                                  : 'без дистанции'}
                              </span>
                              <span>
                                темп{' '}
                                {formatPace(point.pace, selectedVariant.paceUnit || 'min_km')}
                              </span>
                              {point.rounds ? <span>{point.rounds} раунд.</span> : null}
                            </div>
                            {point.entry.note && (
                              <div className="mt-0.5 text-[9px] text-slate-500">
                                {point.entry.note}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : matrix ? (
                <>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <RecordValueCard
                      label="1ПМ"
                      value={matrix.oneRepMax ? formatRecordEvent(matrix.oneRepMax) : '—'}
                      date={
                        matrix.oneRepMax
                          ? formatFullDateLabel(
                              dateKeyToTimestamp(matrix.oneRepMax.dateKey),
                            )
                          : undefined
                      }
                    />
                    <RecordValueCard
                      label="Макс. нагрузка"
                      value={matrix.maxLoad ? formatRecordEvent(matrix.maxLoad) : '—'}
                      tone="cyan"
                    />
                    <RecordValueCard
                      label="Тоннаж за тренировку"
                      value={matrix.tonnage ? formatRecordEvent(matrix.tonnage) : '—'}
                      tone="violet"
                    />
                    <RecordValueCard
                      label="Подходов в матрице"
                      value={`${matrix.setCount}`}
                      tone="amber"
                      hint="все рабочие подходы"
                    />
                  </div>

                  {matrix.usesBodyweight && (
                    <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 px-3 py-2 text-[10px] text-cyan-200">
                      Для своего веса рекорды «по весу» считаются по доп. отягощению, а 1ПМ — по
                      полной нагрузке с весом тела.
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
                      <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Вес на N повторов
                      </div>
                      {weightRows.length === 0 ? (
                        <p className="py-4 text-center text-[11px] text-slate-500">Нет данных</p>
                      ) : (
                        <div className="space-y-1">
                          {weightRows.map((event) => (
                            <div
                              key={event.id}
                              className="flex items-center justify-between rounded-lg bg-[#0d141b] px-2 py-1.5"
                            >
                              <div>
                                <div className="font-mono text-xs font-bold text-emerald-300">
                                  {formatProgressNumber(event.value)} кг × {event.reps}
                                </div>
                                <div className="text-[9px] text-slate-500">
                                  {formatFullDateLabel(dateKeyToTimestamp(event.dateKey))}
                                </div>
                              </div>
                              <span className="rounded bg-[#18232f] px-1.5 py-0.5 text-[9px] text-slate-400">
                                {event.reps} повт.
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
                      <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Повторы на X кг
                      </div>
                      {repsRows.length === 0 ? (
                        <p className="py-4 text-center text-[11px] text-slate-500">Нет данных</p>
                      ) : (
                        <div className="space-y-1">
                          {repsRows.map((event) => (
                            <div
                              key={event.id}
                              className="flex items-center justify-between rounded-lg bg-[#0d141b] px-2 py-1.5"
                            >
                              <div>
                                <div className="font-mono text-xs font-bold text-cyan-300">
                                  {event.value} повт. × {formatProgressNumber(event.weight || 0)} кг
                                </div>
                                <div className="text-[9px] text-slate-500">
                                  {formatFullDateLabel(dateKeyToTimestamp(event.dateKey))}
                                </div>
                              </div>
                              <span className="rounded bg-[#18232f] px-1.5 py-0.5 text-[9px] text-slate-400">
                                {formatProgressNumber(event.weight || 0)} кг
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
                    <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <Star className="h-3.5 w-3.5 text-amber-400" />
                      Ключевые подходы по тренировкам
                    </div>
                    {allStrengthPoints.length === 0 ? (
                      <p className="py-4 text-center text-[11px] text-slate-500">Нет данных</p>
                    ) : (
                      <div className="max-h-60 space-y-1 overflow-y-auto pr-1">
                        {[...allStrengthPoints].reverse().map((point) => (
                          <div
                            key={`records_key_${point.id}`}
                            className="flex items-center justify-between rounded-lg bg-[#0d141b] px-2 py-1.5"
                          >
                            <div>
                              <div className="font-mono text-xs font-bold text-amber-300">
                                {formatProgressNumber(point.keySetWeight)} кг × {point.keySetReps}
                              </div>
                              <div className="text-[9px] text-slate-500">
                                {point.fullDateLabel} · {point.workoutTitle}
                              </div>
                            </div>
                            <span className="rounded bg-[#18232f] px-1.5 py-0.5 text-[9px] text-slate-400">
                              отдых {formatRest(point.restSeconds)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : null}

              {matchedRecords.length > 0 && selectedVariant && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                    <Trophy className="h-3.5 w-3.5" />
                    Рекорды профиля
                  </div>
                  <div className="space-y-1.5">
                    {matchedRecords.map((record) => (
                      <div
                        key={record.id}
                        className="flex items-start justify-between gap-2 rounded-lg bg-[#0d141b] px-2 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[11px] font-semibold text-slate-200">
                            {record.title}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1 text-[9px] text-slate-500">
                            <span>{recordMetricLabel(defaultRecordMetric(record))} ·</span>
                            {onUpdatePersonalRecord ? (
                              <input
                                type="date"
                                value={record.recordDate || ''}
                                max={todayKey()}
                                onChange={(event) =>
                                  onUpdatePersonalRecord(record.id, {
                                    recordDate: event.target.value || undefined,
                                  })
                                }
                                aria-label={`Дата рекорда «${record.title}»`}
                                className="w-[92px] rounded border border-transparent bg-transparent px-0 py-0 text-[9px] text-slate-500 outline-none hover:border-[#2a3a4b] focus:border-emerald-500/60"
                              />
                            ) : (
                              <span>
                                {record.recordDate ||
                                  record.history[0]?.date ||
                                  'дата не указана'}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-mono text-xs font-bold text-amber-300">
                            {record.currentBest}
                          </div>
                          <div className="text-[9px] text-slate-500">
                            {record.autoUpdate === false ? 'автообновление выкл.' : 'автообновление вкл.'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex items-start gap-1.5 rounded-xl border border-[#223040] bg-[#0d141b] px-3 py-2 text-[10px] leading-relaxed text-slate-500">
            <Info className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
            <span>
              В график попадают завершённые тренировки из истории, циклов, ИИ-записей и бота.
              Ручной результат создаёт обычную запись, а кардио и комплексы хранятся отдельно. Все
              подходы считаются рабочими.
            </span>
          </div>
        </div>
      )}

      {onAddManualResult && (
        <ManualResultModal
          isOpen={isManualOpen}
          onClose={() => setIsManualOpen(false)}
          user={user}
          variants={availableVariants}
          exerciseNames={availableVariants.map((variant) => variant.name)}
          personalRecords={personalRecords}
          initialExerciseName={selectedVariant?.name}
          onCreateVariant={onCreateVariant}
          onSave={handleManualSave}
        />
      )}

      {onAddPerformanceEntry && (
        <PerformanceEntryModal
          isOpen={isPerformanceOpen}
          onClose={() => setIsPerformanceOpen(false)}
          user={user}
          variants={availableVariants}
          initialVariantId={selectedVariant?.id}
          onCreateVariant={onCreateVariant}
          onSave={handlePerformanceSave}
        />
      )}

      {(onCreateVariant || onRenameVariant || onMergeVariants) && (
        <ProgressVariantManager
          isOpen={isManagerOpen}
          onClose={() => setIsManagerOpen(false)}
          variants={availableVariants}
          onCreate={onCreateVariant || (() => undefined)}
          onRename={onRenameVariant || (() => undefined)}
          onMerge={onMergeVariants || (() => undefined)}
        />
      )}
    </div>
  );
};
