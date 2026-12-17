import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  Dumbbell,
  Info,
  ShieldAlert,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import type { UserProfile } from '../types';
import {
  CATEGORY_LABELS,
  DIFFICULTY_LABELS,
  DISCLAIMER,
  EQUIPMENT_LABELS,
  MUSCLES,
  MuscleId,
  SOURCES,
  TechniqueExercise,
} from '../lib/exerciseTechnique';
import { OneRepMaxCalculator } from './OneRepMaxCalculator';

interface ExerciseTechniqueSheetProps {
  exercise: TechniqueExercise;
  user?: UserProfile;
  onClose: () => void;
  onBack?: () => void;
  onAddOneRepMaxToProgress?: (exerciseName: string, oneRepMaxKg: number) => void;
}

const riskTone = (level: 'info' | 'caution' | 'warning'): string => {
  if (level === 'warning') return 'border-rose-500/30 bg-rose-500/5 text-rose-200';
  if (level === 'caution') return 'border-amber-500/30 bg-amber-500/5 text-amber-200';
  return 'border-cyan-500/25 bg-cyan-500/5 text-cyan-200';
};

const riskIcon = (level: 'info' | 'caution' | 'warning') => {
  if (level === 'warning') return AlertTriangle;
  if (level === 'caution') return AlertCircle;
  return Info;
};

