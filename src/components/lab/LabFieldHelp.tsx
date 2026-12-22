/**
 * Подпись поля мастера с кнопкой-подсказкой «?».
 * По клику под полем раскрывается короткий текст из labGuide — без нативных
 * title-подсказок, чтобы работало и на телефоне, и с клавиатуры.
 */
import React, { useId, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { LAB_FIELD_HELP, type LabFieldHelpKey } from '../../lib/labGuide';

export interface LabFieldLabelProps {
  label: React.ReactNode;
  htmlFor?: string;
  helpKey?: LabFieldHelpKey;
  className?: string;
  labelClassName?: string;
  hint?: React.ReactNode;
}

const DEFAULT_LABEL_CLASS = 'text-[10px] uppercase font-bold text-slate-400';

export const LabFieldLabel: React.FC<LabFieldLabelProps> = ({
  label,
  htmlFor,
  helpKey,
  className = '',
  labelClassName = DEFAULT_LABEL_CLASS,
  hint,
}) => {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const entry = helpKey ? LAB_FIELD_HELP[helpKey] : null;

  const labelNode = htmlFor ? (
    <label htmlFor={htmlFor} className={labelClassName}>
      {label}
    </label>
  ) : (
    <div className={labelClassName}>{label}</div>
  );

  return (
    <div className={`${className || 'mb-1'}`} data-field-help-wrap={helpKey || undefined}>
      <div className="flex items-center justify-between gap-2">
        {labelNode}
        {entry && (
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setOpen(false);
            }}
            aria-label={`Подсказка: ${entry.title}`}
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            data-field-help={helpKey}
            className={`inline-flex items-center justify-center w-5 h-5 rounded-full border transition shrink-0 -mt-0.5 ${
              open
                ? 'border-cyan-400/70 text-cyan-300 bg-cyan-500/15'
                : 'border-slate-600 text-slate-400 hover:text-cyan-300 hover:border-cyan-500/70'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {hint}
      {entry && open && (
        <div
          id={panelId}
          role="note"
          data-field-help-panel={helpKey}
          className="mt-1.5 rounded-xl border border-cyan-500/30 bg-cyan-500/[0.06] p-2.5 text-[11px] leading-relaxed text-slate-300 normal-case font-normal tracking-normal"
        >
          <div className="text-[11px] font-bold text-cyan-200 mb-0.5">{entry.title}</div>
          <p>{entry.text}</p>
          {entry.bullets && entry.bullets.length > 0 && (
            <ul className="mt-1.5 space-y-1 list-disc pl-4 text-slate-300">
              {entry.bullets.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="mt-2 text-[10px] font-bold text-cyan-300 hover:text-cyan-200"
          >
            Понятно, скрыть
          </button>
        </div>
      )}
    </div>
  );
};
