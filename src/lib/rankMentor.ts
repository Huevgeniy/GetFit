/**
 * ИИ-наставник по разрядам: вопросы только по неизвестным фактам,
 * детерминированный базовый план (работает без ИИ) и строгая проверка
 * ответа модели. Все числа в базовом плане считаются из текущего
 * результата, цели и срока — без выдуманных нормативов.
 */
import type {
  AiMemoryEntry,
  RankGoalPlan,
  RankLevel,
  RankPlanDay,
  RankPlanExercise,
  RankPlanTemplate,
  RankPlanWeek,
  SportMovement,
  UserProfile,
  WorkoutRecord,
} from '../types';
import { AI_MEMORY_FIELDS, normalizeAiMemory, upsertAiMemory } from './aiContext';
import { localDayKey } from './date';
import { isCompletedWorkout, localDateKey, workoutTimestamp } from './progress';

export interface MentorQuestion {
  key: string;
  label: string;
  question: string;
  placeholder?: string;
  options?: string[];
}

export interface MentorContextInput {
  user: UserProfile;
  workouts?: WorkoutRecord[];
  movement?: SportMovement | null;
  goal?: { targetDate?: string } | null;
}

export interface RankPlanRequest {
  goalId?: string;
  movementId: string;
  level?: RankLevel | string;
  targetValue: number;
  targetDate?: string;
  currentValue?: number;
  currentTitle?: string;
  unit?: string;
  answers?: Record<string, string>;
  today?: string;
}

const QUESTION_ORDER = [
  'training_days_per_week',
  'session_minutes',
  'goal_priority',
  'deadline',
  'training_place',
  'equipment',
  'favorite_exercises',
  'unavailable_exercises',
  'protein_readiness',
  'sleep_readiness',
  'supplements',
];

const QUESTION_META: Record<string, { question: string; placeholder?: string; options?: string[] }> = {
  training_days_per_week: {
    question: 'Сколько дней в неделю реально готов тренироваться?',
    placeholder: 'Например: 3',
    options: ['2', '3', '4', '5'],
  },
  session_minutes: {
    question: 'Сколько минут обычно есть на одну тренировку?',
    placeholder: 'Например: 60',
    options: ['30', '45', '60', '90'],
  },
  goal_priority: {
    question: 'Если цели начнут конкурировать, что важнее?',
    placeholder: 'Например: разряд важнее формы',
    options: ['Разряд — главное', 'Форма и здоровье', 'Вес и состав тела', 'Техника и сила'],
  },
  deadline: {
    question: 'К какому сроку хочется подойти к цели? (можно «без срока»)',
    placeholder: 'Например: к июню или без срока',
    options: ['Без срока', 'Через 8 недель', 'Через 12 недель'],
  },
  training_place: {
    question: 'Где будешь тренироваться?',
    placeholder: 'Зал, дом или улица',
    options: ['Зал', 'Дом', 'Улица/площадка', 'Смешанно'],
  },
  equipment: {
    question: 'Какое оборудование доступно?',
    placeholder: 'Например: штанга, стойки, турник',
  },
  favorite_exercises: {
    question: 'Какие упражнения любишь и хочешь видеть в плане?',
    placeholder: 'Например: присед, подтягивания',
  },
  unavailable_exercises: {
    question: 'Что нельзя делать или чего лучше избегать?',
    placeholder: 'Например: становая из-за спины',
  },
  protein_readiness: {
    question: 'Готов добавить больше белка в рацион?',
    placeholder: 'Да, частично или нет',
    options: ['Да, готов', 'Частично', 'Нет, не готов'],
  },
  sleep_readiness: {
    question: 'Готов поработать над режимом сна?',
    placeholder: 'Да, частично или нет',
    options: ['Да, готов', 'Частично', 'Нет, не готов'],
  },
  supplements: {
    question: 'Какие добавки уже принимаешь?',
    placeholder: 'Например: креатин, протеин или «ничего»',
  },
  pool_access: {
    question: 'Есть ли доступ к бассейну и какой длины дорожки?',
    placeholder: '25 м, 50 м или нет бассейна',
    options: ['Бассейн 25 м', 'Бассейн 50 м', 'Нет бассейна'],
  },
};

function cleanText(value: unknown, max = 300): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2_5(value: number): number {
  return Math.round(value / 2.5) * 2.5;
}

