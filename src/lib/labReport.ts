/**
 * Markdown-отчёт по исследованию N=1.
 *
 * Собирает только реальные данные: протокол и цели, детерминированную
 * статистику, честный вывод без ИИ, факторы, ретроспективу, серию попыток,
 * пакет, пересечения и историю протокола. Ничего не выдумывает и не меняет.
 */
import type { Experiment } from '../types';
import type { LabAppData } from './labSources';
import {
  EXPERIMENT_DESIGN_LABELS,
  EXPERIMENT_STATUS_LABELS,
  buildHonestExperimentConclusion,
  computeExperimentStats,
  computeSeriesComparison,
  describeMetricTarget,
  latestBodyWeightKg,
  roundNumber,
  type ExperimentFactorStat,
  type ExperimentOutcomeStat,
  type ExperimentStats,
  type SeriesComparison,
} from './labModel';
import { formatExperimentReminders } from './labPlan';
import type { LabConflict } from './labConflicts';

export interface ExperimentReportOptions {
  today: string;
  stats?: ExperimentStats;
  seriesAttempts?: Experiment[];
  seriesComparison?: SeriesComparison | null;
  bundleExperiments?: Experiment[];
  /** Актуальные (нерешённые) пересечения исследования. */
  conflicts?: LabConflict[];
  /** Пересечения, по которым пользователь уже принял решение. */
  acknowledgedConflicts?: LabConflict[];
  labData?: LabAppData;
}

const VERDICT_LABELS: Record<string, string> = {
  supports: 'Данные согласуются с гипотезой',
  against: 'Данные не согласуются с гипотезой',
  unclear: 'Описательное наблюдение',
  insufficient: 'Данных пока мало',
};

const STRENGTH_LABELS: Record<string, string> = {
  strong: 'сильная',
  moderate: 'умеренная',
  weak: 'слабая',
  none: 'не выражена',
  insufficient: 'данных пока мало',
};

function fmt(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return String(roundNumber(value, digits)).replace('.', ',');
}

