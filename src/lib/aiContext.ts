/**
 * Единый ИИ-контекст пользователя.
 *
 * Собирает компактный снимок данных приложения (профиль, память, тренировки,
 * питание, сон, тело, разряды, лаборатория, база знаний) и отдаёт его всем
 * ИИ-запросам: из любого раздела, глобального чата и Telegram-бота.
 * Модуль не зависит от React и браузера — его использует и сервер.
 */
import type {
  AiMemoryEntry,
  DailyNutritionRecord,
  PerformanceEntry,
  PersonalRecord,
  SleepRecord,
  SportRankState,
  UserProfile,
  WorkoutPlan,
  WorkoutRecord,
} from '../types';

export const AI_CONTEXT_VERSION = 1;
export const AI_CONTEXT_MAX_CHARS = 12000;

/** Ключи памяти ИИ, которые разрешено хранить. */
export const AI_MEMORY_FIELDS: Array<{ key: string; label: string; question?: string }> = [
  { key: 'training_days_per_week', label: 'Дней тренировок в неделю', question: 'Сколько дней в неделю готов тренироваться?' },
  { key: 'session_minutes', label: 'Длительность тренировки, мин', question: 'Сколько минут обычно есть на тренировку?' },
  { key: 'goal_priority', label: 'Приоритет целей', question: 'Если цели пересекаются, какая главная?' },
  { key: 'training_place', label: 'Где тренируешься', question: 'Зал, дом или улица?' },
  { key: 'equipment', label: 'Оборудование', question: 'Какое оборудование доступно?' },
  { key: 'favorite_exercises', label: 'Любимые упражнения', question: 'Какие упражнения любишь?' },
  { key: 'unavailable_exercises', label: 'Недоступные упражнения', question: 'Что нельзя или не хочешь делать?' },
  { key: 'protein_readiness', label: 'Готовность к белку', question: 'Готов добавить белок в рацион?' },
  { key: 'sleep_readiness', label: 'Готовность к режиму сна', question: 'Готов работать над сном?' },
  { key: 'supplements', label: 'Добавки и спортпит', question: 'Какие добавки принимаешь?' },
  { key: 'deadline', label: 'Срок цели', question: 'К какому сроку хочешь достичь цель?' },
  { key: 'current_goal', label: 'Текущая цель', question: 'Какая главная цель сейчас?' },
  { key: 'competition_date', label: 'Дата соревнований', question: 'Планируешь ли старт и когда?' },
  { key: 'pool_access', label: 'Доступ к бассейну', question: 'Есть ли бассейн и какой?' },
  { key: 'work_schedule', label: 'Рабочий график', question: 'Какой у тебя график работы/учёбы?' },
  { key: 'injuries', label: 'Травмы и ограничения', question: 'Есть ли травмы или ограничения?' },
  { key: 'weight_cut', label: 'Сгонка веса', question: 'Планируешь ли менять весовую категорию?' },
  { key: 'coach_tone', label: 'Тон общения ИИ', question: 'Какой тон подсказок удобнее?' },
  { key: 'food_preferences', label: 'Питание и ограничения', question: 'Есть ли предпочтения или ограничения в еде?' },
  { key: 'available_weights', label: 'Доступные веса и шаг', question: 'Какой шаг блинов или гантелей доступен?' },
  { key: 'sleep_quality', label: 'Сон: часы и качество', question: 'Сколько часов спишь и как оцениваешь качество сна?' },
  { key: 'experience_level', label: 'Опыт тренировок', question: 'Какой опыт в тренировках и базовых движениях?' },
  { key: 'other', label: 'Прочие факты', question: 'Другие важные детали?' },
];

const AI_MEMORY_KEYS = new Set(AI_MEMORY_FIELDS.map((field) => field.key));
const AI_MEMORY_ALIASES: Record<string, string> = {
  days_per_week: 'training_days_per_week',
  training_days: 'training_days_per_week',
  minutes: 'session_minutes',
  duration_minutes: 'session_minutes',
  priorities: 'goal_priority',
  place: 'training_place',
  gym: 'training_place',
  gym_access: 'training_place',
  equipment_available: 'equipment',
  favorite: 'favorite_exercises',
  injuries_and_limitations: 'injuries',
  restrictions: 'injuries',
  weight_step: 'available_weights',
  weight_step_kg: 'available_weights',
  available_weight_step: 'available_weights',
  plate_step: 'available_weights',
  plates: 'available_weights',
  gym_weights: 'available_weights',
  sleep: 'sleep_quality',
  sleep_hours: 'sleep_quality',
  sleep_quality_hours: 'sleep_quality',
  experience: 'experience_level',
  training_experience: 'experience_level',
  gym_experience: 'experience_level',
};

