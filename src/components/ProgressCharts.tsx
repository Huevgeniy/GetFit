import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calculator,
  Calendar,
  ChevronRight,
  Dumbbell,
  Info,
  LineChart as LineChartIcon,
  ListChecks,
  Plus,
  Scale,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { PersonalRecord, UserProfile, WorkoutRecord } from '../types';
import { EXERCISE_CATALOG } from '../lib/exerciseTechnique';
import {
  bodyweightInfoFor,
  buildExerciseOptions,
  buildExerciseSeries,
  canonicalExerciseKey,
  filterSeriesByPeriod,
  formatProgressNumber,
  metricDescription,
  metricTitle,
  metricUnit,
  metricValue,
  pickLabelIndices,
  seriesDelta,
  type PersonalRecordUpdate,
  type ProgressMetric,
  type RepsMode,
} from '../lib/progress';
import { OneRepMaxCalculator } from './OneRepMaxCalculator';
import { ManualResultModal } from './ManualResultModal';
import { ProgressNumberStepper } from './ProgressNumberStepper';

interface ProgressChartsProps {
  pastWorkouts: WorkoutRecord[];
  user?: UserProfile;
  personalRecords?: PersonalRecord[];
  /** Открывает модальный отчёт по периодам. */
  onOpenStats?: () => void;
  /** Добавляет ручной результат в общую историю и, при желании, в личный рекорд. */
  onAddManualResult?: (record: WorkoutRecord, update?: PersonalRecordUpdate) => void;
  /** Переключает на историю и раскрывает нужную запись. */
  onOpenWorkout?: (workoutId: string) => void;
  /** Для тестов и глубоких ссылок: сразу открыть нужную вкладку. */
  initialTab?: 'chart' | 'calculator';
}

const PERIODS = [
  { days: 30, label: '30 дней' },
  { days: 90, label: '90 дней' },
  { days: 365, label: 'Год' },
  { days: 0, label: 'Всё' },
];

const METRICS: ProgressMetric[] = ['one_rep_max', 'max_weight', 'reps', 'tonnage'];

const round1 = (value: number): number => Math.round(value * 10) / 10;

const formatTonnage = (kg: number): string =>
  kg >= 1000
    ? `${formatProgressNumber(kg / 1000, 2)} т`
    : `${formatProgressNumber(kg, 0)} кг`;

const formatMetricValue = (value: number, metric: ProgressMetric): string =>
  metric === 'tonnage'
    ? formatTonnage(value)
    : `${formatProgressNumber(value)} ${metricUnit(metric)}`;

