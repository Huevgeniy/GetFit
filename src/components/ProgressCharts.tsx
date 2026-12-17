import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calculator,
  Calendar,
  Check,
  ChevronRight,
  Dumbbell,
  HeartPulse,
  Info,
  LineChart as LineChartIcon,
  Pencil,
  Plus,
  Scale,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  PerformanceEntry,
  PersonalRecord,
  ProgressOpenTarget,
  ProgressVariant,
  ProgressVariantKind,
  UserProfile,
  WorkoutRecord,
} from '../types';
import {
  bodyweightInfoForVariant,
  buildExerciseSeries,
  buildPerformanceOverallSeries,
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
  performanceChartMetricValue,
  performanceChartMetrics,
  performanceEntryConditions,
  progressVariantMatchesName,
  recordMetricLabel,
  resolveProgressVariant,
  todayKey,
  type PerformanceChartMetric,
  type ProgressMetric,
  type RepsMode,
} from '../lib/progress';
import { normalizeBodyProfile, latestMeasurement } from '../lib/bodyModel';
import {
  addBodyCustomMetric,
  BODY_CUSTOM_PREFIX,
  bodyProgressMetricInfo,
  buildBodyProgressSeries,
  listBodyProgressMetrics,
  removeBodyCustomMetric,
  renameBodyCustomMetric,
  setBodyCustomMetricValue,
  type BodyProgressGroup,
} from '../lib/bodyProgress';
import type { ParsedEntryDraft } from '../lib/entryParser';
import { OneRepMaxCalculator } from './OneRepMaxCalculator';
import { BodyMeasurementsAnalysis } from './BodyMeasurementsAnalysis';
import { AiEntryModal } from './AiEntryModal';
import { PerformanceEntryModal } from './PerformanceEntryModal';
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
  onOpenFullWorkout?: (draft?: ParsedEntryDraft) => void;
  /** Переключает на историю и раскрывает нужную запись. */
  onOpenWorkout?: (workoutId: string) => void;
  /** Правка тела: свои метрики и значения. */
  onUpdateUser?: (updated: Partial<UserProfile>) => void;
  /** Переход в профиль на вкладку «Состав тела» для замеров и веса. */
  onOpenBody?: () => void;
  /** Переход в профиль на вкладку «Состав тела» для нового InBody. */
  onOpenInBody?: () => void;
  /** Переход в профиль к форме рекорда. */
  onOpenProfileRecords?: () => void;
  initialTab?: 'chart' | 'calculator';
  /** Deep-link из профиля или другого экрана сразу к нужному графику. */
  initialTarget?: ProgressOpenTarget;
}

const PERIODS = [
  { days: 30, label: '30 дней' },
  { days: 90, label: '90 дней' },
  { days: 365, label: 'Год' },
  { days: 0, label: 'Всё' },
];

const STRENGTH_METRICS: ProgressMetric[] = ['one_rep_max', 'max_weight', 'reps', 'tonnage'];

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

