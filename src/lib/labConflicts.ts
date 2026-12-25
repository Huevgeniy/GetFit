/**
 * Пересечения между исследованиями Лаборатории.
 *
 * Модуль детерминированный и изоморфный: ищет одновременные исследования,
 * которые могут мешать друг другу (общий результат, общий фактор, результат
 * одного — фактор другого, конфликт доменов), объясняет почему и предлагает
 * варианты действий. Ничего не меняет сам.
 */
import type { Experiment, ExperimentConflictDecision, ExperimentMetric } from '../types';
import { localDayKey } from './date';
import {
  addDaysToKey,
  daysBetweenKeys,
  isDayKey,
  normalizeExperimentMetric,
  addProtocolChangeNote,
  newLabId,
} from './labModel';

export type LabConflictKind =
  | 'same_outcome'
  | 'outcome_is_factor'
  | 'shared_factor'
  | 'domain_conflict';

export type LabConflictSeverity = 'high' | 'medium' | 'low';

export type LabConflictOptionId = 'merge' | 'alternate' | 'shift' | 'postpone' | 'proceed';

export interface LabConflictOption {
  id: LabConflictOptionId;
  label: string;
  description: string;
}

export interface LabConflict {
  id: string;
  kind: LabConflictKind;
  severity: LabConflictSeverity;
  /** Участники пересечения: [первое, второе]. */
  experimentIds: [string, string];
  experimentTitles: [string, string];
  /** id исследования, которое логичнее сдвинуть/объединить вторым. */
  laterExperimentId: string;
  title: string;
  reason: string;
  recommendation: string;
  sharedMetrics: string[];
  overlapDays: number;
  overlapStart: string;
  overlapEnd: string;
  options: LabConflictOption[];
}

export interface LabConflictOptions {
  today?: string;
  /** Включать черновики и поставленные на паузу (по умолчанию только active и draft). */
  includeInactive?: boolean;
}

