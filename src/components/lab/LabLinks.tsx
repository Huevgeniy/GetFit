/**
 * «Связи»: честные корреляции своих показателей по общим датам и сводка
 * факторов по исследованиям. Всё считается детерминированно по реальным
 * значениям; при нехватке пар пишем «данных пока мало», а не выдумываем вывод.
 * Корреляция не доказывает причинность — это написано прямо на экране.
 */
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  FlaskConical,
  Info,
  LineChart,
  Link2,
  Sliders,
} from 'lucide-react';
import type { CustomMetric, Experiment } from '../../types';
import type { LabAppData } from '../../lib/labSources';
import {
  EXPERIMENT_AI_DISCLAIMER,
  EXPERIMENT_MIN_GROUP,
  EXPERIMENT_MIN_PAIRS,
  EXPERIMENT_STATUS_LABELS,
  computeExperimentStats,
  correlationStrength,
  pearsonCorrelation,
  trackingTypeOf,
  type ExperimentFactorStat,
  type ExperimentNumericFactorStat,
} from '../../lib/labModel';
import {
  LabBadge,
  formatRuNumber,
  formatShortDate,
  formatSignedNumber,
} from './labUi';

export interface LabLinksProps {
  experiments: Experiment[];
  customMetrics: CustomMetric[];
  today: string;
  labData: LabAppData;
  onOpenExperiment: (experimentId: string) => void;
  onGoMetrics?: () => void;
}

type Strength = ExperimentNumericFactorStat['strength'];

const STRENGTH_LABELS: Record<Strength, string> = {
  strong: 'сильная',
  moderate: 'умеренная',
  weak: 'слабая',
  none: 'не выражена',
  insufficient: 'данных пока мало',
};

const STRENGTH_TONES: Record<Strength, 'violet' | 'cyan' | 'slate' | 'amber'> = {
  strong: 'violet',
  moderate: 'violet',
  weak: 'cyan',
  none: 'slate',
  insufficient: 'amber',
};

function numericValuesOf(metric: CustomMetric): Map<string, number> {
  const map = new Map<string, number>();
  if (!metric || trackingTypeOf(metric) === 'boolean') return map;
  const values = metric.values || {};
  for (const date of Object.keys(values)) {
    const entry = values[date];
    if (!entry) continue;
    const raw = (entry as { value?: unknown }).value;
    const num = typeof raw === 'number' ? raw : Number(raw);
    if (Number.isFinite(num)) map.set(date, num);
  }
  return map;
}

interface MetricLinkPair {
  key: string;
  first: CustomMetric;
  second: CustomMetric;
  sharedDates: number;
  meetsMinimum: boolean;
  r: number | null;
  strength: Strength;
}

interface MetricSeriesInfo {
  metric: CustomMetric;
  values: Map<string, number>;
}

function buildMetricPairs(customMetrics: CustomMetric[]): {
  numericMetrics: MetricSeriesInfo[];
  pairs: MetricLinkPair[];
} {
  const numericMetrics: MetricSeriesInfo[] = customMetrics
    .map((metric) => ({ metric, values: numericValuesOf(metric) }))
    .filter((item) => item.values.size > 0);

  const pairs: MetricLinkPair[] = [];
  for (let i = 0; i < numericMetrics.length; i += 1) {
    for (let j = i + 1; j < numericMetrics.length; j += 1) {
      const first = numericMetrics[i];
      const second = numericMetrics[j];
      const shared: string[] = [];
      for (const date of first.values.keys()) {
        if (second.values.has(date)) shared.push(date);
      }
      shared.sort();
      const xs = shared.map((date) => first.values.get(date) as number);
      const ys = shared.map((date) => second.values.get(date) as number);
      const sharedDates = shared.length;
      const meetsMinimum = sharedDates >= EXPERIMENT_MIN_PAIRS;
      const r = sharedDates >= 3 ? pearsonCorrelation(xs, ys) : null;
      pairs.push({
        key: `${first.metric.id}__${second.metric.id}`,
        first: first.metric,
        second: second.metric,
        sharedDates,
        meetsMinimum,
        r,
        strength: correlationStrength(r, meetsMinimum),
      });
    }
  }

  pairs.sort((a, b) => {
    if (a.meetsMinimum !== b.meetsMinimum) return a.meetsMinimum ? -1 : 1;
    if (a.meetsMinimum && b.meetsMinimum) {
      const diff = Math.abs(b.r ?? 0) - Math.abs(a.r ?? 0);
      if (diff !== 0) return diff;
    }
    return b.sharedDates - a.sharedDates;
  });

  return { numericMetrics, pairs };
}

