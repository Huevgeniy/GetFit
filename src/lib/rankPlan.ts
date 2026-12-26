/**
 * Конвертация плана ИИ-наставника в:
 *  - шаблоны тренировок (WorkoutPlan[] с isCustomTemplate: true);
 *  - пользовательский цикл (CycleTemplate + ActiveCycle для «Периодизации»).
 *
 * Никаких новых чисел здесь не придумывается: берутся только значения плана
 * (проценты, повторы, веса) и детерминированно раскладываются по структурам
 * приложения.
 */
import type {
  PlannedExercise,
  RankGoalPlan,
  RankPlanDay,
  RankPlanExercise,
  SportMovement,
  WorkoutPlan,
} from '../types';
import {
  CYCLE_CUSTOM_STORAGE_KEY,
  loadCustomCycles,
  saveActiveCycle,
  saveCustomCycles,
  type ActiveCycle,
  type CycleDay,
  type CycleExercise,
  type CycleGoal,
  type CycleLift,
  type CycleTemplate,
  type CycleWeek,
} from './cycleTemplates';
import { localDayKey } from './date';

export interface RankCycleStartResult {
  cycle: CycleTemplate;
  active: ActiveCycle;
}

function cleanText(value: unknown, max = 200): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2_5(value: number): number {
  return Math.round(value / 2.5) * 2.5;
}

/** Первое число из строки повторений («8–10» → 8, «5» → 5). */
export function parseRankPlanReps(value: unknown, fallback = 8): number {
  const match = String(value ?? '').match(/\d+/);
  if (!match) return fallback;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(200, Math.round(parsed)) : fallback;
}