/** Факты из памяти и данных приложения: их не спрашиваем повторно. */
export function inferKnownFacts(input: MentorContextInput): Record<string, string> {
  const user = input.user;
  const facts: Record<string, string> = {};
  for (const entry of normalizeAiMemory(user?.aiMemory)) {
    const value = cleanText(entry.value, 300);
    if (value) facts[entry.key] = value;
  }
  if (!facts.supplements && user?.activeSupplements?.trim()) {
    facts.supplements = cleanText(user.activeSupplements, 200);
  } else if (!facts.supplements && Array.isArray(user?.micronutrientSupplements) && user.micronutrientSupplements.length > 0) {
    facts.supplements = 'Добавки уже указаны в профиле';
  }
  if (!facts.unavailable_exercises && user?.injuriesAndLimitations?.trim()) {
    facts.unavailable_exercises = cleanText(user.injuriesAndLimitations, 200);
  }
  if (!facts.deadline && input.goal?.targetDate) {
    facts.deadline = input.goal.targetDate;
  }
  if (!facts.protein_readiness && Number(user?.customProteinTarget) > 0) {
    facts.protein_readiness = `Уже отслеживает белок (цель ${Math.round(Number(user.customProteinTarget))} г)`;
  }
  if (!facts.training_place && user?.trainingStylePreference) {
    facts.training_place = cleanText(user.trainingStylePreference, 100);
  }

  const now = Date.now();
  const workouts = (input.workouts || []).filter((workout) => workout && isCompletedWorkout(workout));
  const dated = workouts
    .map((workout) => ({ workout, ts: workoutTimestamp(workout) }))
    .filter((item) => item.ts > 0 && now - item.ts <= 28 * 24 * 60 * 60 * 1000)
    .sort((a, b) => a.ts - b.ts);

  if (!facts.training_days_per_week && dated.length >= 3) {
    const uniqueDays = new Set(dated.map((item) => localDateKey(item.ts)));
    const perWeek = clamp(Math.round(uniqueDays.size / 4), 1, 7);
    if (perWeek >= 1) facts.training_days_per_week = `${perWeek} (по истории тренировок)`;
  }
  if (!facts.session_minutes) {
    const durations = dated
      .map((item) => Number(item.workout.durationMinutes) || 0)
      .filter((value) => value >= 10);
    if (durations.length >= 1) {
      const avg = durations.reduce((sum, value) => sum + value, 0) / durations.length;
      facts.session_minutes = `${Math.max(15, Math.round(avg / 5) * 5)} (среднее по истории)`;
    }
  }
  return facts;
}

/** Вопросы только по тем фактам, которых ещё нет в приложении и памяти. */
export function buildMentorQuestions(input: MentorContextInput): MentorQuestion[] {
  const facts = inferKnownFacts(input);
  const defs = new Map(AI_MEMORY_FIELDS.map((field) => [field.key, field]));
  const keys = [...QUESTION_ORDER];
  if (input.movement?.category === 'swimming' && !keys.includes('pool_access')) {
    keys.splice(keys.indexOf('supplements'), 0, 'pool_access');
  }
  return keys
    .filter((key) => !facts[key])
    .map((key) => {
      const def = defs.get(key);
      const meta = QUESTION_META[key];
      return {
        key,
        label: def?.label || key,
        question: meta?.question || def?.question || `Уточните: ${def?.label || key}`,
        placeholder: meta?.placeholder,
        options: meta?.options,
      };
    });
}

/** Сохраняет ответы анкеты в память ИИ, чтобы не спрашивать их снова. */
export function applyMentorAnswers(
  memory: AiMemoryEntry[] | undefined,
  answers: Record<string, string>,
): AiMemoryEntry[] {
  const items = Object.entries(answers || {})
    .map(([key, value]) => ({ key, value: cleanText(value, 300), source: 'user' as const }))
    .filter((item) => item.value);
  return upsertAiMemory(memory, items);
}

const LEVEL_TITLES: Record<string, string> = {
  '3_junior': '3 юношеский',
  '2_junior': '2 юношеский',
  '1_junior': '1 юношеский',
  '3_adult': '3 разряд',
  '2_adult': '2 разряд',
  '1_adult': '1 разряд',
  cms: 'КМС',
  ms: 'МС',
  msmk: 'МСМК',
  elite: 'Элита',
};

export function rankLevelTitle(level?: string): string {
  if (!level) return 'цель';
  return LEVEL_TITLES[String(level)] || String(level);
}

/** Чистое название движения без федерации и пояснений в скобках. */
export function cleanMovementName(movement: SportMovement): string {
  const name = String(movement.name || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/·.*$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return name || movement.name;
}

type PlanKind = 'strength' | 'reps' | 'run' | 'swim' | 'steps' | 'time';

function planKindFor(movement: SportMovement): PlanKind {
  if (movement.category === 'swimming' || movement.performance?.activity === 'swimming') return 'swim';
  if (movement.valueKind === 'time') {
    return 'run';
  }
  if (movement.category === 'gto') return 'time';
  if (movement.valueKind === 'steps' || movement.id === 'daily_steps') return 'steps';
  if (movement.valueKind === 'reps') return 'reps';
  return 'strength';
}

function parseLeadingNumber(text: string | undefined, fallback: number, min: number, max: number): number {
  const match = String(text || '').match(/(\d+(?:[.,]\d+)?)/);
  if (!match) return fallback;
  const value = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(value)) return fallback;
  return clamp(Math.round(value), min, max);
}

function sanitizeAnswers(raw: unknown): Record<string, string> {
  const allowed = new Set(AI_MEMORY_FIELDS.map((field) => field.key));
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!allowed.has(key)) continue;
    const text = cleanText(value, 300);
    if (text) result[key] = text;
  }
  return result;
}

function isHomeStyle(answers: Record<string, string>): boolean {
  const place = `${answers.training_place || ''} ${answers.equipment || ''}`.toLowerCase();
  const hasGym = /зал|штанга|стойк|скамь/.test(place) && !/нет зал|без зала/.test(place);
  return /дом|улиц|площадк|турник|резин/.test(place) && !hasGym;
}

