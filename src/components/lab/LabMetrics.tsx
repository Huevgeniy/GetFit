/**
 * «Показатели»: каталог своих метрик, значения по дням, графики и связь
 * с «Прогрессом» (свои метрики тела). Свои показатели живут отдельно от
 * «Тела»; в «Прогресс» метрика попадает только по явной кнопке.
 */
import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  LineChart as LineChartIcon,
  Plus,
  Sliders,
  Trash2,
} from 'lucide-react';
import type { CustomMetric, ProgressOpenTarget, UserProfile } from '../../types';
import {
  METRIC_CATEGORY_LABELS,
  coerceCustomMetricValue,
  trackingTypeOf,
} from '../../lib/labModel';
import {
  addBodyCustomMetric,
  BODY_CUSTOM_PREFIX,
  setBodyCustomMetricValue,
} from '../../lib/bodyProgress';
import { normalizeBodyProfile } from '../../lib/bodyModel';
import { localDayKey } from '../../lib/date';
import {
  LabBadge,
  LabLineChart,
  LabModal,
  formatCustomValue,
  formatLongDate,
  formatShortDate,
  type LabChartPoint,
} from './labUi';

export interface LabMetricsProps {
  user: UserProfile;
  customMetrics: CustomMetric[];
  onUpdateUser?: (updated: Partial<UserProfile>) => void;
  onCreateMetric: (raw: Partial<CustomMetric>) => Promise<CustomMetric | null>;
  onUpsertMetric: (raw: Partial<CustomMetric> | CustomMetric) => Promise<CustomMetric | null>;
  onDeleteMetric: (id: string) => Promise<boolean>;
  onRecordMetricValue: (
    metricId: string,
    date: string,
    value: number | boolean | string,
    notes?: string,
  ) => Promise<CustomMetric | null>;
  onDeleteMetricValue: (metricId: string, date: string) => Promise<CustomMetric | null>;
  onOpenProgress?: (target?: Omit<ProgressOpenTarget, 'nonce'>) => void;
  onNotify?: (text: string, tone?: 'ok' | 'error' | 'info') => void;
}

const inputCls =
  'w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500';
const labelCls = 'text-[10px] uppercase font-bold text-slate-400 block mb-1';

const CREATE_CATEGORIES = [
  'physical',
  'recovery',
  'supplement',
  'nutrition',
  'lifestyle',
  'mental',
  'performance',
];

function categoryLabel(category?: string): string {
  if (!category) return 'Без категории';
  return METRIC_CATEGORY_LABELS[category] || category;
}

function trackingLabel(metric: CustomMetric): string {
  const type = trackingTypeOf(metric);
  if (type === 'boolean') return 'Да / нет';
  if (type === 'scale_1_10') return 'Шкала 1–10';
  return 'Число';
}

function isNumericMetric(metric: CustomMetric): boolean {
  return trackingTypeOf(metric) !== 'boolean';
}

function numericPoints(metric: CustomMetric): LabChartPoint[] {
  const points: LabChartPoint[] = [];
  for (const [date, entry] of Object.entries(metric.values || {})) {
    if (entry && typeof entry.value === 'number' && Number.isFinite(entry.value)) {
      points.push({ date, value: entry.value });
    }
  }
  return points.sort((a, b) => a.date.localeCompare(b.date));
}

function valueEntries(metric: CustomMetric) {
  return Object.values(metric.values || {})
    .filter((entry) => entry && typeof entry.date === 'string')
    .sort((a, b) => b.date.localeCompare(a.date));
}

function findLinkedBodyMetric(user: UserProfile, metricName: string) {
  const profile = normalizeBodyProfile(user.bodyProfile);
  const linked = (profile.customMetrics || []).find(
    (item) => item.name.trim().toLowerCase() === metricName.trim().toLowerCase(),
  );
  return { profile, linked };
}