const cleanName = (value: unknown): string =>
  String(value ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const sleepRe = /(сон|спать|sleep|качеств[оа] сна|режим сна)/i;
const supplementRe = /(креатин|кофеин|добавк|витамин|магний|протеин|коллаген|омега|creatine|caffeine)/i;
const surplusRe = /(профицит|набор масс|набор мышц|калорийн\w* плюс|bulk|surplus)/i;
const deficitRe = /(дефицит|похуден|снижен\w* вес|сушк|жиросжиг|cutting|deficit)/i;
const trainingCycleRe = /(цикл|программ\w* трениров|силов\w* цикл|тренировочн\w* блок|смолов)/i;

function experimentText(experiment: Experiment): string {
  const parts: string[] = [
    experiment.title,
    experiment.hypothesis,
    experiment.notes,
    experiment.expectedEffect,
    ...(experiment.tags || []),
    ...(experiment.independentMetrics || []).map((metric) => `${metric.name} ${metric.type}`),
  ].filter(Boolean);
  return cleanName(parts.join(' '));
}

function metricNames(metrics: ExperimentMetric[] | undefined): string[] {
  return (metrics || []).map((metric) => metric.name).filter(Boolean);
}

function overlapRange(a: Experiment, b: Experiment): { days: number; start: string; end: string } {
  const start = a.startDate >= b.startDate ? a.startDate : b.startDate;
  const end = a.endDate <= b.endDate ? a.endDate : b.endDate;
  if (start > end) return { days: 0, start: '', end: '' };
  return { days: daysBetweenKeys(start, end) + 1, start, end };
}

function isRelevant(experiment: Experiment, includeInactive?: boolean): boolean {
  if (!experiment || !experiment.id) return false;
  if (experiment.status === 'active' || experiment.status === 'draft') return true;
  if (includeInactive && experiment.status === 'paused') return true;
  return false;
}

function severityRank(severity: LabConflictSeverity): number {
  return severity === 'high' ? 0 : severity === 'medium' ? 1 : 2;
}

function baseOptions(conflict: {
  kind: LabConflictKind;
  laterExperiment: Experiment;
  otherExperiment: Experiment;
  overlapEnd: string;
}): LabConflictOption[] {
  const options: LabConflictOption[] = [];
  const canMerge = conflict.kind !== 'domain_conflict' || conflict.otherExperiment.tags?.includes('цикл');
  if (canMerge) {
    options.push({
      id: 'merge',
      label: 'Объединить',
      description:
        'Сделать одно исследование: результат одного оставить основным, второй добавить дополнительным результатом или фактором, чтобы не вести два пересекающихся протокола.',
    });
  }
  if (conflict.kind === 'domain_conflict') {
    options.push({
      id: 'alternate',
      label: 'Чередовать',
      description:
        'Не менять два домена одновременно: развести вмешательства по разным фазам или дням, чтобы было понятно, что дало эффект.',
    });
  }
  const nextStart = addDaysToKey(conflict.overlapEnd, 1);
  options.push({
    id: 'shift',
    label: 'Перенести старт',
    description: `Сдвинуть «${conflict.laterExperiment.title}» на ${nextStart} — после окончания «${conflict.otherExperiment.title}», чтобы периоды не пересекались.`,
  });
  options.push({
    id: 'postpone',
    label: 'Отложить',
    description: `Поставить «${conflict.laterExperiment.title}» на паузу и вернуться к нему позже.`,
  });
  options.push({
    id: 'proceed',
    label: 'Оставить параллельно',
    description:
      'Продолжить оба, но учитывать пересечение: отмечать общий фактор как исказитель и не делать выводов о вкладе каждого по отдельности.',
  });
  return options;
}

/**
 * Находит пересечения между исследованиями. Пары без наложений по датам
 * не считаются конфликтом: последовательные попытки и серии — нормальны.
 */
export function findLabConflicts(
  experiments: Experiment[],
  options: LabConflictOptions = {},
): LabConflict[] {
  const list = (Array.isArray(experiments) ? experiments : []).filter((item) =>
    isRelevant(item, options.includeInactive),
  );
  const conflicts: LabConflict[] = [];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      const overlap = overlapRange(a, b);
      const overlapDays = overlap.days;
      const primaryA = [a.dependentMetric, ...(a.additionalMetrics || [])].filter(Boolean);
      const primaryB = [b.dependentMetric, ...(b.additionalMetrics || [])].filter(Boolean);
      const factorsA = a.independentMetrics || [];
      const factorsB = b.independentMetrics || [];
      const primaryNamesA = metricNames(primaryA);
      const primaryNamesB = metricNames(primaryB);
      const factorNamesA = metricNames(factorsA);
      const factorNamesB = metricNames(factorsB);

      const findShared = (left: string[], right: string[]): string[] => {
        const rightSet = new Set(right.map(cleanName));
        const result: string[] = [];
        for (const name of left) {
          if (rightSet.has(cleanName(name)) && !result.includes(name)) result.push(name);
        }
        return result;
      };

      const sharedOutcomes = findShared(primaryNamesA, primaryNamesB);
      const sharedFactors = findShared(factorNamesA, factorNamesB);
      const outcomeIsFactorA = findShared(primaryNamesA, factorNamesB);
      const outcomeIsFactorB = findShared(primaryNamesB, factorNamesA);

      const textA = experimentText(a);
      const textB = experimentText(b);
      const later = a.startDate >= b.startDate ? a : b;
      const earlier = later === a ? b : a;

      const addConflict = (input: {
        kind: LabConflictKind;
        severity: LabConflictSeverity;
        title: string;
        reason: string;
        recommendation: string;
        shared: string[];
      }) => {
        const id = `conflict_${[a.id, b.id].sort().join('_')}_${input.kind}`;
        conflicts.push({
          id,
          kind: input.kind,
          severity: input.severity,
          experimentIds: [a.id, b.id],
          experimentTitles: [a.title, b.title],
          laterExperimentId: later.id,
          title: input.title,
          reason: input.reason,
          recommendation: input.recommendation,
          sharedMetrics: input.shared,
          overlapDays,
          overlapStart: overlap.start,
          overlapEnd: overlap.end,
          options: baseOptions({
            kind: input.kind,
            laterExperiment: later,
            otherExperiment: earlier,
            overlapEnd: overlap.end,
          }),
        });
      };

      if (overlapDays > 0) {
        if (sharedOutcomes.length) {
          addConflict({
            kind: 'same_outcome',
            severity: 'high',
            title: `Один и тот же результат в двух исследованиях: ${sharedOutcomes.join(', ')}`,
            reason: `«${a.title}» и «${b.title}» идут одновременно и измеряют один результат (${sharedOutcomes.join(', ')}). Изменения будут накладываться, и понять, какой протокол сработал, не получится.`,
            recommendation:
              'Лучше объединить в одно исследование с общим результатом и разными факторами — либо развести по времени.',
            shared: sharedOutcomes,
          });
          continue;
        }
        if (outcomeIsFactorA.length || outcomeIsFactorB.length) {
          const shared = [...outcomeIsFactorA, ...outcomeIsFactorB];
          addConflict({
            kind: 'outcome_is_factor',
            severity: 'medium',
            title: `Результат одного исследования — фактор другого: ${shared.join(', ')}`,
            reason: `В одном исследовании «${shared.join(', ')}» — результат, а в другом — фактор. Пока оба идут параллельно, изменение результата будет одновременно и вмешательством, и следствием, поэтому связь сложно истолковать.`,
            recommendation:
              'Проверьте, не удобнее ли объединить протоколы или поставить их последовательно.',
            shared,
          });
          continue;
        }
        if (sharedFactors.length) {
          addConflict({
            kind: 'shared_factor',
            severity: 'medium',
            title: `Общий фактор в двух исследованиях: ${sharedFactors.join(', ')}`,
            reason: `Фактор (${sharedFactors.join(', ')}) учитывается одновременно в «${a.title}» и «${b.title}». Один и тот же вклад попадёт в оба анализа, и оценки будут связаны.`,
            recommendation:
              'Если это один и тот же фактор, объедините наблюдения или чередуйте протоколы; если просто общий фон (например, сон), учитывайте его как общий исказитель.',
            shared: sharedFactors,
          });
          continue;
        }
        // Конфликт доменов: противоположные цели питания, два цикла, дублирование добавок/сна.
        const domainReasons: Array<{ title: string; reason: string; recommendation: string; shared: string[] }> = [];
        if (surplusRe.test(textA) && deficitRe.test(textB)) {
          domainReasons.push({
            title: 'Противоположные цели по калориям',
            reason: `В «${a.title}» есть профицит/набор, а в «${b.title}» — дефицит/снижение веса. Одновременно выполнять оба плана нельзя: они тянут питание в разные стороны.`,
            recommendation: 'Выберите одну цель на период или разведите исследования по времени.',
            shared: ['калории'],
          });
        } else if (surplusRe.test(textB) && deficitRe.test(textA)) {
          domainReasons.push({
            title: 'Противоположные цели по калориям',
            reason: `В «${b.title}» есть профицит/набор, а в «${a.title}» — дефицит/снижение веса. Одновременно выполнять оба плана нельзя: они тянут питание в разные стороны.`,
            recommendation: 'Выберите одну цель на период или разведите исследования по времени.',
            shared: ['калории'],
          });
        }
        const cycleA = Boolean(a.linkedCycleId) || trainingCycleRe.test(textA);
        const cycleB = Boolean(b.linkedCycleId) || trainingCycleRe.test(textB);
        if (cycleA && cycleB) {
          domainReasons.push({
            title: 'Два тренировочных цикла одновременно',
            reason: `«${a.title}» и «${b.title}» оба завязаны на тренировочный цикл/нагрузку. Два разных цикла в один период будут конкурировать за восстановление и искажать результат друг друга.`,
            recommendation:
              'Лучше один цикл на период: объедините тренировочные результаты в одно исследование или перенесите второй цикл.',
            shared: ['тренировочный цикл'],
          });
        }
        const sleepBoth = sleepRe.test(textA) && sleepRe.test(textB);
        if (sleepBoth && (sharedOutcomes.length === 0 || cycleA || cycleB)) {
          // Общий сон как фон — не всегда конфликт; предупреждаем, только если оба
          // исследования выглядят как вмешательства в сон (теги/названия).
          const sleepInterventionA =
            (a.tags || []).some((tag) => sleepRe.test(tag)) || sleepRe.test(a.title);
          const sleepInterventionB =
            (b.tags || []).some((tag) => sleepRe.test(tag)) || sleepRe.test(b.title);
          if (sleepInterventionA && sleepInterventionB) {
            domainReasons.push({
              title: 'Два вмешательства в сон одновременно',
              reason: `Оба исследования меняют/проверяют сон. Если менять режим сразу по двум протоколам, невозможно разделить их эффект.`,
              recommendation: 'Чередуйте вмешательства или объедините их в одно исследование сна.',
              shared: ['сон'],
            });
          }
        }
        const suppA = supplementRe.test(textA);
        const suppB = supplementRe.test(textB);
        if (suppA && suppB) {
          const sharedSupps = sharedFactors.filter((name) => supplementRe.test(name));
          if (sharedSupps.length) {
            domainReasons.push({
              title: `Добавка учитывается в двух исследованиях: ${sharedSupps.join(', ')}`,
              reason: `«${sharedSupps.join(', ')}» принимается/отслеживается в обоих исследованиях. Один и тот же эффект будет записан в оба.`,
              recommendation: 'Объедините в одно исследование или оставьте добавку только в одном протоколе.',
              shared: sharedSupps,
            });
          }
        }
        if (domainReasons.length) {
          const first = domainReasons[0];
          addConflict({
            kind: 'domain_conflict',
            severity: 'high',
            ...first,
          });
        }
      }
    }
  }
  return conflicts.sort(
    (x, y) =>
      severityRank(x.severity) - severityRank(y.severity) ||
      y.overlapDays - x.overlapDays ||
      x.title.localeCompare(y.title, 'ru'),
  );
}

