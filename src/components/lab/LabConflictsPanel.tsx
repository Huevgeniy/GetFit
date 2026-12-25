/**
 * Карточки пересечений исследований: почему может мешать и что можно сделать.
 */
import React from 'react';
import { AlertTriangle, ArrowLeftRight, CalendarClock, GitMerge, PauseCircle, ShieldAlert } from 'lucide-react';
import type { LabConflict, LabConflictOptionId } from '../../lib/labConflicts';
import { LabBadge } from './labUi';

export interface LabConflictsPanelProps {
  conflicts: LabConflict[];
  onResolve?: (conflict: LabConflict, optionId: LabConflictOptionId) => void;
  /** Компактный режим для экрана исследования. */
  compact?: boolean;
  title?: string;
}

const OPTION_ICONS: Record<LabConflictOptionId, React.ReactNode> = {
  merge: <GitMerge className="w-3 h-3" />,
  alternate: <ArrowLeftRight className="w-3 h-3" />,
  shift: <CalendarClock className="w-3 h-3" />,
  postpone: <PauseCircle className="w-3 h-3" />,
  proceed: <ShieldAlert className="w-3 h-3" />,
};

const SEVERITY_TONE: Record<LabConflict['severity'], 'amber' | 'violet' | 'slate'> = {
  high: 'amber',
  medium: 'violet',
  low: 'slate',
};

const SEVERITY_LABEL: Record<LabConflict['severity'], string> = {
  high: 'сильное пересечение',
  medium: 'умеренное пересечение',
  low: 'мягкое пересечение',
};

export const LabConflictsPanel: React.FC<LabConflictsPanelProps> = ({
  conflicts,
  onResolve,
  compact,
  title,
}) => {
  if (!conflicts || conflicts.length === 0) return null;
  return (
    <section
      data-lab-conflicts
      className={`rounded-2xl border border-amber-500/30 bg-amber-500/5 space-y-2 ${
        compact ? 'p-3' : 'p-3.5'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {title || `Пересечения исследований (${conflicts.length})`}
          </h3>
          <p className="text-[10px] text-amber-100/70 mt-0.5 leading-relaxed">
            Один фактор может влиять на другое исследование. Ниже — почему это важно и варианты действий.
          </p>
        </div>
      </div>
      <div className="space-y-2">
        {conflicts.map((conflict) => (
          <div
            key={conflict.id}
            data-conflict-id={conflict.id}
            data-conflict-kind={conflict.kind}
            data-conflict-severity={conflict.severity}
            className="p-2.5 rounded-xl bg-slate-950/70 border border-amber-500/25 space-y-1.5"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <LabBadge tone={SEVERITY_TONE[conflict.severity]}>
                {SEVERITY_LABEL[conflict.severity]}
              </LabBadge>
              <span className="text-[11px] font-bold text-white leading-snug">{conflict.title}</span>
            </div>
            <div className="text-[10px] text-slate-400">
              «{conflict.experimentTitles[0]}» и «{conflict.experimentTitles[1]}» · пересечение{' '}
              {conflict.overlapDays} дн. ({conflict.overlapStart} — {conflict.overlapEnd})
            </div>
            <p className="text-[11px] text-slate-200 leading-relaxed">{conflict.reason}</p>
            <p className="text-[11px] text-amber-100/90 leading-relaxed">
              <span className="font-semibold">Что можно сделать:</span> {conflict.recommendation}
            </p>
            {onResolve && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {conflict.options.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    data-conflict-action={option.id}
                    title={option.description}
                    onClick={() => onResolve(conflict, option.id)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition flex items-center gap-1 ${
                      option.id === 'proceed'
                        ? 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                        : option.id === 'merge'
                          ? 'bg-emerald-500/15 text-emerald-200 border-emerald-500/35 hover:bg-emerald-500/25'
                          : 'bg-amber-500/15 text-amber-200 border-amber-500/35 hover:bg-amber-500/25'
                    }`}
                  >
                    {OPTION_ICONS[option.id]}
                    {option.label}
                  </button>
                ))}
              </div>
            )}
            {!compact && onResolve && (
              <p className="text-[10px] text-slate-500 leading-relaxed">
                «Объединить» сведёт протоколы в одно исследование, «Перенести старт» сдвинет второе после первого,
                «Отложить» поставит его на паузу. Решения «Оставить параллельно» и «Чередовать» сохраняются за
                исследованием и не меняют даты: предупреждение не вернётся, пока сроки и состав пересечения те же.
                Не забудьте отмечать общий фактор как исказитель.
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
};
