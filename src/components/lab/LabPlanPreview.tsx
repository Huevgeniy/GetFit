/**
 * Итоговый экран перед запуском исследования: «что по итогу получится».
 * Пользователь видит протокол целиком, пересечения с другими исследованиями
 * и выбирает: «Начать», «Изменить что-то» или «Сохранить черновиком».
 */
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  FlaskConical,
  Pencil,
  RefreshCw,
  Save,
  Sparkles,
  Target,
} from 'lucide-react';
import type { Experiment } from '../../types';
import type { LabAppData } from '../../lib/labSources';
import { describeExperimentPlan } from '../../lib/labPlan';
import { findLabConflicts, type LabConflict, type LabConflictOptionId } from '../../lib/labConflicts';
import { LabModal, LabBadge } from './labUi';
import { LabConflictsPanel } from './LabConflictsPanel';

export interface LabPlanPreviewProps {
  experiments: Experiment[];
  existingExperiments: Experiment[];
  labData: LabAppData;
  today: string;
  onStart: (experiments: Experiment[], status: 'active' | 'draft') => Promise<void> | void;
  onEdit: (experiment: Experiment, index: number) => void;
  onClose: () => void;
  onResolveConflict?: (conflict: LabConflict, optionId: LabConflictOptionId) => void;
  /** Конфликты, которые пользователь осознанно оставил параллельно. */
  dismissedConflictIds?: string[];
}

