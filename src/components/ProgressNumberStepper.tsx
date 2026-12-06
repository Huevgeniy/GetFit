import React, { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { formatProgressNumber } from '../lib/progress';

interface ProgressNumberStepperProps {
  value: number;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  suffix?: string;
  ariaLabel: string;
  id?: string;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(value * 100) / 100));

/**
 * Явные «−» и «+» вместо нативных спиннеров: они одинаково работают
 * на компьютере и телефоне, а поле принимает и запятую, и точку.
 */
export const ProgressNumberStepper: React.FC<ProgressNumberStepperProps> = ({
  value,
  onChange,
  step = 1,
  min = 0,
  max = 9999,
  suffix,
  ariaLabel,
  id,
}) => {
  const [draft, setDraft] = useState(() => formatProgressNumber(value));

  useEffect(() => {
    setDraft(formatProgressNumber(value));
  }, [value]);

  const commit = (raw: string) => {
    const parsed = Number(raw.replace(',', '.'));
    if (!Number.isFinite(parsed)) return;
    onChange(clamp(parsed, min, max));
  };

  const changeBy = (delta: number) => {
    onChange(clamp(value + delta, min, max));
  };

  return (
    <div className="flex items-stretch overflow-hidden rounded-xl border border-[#263546] bg-[#18232f] focus-within:border-emerald-500">
      <button
        type="button"
        onClick={() => changeBy(-step)}
        disabled={value <= min}
        aria-label={`Уменьшить: ${ariaLabel}`}
        className="flex w-9 shrink-0 items-center justify-center border-r border-[#263546] text-slate-300 transition-colors hover:bg-[#223142] hover:text-emerald-300 disabled:opacity-35"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <div className="flex min-w-0 flex-1 items-center justify-center gap-1 px-1">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            commit(event.target.value);
          }}
          onBlur={() => setDraft(formatProgressNumber(value))}
          aria-label={ariaLabel}
          className="min-w-0 w-full bg-transparent py-2 text-center font-mono text-sm font-bold text-slate-100 outline-none"
        />
        {suffix && <span className="shrink-0 pr-1 text-[10px] text-slate-400">{suffix}</span>}
      </div>
      <button
        type="button"
        onClick={() => changeBy(step)}
        disabled={value >= max}
        aria-label={`Увеличить: ${ariaLabel}`}
        className="flex w-9 shrink-0 items-center justify-center border-l border-[#263546] text-slate-300 transition-colors hover:bg-[#223142] hover:text-emerald-300 disabled:opacity-35"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