function factorSummaryText(factor: ExperimentFactorStat, unit: string): string {
  if (factor.numeric) {
    const { numeric } = factor;
    if (numeric.meetsMinimum && numeric.r !== null) return '';
    if (!factor.note) {
      return `Данных пока мало: пар ${numeric.pairs} из ${EXPERIMENT_MIN_PAIRS} нужных.`;
    }
    return factor.note;
  }
  if (factor.boolean) {
    const { boolean: bool } = factor;
    if (bool.meetsMinimum && bool.deltaAbs !== null) {
      const delta = bool.deltaAbs;
      const direction = delta > 0 ? 'выше' : delta < 0 ? 'ниже' : 'такой же';
      const absText = delta !== 0 ? ` на ${formatRuNumber(Math.abs(delta), 2)} ${unit}`.trimEnd() : '';
      const pctText =
        bool.deltaPercent !== null && delta !== 0
          ? ` (${formatSignedNumber(bool.deltaPercent, 1)}%)`
          : '';
      return `При «да» результат ${direction}${absText}${pctText}`.trimEnd() + '.';
    }
    if (!factor.note) {
      return `Данных пока мало: нужно минимум ${EXPERIMENT_MIN_GROUP} дней «да» и ${EXPERIMENT_MIN_GROUP} дней «нет» с результатом.`;
    }
    return factor.note;
  }
  return factor.note || 'Фактор пока не рассчитан.';
}

