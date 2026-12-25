/**
 * Обзор Лаборатории: что происходит сегодня, прогресс активных
 * исследований, быстрые переходы, памятка гайда и состояние синхронизации.
 * Никаких выдуманных цифр — только реальные логи и настройки.
 */
import React, { useMemo } from 'react';
import {
  ArrowRight,
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  FlaskConical,
  HelpCircle,
  LineChart as LineChartIcon,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { CustomMetric, Experiment, ExperimentStatus } from '../../types';
import type { LabAppData } from '../../lib/labSources';
import {
  collectConflictDecisions,
  findLabConflicts,
  isConflictAcknowledged,
  type LabConflict,
  type LabConflictOptionId,
} from '../../lib/labConflicts';
import {
  computeExperimentStats,
  EXPERIMENT_STATUS_LABELS,
} from '../../lib/labModel';
import { formatExperimentReminders } from '../../lib/labPlan';
import {
  LabBadge,
  LabStatTile,
  formatLongDate,
  formatMetricValue,
  formatRuNumber,
  formatShortDate,
} from './labUi';
import { LabConflictsPanel } from './LabConflictsPanel';

export type LabTabId = 'overview' | 'experiments' | 'metrics' | 'links' | 'guide';

export interface LabOverviewProps {
  experiments: Experiment[];
  customMetrics: CustomMetric[];
  labData: LabAppData;
  today: string;
  sync: {
    loading: boolean;
    cloud: boolean;
    error: string | null;
    lastSyncedAt: string | null;
  };
  onRefresh: () => void;
  onNewExperiment: () => void;
  onCheckin: (experimentIds: string[], date?: string) => void;
  onOpenExperiment: (experimentId: string) => void;
  onGoTab: (tab: LabTabId) => void;
  conflicts?: LabConflict[];
  onResolveConflict?: (conflict: LabConflict, optionId: LabConflictOptionId) => void | Promise<void>;
}

const STATUS_TONES: Record<ExperimentStatus, 'cyan' | 'emerald' | 'amber' | 'slate' | 'violet'> = {
  draft: 'slate',
  active: 'emerald',
  paused: 'amber',
  completed: 'cyan',
  archived: 'slate',
};

function progressPercent(experiment: Experiment, today: string): number {
  const start = new Date(`${experiment.startDate}T00:00:00`).getTime();
  const end = new Date(`${experiment.endDate}T00:00:00`).getTime();
  const now = new Date(`${today}T00:00:00`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  const total = end - start + 86_400_000;
  return Math.max(0, Math.min(100, Math.round(((now - start + 86_400_000) / total) * 100)));
}

function syncLabel(sync: LabOverviewProps['sync']): { text: string; tone: 'emerald' | 'amber' | 'slate' } {
  if (sync.loading) return { text: 'Синхронизация…', tone: 'slate' };
  if (sync.cloud) {
    const time = sync.lastSyncedAt
      ? new Date(sync.lastSyncedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
      : '';
    return { text: time ? `Облако · ${time}` : 'Облако', tone: 'emerald' };
  }
  return { text: 'Локально на устройстве', tone: 'amber' };
}

export const LabOverview: React.FC<LabOverviewProps> = ({
  experiments,
  customMetrics,
  labData,
  today,
  sync,
  onRefresh,
  onNewExperiment,
  onCheckin,
  onOpenExperiment,
  onGoTab,
  conflicts,
  onResolveConflict,
}) => {
  const active = useMemo(
    () => experiments.filter((experiment) => experiment.status === 'active'),
    [experiments],
  );
  const dueActive = useMemo(
    () => active.filter((experiment) => experiment.startDate <= today && today <= experiment.endDate),
    [active, today],
  );
  const activeWithStats = useMemo(
    () =>
      active.map((experiment) => ({
        experiment,
        stats: computeExperimentStats(experiment, { today, labData }),
      })),
    [active, today, labData],
  );
  const dueIds = useMemo(() => dueActive.map((experiment) => experiment.id), [dueActive]);
  const loggedToday = useMemo(
    () => dueActive.filter((experiment) => Boolean(experiment.dailyLogs?.[today])),
    [dueActive, today],
  );

  const acknowledgedLabelsByExperiment = useMemo(() => {
    const all = findLabConflicts(experiments, { today });
    const decisions = collectConflictDecisions(experiments);
    const map = new Map<string, string[]>();
    for (const conflict of all) {
      if (!isConflictAcknowledged(conflict, decisions)) continue;
      const option = decisions[conflict.id]?.option;
      const label =
        option === 'alternate' ? 'пересечение: чередование' : 'пересечение: параллельно';
      for (const id of conflict.experimentIds || []) {
        const list = map.get(id) || [];
        if (!list.includes(label)) list.push(label);
        map.set(id, list);
      }
    }
    return map;
  }, [experiments, today]);

  const totalValues = useMemo(
    () => customMetrics.reduce((sum, metric) => sum + Object.keys(metric.values || {}).length, 0),
    [customMetrics],
  );
  const adherenceValues = useMemo(
    () =>
      activeWithStats
        .map((item) => item.stats.adherencePercent)
        .filter((value): value is number => typeof value === 'number' && Number.isFinite(value)),
    [activeWithStats],
  );
  const averageAdherence = adherenceValues.length
    ? adherenceValues.reduce((sum, value) => sum + value, 0) / adherenceValues.length
    : null;
  const finishedCount = experiments.filter(
    (experiment) => experiment.status === 'completed' || experiment.status === 'archived',
  ).length;
  const draftsCount = experiments.filter((experiment) => experiment.status === 'draft').length;

  const notStartedYet = active.length - dueActive.length;
  const syncInfo = syncLabel(sync);

  const todayLogPreview = (experiment: Experiment): string => {
    const log = experiment.dailyLogs?.[today];
    if (!log) return '';
    const value = formatMetricValue(log.dependentValue, experiment.dependentMetric);
    const parts: string[] = [];
    if (value !== '—') parts.push(`${experiment.dependentMetric.name}: ${value}`);
    if (log.notes) parts.push(log.notes);
    return parts.join(' · ');
  };

  return (
    <div id="tour-lab-overview" className="space-y-4">
      {Array.isArray(conflicts) && conflicts.length > 0 && (
        <LabConflictsPanel
          conflicts={conflicts}
          onResolve={onResolveConflict}
          title="Пересечения активных исследований"
        />
      )}
      {/* Сегодня */}
      <section className="rounded-2xl bg-[#0e141b] border border-slate-800 overflow-hidden">
        <div className="p-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
              <ClipboardCheck className="w-4 h-4 text-cyan-400" />
              Сегодня · {formatLongDate(today)}
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {dueActive.length > 0
                ? `Идут сегодня: ${dueActive.length} · отмечено: ${loggedToday.length} из ${dueActive.length}`
                : 'На сегодня активных исследований нет — можно создать новое или открыть черновик.'}
            </p>
          </div>
          {dueActive.length > 1 && (
            <button
              type="button"
              onClick={() => onCheckin(dueIds, today)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 transition flex items-center gap-1.5"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              Чек-ин по всем ({dueActive.length})
            </button>
          )}
        </div>

        {dueActive.length === 0 && (
          <div className="p-4 text-center space-y-2">
            {active.length === 0 ? (
              <p className="text-[11px] text-slate-400 max-w-md mx-auto leading-relaxed">
                Активных исследований пока нет. Начните с шаблона или опишите гипотезу — приложение будет
                считать только по реальным замерам.
              </p>
            ) : (
              <p className="text-[11px] text-slate-400 max-w-md mx-auto leading-relaxed">
                Активных исследований: {active.length}, но сегодня они вне периода ({formatLongDate(today)}).
              </p>
            )}
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={onNewExperiment}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25 transition flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Новое исследование
              </button>
              {experiments.length > 0 && (
                <button
                  type="button"
                  onClick={() => onGoTab('experiments')}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 transition flex items-center gap-1.5"
                >
                  Все исследования
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {dueActive.length > 0 && (
          <div className="divide-y divide-slate-800/70">
            {dueActive.map((experiment) => {
              const logged = Boolean(experiment.dailyLogs?.[today]);
              const preview = logged ? todayLogPreview(experiment) : '';
              const stats = computeExperimentStats(experiment, { today, labData });
              const phase = stats.phases.find(
                (item) => item.startDate <= today && today <= item.endDate,
              );

              return (
                <div
                  key={experiment.id}
                  className="p-3 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-900/40 transition"
                >
                  <button
                    type="button"
                    onClick={() => onOpenExperiment(experiment.id)}
                    className="text-left min-w-0 flex-1"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-white truncate">{experiment.title}</span>
                      {phase && <LabBadge tone="violet">{phase.label}</LabBadge>}
                      {logged && (
                        <LabBadge tone="emerald">
                          <CheckCircle2 className="w-2.5 h-2.5" />
                          отмечено
                        </LabBadge>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                      🎯 {experiment.dependentMetric.name}
                      {experiment.independentMetrics?.length
                        ? ` · факторов: ${experiment.independentMetrics.length}`
                        : ''}
                      {preview
                        ? ` · ${preview}`
                        : !logged
                          ? ' · сегодня отметки ещё нет'
                          : ''}
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {logged ? (
                      <button
                        type="button"
                        onClick={() => onCheckin([experiment.id], today)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 transition"
                      >
                        Изменить замер
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onCheckin([experiment.id], today)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 transition"
                      >
                        Отметить
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {notStartedYet > 0 && (
          <div className="px-3.5 py-2 border-t border-slate-800/70 text-[10px] text-slate-500">
            Ещё {notStartedYet} активн{notStartedYet === 1 ? 'ое исследование' : 'ых исследований'} вне периода сегодня.
          </div>
        )}
      </section>

      {/* Сводные счётчики — только из реальных данных */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <LabStatTile
          label="Активные исследования"
          value={active.length}
          hint={
            experiments.length
              ? `всего: ${experiments.length}${draftsCount ? ` · черновиков: ${draftsCount}` : ''}${finishedCount ? ` · завершено: ${finishedCount}` : ''}`
              : 'пока ни одного'
          }
        />
        <LabStatTile
          label="Отмечено сегодня"
          value={dueActive.length ? `${loggedToday.length}/${dueActive.length}` : '—'}
          hint={dueActive.length ? 'по активным исследованиям' : 'сегодня нет активных замеров'}
        />
        <LabStatTile
          label="Свои показатели"
          value={customMetrics.length}
          hint={customMetrics.length ? `значений: ${totalValues}` : 'каталог пуст'}
        />
        <LabStatTile
          label="Соблюдение протокола"
          value={averageAdherence === null ? '—' : `${formatRuNumber(averageAdherence, 0)}%`}
          hint={
            averageAdherence === null
              ? 'появится после первых дней'
              : `среднее по активным (${adherenceValues.length})`
          }
        />
      </section>

      {/* Активные исследования */}
      {activeWithStats.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Активные исследования
            </h3>
            <button
              type="button"
              onClick={() => onGoTab('experiments')}
              className="text-[11px] font-bold text-cyan-300 hover:text-cyan-200 flex items-center gap-1"
            >
              Все
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {activeWithStats.map(({ experiment, stats }) => {
              const percent = progressPercent(experiment, today);
              const inPeriod = experiment.startDate <= today && today <= experiment.endDate;
              const loggedToday = Boolean(experiment.dailyLogs?.[today]);
              const acknowledgedLabels = acknowledgedLabelsByExperiment.get(experiment.id) || [];
              const outcomeText = stats.outcome.overall
                ? `${formatRuNumber(stats.outcome.overall.mean, 2)} ${experiment.dependentMetric.unit || ''}`.trim()
                : 'замеров пока нет';
              return (
                <button
                  key={experiment.id}
                  type="button"
                  onClick={() => onOpenExperiment(experiment.id)}
                  className="text-left p-3.5 rounded-2xl bg-[#0e141b] border border-slate-800 hover:border-cyan-500/40 transition space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{experiment.title}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {formatShortDate(experiment.startDate)} — {formatShortDate(experiment.endDate, true)}
                        {' · '}
                        {stats.durationDays} дн
                        {inPeriod && !loggedToday ? (
                          <span className="text-amber-300/90"> · сегодня отметки ещё нет</span>
                        ) : null}
                      </div>
                    </div>
                    <LabBadge tone={STATUS_TONES[experiment.status]}>
                      {EXPERIMENT_STATUS_LABELS[experiment.status]}
                    </LabBadge>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <LabBadge tone={experiment.reminders?.enabled === false ? 'slate' : 'cyan'}>
                      <Bell className="w-2.5 h-2.5" />
                      {formatExperimentReminders(experiment)}
                    </LabBadge>
                    {acknowledgedLabels.map((label) => (
                      <LabBadge key={label} tone="amber">
                        <ShieldAlert className="w-2.5 h-2.5" />
                        {label}
                      </LabBadge>
                    ))}
                    {experiment.bundleTitle && (
                      <LabBadge tone="slate">Пакет: {experiment.bundleTitle}</LabBadge>
                    )}
                    {(experiment.seriesTitle || experiment.attemptNumber) && (
                      <LabBadge tone="violet">
                        {experiment.seriesTitle || 'Серия'}
                        {experiment.attemptNumber ? ` · попытка ${experiment.attemptNumber}` : ''}
                      </LabBadge>
                    )}
                    {experiment.linkedCycleId && (
                      <LabBadge tone="emerald">Цикл: {experiment.linkedCycleId}</LabBadge>
                    )}
                    {stats.confounders.days > 0 && (
                      <LabBadge tone="amber">исказители: {stats.confounders.days} дн.</LabBadge>
                    )}
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                      <span>
                        Пройдено {stats.elapsedDays} из {stats.durationDays} дн
                      </span>
                      <span>{percent}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                    <div className="p-2 rounded-lg bg-slate-950/60 border border-slate-800">
                      <div className="text-slate-500">Результат</div>
                      <div className="text-slate-200 font-bold truncate">
                        {stats.outcome.n > 0 ? outcomeText : 'нет данных'}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-950/60 border border-slate-800">
                      <div className="text-slate-500">Замеров</div>
                      <div className="text-slate-200 font-bold">
                        {stats.outcome.n} / {stats.elapsedDays} дн
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-950/60 border border-slate-800">
                      <div className="text-slate-500">Протокол</div>
                      <div className="text-slate-200 font-bold">
                        {stats.adherencePercent === null ? '—' : `${formatRuNumber(stats.adherencePercent, 0)}%`}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Компактная карточка гайда */}
      <section
        data-lab-guide-card
        className="p-3 rounded-2xl bg-gradient-to-r from-indigo-950/30 via-slate-900 to-cyan-950/20 border border-indigo-500/25 flex flex-wrap items-center justify-between gap-2.5"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300 shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              Как это работает
              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/25">
                гайд
              </span>
            </div>
            <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed max-w-xl">
              Дизайны, база дней, сроки под разные вмешательства (креатину нужно 6–8 недель, сну — 3–4
              недели пар) и честное чтение выводов. Подсказки «?» в мастере дают то же у каждого поля.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onGoTab('guide')}
          className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-slate-800 text-cyan-200 border border-slate-700 hover:border-cyan-500/50 hover:bg-slate-700 transition flex items-center gap-1.5 shrink-0"
        >
          <HelpCircle className="w-3.5 h-3.5" />
          Открыть гид
        </button>
      </section>

      {/* Быстрые переходы */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => onGoTab('experiments')}
          className="text-left p-3 rounded-2xl bg-[#0e141b] border border-slate-800 hover:border-cyan-500/40 transition flex items-start gap-2.5"
        >
          <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
            <FlaskConical className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white">Исследования</div>
            <div className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
              {experiments.length
                ? `${experiments.length} исследований · шаблоны, статусы, экспорт`
                : 'Создайте N=1 исследование или начните с шаблона'}
            </div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => onGoTab('metrics')}
          className="text-left p-3 rounded-2xl bg-[#0e141b] border border-slate-800 hover:border-emerald-500/40 transition flex items-start gap-2.5"
        >
          <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300 shrink-0">
            <Sliders className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white">Свои показатели</div>
            <div className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
              {customMetrics.length
                ? `${customMetrics.length} показателей · ${totalValues} значений`
                : 'Боль в плече, стресс, кофеин — любые свои метрики'}
            </div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => onGoTab('links')}
          className="text-left p-3 rounded-2xl bg-[#0e141b] border border-slate-800 hover:border-violet-500/40 transition flex items-start gap-2.5"
        >
          <div className="w-8 h-8 rounded-xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-300 shrink-0">
            <LineChartIcon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white">Связи</div>
            <div className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
              Корреляции по общим датам и факторы исследований — честно, без выводов о причинности
            </div>
          </div>
        </button>
      </section>

      {/* Синхронизация */}
      <section className="p-3 rounded-2xl bg-slate-900/50 border border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px]">
          {sync.cloud ? (
            <Wifi className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <WifiOff className="w-3.5 h-3.5 text-amber-400" />
          )}
          <LabBadge tone={syncInfo.tone}>{syncInfo.text}</LabBadge>
          <span className="text-[10px] text-slate-500">
            {sync.cloud
              ? 'Данные хранятся в облаке, копия на устройстве — кэш.'
              : 'Облако недоступно — записи сохраняются на устройстве и догрузятся позже.'}
          </span>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={sync.loading}
          className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 transition flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${sync.loading ? 'animate-spin' : ''}`} />
          Обновить
        </button>
      </section>
      {sync.error && (
        <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
          {sync.error}
        </p>
      )}
    </div>
  );
};