export const LabMetrics: React.FC<LabMetricsProps> = ({
  user,
  customMetrics,
  onUpdateUser,
  onCreateMetric,
  onUpsertMetric,
  onDeleteMetric,
  onRecordMetricValue,
  onDeleteMetricValue,
  onOpenProgress,
  onNotify,
}) => {
  const [showNewMetricModal, setShowNewMetricModal] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Форма нового показателя
  const [metricName, setMetricName] = useState('');
  const [metricCategory, setMetricCategory] = useState('physical');
  const [metricTracking, setMetricTracking] = useState<'number' | 'scale_1_10' | 'boolean'>('number');
  const [metricUnit, setMetricUnit] = useState('');
  const [metricDescription, setMetricDescription] = useState('');
  const [metricLowerBetter, setMetricLowerBetter] = useState(false);
  const [metricAlsoInProgress, setMetricAlsoInProgress] = useState(false);
  const [metricError, setMetricError] = useState('');
  const [creating, setCreating] = useState(false);

  // Форма значения (на выбранный показатель)
  const [valueDate, setValueDate] = useState(localDayKey());
  const [valueRaw, setValueRaw] = useState('');
  const [valueNotes, setValueNotes] = useState('');
  const [valueError, setValueError] = useState('');
  const [savingValue, setSavingValue] = useState(false);

  const today = localDayKey();
  const numericCount = useMemo(
    () => customMetrics.filter((metric) => isNumericMetric(metric)).length,
    [customMetrics],
  );
  const totalValues = useMemo(
    () => customMetrics.reduce((sum, metric) => sum + Object.keys(metric.values || {}).length, 0),
    [customMetrics],
  );

  const resetNewMetricForm = () => {
    setMetricName('');
    setMetricCategory('physical');
    setMetricTracking('number');
    setMetricUnit('');
    setMetricDescription('');
    setMetricLowerBetter(false);
    setMetricAlsoInProgress(false);
    setMetricError('');
  };

  const openNewMetricModal = () => {
    resetNewMetricForm();
    setShowNewMetricModal(true);
  };

  const resetValueForm = () => {
    setValueDate(localDayKey());
    setValueRaw('');
    setValueNotes('');
    setValueError('');
  };

  const syncMetricToBody = (
    metric: { name: string; unit: string; isLowerBetter?: boolean },
    values: Record<string, { date: string; value: number; notes?: string }>,
    options: { setFlag?: boolean } = {},
  ): boolean => {
    if (!onUpdateUser) return false;
    const normalized = normalizeBodyProfile(user.bodyProfile);
    let profile = normalized;
    let bodyMetricId = (profile.customMetrics || []).find(
      (item) => item.name.trim().toLowerCase() === metric.name.trim().toLowerCase(),
    )?.id;
    if (!bodyMetricId) {
      const result = addBodyCustomMetric(profile, {
        name: metric.name,
        unit: metric.unit,
        isLowerBetter: metric.isLowerBetter,
      });
      profile = result.profile;
      bodyMetricId = result.metric?.id;
    }
    if (!bodyMetricId) return false;
    for (const date of Object.keys(values).sort()) {
      const value = values[date]?.value;
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      profile = setBodyCustomMetricValue(profile, bodyMetricId, {
        date,
        value,
        note: values[date]?.notes,
      });
    }
    onUpdateUser({ bodyProfile: profile });
    if (options.setFlag) {
      // Флаг alsoInBodyProgress выставляется вызывающей стороной через onUpsertMetric.
      return true;
    }
    return true;
  };

  const handleCreateMetric = async (event: React.FormEvent) => {
    event.preventDefault();
    if (creating) return;
    const name = metricName.trim();
    if (!name) {
      setMetricError('Введите название показателя.');
      return;
    }
    if (customMetrics.some((metric) => metric.name.trim().toLowerCase() === name.toLowerCase())) {
      setMetricError('Такой показатель уже есть.');
      return;
    }
    const trackingType = metricTracking;
    const unit =
      trackingType === 'boolean'
        ? 'да/нет'
        : metricUnit.trim() || (trackingType === 'scale_1_10' ? 'баллы (1–10)' : 'ед.');
    setCreating(true);
    setMetricError('');
    try {
      const created = await onCreateMetric({
        name,
        category: metricCategory,
        trackingType,
        unit,
        description: metricDescription.trim() || undefined,
        isLowerBetter: trackingType === 'boolean' ? false : metricLowerBetter,
        alsoInBodyProgress: trackingType !== 'boolean' && metricAlsoInProgress,
      });
      if (!created) {
        setMetricError('Не удалось сохранить показатель. Попробуйте ещё раз.');
        setCreating(false);
        return;
      }
      if (metricAlsoInProgress && trackingType !== 'boolean' && onUpdateUser) {
        const synced = syncMetricToBody(
          { name: created.name, unit: created.unit, isLowerBetter: created.isLowerBetter },
          {},
        );
        if (synced) {
          const linked = findLinkedBodyMetric(user, created.name).linked;
          if (linked) {
            await onUpsertMetric({ ...created, alsoInBodyProgress: true });
          }
          onNotify?.(
            linked
              ? `Показатель «${created.name}» создан и добавлен в «Прогресс → Своё тело».`
              : `Показатель «${created.name}» создан.`,
            'ok',
          );
        } else {
          onNotify?.(`Показатель «${created.name}» создан.`, 'ok');
        }
      } else {
        onNotify?.(`Показатель «${created.name}» создан.`, 'ok');
      }
      setShowNewMetricModal(false);
      setExpandedId(created.id);
      resetValueForm();
      resetNewMetricForm();
    } catch (err: any) {
      setMetricError(err?.message || 'Не удалось сохранить показатель.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteMetric = async (metric: CustomMetric) => {
    const count = Object.keys(metric.values || {}).length;
    const ok = window.confirm(
      `Удалить показатель «${metric.name}»${count ? ` и все его значения (${count})` : ''}? Это действие нельзя отменить.`,
    );
    if (!ok) return;
    const deleted = await onDeleteMetric(metric.id);
    if (deleted) {
      if (expandedId === metric.id) setExpandedId(null);
      onNotify?.(`Показатель «${metric.name}» удалён.`, 'info');
    } else {
      onNotify?.('Не удалось удалить показатель.', 'error');
    }
  };

  const handleLinkToProgress = async (metric: CustomMetric) => {
    if (!onUpdateUser) {
      onNotify?.('Профиль недоступен для синхронизации с «Прогрессом».', 'error');
      return;
    }
    if (!isNumericMetric(metric)) {
      onNotify?.('В «Прогресс → Своё тело» можно добавить только числовой показатель.', 'info');
      return;
    }
    const numericValues: Record<string, { date: string; value: number; notes?: string }> = {};
    for (const [date, entry] of Object.entries(metric.values || {})) {
      if (entry && typeof entry.value === 'number' && Number.isFinite(entry.value)) {
        numericValues[date] = { date, value: entry.value, notes: entry.notes };
      }
    }
    const before = findLinkedBodyMetric(user, metric.name).linked;
    const synced = syncMetricToBody(
      { name: metric.name, unit: metric.unit, isLowerBetter: metric.isLowerBetter },
      numericValues,
    );
    if (!synced) {
      onNotify?.('Не удалось добавить показатель в «Прогресс».', 'error');
      return;
    }
    const upserted = await onUpsertMetric({ ...metric, alsoInBodyProgress: true });
    if (!upserted) {
      onNotify?.('Не удалось обновить показатель.', 'error');
      return;
    }
    onNotify?.(
      before
        ? `Показатель «${metric.name}» уже был в «Прогрессе» — значения синхронизированы.`
        : `Показатель «${metric.name}» добавлен в «Прогресс → Своё тело» (${Object.keys(numericValues).length} знач.).`,
      'ok',
    );
  };

  const handleRecordValue = async (event: React.FormEvent, metric: CustomMetric) => {
    event.preventDefault();
    if (savingValue) return;
    const trackingType = trackingTypeOf(metric);
    if (valueRaw.trim() === '') {
      setValueError('Введите значение.');
      return;
    }
    const coerced = coerceCustomMetricValue(trackingType, valueRaw);
    if (coerced === null) {
      setValueError(trackingType === 'boolean' ? 'Выберите «Да» или «Нет».' : 'Введите корректное число.');
      return;
    }
    const date = /^\d{4}-\d{2}-\d{2}$/.test(valueDate) ? valueDate : localDayKey();
    setSavingValue(true);
    setValueError('');
    try {
      const saved = await onRecordMetricValue(metric.id, date, coerced, valueNotes.trim() || undefined);
      if (!saved) {
        setValueError('Не удалось сохранить значение.');
        setSavingValue(false);
        return;
      }
      if (metric.alsoInBodyProgress && typeof coerced === 'number' && onUpdateUser) {
        const linked = findLinkedBodyMetric(user, metric.name).linked;
        if (linked) {
          const profile = normalizeBodyProfile(user.bodyProfile);
          const nextProfile = setBodyCustomMetricValue(profile, linked.id, {
            date,
            value: coerced,
            note: valueNotes.trim() || undefined,
          });
          onUpdateUser({ bodyProfile: nextProfile });
        }
      }
      setValueRaw('');
      setValueNotes('');
      onNotify?.(`Значение «${metric.name}» за ${formatShortDate(date, true)} сохранено.`, 'ok');
    } catch (err: any) {
      setValueError(err?.message || 'Не удалось сохранить значение.');
    } finally {
      setSavingValue(false);
    }
  };

  const handleDeleteValue = async (metric: CustomMetric, date: string) => {
    const ok = window.confirm(
      `Удалить значение «${metric.name}» за ${formatLongDate(date)}? Это действие нельзя отменить.`,
    );
    if (!ok) return;
    const saved = await onDeleteMetricValue(metric.id, date);
    if (!saved) {
      onNotify?.('Не удалось удалить значение.', 'error');
      return;
    }
    if (metric.alsoInBodyProgress && onUpdateUser) {
      const linked = findLinkedBodyMetric(user, metric.name).linked;
      if (linked) {
        const profile = normalizeBodyProfile(user.bodyProfile);
        const nextProfile = {
          ...profile,
          customMetrics: (profile.customMetrics || []).map((item) =>
            item.id === linked.id
              ? { ...item, values: (item.values || []).filter((point) => point.date !== date) }
              : item,
          ),
        };
        onUpdateUser({ bodyProfile: nextProfile });
      }
    }
    onNotify?.(`Значение за ${formatShortDate(date, true)} удалено.`, 'info');
  };

  return (
    <div id="tour-lab-metrics" className="space-y-4">
      <div className="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
            <Sliders className="w-4 h-4 text-emerald-400" />
            Свои показатели
          </h3>
          <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
            Любые факторы и метрики: боль в плече, кофеин, стресс, настроение, время реакции.
            Живут отдельно от «Тела». Числовой показатель можно кнопкой продублировать в «Прогресс → Своё тело».
          </p>
          <p className="text-[10px] text-slate-500 mt-1">
            Показателей: {customMetrics.length} · значений: {totalValues} · числовых: {numericCount}
          </p>
        </div>
        <button
          type="button"
          onClick={openNewMetricModal}
          className="shrink-0 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          Добавить показатель
        </button>
      </div>

      {customMetrics.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-700 bg-[#0e141b] p-6 text-center space-y-2">
          <Sliders className="w-7 h-7 text-slate-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-300">Пока нет своих показателей</p>
          <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
            Создайте первый — например, «Боль в плече» по шкале 1–10, «Кофеин принят» да/нет
            или «Время реакции» в миллисекундах. Затем записывайте значения по дням.
          </p>
          <button
            type="button"
            onClick={openNewMetricModal}
            className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            Создать показатель
          </button>
        </div>
      )}

      <div className="space-y-3">
        {customMetrics.map((metric) => {
          const tracking = trackingTypeOf(metric);
          const entries = valueEntries(metric);
          const latest = entries[0];
          const points = isNumericMetric(metric) ? numericPoints(metric) : [];
          const expanded = expandedId === metric.id;
          const { linked } = findLinkedBodyMetric(user, metric.name);
          const canLink = isNumericMetric(metric);
          const bodyMetricKey = linked ? `${BODY_CUSTOM_PREFIX}${linked.id}` : null;

          return (
            <div
              key={metric.id}
              className="rounded-2xl bg-[#0e141b] border border-slate-800 overflow-hidden"
            >
              <div className="p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedId(expanded ? null : metric.id);
                      resetValueForm();
                    }}
                    className="text-left min-w-0 flex-1"
                    aria-expanded={expanded}
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-white">{metric.name}</span>
                      <LabBadge tone="emerald">{trackingLabel(metric)}</LabBadge>
                      {metric.unit && <span className="text-[10px] text-slate-400">{metric.unit}</span>}
                      {metric.alsoInBodyProgress && (
                        <LabBadge tone="cyan">в «Прогрессе»</LabBadge>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-1">
                      {categoryLabel(metric.category)} · значений: {entries.length}
                      {latest
                        ? ` · последнее: ${formatCustomValue(latest.value)} (${formatShortDate(latest.date, true)})`
                        : ' · значений пока нет'}
                      {metric.description ? ` · ${metric.description}` : ''}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteMetric(metric)}
                    aria-label={`Удалить показатель «${metric.name}»`}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800 shrink-0"
                    title="Удалить показатель"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {points.length >= 2 && !expanded && (
                  <div className="opacity-90">
                    <LabLineChart
                      points={points}
                      ariaLabel={`График показателя «${metric.name}»`}
                      unit={metric.unit}
                      height={86}
                    />
                  </div>
                )}

                {tracking === 'boolean' && entries.length > 0 && !expanded && (
                  <div className="text-[10px] text-slate-400">
                    Да: {entries.filter((entry) => entry.value === true).length} · Нет:{' '}
                    {entries.filter((entry) => entry.value === false).length}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedId(expanded ? null : metric.id);
                      resetValueForm();
                    }}
                    className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 transition flex items-center gap-1"
                  >
                    {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    {expanded ? 'Свернуть' : 'Значения и график'}
                  </button>

                  {canLink && onOpenProgress && bodyMetricKey && (
                    <button
                      type="button"
                      onClick={() => onOpenProgress({ bodyMetricKey })}
                      className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25 transition flex items-center gap-1"
                    >
                      <ArrowUpRight className="w-3 h-3" />
                      Открыть в «Прогрессе»
                    </button>
                  )}
                  {canLink && !bodyMetricKey && (
                    <button
                      type="button"
                      onClick={() => void handleLinkToProgress(metric)}
                      disabled={!onUpdateUser}
                      className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 transition flex items-center gap-1 disabled:opacity-50"
                    >
                      <ArrowUpRight className="w-3 h-3" />
                      Добавить также в «Прогресс»
                    </button>
                  )}
                  {!canLink && (
                    <span className="text-[10px] text-slate-500">
                      Да/нет нельзя перенести в «Тело» — только наблюдение и связи здесь.
                    </span>
                  )}
                  {metric.alsoInBodyProgress && canLink && !bodyMetricKey && (
                    <span className="text-[10px] text-amber-300/80">
                      Метрика не найдена в «Теле» — нажмите «Добавить», чтобы восстановить.
                    </span>
                  )}
                </div>
              </div>

              {expanded && (
                <div className="border-t border-slate-800 bg-slate-950/40 p-3.5 space-y-3.5">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                        <LineChartIcon className="w-3.5 h-3.5 text-emerald-400" />
                        Динамика
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {entries.length} {entries.length === 1 ? 'значение' : 'значений'}
                      </span>
                    </div>
                    {isNumericMetric(metric) ? (
                      <LabLineChart
                        points={points}
                        ariaLabel={`График показателя «${metric.name}»`}
                        unit={metric.unit}
                        height={150}
                        emptyText="Значений пока нет — добавьте первое ниже."
                      />
                    ) : entries.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {entries
                          .slice()
                          .reverse()
                          .map((entry) => (
                            <span
                              key={entry.date}
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold border ${
                                entry.value === true
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                  : 'bg-slate-800 text-slate-300 border-slate-700'
                              }`}
                            >
                              {formatShortDate(entry.date)}: {formatCustomValue(entry.value)}
                            </span>
                          ))}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 p-4 text-center text-[11px] text-slate-400">
                        Значений пока нет — добавьте первое ниже.
                      </div>
                    )}
                  </div>

                  <form
                    onSubmit={(event) => void handleRecordValue(event, metric)}
                    className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 space-y-2"
                  >
                    <div className="text-[10px] uppercase font-bold text-slate-400">
                      Записать значение
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={labelCls} htmlFor={`lab-metric-date-${metric.id}`}>Дата</label>
                        <input
                          id={`lab-metric-date-${metric.id}`}
                          type="date"
                          value={valueDate}
                          max={today}
                          onChange={(event) => setValueDate(event.target.value)}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls} htmlFor={`lab-metric-value-${metric.id}`}>
                          Значение{metric.unit ? ` (${metric.unit})` : ''}
                        </label>
                        {tracking === 'boolean' ? (
                          <select
                            id={`lab-metric-value-${metric.id}`}
                            value={valueRaw}
                            onChange={(event) => {
                              setValueRaw(event.target.value);
                              setValueError('');
                            }}
                            className={inputCls}
                          >
                            <option value="">—</option>
                            <option value="true">Да</option>
                            <option value="false">Нет</option>
                          </select>
                        ) : (
                          <input
                            id={`lab-metric-value-${metric.id}`}
                            type="number"
                            inputMode="decimal"
                            step="any"
                            value={valueRaw}
                            onChange={(event) => {
                              setValueRaw(event.target.value);
                              setValueError('');
                            }}
                            placeholder={tracking === 'scale_1_10' ? '1–10' : 'например, 7'}
                            className={inputCls}
                          />
                        )}
                      </div>
                    </div>
                    <div>
                      <label className={labelCls} htmlFor={`lab-metric-notes-${metric.id}`}>
                        Заметка (необязательно)
                      </label>
                      <input
                        id={`lab-metric-notes-${metric.id}`}
                        type="text"
                        value={valueNotes}
                        onChange={(event) => setValueNotes(event.target.value)}
                        placeholder="Контекст, условия замера…"
                        maxLength={200}
                        className={inputCls}
                      />
                    </div>
                    {valueError && <p className="text-[10px] text-rose-400">{valueError}</p>}
                    <button
                      type="submit"
                      disabled={savingValue}
                      className="w-full py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 transition flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {savingValue ? 'Сохраняем…' : 'Сохранить значение'}
                    </button>
                  </form>

                  {entries.length > 0 && (
                    <div>
                      <div className="text-[10px] uppercase font-bold text-slate-400 mb-1.5">
                        Все значения
                      </div>
                      <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                        {entries.map((entry) => (
                          <div
                            key={entry.date}
                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-slate-900/70 border border-slate-800"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white">
                                {formatCustomValue(entry.value)}
                                {metric.unit && typeof entry.value === 'number' && (
                                  <span className="text-slate-400 font-normal"> {metric.unit}</span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {formatLongDate(entry.date)}
                                {entry.notes ? ` · ${entry.notes}` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDeleteValue(metric, entry.date)}
                              aria-label={`Удалить значение «${metric.name}» за ${entry.date}`}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800 shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {showNewMetricModal && (
        <LabModal
          title="Новый показатель"
          subtitle="Что будем отслеживать и сравнивать с тренировками и самочувствием?"
          icon={<Sliders className="w-4 h-4 text-emerald-400" />}
          onClose={() => {
            setShowNewMetricModal(false);
            setMetricError('');
          }}
        >
          <form onSubmit={handleCreateMetric} className="space-y-3.5">
            <div>
              <label className={labelCls} htmlFor="lab-new-metric-name">Название</label>
              <input
                id="lab-new-metric-name"
                type="text"
                value={metricName}
                onChange={(event) => {
                  setMetricName(event.target.value);
                  setMetricError('');
                }}
                placeholder="Например: боль в плече, кофеин, стресс"
                maxLength={80}
                className={inputCls}
                autoFocus
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls} htmlFor="lab-new-metric-category">Категория</label>
                <select
                  id="lab-new-metric-category"
                  value={metricCategory}
                  onChange={(event) => setMetricCategory(event.target.value)}
                  className={inputCls}
                >
                  {CREATE_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {METRIC_CATEGORY_LABELS[category] || category}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls} htmlFor="lab-new-metric-unit">Единица измерения</label>
                <input
                  id="lab-new-metric-unit"
                  type="text"
                  value={metricTracking === 'boolean' ? 'да/нет' : metricUnit}
                  onChange={(event) => setMetricUnit(event.target.value)}
                  disabled={metricTracking === 'boolean'}
                  placeholder={metricTracking === 'scale_1_10' ? 'баллы (1–10)' : 'мг, часы, кг'}
                  maxLength={24}
                  className={`${inputCls} disabled:opacity-60`}
                />
              </div>
            </div>

            <div>
              <div className={labelCls}>Как записывать</div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'number', label: 'Число' },
                  { id: 'scale_1_10', label: 'Шкала 1–10' },
                  { id: 'boolean', label: 'Да / нет' },
                ].map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => {
                      const next = option.id as 'number' | 'scale_1_10' | 'boolean';
                      setMetricTracking(next);
                      if (next === 'boolean') setMetricUnit('да/нет');
                      else if (metricUnit === 'да/нет') setMetricUnit('');
                    }}
                    className={`px-2 py-2 rounded-lg text-[11px] font-semibold transition ${
                      metricTracking === option.id
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-900 text-slate-400 border border-slate-700'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className={labelCls} htmlFor="lab-new-metric-desc">Описание (необязательно)</label>
              <input
                id="lab-new-metric-desc"
                type="text"
                value={metricDescription}
                onChange={(event) => setMetricDescription(event.target.value)}
                placeholder="Как и когда вы это оцениваете"
                maxLength={300}
                className={inputCls}
              />
            </div>

            {metricTracking !== 'boolean' && (
              <div className="space-y-2 p-3 rounded-xl bg-slate-900/60 border border-slate-800">
                <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={metricLowerBetter}
                    onChange={(event) => setMetricLowerBetter(event.target.checked)}
                    className="accent-emerald-500"
                  />
                  Меньше — лучше (боль, время, пульс покоя)
                </label>
                <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={metricAlsoInProgress}
                    onChange={(event) => setMetricAlsoInProgress(event.target.checked)}
                    className="accent-emerald-500"
                  />
                  Добавить также в «Прогресс → Своё тело»
                </label>
                {metricAlsoInProgress && (
                  <p className="text-[10px] text-slate-500">
                    Метрика появится в разделе «Тело» отдельной строкой. Её можно будет удалить там или отвязать.
                  </p>
                )}
              </div>
            )}

            {metricError && <p className="text-[11px] text-rose-400 font-semibold">{metricError}</p>}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowNewMetricModal(false)}
                className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 transition"
              >
                {creating ? 'Сохраняем…' : 'Добавить показатель'}
              </button>
            </div>
          </form>
        </LabModal>
      )}
    </div>
  );
};
