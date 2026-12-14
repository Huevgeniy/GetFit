import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Clock,
  Copy,
  Dumbbell,
  Plus,
  Save,
  Sparkles,
  Star,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  CompletedSet,
  ProgressVariant,
  ProgressVariantKind,
  UserProfile,
  WorkoutPlan,
  WorkoutRecord,
} from '../types';
import type { ParsedEntryDraft } from '../lib/entryParser';
import { calculateNormalizedReps, calculateOneRepMax } from '../utils/oneRepMax';
import {
  bodyWeightAt,
  bodyweightInfoForExercise,
  createProgressVariant,
  dateKeyToTimestamp,
  todayKey,
} from '../lib/progress';
import { ProgressNumberStepper } from './ProgressNumberStepper';
import { ProgressVariantPicker } from './ProgressVariantPicker';
import { AiEntryModal } from './AiEntryModal';

interface FullWorkoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  user?: UserProfile;
  variants: ProgressVariant[];
  initialDraft?: ParsedEntryDraft;
  onCreateVariant?: (name: string, kind: ProgressVariantKind) => ProgressVariant | undefined;
  /** Если ИИ распознал комплекс/кардио — открыть соответствующую форму. */
  onOpenPerformanceDraft?: (draft: ParsedEntryDraft) => void;
  onSave: (record: WorkoutRecord, template?: WorkoutPlan) => void;
}

interface DraftSet {
  id: string;
  weight: string;
  reps: string;
  restSeconds: string;
  isKey: boolean;
}

interface DraftExercise {
  id: string;
  variantId?: string;
  name: string;
  bodyWeightKg: number;
  quickInput: string;
  sets: DraftSet[];
}

const makeId = (prefix: string): string =>
  `${prefix}_${Date.now()}_${Math.floor(Math.random() * 1_000_000)}`;

const makeSet = (overrides: Partial<DraftSet> = {}): DraftSet => ({
  id: makeId('set'),
  weight: '',
  reps: '8',
  restSeconds: '90',
  isKey: false,
  ...overrides,
});

const makeExercise = (name = '', bodyWeightKg = 75): DraftExercise => ({
  id: makeId('ex'),
  name,
  variantId: undefined,
  bodyWeightKg,
  quickInput: '',
  sets: [makeSet({ isKey: true })],
});

const parseQuickSets = (text: string): Array<{ weight: number; reps: number }> => {
  const result: Array<{ weight: number; reps: number }> = [];
  const chunks = text.split(/[,;\n]+|\s{2,}/).map((chunk) => chunk.trim()).filter(Boolean);
  for (const chunk of chunks) {
    const match = chunk
      .replace(',', '.')
      .match(/(\d+(?:\.\d+)?)\s*(?:кг|kg)?\s*(?:x|×|\*|на)\s*(\d+)/i);
    if (match) {
      const weight = Number(match[1]);
      const reps = Number(match[2]);
      if (Number.isFinite(weight) && weight >= 0 && reps > 0) result.push({ weight, reps });
    }
  }
  return result;
};

