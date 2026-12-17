import React, { useState } from 'react';
import { Calculator, Info, RotateCcw, Scale } from 'lucide-react';
import type { UserProfile } from '../types';
import { calculateOneRepMax } from '../utils/oneRepMax';
import { bodyWeightAt, formatProgressNumber } from '../lib/progress';
import { ProgressNumberStepper } from './ProgressNumberStepper';

interface OneRepMaxCalculatorProps {
  user?: UserProfile;
  /** Оставлено для совместимости: упражнение теперь не выбирается. */
  exerciseNames?: string[];
  initialExerciseName?: string;
  manualOneRepMax?: number;
  /** Сохранить расчёт в историю прогресса. */
  onAddToProgress?: (oneRepMaxKg: number) => void;
}

type CalculatorMode = 'weighted' | 'bodyweight';

export const OneRepMaxCalculator: React.FC<OneRepMaxCalculatorProps> = ({ user, onAddToProgress }) => {
  const [mode, setMode] = useState<CalculatorMode>('weighted');
  const [weight, setWeight] = useState(105);
  const [reps, setReps] = useState(9);
  const [bodyWeightKg, setBodyWeightKg] = useState(() => bodyWeightAt(user, Date.now()));

  const effectiveBodyWeight = bodyWeightKg > 0 ? bodyWeightKg : 75;
  const useBodyweight = mode === 'bodyweight';
  const totalLoad = useBodyweight
    ? Math.round((effectiveBodyWeight + weight) * 10) / 10
    : Math.round(weight * 10) / 10;
  const calc = calculateOneRepMax(totalLoad, reps);
  const addedAtOneRm = useBodyweight
    ? Math.max(0, Math.round((calc.honestConsensus - effectiveBodyWeight) * 10) / 10)
    : calc.honestConsensus;
  const percentages = calc.percentages.filter(
    (item) => item.percentage >= 70 && item.percentage <= 100,
  );

  const reset = () => {
    setWeight(useBodyweight ? 20 : 100);
    setReps(5);
    setBodyWeightKg(bodyWeightAt(user, Date.now()));
  };

  return (
    <div id="one-rm-calculator" className="space-y-4">
      <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-4">
        <div className="mb-3 flex items-center gap-2">
          <Calculator className="h-5 w-5 text-emerald-400" />
          <div>
            <h3 className="text-sm font-bold text-slate-100">Калькулятор 1ПМ</h3>
            <p className="text-[11px] text-slate-400">
              Свободный вес или «Свой вес + отягощение»: тело на 100%, доп. вес сверху.
            </p>
          </div>
        </div>

        <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl border border-[#1e293b] bg-[#0d151c] p-1">
          <button
            id="one-rm-mode-weighted"
            type="button"
            onClick={() => setMode('weighted')}
            className={`rounded-lg px-2 py-2 text-[11px] font-bold transition-all ${
              mode === 'weighted'
                ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Свободный вес
          </button>
          <button
            id="one-rm-mode-bodyweight"
            type="button"
            onClick={() => setMode('bodyweight')}
            className={`rounded-lg px-2 py-2 text-[11px] font-bold transition-all ${
              mode === 'bodyweight'
                ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Свой вес + доп. отягощение
          </button>
        </div>

        {useBodyweight && (
          <p className="mb-3 rounded-lg border border-cyan-500/20 bg-cyan-500/5 px-2.5 py-1.5 text-[10px] leading-snug text-cyan-200">
            Свой вес + отягощение: тело учитывается на 100%, дополнительный вес — сверху.
          </p>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {useBodyweight ? 'Доп. вес' : 'Вес снаряда'}
            </span>
            <ProgressNumberStepper
              id="one-rm-weight"
              value={weight}
              onChange={setWeight}
              step={2.5}
              min={0}
              max={600}
              suffix="кг"
              ariaLabel={useBodyweight ? 'Дополнительный вес' : 'Вес снаряда'}
            />
          </div>
          <div>
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Повторения
            </span>
            <ProgressNumberStepper
              id="one-rm-reps"
              value={reps}
              onChange={setReps}
              step={1}
              min={1}
              max={50}
              suffix="повт"
              ariaLabel="Чистые повторения"
            />
          </div>
        </div>

        {useBodyweight && (
          <div className="mt-3 rounded-xl border border-[#223442] bg-[#0d151c] p-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
              <Scale className="h-3.5 w-3.5 text-cyan-400" />
              Собственный вес
            </div>
            <ProgressNumberStepper
              id="one-rm-bodyweight"
              value={bodyWeightKg}
              onChange={setBodyWeightKg}
              step={0.5}
              min={20}
              max={300}
              suffix="кг"
              ariaLabel="Собственный вес"
            />
            <p className="mt-1.5 text-[10px] leading-snug text-slate-500">
              Подставлен ближайший замер веса тела из профиля. При необходимости поправьте.
            </p>
          </div>
        )}

        <div className="mt-4 rounded-xl border border-emerald-500/40 bg-gradient-to-r from-emerald-950/70 to-teal-950/70 p-4 text-center">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
            Расчётный 1ПМ
          </div>
          <div id="one-rm-result" className="my-1 font-mono text-3xl font-extrabold text-emerald-400">
            {formatProgressNumber(calc.honestConsensus)}{' '}
            <span className="text-sm font-normal text-slate-300">кг</span>
          </div>
          {mode === 'bodyweight' ? (
            <div className="space-y-0.5 text-[11px] text-slate-300">
              <div>
                {formatProgressNumber(effectiveBodyWeight)} кг тело + {formatProgressNumber(weight)} кг
                ={' '}
                <strong className="font-mono text-emerald-300">
                  {formatProgressNumber(totalLoad)} кг
                </strong>
              </div>
              <div>
                Доп. вес на 1ПМ:{' '}
                <strong className="font-mono text-cyan-300">
                  {formatProgressNumber(addedAtOneRm)} кг
                </strong>
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-slate-300">
              {formatProgressNumber(weight)} кг × {reps} повт.
            </div>
          )}
          {onAddToProgress && (
            <button
              type="button"
              onClick={() => onAddToProgress(calc.honestConsensus)}
              className="mt-2 w-full rounded-lg border border-emerald-400/40 bg-emerald-500/15 py-1.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/25"
            >
              Добавить 1ПМ в прогресс
            </button>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between">
          <div className="flex items-center gap-1 text-[10px] text-slate-500">
            <Info className="h-3 w-3" />
            Среднее по Epley, Brzycki и Lander
          </div>
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1 rounded-lg border border-[#263546] px-2 py-1 text-[10px] font-semibold text-slate-400 hover:text-slate-200"
          >
            <RotateCcw className="h-3 w-3" />
            Сброс
          </button>
        </div>

        <div className="mt-4 border-t border-[#1e293b] pt-3">
          <span className="mb-2 block text-[10px] font-bold uppercase text-slate-400">
            Сравнение формул
          </span>
          <div className="grid grid-cols-3 gap-2 text-xs font-mono">
            {[
              ['Epley', calc.epley],
              ['Brzycki', calc.brzycki],
              ['Lander', calc.lander],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg bg-[#16202a] p-2 text-center">
                <div className="text-[10px] text-slate-400">{label}</div>
                <div className="font-bold text-slate-200">{formatProgressNumber(Number(value))} кг</div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-4 border-t border-[#1e293b] pt-3">
          <span className="mb-2 block text-[10px] font-bold uppercase text-slate-400">
            Тренировочные зоны, % от 1ПМ
          </span>
          <div className="grid grid-cols-4 gap-2 text-xs font-mono">
            {percentages.map((item) => {
              const extra = useBodyweight
                ? Math.max(0, Math.round((item.weight - effectiveBodyWeight) * 10) / 10)
                : null;
              return (
                <div
                  key={item.percentage}
                  className="rounded-lg border border-[#1e2a38] bg-[#141d26] p-2 text-center"
                >
                  <div className="text-[10px] font-bold text-emerald-400">{item.percentage}%</div>
                  <div className="font-bold text-slate-100">{formatProgressNumber(item.weight)} кг</div>
                  {extra !== null && (
                    <div className="text-[10px] text-cyan-300">+{formatProgressNumber(extra)} кг</div>
                  )}
                  <div className="text-[10px] text-slate-400">~{item.targetReps} повт.</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