export function aiMemoryLabel(key: string): string {
  const field = AI_MEMORY_FIELDS.find((item) => item.key === key);
  return field?.label || key;
}

function cleanText(value: unknown, max = 400): string {
  if (typeof value === 'string') return value.replace(/\s+/g, ' ').trim().slice(0, max);
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'да' : 'нет';
  return '';
}

function num(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(',', '.').replace(/[^\d.\-]/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function localDayKey(value: Date = new Date()): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dayOf(value: unknown): string {
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return localDayKey(parsed);
  }
  return '';
}

function normalizeKey(key: unknown): string {
  const raw = cleanText(key, 80)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return AI_MEMORY_ALIASES[raw] || raw;
}

export function normalizeAiMemory(input: unknown): AiMemoryEntry[] {
  const list = Array.isArray(input) ? input : [];
  const byKey = new Map<string, AiMemoryEntry>();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const key = normalizeKey(raw.key);
    if (!key || !AI_MEMORY_KEYS.has(key)) continue;
    const value = cleanText(raw.value, 300);
    if (!value) continue;
    const source =
      raw.source === 'user' || raw.source === 'profile' || raw.source === 'ai' ? raw.source : 'ai';
    const updatedAt =
      typeof raw.updatedAt === 'string' && raw.updatedAt
        ? raw.updatedAt
        : new Date().toISOString();
    const entry: AiMemoryEntry = {
      key,
      label: cleanText(raw.label, 80) || aiMemoryLabel(key),
      value,
      source,
      updatedAt,
    };
    const previous = byKey.get(key);
    if (!previous || previous.updatedAt <= updatedAt) byKey.set(key, entry);
  }
  return Array.from(byKey.values()).sort((a, b) => a.key.localeCompare(b.key));
}

export function upsertAiMemory(
  memory: AiMemoryEntry[] | undefined,
  entries: Array<{ key: string; value: string; label?: string; source?: AiMemoryEntry['source'] }>,
): AiMemoryEntry[] {
  const current = normalizeAiMemory(memory);
  const map = new Map(current.map((entry) => [entry.key, entry]));
  const now = new Date().toISOString();
  for (const item of entries) {
    const key = normalizeKey(item.key);
    if (!key || !AI_MEMORY_KEYS.has(key)) continue;
    const value = cleanText(item.value, 300);
    if (!value) continue;
    map.set(key, {
      key,
      label: cleanText(item.label, 80) || aiMemoryLabel(key),
      value,
      source: item.source || 'ai',
      updatedAt: now,
    });
  }
  return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
}

export function removeAiMemory(memory: AiMemoryEntry[] | undefined, key: string): AiMemoryEntry[] {
  return normalizeAiMemory(memory).filter((entry) => entry.key !== key);
}