function accessoriesFor(mainName: string, home: boolean): string[] {
  const text = mainName.toLowerCase().replace(/ё/g, 'е');
  if (home) {
    if (/жим|брус|отжим/.test(text)) return ['Отжимания', 'Планка', 'Австралийские подтягивания'];
    if (/подтяг|бицепс/.test(text)) return ['Австралийские подтягивания', 'Отжимания', 'Планка'];
    if (/присед|станов|тяга/.test(text)) return ['Приседания', 'Выпады', 'Планка'];
    return ['Приседания', 'Отжимания', 'Планка'];
  }
  if (/жим.*стоя|жим над голов/.test(text)) return ['Жим гантелей сидя', 'Боковые подъёмы гантелей', 'Планка'];
  if (/жим/.test(text)) return ['Жим гантелей под углом', 'Тяга штанги в наклоне', 'Трицепс на блоке'];
  if (/присед/.test(text)) return ['Румынская тяга', 'Выпады с гантелями', 'Планка'];
  if (/станов|тяга/.test(text)) return ['Тяга штанги в наклоне', 'Подъём таза со штангой', 'Планка'];
  if (/подтяг/.test(text)) return ['Тяга штанги в наклоне', 'Тяга гантели одной рукой', 'Планка'];
  if (/брус|отжим/.test(text)) return ['Жим гантелей лёжа', 'Отжимания', 'Планка'];
  if (/бицепс/.test(text)) return ['Молотковые сгибания', 'Тяга верхнего блока', 'Планка'];
  return ['Приседания', 'Отжимания', 'Планка'];
}

function formatPlanValue(kind: PlanKind, value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (kind === 'run' || kind === 'swim' || kind === 'time') {
    const sec = round1(value);
    if (sec >= 60) {
      const minutes = Math.floor(sec / 60);
      const seconds = Math.round((sec - minutes * 60) * 10) / 10;
      return `${minutes}:${String(Math.floor(seconds)).padStart(2, '0')}${seconds % 1 ? `,${Math.round((seconds % 1) * 10)}` : ''}`;
    }
    return `${sec} с`;
  }
  if (kind === 'reps' || kind === 'steps') return String(Math.round(value));
  return `${round1(value)} кг`;
}