const MuscleTags: React.FC<{ ids: MuscleId[]; tone: string }> = ({ ids, tone }) => (
  <div className="flex flex-wrap gap-1">
    {ids.map((id) => (
      <span
        key={id}
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${tone}`}
      >
        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: MUSCLES[id].color }} />
        {MUSCLES[id].label}
      </span>
    ))}
  </div>
);

export const ExerciseTechniqueSheet: React.FC<ExerciseTechniqueSheetProps> = ({
  exercise,
  user,
  onClose,
  onBack,
  onAddOneRepMaxToProgress,
}) => {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div
      className="fixed inset-0 z-[85] flex items-start justify-center overflow-y-auto bg-black/85 p-3 backdrop-blur-sm"
      id="tour-body-technique"
      role="dialog"
      aria-modal="true"
      aria-label={`Техника: ${exercise.name}`}
      onClick={onClose}
    >
      <div
        className="my-3 w-full max-w-lg space-y-3 rounded-2xl border border-[#263a4a] bg-[#0d151c] p-3 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack || onClose}
            className="inline-flex items-center gap-1 rounded-lg border border-[#263a4a] px-2 py-1.5 text-[10px] font-bold text-slate-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {onBack ? 'К библиотеке' : 'Назад'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#18232f] text-slate-400 hover:text-white"
            aria-label="Закрыть технику"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-950/40 via-[#0f1b22] to-cyan-950/20 p-3.5">
          <div className="flex items-start gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/10 text-emerald-300">
              <Dumbbell className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-black tracking-tight text-slate-100">{exercise.name}</h2>
              <div className="mt-1 flex flex-wrap gap-1">
                <span className="rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                  {CATEGORY_LABELS[exercise.category]}
                </span>
                <span className="rounded-full border border-[#2b3d51] bg-[#0b131a] px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                  {EQUIPMENT_LABELS[exercise.equipment]}
                </span>
                <span className="rounded-full border border-violet-500/25 bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold text-violet-300">
                  {DIFFICULTY_LABELS[exercise.difficulty]}
                </span>
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-300">{exercise.summary}</p>
        </div>

        <div className="rounded-2xl border border-[#223442] bg-[#0d151c] p-3">
          <div className="flex items-center gap-1.5">
            <Target className="h-4 w-4 text-emerald-400" />
            <span className="text-xs font-bold text-slate-200">Какие мышцы работают</span>
          </div>
          <div className="mt-2 space-y-2">
            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300/80">Основные</div>
              <MuscleTags ids={exercise.primary} tone="border-emerald-500/30 bg-emerald-500/8 text-emerald-200" />
            </div>
            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-cyan-300/80">Вспомогательные</div>
              <MuscleTags ids={exercise.secondary} tone="border-cyan-500/25 bg-cyan-500/5 text-cyan-200" />
            </div>
            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Стабилизаторы</div>
              <MuscleTags ids={exercise.stabilizers} tone="border-[#2b3d51] bg-[#0b131a] text-slate-400" />
            </div>
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-slate-600">
            Это роли мышц в движении, а не проценты активации: точную работу мышц можно измерить только в лаборатории.
          </p>
        </div>

        <div className="rounded-2xl border border-[#223442] bg-[#0d151c] p-3">
          <div className="flex items-center gap-1.5">
            <Info className="h-4 w-4 text-cyan-400" />
            <span className="text-xs font-bold text-slate-200">Как выполнять</span>
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-slate-300">{exercise.setup}</p>
          <ol className="mt-2 space-y-1.5">
            {exercise.execution.map((step, index) => (
              <li key={step} className="flex items-start gap-1.5 text-[10px] leading-snug text-slate-400">
                <span className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-cyan-500/15 text-[10px] font-black text-cyan-300">
                  {index + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            <div className="rounded-lg border border-[#1f303d] bg-[#091117] px-2 py-1.5">
              <div className="text-[7px] uppercase tracking-wider text-slate-600">Дыхание</div>
              <div className="mt-0.5 text-[10px] leading-snug text-slate-400">{exercise.breathing}</div>
            </div>
            <div className="rounded-lg border border-[#1f303d] bg-[#091117] px-2 py-1.5">
              <div className="text-[7px] uppercase tracking-wider text-slate-600">Темп</div>
              <div className="mt-0.5 text-[10px] leading-snug text-slate-400">{exercise.tempo}</div>
            </div>
            <div className="rounded-lg border border-[#1f303d] bg-[#091117] px-2 py-1.5">
              <div className="text-[7px] uppercase tracking-wider text-slate-600">Амплитуда</div>
              <div className="mt-0.5 text-[10px] leading-snug text-slate-400">{exercise.rom}</div>
            </div>
          </div>
          <div className="mt-2 space-y-1">
            {exercise.mistakes.map((mistake) => (
              <div key={mistake.title} className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-2 py-1.5">
                <div className="text-[10px] font-bold text-amber-200">{mistake.title}</div>
                <div className="text-[10px] leading-snug text-amber-100/70">{mistake.text}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#223442] bg-[#0d151c] p-3">
          <div className="flex items-center gap-1.5">
            <ShieldAlert className="h-4 w-4 text-rose-400" />
            <span className="text-xs font-bold text-slate-200">Риски и что с ними делать</span>
          </div>
          <div className="mt-2 space-y-1.5">
            {exercise.risks.map((item) => {
              const Icon = riskIcon(item.level);
              return (
                <details key={item.title} className={`group rounded-xl border px-2.5 py-2 ${riskTone(item.level)}`}>
                  <summary className="flex cursor-pointer list-none items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="flex-1 text-[10px] font-bold">{item.title}</span>
                    <ChevronDown className="h-3 w-3 shrink-0 opacity-60 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="mt-1.5 space-y-1 text-[10px] leading-snug opacity-80">
                    <p>{item.text}</p>
                    <p className="font-semibold">Что снижает риск: {item.prevention}</p>
                  </div>
                </details>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-[#223442] bg-[#0d151c] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <span className="text-xs font-bold text-slate-200">Вопросы по упражнению</span>
            </div>
            <span className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold text-cyan-300">
              {exercise.faq.length} ответов
            </span>
          </div>
          <div className="mt-2 space-y-1.5">
            {exercise.faq.map((item, index) => (
              <div key={item.question} className="rounded-xl border border-[#223442] bg-[#0b131a]">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === index ? null : index)}
                  className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left"
                >
                  <span className="text-[10px] font-bold text-slate-300">{item.question}</span>
                  <ChevronDown
                    className={`h-3 w-3 shrink-0 text-slate-500 transition-transform ${openFaq === index ? 'rotate-180' : ''}`}
                  />
                </button>
                {openFaq === index && (
                  <p className="border-t border-[#1c2a36] px-2.5 py-2 text-[10px] leading-relaxed text-slate-400">
                    {item.answer}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>

        <OneRepMaxCalculator
          user={user}
          onAddToProgress={
            onAddOneRepMaxToProgress
              ? (oneRepMaxKg) => onAddOneRepMaxToProgress(exercise.name, oneRepMaxKg)
              : undefined
          }
        />

        <div className="rounded-2xl border border-[#223442] bg-[#0d151c] p-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Источники</div>
          <ul className="mt-1.5 space-y-1">
            {exercise.sources.map((key) => (
              <li key={key} className="text-[10px] leading-snug text-slate-500">
                <span className="font-semibold text-slate-400">{SOURCES[key].label}.</span>{' '}
                {SOURCES[key].note}
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[10px] leading-relaxed text-amber-200/75">
          <ShieldAlert className="mr-1 inline h-3 w-3" />
          {DISCLAIMER}
        </div>
      </div>
    </div>
  );
};
