/**
 * Оценка последствий изменения исследования.
 *
 * Приложение само решает, насколько правка существенна с учётом уже
 * внесённых данных: косметика сохраняется сразу, совместимые правки —
 * с отметкой в истории протокола, существенные — с выбором «продолжить /
 * перезапустить с сохранением данных / отменить».
 */
import type { Experiment, ExperimentMetric } from '../types';
import {
  addDaysToKey,
  addProtocolChangeNote,
  daysBetweenKeys,
  newLabId,
  normalizeExperiment,
} from './labModel';

export type LabChangeLevel = 'cosmetic' | 'compatible' | 'significant';

export interface LabChangeItem {
  field: string;
  label: string;
  before: string;
  after: string;
  level: LabChangeLevel;
  reason: string;
}

export type LabChangeOptionId = 'continue' | 'restart' | 'cancel';

export interface LabChangeOption {
  id: LabChangeOptionId;
  label: string;
  description: string;
}

export interface LabChangeAssessment {
  level: LabChangeLevel;
  levelLabel: string;
  items: LabChangeItem[];
  dataDays: number;
  hadLogs: boolean;
  summary: string;
  options: LabChangeOption[];
}

const LEVEL_LABELS: Record<LabChangeLevel, string> = {
  cosmetic: 'Косметическое изменение',
  compatible: 'Совместимое изменение',
  significant: 'Существенное изменение',
};

const MAX_LEVEL: Record<LabChangeLevel, number> = { cosmetic: 0, compatible: 1, significant: 2 };

function maxLevel(levels: LabChangeLevel[]): LabChangeLevel {
  return levels.reduce<LabChangeLevel>(
    (acc, level) => (MAX_LEVEL[level] > MAX_LEVEL[acc] ? level : acc),
    'cosmetic',
  );
}

function metricSignature(metric: ExperimentMetric | undefined | null): string {
  if (!metric) return '';
  const source = metric.source;
  const sourcePart =
    source && source.kind === 'app'
      ? `app:${source.sourceId || ''}:${source.exercise || ''}:${source.variantId || ''}:${source.bodyKey || ''}:${source.customMetricId || ''}:${source.labMetricId || ''}`
      : 'manual';
  return [
    metric.name.trim().toLowerCase(),
    metric.unit.trim().toLowerCase(),
    metric.valueType || 'number',
    metric.type || '',
    sourcePart,
  ].join('|');
}