function signed(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${fmt(value, digits)}`;
}

function cell(value: unknown): string {
  const text = String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
  return text || '—';
}

function sourceLabel(kind: string): string {
  return kind === 'app' ? 'из приложения' : 'вручную';
}

function outcomeLine(outcome: ExperimentOutcomeStat, label = ''): string {
  const unit = outcome.unit || '';
  const parts: string[] = [`замеров: ${outcome.n}`];
  if (outcome.overall) {
    parts.push(
      `среднее ${fmt(outcome.overall.mean)} ${unit}, медиана ${fmt(outcome.overall.median)} ${unit}, мин ${fmt(outcome.overall.min)}, макс ${fmt(outcome.overall.max)}`,
    );
  } else {
    parts.push('замеров пока нет');
  }
  if (outcome.changeAbs !== null) {
    parts.push(
      `изменение к базе ${signed(outcome.changeAbs)} ${unit}${
        outcome.changePercent !== null ? ` (${signed(outcome.changePercent, 1)}%)` : ''
      }`,
    );
  }
  if (outcome.targetValue !== null) {
    parts.push(`цель ${fmt(outcome.targetValue)} ${unit}${outcome.lowerBetter ? ' (меньше — лучше)' : ''}`);
  }
  parts.push(sourceLabel(outcome.sourceKind));
  return `- ${label}«${outcome.name}» (${unit || 'ед.'}): ${parts.join('; ')}.`;
}

function factorBlock(factor: ExperimentFactorStat, experiment: Experiment, weightKg: number | null): string[] {
  const metric = (experiment.independentMetrics || []).find((item) => item.id === factor.metricId);
  const target =
    (metric ? describeMetricTarget(metric, weightKg) : null) ||
    (factor.targetResolved !== null && factor.targetResolved !== undefined
      ? `${fmt(factor.targetResolved, 1)} ${factor.unit || ''}`.trim()
      : null);
  const lines: string[] = [];
  lines.push(
    `### ${factor.metricName}${factor.unit ? ` (${factor.unit})` : ''}`,
  );
  lines.push(
    `- Источник: ${sourceLabel(factor.sourceKind)}; замерено дней: ${factor.n}; покрытие: ${fmt(factor.coveragePercent, 1)}%.`,
  );
  if (target) {
    const resolvedNote =
      factor.targetPerKg !== undefined && factor.targetPerKg !== null
        ? ` (цель на кг: ${fmt(factor.targetPerKg, 2)}; пересчёт: ${
            factor.targetResolved !== null && factor.targetResolved !== undefined
              ? `${fmt(factor.targetResolved, 1)} ${factor.unit || ''}`.trim()
              : '—'
          })`
        : '';
    const daysNote =
      factor.targetDays !== null && factor.targetDays !== undefined
        ? `; дней в цели: ${factor.targetDays}`
        : '';
    const percentNote =
      factor.targetPercent !== null && factor.targetPercent !== undefined
        ? `; доля дней в цели: ${fmt(factor.targetPercent, 1)}%`
        : '';
    lines.push(`- Цель: ${target}${resolvedNote}${daysNote}${percentNote}.`);
  }
  if (factor.numeric) {
    const numeric = factor.numeric;
    lines.push(
      `- Числовой фактор: пар «фактор — результат»: ${numeric.pairs}; r = ${fmt(numeric.r, 2)} (${STRENGTH_LABELS[numeric.strength] || numeric.strength}); лаг 1: пар ${numeric.lagPairs}, r = ${fmt(numeric.lagR, 2)}; среднее фактора: ${fmt(numeric.mean)} ${factor.unit}.`,
    );
  }
  if (factor.boolean) {
    const booleans = factor.boolean;
    lines.push(
      `- Да / нет: дней «да» — ${booleans.nTrue} (среднее результата ${fmt(booleans.meanTrue)}), дней «нет» — ${booleans.nFalse} (среднее ${fmt(booleans.meanFalse)}); разница ${signed(booleans.deltaAbs)}${booleans.deltaPercent !== null ? ` (${signed(booleans.deltaPercent, 1)}%)` : ''}.`,
    );
  }
  if (factor.note) lines.push(`- Примечание: ${factor.note}`);
  return lines;
}

function seriesBlock(
  series: SeriesComparison,
): string[] {
  const lines: string[] = [];
  lines.push(`## Серия попыток: ${series.seriesTitle}`);
  lines.push('');
  lines.push(`Попыток: ${series.attempts.length}.${series.insufficient ? ' Данных для сравнения пока мало.' : ''}`);
  lines.push('');
  lines.push('| Попытка | Название | Статус | Период | Дней | Среднее результата | Изменение к базе | Исказители | Что изменилось |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const attempt of series.attempts) {
    const mean =
      attempt.outcomeMean === null
        ? '—'
        : `${fmt(attempt.outcomeMean)} ${attempt.outcomeUnit || ''}`.trim();
    const change =
      attempt.changeAbs === null
        ? '—'
        : `${signed(attempt.changeAbs)} ${attempt.outcomeUnit || ''}`.trim() +
          (attempt.changePercent !== null ? ` (${signed(attempt.changePercent, 1)}%)` : '');
    lines.push(
      `| ${attempt.attemptNumber} | ${cell(attempt.title)} | ${
        EXPERIMENT_STATUS_LABELS[attempt.status] || attempt.status
      } | ${attempt.startDate} — ${attempt.endDate} | ${attempt.durationDays} | ${cell(mean)} | ${cell(change)} | ${
        attempt.confoundersDays > 0 ? `${attempt.confoundersDays} дн.` : 'нет'
      } | ${cell(attempt.changeNote || 'без изменений')} |`,
    );
  }
  lines.push('');
  if (series.deltas.length > 0) {
    lines.push('### Разница между попытками');
    for (const delta of series.deltas) {
      lines.push(
        `- ${delta.fromAttemptNumber} → ${delta.toAttemptNumber}: Δ среднего ${signed(delta.outcomeMeanDelta)}; Δ замеров ${delta.outcomeNDelta >= 0 ? '+' : ''}${delta.outcomeNDelta}; Δ дней ${delta.durationDaysDelta >= 0 ? '+' : ''}${delta.durationDaysDelta}; Δ фазы B ${delta.interventionDaysDelta >= 0 ? '+' : ''}${delta.interventionDaysDelta}; протокол ${delta.protocolChanged ? 'менялся' : 'без изменений'}.`,
      );
    }
    lines.push('');
  }
  if (series.protocolChanges.length > 0) {
    lines.push('### Изменения протокола между попытками');
    for (const change of series.protocolChanges) {
      lines.push(`- ${change.summary}`);
    }
    lines.push('');
  }
  if (series.hypotheses.length > 0) {
    lines.push('### Гипотезы и вопросы для проверки');
    for (const hypothesis of series.hypotheses) {
      lines.push(`- ${hypothesis}`);
    }
    lines.push('');
  }
  if (series.warnings.length > 0) {
    lines.push('### Замечания к серии');
    for (const warning of series.warnings) {
      lines.push(`- ${warning}`);
    }
    lines.push('');
  }
  if (series.disclaimer) {
    lines.push(series.disclaimer);
    lines.push('');
  }
  return lines;
}