export function conflictsForExperiment(conflicts: LabConflict[], experimentId: string): LabConflict[] {
  return conflicts.filter((conflict) => conflict.experimentIds.includes(experimentId));
}

/** Слепок пересечения: при смене сроков или состава предупреждение возвращается. */
export function conflictFingerprint(conflict: LabConflict): string {
  return [
    conflict.overlapStart,
    conflict.overlapEnd,
    conflict.overlapDays,
    conflict.laterExperimentId,
    [...conflict.sharedMetrics].map((name) => cleanName(name)).sort().join(','),
  ].join('|');
}

/**
 * Сохраняет осознанное решение по пересечению на исследовании laterExperimentId.
 * Решение не меняет даты и протокол — только запоминает выбор пользователя.
 */
export function acknowledgeConflict(
  experiment: Experiment,
  conflict: LabConflict,
  option: ExperimentConflictDecision['option'],
  today?: string,
): Experiment {
  const date = isDayKey(today) ? String(today) : localDayKey();
  const prev =
    experiment.conflictDecisions && typeof experiment.conflictDecisions === 'object'
      ? experiment.conflictDecisions
      : {};
  const next: Record<string, ExperimentConflictDecision> = { ...prev };
  const entries = Object.entries(next);
  if (entries.length >= 60 && !next[conflict.id]) {
    entries.sort((a, b) => String(a[1]?.date || '').localeCompare(String(b[1]?.date || '')));
    delete next[entries[0][0]];
  }
  next[conflict.id] = { option, date, fingerprint: conflictFingerprint(conflict) };
  return { ...experiment, conflictDecisions: next };
}