export const LabPlanPreview: React.FC<LabPlanPreviewProps> = ({
  experiments,
  existingExperiments,
  labData,
  today,
  onStart,
  onEdit,
  onClose,
  onResolveConflict,
  dismissedConflictIds,
}) => {
  const [busy, setBusy] = useState<'active' | 'draft' | null>(null);
  const items = Array.isArray(experiments) ? experiments : [];
  const single = items.length === 1;
  const summaries = useMemo(
    () => items.map((experiment) => describeExperimentPlan(experiment, { labData, today })),
    [items, labData, today],
  );

  const conflicts = useMemo(() => {
    const newIds = new Set(items.map((item) => item.id));
    const all = [...existingExperiments.filter((item) => !newIds.has(item.id)), ...items];
    const dismissed = new Set(dismissedConflictIds || []);
    return findLabConflicts(all, { today })
      .filter((conflict) => conflict.experimentIds.some((id) => newIds.has(id)))
      .filter((conflict) => !dismissed.has(conflict.id));
  }, [existingExperiments, items, today, dismissedConflictIds]);

  const run = async (status: 'active' | 'draft') => {
    if (busy) return;
    setBusy(status);
    try {
      await onStart(items, status);
    } finally {
      setBusy(null);
    }
  };

  const footer = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <button
        type="button"
        onClick={onClose}
        disabled={Boolean(busy)}
        className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-900 text-slate-300 border border-slate-700 hover:bg-slate-800 disabled:opacity-50 transition"
      >
        Отмена
      </button>
      <button
        type="button"
        data-plan-save-draft
        onClick={() => void run('draft')}
        disabled={Boolean(busy)}
        className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 disabled:opacity-50 transition flex items-center gap-1.5"
      >
        {busy === 'draft' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
        Сохранить черновик{single ? '' : 'и'}
      </button>
      <button
        type="button"
        data-plan-start
        onClick={() => void run('active')}
        disabled={Boolean(busy)}
        className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition flex items-center gap-1.5"
      >
        {busy === 'active' ? (
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5" />
        )}
        {single ? 'Начать' : `Начать все (${items.length})`}
      </button>
    </div>
  );

  return (
    <LabModal
      title={single ? 'Что получится за исследование' : `Что получится: ${items.length} исследования`}
      subtitle="Проверьте протокол. Всё можно поправить до запуска — данные начнут собираться только после «Начать»."
      icon={<Sparkles className="w-4 h-4 text-cyan-400" />}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      footer={footer}
    >
      <div className="space-y-3" data-plan-preview>
        {items.length > 1 && (
          <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-[11px] text-cyan-100 leading-relaxed">
            Это пакет из {items.length} исследований. Их можно запустить вместе или поправить каждое отдельно.
          </div>
        )}

        {items.map((experiment, index) => {
          const plan = summaries[index];
          if (!plan) return null;
          return (
            <section
              key={`${experiment.id}-${index}`}
              data-plan-item={experiment.id}
              className="rounded-2xl bg-slate-950/70 border border-slate-800 p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-sm font-extrabold text-white leading-snug">{plan.title}</h4>
                  {plan.hypothesis && (
                    <p className="text-[11px] text-slate-300 mt-1 italic leading-relaxed">«{plan.hypothesis}»</p>
                  )}
                </div>
                <button
                  type="button"
                  data-plan-edit
                  onClick={() => onEdit(experiment, index)}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-100 border border-slate-700 hover:bg-slate-700 transition flex items-center gap-1 shrink-0"
                >
                  <Pencil className="w-3 h-3" />
                  Изменить что-то
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <LabBadge tone="violet">
                  <FlaskConical className="w-2.5 h-2.5" />
                  {plan.designLabel}
                </LabBadge>
                <LabBadge tone="cyan">
                  <CalendarRange className="w-2.5 h-2.5" />
                  {plan.periodText}
                </LabBadge>
                <LabBadge tone="slate">
                  <Bell className="w-2.5 h-2.5" />
                  {plan.remindersText}
                </LabBadge>
                {plan.seriesText && <LabBadge tone="violet">{plan.seriesText}</LabBadge>}
                {plan.cycleText && <LabBadge tone="emerald">{plan.cycleText}</LabBadge>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1">
                  <div className="text-[10px] uppercase font-bold text-cyan-400 flex items-center gap-1">
                    <Target className="w-3 h-3" />
                    Что измеряем
                  </div>
                  <div className="text-[11px] text-white font-bold">
                    🎯 {plan.primaryOutcome.name}{' '}
                    <span className="text-slate-400 font-normal">
                      ({plan.primaryOutcome.unit || 'ед.'} · {plan.primaryOutcome.sourceText})
                    </span>
                  </div>
                  {plan.primaryOutcome.targetText !== 'без цели' && (
                    <div className="text-[10px] text-slate-400">Цель: {plan.primaryOutcome.targetText}</div>
                  )}
                  {plan.additionalOutcomes.length > 0 && (
                    <div className="pt-1 space-y-1">
                      <div className="text-[10px] uppercase font-bold text-slate-500">Дополнительно</div>
                      {plan.additionalOutcomes.map((outcome, i) => (
                        <div key={`${outcome.name}-${i}`} className="text-[11px] text-slate-200 leading-snug">
                          • {outcome.name}{' '}
                          <span className="text-slate-500">
                            ({outcome.unit || 'ед.'} · {outcome.sourceText})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1">
                  <div className="text-[10px] uppercase font-bold text-violet-300 flex items-center gap-1">
                    <ClipboardList className="w-3 h-3" />
                    Что отслеживаем
                  </div>
                  {plan.factors.length === 0 && (
                    <div className="text-[11px] text-slate-500">Факторы не заданы.</div>
                  )}
                  {plan.factors.map((factor, i) => (
                    <div key={`${factor.name}-${i}`} className="text-[11px] text-slate-200 leading-snug">
                      • {factor.name}{' '}
                      <span className="text-slate-500">
                        ({factor.unit || 'ед.'} · {factor.sourceText}
                        {factor.targetText !== 'без цели' ? ` · цель: ${factor.targetText}` : ''})
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {plan.phases.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {plan.phases.map((phase) => (
                    <span
                      key={`${phase.role}-${phase.startDate}`}
                      className={`px-2 py-1 rounded-lg text-[10px] border ${
                        phase.role === 'baseline'
                          ? 'bg-cyan-500/10 border-cyan-500/25 text-cyan-200'
                          : phase.role === 'withdrawal'
                            ? 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                            : 'bg-violet-500/10 border-violet-500/25 text-violet-200'
                      }`}
                    >
                      {phase.label}: {phase.startDate} — {phase.endDate} ({phase.days} дн.)
                    </span>
                  ))}
                </div>
              )}

              <div className="space-y-1 text-[11px] text-slate-300 leading-relaxed">
                <p>
                  <span className="text-slate-500">Как сравниваем:</span> {plan.comparisonText}
                </p>
                {plan.protocolNote && (
                  <p>
                    <span className="text-slate-500">Ориентир по сроку:</span> {plan.protocolNote}
                  </p>
                )}
                {plan.compositeNote && (
                  <p className="p-2 rounded-lg bg-violet-500/10 border border-violet-500/25 text-violet-100">
                    {plan.compositeNote}
                  </p>
                )}
                {plan.warnings.length > 0 && (
                  <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/25 space-y-1">
                    {plan.warnings.map((warning, i) => (
                      <p key={i} className="text-amber-200 flex items-start gap-1.5 text-[10px] leading-relaxed">
                        <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                        {warning}
                      </p>
                    ))}
                  </div>
                )}
              </div>

              {plan.tags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {plan.tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded-full text-[10px] bg-slate-800 text-slate-300 border border-slate-700"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </section>
          );
        })}

        {conflicts.length > 0 && (
          <LabConflictsPanel
            conflicts={conflicts}
            onResolve={onResolveConflict}
            title={`Пересечения с другими исследованиями (${conflicts.length})`}
          />
        )}

        <p className="text-[10px] text-slate-500 leading-relaxed">
          После запуска данные начнут собираться из приложения и ваших отметок. Если позже понадобится изменить
          протокол, приложение оценит последствия и предложит сохранить данные или перезапустить попытку.
        </p>
      </div>
    </LabModal>
  );
};
