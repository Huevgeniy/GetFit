/**
 * Проекция записей кардио и комплексов в общую историю тренировок.
 *
 * Каноническими остаются PerformanceEntry: здесь мы не сохраняем копии,
 * а строим объекты для истории, дисциплины, статистики и циклов.
 */
import type {
  CompletedSet,
  ExerciseLog,
  PerformanceEntry,
  ProgressVariant,
  UserProfile,
  WorkoutRecord,
} from '../types';
import {
  bodyweightInfoFor,
  dateKeyToTimestamp,
  formatDuration,
  performanceEntryConditions,
} from './progress';

const setTimestamp = (entry: PerformanceEntry): string => {
  const day = dateKeyToTimestamp(entry.date);
  const base = Number.isFinite(day) && day > 0 ? day : Date.parse(entry.createdAt || '');
  return new Date(Number.isFinite(base) ? base : Date.now()).toISOString();
};

const makeSet = (
  index: number,
  reps: number,
  weight: number,
  timestamp: string,
): CompletedSet => ({
  id: `set_perf_${timestamp}_${index}`,
  setNumber: index + 1,
  weight,
  reps,
  timestamp,
  calculated1RM: 0,
  normalizedRepsAt100kg: 0,
  isKey: index === 0,
});

/** Строит тренировку для истории из записи комплекса или кардио. */
export function performanceEntryToWorkoutRecord(
  entry: PerformanceEntry,
  variant?: ProgressVariant,
  user?: UserProfile,
): WorkoutRecord {
  const timestamp = setTimestamp(entry);
  const rounds = Math.max(1, entry.rounds || 1);
  const bodyWeightKg = Math.max(0, user?.currentWeight || 0);
  const exercises: ExerciseLog[] = [];
  let totalTonnageKg = 0;

  for (const component of entry.components || []) {
    if (component.kind === 'cardio') {
      const distance = component.distanceM
        ? `${Math.round((component.distanceM / 1000) * 100) / 100} км`
        : '';
      const time = component.timeSeconds ? formatDuration(component.timeSeconds) : '';
      exercises.push({
        exerciseId: `perf_${entry.id}_${component.id}`,
        name: component.name,
        sets: [],
        notes: [distance, time].filter(Boolean).join(' · ') || 'кардио',
      });
      continue;
    }
    const info = bodyweightInfoFor(component.name);
    const bodyweight = component.kind === 'bodyweight';
    const load = bodyweight
      ? bodyWeightKg * (info?.defaultFactor ?? 1) + (component.addedWeightKg || 0)
      : component.weightKg || 0;
    const addedWeight = bodyweight
      ? component.addedWeightKg || 0
      : component.weightKg || 0;
    const repsPerSet = component.reps || component.totalReps || 0;
    if (repsPerSet <= 0) continue;
    const setsPerRound = component.sets && component.reps ? component.sets : 1;
    const setCount = Math.max(1, setsPerRound * rounds);
    const sets = Array.from({ length: Math.min(setCount, 120) }, (_, index) =>
      makeSet(index, repsPerSet, addedWeight, timestamp),
    );
    totalTonnageKg += load * repsPerSet * sets.length;
    exercises.push({
      exerciseId: `perf_${entry.id}_${component.id}`,
      name: component.name,
      sets,
      best1RM: 0,
      bodyWeightKg: bodyweight ? bodyWeightKg || undefined : undefined,
    });
  }

  const titleBase = variant?.name || entry.variantName || 'Тренировка';
  const title =
    entry.kind === 'complex'
      ? `Комплекс: ${titleBase}`
      : `Кардио: ${titleBase}`;
  const conditions = performanceEntryConditions(entry);
  const notes = [conditions.summary, entry.note].filter(Boolean).join(' · ');

  return {
    id: `perf_session_${entry.id}`,
    title,
    date: entry.date,
    startedAt: timestamp,
    completedAt: timestamp,
    durationMinutes: entry.timeSeconds ? Math.max(1, Math.round(entry.timeSeconds / 60)) : 0,
    exercises,
    totalTonnageKg: Math.round(totalTonnageKg * 10) / 10,
    status: 'completed',
    source: 'performance',
    performanceEntryId: entry.id,
    performanceKind: entry.kind,
    notes,
  };
}

const sessionTime = (workout: WorkoutRecord): number => {
  const parsed = Date.parse(workout.startedAt || '');
  if (Number.isFinite(parsed)) return parsed;
  const completed = Date.parse(workout.completedAt || '');
  if (Number.isFinite(completed)) return completed;
  if (workout.date) {
    const day = Date.parse(workout.date);
    if (Number.isFinite(day)) return day;
  }
  return 0;
};

/**
 * Объединяет реальные тренировки и проекции комплексов/кардио.
 * Если тренировка уже связана с записью прогресса, проекция не дублируется.
 */
export function mergeTrainingSessions(
  pastWorkouts: WorkoutRecord[],
  performanceEntries: PerformanceEntry[] | undefined,
  variants: ProgressVariant[] | undefined,
  user?: UserProfile,
): WorkoutRecord[] {
  const linkedPerformanceIds = new Set(
    (pastWorkouts || [])
      .flatMap((workout) => [workout.performanceEntryId, workout.linkedPerformanceEntryId])
      .filter((id): id is string => Boolean(id)),
  );
  const workoutIds = new Set((pastWorkouts || []).map((workout) => workout.id));
  const projected = (performanceEntries || [])
    .filter(
      (entry) =>
        !linkedPerformanceIds.has(entry.id) &&
        !(entry.linkedWorkoutId && workoutIds.has(entry.linkedWorkoutId)),
    )
    .map((entry) => {
      const variant = (variants || []).find(
        (item) => item.id === entry.variantId || item.name === entry.variantName,
      );
      return performanceEntryToWorkoutRecord(entry, variant, user);
    });
  return [...(pastWorkouts || []), ...projected].sort(
    (a, b) => sessionTime(b) - sessionTime(a),
  );
}