/** Все сохранённые решения по пересечениям из набора исследований. */
export function collectConflictDecisions(
  experiments: Experiment[] | undefined,
): Record<string, ExperimentConflictDecision> {
  const out: Record<string, ExperimentConflictDecision> = {};
  for (const experiment of Array.isArray(experiments) ? experiments : []) {
    const decisions = experiment?.conflictDecisions;
    if (!decisions || typeof decisions !== 'object') continue;
    for (const key of Object.keys(decisions)) {
      const item = decisions[key];
      if (!item || typeof item !== 'object') continue;
      if (item.option !== 'proceed' && item.option !== 'alternate') continue;
      const existing = out[key];
      if (!existing || String(item.date || '') >= String(existing.date || '')) {
        out[key] = item;
      }
    }
  }
  return out;
}

/** Решение действует, только пока пересечение совпадает со слепком. */
export function isConflictAcknowledged(
  conflict: LabConflict,
  decisions: Record<string, ExperimentConflictDecision> | undefined,
): boolean {
  const decision = decisions && conflict ? decisions[conflict.id] : null;
  if (!decision) return false;
  if (decision.option !== 'proceed' && decision.option !== 'alternate') return false;
  return decision.fingerprint === conflictFingerprint(conflict);
}

/**
 * Предпросмотр объединения: результат `primary` остаётся основным,
 * результат второго исследования (если отличается) добавляется дополнительным,
 * факторы объединяются без дублей. Исходные логи не смешиваются автоматически.
 */