/** Имя файла отчёта: безопасный slug названия и дата. */
export function experimentReportFilename(experiment: Pick<Experiment, 'title'>, today: string): string {
  const clean = String(experiment.title || '')
    .toLowerCase()
    .replace(/[^a-zа-я0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${clean || 'experiment'}-report-${today}.md`;
}

export function buildExperimentReportMarkdown(
  experiment: Experiment,
  options: ExperimentReportOptions,
): string {
  const today = options.today;
  const stats = options.stats || computeExperimentStats(experiment, { today, labData: options.labData });
  const weightKg = latestBodyWeightKg(options.labData, today);
  const honesty = buildHonestExperimentConclusion(stats);
  const series =
    options.seriesComparison ||
    (options.seriesAttempts && options.seriesAttempts.length > 1
      ? computeSeriesComparison(options.seriesAttempts, { seriesId: experiment.seriesId, today })
      : null);
  const lines: string[] = [];

  lines.push(`# Отчёт по исследованию N=1: ${experiment.title}`);
  lines.push('');
  lines.push(`- Дата отчёта: ${today}`);
  lines.push(`- Статус: ${EXPERIMENT_STATUS_LABELS[experiment.status] || experiment.status}`);
  lines.push(`- Дизайн: ${EXPERIMENT_DESIGN_LABELS[experiment.design || 'continuous'] || experiment.design}`);
  lines.push(
    `- Период: ${experiment.startDate} — ${experiment.endDate} (${stats.durationDays} дн.; пройдено ${stats.elapsedDays} дн.)`,
  );
  lines.push(`- Напоминания: ${formatExperimentReminders(experiment)}`);
  if (experiment.bundleTitle || experiment.bundleId) {
    lines.push(`- Пакет: ${experiment.bundleTitle || experiment.bundleId}`);
  }
  if (experiment.seriesTitle || experiment.seriesId || experiment.attemptNumber) {
    lines.push(
      `- Серия: ${experiment.seriesTitle || experiment.seriesId || 'без названия'}${
        experiment.attemptNumber ? `, попытка ${experiment.attemptNumber}` : ''
      }`,
    );
  }
  if (experiment.linkedCycleId) lines.push(`- Цикл тренировок: ${experiment.linkedCycleId}`);
  if (experiment.tags && experiment.tags.length) {
    lines.push(`- Теги: ${experiment.tags.map((tag) => `#${tag}`).join(' ')}`);
  }
  lines.push(`- Версия данных: ${stats.dataVersion}`);
  lines.push('');

  lines.push('## Гипотеза и заметки');
  lines.push('');
  lines.push(experiment.hypothesis ? `Гипотеза: ${experiment.hypothesis}` : 'Гипотеза не сформулирована.');
  lines.push('');
  if (experiment.expectedEffect) lines.push(`Ожидаемый эффект: ${experiment.expectedEffect}`);
  if (experiment.changeNote) lines.push(`Что изменилось в протоколе: ${experiment.changeNote}`);
  if (experiment.notes) lines.push(`Заметки: ${experiment.notes}`);
  lines.push('');

  lines.push('## Протокол и цели');
  lines.push('');
  lines.push(outcomeLine(stats.outcome, 'Результат: '));
  for (const item of stats.additionalOutcomes) {
    lines.push(outcomeLine(item, 'Дополнительный результат: '));
  }
  lines.push('');
  lines.push('### Факторы');
  if (!(experiment.independentMetrics || []).length) {
    lines.push('Факторы не заданы.');
  } else {
    for (const metric of experiment.independentMetrics || []) {
      const target = describeMetricTarget(metric, weightKg);
      lines.push(
        `- ${metric.name}${metric.unit ? ` (${metric.unit})` : ''}: ${
          target ? `цель ${target}` : 'без цели'
        }${metric.required ? '; обязательный' : ''}.`,
      );
    }
  }
  lines.push('');
  if (weightKg !== null) {
    lines.push(`Последний известный вес тела для целей на кг: ${fmt(weightKg, 1)} кг.`);
    lines.push('');
  }
  const comparisonDays = experiment.comparisonDays || 0;
  lines.push(
    comparisonDays > 0
      ? `Сравнение с периодом до старта: ${comparisonDays} дн. до ${experiment.startDate} (из данных приложения и сохранённых замеров).`
      : 'Сравнение с периодом до старта не задано.',
  );
  if ((experiment.independentMetrics || []).length + (experiment.additionalMetrics || []).length > 1) {
    lines.push(
      'Составной протокол: итог показывает совокупный эффект; вклад каждого отдельного элемента протокола по этим данным не разделяется.',
    );
  }
  lines.push('');

  if ((experiment.protocolChanges || []).length) {
    lines.push('### История изменений протокола');
    for (const change of experiment.protocolChanges || []) {
      lines.push(
        `- ${change.date}: ${change.note}${change.significant ? ' (существенное изменение)' : ''}`,
      );
    }
    lines.push('');
  }

  lines.push('## Вывод по реальным замерам (без ИИ)');
  lines.push('');
  lines.push(`Вердикт: ${VERDICT_LABELS[honesty.verdict] || honesty.verdict}.`);
  lines.push('');
  lines.push(honesty.summary);
  lines.push('');
  lines.push(`Сводка: ${honesty.statsText}`);
  lines.push('');
  lines.push(`Что делать дальше: ${honesty.recommendations}`);
  lines.push('');
  lines.push(stats.disclaimer || 'Это личное наблюдение N=1, а не клиническое исследование.');
  lines.push('');

  lines.push(`## Статистика результата «${stats.outcome.name}»`);
  lines.push('');
  lines.push(
    `- Замеров: ${stats.outcome.n}; дней с любым замером: ${stats.loggedDays} из ${stats.elapsedDays} прошедших; пропущено дней без результата: ${stats.missingOutcomeDays}.`,
  );
  lines.push(
    `- Соблюдение протокола: ${
      stats.adherencePercent === null ? '— (отметок пока нет)' : `${fmt(stats.adherencePercent, 1)}%`
    }.`,
  );
  lines.push(
    `- Среднее: ${
      stats.outcome.overall
        ? `${fmt(stats.outcome.overall.mean)} ${stats.outcome.unit}`.trim()
        : '—'
    }; медиана: ${
      stats.outcome.overall ? fmt(stats.outcome.overall.median) : '—'
    }; мин: ${stats.outcome.overall ? fmt(stats.outcome.overall.min) : '—'}; макс: ${
      stats.outcome.overall ? fmt(stats.outcome.overall.max) : '—'
    }.`,
  );
  lines.push(
    `- База: ${
      stats.outcome.baseline
        ? `${fmt(stats.outcome.baseline.mean)} ${stats.outcome.unit} (n=${stats.outcome.baseline.n})`.trim()
        : '—'
    }; текущее / B: ${
      stats.outcome.current
        ? `${fmt(stats.outcome.current.mean)} ${stats.outcome.unit} (n=${stats.outcome.current.n})`.trim()
        : '—'
    }; возврат A₂: ${
      stats.outcome.withdrawal
        ? `${fmt(stats.outcome.withdrawal.mean)} ${stats.outcome.unit} (n=${stats.outcome.withdrawal.n})`.trim()
        : '—'
    }.`,
  );
  lines.push(
    `- Изменение к базе: ${
      stats.outcome.changeAbs === null
        ? '—'
        : `${signed(stats.outcome.changeAbs)} ${stats.outcome.unit} ${
            stats.outcome.changePercent === null ? '(процент не рассчитан)' : `(${signed(stats.outcome.changePercent, 1)}%)`
          }`.trim()
    }.`,
  );
  if (stats.outcome.targetValue !== null) {
    lines.push(`- Цель по результату: ${fmt(stats.outcome.targetValue)} ${stats.outcome.unit}.`);
  }
  lines.push('');

  if (stats.warnings.length) {
    lines.push('### Замечания статистики');
    for (const warning of stats.warnings) lines.push(`- ${warning}`);
    lines.push('');
  }

  if (stats.additionalOutcomes.length) {
    lines.push('## Дополнительные результаты');
    lines.push('');
    lines.push('| Результат | Замеров | Среднее | Изменение к базе | Цель |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const item of stats.additionalOutcomes) {
      const mean = item.overall ? `${fmt(item.overall.mean)} ${item.unit}`.trim() : '—';
      const change =
        item.changeAbs === null
          ? '—'
          : `${signed(item.changeAbs)} ${item.unit}`.trim() +
            (item.changePercent !== null ? ` (${signed(item.changePercent, 1)}%)` : '');
      const target = item.targetValue !== null ? `${fmt(item.targetValue)} ${item.unit}`.trim() : '—';
      lines.push(
        `| ${cell(item.name)} | ${item.n} | ${cell(mean)} | ${cell(change)} | ${cell(target)} |`,
      );
    }
    lines.push('');
  }

  lines.push('## Сравнение с периодом до старта');
  lines.push('');
  if (stats.retrospective) {
    lines.push(
      `Период до старта: ${stats.retrospective.startDate} — ${stats.retrospective.endDate} (${stats.retrospective.days} дн.).`,
    );
    lines.push('');
    for (const item of stats.retrospective.outcomes) {
      if (item.before && item.current) {
        lines.push(
          `- ${item.name}: до старта ${fmt(item.before.mean)} ${item.unit} (n=${item.before.n}) → сейчас ${fmt(item.current.mean)} ${item.unit}${
            item.changeAbs !== null ? `; изменение ${signed(item.changeAbs)} ${item.unit}` : ''
          }${item.changePercent !== null ? ` (${signed(item.changePercent, 1)}%)` : ''}.`,
        );
      } else {
        lines.push(
          `- ${item.name}: ${
            item.n === 0 ? 'нет данных приложения за период до старта' : 'пока мало данных для сравнения'
          }.`,
        );
      }
    }
    lines.push('');
    lines.push('Сравнение описательное: прошлые данные могли собираться иначе, оно не говорит о причинности.');
  } else {
    lines.push('Окно сравнения до старта не задано (0 дней).');
  }
  lines.push('');

  lines.push('## Факторы и связи');
  lines.push('');
  if (!stats.factors.length) {
    lines.push('Факторы не заданы.');
  } else {
    for (const factor of stats.factors) {
      lines.push(...factorBlock(factor, experiment, weightKg));
      lines.push('');
    }
  }

  lines.push('## Исказители и чувствительность');
  lines.push('');
  if (stats.confounders.days > 0) {
    lines.push(
      `Дней с исказителями: ${stats.confounders.days}; отметок: ${stats.confounders.totalMarks}.`,
    );
    for (const item of stats.confounders.items) {
      lines.push(
        `- ${item.label}: ${item.days} дн., из них с замером результата ${item.outcomeDays}${
          item.outcomeMean !== null ? `; среднее результата ${fmt(item.outcomeMean)}` : ''
        }.`,
      );
    }
  } else {
    lines.push('Исказители не отмечены.');
  }
  lines.push('');
  lines.push(
    stats.sensitivity.insufficientData
      ? `Без явных исказителей: ${stats.sensitivity.note || 'данных пока мало'}.`
      : `Без явных исказителей (исключено дней: ${stats.sensitivity.excludedDays}): замеров ${stats.sensitivity.outcomeN}${
          stats.sensitivity.overall
            ? `; среднее ${fmt(stats.sensitivity.overall.mean)} ${stats.outcome.unit}`
            : ''
        }${
          stats.sensitivity.changeAbs !== null
            ? `; изменение ${signed(stats.sensitivity.changeAbs)} ${stats.outcome.unit}`
            : ''
        }${stats.sensitivity.changePercent !== null ? ` (${signed(stats.sensitivity.changePercent, 1)}%)` : ''}.`,
  );
  lines.push('');
  lines.push(
    'Дни с исказителями не исключаются из основной статистики: дополнительный расчёт без явных исказителей показан отдельно.',
  );
  lines.push('');

  lines.push('## Фазы');
  lines.push('');
  lines.push('| Фаза | Тип | Даты | Дней | Отмечено | Среднее результата |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const phase of stats.phases) {
    lines.push(
      `| ${cell(phase.label)} | ${phase.role} | ${phase.startDate} — ${phase.endDate} | ${phase.days} | ${phase.loggedDays} | ${
        phase.outcome ? `${fmt(phase.outcome.mean)} ${stats.outcome.unit}`.trim() : '—'
      } |`,
    );
  }
  lines.push('');

  if (series) {
    lines.push(...seriesBlock(series));
  }

  if (options.bundleExperiments && options.bundleExperiments.length > 0) {
    lines.push('## Пакет исследований');
    lines.push('');
    lines.push('Исследования одного пакета (общий фон и совокупный эффект):');
    for (const item of options.bundleExperiments) {
      lines.push(
        `- «${item.title}»: ${EXPERIMENT_STATUS_LABELS[item.status] || item.status}; ${item.startDate} — ${item.endDate}.`,
      );
    }
    lines.push('');
  }

  lines.push('## Пересечения с другими исследованиями');
  lines.push('');
  const conflicts = Array.isArray(options.conflicts) ? options.conflicts : [];
  const acknowledged = Array.isArray(options.acknowledgedConflicts) ? options.acknowledgedConflicts : [];
  if (!conflicts.length && !acknowledged.length) {
    lines.push('Активных пересечений нет.');
  } else {
    for (const conflict of conflicts) {
      lines.push(
        `- Открытое пересечение: ${conflict.title} (${conflict.overlapStart} — ${conflict.overlapEnd}, ${conflict.overlapDays} дн.). ${conflict.reason}`,
      );
    }
    for (const conflict of acknowledged) {
      const decision = experiment.conflictDecisions?.[conflict.id];
      lines.push(
        `- Решение по пересечению «${conflict.title}»: ${
          decision?.option === 'alternate' ? 'чередовать вручную' : 'оставить параллельно'
        }${decision?.date ? ` (от ${decision.date})` : ''}; даты исследований не менялись.`,
      );
    }
  }
  lines.push('');
  lines.push(
    'Отчёт собран по реальным замерам приложения и сохранённым заметкам. Это личное наблюдение N=1: корреляции и различия описательны и не означают причинность.',
  );
  lines.push('');
  return lines.join('\n');
}