export interface UserAiContext {
  version: number;
  generatedAt: string;
  today: string;
  profile: {
    name?: string;
    gender?: string;
    age?: number;
    heightCm?: number;
    weightKg?: number;
    targetWeightKg?: number;
    weightGoal?: string;
    activityLevel?: string;
    stepGoal?: number;
    disciplines: string[];
    trainingStyle?: string;
    personalPrompt?: string;
    injuries?: string;
    supplements?: string;
    maxHeartRate?: number;
  };
  memory: Array<{ key: string; label: string; value: string; source?: string; updatedAt?: string }>;
  activity: {
    stepsToday?: number;
    steps7dAvg?: number;
    workouts30d?: number;
    lastWorkoutDate?: string;
    workoutPlans?: Array<{ title: string; exercises: number; daysPerWeek?: number }>;
    recentWorkouts: Array<{
      date: string;
      title?: string;
      durationMinutes?: number;
      tonnageKg?: number;
      exercises: Array<{ name: string; best: string }>;
    }>;
    exerciseBests: Array<{ name: string; best: string; date?: string }>;
    personalRecords: Array<{ title: string; best: string; date?: string }>;
    performance: Array<{ date: string; activity: string; result: string }>;
    cycles: Array<{ title: string; weeks?: number; active?: boolean }>;
  };
  nutrition: {
    targets?: { calories?: number; protein?: number; fat?: number; carbs?: number; waterMl?: number };
    averages7d?: { calories?: number; protein?: number; daysLogged?: number };
    lastDays: Array<{ date: string; calories?: number; protein?: number; weightKg?: number }>;
  };
  sleep: {
    latest?: { date?: string; hours?: number; quality?: number };
    avg7dHours?: number;
    avg7dQuality?: number;
    nights7d?: number;
  };
  body: {
    latestDate?: string;
    weightKg?: number;
    measurements?: Record<string, number>;
    notes?: string;
  };
  ranks: {
    manualResults: Array<{ movementId: string; value: number; date?: string; note?: string; groupId?: string }>;
    goals: Array<{
      id?: string;
      movementId: string;
      level: string;
      targetValue: number;
      targetDate?: string;
      status?: string;
      groupId?: string;
      startValue?: number;
      startLevel?: string;
      comboId?: string;
      /** Краткая выжимка текущего плана цели для других ИИ-разделов. */
      plan?: {
        provider?: string;
        weeks?: number;
        summary?: string;
        revisions?: number;
        lastRevisionComment?: string;
        lastRevisionAt?: string;
      };
    }>;
    legacyGoal?: { movement?: string; rank?: string; value?: number };
  };
  lab: {
    activeExperiments: Array<{ title: string; status?: string; metric?: string }>;
    completedExperiments?: number;
    customMetrics?: Array<{ name: string; unit?: string }>;
  };
  knowledge?: Array<{ title: string; summary?: string }>;
}

export interface BuildAiContextInput {
  state?: Record<string, any>;
  user?: UserProfile | Record<string, any>;
  experiments?: any[];
  customMetrics?: any[];
  now?: Date;
}

function bestSetLabel(exercise: any): string {
  const sets = asArray<any>(exercise?.sets);
  let best: { weight: number; reps: number; time?: number } | null = null;
  for (const set of sets) {
    const weight = num(set?.weight) || num(set?.weightKg) || num(set?.loadKg);
    const reps = num(set?.reps);
    const time = num(set?.durationSeconds) || num(set?.timeSeconds);
    if (!best) {
      best = { weight, reps, time };
      continue;
    }
    if (time && (!best.time || time < best.time)) best = { weight, reps, time };
    else if (reps > best.reps || (reps === best.reps && weight > best.weight)) {
      best = { weight, reps, time };
    } else if (weight > best.weight && reps >= best.reps) {
      best = { weight, reps, time };
    }
  }
  if (!best) return '';
  if (best.time && !best.weight) return `${Math.round(best.time)} c`;
  const weight = best.weight ? `${round1(best.weight)} кг` : 'свой вес';
  return best.reps ? `${weight} × ${best.reps}` : weight;
}