export function mergeExperimentsPreview(
  primary: Experiment,
  secondary: Experiment,
  today: string,
): Experiment {
  const additional: ExperimentMetric[] = [...(primary.additionalMetrics || [])];
  const hasMetric = (metric: ExperimentMetric): boolean =>
    metric.name.toLowerCase() === primary.dependentMetric.name.toLowerCase() ||
    additional.some((item) => item.name.toLowerCase() === metric.name.toLowerCase());
  const candidates: ExperimentMetric[] = [
    secondary.dependentMetric,
    ...(secondary.additionalMetrics || []),
  ];
  for (const candidate of candidates) {
    if (!candidate || hasMetric(candidate)) continue;
    const normalized = normalizeExperimentMetric(
      { ...candidate, id: undefined },
      additional.length + 1,
      'outcome',
    );
    if (normalized) additional.push(normalized);
  }
  const factors: ExperimentMetric[] = [...(primary.independentMetrics || [])];
  for (const factor of secondary.independentMetrics || []) {
    if (!factor) continue;
    if (factors.some((item) => item.name.toLowerCase() === factor.name.toLowerCase())) continue;
    if (factor.name.toLowerCase() === primary.dependentMetric.name.toLowerCase()) continue;
    if (additional.some((item) => item.name.toLowerCase() === factor.name.toLowerCase())) continue;
    const normalized = normalizeExperimentMetric({ ...factor, id: undefined }, factors.length, 'factor');
    if (normalized) factors.push(normalized);
  }
  const merged: Experiment = {
    ...primary,
    additionalMetrics: additional.slice(0, 8),
    independentMetrics: factors.slice(0, 10),
    notes: [
      primary.notes,
      `Объединено с исследованием «${secondary.title}» (${today}). Данные второго исследования остались в его карточке; здесь протоколы сведены в один.`,
      secondary.notes ? `Заметки второго исследования: ${secondary.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 2000),
    updatedAt: new Date().toISOString(),
  };
  return addProtocolChangeNote(merged, {
    date: today,
    note: `Объединено с «${secondary.title}».`,
    significant: true,
  });
}

/** Сдвигает старт исследования, сохраняя длительность. */
export function shiftExperimentStart(
  experiment: Experiment,
  newStartDate: string,
  today: string,
): Experiment {
  if (!isDayKey(newStartDate)) return experiment;
  const duration = Math.max(1, experiment.durationDays || 1);
  const endDate = addDaysToKey(newStartDate, duration - 1);
  return addProtocolChangeNote(
    {
      ...experiment,
      startDate: newStartDate,
      endDate,
      phases: undefined,
      updatedAt: new Date().toISOString(),
    },
    {
      date: today,
      note: `Старт перенесён на ${newStartDate} (период ${newStartDate} — ${endDate}).`,
      significant: true,
    },
  );
}

/** Создаёт копию-заготовку для объединения без изменения исходника. */
export function newMergedExperimentId(): string {
  return newLabId('exp');
}
