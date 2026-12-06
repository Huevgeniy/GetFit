import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Info, RotateCcw, Scale, Sparkles } from 'lucide-react';
import type { UserProfile } from '../types';
import { calculateOneRepMax } from '../utils/oneRepMax';
import {
  bodyWeightAt,
  bodyweightInfoFor,
  formatProgressNumber,
} from '../lib/progress';
import { ProgressNumberStepper } from './ProgressNumberStepper';

interface OneRepMaxCalculatorProps {
  user?: UserProfile;
  exerciseNames?: string[];
  initialExerciseName?: string;
  /** Ручной 1ПМ из «Тела» для выбранного упражнения. */
  manualOneRepMax?: number;
}

type CalculatorMode = 'weighted' | 'bodyweight';

export const OneRepMaxCalculator: React.FC<OneRepMaxCalculatorProps> = ({
  user,
  exerciseNames = [],
  initialExerciseName,
  manualOneRepMax,
}) => {
  const initialInfo = bodyweightInfoFor(initialExerciseName || '');
  const names = useMemo(
    () => Array.from(new Set(exerciseNames.map((name) => name.trim()).filter(Boolean))),
    [exerciseNames],
  );

  const [mode, setMode] = useState<CalculatorMode>(initialInfo ? 'bodyweight' : 'weighted');
  const [exerciseName, setExerciseName] = useState(
    initialExerciseName || names[0] || 'Жим штанги лежа',
  );
  const [weight, setWeight] = useState(105);
  const [reps, setReps] = useState(9);
  const [bodyWeightKg, setBodyWeightKg] = useState(() => bodyWeightAt(user, Date.now()));
  const [factor, setFactor] = useState(initialInfo?.defaultFactor ?? 1);

  const info = bodyweightInfoFor(exerciseName);

  useEffect(() => {
    const next = bodyweightInfoFor(exerciseName);
    if (next) setFactor(next.defaultFactor);
  }, [exerciseName]);

  const effectiveBodyWeight = bodyWeightKg > 0 ? bodyWeightKg : 75;
  const useBodyweight = mode === 'bodyweight';
  const totalLoad = useBodyweight
    ? Math.round((effectiveBodyWeight * factor + weight) * 10) / 10
    : Math.round(weight * 10) / 10;
  const calc = calculateOneRepMax(totalLoad, reps);
  const addedAtOneRm = useBodyweight
    ? Math.max(0, Math.round((calc.honestConsensus - effectiveBodyWeight * factor) * 10) / 10)
    : calc.honestConsensus;
  const percentages = calc.percentages.filter(
    (item) => item.percentage >= 70 && item.percentage <= 100,
  );

  const reset = () => {
    setWeight(useBodyweight ? 20 : 100);
    setReps(5);
    setBodyWeightKg(bodyWeightAt(user, Date.now()));
    setFactor(info?.defaultFactor ?? 1);
  };

  const applyManualOneRepMax = () => {
    if (!manualOneRepMax || manualOneRepMax <= 0) return;
    if (info) {
      setMode('bodyweight');
      setFactor(info.defaultFactor);
      setWeight(
        Math.max(0, Math.round((manualOneRepMax - effectiveBodyWeight * info.defaultFactor) * 10) / 10),
      );
    } else {
      setMode('weighted');
      setWeight(manualOneRepMax);
    }
    setReps(1);
  };

  return (
    <div id="one-rm-calculator" className="space-y-4">
      <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-4">
        <div className="mb-3 flex items-center gap-2">
          <Calculator className="h-5 w-5 text-emerald-400" />
          <div>
            <h3 className="text-sm font-bold text-slate-100">Калькулятор 1ПМ</h3>
            <p className="text-[11px] text-slate-400">
              Для штанги и для упражнений с собственным весом: подтягивания, брусья, отжимания.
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
            С отягощением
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
            Свой вес + отягощение
          </button>
        </div>

        <label className="mb-3 block">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Упражнение
          </span>
          <input
            type="text"
            list="one-rm-exercise-names"
            value={exerciseName}
            onChange={(event) => setExerciseName(event.target.value)}
            className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 text-sm font-semibold text-slate-100 outline-none focus:border-emerald-500"
            placeholder="Жим лёжа, подтягивания…"
          />
          <datalist id="one-rm-exercise-names">
            {names.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>

        {info && mode === 'weighted' && (
          <button
            type="button"
            onClick={() => setMode('bodyweight')}
            className="mb-3 flex w-full items-center justify-between gap-2 rounded-xl border border-cyan-500/25 bg-cyan-500/8 px-3 py-2 text-left text-[11px] text-cyan-200"
          >
            <span>
              Для «{info.label.toLowerCase()}» лучше считать вместе со своим весом — включить режим?
            </span>
            <span className="shrink-0 font-bold text-cyan-300">Включить</span>
          </button>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {mode === 'bodyweight' ? 'Доп. вес' : 'Вес снаряда'}
            </span>
            <ProgressNumberStepper
              id="one-rm-weight"
              value={weight}
              onChange={setWeight}
              step={2.5}
              min={0}
              max={600}
              suffix="кг"
              ariaLabel={mode === 'bodyweight' ? 'Дополнительный вес' : 'Вес снаряда'}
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

        {mode === 'bodyweight' && (
          <div className="mt-3 rounded-xl border border-[#223442] bg-[#0d151c] p-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
              <Scale className="h-3.5 w-3.5 text-cyan-400" />
              Собственный вес
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="mb-1 block text-[10px] text-slate-400">Вес тела</span>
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
              </div>
              <div>
                <span className="mb-1 block text-[10px] text-slate-400">Доля веса тела</span>
                <ProgressNumberStepper
                  id="one-rm-factor"
                  value={Math.round(factor * 100)}
                  onChange={(value) => setFactor(value / 100)}
                  step={5}
                  min={0}
                  max={100}
                  suffix="%"
                  ariaLabel="Доля веса тела"
                />
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[65, 80, 100].map((percent) => (
                <button
                  key={percent}
                  type="button"
                  onClick={() => setFactor(percent / 100)}
                  className={`rounded-lg border px-2 py-1 text-[10px] font-bold ${
                    Math.round(factor * 100) === percent
                      ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-[#263546] bg-[#101820] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {percent}%
                </button>
              ))}
              <span className="self-center text-[9px] text-slate-500">
                Брусья и подтягивания — 100%, отжимания — 65%.
              </span>
            </div>
          </div>
        )}

        {manualOneRepMax !== undefined && manualOneRepMax > 0 && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/8 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] text-amber-200">
              <Sparkles className="h-3.5 w-3.5" />
              Ручной 1ПМ из «Тела»: {formatProgressNumber(manualOneRepMax)} кг
            </div>
            <button
              type="button"
              onClick={applyManualOneRepMax}
              className="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-200"
            >
              Подставить
            </button>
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
                {formatProgressNumber(effectiveBodyWeight)} кг ×{' '}
                {Math.round(factor * 100)}% + {formatProgressNumber(weight)} кг ={' '}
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
              const extra =
                mode === 'bodyweight'
                  ? Math.max(0, Math.round((item.weight - effectiveBodyWeight * factor) * 10) / 10)
                  : null;
              return (
                <div
                  key={item.percentage}
                  className="rounded-lg border border-[#1e2a38] bg-[#141d26] p-2 text-center"
                >
                  <div className="text-[10px] font-bold text-emerald-400">{item.percentage}%</div>
                  <div className="font-bold text-slate-100">{formatProgressNumber(item.weight)} кг</div>
                  {extra !== null && (
                    <div className="text-[9px] text-cyan-300">+{formatProgressNumber(extra)} кг</div>
                  )}
                  <div className="text-[9px] text-slate-400">~{item.targetReps} повт.</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
