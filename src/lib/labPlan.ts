/**
 * Краткая сводка «что за исследование получится» для итогового экрана
 * перед запуском и для перепроверки протокола.
 */
import type { Experiment, ExperimentMetric } from '../types';
import {
  EXPERIMENT_DESIGN_LABELS,
  daysBetweenKeys,
  experimentPhases,
  latestBodyWeightKg,
  resolveMetricTarget,
  roundNumber,
} from './labModel';
import type { LabAppData } from './labSources';
import { describeLabSource } from './labSources';
import {
  formatProfileBaseline,
  formatProfileDuration,
  getProtocolProfile,
  inferProtocolProfile,
  protocolWarnings,
} from './labGuide';

export interface LabPlanFactorSummary {
  name: string;
  unit: string;
  targetText: string;
  sourceText: string;
  required: boolean;
}

export interface LabPlanOutcomeSummary {
  name: string;
  unit: string;
  sourceText: string;
  targetText: string;
  valueType: string;
}

export interface LabPlanPhaseSummary {
  label: string;
  role: string;
  startDate: string;
  endDate: string;
  days: number;
}

export interface LabPlanSummary {
  title: string;
  hypothesis: string;
  designLabel: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  periodText: string;
  phases: LabPlanPhaseSummary[];
  primaryOutcome: LabPlanOutcomeSummary;
  additionalOutcomes: LabPlanOutcomeSummary[];
  factors: LabPlanFactorSummary[];
  comparisonText: string;
  remindersText: string;
  protocolNote: string;
  compositeNote: string | null;
  warnings: string[];
  tags: string[];
  seriesText: string | null;
  cycleText: string | null;
}

export function formatExperimentReminders(experiment: Pick<Experiment, 'reminders'>): string {
  const reminders = experiment.reminders;
  if (!reminders || reminders.enabled === false) return 'Напоминания выключены';
  const time = reminders.time || '20:00';
  if (reminders.schedule === 'weekdays') {
    const names = ['', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
    const days = (reminders.weekdays || []).map((day) => names[day] || String(day)).join(', ');
    return `В ${time}${days ? ` по дням: ${days}` : ' по будням'}`;
  }
  if (reminders.schedule === 'interval') {
    return `В ${time}, раз в ${reminders.intervalDays || 2} дн.`;
  }
  return `В ${time}, ежедневно`;
}

function sourceText(metric: ExperimentMetric, labData?: LabAppData): string {
  if (metric.source && metric.source.kind === 'app' && metric.source.sourceId) {
    if (labData) {
      const info = describeLabSource(labData, metric.source);
      if (info) return info.label;
    }
    return 'данные приложения';
  }
  return 'ручной ввод';
}

function targetText(metric: ExperimentMetric, weightKg: number | null): string {
  const resolved = resolveMetricTarget(metric, weightKg);
  if (metric.targetPerKg !== undefined) {
    const perKg = String(metric.targetPerKg).replace('.', ',');
    if (resolved !== null) {
      return `${String(roundNumber(resolved, 1)).replace('.', ',')} ${metric.unit || ''} (${perKg} на кг веса)`.trim();
    }
    return `${perKg} на кг веса (вес тела пока не указан)`;
  }
  if (resolved !== null) return `${String(roundNumber(resolved, 2)).replace('.', ',')} ${metric.unit || ''}`.trim();
  if (metric.targetValue !== undefined && metric.targetValue !== null && String(metric.targetValue).trim()) {
    return String(metric.targetValue);
  }
  return 'без цели';
}

export function describeExperimentPlan(
  experiment: Experiment,
  options: { labData?: LabAppData; today?: string } = {},
): LabPlanSummary {
  const { labData } = options;
  const today = options.today;
  const design = experiment.design || 'continuous';
  const phases = experimentPhases(experiment).map((phase) => ({
    label: phase.label,
    role: phase.role,
    startDate: phase.startDate,
    endDate: phase.endDate,
    days: daysBetweenKeys(phase.startDate, phase.endDate) + 1,
  }));
  const weightKg = latestBodyWeightKg(labData, today);
  const toOutcome = (metric: ExperimentMetric): LabPlanOutcomeSummary => ({
    name: metric.name,
    unit: metric.unit,
    sourceText: sourceText(metric, labData),
    targetText: targetText(metric, weightKg),
    valueType: metric.valueType || 'number',
  });
  const factors: LabPlanFactorSummary[] = (experiment.independentMetrics || []).map((metric) => ({
    name: metric.name,
    unit: metric.unit,
    targetText: targetText(metric, weightKg),
    sourceText: sourceText(metric, labData),
    required: Boolean(metric.required),
  }));
  const additional = (experiment.additionalMetrics || []).map(toOutcome);
  const comparisonDays = experiment.comparisonDays || 0;
  let comparisonText = 'Сравнение по фазам периода.';
  if (comparisonDays > 0) {
    comparisonText = `Текущий период сравнивается с окном за ${comparisonDays} дн. до старта (из данных приложения и сохранённых замеров).`;
  }
  if (design === 'ab' || design === 'aba') {
    comparisonText += ` Дизайн ${design === 'aba' ? 'A–B–A' : 'A–B'}: база ${experiment.baselineDays || 0} дн.`;
  }

  const profile = inferProtocolProfile({
    title: experiment.title,
    tags: experiment.tags,
    outcomeType: experiment.dependentMetric?.type,
    factorTypes: (experiment.independentMetrics || []).map((metric) => metric.type),
  });
  const warnings = protocolWarnings({
    design,
    durationDays: experiment.durationDays,
    baselineDays: experiment.baselineDays || 0,
    profile,
    factorCount: factors.length,
  }).map((warning) => warning.text);

  const profileNote = profile
    ? `Ориентир по сроку для темы «${profile.label}»: ${formatProfileDuration(profile)}${profile.design !== 'continuous' ? `, база ${formatProfileBaseline(profile)}` : ''}.`
    : '';
  const directProfile = experiment.tags
    ?.map((tag) => getProtocolProfile(tag))
    .find(Boolean);
  const protocolNote = directProfile
    ? `Профиль: ${directProfile.label}. ${formatProfileDuration(directProfile)}.`
    : profileNote;

  const composite = factors.length > 1 || additional.length > 0;
  const compositeNote = composite
    ? `Составной протокол: ${factors.length} фактор(ов) и ${additional.length + 1} результат(ов). Итог покажет совокупный эффект; вклад каждого отдельного элемента протокол не разделяет. Если нужно изолировать один элемент — проверьте его отдельной попыткой или чередованием.`
    : null;

  const seriesText =
    experiment.seriesTitle || experiment.seriesId
      ? `Серия «${experiment.seriesTitle || 'без названия'}»${experiment.attemptNumber ? `, попытка ${experiment.attemptNumber}` : ''}`
      : null;
  const cycleText = experiment.linkedCycleId ? `Связано с циклом: ${experiment.linkedCycleId}` : null;

  return {
    title: experiment.title,
    hypothesis: experiment.hypothesis || '',
    designLabel: EXPERIMENT_DESIGN_LABELS[design] || design,
    startDate: experiment.startDate,
    endDate: experiment.endDate,
    durationDays: experiment.durationDays,
    periodText: `${experiment.startDate} — ${experiment.endDate} · ${experiment.durationDays} дн.`,
    phases,
    primaryOutcome: toOutcome(experiment.dependentMetric),
    additionalOutcomes: additional,
    factors,
    comparisonText,
    remindersText: formatExperimentReminders(experiment),
    protocolNote,
    compositeNote,
    warnings,
    tags: experiment.tags || [],
    seriesText,
    cycleText,
  };
}