export function buildUserAiContext(input: BuildAiContextInput = {}): UserAiContext {
  const state = input.state || {};
  const user = (input.user || state.user || {}) as any;
  const now = input.now || new Date();
  const today = localDayKey(now);

  const workouts = asArray<WorkoutRecord>(state.pastWorkouts)
    .filter((workout) => workout && Array.isArray(workout.exercises))
    .map((workout) => ({
      workout,
      date: workoutDay(workout),
    }))
    .sort((a, b) => `${b.date} ${b.workout.startedAt || ''}`.localeCompare(`${a.date} ${a.workout.startedAt || ''}`));

  const thirtyDaysAgo = localDayKey(new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000));
  const workouts30d = workouts.filter((row) => row.date >= thirtyDaysAgo).length;

  const exerciseMap = new Map<string, { name: string; best: string; date?: string; load: number }>();
  for (const row of workouts.slice(0, 60)) {
    for (const exercise of row.workout.exercises || []) {
      const name = cleanText(exercise?.name, 80);
      if (!name) continue;
      const key = name.toLowerCase().replace(/ё/g, 'е');
      const sets = asArray<any>(exercise.sets);
      let maxWeight = 0;
      let maxReps = 0;
      for (const set of sets) {
        const weight = num(set?.weight) || num(set?.weightKg);
        const reps = num(set?.reps);
        if (weight > maxWeight) maxWeight = weight;
        if (reps > maxReps) maxReps = reps;
      }
      const best = bestSetLabel(exercise);
      if (!best) continue;
      const load = maxWeight * 100 + maxReps;
      const previous = exerciseMap.get(key);
      if (!previous || load > previous.load) {
        exerciseMap.set(key, {
          name: previous?.name || name,
          best: previous && previous.load > load ? previous.best : best,
          date: previous && previous.load > load ? previous.date : row.date,
          load: Math.max(load, previous?.load || 0),
        });
      }
    }
  }

  const personalRecords = asArray<PersonalRecord>(state.personalRecords)
    .slice(0, 20)
    .map((record: any) => ({
      title: cleanText(record.title || record.exerciseName, 80),
      best: cleanText(record.currentBest || record.value, 80),
      date: dayOf(record.updatedAt || record.achievedAt || record.date) || undefined,
    }))
    .filter((record) => record.title && record.best);

  const performance = asArray<any>(state.performanceEntries)
    .slice()
    .sort((a, b) => String(b?.date || '').localeCompare(String(a?.date || '')))
    .slice(0, 12)
    .map((entry) => ({
      date: dayOf(entry.date) || String(entry.date || ''),
      activity: cleanText(entry.activity || entry.kind || entry.sport, 40),
      result: [
        entry.distanceM ? `${Math.round(num(entry.distanceM))} м` : '',
        entry.durationSeconds ? `${Math.round(num(entry.durationSeconds))} с` : '',
        entry.timeSeconds ? `${Math.round(num(entry.timeSeconds))} с` : '',
        entry.weightKg ? `${round1(num(entry.weightKg))} кг` : '',
        entry.reps ? `×${Math.round(num(entry.reps))}` : '',
      ]
        .filter(Boolean)
        .join(' '),
    }))
    .filter((entry) => entry.result);

  const workoutPlans = asArray<WorkoutPlan>(state.workoutPlans)
    .slice(0, 12)
    .map((plan: any) => ({
      title: cleanText(plan.title, 80),
      exercises: asArray(plan.exercises).length,
      daysPerWeek: plan.daysPerWeek ? Math.round(num(plan.daysPerWeek)) : undefined,
    }))
    .filter((plan) => plan.title);

  const customCycles = asArray<any>(state.customCycles);
  const activeCycle = state.activeCycle;
  const activeCycleId = activeCycle?.cycleId || activeCycle?.id;
  const cycles = customCycles.slice(0, 8).map((cycle: any) => ({
    title: cleanText(cycle.title || cycle.name, 80),
    weeks: cycle.weeks ? asArray(cycle.weeks).length || Math.round(num(cycle.weeks)) : undefined,
    active: Boolean(activeCycleId && (cycle.id === activeCycleId || cycle.title === activeCycleId)),
  }));

  const nutrition = asArray<DailyNutritionRecord>(state.dailyNutritionRecords)
    .filter((record) => record && /^\d{4}-\d{2}-\d{2}$/.test(String(record.date)))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const last7 = nutrition.slice(0, 7);
  const logged = last7.filter((record) => num(record.totalCalories) > 0);
  const targetsSource = nutrition.find((record) => num(record.targetCalories) > 0);
  const steps = (user.dailySteps || {}) as Record<string, number>;
  const last7DayKeys = Array.from({ length: 7 }, (_, index) =>
    localDayKey(new Date(now.getTime() - index * 24 * 60 * 60 * 1000)),
  );

  const sleep = asArray<SleepRecord>(state.sleepRecords)
    .filter((item) => item && item.date)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const sleep7 = sleep.slice(0, 7);

  const bodyProfile = user.bodyProfile || {};
  const measurementsSource = asArray<any>(bodyProfile.measurements);
  const latestMeasurement =
    measurementsSource.slice().sort((a, b) => String(b?.date || '').localeCompare(String(a?.date || '')))[0] || null;
  const measurements: Record<string, number> = {};
  if (latestMeasurement) {
    for (const field of ['weightKg', 'neckCm', 'shouldersCm', 'chestCm', 'waistCm', 'hipsCm', 'bicepLCm', 'bicepRCm', 'thighLCm', 'thighRCm', 'calfLCm', 'calfRCm']) {
      const value = num(latestMeasurement[field]);
      if (value > 0) measurements[field] = round1(value);
    }
  }

  const rankState = (user.rankState || {}) as SportRankState;
  const manualResults = Object.values(rankState.manualResults || {})
    .filter((item) => item && item.movementId && Number.isFinite(Number(item.value)))
    .slice(0, 20)
    .map((item) => ({
      movementId: item.movementId,
      value: round1(Number(item.value)),
      date: item.date || undefined,
      note: cleanText(item.note, 120) || undefined,
      groupId: cleanText(item.groupId, 100) || undefined,
    }));
  const goals = asArray<any>(rankState.goals)
    .slice(0, 8)
    .map((goal) => {
      const rawPlan = goal?.plan && typeof goal.plan === 'object' ? goal.plan : null;
      const revisions = Array.isArray(rawPlan?.revisions)
        ? rawPlan.revisions.filter((item: any) => item && typeof item === 'object')
        : [];
      const lastRevision = revisions.length > 0 ? revisions[revisions.length - 1] : null;
      const plan = rawPlan
        ? {
            provider: cleanText(rawPlan.provider, 30) || undefined,
            weeks: Array.isArray(rawPlan.weeks) ? rawPlan.weeks.length : undefined,
            summary: cleanText(rawPlan.summary, 220) || undefined,
            revisions: revisions.length || undefined,
            lastRevisionComment: lastRevision ? cleanText(lastRevision.comment, 160) || undefined : undefined,
            lastRevisionAt: lastRevision ? cleanText(lastRevision.at, 40) || undefined : undefined,
          }
        : undefined;
      return {
        id: cleanText(goal.id, 120) || undefined,
        movementId: cleanText(goal.movementId, 60),
        level: cleanText(goal.level, 30),
        targetValue: round1(num(goal.targetValue)),
        targetDate: goal.targetDate || undefined,
        status: cleanText(goal.status, 20) || undefined,
        groupId: cleanText(goal.groupId, 100) || undefined,
        startValue: num(goal.startValue) > 0 ? round1(num(goal.startValue)) : undefined,
        startLevel: cleanText(goal.startLevel, 30) || undefined,
        comboId: cleanText(goal.comboId, 120) || undefined,
        plan,
      };
    })
    .filter((goal) => goal.movementId && goal.targetValue > 0);

  const experiments = asArray<any>(input.experiments ?? state.experiments);
  const customMetrics = asArray<any>(input.customMetrics ?? state.customMetrics);

  const context: UserAiContext = {
    version: AI_CONTEXT_VERSION,
    generatedAt: now.toISOString(),
    today,
    profile: {
      name: cleanText(user.name, 80) || undefined,
      gender: cleanText(user.gender, 20) || undefined,
      age: num(user.age) > 0 ? Math.round(num(user.age)) : undefined,
      heightCm: num(user.heightCm) > 0 ? Math.round(num(user.heightCm)) : undefined,
      weightKg: num(user.currentWeight) > 0 ? round1(num(user.currentWeight)) : undefined,
      targetWeightKg: num(user.targetWeight) > 0 ? round1(num(user.targetWeight)) : undefined,
      weightGoal: cleanText(user.weightGoalType, 20) || undefined,
      activityLevel: cleanText(user.activityLevel, 20) || undefined,
      stepGoal: num(user.dailyStepGoal) > 0 ? Math.round(num(user.dailyStepGoal)) : undefined,
      disciplines: asArray<string>(user.selectedDisciplines).map((item) => cleanText(item, 40)).filter(Boolean),
      trainingStyle: cleanText(user.trainingStylePreference, 40) || undefined,
      personalPrompt: cleanText(user.aiPersonalPrompt, 800) || undefined,
      injuries: cleanText(user.injuriesAndLimitations, 400) || undefined,
      supplements: cleanText(user.activeSupplements, 400) || undefined,
      maxHeartRate: num(user.maxHeartRate) > 0 ? Math.round(num(user.maxHeartRate)) : undefined,
    },
    memory: normalizeAiMemory(user.aiMemory).map((entry) => ({
      key: entry.key,
      label: entry.label || aiMemoryLabel(entry.key),
      value: entry.value,
      source: entry.source,
      updatedAt: entry.updatedAt,
    })),
    activity: {
      stepsToday: Math.round(num(steps[today])) || undefined,
      steps7dAvg: (() => {
        const values = last7DayKeys.map((day) => num(steps[day])).filter((value) => value > 0);
        return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : undefined;
      })(),
      workouts30d: workouts30d || undefined,
      lastWorkoutDate: workouts[0]?.date || undefined,
      workoutPlans,
      recentWorkouts: workouts.slice(0, 5).map(({ workout, date }) => ({
        date,
        title: cleanText(workout.title, 80) || undefined,
        durationMinutes: num(workout.durationMinutes) > 0 ? Math.round(num(workout.durationMinutes)) : undefined,
        tonnageKg: num(workout.totalTonnageKg) > 0 ? Math.round(num(workout.totalTonnageKg)) : undefined,
        exercises: asArray<any>(workout.exercises)
          .slice(0, 8)
          .map((exercise) => ({ name: cleanText(exercise?.name, 80), best: bestSetLabel(exercise) }))
          .filter((exercise) => exercise.name),
      })),
      exerciseBests: Array.from(exerciseMap.values())
        .sort((a, b) => b.load - a.load)
        .slice(0, 15)
        .map((item) => ({ name: item.name, best: item.best, date: item.date || undefined })),
      personalRecords,
      performance,
      cycles,
    },
    nutrition: {
      targets: targetsSource
        ? {
            calories: Math.round(num(targetsSource.targetCalories)) || undefined,
            protein: Math.round(num(targetsSource.targetProtein)) || undefined,
            fat: Math.round(num(targetsSource.targetFat)) || undefined,
            carbs: Math.round(num(targetsSource.targetCarbs)) || undefined,
            waterMl: Math.round(num(targetsSource.targetWaterMl)) || undefined,
          }
        : undefined,
      averages7d: logged.length
        ? {
            calories: Math.round(logged.reduce((sum, item) => sum + num(item.totalCalories), 0) / logged.length),
            protein: round1(logged.reduce((sum, item) => sum + num(item.totalProtein), 0) / logged.length),
            daysLogged: logged.length,
          }
        : undefined,
      lastDays: nutrition.slice(0, 7).map((record) => ({
        date: record.date,
        calories: Math.round(num(record.totalCalories)) || undefined,
        protein: round1(num(record.totalProtein)) || undefined,
        weightKg: num(record.morningWeightKg) > 0 ? round1(num(record.morningWeightKg)) : undefined,
      })),
    },
    sleep: {
      latest: sleep[0]
        ? {
            date: sleep[0].date,
            hours: round1(num(sleep[0].durationHours)),
            quality: Math.round(num(sleep[0].qualityScore)) || undefined,
          }
        : undefined,
      nights7d: sleep7.length || undefined,
      avg7dHours: sleep7.length
        ? round1(sleep7.reduce((sum, item) => sum + num(item.durationHours), 0) / sleep7.length)
        : undefined,
      avg7dQuality: sleep7.length
        ? round1(sleep7.reduce((sum, item) => sum + num(item.qualityScore), 0) / sleep7.length)
        : undefined,
    },
    body: {
      latestDate: latestMeasurement?.date || undefined,
      weightKg: num(latestMeasurement?.weightKg) > 0 ? round1(num(latestMeasurement.weightKg)) : undefined,
      measurements: Object.keys(measurements).length ? measurements : undefined,
      notes: cleanText(user.bodyProfile?.notes, 300) || undefined,
    },
    ranks: {
      manualResults,
      goals,
      legacyGoal:
        user.targetRankMovement || user.targetRankGoalValue
          ? {
              movement: cleanText(user.targetRankMovement, 60) || undefined,
              rank: cleanText(user.targetRankTitle, 60) || undefined,
              value: num(user.targetRankGoalValue) > 0 ? num(user.targetRankGoalValue) : undefined,
            }
          : undefined,
    },
    lab: {
      activeExperiments: experiments
        .filter((item) => item && (item.status === 'active' || !item.status))
        .slice(0, 8)
        .map((item) => ({
          title: cleanText(item.title, 100),
          status: cleanText(item.status, 20) || undefined,
          metric: cleanText(item.metricLabel || item.metric?.label || item.metricId, 60) || undefined,
        }))
        .filter((item) => item.title),
      completedExperiments: experiments.filter((item) => item?.status === 'completed').length || undefined,
      customMetrics: customMetrics
        .slice(0, 10)
        .map((item) => ({ name: cleanText(item.name || item.title, 80), unit: cleanText(item.unit, 20) || undefined }))
        .filter((item) => item.name),
    },
    knowledge: asArray<any>(state.knowledgeNotes)
      .slice(0, 10)
      .map((note) => ({
        title: cleanText(note.title, 100),
        summary: cleanText(note.summary || note.content || note.text, 220) || undefined,
      }))
      .filter((note) => note.title),
  };

  return pruneContext(context);
}

