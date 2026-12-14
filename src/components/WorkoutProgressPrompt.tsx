import React from 'react';
import { BarChart3, CheckCircle2, Clock3, Layers, TrendingUp, X } from 'lucide-react';
import type { WorkoutRecord } from '../types';

interface WorkoutProgressPromptProps {
  record: WorkoutRecord | null;
  onClose: () => void;
  onOpenProgress: (target: {
    variantId?: string;
    variantName?: string;
    strengthMetric?: 'one_rep_max' | 'max_weight' | 'reps' | 'tonnage';
    repsMode?: 'total' | 'best_set';
  }) => void;
  onSaveWholeWorkout: (record: WorkoutRecord) => void;
}

export const WorkoutProgressPrompt: React.FC<WorkoutProgressPromptProps> = ({
  record,
  onClose,
  onOpenProgress,
  onSaveWholeWorkout,
}) => {
  if (!record) return null;
  const firstExercise = record.exercises?.find((exercise) => exercise.name.trim());
  const exerciseLabel = firstExercise?.name || 'первому упражнению';
  const timed = (record.durationMinutes || 0) > 0;

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center">
      <div className="w-full max-w-md rounded-2xl border border-emerald-500/30 bg-[#12181f] p-4 shadow-2xl shadow-black/50">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 p-2 text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">Тренировка сохранена</h3>
              <p className="text-[10px] leading-snug text-slate-400">
                Упражнения уже в графиках. Что открыть в «Прогрессе»?
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#1d2938] hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 rounded-xl border border-[#223040] bg-[#0d141b] px-3 py-2 text-[10px] leading-relaxed text-slate-400">
          «{record.title}» · {record.exercises.length} упр.
          {timed ? ` · ${record.durationMinutes} мин` : ''}
          <br />
          «Лучший подход» и «Все подходы» просто откроют нужный вид графика — дублей не будет.
        </p>

        <div className="mt-3 grid gap-2">
          <button
            type="button"
            onClick={() =>
              onOpenProgress({
                variantId: firstExercise?.variantId,
                variantName: firstExercise?.name,
                strengthMetric: 'reps',
                repsMode: 'best_set',
              })
            }
            className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-left text-xs font-bold text-emerald-200 hover:bg-emerald-500/15"
          >
            <TrendingUp className="h-4 w-4 shrink-0" />
            <span>
              Лучший подход
              <span className="block text-[10px] font-normal text-emerald-200/60">
                {exerciseLabel} · повторения в лучшем подходе
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              onOpenProgress({
                variantId: firstExercise?.variantId,
                variantName: firstExercise?.name,
                strengthMetric: 'reps',
                repsMode: 'total',
              })
            }
            className="flex items-center gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2.5 text-left text-xs font-bold text-cyan-200 hover:bg-cyan-500/15"
          >
            <BarChart3 className="h-4 w-4 shrink-0" />
            <span>
              Все подходы
              <span className="block text-[10px] font-normal text-cyan-200/60">
                {exerciseLabel} · общий объём за тренировку
              </span>
            </span>
          </button>

          <button
            type="button"
            disabled={!timed}
            onClick={() => onSaveWholeWorkout(record)}
            className="flex items-center gap-2 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3 py-2.5 text-left text-xs font-bold text-violet-200 hover:bg-violet-500/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Clock3 className="h-4 w-4 shrink-0" />
            <span>
              Вся тренировка
              <span className="block text-[10px] font-normal text-violet-200/60">
                {timed
                  ? 'Одна точка по общему времени'
                  : 'Нужна длительность тренировки'}
              </span>
            </span>
          </button>
        </div>

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-[#263546] px-3 py-2 text-xs font-bold text-slate-300 hover:bg-[#1a2532]"
          >
            Позже
          </button>
          <button
            type="button"
            onClick={() => onOpenProgress({})}
            className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            <Layers className="h-3.5 w-3.5" />
            Открыть прогресс
          </button>
        </div>
      </div>
    </div>
  );
};