/** Название движения без федерации и пояснений в скобках. */
export function movementShortName(movement: SportMovement): string {
  const base = String(movement?.name || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/·.*$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base || movement?.name || 'Движение';
}

/** Базовое движение цикла, к которому относится цель (если оно есть). */
export function mainCycleLiftForMovement(movement: SportMovement): CycleLift | null {
  const id = String(movement?.id || '');
  if (/squat/.test(id)) return 'squat';
  if (/bench/.test(id)) return 'bench';
  if (/deadlift/.test(id)) return 'deadlift';
  if (/press_standing/.test(id)) return 'ohp';
  return null;
}

function liftFromExerciseName(name: string, mainLift: CycleLift | null): CycleLift {
  const text = String(name || '').toLowerCase().replace(/ё/g, 'е');
  if (/гантел|блок|машин|резин|смит|кроссовер/.test(text)) return 'accessory';
  if (/присед/.test(text)) return 'squat';
  if (/жим.*леж|жим лежа|bench/.test(text)) return 'bench';
  if (/становая|deadlift/.test(text)) return 'deadlift';
  if (/жим.*(стоя|голов|наверх)|ohp|армейск/.test(text)) return 'ohp';
  return mainLift || 'accessory';
}

function normalizeRepsText(value: unknown, fallback = '8'): string {
  const text = cleanText(value, 32).replace(/[–—−]/g, '-').replace(/\s*-\s*/g, '-');
  return text || fallback;
}

interface PlanExerciseInput {
  name?: string;
  sets?: number;
  reps?: string | number;
  targetWeight?: number;
  percent?: number;
  note?: string;
}

function templateFromExercise(exercise: PlanExerciseInput): PlannedExercise | null {
  const name = cleanText(exercise.name, 100);
  if (!name) return null;
  const sets = clamp(Math.round(Number(exercise.sets) || 3), 1, 20);
  const reps = clamp(parseRankPlanReps(exercise.reps, 8), 1, 200);
  const weight = Number(exercise.targetWeight);
  const percent = Number(exercise.percent);
  const hasPercent = Number.isFinite(percent) && percent > 0;
  const noteParts = [cleanText(exercise.note, 220)];
  if (hasPercent) {
    noteParts.push(`≈ ${percent}% от ориентира`);
  }
  const notes = noteParts.filter(Boolean).join(' · ');
  return {
    id: '',
    name,
    targetSets: sets,
    targetReps: reps,
    targetWeight: Number.isFinite(weight) && weight > 0 ? Math.round(weight * 10) / 10 : 0,
    restMinutes: hasPercent && percent >= 85 ? 3 : hasPercent ? 2 : 1.5,
    ...(notes ? { notes } : {}),
  };
}

/**
 * План → шаблоны тренировок. Сначала используются готовые templates плана,
 * а если их нет — дни первой недели.
 */
export function planToWorkoutTemplates(plan: RankGoalPlan, movement: SportMovement): WorkoutPlan[] {
  if (!plan || typeof plan !== 'object') return [];
  const createdAt = plan.createdAt || new Date().toISOString();
  const result: WorkoutPlan[] = [];
  const planTemplates = Array.isArray(plan.templates) ? plan.templates : [];

  if (planTemplates.length > 0) {
    planTemplates.forEach((template, index) => {
      const title = cleanText(template.title, 120) || `${movementShortName(movement)} · тренировка ${index + 1}`;
      const exercises = (template.exercises || [])
        .map((item) =>
          templateFromExercise({
            name: item.name,
            sets: item.sets,
            reps: String(item.reps ?? ''),
            targetWeight: item.targetWeight,
            note: item.notes,
          }),
        )
        .filter((item): item is PlannedExercise => Boolean(item));
      if (exercises.length === 0) return;
      const mapped = exercises.map((exercise, exIndex) => ({
        ...exercise,
        id: `rankplan_${plan.id}_tpl${index + 1}_ex${exIndex + 1}`,
      }));
      result.push({
        id: `rankplan_${plan.id}_tpl${index + 1}`,
        title,
        scheduledDay: cleanText(template.scheduledDay, 40) || 'Любой день',
        restBetweenExercisesMinutes:
          Number(template.restBetweenExercisesMinutes) > 0
            ? clamp(Math.round(Number(template.restBetweenExercisesMinutes)), 0, 20)
            : 2,
        exercises: mapped,
        isCustomTemplate: true,
        createdAt,
        sourceCode: 'rank_goal_plan',
        sourceAuthor: plan.provider && plan.provider !== 'fallback' ? 'ИИ-наставник GetFit' : 'Наставник GetFit',
      });
    });
    if (result.length > 0) return result;
  }

  // Резерв: шаблоны из дней первой недели плана.
  const firstWeek = plan.weeks?.[0];
  (firstWeek?.days || []).forEach((day, dayIndex) => {
    const exercises = (day.exercises || [])
      .map((exercise, exIndex) => {
        const mapped = templateFromExercise(exercise);
        return mapped
          ? { ...mapped, id: `rankplan_${plan.id}_w1d${dayIndex + 1}_ex${exIndex + 1}` }
          : null;
      })
      .filter((item): item is PlannedExercise => Boolean(item));
    if (exercises.length === 0) return;
    const focus = cleanText(day.focus, 80);
    result.push({
      id: `rankplan_${plan.id}_w1d${dayIndex + 1}`,
      title: `${movementShortName(movement)}: ${focus || cleanText(day.day, 40) || `день ${dayIndex + 1}`}`,
      scheduledDay: 'Любой день',
      restBetweenExercisesMinutes: 2,
      exercises,
      isCustomTemplate: true,
      createdAt,
      sourceCode: 'rank_goal_plan',
      sourceAuthor: plan.provider && plan.provider !== 'fallback' ? 'ИИ-наставник GetFit' : 'Наставник GetFit',
    });
  });

  return result;
}

function cycleExerciseFromPlan(exercise: RankPlanExercise, mainLift: CycleLift | null): CycleExercise | null {
  const name = cleanText(exercise.name, 100);
  if (!name) return null;
  const sets = clamp(Math.round(Number(exercise.sets) || 3), 1, 20);
  const reps = normalizeRepsText(exercise.reps, '8');
  const percentNumber = Number(exercise.percent);
  const hasPercent = Number.isFinite(percentNumber) && percentNumber >= 30 && percentNumber <= 110;
  const lift = hasPercent ? liftFromExerciseName(name, mainLift) : 'accessory';
  const noteParts = [cleanText(exercise.note, 220)];
  if (hasPercent && (lift === 'accessory')) {
    noteParts.push(`Ориентир ${Math.round(percentNumber * 10) / 10}% от рабочего веса`);
  }
  const note = noteParts.filter(Boolean).join(' · ');
  const restSeconds = hasPercent ? (percentNumber >= 85 ? 240 : 180) : 90;
  return {
    name,
    lift,
    sets,
    reps,
    ...(hasPercent ? { percent: Math.round(percentNumber * 10) / 10 } : {}),
    restSeconds,
    ...(note ? { note } : {}),
  };
}

function cycleDayFromPlan(
  day: RankPlanDay,
  weekIndex: number,
  dayIndex: number,
  plan: RankGoalPlan,
  mainLift: CycleLift | null,
): CycleDay {
  const exercises = (day.exercises || [])
    .map((exercise) => cycleExerciseFromPlan(exercise, mainLift))
    .filter((item): item is CycleExercise => Boolean(item));
  const percentExercise = exercises.find((exercise) => exercise.percent !== undefined && exercise.lift !== 'accessory');
  const dayMainLift = percentExercise?.lift || mainLift || undefined;
  return {
    id: `rankplan_${plan.id}_w${weekIndex + 1}_d${dayIndex + 1}`,
    label: cleanText(day.day, 60) || `День ${dayIndex + 1}`,
    focus: cleanText(day.focus, 160) || undefined,
    mainLift: dayMainLift,
    exercises,
  };
}

function cycleGoalFor(movement: SportMovement): CycleGoal {
  if (movement.category === 'powerlifting') return 'powerlifting';
  if (movement.category === 'fitness' || movement.valueKind === 'reps') return 'hypertrophy';
  return 'strength';
}

/** План → пользовательский цикл для раздела «Периодизация». */
export function planToCycleTemplate(plan: RankGoalPlan, movement: SportMovement): CycleTemplate | null {
  if (!plan || typeof plan !== 'object') return null;
  const weeksSource = Array.isArray(plan.weeks) ? plan.weeks : [];
  const mainLift = mainCycleLiftForMovement(movement);

  const weeks: CycleWeek[] = [];
  weeksSource.forEach((week, weekIndex) => {
    const days = (week.days || [])
      .map((day, dayIndex) => cycleDayFromPlan(day, weekIndex, dayIndex, plan, mainLift))
      .filter((day) => day.exercises.length > 0);
    if (days.length === 0) return;
    weeks.push({
      id: `rankplan_${plan.id}_w${weekIndex + 1}`,
      label: cleanText(week.label, 80) || `Неделя ${weekIndex + 1}`,
      days,
    });
  });

  if (weeks.length === 0) {
    // Совсем короткий план без недель: раскладываем шаблоны как одну неделю.
    const days: CycleDay[] = [];
    (plan.templates || []).forEach((template, index) => {
      const exercises = (template.exercises || [])
        .map((item) =>
          cycleExerciseFromPlan(
            {
              name: item.name,
              sets: item.sets,
              reps: String(item.reps ?? ''),
              percent: undefined,
              note: item.notes,
            },
            mainLift,
          ),
        )
        .filter((item): item is CycleExercise => Boolean(item));
      if (exercises.length === 0) return;
      days.push({
        id: `rankplan_${plan.id}_w1_d${index + 1}`,
        label: cleanText(template.title, 60) || `День ${index + 1}`,
        focus: cleanText(template.title, 120) || undefined,
        exercises,
      });
    });
    if (days.length > 0) {
      weeks.push({
        id: `rankplan_${plan.id}_w1`,
        label: 'Неделя 1',
        days,
      });
    }
  }

  if (weeks.length === 0) return null;

  const primaryExercises = weeks[0].days.flatMap((day) => day.exercises);
  const lifts = Array.from(
    new Set(
      primaryExercises
        .map((exercise) => exercise.lift)
        .filter((lift): lift is CycleLift => Boolean(lift && lift !== 'accessory' && lift !== 'main')),
    ),
  );
  const mainLifts: CycleLift[] = lifts.length > 0 ? lifts : mainLift ? [mainLift] : [];

  const weekNotes = weeks.map(
    (week, index) =>
      cleanText(weeksSource[index]?.note, 240) || `${week.label}: по плану наставника.`,
  );
  const milestoneLast = plan.milestones?.[plan.milestones.length - 1]?.target;
  const description = [cleanText(plan.summary, 600), cleanText(plan.feasibility, 600)]
    .filter(Boolean)
    .join(' ');
  const warnings = Array.isArray(plan.warnings) && plan.warnings.length > 0
    ? plan.warnings.map((item) => cleanText(item, 300)).filter(Boolean)
    : ['План-рекомендация: ориентируйтесь на самочувствие и технику.'];
  const nutrition = (plan.nutrition || []).map((item) => cleanText(item, 260)).filter(Boolean);
  const sleep = (plan.sleep || []).map((item) => cleanText(item, 260)).filter(Boolean);

  return {
    id: `rankplan_${plan.id}`,
    name: `${movementShortName(movement)} · план наставника`,
    author: plan.provider && plan.provider !== 'fallback' ? 'ИИ-наставник GetFit' : 'Наставник GetFit',
    goal: cycleGoalFor(movement),
    level: 'intermediate',
    kind: 'program',
    mainLifts,
    weeksCount: weeks.length,
    daysPerWeek: Math.max(...weeks.map((week) => week.days.length)),
    description: description || `План подготовки: ${movementShortName(movement)}.`,
    focus: cleanText(plan.summary, 200) || movementShortName(movement),
    equipment: cleanText(plan.answers?.equipment, 160) || 'По плану',
    warnings,
    expectedResult: milestoneLast || 'Ориентир по контрольным тестам плана.',
    recovery: sleep.join(' ') || 'Сон и восстановление по самочувствию.',
    whatElse: nutrition.length ? nutrition : ['Питание и восстановление по плану.'],
    avoid: ['Работа через боль', 'Резкое повышение нагрузки', 'Отказные подходы без подготовки'],
    restGuidance: ['Основные подходы — 2–3 минуты.', 'Подсобка — 60–90 секунд.'],
    progression: cleanText(plan.feasibility, 600) || 'Двигайтесь по плану и корректируйте нагрузку по самочувствию.',
    weekNotes,
    accessoryPolicy: 'Подсобка по плану, без отказа в первых подходах.',
    weeks,
    source:
      plan.provider && plan.provider !== 'fallback'
        ? 'План ИИ-наставника GetFit'
        : 'План наставника GetFit (детерминированный расчёт)',
    custom: true,
  };
}

/** Сохраняет шаблоны в локальное хранилище (если App не передал свой обработчик). */
export function savePlanTemplatesToStorage(templates: WorkoutPlan[]): void {
  if (!templates.length || typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem('getfit_custom_templates');
    const parsed = raw ? JSON.parse(raw) : [];
    const existing: WorkoutPlan[] = Array.isArray(parsed) ? parsed : [];
    const byId = new Map(existing.map((item) => [item.id, item]));
    for (const template of templates) byId.set(template.id, template);
    window.localStorage.setItem('getfit_custom_templates', JSON.stringify(Array.from(byId.values())));
  } catch {
    // ignore
  }
}

/** Максимальные значения для расчёта процентов цикла. */
export function buildInitialCycleMaxes(
  movement: SportMovement,
  options: {
    currentValue?: number;
    oneRepMaxKg?: Record<string, unknown>;
  } = {},
): Partial<Record<CycleLift, number>> {
  const maxes: Partial<Record<CycleLift, number>> = {};
  const lift = mainCycleLiftForMovement(movement);
  if (!lift) return maxes;
  const manual = options.oneRepMaxKg || {};
  const keysByLift: Record<string, string[]> = {
    squat: ['squat', 'присед', 'приседания со штангой'],
    bench: ['bench', 'жим лежа', 'жим лёжа', 'жим штанги лежа'],
    deadlift: ['deadlift', 'становая', 'становая тяга'],
    ohp: ['ohp', 'overhead', 'жим стоя', 'жим штанги стоя'],
  };
  let value = 0;
  for (const [key, raw] of Object.entries(manual)) {
    const normalized = key.toLowerCase().replace(/ё/g, 'е').trim();
    if (!(keysByLift[lift] || []).some((alias) => alias === normalized)) continue;
    const parsed = Number(String(raw).replace(',', '.').replace(/[^\d.]/g, ''));
    if (Number.isFinite(parsed) && parsed > value) value = parsed;
  }
  if (value <= 0 && Number(options.currentValue) > 0) {
    value = Number(options.currentValue);
  }
  if (value > 0) maxes[lift] = round2_5(value);
  return maxes;
}

/**
 * Сохраняет цикл в пользовательские и делает его активным.
 * `saveCustomCycles`/`saveActiveCycle` сами сообщают приложению событием
 * `getfit-cycle-updated`, поэтому облачная синхронизация подхватит изменения.
 */
export function startRankPlanCycle(
  plan: RankGoalPlan,
  movement: SportMovement,
  options: {
    startDate?: string;
    maxes?: Partial<Record<CycleLift, number>>;
  } = {},
): RankCycleStartResult | null {
  const cycle = planToCycleTemplate(plan, movement);
  if (!cycle) return null;

  const existing = loadCustomCycles();
  const nextCustom = [
    cycle,
    ...existing.filter((item) => item.id !== cycle.id),
  ];
  saveCustomCycles(nextCustom);

  const maxes: Partial<Record<CycleLift, number>> = {};
  for (const [key, raw] of Object.entries(options.maxes || {})) {
    const value = Number(raw);
    if (Number.isFinite(value) && value > 0) {
      maxes[key as CycleLift] = Math.round(value * 10) / 10;
    }
  }

  const active: ActiveCycle = {
    templateId: cycle.id,
    startDate: options.startDate || localDayKey(),
    weekIndex: 0,
    maxes,
    completed: {},
  };
  saveActiveCycle(active);
  return { cycle, active };
}

/** Удалить сохранённый цикл плана (используется при пересборке/очистке). */
export function removeRankPlanStoredCycle(planId: string): void {
  try {
    if (typeof window === 'undefined') return;
    const raw = window.localStorage.getItem(CYCLE_CUSTOM_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cycleId = `rankplan_${planId}`;
        saveCustomCycles(parsed.filter((item: any) => item?.id !== cycleId));
      }
    }
  } catch {
    // ignore
  }
}