function workoutDay(workout: any): string {
  if (workout?.date && /^\d{4}-\d{2}-\d{2}/.test(String(workout.date))) return String(workout.date).slice(0, 10);
  if (workout?.startedAt) {
    const parsed = new Date(workout.startedAt);
    if (!Number.isNaN(parsed.getTime())) return localDayKey(parsed);
  }
  return '';
}

function pruneEmpty<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .map((item) => pruneEmpty(item))
      .filter((item) => item !== undefined && item !== null && !(Array.isArray(item) && item.length === 0)) as T;
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
      if (raw === undefined || raw === null || raw === '') continue;
      if (Array.isArray(raw) && raw.length === 0) continue;
      const next = pruneEmpty(raw);
      if (next && typeof next === 'object' && !Array.isArray(next) && Object.keys(next).length === 0) continue;
      result[key] = next;
    }
    return result as T;
  }
  return value;
}

function pruneContext(context: UserAiContext): UserAiContext {
  // Убираем пустые поля, но всегда сохраняем базовую структуру.
  const pruned: any = pruneEmpty(context);
  pruned.version = AI_CONTEXT_VERSION;
  pruned.today = context.today;
  pruned.profile = pruned.profile || { disciplines: [] };
  pruned.memory = context.memory;
  pruned.activity = pruned.activity || { recentWorkouts: [], exerciseBests: [], personalRecords: [], performance: [], cycles: [] };
  pruned.nutrition = pruned.nutrition || { lastDays: [] };
  pruned.sleep = pruned.sleep || {};
  pruned.body = pruned.body || {};
  pruned.ranks = pruned.ranks || { manualResults: [], goals: [] };
  pruned.lab = pruned.lab || { activeExperiments: [] };
  return pruned as UserAiContext;
}