function parseRepsNumber(value: string | undefined, fallback: number): number {
  const match = String(value || '').match(/\d+/);
  if (!match) return fallback;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function buildWeeksCount(request: RankPlanRequest, today: string): { weeks: number; note?: string } {
  let weeks = 6;
  let note: string | undefined;
  if (request.targetDate && /^\d{4}-\d{2}-\d{2}/.test(request.targetDate)) {
    const target = new Date(`${request.targetDate.slice(0, 10)}T00:00:00`);
    const start = new Date(`${today}T00:00:00`);
    if (!Number.isNaN(target.getTime()) && !Number.isNaN(start.getTime())) {
      const days = Math.round((target.getTime() - start.getTime()) / 86400000);
      if (days < 0) {
        weeks = 4;
        note = 'Указанный срок уже прошёл — план построен от сегодняшней даты.';
      } else if (days < 21) {
        weeks = 3;
        note = 'До срока меньше трёх недель — план короткий, без форсирования нагрузки.';
      } else {
        weeks = clamp(Math.floor(days / 7), 3, 16);
      }
    }
  }
  return { weeks, note };
}

interface DaySlot {
  focus: string;
  role: 'heavy' | 'volume' | 'accessory' | 'light' | 'intervals' | 'tempo' | 'easy' | 'drill';
}

function buildDaySlots(kind: PlanKind, daysPerWeek: number): DaySlot[] {
  const count = clamp(daysPerWeek, 2, 6);
  if (kind === 'strength' || kind === 'reps') {
    const base: DaySlot[] = [
      { focus: 'Основное движение · сила', role: 'heavy' },
      { focus: 'Объём и техника', role: 'volume' },
      { focus: 'Подсобка и слабые места', role: 'accessory' },
      { focus: 'Лёгкая техника и кор', role: 'light' },
    ];
    return Array.from({ length: count }, (_, index) => base[index % base.length]);
  }
  if (kind === 'run' || kind === 'swim') {
    const base: DaySlot[] = [
      { focus: 'Интервалы', role: 'intervals' },
      { focus: 'Темповый отрезок', role: 'tempo' },
      { focus: 'Спокойная база', role: 'easy' },
      { focus: 'Техника и дрилл', role: 'drill' },
    ];
    return Array.from({ length: count }, (_, index) => base[index % base.length]);
  }
  return Array.from({ length: count }, (_, index) => ({
    focus: index % 2 === 0 ? 'Спокойная ходьба' : 'Прогулка с ускорениями',
    role: 'easy' as const,
  }));
}

function createMainExercise(
  kind: PlanKind,
  role: DaySlot['role'],
  weekIndex: number,
  weeksCount: number,
  mainName: string,
  targetValue: number,
  unit: string,
  movement: SportMovement,
): RankPlanExercise {
  const deload = weeksCount >= 5 && (weekIndex + 1) % 4 === 0 && weekIndex !== weeksCount - 1;
  const isTestWeek = weekIndex === weeksCount - 1;

  if (kind === 'run' || kind === 'swim') {
    const dist = movement.performance?.distanceM;
    const distanceText = dist ? `${dist} м` : 'отрезок';
    const easyLabel = kind === 'swim' ? 'Лёгкое плавание' : 'Лёгкий бег';
    if (isTestWeek && role === 'intervals') {
      return {
        name: `${mainName} · контрольный тест`,
        sets: 1,
        reps: '1',
        note: `Цель: ${targetValue} ${unit}. Полностью восстановись перед попыткой.`,
      };
    }
    if (deload) {
      return {
        name: role === 'easy' || role === 'drill' ? `${easyLabel} 15–20 минут` : `${mainName} · спокойная техника`,
        sets: 3,
        reps: '1',
        note: 'Разгрузочная неделя: ниже объём, без работы на пределе.',
      };
    }
    if (role === 'intervals') {
      return {
        name: `${mainName} · интервалы`,
        sets: clamp(4 + Math.floor(weekIndex / 2), 4, 8),
        reps: '1',
        note: `Отрезки по ${distanceText} с полным восстановлением между повторами.`,
      };
    }
    if (role === 'tempo') {
      return {
        name: `${mainName} · темповый отрезок`,
        sets: clamp(2 + Math.floor(weekIndex / 3), 2, 4),
        reps: '1',
        note: `Ровный темп, чуть быстрее привычного; ориентир цели — ${targetValue} ${unit}.`,
      };
    }
    if (role === 'drill') {
      return {
        name: kind === 'swim' ? 'Плавание · техника и дыхание' : 'Бег · техника и стопы',
        sets: 4,
        reps: '1',
        note: 'Короткие отрезки с концентрацией на технике, без гонки за временем.',
      };
    }
    return {
      name: `${easyLabel} 20–30 минут`,
      sets: 1,
      reps: '1',
      note: 'Разговорный темп, восстановление после качественных дней.',
    };
  }

  if (kind === 'steps') {
    const fraction = weeksCount <= 1 ? 1 : 0.65 + (0.35 * (weekIndex + 1)) / weeksCount;
    const targetSteps = Math.round((targetValue * fraction) / 500) * 500;
    return {
      name: role === 'easy' ? 'Спокойная ходьба' : 'Ходьба с ускорениями',
      sets: 1,
      reps: '1',
      note: `Ориентир на день: около ${targetSteps} шагов. Самочувствие важнее цифры.`,
    };
  }

  if (kind === 'time') {
    return {
      name: `${mainName} · контрольный подход`,
      sets: 3,
      reps: '1',
      note: `Работай по самочувствию; ориентир цели — ${targetValue} ${unit}.`,
    };
  }

  if (kind === 'reps') {
    const targetReps = Math.max(1, Math.round(targetValue));
    if (isTestWeek) {
      return {
        name: mainName,
        sets: 3,
        reps: String(Math.max(1, Math.round(targetReps * 0.9))),
        note: role === 'heavy' ? `Контрольный тест: цель ${targetReps} ${unit}.` : 'Техника и запас до отказа.',
      };
    }
    const factor = deload ? 0.6 : role === 'heavy' ? 0.78 + 0.06 * Math.min(weekIndex, 3) / 3 : role === 'volume' ? 0.72 + 0.05 * Math.min(weekIndex, 3) / 3 : 0.65;
    const reps = Math.max(1, Math.round(targetReps * Math.min(0.95, factor)));
    return {
      name: mainName,
      sets: deload ? 3 : role === 'heavy' ? 4 : 3,
      reps: String(reps),
      note: role === 'heavy' ? 'Каждый подход с запасом 1–2 повтора в начале недели.' : 'Чистая техника, без отказа в первых подходах.',
    };
  }

  // Силовые: проценты от текущего 1ПМ (или цели, если текущий неизвестен).
  const percent = isTestWeek
    ? role === 'heavy' ? 92 : 82
    : deload
      ? role === 'heavy' ? 62 : 55
      : role === 'heavy'
        ? Math.min(88, 68 + weekIndex * 2.5)
        : role === 'volume'
          ? Math.min(82, 62 + weekIndex * 2)
          : role === 'accessory'
            ? 60
            : 55;
  const reps =
    isTestWeek
      ? role === 'heavy' ? '2–3' : '5'
      : deload
        ? '5'
        : role === 'heavy'
          ? String(Math.max(3, 7 - Math.floor(weekIndex / 2)))
          : role === 'volume'
            ? '6–8'
            : role === 'accessory'
              ? '8–10'
              : '5';
  const sets = deload ? 3 : role === 'heavy' ? (isTestWeek ? 3 : 4) : 3;
  return {
    name: mainName,
    sets,
    reps,
    percent: round1(percent),
    note: role === 'heavy' ? 'Разминка перед рабочими подходами; техника важнее веса.' : role === 'accessory' ? 'Лёгкая техника, без отказа.' : 'Контролируй скорость и амплитуду.',
  };
}

export function buildFallbackRankPlan(request: RankPlanRequest, movement: SportMovement): RankGoalPlan {
  const today = request.today || localDayKey();
  const kind = planKindFor(movement);
  const answers = sanitizeAnswers(request.answers);
  const target = Math.max(0, Number(request.targetValue) || 0);
  const current = Math.max(0, Number(request.currentValue) || 0);
  const unit = cleanText(request.unit || movement.unit, 20) || movement.unit;
  const mainName = cleanMovementName(movement);
  const higherBetter = kind !== 'run' && kind !== 'swim' && kind !== 'time';
  const daysPerWeek = parseLeadingNumber(answers.training_days_per_week, 3, 2, 6);
  const { weeks: weeksCount, note: deadlineNote } = buildWeeksCount(request, today);
  const reference = current > 0 ? current : target;
  const home = isHomeStyle(answers);
  const accessories = accessoriesFor(mainName, home);
  const slots = buildDaySlots(kind, daysPerWeek);
  const levelLabel = rankLevelTitle(request.level);

  const weeks: RankPlanWeek[] = [];
  for (let weekIndex = 0; weekIndex < weeksCount; weekIndex += 1) {
    const deload =
      weeksCount >= 5 && (weekIndex + 1) % 4 === 0 && weekIndex !== weeksCount - 1;
    const isTestWeek = weekIndex === weeksCount - 1;
    const days: RankPlanDay[] = slots.map((slot, dayIndex) => {
      const mainExercise = createMainExercise(
        kind,
        slot.role,
        weekIndex,
        weeksCount,
        mainName,
        target,
        unit,
        movement,
      );
      const exerciseList: RankPlanExercise[] = [mainExercise];
      if (kind === 'strength' || kind === 'reps') {
        const addAccessories = slot.role === 'accessory' || slot.role === 'volume' || slot.role === 'light' || kind === 'reps';
        if (addAccessories) {
          for (const name of accessories.slice(0, slot.role === 'accessory' ? 3 : 2)) {
            if (name.toLowerCase() === mainName.toLowerCase()) continue;
            exerciseList.push({
              name,
              sets: deload ? 2 : 3,
              reps: kind === 'reps' ? '8–12' : '10–12',
              note: 'Подсобное упражнение, без отказа в первых подходах.',
            });
          }
        }
      }
      return {
        day: `День ${dayIndex + 1}`,
        focus: deload ? `${slot.focus} · разгрузка` : isTestWeek && dayIndex === 0 ? `${slot.focus} · контрольный тест` : slot.focus,
        exercises: exerciseList,
      };
    });
    weeks.push({
      week: weekIndex + 1,
      label: isTestWeek ? `Неделя ${weekIndex + 1} · контрольная` : deload ? `Неделя ${weekIndex + 1} · разгрузка` : `Неделя ${weekIndex + 1}`,
      days,
      note: isTestWeek
        ? 'Контрольная неделя: проверяем результат в целевой попытке, без лишнего объёма.'
        : deload
          ? 'Разгрузка: меньше объём, чтобы восстановиться перед следующими неделями.'
          : 'Плавное повышение нагрузки; при плохом самочувствии оставь объём прежним.',
    });
  }

  const weeklySchedule = slots.map((slot, index) => {
    const firstWeekDay = weeks[0]?.days[index];
    const names = (firstWeekDay?.exercises || []).map((exercise) => exercise.name).slice(0, 4).join(', ');
    return `День ${index + 1} — ${slot.focus}: ${names || mainName}.`;
  });

  const templates: RankPlanTemplate[] = (weeks[0]?.days || []).map((day, index) => {
    const slot = slots[index];
    return {
      title: `${mainName}: ${slot?.focus || day.focus || `день ${index + 1}`}`,
      scheduledDay: 'Любой день',
      restBetweenExercisesMinutes: 2,
      exercises: day.exercises.map((exercise) => {
        const targetWeight =
          exercise.percent && reference > 0 && kind === 'strength'
            ? round2_5((reference * exercise.percent) / 100)
            : undefined;
        const notes = [
          exercise.note,
          exercise.percent ? `≈ ${exercise.percent}% от ориентира ${formatPlanValue(kind, reference)}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
        return {
          name: exercise.name,
          sets: exercise.sets || 3,
          reps: parseRepsNumber(exercise.reps, 1),
          ...(targetWeight ? { targetWeight } : {}),
          restMinutes: exercise.percent ? 2 : 1.5,
          ...(notes ? { notes } : {}),
        };
      }),
    };
  });

  const checkpointWeeks = Array.from(
    new Set([
      Math.max(1, Math.round(weeksCount / 2)),
      Math.max(1, Math.round(weeksCount * 0.75)),
      weeksCount,
    ]),
  ).filter((weekNumber) => weekNumber >= 1 && weekNumber <= weeksCount);

  const milestones = checkpointWeeks.map((weekNumber) => {
    const fraction = weeksCount > 0 ? Math.min(1, weekNumber / weeksCount) : 1;
    if (current > 0) {
      const progressValue = higherBetter
        ? current + (target - current) * fraction
        : current - (current - target) * fraction;
      const formatted = formatPlanValue(kind, progressValue);
      return {
        week: weekNumber,
        target:
          weekNumber === weeksCount
            ? `Контрольный тест на цель: ${formatPlanValue(kind, target)}`
            : `Ориентир ${formatted} — контрольный тест и корректировка плана`,
      };
    }
    return {
      week: weekNumber,
      target:
        weekNumber === weeksCount
          ? `Контрольный тест на цель: ${formatPlanValue(kind, target)}`
          : 'Контрольный тест и корректировка плана по самочувствию',
    };
  });

  let feasibility: string;
  if (current > 0) {
    if (higherBetter) {
      const gap = round1(target - current);
      feasibility =
        gap <= 0
          ? `Текущий результат ${formatPlanValue(kind, current)} уже не ниже цели ${formatPlanValue(kind, target)} — можно закрепить результат и выбрать следующую ступень.`
          : `Ориентир: прибавить ${formatPlanValue(kind, gap).replace(' кг', '')} ${unit === 'кг' ? 'кг' : unit} за ${weeksCount} нед. (${Math.round((gap / current) * 100)}% от текущего результата). Темп ориентировочный и зависит от восстановления.`;
    } else {
      const gap = round1(current - target);
      feasibility =
        gap <= 0
          ? `Текущий результат ${formatPlanValue(kind, current)} уже не хуже цели ${formatPlanValue(kind, target)} — можно закрепить и усложнить задачу.`
          : `Ориентир: улучшить результат на ${formatPlanValue(kind, gap)} за ${weeksCount} нед. (${Math.round((gap / Math.max(current, 0.1)) * 100)}% от текущего). Темп ориентировочный.`;
    }
  } else {
    feasibility = `Текущий результат не указан: план построен от целевого значения ${formatPlanValue(kind, target)}. Перед стартом зафиксируй текущий результат, чтобы пересчитать веса и темп.`;
  }

  const proteinAnswer = answers.protein_readiness || '';
  const sleepAnswer = answers.sleep_readiness || '';
  const supplementsAnswer = answers.supplements || '';
  const nutrition =
    /нет/i.test(proteinAnswer)
      ? [
          'Белок — по желанию: можно начать с одного белкового приёма пищи в день без жёстких ограничений.',
          'Питание должно поддерживать вес и восстановление; резкие диеты в период набора результата не нужны.',
        ]
      : [
          'Распредели белковые продукты на 3–4 приёма пищи в течение дня.',
          'Конкретную норму белка и калорий обсуди с врачом или диетологом — приложение не заменяет консультацию.',
        ];
  const sleep =
    /нет/i.test(sleepAnswer)
      ? [
          'Сон — фундамент восстановления: попробуй хотя бы неделю ложиться и вставать в одно время.',
          'В тяжёлые тренировочные дни добавляй 15–20 минут сна, если есть возможность.',
        ]
      : [
          'Стабильный режим сна и достаточная продолжительность — приоритет в тяжёлые недели.',
          'Если утром пульс выше обычного или сил мало — снизь объём тренировки.',
        ];
  const supplements =
    supplementsAnswer && !/^(нет|ничего|нет\.?|ничего не принимаю)$/i.test(supplementsAnswer.trim())
      ? [
          `Учитывай уже принимаемые добавки: ${supplementsAnswer}.`,
          'Новые добавки — только после консультации с врачом; дозы не выдумываем.',
        ]
      : ['Сначала базовое питание, сон и восстановление; добавки — только по показаниям и после консультации с врачом.'];

  const warnings: string[] = [
    'Это план-рекомендация, а не медицинская консультация. При боли, травме или плохом самочувствии остановись и обратись к врачу.',
    'Прогноз темпа ориентировочный: результат зависит от регулярности, техники, сна и питания.',
  ];
  if (deadlineNote) warnings.push(deadlineNote);
  if (current <= 0) warnings.push('Текущий результат не указан — веса в процентах считаются от целевого значения.');
  if (home) warnings.push('Учтено, что тренировки проходят не в зале: часть подсобки заменена доступными упражнениями.');
  if (answerContainsUnavailable(answers)) {
    warnings.push(`Ограничение учтено: ${answers.unavailable_exercises}. Проверь, что в плане нет нежелательных упражнений.`);
  }
  if (movement.source && movement.source.verified === false) {
    warnings.push('Нормативы в приложении требуют сверки с официальной таблицей федерации; цель по значению могла быть рассчитана по встроенной редакции.');
  }

  const levelTitle = rankLevelTitle(request.level);
  const summary = `${mainName} — цель «${levelTitle}»: ${formatPlanValue(kind, target)}${request.targetDate ? ` к ${request.targetDate.slice(0, 10)}` : ''}. План на ${weeksCount} нед., ${daysPerWeek} тренировок в неделю.`;

  return {
    id: `rankplan_${movement.id}_${Date.now()}`,
    createdAt: new Date().toISOString(),
    provider: 'fallback',
    summary,
    feasibility,
    weeklySchedule,
    weeks,
    templates,
    nutrition,
    sleep,
    supplements,
    milestones,
    warnings,
    answers,
  };
}

function answerContainsUnavailable(answers: Record<string, string>): boolean {
  const text = answers.unavailable_exercises || '';
  return Boolean(text && !/^(нет|ничего|нет ограничений)$/i.test(text.trim()));
}

export const RANK_PLAN_SYSTEM_PROMPT = `Ты — ИИ-наставник GetFit по спортивным разрядам и силовым/кардио-целям.
Твоя задача — составить понятный план-рекомендацию по цели пользователя.

ЖЁСТКИЕ ПРАВИЛА:
1. Опирайся только на переданные числа: текущий результат, цель, срок, ответы анкеты и единый контекст пользователя. Никогда не придумывай нормативы, рекорды или результаты пользователя.
2. Если каких-то данных нет — прямо напиши это в warnings и не подставляй выдуманные значения.
3. Не обещай гарантированный результат и не давай медицинских диагнозов.
4. Уважай ограничения и травмы пользователя, его дни и минуты тренировок, доступное оборудование.
5. Верни СТРОГО валидный JSON без markdown и комментариев по схеме:
{
  "summary": "краткое описание плана",
  "feasibility": "честная оценка темпа и срока",
  "weeklySchedule": ["День 1 — ...", "..."],
  "weeks": [
    {
      "week": 1,
      "label": "Неделя 1",
      "note": "заметка недели",
      "days": [
        {
          "day": "День 1",
          "focus": "фокус дня",
          "exercises": [
            { "name": "упражнение", "sets": 4, "reps": "6-8", "percent": 70, "note": "подсказка" }
          ]
        }
      ]
    }
  ],
  "templates": [
    {
      "title": "название шаблона тренировки",
      "scheduledDay": "Любой день",
      "restBetweenExercisesMinutes": 2,
      "exercises": [
        { "name": "упражнение", "sets": 4, "reps": 6, "targetWeight": 80, "restMinutes": 2, "notes": "подсказка" }
      ]
    }
  ],
  "nutrition": ["совет по питанию"],
  "sleep": ["совет по сну"],
  "supplements": ["совет по добавкам без выдуманных доз"],
  "milestones": [{ "week": 4, "target": "контрольная точка" }],
  "warnings": ["честные предупреждения и допущения"]
}
Число недель в weeks должно соответствовать доступному сроку (обычно 3–16). В templates — 2–6 шаблонов тренировок. Пиши по-русски, коротко и по делу.`;

export function buildRankPlanPrompt(
  request: RankPlanRequest,
  movement: SportMovement,
  fallback: RankGoalPlan,
): string {
  const answers = sanitizeAnswers(request.answers);
  const lines = [
    'Данные цели (используй только эти числа):',
    `- Движение: ${movement.name} (id: ${movement.id}, федерация: ${movement.federation || 'не указана'})`,
    `- Единица измерения: ${request.unit || movement.unit}`,
    `- Тип результата: ${movement.valueKind || 'weight'}`,
    `- Целевой уровень: ${rankLevelTitle(request.level)}`,
    `- Целевое значение: ${request.targetValue}`,
    `- Текущий результат пользователя: ${request.currentValue && request.currentValue > 0 ? request.currentValue : 'не указан'}`,
    `- Текущий разряд: ${request.currentTitle || 'не указан'}`,
    `- Срок: ${request.targetDate || 'не указан'}`,
    `- Сегодня: ${request.today || localDayKey()}`,
    '',
    'Ответы анкеты (уже известные факты, не переспрашивай):',
    ...(Object.keys(answers).length
      ? Object.entries(answers).map(([key, value]) => `- ${key}: ${value}`)
      : ['- анкета пустая, используй данные выше и единый контекст']),
    '',
    'Рассчитанные ориентиры (можно использовать как опору, не противоречь им):',
    `- Длина плана: ${fallback.weeks?.length || 0} нед.`,
    `- Оценка: ${fallback.feasibility || '—'}`,
    '',
    'Составь план по схеме из системной инструкции. Все числа в плане должны быть либо из этих данных, либо простым расчётом от них (например, процент от текущего максимума). Не выдумывай новых нормативов.',
  ];
  return lines.join('\n');
}

function cleanStr(value: unknown, max: number): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanStringList(value: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => cleanStr(item, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function parseWeeks(raw: unknown): RankPlanWeek[] {
  if (!Array.isArray(raw)) return [];
  const result: RankPlanWeek[] = [];
  raw.slice(0, 16).forEach((weekRaw, weekIndex) => {
    if (!weekRaw || typeof weekRaw !== 'object') return;
    const value = weekRaw as Record<string, any>;
    const daysRaw = Array.isArray(value.days) ? value.days : [];
    const days: RankPlanDay[] = [];
    daysRaw.slice(0, 8).forEach((dayRaw, dayIndex) => {
      if (!dayRaw || typeof dayRaw !== 'object') return;
      const dayValue = dayRaw as Record<string, any>;
      const exercisesRaw = Array.isArray(dayValue.exercises) ? dayValue.exercises : [];
      const exercises: RankPlanExercise[] = [];
      exercisesRaw.slice(0, 10).forEach((exRaw) => {
        if (!exRaw || typeof exRaw !== 'object') return;
        const ex = exRaw as Record<string, any>;
        const name = cleanStr(ex.name, 100);
        if (!name) return;
        const setsNum = Number(ex.sets);
        const percentNum = Number(ex.percent);
        const exercise: RankPlanExercise = { name };
        if (Number.isFinite(setsNum)) exercise.sets = clamp(Math.round(setsNum), 1, 20);
        const reps = cleanStr(ex.reps, 24);
        if (reps) exercise.reps = reps;
        if (Number.isFinite(percentNum)) exercise.percent = clamp(round1(percentNum), 30, 110);
        const note = cleanStr(ex.note, 200);
        if (note) exercise.note = note;
        exercises.push(exercise);
      });
      if (exercises.length === 0) return;
      const day: RankPlanDay = {
        day: cleanStr(dayValue.day, 40) || `День ${dayIndex + 1}`,
        exercises,
      };
      const focus = cleanStr(dayValue.focus, 120);
      if (focus) day.focus = focus;
      days.push(day);
    });
    if (days.length === 0) return;
    const weekNumber = Number(value.week);
    const week: RankPlanWeek = {
      week: Number.isFinite(weekNumber) ? Math.max(1, Math.round(weekNumber)) : weekIndex + 1,
      label: cleanStr(value.label, 80) || `Неделя ${weekIndex + 1}`,
      days,
    };
    const note = cleanStr(value.note, 240);
    if (note) week.note = note;
    result.push(week);
  });
  return result;
}

function parseTemplates(raw: unknown): RankPlanTemplate[] {
  if (!Array.isArray(raw)) return [];
  const result: RankPlanTemplate[] = [];
  raw.slice(0, 8).forEach((templateRaw, index) => {
    if (!templateRaw || typeof templateRaw !== 'object') return;
    const value = templateRaw as Record<string, any>;
    const exercisesRaw = Array.isArray(value.exercises) ? value.exercises : [];
    const exercises: RankPlanTemplate['exercises'] = [];
    exercisesRaw.slice(0, 12).forEach((exRaw) => {
      if (!exRaw || typeof exRaw !== 'object') return;
      const ex = exRaw as Record<string, any>;
      const name = cleanStr(ex.name, 100);
      if (!name) return;
      const setsNum = Number(ex.sets);
      const repsNum = Number(ex.reps);
      const weightNum = Number(ex.targetWeight);
      const restNum = Number(ex.restMinutes);
      const item: RankPlanTemplate['exercises'][number] = {
        name,
        sets: Number.isFinite(setsNum) ? clamp(Math.round(setsNum), 1, 20) : 3,
        reps: Number.isFinite(repsNum) ? clamp(Math.round(repsNum), 1, 200) : 8,
      };
      if (Number.isFinite(weightNum) && weightNum > 0) item.targetWeight = clamp(Math.round(weightNum * 10) / 10, 0.5, 2000);
      if (Number.isFinite(restNum) && restNum > 0) item.restMinutes = clamp(Math.round(restNum * 2) / 2, 0.5, 15);
      const notes = cleanStr(ex.notes, 240);
      if (notes) item.notes = notes;
      exercises.push(item);
    });
    if (exercises.length === 0) return;
    const template: RankPlanTemplate = {
      title: cleanStr(value.title, 120) || `Тренировка ${index + 1}`,
      exercises,
    };
    const day = cleanStr(value.scheduledDay, 40);
    if (day) template.scheduledDay = day;
    const rest = Number(value.restBetweenExercisesMinutes);
    if (Number.isFinite(rest) && rest > 0) template.restBetweenExercisesMinutes = clamp(Math.round(rest), 0, 20);
    result.push(template);
  });
  return result;
}

function parseMilestones(raw: unknown): Array<{ week?: number; target: string }> {
  if (!Array.isArray(raw)) return [];
  const result: Array<{ week?: number; target: string }> = [];
  raw.slice(0, 12).forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const value = item as Record<string, any>;
    const target = cleanStr(value.target, 200);
    if (!target) return;
    const weekNum = Number(value.week);
    const entry: { week?: number; target: string } = { target };
    if (Number.isFinite(weekNum) && weekNum > 0) entry.week = Math.round(weekNum);
    result.push(entry);
  });
  return result;
}

/**
 * Проверка и нормализация ответа ИИ. Всё, что не прошло проверку,
 * заменяется детерминированным базовым планом.
 */
export function normalizeRankPlan(
  raw: unknown,
  fallback: RankGoalPlan,
  provider: string,
): RankGoalPlan {
  if (!raw || typeof raw !== 'object') return fallback;
  const value = raw as Record<string, any>;
  const summary = cleanStr(value.summary, 600);
  const weeks = parseWeeks(value.weeks);
  if (!summary && weeks.length === 0) return fallback;

  const weeklySchedule = cleanStringList(value.weeklySchedule, 10, 240);
  const nutrition = cleanStringList(value.nutrition, 8, 260);
  const sleep = cleanStringList(value.sleep, 8, 260);
  const supplements = cleanStringList(value.supplements, 8, 260);
  const warnings = cleanStringList(value.warnings, 8, 300);
  const templates = parseTemplates(value.templates);
  const milestones = parseMilestones(value.milestones);

  return {
    id: fallback.id,
    createdAt: fallback.createdAt,
    provider: provider || 'ai',
    summary: summary || fallback.summary,
    feasibility: cleanStr(value.feasibility, 600) || fallback.feasibility,
    weeklySchedule: weeklySchedule.length ? weeklySchedule : fallback.weeklySchedule,
    weeks: weeks.length ? weeks : fallback.weeks,
    templates: templates.length ? templates : fallback.templates,
    nutrition: nutrition.length ? nutrition : fallback.nutrition,
    sleep: sleep.length ? sleep : fallback.sleep,
    supplements: supplements.length ? supplements : fallback.supplements,
    milestones: milestones.length ? milestones : fallback.milestones,
    warnings: warnings.length ? warnings : fallback.warnings,
    answers: fallback.answers,
  };
}