const ChangeBadge: React.FC<{ value: number; unit: string }> = ({ value, unit }) => {
  const up = value > 0;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] font-bold ${
        up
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

export const ProgressCharts: React.FC<ProgressChartsProps> = ({
  pastWorkouts,
  user,
  personalRecords,
  onOpenStats,
  onAddManualResult,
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

  const exerciseOptions = useMemo(() => buildExerciseOptions(pastWorkouts), [pastWorkouts]);
  const preferredKey = useMemo(() => {
    const benchKey = canonicalExerciseKey('Жим штанги лежа');
    return (
      exerciseOptions.find((option) => option.key === benchKey)?.key ||
      exerciseOptions[0]?.key ||
      ''
    );
  }, [exerciseOptions]);

  const [activeTab, setActiveTab] = useState<'chart' | 'calculator'>(initialTab);
  const [selectedExerciseKey, setSelectedExerciseKey] = useState(preferredKey);
  const [chartMetric, setChartMetric] = useState<ProgressMetric>('one_rep_max');
  const [repsMode, setRepsMode] = useState<RepsMode>('total');
  const [periodDays, setPeriodDays] = useState(0);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [isManualOpen, setIsManualOpen] = useState(false);

  const selectedOption =
    exerciseOptions.find((option) => option.key === selectedExerciseKey) || exerciseOptions[0];
  const selectedName = selectedOption?.name || selectedExerciseKey;
  const selectedBodyweight = bodyweightInfoFor(selectedName);

  const [includeBodyweight, setIncludeBodyweight] = useState(() =>
    Boolean(bodyweightInfoFor(selectedName)),
  );
  const [bodyweightFactor, setBodyweightFactor] = useState(
    () => bodyweightInfoFor(selectedName)?.defaultFactor ?? 1,
  );

  useEffect(() => {
    if (!selectedExerciseKey && preferredKey) {
      setSelectedExerciseKey(preferredKey);
      return;
    }
    if (
      selectedExerciseKey &&
      !exerciseOptions.some((option) => option.key === selectedExerciseKey) &&
      preferredKey
    ) {
      setSelectedExerciseKey(preferredKey);
    }
  }, [exerciseOptions, preferredKey, selectedExerciseKey]);

  useEffect(() => {
    const info = bodyweightInfoFor(selectedName);
    setIncludeBodyweight(Boolean(info));
    setBodyweightFactor(info?.defaultFactor ?? 1);
  }, [selectedExerciseKey, selectedName]);

  const allPoints = useMemo(
    () =>
      buildExerciseSeries(pastWorkouts, selectedExerciseKey, {
        user,
        includeBodyweight,
        bodyweightFactor,
      }),
    [pastWorkouts, selectedExerciseKey, user, includeBodyweight, bodyweightFactor],
  );
  const chartPoints = useMemo(
    () => filterSeriesByPeriod(allPoints, periodDays),
    [allPoints, periodDays],
  );

  const exerciseNames = useMemo(
    () => exerciseOptions.map((option) => option.name),
    [exerciseOptions],
  );

  const manualOneRepMax = useMemo(() => {
    const map = user?.bodyProfile?.oneRepMaxKg;
    if (!map || !selectedExerciseKey) return undefined;
    for (const [id, value] of Object.entries(map)) {
      if (!value || !Number.isFinite(value) || value <= 0) continue;
      const technique = EXERCISE_CATALOG.find((exercise) => exercise.id === id);
      if (!technique) {
        if (canonicalExerciseKey(id) === selectedExerciseKey) return value;
        continue;
      }
      const keys = [
        canonicalExerciseKey(technique.name),
        ...technique.aliases.map((alias) => canonicalExerciseKey(alias)),
      ];
      if (keys.includes(selectedExerciseKey)) return value;
    }
    return undefined;
  }, [user?.bodyProfile?.oneRepMaxKg, selectedExerciseKey]);

  const foundIndex = selectedPointId
    ? chartPoints.findIndex((point) => point.id === selectedPointId)
    : -1;
  const activeIndex = foundIndex >= 0 ? foundIndex : chartPoints.length - 1;
  const activePoint = activeIndex >= 0 ? chartPoints[activeIndex] : undefined;

  const values = chartPoints.map((point) => metricValue(point, chartMetric, repsMode));
  const manualInScale =
    chartMetric === 'one_rep_max' &&
    manualOneRepMax !== undefined &&
    manualOneRepMax > 0 &&
    (!selectedBodyweight || includeBodyweight)
      ? manualOneRepMax
      : undefined;
  const scaleValues = manualInScale !== undefined ? [...values, manualInScale] : values;
  const rawMin = scaleValues.length > 0 ? Math.min(...scaleValues) : 0;
  const rawMax = scaleValues.length > 0 ? Math.max(...scaleValues) : 100;
  const span = rawMax - rawMin;
  const padding = span > 0 ? span * 0.18 : Math.max(1, rawMax * 0.1);
  const chartMinY = Math.max(0, Math.floor((rawMin - padding) * 10) / 10);
  const chartMaxY = Math.max(chartMinY + 1, Math.ceil((rawMax + padding) * 10) / 10);

  const plotX = (index: number): number =>
    chartPoints.length <= 1 ? 170 : 20 + (index / (chartPoints.length - 1)) * 300;
  const plotY = (value: number): number =>
    120 - ((value - chartMinY) / Math.max(0.1, chartMaxY - chartMinY)) * 100;

  const coords = chartPoints.map((point, index) => ({
    x: plotX(index),
    y: plotY(metricValue(point, chartMetric, repsMode)),
  }));
  const linePath = coords
    .map((coord, index) => `${index === 0 ? 'M' : 'L'} ${coord.x} ${coord.y}`)
    .join(' ');
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x} 130 L ${coords[0].x} 130 Z`
      : '';
  const manualLineY =
    manualInScale !== undefined ? plotY(manualInScale) : undefined;
  const labelIndices = pickLabelIndices(chartPoints.length, 6);

  const bestOneRepMax = chartPoints.reduce((best, point) => Math.max(best, point.oneRepMax), 0);
  const firstPoint = chartPoints[0];
  const lastPoint = chartPoints[chartPoints.length - 1];
  const oneRmChange =
    firstPoint && lastPoint ? round1(lastPoint.oneRepMax - firstPoint.oneRepMax) : 0;
  const delta = seriesDelta(chartPoints, chartMetric, repsMode);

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

      {activeTab === 'chart' ? (
        <div className="space-y-4">
          {onAddManualResult && (
            <button
              id="progress-add-manual"
              type="button"
              onClick={() => setIsManualOpen(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 text-xs font-bold text-emerald-300 transition-colors hover:bg-emerald-500/15"
            >
              <Plus className="h-4 w-4" />
              Добавить результат вручную
            </button>
          )}

          <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Упражнение для анализа
              </span>
              <span className="font-mono text-[11px] text-emerald-400">
                {allPoints.length} сессий
              </span>
            </div>
            {exerciseOptions.length > 0 ? (
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
                {exerciseOptions.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setSelectedExerciseKey(option.key)}
                    className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                      selectedExerciseKey === option.key
                        ? 'border border-emerald-500/40 bg-emerald-500/20 font-semibold text-emerald-300'
                        : 'bg-[#161f28] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>{option.name}</span>
                    {option.bodyweightKind && (
                      <span className="rounded bg-cyan-500/15 px-1 py-0.5 text-[8px] font-bold text-cyan-300">
                        свой вес
                      </span>
                    )}
                    <span className="font-mono text-[9px] text-slate-500">{option.count}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-[#223040] bg-[#0d141b] p-3 text-center text-[11px] text-slate-400">
                Пока нет завершённых тренировок. Добавьте результат вручную — он сразу появится
                здесь и в истории.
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

            <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Тип графика прогресса
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {METRICS.map((metric) => (
                <button
                  key={metric}
                  id={`progress-metric-${metric}`}
                  type="button"
                  onClick={() => setChartMetric(metric)}
                  className={`rounded-lg p-2 text-left transition-all ${
                    chartMetric === metric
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

            {chartMetric === 'reps' && (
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

            {selectedBodyweight && (
              <div className="mt-3 rounded-xl border border-[#223442] bg-[#0d151c] p-3">
                <label className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-200">
                  <span className="flex items-center gap-1.5">
                    <Scale className="h-3.5 w-3.5 text-cyan-400" />
                    Учитывать свой вес
                  </span>
                  <input
                    type="checkbox"
                    checked={includeBodyweight}
                    onChange={(event) => setIncludeBodyweight(event.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
                {includeBodyweight && (
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-[10px] text-slate-400">Доля веса тела</span>
                    <div className="w-28">
                      <ProgressNumberStepper
                        value={Math.round(bodyweightFactor * 100)}
                        onChange={(value) => setBodyweightFactor(value / 100)}
                        step={5}
                        min={0}
                        max={150}
                        suffix="%"
                        ariaLabel="Доля веса тела"
                      />
                    </div>
                    <span className="text-[9px] leading-snug text-slate-500">
                      Для каждой даты берётся ближайший замер веса тела.
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <SummaryCard label="Лучший 1ПМ">
              {bestOneRepMax > 0 ? `${formatProgressNumber(bestOneRepMax)} кг` : '—'}
            </SummaryCard>
            <SummaryCard label="Изменение 1ПМ">
              {Math.abs(oneRmChange) > 0.05 ? (
                <ChangeBadge value={oneRmChange} unit="кг" />
              ) : (
                <span className="text-slate-500">—</span>
              )}
            </SummaryCard>
            <SummaryCard label="Тренировок">
              {chartPoints.length}
              <span className="ml-1 text-[9px] font-normal text-slate-500">
                / {allPoints.length}
              </span>
            </SummaryCard>
            <SummaryCard label="Последняя">
              {lastPoint?.dateLabel || '—'}
            </SummaryCard>
          </div>

          <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-4">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {metricTitle(chartMetric)}
                  {chartMetric === 'reps' && (
                    <span className="ml-1 text-slate-600">
                      · {repsMode === 'best_set' ? 'лучший подход' : 'всего'}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-mono text-xl font-bold text-emerald-400">
                  {activePoint
                    ? formatMetricValue(metricValue(activePoint, chartMetric, repsMode), chartMetric)
                    : '—'}
                </div>
                {activePoint && (
                  <div className="mt-0.5 truncate text-[10px] text-slate-400">
                    {activePoint.workoutTitle} · {activePoint.fullDateLabel}
                    {activePoint.timeLabel ? ` · ${activePoint.timeLabel}` : ''}
                  </div>
                )}
              </div>
              {Math.abs(delta) > 0.05 && (
                <ChangeBadge value={delta} unit={metricUnit(chartMetric)} />
              )}
            </div>

            {chartPoints.length > 0 ? (
              <div id="progress-chart" className="relative select-none">
                <div className="relative h-44 w-full">
                  <div className="absolute left-1 top-0 z-10 font-mono text-[9px] text-slate-500">
                    {formatProgressNumber(chartMaxY)}
                  </div>
                  <div className="absolute bottom-0 left-1 z-10 font-mono text-[9px] text-slate-500">
                    {formatProgressNumber(chartMinY)}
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

                    {manualLineY !== undefined && (
                      <line
                        x1="10"
                        y1={manualLineY}
                        x2="330"
                        y2={manualLineY}
                        stroke="#f59e0b"
                        strokeDasharray="5 4"
                        strokeWidth="1.5"
                      />
                    )}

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

                    {activeIndex >= 0 && coords[activeIndex] && (
                      <line
                        x1={coords[activeIndex].x}
                        y1="10"
                        x2={coords[activeIndex].x}
                        y2="130"
                        stroke="#10b981"
                        strokeOpacity="0.18"
                        strokeWidth="1"
                      />
                    )}

                    {coords.map((coord, index) => {
                      const point = chartPoints[index];
                      const isSelected = index === activeIndex;
                      return (
                        <g
                          key={point.id}
                          onClick={() => setSelectedPointId(point.id)}
                          className="cursor-pointer"
                        >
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
                    const point = chartPoints[index];
                    const left = (plotX(index) / 340) * 100;
                    const isFirst = index === 0;
                    const isLast = index === chartPoints.length - 1;
                    return (
                      <button
                        key={point.id}
                        type="button"
                        onClick={() => setSelectedPointId(point.id)}
                        style={{
                          left: `${left}%`,
                          transform: isFirst
                            ? 'translateX(0)'
                            : isLast
                              ? 'translateX(-100%)'
                              : 'translateX(-50%)',
                        }}
                        className={`absolute whitespace-nowrap font-mono text-[9px] transition-colors hover:text-emerald-400 ${
                          index === activeIndex
                            ? 'font-bold text-emerald-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {point.dateLabel}
                      </button>
                    );
                  })}
                </div>

                {manualInScale !== undefined && (
                  <div className="mt-1 flex items-center gap-1 text-[9px] text-amber-300">
                    <span className="inline-block h-0.5 w-4 border-t border-dashed border-amber-400" />
                    ручной 1ПМ: {formatProgressNumber(manualInScale)} кг
                  </div>
                )}
              </div>
            ) : (
              <div className="flex h-40 flex-col items-center justify-center gap-2 text-center text-xs text-slate-400">
                <Dumbbell className="h-6 w-6 text-slate-600" />
                <span>
                  {allPoints.length > 0
                    ? 'За выбранный период нет данных. Попробуйте «Всё».'
                    : 'Нет данных для выбранного упражнения.'}
                </span>
              </div>
            )}

            {activePoint && (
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
                      {formatProgressNumber(activePoint.oneRepMax)} кг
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
                    <div className="text-[9px] uppercase text-slate-400">Лучший подход</div>
                    <div className="mt-0.5 text-sm font-bold text-slate-100">
                      {formatProgressNumber(activePoint.bestSetWeight)} кг ×{' '}
                      {activePoint.bestSetReps}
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
                  {activePoint.usesBodyweight && (
                    <span className="text-cyan-300">
                      {formatProgressNumber(activePoint.bodyWeightKg)} кг ×{' '}
                      {Math.round(activePoint.bodyweightFactor * 100)}% +{' '}
                      {formatProgressNumber(activePoint.bestSetWeight)} кг ={' '}
                      {formatProgressNumber(activePoint.bestSetLoadKg)} кг
                    </span>
                  )}
                </div>

                {activePoint.notes && (
                  <p className="mt-2 rounded-lg border border-[#223040] bg-[#101820] px-2 py-1.5 text-[10px] text-slate-400">
                    {activePoint.notes}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex items-start gap-1.5 rounded-xl border border-[#223040] bg-[#0d141b] px-3 py-2 text-[10px] leading-relaxed text-slate-500">
            <Info className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
            <span>
              В график попадают завершённые тренировки из истории, циклов, ИИ-записей и бота.
              Ручной результат создаёт обычную запись — она обновляет историю, отчёты и объём по
              мышцам.
            </span>
          </div>
        </div>
      ) : (
        <OneRepMaxCalculator
          user={user}
          exerciseNames={exerciseNames}
          initialExerciseName={selectedOption?.name}
          manualOneRepMax={manualOneRepMax}
        />
      )}

      {onAddManualResult && (
        <ManualResultModal
          isOpen={isManualOpen}
          onClose={() => setIsManualOpen(false)}
          user={user}
          exerciseNames={exerciseNames}
          personalRecords={personalRecords}
          initialExerciseName={selectedOption?.name}
          onSave={(record, update) => {
            onAddManualResult(record, update);
            setSelectedPointId(record.id);
            setActiveTab('chart');
          }}
        />
      )}
    </div>
  );
};