/** Сжимает контекст, если он не помещается в лимит промпта. */
export function compactAiContext(context: UserAiContext, maxChars = 7000): UserAiContext {
  let current: UserAiContext = context;
  if (JSON.stringify(current).length <= maxChars) return current;
  const trimArrays = (limit: number): UserAiContext => ({
    ...current,
    activity: {
      ...current.activity,
      recentWorkouts: current.activity.recentWorkouts.slice(0, limit),
      exerciseBests: current.activity.exerciseBests.slice(0, Math.max(5, limit * 2)),
      personalRecords: current.activity.personalRecords.slice(0, limit),
      performance: current.activity.performance.slice(0, limit),
      workoutPlans: current.activity.workoutPlans?.slice(0, limit),
      cycles: current.activity.cycles?.slice(0, limit),
    },
    lab: {
      ...current.lab,
      activeExperiments: current.lab.activeExperiments.slice(0, limit),
      customMetrics: current.lab.customMetrics?.slice(0, limit),
    },
    knowledge: current.knowledge?.slice(0, limit),
  });
  for (const limit of [4, 2, 1]) {
    current = trimArrays(limit);
    if (JSON.stringify(current).length <= maxChars) return current;
  }
  return {
    ...current,
    knowledge: [],
    activity: {
      ...current.activity,
      recentWorkouts: current.activity.recentWorkouts.slice(0, 2),
      performance: [],
    },
    lab: { activeExperiments: [] },
  };
}