export const LabLinks: React.FC<LabLinksProps> = ({
  experiments,
  customMetrics,
  today,
  onOpenExperiment,
  onGoMetrics,
}) => {
  const safeExperiments = Array.isArray(experiments) ? experiments : [];
  const safeMetrics = Array.isArray(customMetrics) ? customMetrics : [];
  const safeToday = typeof today === 'string' && today ? today : '';
  const [showAllPairs, setShowAllPairs] = useState(false);

  const { numericMetrics, pairs } = useMemo(
    () => buildMetricPairs(safeMetrics),
    [safeMetrics],
  );

  const readyPairs = useMemo(() => pairs.filter((pair) => pair.meetsMinimum), [pairs]);
  const visiblePairs = showAllPairs ? pairs : pairs.slice(0, 6);

  const experimentSummaries = useMemo(
    () =>
      safeExperiments
        .map((experiment) => ({
          experiment,
          stats: computeExperimentStats(
            experiment,
            safeToday ? { today: safeToday } : undefined,
          ),
        }))
        .filter((item) => item.stats.factors.length > 0)
        .sort((a, b) => {
          if (a.experiment.status === 'active' && b.experiment.status !== 'active') return -1;
          if (b.experiment.status === 'active' && a.experiment.status !== 'active') return 1;
          return b.experiment.updatedAt.localeCompare(a.experiment.updatedAt);
        }),
    [safeExperiments, safeToday],
  );

  const experimentsWithoutFactors = safeExperiments.length - experimentSummaries.length;

  return (
    <div id="tour-lab-links" className="space-y-4">
      {/* Честный дисклеймер */}
      <section className="p-3.5 rounded-2xl bg-[#0e141b] border border-violet-500/25 space-y-2">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
            <Link2 className="w-4 h-4 text-violet-300" />
            Связи и корреляции
          </h3>
          <LabBadge tone="violet">только по реальным данным</LabBadge>
        </div>
        <p className="text-[11px] text-slate-300 leading-relaxed">
          Корреляции считаются по пересечению дат: для вывода нужно минимум{' '}
          <strong className="text-slate-100">{EXPERIMENT_MIN_PAIRS}</strong> общих пар наблюдений.
          Если пар меньше, здесь честно написано «данных пока мало» — без выдуманных процентов
          и «сильных связей».
        </p>
        <p className="text-[10px] text-amber-200/90 leading-relaxed flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          {EXPERIMENT_AI_DISCLAIMER} Связь между показателями может быть случайной или объясняться
          третьим фактором.
        </p>
      </section>

      {/* Связи своих показателей */}
      <section className="rounded-2xl bg-[#0e141b] border border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <LineChart className="w-3.5 h-3.5 text-cyan-400" />
              Свои показатели между собой
            </h3>
            <p className="text-[10px] text-slate-500 mt-0.5">
              Числовых показателей с данными: {numericMetrics.length} · пар: {pairs.length} ·
              готово к выводу: {readyPairs.length}
            </p>
          </div>
          {onGoMetrics && (
            <button
              type="button"
              onClick={onGoMetrics}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 transition flex items-center gap-1"
            >
              <Sliders className="w-3 h-3" />
              Открыть показатели
            </button>
          )}
        </div>

        {numericMetrics.length < 2 ? (
          <div className="p-4 rounded-xl border border-dashed border-slate-700 text-center space-y-2">
            <p className="text-[11px] text-slate-400 leading-relaxed max-w-md mx-auto">
              {numericMetrics.length === 0
                ? 'Числовых показателей с данными пока нет. Добавьте свои показатели и отмечайте значения по дням — тогда здесь появятся честные корреляции по общим датам.'
                : 'Для корреляции нужны минимум два числовых показателя с данными. Сейчас заполнен только один.'}
            </p>
            {onGoMetrics && (
              <button
                type="button"
                onClick={onGoMetrics}
                className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 transition inline-flex items-center gap-1"
              >
                <Sliders className="w-3 h-3" />
                К показателям
              </button>
            )}
          </div>
        ) : pairs.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-slate-700 text-[11px] text-slate-400 text-center leading-relaxed">
            Пока нет пар показателей с данными. Добавьте значения по дням, чтобы пересечение дат
            появилось.
          </div>
        ) : (
          <>
            <div className="space-y-2">
              {visiblePairs.map((pair) => {
                const ready = pair.meetsMinimum && pair.r !== null;
                const noVariation = pair.meetsMinimum && pair.r === null;
                return (
                  <div
                    key={pair.key}
                    className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold text-white min-w-0">
                        <span className="text-cyan-200">{pair.first.name}</span>
                        <span className="text-slate-500 mx-1.5">↔</span>
                        <span className="text-emerald-200">{pair.second.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <LabBadge tone={pair.meetsMinimum ? 'slate' : 'amber'}>
                          общих дат: {pair.sharedDates} из {EXPERIMENT_MIN_PAIRS} нужных
                        </LabBadge>
                        {ready ? (
                          <LabBadge tone={STRENGTH_TONES[pair.strength]}>
                            {pair.strength === 'strong' || pair.strength === 'moderate'
                              ? STRENGTH_LABELS[pair.strength]
                              : `связь ${STRENGTH_LABELS[pair.strength]}`}
                          </LabBadge>
                        ) : (
                          <LabBadge tone="amber">данных пока мало</LabBadge>
                        )}
                      </div>
                    </div>

                    {ready ? (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
                        <span>
                          Корреляция Пирсона:{' '}
                          <strong className={(pair.r as number) >= 0 ? 'text-cyan-300' : 'text-amber-300'}>
                            r = {formatSignedNumber(pair.r, 2)}
                          </strong>
                        </span>
                        <span className="text-slate-400">
                          {(pair.r as number) > 0
                            ? 'чем больше один показатель, тем выше второй'
                            : (pair.r as number) < 0
                              ? 'чем больше один показатель, тем ниже второй'
                              : 'линейной связи не видно'}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          Это описательная связь по {pair.sharedDates} общим датам, не доказательство причинности.
                        </span>
                      </div>
                    ) : noVariation ? (
                      <p className="text-[11px] text-amber-200/90 leading-relaxed flex items-start gap-1.5">
                        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        Общих дат достаточно ({pair.sharedDates}), но значения одного из показателей
                        не меняются — корреляция не рассчитана.
                      </p>
                    ) : (
                      <p className="text-[11px] text-amber-200/90 leading-relaxed flex items-start gap-1.5">
                        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        Данных пока мало: общих дат {pair.sharedDates} из {EXPERIMENT_MIN_PAIRS} нужных.
                        Продолжайте отмечать оба показателя в одни и те же дни — корреляция появится,
                        когда наберётся минимум пар.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            {pairs.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllPairs((prev) => !prev)}
                className="w-full py-2 rounded-xl text-[11px] font-bold bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 transition"
              >
                {showAllPairs ? 'Показать первые 6' : `Показать все пары (${pairs.length})`}
              </button>
            )}
          </>
        )}
      </section>

      {/* Сводка факторов по исследованиям */}
      <section className="rounded-2xl bg-[#0e141b] border border-slate-800 p-4 space-y-3">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <FlaskConical className="w-3.5 h-3.5 text-violet-300" />
            Факторы в исследованиях
          </h3>
          <p className="text-[10px] text-slate-500 mt-0.5">
            Связи «фактор — результат» по каждому исследованию. Независимые связи не доказывают
            причинность; при малом числе пар выводим «данных пока мало».
          </p>
        </div>

        {experimentSummaries.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-slate-700 text-[11px] text-slate-400 text-center leading-relaxed max-w-lg mx-auto">
            {safeExperiments.length === 0
              ? 'Исследований пока нет. Создайте N=1-исследование и добавьте факторы — здесь появится честная сводка связей «фактор — результат».'
              : `Ни в одном из ${safeExperiments.length} исследований пока не заданы факторы. Откройте исследование, нажмите «Изменить» и добавьте факторы — здесь появится сводка связей.`}
          </div>
        ) : (
          <div className="space-y-2.5">
            {experimentSummaries.map(({ experiment, stats }) => (
              <div
                key={experiment.id}
                className="rounded-xl bg-slate-950/60 border border-slate-800 overflow-hidden"
              >
                <div className="p-3 flex flex-wrap items-start justify-between gap-2 border-b border-slate-800/80">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-white">{experiment.title}</span>
                      <LabBadge tone={experiment.status === 'active' ? 'emerald' : 'slate'}>
                        {EXPERIMENT_STATUS_LABELS[experiment.status] || experiment.status}
                      </LabBadge>
                      {stats.insufficientData && <LabBadge tone="amber">данных пока мало</LabBadge>}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      Результат: {stats.outcome.name}
                      {stats.outcome.unit ? `, ${stats.outcome.unit}` : ''} · замеров: {stats.outcome.n}
                      {' · '}
                      {formatShortDate(experiment.startDate)} — {formatShortDate(experiment.endDate, true)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenExperiment(experiment.id)}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25 transition flex items-center gap-1 shrink-0"
                  >
                    Открыть
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>

                <div className="divide-y divide-slate-800/70">
                  {stats.factors.map((factor) => {
                    const numericReady = Boolean(
                      factor.numeric?.meetsMinimum && factor.numeric.r !== null,
                    );
                    const boolReady = Boolean(
                      factor.boolean?.meetsMinimum && factor.boolean.deltaAbs !== null,
                    );
                    const ready = numericReady || boolReady;
                    const text = factorSummaryText(factor, stats.outcome.unit);
                    return (
                      <div
                        key={factor.metricId || factor.metricName}
                        className="p-3 flex flex-wrap items-start justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-bold text-slate-100">
                              {factor.metricName}
                            </span>
                            <LabBadge tone={ready ? 'violet' : 'amber'}>
                              {ready ? 'можно смотреть связь' : 'данных пока мало'}
                            </LabBadge>
                            {factor.valueType === 'boolean' && (
                              <LabBadge tone="cyan">да / нет</LabBadge>
                            )}
                          </div>
                          {factor.numeric && numericReady && (
                            <div className="text-[11px] text-slate-300 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span>
                                r ={' '}
                                <strong
                                  className={
                                    (factor.numeric.r as number) >= 0 ? 'text-cyan-300' : 'text-amber-300'
                                  }
                                >
                                  {formatSignedNumber(factor.numeric.r, 2)}
                                </strong>
                              </span>
                              <LabBadge tone={STRENGTH_TONES[factor.numeric.strength]}>
                                {STRENGTH_LABELS[factor.numeric.strength]}
                              </LabBadge>
                              <span className="text-[10px] text-slate-500">
                                пар: {factor.numeric.pairs} из {EXPERIMENT_MIN_PAIRS} нужных
                                {factor.numeric.lagPairs >= EXPERIMENT_MIN_PAIRS &&
                                factor.numeric.lagR !== null
                                  ? ` · лаг 1 день: r = ${formatSignedNumber(factor.numeric.lagR, 2)}, пар: ${factor.numeric.lagPairs}`
                                  : ''}
                              </span>
                            </div>
                          )}
                          {text && (
                            <p
                              className={`text-[11px] mt-1 leading-relaxed ${
                                ready ? 'text-slate-300' : 'text-amber-200/90'
                              }`}
                            >
                              {text}
                            </p>
                          )}
                          {ready && (
                            <p className="text-[10px] text-slate-500 mt-1">
                              Замеров фактора: {factor.n} · источник:{' '}
                              {factor.sourceKind === 'app' ? 'из приложения' : 'вручную'}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {experimentsWithoutFactors > 0 && experimentSummaries.length > 0 && (
          <p className="text-[10px] text-slate-500 flex items-start gap-1.5">
            <Info className="w-3 h-3 shrink-0 mt-0.5" />
            Ещё исследований без факторов: {experimentsWithoutFactors}. Добавьте факторы в
            редактировании исследования, чтобы увидеть связи.
          </p>
        )}
      </section>

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-[10px] text-slate-500">
          Все цифры выше рассчитаны локально по вашим замерам; ИИ не участвует в расчёте корреляций.
        </p>
        {onGoMetrics && (
          <button
            type="button"
            onClick={onGoMetrics}
            className="text-[11px] font-bold text-cyan-300 hover:text-cyan-200 flex items-center gap-1"
          >
            Свои показатели
            <ArrowRight className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
  );
};