function listText(metrics: ExperimentMetric[] | undefined): string {
  return (metrics || []).map((metric) => metric.name).filter(Boolean).join(', ') || 'нет';
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function metricsChanged(before: ExperimentMetric[], after: ExperimentMetric[]): boolean {
  return !sameList(before.map(metricSignature), after.map(metricSignature));
}

function remindersText(experiment: Experiment): string {
  const reminders = experiment.reminders;
  if (!reminders) return 'по умолчанию';
  const time = reminders.time || '20:00';
  if (!reminders.enabled) return 'выключены';
  if (reminders.schedule === 'weekdays' && reminders.weekdays?.length) {
    return `${time}, дни недели: ${reminders.weekdays.join(', ')}`;
  }
  if (reminders.schedule === 'interval') {
    return `${time}, раз в ${reminders.intervalDays || 2} дн.`;
  }
  return `${time}, ежедневно`;
}

function logsCount(experiment: Experiment): number {
  return Object.keys(experiment.dailyLogs || {}).length;
}

/**
 * Сравнивает два состояния исследования и объясняет последствия простыми словами.
 */
export function assessExperimentChange(before: Experiment, after: Experiment): LabChangeAssessment {
  const items: LabChangeItem[] = [];
  const dataDays = logsCount(before);
  const hadLogs = dataDays > 0;

  const add = (
    field: string,
    label: string,
    oldValue: string,
    newValue: string,
    level: LabChangeLevel,
    reason: string,
  ) => {
    if (oldValue === newValue) return;
    items.push({ field, label, before: oldValue, after: newValue, level, reason });
  };

  add('title', 'Название', before.title, after.title, 'cosmetic', 'Не влияет на расчёты и данные.');
  add('hypothesis', 'Гипотеза', before.hypothesis || '—', after.hypothesis || '—', 'cosmetic', 'Только описание.');
  add(
    'expectedEffect',
    'Ожидаемый эффект',
    before.expectedEffect || '—',
    after.expectedEffect || '—',
    'cosmetic',
    'Только описание.',
  );
  add(
    'tags',
    'Теги',
    (before.tags || []).join(', ') || '—',
    (after.tags || []).join(', ') || '—',
    'cosmetic',
    'Только организация списка.',
  );
  add('notes', 'Заметки', before.notes || '—', after.notes || '—', 'cosmetic', 'Только текст.');
  add('reminders', 'Напоминания', remindersText(before), remindersText(after), 'cosmetic', 'Не меняет данные.');

  // Дополнительные результаты.
  if (metricsChanged(before.additionalMetrics || [], after.additionalMetrics || [])) {
    items.push({
      field: 'additionalMetrics',
      label: 'Дополнительные результаты',
      before: listText(before.additionalMetrics),
      after: listText(after.additionalMetrics),
      level: 'compatible',
      reason: hadLogs
        ? 'Старые значения дополнительных результатов сохранятся; новые поля начнут заполняться с текущей даты.'
        : 'Результаты можно добавить до старта.',
    });
  }
  if ((before.comparisonDays || 0) !== (after.comparisonDays || 0)) {
    items.push({
      field: 'comparisonDays',
      label: 'Период сравнения до старта',
      before: before.comparisonDays ? `${before.comparisonDays} дн.` : 'не задан',
      after: after.comparisonDays ? `${after.comparisonDays} дн.` : 'не задан',
      level: 'compatible',
      reason: 'Меняет только то, с каким окном сравнивается текущий период; замеры не трогает.',
    });
  }

  // Факторы: добавление/удаление/цели.
  if (metricsChanged(before.independentMetrics || [], after.independentMetrics || [])) {
    const beforeIds = new Set((before.independentMetrics || []).map(metricSignature));
    const afterIds = new Set((after.independentMetrics || []).map(metricSignature));
    const added = (after.independentMetrics || []).filter((metric) => !beforeIds.has(metricSignature(metric)));
    const removed = (before.independentMetrics || []).filter((metric) => !afterIds.has(metricSignature(metric)));
    const parts: string[] = [];
    if (added.length) parts.push(`добавлены: ${added.map((metric) => metric.name).join(', ')}`);
    if (removed.length) parts.push(`убраны: ${removed.map((metric) => metric.name).join(', ')}`);
    items.push({
      field: 'factors',
      label: 'Факторы',
      before: listText(before.independentMetrics),
      after: listText(after.independentMetrics),
      level: 'compatible',
      reason: `${parts.join('; ') || 'изменены параметры факторов'}. Внесённые замеры сохранятся, но в анализе появится отметка о смене протокола.`,
    });
  } else if (hadLogs) {
    const beforeTargets = (before.independentMetrics || []).map(
      (metric) => `${metric.id || metric.name}:${String(metric.targetValue ?? '')}:${String(metric.targetPerKg ?? '')}:${metric.lowerBetter ? 1 : 0}:${metric.required ? 1 : 0}`,
    );
    const afterTargets = (after.independentMetrics || []).map(
      (metric) => `${metric.id || metric.name}:${String(metric.targetValue ?? '')}:${String(metric.targetPerKg ?? '')}:${metric.lowerBetter ? 1 : 0}:${metric.required ? 1 : 0}`,
    );
    if (!sameList(beforeTargets, afterTargets)) {
      items.push({
        field: 'factorTargets',
        label: 'Цели и обязательность факторов',
        before: 'прежние цели',
        after: 'новые цели',
        level: 'compatible',
        reason: 'Старые значения не меняются; соблюдение цели будет считаться по новой цели.',
      });
    }
  }

  // Основной результат.
  if (metricSignature(before.dependentMetric) !== metricSignature(after.dependentMetric)) {
    items.push({
      field: 'dependentMetric',
      label: 'Основной результат',
      before: before.dependentMetric?.name || '—',
      after: after.dependentMetric?.name || '—',
      level: hadLogs ? 'significant' : 'compatible',
      reason: hadLogs
        ? `Уже внесено дней: ${dataDays}. Прежние значения результата относятся к другому показателю — при продолжении их придётся считать отдельно, а лучше перезапустить попытку с сохранением данных.`
        : 'Данных ещё нет — можно менять свободно.',
    });
  }

  // Дизайн и сроки.
  if ((before.design || 'continuous') !== (after.design || 'continuous')) {
    items.push({
      field: 'design',
      label: 'Дизайн',
      before: before.design || 'continuous',
      after: after.design || 'continuous',
      level: hadLogs ? 'significant' : 'compatible',
      reason: hadLogs
        ? `Фазы сравнения изменятся, а уже внесённые дни (${dataDays}) могут попасть в другую фазу.`
        : 'Данных ещё нет — можно менять свободно.',
    });
  }
  if (before.startDate !== after.startDate) {
    const logsOutside = Object.keys(before.dailyLogs || {}).filter(
      (date) => date < after.startDate || date > after.endDate,
    );
    items.push({
      field: 'startDate',
      label: 'Дата старта',
      before: before.startDate,
      after: after.startDate,
      level: logsOutside.length > 0 || hadLogs ? 'significant' : 'compatible',
      reason:
        logsOutside.length > 0
          ? `Вне нового периода окажутся уже внесённые дни: ${logsOutside.length}. Они сохранятся в исследовании, но выпадут из основного анализа.`
          : hadLogs
            ? 'Сдвиг старта меняет фазы и то, какие дни считаются базой.'
            : 'Данных ещё нет — можно менять свободно.',
    });
  }
  if (before.endDate !== after.endDate || before.durationDays !== after.durationDays) {
    const shorter = after.endDate < before.endDate;
    items.push({
      field: 'durationDays',
      label: 'Срок исследования',
      before: `${before.durationDays} дн. (${before.startDate} — ${before.endDate})`,
      after: `${after.durationDays} дн. (${after.startDate} — ${after.endDate})`,
      level: hadLogs ? 'significant' : 'compatible',
      reason: hadLogs
        ? shorter
          ? 'Срок сокращается — часть уже внесённых дней может оказаться за пределами периода.'
          : 'Срок меняется — фазы и итоговое сравнение будут пересчитаны, внесённые дни сохранятся.'
        : 'Данных ещё нет — можно менять свободно.',
    });
  }
  if ((before.baselineDays || 0) !== (after.baselineDays || 0)) {
    items.push({
      field: 'baselineDays',
      label: 'Базовый период',
      before: `${before.baselineDays || 0} дн.`,
      after: `${after.baselineDays || 0} дн.`,
      level: hadLogs ? 'significant' : 'compatible',
      reason: hadLogs
        ? 'Граница базы и вмешательства сдвинется, и уже внесённые дни попадут в другие фазы.'
        : 'Данных ещё нет — можно менять свободно.',
    });
  }

  const level = maxLevel(items.map((item) => item.level));
  const significantItems = items.filter((item) => item.level === 'significant');
  const options: LabChangeOption[] =
    level === 'significant'
      ? [
          {
            id: 'continue',
            label: 'Продолжить с изменением',
            description: `Оставить все внесённые данные (${dataDays} дн.) и продолжить с новой настройкой. В истории появится отметка о смене протокола, а анализ будет учитывать её при чтении.`,
          },
          {
            id: 'restart',
            label: 'Перезапустить с сохранением данных',
            description:
              'Текущая попытка завершится и останется в серии со всеми замерами. Новая попытка начнётся с сегодняшнего дня с пустыми ежедневными отметками, а прошлые данные будут доступны для сравнения.',
          },
          { id: 'cancel', label: 'Отменить', description: 'Вернуться в мастер и ничего не сохранять.' },
        ]
      : [
          {
            id: 'continue',
            label: 'Сохранить',
            description:
              level === 'compatible'
                ? 'Данные сохранятся, в историю протокола добавится отметка об изменении.'
                : 'Изменения не затрагивают расчёты.',
          },
        ];

  let summary: string;
  if (!items.length) {
    summary = 'Изменений нет.';
  } else if (level === 'cosmetic') {
    summary = 'Изменения косметические: они не затрагивают данные и расчёты.';
  } else if (level === 'compatible') {
    summary = hadLogs
      ? 'Изменение совместимо с уже внесёнными данными: замеры сохранятся, протокол будет помечен как изменённый.'
      : 'Изменение не затрагивает внесённые данные.';
  } else {
    summary = `Изменение существенное: ${significantItems.map((item) => item.label.toLowerCase()).join(', ')}. Уже внесено дней: ${dataDays}. Выберите, продолжить или перезапустить с сохранением данных.`;
  }

  return {
    level,
    levelLabel: LEVEL_LABELS[level],
    items,
    dataDays,
    hadLogs,
    summary,
    options,
  };
}

/** Сохраняет продолжение с изменением: данные остаются, в историю пишется отметка. */
export function applyProtocolChange(
  before: Experiment,
  after: Experiment,
  assessment: LabChangeAssessment,
  today: string,
): Experiment {
  if (assessment.level === 'cosmetic' || !assessment.items.length) {
    return { ...after, updatedAt: new Date().toISOString() };
  }
  const note = assessment.items
    .filter((item) => item.level !== 'cosmetic')
    .map((item) => `${item.label}: ${item.before} → ${item.after}`)
    .join('; ')
    .slice(0, 300);
  return addProtocolChangeNote(
    {
      ...after,
      // Все внесённые ранее замеры сохраняем, даже если мастер их не передал.
      dailyLogs: { ...before.dailyLogs, ...after.dailyLogs },
    },
    { date: today, note: note || assessment.summary, significant: assessment.level === 'significant' },
  );
}

export interface RestartAttemptOptions {
  today: string;
  /** Изменённый протокол (если перезапуск после правок в мастере). */
  edited?: Experiment;
  seriesId?: string;
  seriesTitle?: string;
  attemptNumber?: number;
  note?: string;
}

/**
 * Новая попытка с сохранением прошлой: протокол (или его изменённая версия)
 * переносится, ежедневные отметки начинаются с чистого листа.
 */
export function buildRestartAttempt(source: Experiment, options: RestartAttemptOptions): Experiment {
  const proto = options.edited || source;
  const today = /^\d{4}-\d{2}-\d{2}$/.test(options.today) ? options.today : source.startDate;
  const durationDays = Math.max(1, Math.min(365, Math.round(Number(proto.durationDays) || 21)));
  const design = proto.design || 'continuous';
  const rawBaseline = proto.baselineDays ?? 0;
  const baselineDays = Math.max(0, Math.min(durationDays, Math.round(rawBaseline)));
  const nowIso = new Date().toISOString();
  const seriesId = options.seriesId || source.seriesId || newLabId('ser');
  const seriesTitle = options.seriesTitle || source.seriesTitle || source.title;
  const nextAttempt =
    options.attemptNumber && options.attemptNumber >= 1
      ? Math.round(options.attemptNumber)
      : Math.max(1, Math.round(Number(source.attemptNumber) || 1)) + 1;
  const note =
    options.note ||
    `Перезапуск с сохранением данных прошлой попытки (${source.startDate} — ${source.endDate}).`;
  const raw = {
    ...proto,
    id: newLabId('exp'),
    startDate: today,
    endDate: addDaysToKey(today, durationDays - 1),
    durationDays,
    design,
    baselineDays,
    phases: undefined,
    dailyLogs: {},
    status: 'active',
    repeatOf: source.id,
    seriesId,
    seriesTitle,
    attemptNumber: nextAttempt,
    changeNote: note.slice(0, 400),
    protocolChanges: [{ date: today, note: note.slice(0, 300), significant: true }],
    aiConclusion: null,
    aiConclusions: undefined,
    completedAt: undefined,
    archivedAt: undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return normalizeExperiment(raw, { today }) || ({ ...(raw as Experiment) });
}

/** Проверка, что изменение сроков сокращает период. */
export function newEndDate(startDate: string, durationDays: number): string {
  return addDaysToKey(startDate, Math.max(1, durationDays) - 1);
}

/** Разница в днях между старым и новым сроком (для пояснений). */
export function durationDelta(before: Experiment, after: Experiment): number {
  return daysBetweenKeys(before.startDate, before.endDate) - daysBetweenKeys(after.startDate, after.endDate);
}