const formatPerformanceMetric = (
  value: number,
  metric: PerformanceChartMetric,
  paceUnit: 'min_km' | 'min_100m' = 'min_km',
): string => {
  switch (metric.unit) {
    case 'duration':
      return formatDuration(value);
    case 'km':
      return `${formatProgressNumber(value, 2)} км`;
    case 'pace':
      return formatPace(value, paceUnit);
    case 'percent':
      return `${formatProgressNumber(value, 1)}%`;
    case 'count':
      return metric.kind === 'rounds'
        ? `${formatProgressNumber(value, 0)} раунд.`
        : `${formatProgressNumber(value, 0)} повт.`;
    case 'kg':
      return `${formatProgressNumber(value, Number.isInteger(value) ? 0 : 1)} кг`;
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
    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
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
        <div className="absolute left-1 top-0 z-10 font-mono text-[10px] text-slate-500">
          {formatValue(chartMaxY)}
        </div>
        <div className="absolute bottom-0 left-1 z-10 font-mono text-[10px] text-slate-500">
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
              className={`absolute whitespace-nowrap font-mono text-[10px] transition-colors hover:text-emerald-400 ${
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
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="mt-0.5 font-mono text-sm font-bold">{value}</div>
      {hint && <div className="mt-0.5 text-[10px] text-slate-500">{hint}</div>}
      {date && <div className="mt-0.5 text-[10px] text-slate-500">{date}</div>}
    </div>
  );
};


const BODY_GROUPS: Array<{ id: BodyProgressGroup; label: string; hint: string }> = [
  { id: 'composition', label: 'Масса и состав', hint: 'InBody и вес тела' },
  { id: 'measurements', label: 'Замеры', hint: 'Обхваты из «Профиля» → «Состав тела»' },
  { id: 'custom', label: 'Другое', hint: 'Свои показатели' },
];

const variantKindLabel = (kind: ProgressVariantKind): string => {
  switch (kind) {
    case 'bodyweight':
      return 'Своё тело';
    case 'cardio':
      return 'Кардио';
    case 'complex':
      return 'Комплекс';
    default:
      return 'Силовое';
  }
};

const bodySourceLabel = (source: 'inbody' | 'measurement' | 'custom'): string => {
  if (source === 'inbody') return 'InBody';
  if (source === 'measurement') return 'Замер';
  return 'Своя метрика';
};

const bodyGroupLabel = (group: BodyProgressGroup): string =>
  BODY_GROUPS.find((item) => item.id === group)?.label || 'Показатели';

export const ProgressCharts: React.FC<ProgressChartsProps> = ({
  pastWorkouts,
  user,
  personalRecords = [],
  variants,
  performanceEntries,
  onOpenStats,
  onAddPerformanceEntry,
  onCreateVariant,
  onRenameVariant,
  onMergeVariants,
  onOpenFullWorkout,
  onUpdateUser,
  onOpenBody,
  onOpenInBody,
  onOpenProfileRecords,
  initialTab = 'chart',
  initialTarget,
}) => {
  const entries = Array.isArray(performanceEntries) ? performanceEntries : [];
  const incomingVariants = Array.isArray(variants) ? variants : [];
  const availableVariants = useMemo(
    () => collectHistoryVariants(incomingVariants, pastWorkouts, entries),
    [incomingVariants, pastWorkouts, entries],
  );

  const bodyProfile = useMemo(() => normalizeBodyProfile(user?.bodyProfile), [user?.bodyProfile]);
  const bodyMetricList = useMemo(() => listBodyProgressMetrics(bodyProfile), [bodyProfile]);

  const variantCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const variant of availableVariants) {
      const count =
        variant.kind === 'cardio' || variant.kind === 'complex'
          ? buildPerformanceSeries(entries, variant.id, variant).length
          : buildExerciseSeries(pastWorkouts, variant.name, {
              user,
              dedupe: true,
              aliases: variant.aliases,
              variantId: variant.id,
              variant,
            }).length;
      counts.set(variant.id, count);
    }
    return counts;
  }, [availableVariants, entries, pastWorkouts, user]);

  const bodyCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const metric of bodyMetricList) {
      counts.set(metric.key, buildBodyProgressSeries(bodyProfile, user, metric.key).length);
    }
    return counts;
  }, [bodyMetricList, bodyProfile, user]);

  // В «Прогрессе» выбираем только то, что уже нарисовано на графиках.
  // Полный реестр упражнений с поиском нужен в форме добавления тренировки,
  // а здесь пустые варианты только мешают.
  const chartVariants = useMemo(
    () => availableVariants.filter((variant) => (variantCounts.get(variant.id) || 0) > 0),
    [availableVariants, variantCounts],
  );

  const preferredVariant = useMemo(() => {
    const named = resolveProgressVariant(availableVariants, 'Жим штанги лежа');
    if (named && (variantCounts.get(named.id) || 0) > 0) return named;
    return (
      availableVariants.find((variant) => (variantCounts.get(variant.id) || 0) > 0) ||
      named ||
      availableVariants[0]
    );
  }, [availableVariants, variantCounts]);

  const [activeTab, setActiveTab] = useState<'chart' | 'calculator'>(
    initialTab === 'calculator' ? 'calculator' : 'chart',
  );
  const [dataMode, setDataMode] = useState<'training' | 'body'>('training');
  const [selectedVariantId, setSelectedVariantId] = useState(preferredVariant?.id || '');
  const [variantQuery, setVariantQuery] = useState(preferredVariant?.name || '');
  const [strengthMetric, setStrengthMetric] = useState<ProgressMetric>('one_rep_max');
  const [performanceMetric, setPerformanceMetric] = useState('time');
  const [repsMode, setRepsMode] = useState<RepsMode>('total');
  const [periodDays, setPeriodDays] = useState(0);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [isPerformanceOpen, setIsPerformanceOpen] = useState(false);
  const [performanceDraft, setPerformanceDraft] = useState<ParsedEntryDraft | undefined>();
  const [isAiOpen, setIsAiOpen] = useState(false);
  const [aiNotice, setAiNotice] = useState<{
    kind: 'record' | 'body' | 'workout';
    text: string;
  } | null>(null);
  const [bestSearch, setBestSearch] = useState('');
  const [bodyGroup, setBodyGroup] = useState<BodyProgressGroup>('composition');
  const [bodyMetricKey, setBodyMetricKey] = useState('body.weight');
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [customFormOpen, setCustomFormOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customUnit, setCustomUnit] = useState('');
  const [customLowerBetter, setCustomLowerBetter] = useState(false);
  const [customRenameOpen, setCustomRenameOpen] = useState(false);
  const [customRenameValue, setCustomRenameValue] = useState('');
  const [valueFormOpen, setValueFormOpen] = useState(false);
  const [valueDate, setValueDate] = useState(todayKey());
  const [valueText, setValueText] = useState('');
  const [valueNote, setValueNote] = useState('');

  const selectedVariant =
    availableVariants.find((variant) => variant.id === selectedVariantId) || preferredVariant;
  const selectedKind: ProgressVariantKind = selectedVariant?.kind || 'strength';
  /** Рекорд, из которого пришли по «Посмотреть прогресс». */
  const deepLinkRecord = useMemo(
    () =>
      initialTarget?.recordId
        ? personalRecords.find((record) => record.id === initialTarget.recordId)
        : undefined,
    [initialTarget?.recordId, personalRecords],
  );  const isPerformance = selectedKind === 'cardio' || selectedKind === 'complex';
  const performanceMetrics = useMemo(
    () => (selectedVariant && isPerformance ? performanceChartMetrics(entries, selectedVariant) : []),
    [entries, selectedVariant, isPerformance],
  );
  const performanceMetricInfo =
    performanceMetrics.find((metric) => metric.id === performanceMetric) ||
    performanceMetrics[0];
  const bodyMetricInfo = bodyProgressMetricInfo(bodyProfile, bodyMetricKey);
  const bodyWeight = latestMeasurement(bodyProfile)?.weightKg || user?.currentWeight || 0;
  const isCustomMetric = Boolean(bodyMetricInfo?.customMetricId);

  // Поле выбора графика показывает выбранный вариант, но не мешает стереть
  // текст и выбрать другой: запрос хранится отдельно от выбранного id.
  useEffect(() => {
    setVariantQuery(selectedVariant?.name || '');
  }, [selectedVariant?.id]);

  useEffect(() => {
    if (!isPerformance || performanceMetrics.length === 0) return;
    if (!performanceMetrics.some((metric) => metric.id === performanceMetric)) {
      setPerformanceMetric(performanceMetrics[0].id);
    }
  }, [isPerformance, performanceMetrics, performanceMetric]);

  useEffect(() => {
    const selectable = chartVariants.length > 0 ? chartVariants : availableVariants;
    if (!selectedVariantId && preferredVariant) {
      setSelectedVariantId(preferredVariant.id);
      return;
    }
    if (
      selectedVariantId &&
      !selectable.some((variant) => variant.id === selectedVariantId) &&
      preferredVariant
    ) {
      setSelectedVariantId(preferredVariant.id);
    }
  }, [availableVariants, chartVariants, preferredVariant, selectedVariantId]);

  useEffect(() => {
    setSelectedPointId(null);
  }, [selectedVariantId, strengthMetric, performanceMetric, repsMode, periodDays, bodyMetricKey]);

  // Группа тела всегда содержит выбранную метрику; иначе выбираем первую с данными.
  useEffect(() => {
    const inGroup = bodyMetricList.filter((metric) => metric.group === bodyGroup);
    if (inGroup.some((metric) => metric.key === bodyMetricKey)) return;
    const next = inGroup.find((metric) => (bodyCounts.get(metric.key) || 0) > 0) || inGroup[0];
    if (next) setBodyMetricKey(next.key);
  }, [bodyGroup, bodyMetricList, bodyCounts, bodyMetricKey]);

  // Deep-link из профиля или «Лучших результатов» другого экрана.
  const targetNonce = initialTarget?.nonce;
  useEffect(() => {
    if (!initialTarget) return;
    setActiveTab('chart');
    setSelectedPointId(null);
    if (initialTarget.bodyMetricKey) {
      const info = bodyProgressMetricInfo(bodyProfile, initialTarget.bodyMetricKey);
      setDataMode('body');
      setBodyGroup(info?.group || 'composition');
      setBodyMetricKey(initialTarget.bodyMetricKey);
      return;
    }
    const resolved = resolveProgressVariant(
      availableVariants,
      initialTarget.variantId || initialTarget.variantName || '',
    );
    if (resolved) {
      setDataMode('training');
      setSelectedVariantId(resolved.id);
    }
    if (initialTarget.strengthMetric) setStrengthMetric(initialTarget.strengthMetric);
    if (initialTarget.repsMode) setRepsMode(initialTarget.repsMode);
    if (initialTarget.performanceMetric) setPerformanceMetric(initialTarget.performanceMetric);
  }, [targetNonce]);

  const strengthPoints = useMemo(() => {
    if (!selectedVariant || isPerformance) return [];
    return buildExerciseSeries(pastWorkouts, selectedVariant.name, {
      user,
      dedupe: true,
      aliases: selectedVariant.aliases,
      variantId: selectedVariant.id,
      variant: selectedVariant,
    });
  }, [pastWorkouts, selectedVariant, isPerformance, user]);

  const performancePoints = useMemo(() => {
    if (!selectedVariant || !isPerformance) return [];
    return buildPerformanceSeries(entries, selectedVariant.id, selectedVariant);
  }, [entries, selectedVariant, isPerformance]);

  const periodStrength = useMemo(
    () => filterSeriesByPeriod(strengthPoints, periodDays),
    [strengthPoints, periodDays],
  );

  const periodPerformance = useMemo(
    () =>
      periodDays > 0
        ? performancePoints.filter(
            (point) => point.timestamp >= Date.now() - periodDays * 24 * 60 * 60 * 1000,
          )
        : performancePoints,
    [performancePoints, periodDays],
  );

  const overallValues = useMemo(() => {
    const values = new Map<string, number>();
    if (!selectedVariant || !isPerformance) return values;
    for (const point of buildPerformanceOverallSeries(entries, selectedVariant)) {
      values.set(point.id, point.value);
    }
    return values;
  }, [entries, selectedVariant, isPerformance]);

  const strengthSeriesPoints: ChartSeriesPoint[] = periodStrength.map((point) => ({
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

  const performanceSeriesPoints: ChartSeriesPoint[] = periodPerformance.flatMap((point) => {
    if (!performanceMetricInfo) return [];
    const value =
      performanceMetricInfo.kind === 'overall'
        ? overallValues.get(point.id)
        : performanceChartMetricValue(point.entry, performanceMetricInfo, selectedVariant);
    return value === undefined
      ? []
      : [{ id: point.id, label: point.dateLabel, value }];
  });

  const trainingSeries = isPerformance ? performanceSeriesPoints : strengthSeriesPoints;
  const activeTrainingPoint =
    trainingSeries.find((point) => point.id === selectedPointId) ||
    trainingSeries[trainingSeries.length - 1];
  const activePerformancePoint =
    isPerformance && activeTrainingPoint
      ? periodPerformance.find((point) => point.id === activeTrainingPoint.id)
      : undefined;
  const activePerformanceConditions = activePerformancePoint
    ? performanceEntryConditions(activePerformancePoint.entry)
    : undefined;
  const trainingValues = trainingSeries.map((point) => point.value);
  const trainingDelta =
    trainingValues.length > 1
      ? round1(trainingValues[trainingValues.length - 1] - trainingValues[0])
      : 0;
  const lowerBetter = isPerformance ? Boolean(performanceMetricInfo?.lowerBetter) : false;
  const performanceDeltaUnit =
    performanceMetricInfo?.unit === 'duration'
      ? 'сек'
      : performanceMetricInfo?.unit === 'km'
        ? 'км'
        : performanceMetricInfo?.unit === 'pace'
          ? 'темп'
          : performanceMetricInfo?.unit === 'kg'
            ? 'кг'
            : performanceMetricInfo?.unit === 'percent'
              ? '%'
              : performanceMetricInfo?.kind === 'rounds'
                ? 'раунд.'
                : 'повт.';
  const trainingBest =
    trainingValues.length > 0
      ? lowerBetter
        ? Math.min(...trainingValues)
        : Math.max(...trainingValues)
      : 0;

  const bodyPointsAll = useMemo(
    () => buildBodyProgressSeries(bodyProfile, user, bodyMetricKey),
    [bodyProfile, user, bodyMetricKey],
  );
  const bodyPoints = useMemo(() => {
    if (periodDays <= 0) return bodyPointsAll;
    const cutoff = Date.now() - periodDays * 24 * 60 * 60 * 1000;
    return bodyPointsAll.filter((point) => dateKeyToTimestamp(point.date) >= cutoff);
  }, [bodyPointsAll, periodDays]);
  const bodySeries: ChartSeriesPoint[] = bodyPoints.map((point) => ({
    id: point.id,
    label: point.dateLabel,
    value: point.value,
  }));
  const activeBodyPoint =
    bodyPoints.find((point) => point.id === selectedPointId) ||
    bodyPoints[bodyPoints.length - 1];
  const bodyLatest = bodyPoints[bodyPoints.length - 1];
  const bodyFirst = bodyPoints[0];
  const bodyValues = bodyPoints.map((point) => point.value);
  const bodyBest =
    bodyValues.length > 0
      ? bodyMetricInfo?.lowerBetter
        ? Math.min(...bodyValues)
        : Math.max(...bodyValues)
      : 0;
  const bodyDelta =
    bodyLatest && bodyFirst ? round1(bodyLatest.value - bodyFirst.value) : 0;

  const formatTrainingValue = (value: number): string => {
    if (!isPerformance) return formatMetricValue(value, strengthMetric);
    if (!performanceMetricInfo) return formatProgressNumber(value);
    return formatPerformanceMetric(
      value,
      performanceMetricInfo,
      selectedVariant?.paceUnit || 'min_km',
    );
  };

  const formatBodyValue = (value: number): string => {
    const unit = bodyMetricInfo?.unit || '';
    const digits = Number.isInteger(value) ? 0 : 1;
    return `${formatProgressNumber(value, digits)}${unit ? ` ${unit}` : ''}`;
  };

  const bestEntries = useMemo(() => {
    type Row = {
      id: string;
      name: string;
      meta: string;
      count: number;
      mode: 'training' | 'body';
      variantId?: string;
      bodyKey?: string;
      group?: BodyProgressGroup;
    };
    const rows: Row[] = [];
    for (const variant of availableVariants) {
      const count = variantCounts.get(variant.id) || 0;
      if (count <= 0) continue;
      let meta = variantKindLabel(variant.kind);
      if (variant.kind === 'complex' || variant.kind === 'cardio') {
        const latestEntry = entries
          .filter((entry) => entry.variantId === variant.id)
          .sort(
            (a, b) =>
              a.date.localeCompare(b.date) ||
              (a.createdAt || '').localeCompare(b.createdAt || ''),
          )
          .at(-1);
        const conditions = latestEntry ? performanceEntryConditions(latestEntry) : undefined;
        if (conditions?.summary) meta = `${meta} · ${conditions.summary}`;
      }
      rows.push({
        id: `variant_${variant.id}`,
        name: variant.name,
        meta,
        count,
        mode: 'training',
        variantId: variant.id,
      });
    }
    for (const metric of bodyMetricList) {
      const count = bodyCounts.get(metric.key) || 0;
      if (count <= 0) continue;
      rows.push({
        id: `body_${metric.key}`,
        name: metric.label,
        meta: `Своё тело · ${bodyGroupLabel(metric.group)}`,
        count,
        mode: 'body',
        bodyKey: metric.key,
        group: metric.group,
      });
    }
    const queryWords = bestSearch
      .trim()
      .toLowerCase()
      .replace(/ё/g, 'е')
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
    if (queryWords.length === 0) return rows;
    return rows.filter((row) => {
      const words = `${row.name} ${row.meta}`
        .toLowerCase()
        .replace(/ё/g, 'е')
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
      // Ищем по началу слов: «жим» находит «Жим лёжа», но не «Отжимания».
      return queryWords.every((queryWord) =>
        words.some((word) => word.startsWith(queryWord)),
      );
    });
  }, [availableVariants, variantCounts, bodyMetricList, bodyCounts, bestSearch, entries]);

  const groupMetrics = bodyMetricList.filter((metric) => metric.group === bodyGroup);
  const mergeOptions = availableVariants.filter(
    (variant) => variant.id !== selectedVariant?.id && variant.kind === selectedKind,
  );

  const handleRenameVariant = () => {
    if (!onRenameVariant || !selectedVariant) return;
    const next = renameValue.trim();
    if (!next) return;
    onRenameVariant(selectedVariant.id, next);
    setRenameOpen(false);
  };

  const handleMergeVariants = () => {
    if (!onMergeVariants || !selectedVariant || !mergeSourceId) return;
    onMergeVariants(selectedVariant.id, mergeSourceId);
    setMergeOpen(false);
    setMergeSourceId('');
    setSelectedPointId(null);
  };

  const handleCreateCustomMetric = () => {
    if (!onUpdateUser || !customName.trim()) return;
    const result = addBodyCustomMetric(bodyProfile, {
      name: customName,
      unit: customUnit,
      isLowerBetter: customLowerBetter,
    });
    if (result.profile !== bodyProfile) onUpdateUser({ bodyProfile: result.profile });
    if (result.metric) {
      setBodyGroup('custom');
      setBodyMetricKey(`${BODY_CUSTOM_PREFIX}${result.metric.id}`);
    }
    setCustomName('');
    setCustomUnit('');
    setCustomLowerBetter(false);
    setCustomFormOpen(false);
  };

  const handleRenameCustomMetric = () => {
    if (!onUpdateUser || !bodyMetricInfo?.customMetricId) return;
    const next = customRenameValue.trim();
    if (!next) return;
    onUpdateUser({
      bodyProfile: renameBodyCustomMetric(bodyProfile, bodyMetricInfo.customMetricId, next),
    });
    setCustomRenameOpen(false);
  };

  const handleDeleteCustomMetric = () => {
    if (!onUpdateUser || !bodyMetricInfo?.customMetricId) return;
    if (!window.confirm(`Удалить метрику «${bodyMetricInfo.label}» и всю её историю?`)) return;
    onUpdateUser({
      bodyProfile: removeBodyCustomMetric(bodyProfile, bodyMetricInfo.customMetricId),
    });
    setCustomRenameOpen(false);
    setValueFormOpen(false);
    setBodyGroup('composition');
    setBodyMetricKey('body.weight');
  };

  const handleAddCustomValue = () => {
    if (!onUpdateUser || !bodyMetricInfo?.customMetricId) return;
    const value = Number(valueText.replace(',', '.'));
    if (!Number.isFinite(value)) return;
    onUpdateUser({
      bodyProfile: setBodyCustomMetricValue(bodyProfile, bodyMetricInfo.customMetricId, {
        date: valueDate || todayKey(),
        value,
        note: valueNote,
      }),
    });
    setValueText('');
    setValueNote('');
    setValueFormOpen(false);
  };

  const handlePerformanceSave = (entry: PerformanceEntry, variant: ProgressVariant) => {
    onAddPerformanceEntry?.(entry, variant);
    setSelectedVariantId(variant.id);
    setDataMode('training');
    setSelectedPointId(entry.id);
    setActiveTab('chart');
  };

  const handleAiApply = (draft: ParsedEntryDraft) => {
    setAiNotice(null);
    if (draft.kind === 'cardio' || draft.kind === 'complex') {
      setPerformanceDraft(draft);
      setIsPerformanceOpen(true);
      return;
    }
    if (draft.kind === 'workout') {
      if (onOpenFullWorkout) {
        onOpenFullWorkout(draft);
        return;
      }
      setAiNotice({
        kind: 'workout',
        text: 'Тренировку можно добавить кнопкой «Добавить тренировку» — форма уже рядом.',
      });
      return;
    }
    if (draft.kind === 'record') {
      setAiNotice({
        kind: 'record',
        text: 'Рекорды создаются только в профиле. Откройте профиль, чтобы проверить черновик и сохранить рекорд.',
      });
      return;
    }
    setAiNotice({
      kind: 'body',
      text: 'Замеры, вес и состав тела InBody вносятся в «Профиль» → «Состав тела». Данные проверяются перед сохранением.',
    });
  };

  const openPerformance = (draft?: ParsedEntryDraft) => {
    if (!onAddPerformanceEntry) return;
    setPerformanceDraft(draft);
    setIsPerformanceOpen(true);
  };

  const chosenBodyGroup = BODY_GROUPS.find((group) => group.id === bodyGroup);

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
      </div>

      {activeTab === 'calculator' ? (
        <OneRepMaxCalculator user={user} />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1.5">
            {onOpenFullWorkout && (
              <button
                id="progress-add-workout"
                type="button"
                onClick={() => onOpenFullWorkout()}
                className="flex flex-col items-start justify-center gap-0.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-2 text-left text-xs font-bold text-cyan-300 transition-colors hover:bg-cyan-500/15"
              >
                <span className="flex items-center gap-1.5">
                  <Dumbbell className="h-4 w-4" />
                  Добавить тренировку
                </span>
                <span className="text-[10px] font-normal text-cyan-200/60">
                  Упражнения, подходы, вес
                </span>
              </button>
            )}
            {onAddPerformanceEntry && (
              <button
                id="progress-add-performance"
                type="button"
                onClick={() => openPerformance()}
                className="flex flex-col items-start justify-center gap-0.5 rounded-xl border border-violet-500/35 bg-violet-500/10 px-2.5 py-2 text-left text-xs font-bold text-violet-300 transition-colors hover:bg-violet-500/15"
              >
                <span className="flex items-center gap-1.5">
                  <HeartPulse className="h-4 w-4" />
                  Кардио / комплекс
                </span>
                <span className="text-[10px] font-normal text-violet-200/60">
                  Время, дистанция, раунды
                </span>
              </button>
            )}
            <button
              id="progress-ai-entry"
              type="button"
              onClick={() => setIsAiOpen(true)}
              className="col-span-2 flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/8 px-3 py-2 text-left text-xs font-bold text-emerald-300 transition-colors hover:bg-emerald-500/12"
            >
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4" />
                Внести текстом
              </span>
              <span className="text-[10px] font-normal text-emerald-200/60">
                ИИ разберёт и заполнит форму
              </span>
            </button>
          </div>

          {aiNotice && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-3">
              <p className="text-[11px] leading-relaxed text-amber-100">{aiNotice.text}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {aiNotice.kind === 'record' && onOpenProfileRecords && (
                  <button
                    type="button"
                    onClick={onOpenProfileRecords}
                    className="rounded-lg bg-amber-400 px-2.5 py-1.5 text-[10px] font-bold text-slate-950"
                  >
                    Открыть профиль
                  </button>
                )}
                {aiNotice.kind === 'body' && onOpenBody && (
                  <button
                    type="button"
                    onClick={onOpenBody}
                    className="rounded-lg bg-amber-400 px-2.5 py-1.5 text-[10px] font-bold text-slate-950"
                  >
                    Открыть профиль
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAiNotice(null)}
                  className="rounded-lg border border-[#31404f] px-2.5 py-1.5 text-[10px] font-bold text-slate-300"
                >
                  Понятно
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#1e293b] bg-[#0d151c] p-1">
            <button
              id="progress-mode-training"
              type="button"
              onClick={() => setDataMode('training')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-[11px] font-bold ${
                dataMode === 'training'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Dumbbell className="h-3.5 w-3.5" />
              Тренировки
            </button>
            <button
              id="progress-mode-body"
              type="button"
              onClick={() => setDataMode('body')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-[11px] font-bold ${
                dataMode === 'body'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Scale className="h-3.5 w-3.5" />
              Своё тело
            </button>
          </div>

          {dataMode === 'training' ? (
            <>
              <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Вариант для анализа
                  </span>
                  <span className="font-mono text-[11px] text-emerald-400">
                    {(selectedVariant && variantCounts.get(selectedVariant.id)) || 0} записей
                  </span>
                </div>
                {chartVariants.length > 0 ? (
                  <>
                    <ProgressVariantPicker
                      variants={chartVariants}
                      value={variantQuery}
                      selectedVariantId={selectedVariant?.id}
                      onChange={(text) => {
                        setVariantQuery(text);
                        const resolved = resolveProgressVariant(chartVariants, text);
                        if (resolved) setSelectedVariantId(resolved.id);
                      }}
                      onSelect={(variant) => {
                        setVariantQuery(variant.name);
                        setSelectedVariantId(variant.id);
                      }}
                      allowCreate={false}
                      emptyMessage="График не найден. Новую запись добавьте кнопкой «Внести текстом»."
                      inputId="progress-variant-picker"
                      listId="progress-variant-picker-list"
                      label="Упражнение, кардио или комплекс"
                      placeholder="Нажмите, чтобы увидеть свои графики"
                    />
                    <p className="mt-1 text-[10px] leading-snug text-slate-500">
                      Показываются только графики, по которым уже есть записи. Новую тренировку
                      или комплекс добавьте кнопкой «Внести текстом».
                    </p>
                  </>
                ) : (
                  <div className="rounded-lg border border-[#223040] bg-[#0d141b] p-3 text-center text-[11px] text-slate-400">
                    Пока нет данных. Добавьте тренировку или кардио — вариант появится здесь.
                  </div>
                )}

                {selectedVariant && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="rounded-lg bg-[#18232f] px-2 py-0.5 text-[10px] font-bold text-slate-300">
                      {variantKindLabel(selectedKind)}
                    </span>
                    {selectedVariant.isLowerBetter && (
                      <span className="rounded-lg bg-blue-500/15 px-2 py-0.5 text-[10px] font-bold text-blue-300">
                        меньше = лучше
                      </span>
                    )}
                    {onRenameVariant && (
                      <button
                        id="progress-rename-variant"
                        type="button"
                        onClick={() => {
                          setRenameValue(selectedVariant.name);
                          setRenameOpen((open) => !open);
                          setMergeOpen(false);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#273748] px-2 py-0.5 text-[10px] font-bold text-slate-300 hover:text-white"
                      >
                        <Pencil className="h-3 w-3" />
                        Переименовать
                      </button>
                    )}
                    {onMergeVariants && mergeOptions.length > 0 && (
                      <button
                        id="progress-merge-variant"
                        type="button"
                        onClick={() => {
                          setMergeOpen((open) => !open);
                          setRenameOpen(false);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#273748] px-2 py-0.5 text-[10px] font-bold text-slate-300 hover:text-white"
                      >
                        Объединить
                      </button>
                    )}
                  </div>
                )}

                {renameOpen && selectedVariant && (
                  <div className="mt-2 flex gap-1.5">
                    <input
                      id="progress-rename-input"
                      type="text"
                      value={renameValue}
                      onChange={(event) => setRenameValue(event.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-[#263546] bg-[#18232f] px-2 py-1.5 text-[11px] text-slate-100 outline-none focus:border-emerald-500"
                    />
                    <button
                      id="progress-rename-save"
                      type="button"
                      onClick={handleRenameVariant}
                      className="rounded-lg bg-emerald-500 px-2 py-1.5 text-[10px] font-bold text-slate-950"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {mergeOpen && selectedVariant && mergeOptions.length > 0 && (
                  <div className="mt-2 space-y-1.5 rounded-lg border border-amber-500/25 bg-amber-500/5 p-2">
                    <p className="text-[10px] leading-relaxed text-amber-200/80">
                      Выберите вариант, который нужно присоединить к «{selectedVariant.name}».
                      История и записи сохранятся.
                    </p>
                    <div className="flex gap-1.5">
                      <select
                        id="progress-merge-select"
                        value={mergeSourceId}
                        onChange={(event) => setMergeSourceId(event.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-[#31404f] bg-[#121921] px-2 py-1.5 text-[10px] text-slate-200 outline-none"
                      >
                        <option value="">Выберите вариант</option>
                        {mergeOptions.map((variant) => (
                          <option key={variant.id} value={variant.id}>
                            {variant.name}
                          </option>
                        ))}
                      </select>
                      <button
                        id="progress-merge-confirm"
                        type="button"
                        disabled={!mergeSourceId}
                        onClick={handleMergeVariants}
                        className="rounded-lg bg-amber-400 px-2 py-1.5 text-[10px] font-bold text-slate-950 disabled:opacity-40"
                      >
                        Объединить
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {deepLinkRecord &&
                deepLinkRecord.variantId === selectedVariant?.id &&
                (deepLinkRecord.history || []).length > 1 && (
                  <div
                    id="progress-record-history"
                    className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                        История рекорда
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {(deepLinkRecord.history || []).length} значений
                      </span>
                    </div>
                    <div className="mt-2 max-h-44 space-y-1 overflow-y-auto pr-1">
                      {(deepLinkRecord.history || []).slice(0, 12).map((item, index) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-[#0d141b] px-2 py-1.5"
                        >
                          <span className="min-w-0 truncate text-[10px] text-slate-400">
                            {item.date}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] font-bold text-slate-200">
                            {item.value}
                          </span>
                          {index === 0 && (
                            <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                              текущий
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Метрика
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
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {performanceMetrics.map((metric) => (
                        <button
                          key={metric.id}
                          type="button"
                          onClick={() => setPerformanceMetric(metric.id)}
                          className={`rounded-lg p-2 text-left transition-all ${
                            performanceMetricInfo?.id === metric.id
                              ? 'border border-cyan-500/50 bg-cyan-500/20 text-cyan-300'
                              : 'border border-transparent bg-[#151c24] text-slate-400 hover:text-slate-300'
                          }`}
                        >
                          <div className="text-[10px] font-bold">{metric.label}</div>
                          <div className="mt-0.5 text-[10px] font-semibold opacity-80">
                            {metric.description}
                          </div>
                        </button>
                      ))}
                    </div>
                    {lowerBetter && (
                      <p className="mt-2 text-[10px] text-blue-300">
                        Для этой метрики меньше = лучше.
                      </p>
                    )}
                  </>
                )}
              </div>

              <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-slate-100">
                      {selectedVariant?.name || 'Динамика'}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {isPerformance
                        ? performanceMetricInfo?.label || 'Результат'
                        : metricTitle(strengthMetric)}
                    </div>
                    {isPerformance && activePerformanceConditions?.summary && (
                      <div className="mt-0.5 truncate text-[10px] text-slate-500">
                        {activePerformanceConditions.summary}
                      </div>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {trainingSeries.length} точек
                  </span>
                </div>

                {trainingSeries.length === 0 ? (
                  <div className="py-8 text-center">
                    <LineChartIcon className="mx-auto mb-2 h-7 w-7 text-slate-600" />
                    <p className="text-xs font-semibold text-slate-400">Пока нет данных</p>
                    <p className="mt-1 text-[10px] text-slate-500">
                      Добавьте тренировку или кардио — точки появятся автоматически.
                    </p>
                  </div>
                ) : (
                  <>
                    <ProgressLineChart
                      id="progress-line-chart"
                      points={trainingSeries}
                      selectedId={activeTrainingPoint?.id || null}
                      onSelect={setSelectedPointId}
                      formatValue={formatTrainingValue}
                    />
                    {activeTrainingPoint && (
                      <>
                        <div className="mt-1 flex items-center justify-between rounded-lg bg-[#0d141b] px-2.5 py-1.5">
                          <span className="text-[10px] text-slate-400">
                            {isPerformance
                              ? activePerformancePoint?.fullDateLabel || ''
                              : (periodStrength.find((point) => point.id === activeTrainingPoint.id)
                                  ?.fullDateLabel || '')}
                          </span>
                          <span className="font-mono text-xs font-bold text-emerald-300">
                            {formatTrainingValue(activeTrainingPoint.value)}
                          </span>
                        </div>
                        {isPerformance && activePerformanceConditions && (
                          <div className="mt-1 rounded-lg bg-[#0d141b] px-2.5 py-1.5 text-[10px] leading-relaxed">
                            <div className="font-semibold text-slate-300">
                              {activePerformanceConditions.summary}
                            </div>
                            {activePerformanceConditions.componentLines.length > 0 && (
                              <div className="mt-0.5 text-[10px] text-slate-500">
                                {activePerformanceConditions.componentLines.join(' · ')}
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <SummaryCard label={isPerformance ? 'Последняя' : 'Текущий результат'}>
                  {trainingSeries.length > 0 ? (
                    <span className="text-emerald-300">
                      {formatTrainingValue(trainingSeries[trainingSeries.length - 1].value)}
                    </span>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </SummaryCard>
                <SummaryCard label="Изменение">
                  {trainingSeries.length > 1 && Math.abs(trainingDelta) > 0.001 ? (
                    <ChangeBadge
                      value={lowerBetter ? -trainingDelta : trainingDelta}
                      unit={
                        isPerformance
                          ? performanceDeltaUnit
                          : strengthMetric === 'reps'
                            ? 'повт.'
                            : strengthMetric === 'tonnage'
                              ? 'кг'
                              : 'кг'
                      }
                      lowerBetter={lowerBetter}
                    />
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </SummaryCard>
                <SummaryCard label="Лучший">
                  {trainingSeries.length > 0 ? (
                    <span className="text-amber-300">{formatTrainingValue(trainingBest)}</span>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </SummaryCard>
                <SummaryCard label="Записей">{trainingSeries.length}</SummaryCard>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Своё тело
                  </span>
                  <div className="flex gap-1">
                    {PERIODS.map((period) => (
                      <button
                        key={period.days}
                        id={`progress-body-period-${period.days}`}
                        type="button"
                        onClick={() => setPeriodDays(period.days)}
                        className={`rounded-lg px-2 py-1 text-[10px] font-bold transition-colors ${
                          periodDays === period.days
                            ? 'bg-cyan-500/20 text-cyan-300'
                            : 'bg-[#151c24] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {period.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#223040] bg-[#0d141b] p-1">
                  {BODY_GROUPS.map((group) => (
                    <button
                      key={group.id}
                      id={`progress-body-group-${group.id}`}
                      type="button"
                      onClick={() => setBodyGroup(group.id)}
                      className={`rounded-md px-1 py-1.5 text-[10px] font-bold ${
                        bodyGroup === group.id
                          ? 'bg-cyan-500/20 text-cyan-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {group.label}
                      <span className="ml-1 text-[10px] font-normal opacity-70">
                        {bodyMetricList.filter((metric) => metric.group === group.id).length}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[10px] text-slate-500">{chosenBodyGroup?.hint}</p>

                <div className="mt-2 max-h-36 space-y-1 overflow-y-auto pr-1">
                  {groupMetrics.map((metric, index) => (
                    <button
                      key={metric.key}
                      id={`progress-body-metric-${index}`}
                      type="button"
                      onClick={() => setBodyMetricKey(metric.key)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] ${
                        bodyMetricKey === metric.key
                          ? 'bg-cyan-500/15 text-cyan-200'
                          : 'bg-[#0d141b] text-slate-300 hover:bg-[#16222d]'
                      }`}
                    >
                      <span className="truncate font-semibold">{metric.label}</span>
                      <span className="shrink-0 font-mono text-[10px] text-slate-500">
                        {bodyCounts.get(metric.key) || 0} точ.
                      </span>
                    </button>
                  ))}
                  {groupMetrics.length === 0 && (
                    <p className="py-2 text-center text-[10px] text-slate-500">
                      Здесь пока нет метрик.
                    </p>
                  )}
                </div>

                {bodyGroup === 'custom' && (
                  <div className="mt-2 space-y-1.5">
                    <button
                      id="progress-body-add-metric"
                      type="button"
                      onClick={() => setCustomFormOpen((open) => !open)}
                      className="flex w-full items-center justify-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 py-1.5 text-[10px] font-bold text-cyan-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Своя метрика
                    </button>
                    {customFormOpen && (
                      <div className="space-y-1.5 rounded-lg border border-[#263546] bg-[#0d151c] p-2">
                        <input
                          id="progress-custom-name"
                          type="text"
                          value={customName}
                          onChange={(event) => setCustomName(event.target.value)}
                          placeholder="Например, обхват шеи или глюкоза"
                          className="w-full rounded-lg border border-[#263546] bg-[#18232f] px-2 py-1.5 text-[11px] text-slate-100 outline-none focus:border-cyan-500"
                        />
                        <div className="flex gap-1.5">
                          <input
                            id="progress-custom-unit"
                            type="text"
                            value={customUnit}
                            onChange={(event) => setCustomUnit(event.target.value)}
                            placeholder="Единица: см, кг, %"
                            className="min-w-0 flex-1 rounded-lg border border-[#263546] bg-[#18232f] px-2 py-1.5 text-[11px] text-slate-100 outline-none focus:border-cyan-500"
                          />
                          <label className="flex items-center gap-1 rounded-lg bg-[#121921] px-2 text-[10px] text-slate-400">
                            <input
                              type="checkbox"
                              checked={customLowerBetter}
                              onChange={(event) => setCustomLowerBetter(event.target.checked)}
                              className="h-3 w-3 accent-cyan-500"
                            />
                            меньше = лучше
                          </label>
                        </div>
                        <button
                          id="progress-custom-create"
                          type="button"
                          disabled={!customName.trim()}
                          onClick={handleCreateCustomMetric}
                          className="w-full rounded-lg bg-cyan-500 py-1.5 text-[10px] font-bold text-slate-950 disabled:opacity-40"
                        >
                          Создать метрику
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {bodyGroup === 'composition' ? (
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    {onOpenInBody && (
                      <button
                        type="button"
                        onClick={onOpenInBody}
                        className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 py-1.5 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/20"
                      >
                        Добавить InBody
                      </button>
                    )}
                    {onOpenBody && (
                      <button
                        type="button"
                        onClick={onOpenBody}
                        className="rounded-lg border border-[#273748] py-1.5 text-[10px] font-bold text-slate-300 hover:text-white"
                      >
                        Внести вес
                      </button>
                    )}
                  </div>
                ) : (
                  bodyGroup === 'measurements' &&
                  onOpenBody && (
                    <button
                      type="button"
                      onClick={onOpenBody}
                      className="mt-2 w-full rounded-lg border border-[#273748] py-1.5 text-[10px] font-bold text-slate-300 hover:text-white"
                    >
                      Добавить замер
                    </button>
                  )
                )}
              </div>

              <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-slate-100">
                      {bodyMetricInfo?.label || 'Метрика тела'}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {bodyGroupLabel(bodyMetricInfo?.group || bodyGroup)}
                      {bodyMetricInfo?.unit ? ` · ${bodyMetricInfo.unit}` : ''}
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">{bodyPoints.length} точек</span>
                </div>

                {bodySeries.length === 0 ? (
                  <div className="py-8 text-center">
                    <Scale className="mx-auto mb-2 h-7 w-7 text-slate-600" />
                    <p className="text-xs font-semibold text-slate-400">Пока нет данных</p>
                    <p className="mt-1 text-[10px] text-slate-500">
                      {isCustomMetric
                        ? 'Добавьте первое значение — график появится сразу.'
                        : 'Добавьте замер или InBody — данные подтянутся автоматически.'}
                    </p>
                  </div>
                ) : (
                  <>
                    <ProgressLineChart
                      id="progress-body-chart"
                      points={bodySeries}
                      selectedId={activeBodyPoint?.id || null}
                      onSelect={setSelectedPointId}
                      formatValue={formatBodyValue}
                    />
                    {activeBodyPoint && (
                      <div className="mt-1 flex items-center justify-between rounded-lg bg-[#0d141b] px-2.5 py-1.5">
                        <span className="text-[10px] text-slate-400">
                          {activeBodyPoint.dateLabel} · {bodySourceLabel(activeBodyPoint.source)}
                        </span>
                        <span className="font-mono text-xs font-bold text-cyan-300">
                          {formatBodyValue(activeBodyPoint.value)}
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <SummaryCard label="Последнее">
                  {bodyLatest ? (
                    <span className="text-cyan-300">{formatBodyValue(bodyLatest.value)}</span>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </SummaryCard>
                <SummaryCard label="Изменение">
                  {bodyPoints.length > 1 && Math.abs(bodyDelta) > 0.001 ? (
                    <ChangeBadge
                      value={bodyDelta}
                      unit={bodyMetricInfo?.unit || ''}
                      lowerBetter={bodyMetricInfo?.lowerBetter}
                    />
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </SummaryCard>
                <SummaryCard label={bodyMetricInfo?.lowerBetter ? 'Минимум' : 'Максимум'}>
                  {bodyPoints.length > 0 ? (
                    <span className="text-amber-300">{formatBodyValue(bodyBest)}</span>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </SummaryCard>
                <SummaryCard label="Записей">{bodyPoints.length}</SummaryCard>
              </div>

              {isCustomMetric && bodyMetricInfo?.customMetricId && (
                <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Своя метрика
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        id="progress-body-add-value"
                        type="button"
                        onClick={() => {
                          setValueDate(todayKey());
                          setValueFormOpen((open) => !open);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-2 py-1 text-[10px] font-bold text-slate-950"
                      >
                        <Plus className="h-3 w-3" />
                        Значение
                      </button>
                      <button
                        id="progress-custom-rename"
                        type="button"
                        onClick={() => {
                          setCustomRenameValue(bodyMetricInfo.label);
                          setCustomRenameOpen((open) => !open);
                        }}
                        className="rounded-lg border border-[#273748] p-1.5 text-slate-300"
                        aria-label="Переименовать метрику"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        id="progress-custom-delete"
                        type="button"
                        onClick={handleDeleteCustomMetric}
                        className="rounded-lg border border-rose-500/30 p-1.5 text-rose-300"
                        aria-label="Удалить метрику"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {customRenameOpen && (
                    <div className="mb-2 flex gap-1.5">
                      <input
                        id="progress-custom-rename-input"
                        type="text"
                        value={customRenameValue}
                        onChange={(event) => setCustomRenameValue(event.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-[#263546] bg-[#18232f] px-2 py-1.5 text-[11px] text-slate-100 outline-none focus:border-cyan-500"
                      />
                      <button
                        id="progress-custom-rename-save"
                        type="button"
                        onClick={handleRenameCustomMetric}
                        className="rounded-lg bg-cyan-500 px-2 py-1.5 text-[10px] font-bold text-slate-950"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {valueFormOpen && (
                    <div className="space-y-1.5 rounded-lg border border-[#263546] bg-[#0d151c] p-2">
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="block">
                          <span className="mb-0.5 flex items-center gap-1 text-[10px] uppercase text-slate-500">
                            <Calendar className="h-2.5 w-2.5" />
                            Дата
                          </span>
                          <input
                            id="progress-custom-value-date"
                            type="date"
                            value={valueDate}
                            max={todayKey()}
                            onChange={(event) => setValueDate(event.target.value)}
                            className="w-full rounded-lg border border-[#263546] bg-[#18232f] px-2 py-1.5 text-[11px] text-slate-100 outline-none focus:border-cyan-500"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-0.5 block text-[10px] uppercase text-slate-500">
                            Значение
                            {bodyMetricInfo.unit ? `, ${bodyMetricInfo.unit}` : ''}
                          </span>
                          <input
                            id="progress-custom-value"
                            type="text"
                            inputMode="decimal"
                            value={valueText}
                            onChange={(event) => setValueText(event.target.value)}
                            placeholder="0"
                            className="w-full rounded-lg border border-[#263546] bg-[#18232f] px-2 py-1.5 font-mono text-[11px] text-slate-100 outline-none focus:border-cyan-500"
                          />
                        </label>
                      </div>
                      <input
                        type="text"
                        value={valueNote}
                        onChange={(event) => setValueNote(event.target.value)}
                        placeholder="Заметка (необязательно)"
                        className="w-full rounded-lg border border-[#263546] bg-[#18232f] px-2 py-1.5 text-[11px] text-slate-100 outline-none focus:border-cyan-500"
                      />
                      <button
                        id="progress-custom-value-save"
                        type="button"
                        disabled={!valueText.trim()}
                        onClick={handleAddCustomValue}
                        className="w-full rounded-lg bg-cyan-500 py-1.5 text-[10px] font-bold text-slate-950 disabled:opacity-40"
                      >
                        Сохранить значение
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    История метрики
                  </span>
                  <span className="text-[10px] text-slate-500">{bodyPoints.length} записей</span>
                </div>
                {bodyPoints.length === 0 ? (
                  <p className="py-4 text-center text-[11px] text-slate-500">Пока нет значений.</p>
                ) : (
                  <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
                    {[...bodyPoints].reverse().map((point) => (
                      <button
                        key={point.id}
                        type="button"
                        onClick={() => setSelectedPointId(point.id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left ${
                          activeBodyPoint?.id === point.id
                            ? 'bg-cyan-500/12'
                            : 'bg-[#0d141b] hover:bg-[#16222d]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[10px] font-semibold text-slate-200">
                            {point.dateLabel}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {bodySourceLabel(point.source)}
                            {point.note ? ` · ${point.note}` : ''}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-xs font-bold text-slate-300">
                          {formatBodyValue(point.value)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {bodyGroup === 'measurements' && (
                <BodyMeasurementsAnalysis
                  profile={bodyProfile}
                  pastWorkouts={pastWorkouts}
                  bodyWeight={bodyWeight}
                />
              )}
            </>
          )}

          <div id="progress-best-results" className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <Search className="h-3.5 w-3.5 text-emerald-400" />
                Лучшие результаты
              </span>
              <span className="text-[10px] text-slate-500">{bestEntries.length} пунктов</span>
            </div>
            <input
              id="progress-best-search"
              type="text"
              value={bestSearch}
              onChange={(event) => setBestSearch(event.target.value)}
              placeholder="Найти упражнение, кардио или метрику тела"
              className="w-full rounded-lg border border-[#263546] bg-[#18232f] px-2.5 py-1.5 text-[11px] text-slate-100 outline-none focus:border-emerald-500"
            />
            {bestEntries.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-slate-500">
                {bestSearch.trim()
                  ? 'Ничего не найдено среди ваших записей.'
                  : 'Пока нет записей. Добавьте тренировку, кардио или замер.'}
              </p>
            ) : (
              <div className="mt-2 max-h-64 space-y-1 overflow-y-auto pr-1">
                {bestEntries.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => {
                      if (row.mode === 'training' && row.variantId) {
                        setDataMode('training');
                        setSelectedVariantId(row.variantId);
                      } else if (row.bodyKey) {
                        setDataMode('body');
                        setBodyGroup(row.group || 'composition');
                        setBodyMetricKey(row.bodyKey);
                      }
                      setActiveTab('chart');
                      setSelectedPointId(null);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg bg-[#0d141b] px-2.5 py-1.5 text-left hover:bg-[#16222d]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-semibold text-slate-200">
                        {row.name}
                      </div>
                      <div className="text-[10px] text-slate-500">{row.meta}</div>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-slate-500">
                      {row.count} зап.
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-start gap-1.5 rounded-xl border border-[#223040] bg-[#0d141b] px-3 py-2 text-[10px] leading-relaxed text-slate-500">
            <Info className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
            <span>
              В график попадают завершённые тренировки, кардио, комплексы, замеры и InBody. Рекорды
              профиля создаются только в профиле и обновляются из тренировок, если включено
              автообновление. При совпадении даты вес из InBody важнее замера.
            </span>
          </div>
        </div>
      )}

      {onAddPerformanceEntry && (
        <PerformanceEntryModal
          isOpen={isPerformanceOpen}
          onClose={() => {
            setIsPerformanceOpen(false);
            setPerformanceDraft(undefined);
          }}
          user={user}
          variants={availableVariants}
          initialVariantId={selectedVariant?.id}
          initialDraft={performanceDraft}
          onCreateVariant={onCreateVariant}
          onSave={handlePerformanceSave}
        />
      )}

      <AiEntryModal
        isOpen={isAiOpen}
        onClose={() => setIsAiOpen(false)}
        context="progress"
        user={user}
        title="Внести текстом"
        placeholder="Жим 80 на 8, три подхода; или пробежал 5 км за 24:10; или вес 82,5, талия 80"
        applyLabel="Заполнить форму"
        onApply={handleAiApply}
      />
    </div>
  );
};