/** Текстовый блок единого контекста для системного промпта. */
export function formatAiContextBlock(raw: unknown, maxChars = AI_CONTEXT_MAX_CHARS): string {
  const context = normalizeIncomingAiContext(raw);
  if (!context) return '';
  const compact = compactAiContext(context);
  const json = JSON.stringify(compact);
  const clipped = json.length > maxChars ? `${json.slice(0, maxChars)}…` : json;
  return `\n\n[ЕДИНЫЙ КОНТЕКСТ ПОЛЬЗОВАТЕЛЯ — данные приложения, используй как единую память]\n${clipped}\n[/ЕДИНЫЙ КОНТЕКСТ]`;
}

/** Проверяет и нормализует контекст, пришедший с клиента или из состояния. */
export function normalizeIncomingAiContext(raw: unknown): UserAiContext | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<UserAiContext>;
  if (typeof value.today !== 'string' && typeof value.profile !== 'object') return null;
  try {
    if (JSON.stringify(value).length > 60000) return null;
  } catch {
    return null;
  }
  const memory = normalizeAiMemory(value.memory).map((entry) => ({
    ...entry,
    label: entry.label || aiMemoryLabel(entry.key),
  }));
  return {
    version: AI_CONTEXT_VERSION,
    generatedAt: typeof value.generatedAt === 'string' ? value.generatedAt : new Date().toISOString(),
    today: typeof value.today === 'string' ? value.today : localDayKey(),
    profile: (value.profile && typeof value.profile === 'object' ? value.profile : { disciplines: [] }) as UserAiContext['profile'],
    memory,
    activity: (value.activity && typeof value.activity === 'object'
      ? value.activity
      : { recentWorkouts: [], exerciseBests: [], personalRecords: [], performance: [], cycles: [] }) as UserAiContext['activity'],
    nutrition: (value.nutrition && typeof value.nutrition === 'object'
      ? value.nutrition
      : { lastDays: [] }) as UserAiContext['nutrition'],
    sleep: (value.sleep && typeof value.sleep === 'object' ? value.sleep : {}) as UserAiContext['sleep'],
    body: (value.body && typeof value.body === 'object' ? value.body : {}) as UserAiContext['body'],
    ranks: (value.ranks && typeof value.ranks === 'object'
      ? value.ranks
      : { manualResults: [], goals: [] }) as UserAiContext['ranks'],
    lab: (value.lab && typeof value.lab === 'object'
      ? value.lab
      : { activeExperiments: [] }) as UserAiContext['lab'],
    knowledge: Array.isArray(value.knowledge) ? value.knowledge.slice(0, 12) : undefined,
  };
}