export const FullWorkoutModal: React.FC<FullWorkoutModalProps> = ({
  isOpen,
  onClose,
  user,
  variants,
  initialDraft,
  onCreateVariant,
  onOpenPerformanceDraft,
  onSave,
}) => {
  const [title, setTitle] = useState('Тренировка');
  const [dateKey, setDateKey] = useState(todayKey());
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [exercises, setExercises] = useState<DraftExercise[]>([makeExercise()]);
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [isAiOpen, setIsAiOpen] = useState(false);

  const defaultBodyweight = useMemo(() => bodyWeightAt(user, Date.now()), [user]);

  const applyDraft = (draft: ParsedEntryDraft) => {
    if (draft.kind === 'complex' || draft.kind === 'cardio') {
      if (onOpenPerformanceDraft) onOpenPerformanceDraft(draft);
      else setError('Это комплекс или кардио — откройте форму «Кардио / комплекс».');
      return;
    }
    const draftExercises = draft.exercises || [];
    if (draftExercises.length > 0) {
      setExercises(
        draftExercises.map((exercise) => ({
          ...makeExercise(exercise.name, defaultBodyweight),
          sets: exercise.sets.map((set, index) =>
            makeSet({
              weight: set.weightKg !== undefined ? String(set.weightKg) : '',
              reps: String(set.reps || 1),
              ...(set.restSeconds ? { restSeconds: String(set.restSeconds) } : {}),
              isKey: index === 0,
            }),
          ),
        })),
      );
    }
    if (draft.date) setDateKey(draft.date);
    if (draft.durationMinutes) setDurationMinutes(draft.durationMinutes);
    if (draft.note) setNote(draft.note);
    if (draft.title) setTitle(draft.title);
    setError('');
  };

  useEffect(() => {
    if (!isOpen) return;
    setTitle('Тренировка');
    setDateKey(todayKey());
    setDurationMinutes(45);
    setExercises([makeExercise('', bodyWeightAt(user, Date.now()))]);
    setSaveAsTemplate(false);
    setNote('');
    setError('');
    setIsAiOpen(false);
  }, [isOpen]);

  // Черновик ИИ применяем после сброса, чтобы поля остались заполненными.
  useEffect(() => {
    if (!isOpen || !initialDraft) return;
    applyDraft(initialDraft);
  }, [isOpen, initialDraft]);

  useEffect(() => {
    if (!isOpen) return;
    setExercises((prev) =>
      prev.map((exercise) =>
        exercise.bodyWeightKg > 0 ? exercise : { ...exercise, bodyWeightKg: defaultBodyweight },
      ),
    );
  }, [isOpen, defaultBodyweight]);

  const validExercises = exercises.filter(
    (exercise) =>
      exercise.name.trim() &&
      exercise.sets.some(
        (set) =>
          Number(set.reps) > 0 &&
          (bodyweightInfoForExercise(
            exercise.name,
            variants.find((variant) => variant.id === exercise.variantId),
          ) ||
            Number(set.weight) > 0),
      ),
  );

  const updateExercise = (id: string, patch: Partial<DraftExercise>) => {
    setExercises((prev) =>
      prev.map((exercise) => (exercise.id === id ? { ...exercise, ...patch } : exercise)),
    );
  };

  const updateSet = (exerciseId: string, setId: string, patch: Partial<DraftSet>) => {
    setExercises((prev) =>
      prev.map((exercise) =>
        exercise.id === exerciseId
          ? {
              ...exercise,
              sets: exercise.sets.map((set) => (set.id === setId ? { ...set, ...patch } : set)),
            }
          : exercise,
      ),
    );
  };

  const addSet = (exerciseId: string) => {
    setExercises((prev) =>
      prev.map((exercise) => {
        if (exercise.id !== exerciseId) return exercise;
        const last = exercise.sets[exercise.sets.length - 1];
        return {
          ...exercise,
          sets: [
            ...exercise.sets,
            makeSet({
              weight: last?.weight || '',
              reps: last?.reps || '8',
              restSeconds: last?.restSeconds || '90',
            }),
          ],
        };
      }),
    );
  };

  const removeSet = (exerciseId: string, setId: string) => {
    setExercises((prev) =>
      prev.map((exercise) => {
        if (exercise.id !== exerciseId) return exercise;
        const sets = exercise.sets.filter((set) => set.id !== setId);
        if (sets.length > 0 && !sets.some((set) => set.isKey)) sets[0].isKey = true;
        return { ...exercise, sets };
      }),
    );
  };

  const markKey = (exerciseId: string, setId: string) => {
    setExercises((prev) =>
      prev.map((exercise) =>
        exercise.id === exerciseId
          ? {
              ...exercise,
              sets: exercise.sets.map((set) => ({ ...set, isKey: set.id === setId })),
            }
          : exercise,
      ),
    );
  };

  const applyQuickInput = (exerciseId: string) => {
    setExercises((prev) =>
      prev.map((exercise) => {
        if (exercise.id !== exerciseId) return exercise;
        const parsed = parseQuickSets(exercise.quickInput);
        if (parsed.length === 0) return exercise;
        const placeholderOnly =
          exercise.sets.length === 1 &&
          !exercise.sets[0].weight &&
          exercise.sets[0].reps === '8';
        const existingSets = placeholderOnly ? [] : exercise.sets;
        const nextSets = parsed.map((item, index) =>
          makeSet({
            weight: String(item.weight),
            reps: String(item.reps),
            isKey: index === 0 && !existingSets.some((set) => set.isKey),
          }),
        );
        return {
          ...exercise,
          quickInput: '',
          sets: [...existingSets, ...nextSets],
        };
      }),
    );
  };

  if (!isOpen) return null;

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    if (validExercises.length === 0) {
      setError('Добавьте хотя бы одно упражнение с рабочим подходом.');
      return;
    }

    const timestamp =
      dateKey === todayKey()
        ? Date.now()
        : dateKeyToTimestamp(dateKey);
    const iso = new Date(timestamp).toISOString();
    let totalTonnageKg = 0;

    const exerciseLogs = validExercises.map((exercise) => {
      const info = bodyweightInfoForExercise(
        exercise.name,
        variants.find((variant) => variant.id === exercise.variantId),
      );
      const bodyWeightKg = info ? Math.max(0, exercise.bodyWeightKg || defaultBodyweight) : undefined;
      const factor = info?.defaultFactor ?? 0;
      const supportsOneRepMax = !info || info.supportsOneRepMax !== false;
      const usableSets = exercise.sets.filter(
        (set) => Number(set.reps) > 0 && (Boolean(info) || Number(set.weight) > 0),
      );
      const hasKey = usableSets.some((set) => set.isKey);
      const sets: CompletedSet[] = usableSets.map((set, index) => {
        const weight = Math.max(0, Number(set.weight.replace(',', '.')) || 0);
        const reps = Math.max(1, Math.round(Number(set.reps) || 1));
        const load = info ? bodyWeightKg! * factor + weight : weight;
        totalTonnageKg += load * reps;
        return {
          id: set.id,
          setNumber: index + 1,
          weight,
          reps,
          timestamp: iso,
          actualRestSeconds: Math.max(0, Number(set.restSeconds) || 0) || undefined,
          calculated1RM: supportsOneRepMax
            ? calculateOneRepMax(load, reps).honestConsensus
            : 0,
          normalizedRepsAt100kg: calculateNormalizedReps(load, reps, 100),
          isKey: hasKey ? set.isKey : index === 0,
        };
      });
      const best1RM = supportsOneRepMax
        ? sets.reduce((best, set) => Math.max(best, set.calculated1RM), 0)
        : 0;
      return {
        exerciseId: exercise.variantId || `manual_${exercise.name}`,
        variantId: exercise.variantId,
        name: exercise.name.trim(),
        bodyWeightKg,
        best1RM,
        sets,
      };
    });

    const record: WorkoutRecord = {
      id: `full_${timestamp}_${Math.floor(Math.random() * 1000)}`,
      title: title.trim() || 'Ручная тренировка',
      date: new Date(timestamp).toLocaleDateString('ru-RU', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
      startedAt: iso,
      completedAt: iso,
      durationMinutes: Math.max(0, Math.round(durationMinutes)),
      exercises: exerciseLogs,
      totalTonnageKg: Math.round(totalTonnageKg * 10) / 10,
      status: 'completed',
      source: 'full_manual',
      notes: note.trim() || undefined,
    };

    let template: WorkoutPlan | undefined;
    if (saveAsTemplate) {
      template = {
        id: `tpl_full_${Date.now()}`,
        title: record.title,
        scheduledDay: 'Любой день',
        estimatedDurationMinutes: record.durationMinutes,
        isCustomTemplate: true,
        createdAt: new Date().toISOString(),
        restBetweenExercisesMinutes: 2,
        exercises: exerciseLogs.map((exercise, index) => {
          const source = validExercises[index];
          const firstSet = source.sets.find((set) => Number(set.reps) > 0) || source.sets[0];
          return {
            id: makeId('planned'),
            name: exercise.name,
            targetSets: exercise.sets.length,
            targetReps: Math.max(1, Math.round(Number(firstSet?.reps) || 8)),
            targetWeight: Math.max(0, Number(firstSet?.weight.replace(',', '.')) || 0),
            restMinutes: Math.max(
              0.5,
              Math.round(
                (Number(firstSet?.restSeconds || 90) / 60) * 10,
              ) / 10,
            ),
            restBetweenExercisesMinutes: 2,
          };
        }),
      };
    }

    onSave(record, template);
    onClose();
  };

  return (
    <div
      id="full-workout-modal"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center"
    >
      <div className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#253342] bg-[#12181f] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 p-2 text-emerald-300">
              <Dumbbell className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">Добавить тренировку</h3>
              <p className="text-[11px] text-slate-400">
                Несколько упражнений и подходов. Только рабочие подходы, без разминки.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#1d2938] hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {initialDraft && (
          <div className="mb-3 rounded-xl border border-violet-500/30 bg-violet-500/10 p-2.5 text-[11px] leading-relaxed text-violet-100">
            Данные распознаны ИИ. Проверьте упражнения, вес и подходы, затем нажмите
            «Сохранить тренировку».
          </div>
        )}

        <button
          type="button"
          id="full-workout-ai-open"
          onClick={() => setIsAiOpen(true)}
          className="mb-3 flex w-full items-center justify-between gap-2 rounded-xl border border-violet-500/30 bg-violet-500/8 px-3 py-2 text-left text-[11px] font-bold text-violet-200 hover:bg-violet-500/12"
        >
          <span className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" />
            Записать тренировку текстом
          </span>
          <span className="text-[10px] font-normal text-violet-300/70">
            «жим 80 на 8, 3 подхода»
          </span>
        </button>

        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_150px_130px]">
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Название тренировки
              </span>
              <input
                id="full-workout-title"
                type="text"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 text-sm font-semibold text-slate-100 outline-none focus:border-emerald-500"
              />
            </label>
            <label className="block">
              <span className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <Calendar className="h-3 w-3" />
                Дата
              </span>
              <input
                id="full-workout-date"
                type="date"
                max={todayKey()}
                value={dateKey}
                onChange={(event) => setDateKey(event.target.value)}
                className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 text-sm font-semibold text-slate-100 outline-none focus:border-emerald-500"
              />
            </label>
            <div>
              <span className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <Clock className="h-3 w-3" />
                Длительность
              </span>
              <ProgressNumberStepper
                id="full-workout-duration"
                value={durationMinutes}
                onChange={setDurationMinutes}
                step={5}
                min={0}
                max={360}
                suffix="мин"
                ariaLabel="Длительность тренировки"
              />
            </div>
          </div>

          <div className="space-y-3">
            {exercises.map((exercise, exerciseIndex) => {
              const info = bodyweightInfoForExercise(
                exercise.name,
                variants.find((variant) => variant.id === exercise.variantId),
              );
              return (
                <div
                  key={exercise.id}
                  className="rounded-xl border border-[#223040] bg-[#0e151c] p-3"
                >
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <ProgressVariantPicker
                        variants={variants}
                        value={exercise.name}
                        selectedVariantId={exercise.variantId}
                        onChange={(text) =>
                          updateExercise(exercise.id, { name: text, variantId: undefined })
                        }
                        onSelect={(variant) =>
                          updateExercise(exercise.id, {
                            name: variant.name,
                            variantId: variant.id,
                          })
                        }
                        onCreate={(createdName, createdKind) => {
                          const created = onCreateVariant
                            ? onCreateVariant(createdName, createdKind)
                            : createProgressVariant(createdName, createdKind);
                          updateExercise(exercise.id, {
                            name: created.name,
                            variantId: created.id,
                          });
                          return created;
                        }}
                        inputId={`full-workout-exercise-${exerciseIndex}`}
                        listId={`full-workout-exercise-list-${exerciseIndex}`}
                        kindFilter={['strength', 'bodyweight']}
                        label={`Упражнение ${exerciseIndex + 1}`}
                        placeholder="Жим лёжа, подтягивания…"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setExercises((prev) => prev.filter((item) => item.id !== exercise.id))
                      }
                      disabled={exercises.length <= 1}
                      className="mt-5 rounded-lg border border-[#2a3a4b] p-2 text-slate-400 hover:text-rose-300 disabled:opacity-30"
                      aria-label="Удалить упражнение"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {info && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-cyan-500/20 bg-cyan-500/5 px-2.5 py-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-200">
                        Вес тела
                      </span>
                      <div className="w-28">
                        <ProgressNumberStepper
                          id={`full-workout-bodyweight-${exerciseIndex}`}
                          value={exercise.bodyWeightKg || defaultBodyweight}
                          onChange={(value) => updateExercise(exercise.id, { bodyWeightKg: value })}
                          step={0.5}
                          min={20}
                          max={300}
                          suffix="кг"
                          ariaLabel="Вес тела"
                        />
                      </div>
                      <span className="text-[10px] text-slate-500">
                        Вес учитывается автоматически; в подходах указывайте доп. отягощение.
                      </span>
                    </div>
                  )}

                  <div className="mt-2 flex gap-1.5">
                    <div className="relative min-w-0 flex-1">
                      <Zap className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-amber-400" />
                      <input
                        id={`full-workout-quick-${exerciseIndex}`}
                        type="text"
                        value={exercise.quickInput}
                        onChange={(event) =>
                          updateExercise(exercise.id, { quickInput: event.target.value })
                        }
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            applyQuickInput(exercise.id);
                          }
                        }}
                        placeholder="Быстрый ввод: 100x5, 100x5, 95x8"
                        className="w-full rounded-lg border border-[#2a3a4b] bg-[#131d26] py-1.5 pl-8 pr-2 text-[11px] text-slate-200 outline-none focus:border-amber-500/60"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => applyQuickInput(exercise.id)}
                      className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[10px] font-bold text-amber-200"
                    >
                      Ввести
                    </button>
                  </div>

                  <div className="mt-2 grid grid-cols-[42px_1fr_1fr_1fr_28px_28px] items-center gap-1.5 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <span>№</span>
                    <span>Вес, кг</span>
                    <span>Повторы</span>
                    <span>Отдых, сек</span>
                    <span>Ключ</span>
                    <span />
                  </div>
                  <div className="space-y-1">
                    {exercise.sets.map((set, setIndex) => (
                      <div
                        key={set.id}
                        className="grid grid-cols-[42px_1fr_1fr_1fr_28px_28px] items-center gap-1.5 rounded-lg bg-[#111a23] px-1 py-1"
                      >
                        <span className="text-center font-mono text-[10px] text-slate-500">
                          {setIndex + 1}
                        </span>
                        <input
                          id={`full-workout-weight-${exerciseIndex}-${setIndex}`}
                          type="number"
                          min={0}
                          step={0.5}
                          value={set.weight}
                          onChange={(event) =>
                            updateSet(exercise.id, set.id, { weight: event.target.value })
                          }
                          placeholder="0"
                          className="w-full rounded-md border border-[#263546] bg-[#18232f] px-2 py-1 font-mono text-xs text-slate-100 outline-none focus:border-emerald-500"
                        />
                        <input
                          id={`full-workout-reps-${exerciseIndex}-${setIndex}`}
                          type="number"
                          min={1}
                          value={set.reps}
                          onChange={(event) =>
                            updateSet(exercise.id, set.id, { reps: event.target.value })
                          }
                          className="w-full rounded-md border border-[#263546] bg-[#18232f] px-2 py-1 font-mono text-xs text-slate-100 outline-none focus:border-emerald-500"
                        />
                        <input
                          id={`full-workout-rest-${exerciseIndex}-${setIndex}`}
                          type="number"
                          min={0}
                          step={15}
                          value={set.restSeconds}
                          onChange={(event) =>
                            updateSet(exercise.id, set.id, { restSeconds: event.target.value })
                          }
                          className="w-full rounded-md border border-[#263546] bg-[#18232f] px-2 py-1 font-mono text-xs text-slate-100 outline-none focus:border-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={() => markKey(exercise.id, set.id)}
                          title="Сделать ключевым"
                          aria-label="Сделать ключевым"
                          className={`rounded-md p-1 ${
                            set.isKey ? 'text-amber-400' : 'text-slate-600 hover:text-amber-300'
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${set.isKey ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSet(exercise.id, set.id)}
                          aria-label="Удалить подход"
                          className="rounded-md p-1 text-slate-600 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => addSet(exercise.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#2a3a4b] px-2 py-1 text-[10px] font-bold text-slate-300 hover:bg-[#18232f]"
                    >
                      <Plus className="h-3 w-3" />
                      Подход
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExercises((prev) => {
                          const source = prev.find((item) => item.id === exercise.id);
                          if (!source) return prev;
                          const copy: DraftExercise = {
                            ...source,
                            id: makeId('ex'),
                            variantId: source.variantId,
                            sets: source.sets.map((set, index) => ({
                              ...set,
                              id: makeId('set'),
                              isKey: index === 0,
                            })),
                          };
                          const index = prev.findIndex((item) => item.id === exercise.id);
                          return [...prev.slice(0, index + 1), copy, ...prev.slice(index + 1)];
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#2a3a4b] px-2 py-1 text-[10px] font-bold text-slate-300 hover:bg-[#18232f]"
                    >
                      <Copy className="h-3 w-3" />
                      Дублировать
                    </button>
                    <span className="self-center text-[10px] text-slate-500">
                      Отдых сохраняется и показывается при сравнении.
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            id="full-workout-add-exercise"
            onClick={() => setExercises((prev) => [...prev, makeExercise('', defaultBodyweight)])}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/8 px-3 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-500/12"
          >
            <Plus className="h-4 w-4" />
            Добавить упражнение
          </button>

          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Заметка к тренировке
            </span>
            <input
              id="full-workout-note"
              type="text"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Самочувствие, условия, техника"
              className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
            />
          </label>

          <label className="flex items-center justify-between gap-2 rounded-xl border border-[#263546] bg-[#141d26] px-3 py-2 text-[11px] font-semibold text-slate-200">
            <span className="flex items-center gap-1.5">
              <Save className="h-3.5 w-3.5 text-emerald-400" />
              Сохранить как шаблон
            </span>
            <input
              id="full-workout-save-template"
              type="checkbox"
              checked={saveAsTemplate}
              onChange={(event) => setSaveAsTemplate(event.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
          </label>

          {error && <p className="text-[11px] font-semibold text-rose-300">{error}</p>}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-[#263546] px-3 py-2 text-xs font-bold text-slate-300 hover:bg-[#1a2532]"
            >
              Отмена
            </button>
            <button
              id="full-workout-save"
              type="submit"
              disabled={validExercises.length === 0}
              className="flex-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-40"
            >
              Сохранить тренировку
            </button>
          </div>
          <p className="text-[10px] text-slate-500">
            Разминка не входит в запись: сохраняются только рабочие подходы. Один подход может
            обновить сразу несколько рекордов профиля.
          </p>
        </form>
      </div>

      <AiEntryModal
        isOpen={isAiOpen}
        onClose={() => setIsAiOpen(false)}
        context="workout"
        user={user}
        title="Тренировка текстом"
        placeholder="Жим лёжа 80 кг на 8, 3 подхода; присед 100 на 5, 4 подхода; вчера"
        applyLabel="Заполнить тренировку"
        onApply={(draft) => applyDraft(draft)}
      />
    </div>
  );
};