/* ------------------------------------------------------------------ */
/* Клиентский реестр контекста                                          */
/* ------------------------------------------------------------------ */

type AiContextProvider = () => UserAiContext | null;

let contextProvider: AiContextProvider | null = null;

export function setAiContextProvider(provider: AiContextProvider | null): void {
  contextProvider = provider;
}

export function getCurrentAiContext(): UserAiContext | null {
  if (!contextProvider) return null;
  try {
    return contextProvider();
  } catch {
    return null;
  }
}

/** Добавляет актуальный контекст в JSON-тело запроса к /api/ai/*. */
export function augmentAiRequestBody(path: string, body: BodyInit | null | undefined): BodyInit | null | undefined {
  if (!body || typeof body !== 'string') return body;
  if (!path.startsWith('/api/ai/')) return body;
  let parsed: any;
  try {
    parsed = JSON.parse(body);
  } catch {
    return body;
  }
  if (!parsed || typeof parsed !== 'object' || parsed.aiContext) return body;
  const context = getCurrentAiContext();
  if (!context) return body;
  try {
    return JSON.stringify({ ...parsed, aiContext: context });
  } catch {
    return body;
  }
}

/** Собирает контекст из сохранённого состояния (сервер, бот). */
export function buildContextFromState(state: Record<string, any> | null | undefined): UserAiContext {
  return buildUserAiContext({ state: state || {} });
}
