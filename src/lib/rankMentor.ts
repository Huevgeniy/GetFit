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
  RankPlanRevision,
  RankPlanTemplate,
  RankPlanWeek,
  SportMovement,
  UserProfile,
  WorkoutRecord,
} from '../types';
import { AI_MEMORY_FIELDS, normalizeAiMemory, upsertAiMemory } from './aiContext';
import { SPORT_MOVEMENTS } from '../data/ranksData';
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
  goal?: { targetDate?: string; groupId?: string; startValue?: number; startLevel?: string } | null;
  /** Дополнительные цели совмещённого плана (для подбора вопросов). */
  goals?: Array<{
    movementId: string;
    targetDate?: string;
    groupId?: string;
    groupLabel?: string;
    startValue?: number;
    startLevel?: string;
  }>;
  /** Новые/уточнённые ответы анкеты: важнее сохранённой памяти. */
  answers?: Record<string, string>;
}

/** Одна цель внутри совмещённого плана (или обычная одиночная цель). */
export interface RankPlanGoalInput {
  goalId?: string;
  movementId: string;
  movementName?: string;
  level?: RankLevel | string;
  targetValue: number;
  targetDate?: string;
  currentValue?: number;
  currentTitle?: string;
  unit?: string;
  groupId?: string;
  groupLabel?: string;
  startValue?: number;
  startLevel?: string;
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
  /** Выбранная весовая категория / группа нормативов. */
  groupId?: string;
  groupLabel?: string;
  /** Стартовая отметка цели. */
  startValue?: number;
  startLevel?: string;
  /** Несколько целей, объединённых в один совмещённый план. */
  goals?: RankPlanGoalInput[];
  answers?: Record<string, string>;
  today?: string;
  /** Комментарий пользователя к предыдущему плану: что поправить. */
  comment?: string;
  /** Предыдущая версия плана для правки по комментарию. */
  previousPlan?: RankGoalPlan;
}

const QUESTION_ORDER = [
  'training_days_per_week',
  'session_minutes',
  'work_schedule',
  'deadline',
  'goal_priority',
  'training_place',
  'equipment',
  'available_weights',
  'experience_level',
  'favorite_exercises',
  'unavailable_exercises',
  'injuries',
  'weight_cut',
  'competition_date',
  'sleep_quality',
  'sleep_readiness',
  'protein_readiness',
  'food_preferences',
  'supplements',
];

const WEIGHT_CLASS_CATEGORIES = new Set(['powerlifting', 'streetlifting', 'strongman']);
const NO_WEIGHT_STEP_CATEGORIES = new Set(['athletics', 'swimming', 'steps']);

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
  work_schedule: {
    question: 'Когда удобно тренироваться и как это совмещается с работой или учёбой?',
    placeholder: 'Например: пн/ср/пт после 19:00, выходные утром',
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
  available_weights: {
    question: 'Какой шаг блинов и гантелей доступен? (важно для весов в плане)',
    placeholder: 'Например: шаг 2.5 кг, есть 1.25 кг',
    options: ['Шаг 2.5 кг', 'Шаг 1.25 кг', 'Шаг 5 кг', 'Только гантели'],
  },
  experience_level: {
    question: 'Какой опыт в тренировках и базовых движениях?',
    placeholder: 'Например: 2 года, уверенно',
    options: ['Новичок', 'До 1 года', '1–3 года', 'Больше 3 лет'],
  },
  favorite_exercises: {
    question: 'Какие упражнения любишь и хочешь видеть в плане?',
    placeholder: 'Например: присед, подтягивания',
  },
  unavailable_exercises: {
    question: 'Что нельзя делать или чего лучше избегать?',
    placeholder: 'Например: становая из-за спины',
  },
  injuries: {
    question: 'Есть ли травмы или ограничения, которые надо учесть в плане?',
    placeholder: 'Например: нет или беспокоит плечо',
  },
  weight_cut: {
    question: 'Планируешь ли менять весовую категорию (сгонка или набор)?',
    placeholder: 'Например: нет, остаюсь в своей категории',
    options: ['Нет, остаюсь в категории', 'Да, сгонка веса', 'Да, набор веса'],
  },
  competition_date: {
    question: 'Планируешь ли старт или соревнования? Когда?',
    placeholder: 'Например: в марте или пока без старта',
    options: ['Пока без старта', 'Через 2–3 месяца', 'Через полгода'],
  },
  sleep_quality: {
    question: 'Сколько часов спишь и насколько качественный сон?',
    placeholder: 'Например: 6–7 часов, просыпаюсь разбитым',
  },
  sleep_readiness: {
    question: 'Готов поработать над режимом сна?',
    placeholder: 'Да, частично или нет',
    options: ['Да, готов', 'Частично', 'Нет, не готов'],
  },
  protein_readiness: {
    question: 'Готов добавить больше белка в рацион?',
    placeholder: 'Да, частично или нет',
    options: ['Да, готов', 'Частично', 'Нет, не готов'],
  },
  food_preferences: {
    question: 'Есть ли предпочтения или ограничения в еде? Что реально готов есть?',
    placeholder: 'Например: не люблю рыбу, готовлю дома',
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

const DEFAULT_WEIGHT_STEP_KG = 2.5;

function normalizeStepValue(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Округление веса до доступного шага (например, 104.2 → 105 при шаге 2.5 кг). */
export function roundToWeightStep(value: number, stepKg = DEFAULT_WEIGHT_STEP_KG): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const step = Number.isFinite(stepKg) && stepKg > 0 ? stepKg : DEFAULT_WEIGHT_STEP_KG;
  return normalizeStepValue(Math.round(value / step) * step);
}

/** Округление цели вверх до шага, чтобы план не оказался ниже норматива. */
export function roundUpToWeightStep(value: number, stepKg = DEFAULT_WEIGHT_STEP_KG): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const step = Number.isFinite(stepKg) && stepKg > 0 ? stepKg : DEFAULT_WEIGHT_STEP_KG;
  return normalizeStepValue(Math.ceil(value / step - 1e-9) * step);
}

function parseStepFromText(text: unknown, allowBareKg = true): number | null {
  const normalized = String(text || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/,/g, '.');
  if (!normalized.trim()) return null;
  const valid = (raw: string | undefined): number | null => {
    if (!raw) return null;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0.25 || value > 20) return null;
    return normalizeStepValue(value);
  };
  const direct = normalized.match(/(?:шаг|блин\w*|гантел\w*)[^\d]{0,18}(\d+(?:\.\d+)?)/);
  if (direct) {
    const prefix = normalized.slice(Math.max(0, (direct.index || 0) - 18), direct.index || 0);
    const value = valid(direct[1]);
    if (value && !/(нет|без|не\s+бывает)/i.test(prefix)) return value;
  }
  const after = normalized.match(/(\d+(?:\.\d+)?)\s*(?:кг|kg)?\s*(?:шаг|блин\w*)/);
  if (after) {
    const value = valid(after[1]);
    if (value) return value;
  }
  const only = normalized.match(
    /(?:только|лишь|максимум|минимум|доступн\w*|есть)[^\d]{0,20}(\d+(?:\.\d+)?)\s*(?:кг|kg)/,
  );
  if (only) {
    const value = valid(only[1]);
    if (value) return value;
  }
  const blinRe = /блин\w*[^\d]{0,18}(\d+(?:\.\d+)?)/g;
  let blinMatch: RegExpExecArray | null;
  while ((blinMatch = blinRe.exec(normalized))) {
    const prefix = normalized.slice(Math.max(0, blinMatch.index - 14), blinMatch.index);
    if (/(нет|без|не\s+бывает)/i.test(prefix)) continue;
    const value = valid(blinMatch[1]);
    if (value) return value;
  }
  if (allowBareKg) {
    const bareRe = /(\d+(?:\.\d+)?)\s*(?:кг|kg)(?![а-яёa-z])/gi;
    let bare: RegExpExecArray | null;
    while ((bare = bareRe.exec(normalized))) {
      const value = valid(bare[1]);
      if (value) return value;
    }
  }
  return null;
}

/**
 * Шаг весов: явный комментарий важнее прошлого плана, прошлый план важнее
 * ответа анкеты, по умолчанию 2.5 кг.
 */
export function resolveWeightStepKg(
  answers?: Record<string, string>,
  comment?: string,
  previousStep?: number,
): number {
  const fromComment = parseStepFromText(comment || '');
  if (fromComment) return fromComment;
  if (Number.isFinite(previousStep) && Number(previousStep) >= 0.25 && Number(previousStep) <= 20) {
    return normalizeStepValue(Number(previousStep));
  }
  const cleaned = sanitizeAnswers(answers);
  const fromAnswer = parseStepFromText(cleaned.available_weights || '');
  if (fromAnswer) return fromAnswer;
  return DEFAULT_WEIGHT_STEP_KG;
}

/** Округляет все значения «число кг» в тексте плана до шага весов. */
function roundWeightsInText(text: string, stepKg?: number): string {
  const raw = cleanText(text, 1200);
  if (!raw || !stepKg || stepKg <= 0) return raw;
  return raw.replace(
    /(-?\d+(?:[.,]\d+)?)\s*(кг|kg)(?![а-яёa-z])/gi,
    (match, numText, _unit, offset, whole) => {
      const value = Number(String(numText).replace(',', '.'));
      if (!Number.isFinite(value) || value <= 0) return match;
      const before = String(whole).slice(Math.max(0, Number(offset) - 16), Number(offset));
      // «До 67.5 кг» — официальная подпись весовой категории, её не округляем.
      if (/(?:^|[^а-яёa-z])до\s+$/i.test(before)) return match;
      return `${roundToWeightStep(value, stepKg)} кг`;
    },
  );
}

function parseExcludedExerciseWords(comment?: string): string[] {
  const text = cleanText(comment, 1000).toLowerCase().replace(/ё/g, 'е');
  if (!text) return [];
  const words: string[] = [];
  const re = /(?:убери|убрать|исключи|исключить|не\s+делай|не\s+делать|без)\s+([а-яa-z][а-яa-z0-9\- ]{2,40})/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const phrase = match[1].split(/[,.;]/)[0].trim();
    if (!phrase || /^(срока|спешки|проблем|веса|блин|гантел|доп)/.test(phrase)) continue;
    if (!words.includes(phrase)) words.push(phrase);
  }
  return words.slice(0, 3);
}

function isExcludedExercise(name: string, words: string[]): boolean {
  if (words.length === 0) return false;
  const normalized = String(name || '').toLowerCase().replace(/ё/g, 'е');
  return words.some((word) => {
    const clean = String(word || '').toLowerCase().replace(/ё/g, 'е').trim();
    if (!clean) return false;
    if (normalized.includes(clean) || (normalized.length > 3 && clean.includes(normalized))) return true;
    // Простые падежные формы: «становую» → «становая», «приседания» → «приседания».
    if (clean.length >= 5 && !clean.includes(' ')) {
      const stem = clean.slice(0, 5);
      if (normalized.includes(stem)) return true;
    }
    return false;
  });
}

/** Факты из памяти и данных приложения: их не спрашиваем повторно. */
export function inferKnownFacts(input: MentorContextInput): Record<string, string> {
  const user = input.user;
  const facts: Record<string, string> = {};
  for (const entry of normalizeAiMemory(user?.aiMemory)) {
    const value = cleanText(entry.value, 300);
    if (value) facts[entry.key] = value;
  }
  // Эффективные ответы (память + новые ответы) важнее старых фактов профиля.
  Object.assign(facts, sanitizeAnswers(input.answers));
  if (!facts.supplements && user?.activeSupplements?.trim()) {
    facts.supplements = cleanText(user.activeSupplements, 200);
  } else if (!facts.supplements && Array.isArray(user?.micronutrientSupplements) && user.micronutrientSupplements.length > 0) {
    facts.supplements = 'Добавки уже указаны в профиле';
  }
  if (!facts.unavailable_exercises && user?.injuriesAndLimitations?.trim()) {
    facts.unavailable_exercises = cleanText(user.injuriesAndLimitations, 200);
  }
  if (!facts.injuries && user?.injuriesAndLimitations?.trim()) {
    facts.injuries = cleanText(user.injuriesAndLimitations, 200);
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
export function buildMentorQuestions(
  input: MentorContextInput,
  options: { includeKnown?: boolean } = {},
): MentorQuestion[] {
  const facts = inferKnownFacts(input);
  const defs = new Map(AI_MEMORY_FIELDS.map((field) => [field.key, field]));
  const goalMovements: SportMovement[] = [];
  if (input.movement) goalMovements.push(input.movement);
  for (const item of input.goals || []) {
    const found = SPORT_MOVEMENTS.find((entry) => entry.id === item.movementId);
    if (found && !goalMovements.some((entry) => entry.id === found.id)) goalMovements.push(found);
    if (item.targetDate && !facts.deadline) facts.deadline = item.targetDate;
  }
  const categories = Array.from(new Set(goalMovements.map((item) => item.category).filter(Boolean)));
  const hasAnyCategory = categories.length > 0;
  const keys = QUESTION_ORDER.filter((key) => {
    if (key === 'weight_cut') {
      return hasAnyCategory ? categories.some((category) => WEIGHT_CLASS_CATEGORIES.has(category)) : true;
    }
    if (key === 'competition_date') {
      return hasAnyCategory ? categories.some((category) => !['steps', 'gto', 'fitness'].includes(category)) : true;
    }
    if (key === 'available_weights') {
      return hasAnyCategory ? categories.some((category) => !NO_WEIGHT_STEP_CATEGORIES.has(category)) : true;
    }
    return true;
  });
  if (categories.includes('swimming') && !keys.includes('pool_access')) {
    const index = keys.indexOf('sleep_quality');
    keys.splice(index >= 0 ? index : keys.length, 0, 'pool_access');
  }
  return keys
    .filter((key) => options.includeKnown || !facts[key])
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

/**
 * Эффективные ответы анкеты: сохранённая память ИИ + новые ответы.
 * Новые ответы имеют приоритет над памятью; пустые значения игнорируются.
 */
export function effectiveMentorAnswers(
  memory: AiMemoryEntry[] | undefined,
  answers: Record<string, string> | undefined,
): Record<string, string> {
  const allowed = new Set(AI_MEMORY_FIELDS.map((field) => field.key));
  const result: Record<string, string> = {};
  for (const entry of normalizeAiMemory(memory)) {
    if (!allowed.has(entry.key)) continue;
    const value = cleanText(entry.value, 300);
    if (value) result[entry.key] = value;
  }
  Object.assign(result, sanitizeAnswers(answers));
  return result;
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
  const place = String(answers.training_place || '').toLowerCase();
  const equipment = String(answers.equipment || '').toLowerCase();
  if (/дом|улиц|площадк|турник|квартир|резин/.test(place) && !/нет зал|без зала/.test(place)) return true;
  if (/зал|фитнес|клуб/.test(place)) return false;
  const combined = `${place} ${equipment}`;
  const hasGym =
    /зал|штанга|стойк|скамь|блок|тренажер/.test(combined) && !/нет зал|без зала/.test(combined);
  return /турник|резин|гантел/.test(equipment) && !hasGym;
}

function parseAnsweredMinutes(answers: Record<string, string>): number {
  const match = String(answers.session_minutes || '').match(/\d+(?:[.,]\d+)?/);
  if (!match) return 0;
  const value = Number(match[0].replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return 0;
  return clamp(Math.round(value), 15, 180);
}

function resolveDaysPerWeek(answers: Record<string, string>, comment?: string, fallback = 3): number {
  let days = parseLeadingNumber(answers.training_days_per_week, fallback, 2, 6);
  const text = String(comment || '');
  const explicit =
    text.match(/(\d+)\s*(?:дн[яей]?|раза?|тренировк[аи]?)\s*в\s*недел[юи]/i) ||
    text.match(
      /(?:тренир[а-яё]*|занима[а-яё]*|ходи[а-яё]*|дела[а-яё]*|занят[а-яё]*)\s*(?:по\s+)?(\d+)\s*(?:дн[яей]?|раза?)/i,
    ) ||
    text.match(/(\d+)\s*(?:дн[яей]?|раза?)\s*(?:тренир[а-яё]*|занима[а-яё]*|в\s*недел)/i);
  if (explicit) {
    const parsed = Number(explicit[1]);
    if (Number.isFinite(parsed) && parsed >= 2 && parsed <= 6) days = Math.round(parsed);
  } else if (/меньше\s+(?:дн|тренир)|пореже|реже/i.test(text)) {
    days = Math.max(2, days - 1);
  } else if (/больше\s+(?:дн|тренир)|почаще|чаще/i.test(text)) {
    days = Math.min(6, days + 1);
  }
  return days;
}

const RESTRICTION_STOP =
  /^(?:нет|ничего|никаких|нельзя|не|делать|делаю|убери|убрать|исключи|исключить|без|из-за|потому|что|так|как|ограничений|травм|травма|болит|беспокоит|боль|сильно|слегка)$/i;

function parseExercisePhrases(raw: unknown): string[] {
  const text = cleanText(raw, 400).toLowerCase().replace(/ё/g, 'е');
  if (
    !text ||
    (/^(?:нет|ничего|никаких|без ограничений|нет ограничений|здоров)\b/i.test(text) &&
      !/бол|беспоко|травм|грыж|операц|плеч|колен|спин|поясниц|локт|кист|бедр|шея|нельзя/i.test(text))
  ) {
    return [];
  }
  const phrases = text
    .split(/[,;/\n]+|\s+(?:и|или)\s+/i)
    .map((part) =>
      part
        .replace(/^(?:нельзя|не\s+делать|не\s+могу|убери|убрать|исключи|исключить|без)\s+/i, '')
        .replace(/\s+(?:из-за|потому что|так как|по причине).*$/i, '')
        .replace(/[().]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((part) => part.length >= 3 && !RESTRICTION_STOP.test(part));
  return Array.from(new Set(phrases)).slice(0, 8);
}

const INJURY_AVOID_RULES: Array<{ pattern: RegExp; avoid: string[] }> = [
  {
    pattern: /плеч|плечев|ключиц/i,
    avoid: [
      'жим стоя',
      'жим над голов',
      'жим гантелей сидя',
      'жим гантелей под углом',
      'боковые подъёмы',
      'отжимания',
      'брусь',
      'австралийские подтягивания',
    ],
  },
  {
    pattern: /колен|колено|мениск/i,
    avoid: ['приседания', 'присед', 'выпады', 'болгарск'],
  },
  {
    pattern: /спин|поясниц|позвоноч|грыж|радикулит/i,
    avoid: ['становая', 'румынская тяга', 'тяга штанги в наклоне', 'наклон', 'подъём таза', 'гиперэкстенз'],
  },
  {
    pattern: /локт|кист|запяст|предплеч/i,
    avoid: ['жим гантелей', 'отжимания', 'брусь', 'сгибания'],
  },
  {
    pattern: /бедр|тазобедр|ягодиц/i,
    avoid: ['приседания', 'присед', 'выпады', 'румынская тяга', 'подъём таза'],
  },
  {
    pattern: /шея|шейн/i,
    avoid: ['жим стоя', 'жим над голов', 'шраги'],
  },
];

function injuryAvoidWords(answers: Record<string, string>): string[] {
  const text = cleanText(answers.injuries, 400).toLowerCase().replace(/ё/g, 'е');
  if (!text) return [];
  if (/^(?:нет|ничего|здоров|без ограничений|нет ограничений)\b/i.test(text)) {
    if (!/бол|беспоко|травм[аы]|грыж|операц|плеч|колен|спин|локт|кист|бедр|шея/i.test(text)) return [];
  }
  const words: string[] = [];
  for (const rule of INJURY_AVOID_RULES) {
    if (rule.pattern.test(text)) words.push(...rule.avoid);
  }
  return words;
}

/** Запрещённые упражнения и ограничения из ответов анкеты. */
function answerRestrictionWords(answers: Record<string, string>): string[] {
  const words = [
    ...parseExercisePhrases(answers.unavailable_exercises),
    ...parseExercisePhrases(answers.injuries),
    ...injuryAvoidWords(answers),
  ];
  return Array.from(new Set(words));
}

interface EquipmentAccess {
  check: boolean;
  home: boolean;
  hasDumbbells: boolean;
  hasBarbell: boolean;
  hasBlock: boolean;
  hasPullupBar: boolean;
  hasBench: boolean;
}

function equipmentAccess(answers: Record<string, string>): EquipmentAccess {
  const equipment = cleanText(answers.equipment, 200).toLowerCase().replace(/ё/g, 'е');
  const raw = `${equipment} ${cleanText(answers.training_place, 80).toLowerCase().replace(/ё/g, 'е')}`.trim();
  const negated = (pattern: string) =>
    new RegExp(`(?:нет|без)\\s+[^,;]{0,18}(?:${pattern})`).test(raw);
  const home = isHomeStyle(answers);
  const hasDumbbells = /гантел/.test(raw) && !negated('гантел');
  const hasBarbell = /штанг|блин|плит/.test(raw) && !negated('штанг|блин');
  const hasBlock = /блок|тренажер|кроссовер/.test(raw) && !negated('блок|тренажер');
  const hasPullupBar =
    (/турник|перекладин/.test(raw) && !negated('турник')) || /улиц|площадк/.test(raw);
  const hasBench = /скам|лавк/.test(raw) && !negated('скам');
  const vague = !equipment || /вс[её]|полн|разн|базов|много|любое|зал/i.test(equipment);
  return { check: !vague || home, home, hasDumbbells, hasBarbell, hasBlock, hasPullupBar, hasBench };
}

function isExerciseAllowedByEquipment(name: string, answers: Record<string, string>): boolean {
  const access = equipmentAccess(answers);
  if (!access.check) return true;
  const text = String(name || '').toLowerCase().replace(/ё/g, 'е');
  if (/гантел/.test(text) && !access.hasDumbbells) return false;
  if (/штанг|блин|гриф/.test(text) && !access.hasBarbell) return false;
  if (/блок|кроссовер|тренажер/.test(text) && !access.hasBlock) return false;
  if (/турник|подтягиван|перекладин/.test(text) && !access.hasPullupBar) return false;
  if (/скамье|на скамье/.test(text) && !access.hasBench) return false;
  return true;
}

function capitalizeExercise(name: string): string {
  const clean = cleanText(name, 70);
  return clean ? `${clean.charAt(0).toUpperCase()}${clean.slice(1)}` : '';
}

function accessoriesForAnswers(
  mainName: string,
  answers: Record<string, string>,
  excludedWords: string[],
): string[] {
  const home = isHomeStyle(answers);
  const base = accessoriesFor(mainName, home);
  const pool = [
    ...base,
    'Планка',
    'Растяжка',
    'Отжимания',
    'Приседания',
    'Выпады',
    'Тяга штанги в наклоне',
    'Жим гантелей лёжа',
  ];
  const favorites = parseExercisePhrases(answers.favorite_exercises);
  const preferred: string[] = [];
  for (const favorite of favorites) {
    const matched = pool.find((name) => isExcludedExercise(name, [favorite]));
    if (matched) preferred.push(matched);
    else if (favorite.length >= 5) preferred.push(capitalizeExercise(favorite));
  }
  const mainNorm = String(mainName || '').toLowerCase().replace(/ё/g, 'е').trim();
  const result: string[] = [];
  for (const candidate of [...preferred, ...pool]) {
    const name = capitalizeExercise(candidate);
    if (!name) continue;
    const lower = name.toLowerCase().replace(/ё/g, 'е');
    if (lower === mainNorm || result.some((item) => item.toLowerCase().replace(/ё/g, 'е') === lower)) continue;
    if (isExcludedExercise(name, excludedWords)) continue;
    if (!isExerciseAllowedByEquipment(name, answers)) continue;
    result.push(name);
    if (result.length >= 8) break;
  }
  return result.length > 0 ? result : ['Планка', 'Растяжка'];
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
  slowFactor = 1,
): RankPlanExercise {
  const deload = weeksCount >= 5 && (weekIndex + 1) % 4 === 0 && weekIndex !== weeksCount - 1;
  const isTestWeek = weekIndex === weeksCount - 1;
  const progressionWeek = weekIndex * slowFactor;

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
        sets: clamp(4 + Math.floor(progressionWeek / 2), 4, 8),
        reps: '1',
        note: `Отрезки по ${distanceText} с полным восстановлением между повторами.`,
      };
    }
    if (role === 'tempo') {
      return {
        name: `${mainName} · темповый отрезок`,
        sets: clamp(2 + Math.floor(progressionWeek / 3), 2, 4),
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
    const factor = deload ? 0.6 : role === 'heavy' ? 0.78 + 0.06 * Math.min(progressionWeek, 3) / 3 : role === 'volume' ? 0.72 + 0.05 * Math.min(progressionWeek, 3) / 3 : 0.65;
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
        ? Math.min(88, 68 + progressionWeek * 2.5)
        : role === 'volume'
          ? Math.min(82, 62 + progressionWeek * 2)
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

function buildFallbackSinglePlan(
  request: RankPlanRequest,
  movement: SportMovement,
  options: { slowFactor?: number } = {},
): RankGoalPlan {
  const today = request.today || localDayKey();
  const kind = planKindFor(movement);
  const answers = sanitizeAnswers(request.answers);
  const comment = cleanText(request.comment, 600);
  const previousPlan =
    request.previousPlan && typeof request.previousPlan === 'object' ? request.previousPlan : undefined;
  const stepKg = resolveWeightStepKg(answers, comment, previousPlan?.weightStepKg);
  const isWeightKind = kind === 'strength';
  const rawTarget = Math.max(0, Number(request.targetValue) || 0);
  const target = isWeightKind && rawTarget > 0 ? roundUpToWeightStep(rawTarget, stepKg) : rawTarget;
  const rawCurrent = Math.max(0, Number(request.currentValue ?? request.startValue) || 0);
  const current = isWeightKind && rawCurrent > 0 ? roundToWeightStep(rawCurrent, stepKg) : rawCurrent;
  const unit = cleanText(request.unit || movement.unit, 20) || movement.unit;
  const mainName = cleanMovementName(movement);
  const higherBetter = kind !== 'run' && kind !== 'swim' && kind !== 'time';
  const daysPerWeek = resolveDaysPerWeek(answers, comment, 3);
  const sessionMinutes = parseAnsweredMinutes(answers);
  const { weeks: rawWeeksCount, note: deadlineNote } = buildWeeksCount(request, today);
  const weeksCount =
    /короче|быстрее|меньше\s+недел|сократ/i.test(comment) && rawWeeksCount > 3
      ? Math.max(3, rawWeeksCount - 2)
      : rawWeeksCount;
  const reference = current > 0 ? current : target;
  const home = isHomeStyle(answers);
  const excludedWords = parseExcludedExerciseWords(comment);
  const restrictionWords = Array.from(
    new Set([...excludedWords, ...answerRestrictionWords(answers)]),
  );
  const accessories = accessoriesForAnswers(mainName, answers, restrictionWords);
  const maxAccessoryCount =
    sessionMinutes <= 0 ? 3 : sessionMinutes <= 30 ? 1 : sessionMinutes <= 45 ? 2 : 3;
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
        options.slowFactor || 1,
      );
      const exerciseList: RankPlanExercise[] = [mainExercise];
      if (kind === 'strength' || kind === 'reps') {
        const addAccessories = slot.role === 'accessory' || slot.role === 'volume' || slot.role === 'light' || kind === 'reps';
        if (addAccessories) {
          const limit =
            slot.role === 'accessory' ? maxAccessoryCount : Math.min(2, maxAccessoryCount);
          for (const name of accessories.slice(0, limit)) {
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
      if (sessionMinutes > 0 && sessionMinutes <= 30) {
        for (let index = 0; index < exerciseList.length; index += 1) {
          const exercise = exerciseList[index];
          if (exercise.sets && exercise.sets > 3) {
            exerciseList[index] = { ...exercise, sets: 3 };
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
      restBetweenExercisesMinutes: sessionMinutes > 0 && sessionMinutes <= 30 ? 1 : 2,
      exercises: day.exercises.map((exercise) => {
        const targetWeight =
          exercise.percent && reference > 0 && kind === 'strength'
            ? roundToWeightStep((reference * exercise.percent) / 100, stepKg)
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
          ...(notes ? { notes: roundWeightsInText(notes, stepKg) } : {}),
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
      const steppedValue =
        isWeightKind && weekNumber !== weeksCount ? roundToWeightStep(progressValue, stepKg) : progressValue;
      const formatted = formatPlanValue(kind, steppedValue);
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
  const sleepQuality = answers.sleep_quality || '';
  const foodPreferences = answers.food_preferences || '';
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
  if (/частично/i.test(proteinAnswer)) {
    nutrition.push('Белок можно добавлять постепенно: один белковый приём пищи в день — уже шаг вперёд.');
  }
  if (
    foodPreferences &&
    !/^(нет|ничего|без ограничений|нет ограничений|люблю всё|все ем)$/i.test(foodPreferences.trim())
  ) {
    nutrition.push(`Учтены предпочтения в еде: ${foodPreferences}.`);
  }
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
  if (sleepQuality && !/^(нет|не знаю|нормально)$/i.test(sleepQuality.trim())) {
    sleep.push(`Сон по ответу: ${sleepQuality}. Держи стабильное время подъёма и не сокращай сон в тяжёлые недели.`);
  }
  if (/частично/i.test(sleepAnswer)) {
    sleep.push('Можно начать с одного небольшого шага: фиксированное время подъёма даже в выходные.');
  }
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
  if (equipmentAccess(answers).check && !isExerciseAllowedByEquipment(mainName, answers)) {
    warnings.push(
      `Основное движение цели (${mainName}) требует оборудования, которого нет в ответе (${answers.equipment || answers.training_place}). Оно сохранено как цель — проверь возможность выполнения или подбери доступный вариант.`,
    );
  }
  if (sessionMinutes > 0) {
    warnings.push(`Длительность тренировки учтена: ~${sessionMinutes} мин, объём и число упражнений ограничены.`);
  }
  if (answerContainsUnavailable(answers)) {
    warnings.push(`Ограничение учтено: ${answers.unavailable_exercises}. Проверь, что в плане нет нежелательных упражнений.`);
  }
  if (answers.injuries && !/^(нет|ничего|здоров|без ограничений|нет ограничений)$/i.test(answers.injuries.trim())) {
    warnings.push(`Учтены травмы и ограничения: ${answers.injuries}. При боли остановись и обратись к врачу.`);
  }
  if (movement.source && movement.source.verified === false) {
    warnings.push('Нормативы в приложении требуют сверки с официальной таблицей федерации; цель по значению могла быть рассчитана по встроенной редакции.');
  }
  if (request.groupLabel) {
    warnings.push(`Цель рассчитана для категории: ${request.groupLabel}.`);
  }
  if (isWeightKind) {
    warnings.push(`Шаг доступных весов ${stepKg} кг: ориентиры и веса в плане округлены до этого шага.`);
  }
  if (comment) {
    warnings.push(`План исправлен по комментарию: «${comment.slice(0, 200)}».`);
  }
  if (excludedWords.length > 0) {
    warnings.push(`Из подсобных упражнений исключено по комментарию: ${excludedWords.join(', ')}.`);
  }

  const levelTitle = rankLevelTitle(request.level);
  const groupPart = request.groupLabel ? ` (${request.groupLabel})` : '';
  const timePart = sessionMinutes > 0 ? `, ~${sessionMinutes} мин на тренировку` : '';
  const baseSummary = `${mainName}${groupPart} — цель «${levelTitle}»: ${formatPlanValue(kind, target)}${request.targetDate ? ` к ${request.targetDate.slice(0, 10)}` : ''}. План на ${weeksCount} нед., ${daysPerWeek} тренировок в неделю${timePart}.`;
  const summary = roundWeightsInText(
    comment ? `${baseSummary} Правка по комментарию: «${comment.slice(0, 140)}».` : baseSummary,
    stepKg,
  );
  const previousRevisions: RankPlanRevision[] = Array.isArray(previousPlan?.revisions)
    ? previousPlan!.revisions!
        .filter((item) => item && typeof item === 'object' && typeof item.comment === 'string')
        .map((item) => ({
          at: typeof item.at === 'string' && item.at ? item.at : new Date().toISOString(),
          comment: cleanText(item.comment, 600),
          ...(item.summary ? { summary: cleanText(item.summary, 300) } : {}),
          ...(item.provider ? { provider: cleanText(item.provider, 40) } : {}),
        }))
        .slice(-12)
    : [];
  const revisions = previousRevisions.slice();
  if (comment) {
    revisions.push({ at: new Date().toISOString(), comment, summary: summary.slice(0, 300), provider: 'fallback' });
    if (revisions.length > 12) revisions.splice(0, revisions.length - 12);
  }

  return {
    id: `rankplan_${movement.id}_${Date.now()}`,
    createdAt: new Date().toISOString(),
    provider: 'fallback',
    summary,
    feasibility: roundWeightsInText(feasibility, stepKg),
    weeklySchedule,
    weeks,
    templates,
    nutrition,
    sleep,
    supplements,
    milestones: milestones.map((item) => ({ ...item, target: roundWeightsInText(item.target, stepKg) })),
    warnings,
    answers,
    weightStepKg: stepKg,
    ...(revisions.length > 0 ? { revisions } : {}),
  };
}

/** Совмещённый план: один план на несколько целей, обе растут медленнее, но одновременно. */
function buildCombinedFallbackPlan(
  request: RankPlanRequest,
  primaryMovement: SportMovement,
  goals: RankPlanGoalInput[],
  primaryPlan: RankGoalPlan,
): RankGoalPlan {
  const today = request.today || localDayKey();
  const answers = sanitizeAnswers(request.answers);
  const comment = cleanText(request.comment, 600);
  const stepKg = primaryPlan.weightStepKg || resolveWeightStepKg(answers, comment);

  const entries: Array<{
    goal: RankPlanGoalInput;
    movement: SportMovement;
    plan: RankGoalPlan;
    short: string;
  }> = [];
  goals.forEach((goal, index) => {
    const movement = index === 0 ? primaryMovement : SPORT_MOVEMENTS.find((item) => item.id === goal.movementId);
    if (!movement) return;
    const goalRequest: RankPlanRequest = {
      ...request,
      goalId: goal.goalId,
      movementId: movement.id,
      level: goal.level,
      targetValue: goal.targetValue,
      targetDate: goal.targetDate || request.targetDate,
      currentValue: goal.currentValue ?? goal.startValue ?? request.currentValue ?? request.startValue,
      currentTitle: goal.currentTitle || request.currentTitle,
      unit: goal.unit || movement.unit,
      groupId: goal.groupId || request.groupId,
      groupLabel: goal.groupLabel || request.groupLabel,
      startValue: goal.startValue ?? request.startValue,
      startLevel: goal.startLevel || request.startLevel,
      goals: undefined,
      previousPlan: index === 0 ? request.previousPlan : undefined,
    };
    const plan =
      index === 0
        ? primaryPlan
        : buildFallbackSinglePlan(goalRequest, movement, { slowFactor: 0.65 });
    entries.push({
      goal,
      movement,
      plan,
      short: cleanMovementName(movement),
    });
  });

  if (entries.length <= 1) return primaryPlan;

  const maxWeeks = Math.max(...entries.map((entry) => entry.plan.weeks?.length || 0));
  const requestedDays = resolveDaysPerWeek(answers, comment, 3);
  const daysCount = Math.max(1, Math.min(6, requestedDays));

  const weeks: RankPlanWeek[] = [];
  for (let weekIndex = 0; weekIndex < maxWeeks; weekIndex += 1) {
    const days: RankPlanDay[] = [];
    const entryDayCounts = new Map<number, number>();
    for (let dayIndex = 0; dayIndex < daysCount; dayIndex += 1) {
      const entryIndex = (dayIndex + weekIndex) % entries.length;
      const entry = entries[entryIndex];
      const entryWeeks = entry.plan.weeks || [];
      const sourceWeek = entryWeeks[Math.min(weekIndex, Math.max(0, entryWeeks.length - 1))];
      const sourceDays = sourceWeek?.days || [];
      if (sourceDays.length === 0) continue;
      const ownDayIndex = entryDayCounts.get(entryIndex) || 0;
      entryDayCounts.set(entryIndex, ownDayIndex + 1);
      const sourceDay = sourceDays[ownDayIndex % sourceDays.length];
      if (!sourceDay) continue;
      days.push({
        day: `День ${days.length + 1}`,
        focus: `${entry.short}: ${sourceDay.focus || 'тренировка'}`,
        exercises: (sourceDay.exercises || []).map((exercise) => ({ ...exercise })),
      });
    }
    if (days.length === 0) continue;
    const isTestWeek = weekIndex === maxWeeks - 1;
    weeks.push({
      week: weekIndex + 1,
      label: isTestWeek ? `Неделя ${weekIndex + 1} · контрольная` : `Неделя ${weekIndex + 1}`,
      days,
      note: isTestWeek
        ? 'Контрольная неделя совмещённого плана: проверяем обе цели, без лишнего объёма.'
        : 'Совмещённый план: тренировочные дни распределены между целями, поэтому обе растут медленнее, но одновременно.',
    });
  }

  const weeklySchedule = (weeks[0]?.days || []).map((day, index) => {
    const names = (day.exercises || []).map((exercise) => exercise.name).slice(0, 4).join(', ');
    return `День ${index + 1} — ${day.focus}: ${names || 'тренировка'}.`;
  });

  const templates: RankPlanTemplate[] = entries
    .flatMap((entry) =>
      (entry.plan.templates || []).map((template) => ({
        ...template,
        title: `${entry.short}: ${template.title}`.slice(0, 120),
      })),
    )
    .slice(0, 8);

  const milestones = entries
    .flatMap((entry) =>
      (entry.plan.milestones || []).map((item) => ({
        week: item.week,
        target: `${entry.short}: ${item.target}`.slice(0, 200),
      })),
    )
    .slice(0, 18);

  const goalParts = entries.map((entry) => {
    const kind = planKindFor(entry.movement);
    const rawTarget = Math.max(0, Number(entry.goal.targetValue) || 0);
    const target =
      kind === 'strength' && rawTarget > 0 ? roundUpToWeightStep(rawTarget, stepKg) : rawTarget;
    const levelLabel = rankLevelTitle(entry.goal.level);
    const datePart = entry.goal.targetDate ? ` к ${String(entry.goal.targetDate).slice(0, 10)}` : '';
    const groupPart = entry.goal.groupLabel ? ` (${entry.goal.groupLabel})` : '';
    return `${entry.short}${groupPart} — цель «${levelLabel}»: ${formatPlanValue(kind, target)}${datePart}`;
  });

  const baseSummary = `Совмещённый план: ${goalParts.join('; ')}. Обе цели растут одновременно, но медленнее: тренировочные дни распределены между движениями. План на ${weeks.length} нед., ${daysCount} тренировок в неделю.`;
  const summary = roundWeightsInText(
    comment ? `${baseSummary} Правка по комментарию: «${comment.slice(0, 140)}».` : baseSummary,
    stepKg,
  );

  const feasibility = roundWeightsInText(
    entries
      .map((entry) => `${entry.short}: ${entry.plan.feasibility || 'темп ориентировочный.'}`)
      .join(' '),
    stepKg,
  );

  const warnings: string[] = [];
  for (const entry of entries) {
    for (const line of entry.plan.warnings || []) {
      if (!warnings.includes(line)) warnings.push(line);
    }
  }
  const combinedWarning =
    'Совмещённый план: обе цели растут медленнее, чем в отдельных планах — тренировочные дни и объём распределены между движениями.';
  if (!warnings.includes(combinedWarning)) warnings.push(combinedWarning);
  if (entries.some((entry) => entry.goal.groupLabel)) {
    const groupLine = `Категории целей: ${entries
      .map((entry) => `${entry.short} — ${entry.goal.groupLabel || 'по профилю'}`)
      .join('; ')}.`;
    if (!warnings.includes(groupLine)) warnings.push(groupLine);
  }
  if (comment) {
    const commentLine = `План исправлен по комментарию: «${comment.slice(0, 200)}».`;
    if (!warnings.includes(commentLine)) warnings.push(commentLine);
  }

  const previousRevisions: RankPlanRevision[] = Array.isArray(request.previousPlan?.revisions)
    ? request.previousPlan!.revisions!
        .filter((item) => item && typeof item === 'object' && typeof item.comment === 'string')
        .map((item) => ({
          at: typeof item.at === 'string' && item.at ? item.at : new Date().toISOString(),
          comment: cleanText(item.comment, 600),
          ...(item.summary ? { summary: cleanText(item.summary, 300) } : {}),
          ...(item.provider ? { provider: cleanText(item.provider, 40) } : {}),
        }))
        .slice(-12)
    : [];
  const revisions = previousRevisions.slice();
  if (comment) {
    revisions.push({
      at: new Date().toISOString(),
      comment,
      summary: summary.slice(0, 300),
      provider: 'fallback',
    });
    if (revisions.length > 12) revisions.splice(0, revisions.length - 12);
  }

  const idSuffix = entries.map((entry) => entry.movement.id).join('_');
  return {
    id: `rankplan_${idSuffix}_${Date.now()}`,
    createdAt: new Date().toISOString(),
    provider: 'fallback',
    summary,
    feasibility,
    weeklySchedule,
    weeks,
    templates,
    nutrition: primaryPlan.nutrition,
    sleep: primaryPlan.sleep,
    supplements: primaryPlan.supplements,
    milestones,
    warnings: warnings.slice(0, 12),
    answers,
    weightStepKg: stepKg,
    ...(revisions.length > 0 ? { revisions } : {}),
  };
}

export function buildFallbackRankPlan(request: RankPlanRequest, movement: SportMovement): RankGoalPlan {
  const rawGoals = Array.isArray(request.goals) ? request.goals : [];
  const combinedGoals: RankPlanGoalInput[] = [
    {
      goalId: request.goalId,
      movementId: movement.id,
      movementName: movement.name,
      level: request.level,
      targetValue: request.targetValue,
      targetDate: request.targetDate,
      currentValue: request.currentValue,
      currentTitle: request.currentTitle,
      unit: request.unit || movement.unit,
      groupId: request.groupId,
      groupLabel: request.groupLabel,
      startValue: request.startValue,
      startLevel: request.startLevel,
    },
  ];
  const seen = new Set<string>([movement.id]);
  for (const goal of rawGoals) {
    if (!goal || typeof goal !== 'object') continue;
    const movementId = String(goal.movementId || '').trim();
    const targetValue = Number(goal.targetValue);
    if (!movementId || seen.has(movementId)) continue;
    if (!Number.isFinite(targetValue) || targetValue <= 0) continue;
    if (!SPORT_MOVEMENTS.some((item) => item.id === movementId)) continue;
    seen.add(movementId);
    combinedGoals.push({
      ...goal,
      movementId,
      targetValue,
      level: goal.level || request.level,
      targetDate: goal.targetDate || request.targetDate,
      unit: goal.unit || SPORT_MOVEMENTS.find((item) => item.id === movementId)?.unit,
    });
  }

  if (combinedGoals.length <= 1) {
    return buildFallbackSinglePlan(request, movement);
  }

  const primaryRequest: RankPlanRequest = {
    ...request,
    goals: undefined,
  };
  const primaryPlan = buildFallbackSinglePlan(primaryRequest, movement, { slowFactor: 0.65 });
  return buildCombinedFallbackPlan(primaryRequest, movement, combinedGoals, primaryPlan);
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
5. Все веса и ориентиры в кг округляй до доступного шага весов (по умолчанию 2.5 кг или шаг из ответов/комментария). Не оставляй значения вроде 104.2 кг при шаге 2.5 кг — используй ближайшее кратное (например, 105 кг).
6. Если передан комментарий к предыдущему плану — исправь именно то, что просит пользователь, сохранив остальную структуру и не выдумывая новые нормативы. Верни полный исправленный план по той же схеме.
7. Если передано несколько совмещённых целей — составь ОДИН общий план сразу на все цели: обе (все) цели растут одновременно, но медленнее, тренировочные дни и объём распределены между движениями. В summary, weeklySchedule, неделях и контрольных точках явно назови каждую цель и её целевое значение, не жертвуй одной целью ради другой.
8. Верни СТРОГО валидный JSON без markdown и комментариев по схеме:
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
  const stepKg = fallback.weightStepKg || resolveWeightStepKg(answers, request.comment);
  const rawGoal = Number(request.targetValue) || 0;
  const isWeightGoal = !movement.valueKind || movement.valueKind === 'weight';
  const roundedGoalKg =
    isWeightGoal && rawGoal > 0 ? roundUpToWeightStep(rawGoal, stepKg) : rawGoal;
  const extraGoals = (Array.isArray(request.goals) ? request.goals : []).filter((goal) => {
    if (!goal || typeof goal !== 'object') return false;
    const id = String(goal.movementId || '').trim();
    const value = Number(goal.targetValue);
    return Boolean(id) && id !== movement.id && Number.isFinite(value) && value > 0 && SPORT_MOVEMENTS.some((item) => item.id === id);
  });
  const lines = [
    'Данные цели (используй только эти числа):',
    `- Движение: ${movement.name} (id: ${movement.id}, федерация: ${movement.federation || 'не указана'})`,
    `- Весовая категория / группа нормативов: ${request.groupLabel || 'не указана (по профилю)'}`,
    `- Единица измерения: ${request.unit || movement.unit}`,
    `- Тип результата: ${movement.valueKind || 'weight'}`,
    `- Целевой уровень: ${rankLevelTitle(request.level)}`,
    `- Целевое значение: ${request.targetValue}`,
    `- Доступный шаг весов: ${stepKg} кг (все веса и ориентиры в кг должны быть кратны ему)`,
    ...(isWeightGoal && roundedGoalKg > 0
      ? [
          `- Итоговый ориентир цели после округления к шагу: ${roundedGoalKg} кг. Это финальная цель плана — не заменяй её меньшим числом; промежуточные контрольные точки могут быть ниже.`,
        ]
      : []),
    `- Стартовая отметка цели: ${request.startValue && request.startValue > 0 ? request.startValue : 'не указана'}${request.startLevel ? ` (${rankLevelTitle(request.startLevel)})` : ''}`,
    `- Текущий результат пользователя: ${request.currentValue && request.currentValue > 0 ? request.currentValue : 'не указан'}`,
    `- Текущий разряд: ${request.currentTitle || 'не указан'}`,
    `- Срок: ${request.targetDate || 'не указан'}`,
    `- Сегодня: ${request.today || localDayKey()}`,
  ];
  if (extraGoals.length > 0) {
    lines.push(
      '',
      'Совмещённые цели (ОДИН общий план на все цели, обе цели растут одновременно и медленнее):',
      ...extraGoals.map((goal) => {
        const goalMovement = SPORT_MOVEMENTS.find((item) => item.id === goal.movementId);
        const goalUnit = goal.unit || goalMovement?.unit || 'кг';
        const goalKind = goalMovement ? planKindFor(goalMovement) : 'strength';
        const goalTarget =
          goalKind === 'strength' && Number(goal.targetValue) > 0
            ? roundUpToWeightStep(Number(goal.targetValue), stepKg)
            : Number(goal.targetValue);
        return `- ${goalMovement ? cleanMovementName(goalMovement) : goal.movementId} (id: ${goal.movementId})${goal.groupLabel ? `, категория: ${goal.groupLabel}` : ''} — цель «${rankLevelTitle(goal.level || request.level)}»: ${formatPlanValue(goalKind, goalTarget)} ${goalUnit}${goal.targetDate ? ` к ${goal.targetDate}` : ''}; старт: ${goal.startValue && goal.startValue > 0 ? goal.startValue : goal.currentValue && goal.currentValue > 0 ? goal.currentValue : 'не указан'}`;
      }),
      'В summary и в плане обязательно упомяни каждую из совмещённых целей и её целевое значение. Распредели дни так, чтобы обе цели получали нагрузку каждую неделю (или чередуй дни), и честно предупреди, что темп каждой цели медленнее отдельного плана.',
    );
  }
  lines.push(
    '',
    'Ответы анкеты (уже известные факты, не переспрашивай):',
    ...(Object.keys(answers).length
      ? Object.entries(answers).map(([key, value]) => `- ${key}: ${value}`)
      : ['- анкета пустая, используй данные выше и единый контекст']),
    '',
    'Рассчитанные ориентиры (можно использовать как опору, не противоречь им):',
    `- Длина плана: ${fallback.weeks?.length || 0} нед.`,
    `- Оценка: ${fallback.feasibility || '—'}`,
    `- Контрольные точки: ${(fallback.milestones || []).map((item) => item.target).join('; ') || '—'}`,
  );
  if (request.comment && request.comment.trim()) {
    lines.push(
      '',
      'Комментарий пользователя к предыдущему плану (обязательно исправь план по нему):',
      `"""${cleanText(request.comment, 600)}"""`,
      `Если в комментарии упомянут вес или ориентир в кг, округляй его к ближайшему кратному шага ${stepKg} кг математически (например, 104.2 при шаге 2.5 → 105, а не вниз), не уменьшай финальную цель.`,
    );
    if (request.previousPlan) {
      const previous = request.previousPlan;
      lines.push(
        'Предыдущая версия плана (кратко):',
        JSON.stringify({
          summary: cleanText(previous.summary, 400),
          feasibility: cleanText(previous.feasibility, 400),
          weightStepKg: previous.weightStepKg,
          weeklySchedule: (previous.weeklySchedule || []).slice(0, 8).map((item) => cleanText(item, 200)),
          weeksCount: previous.weeks?.length || 0,
          milestones: (previous.milestones || []).slice(0, 12),
          templates: (previous.templates || []).slice(0, 8).map((template) => ({
            title: cleanText(template.title, 120),
            exercises: (template.exercises || []).slice(0, 12).map((exercise) => ({
              name: cleanText(exercise.name, 100),
              sets: exercise.sets,
              reps: exercise.reps,
              targetWeight: exercise.targetWeight,
            })),
          })),
        }).slice(0, 6000),
      );
    }
  }
  lines.push(
    '',
    `Составь план по схеме из системной инструкции. Все числа в плане должны быть либо из этих данных, либо простым расчётом от них (например, процент от текущего максимума), а веса в кг — кратны шагу ${stepKg} кг. Не выдумывай новых нормативов.`,
  );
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

function parseWeeks(raw: unknown, stepKg: number): RankPlanWeek[] {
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
        const name = roundWeightsInText(cleanStr(ex.name, 100), stepKg).slice(0, 100);
        if (!name) return;
        const setsNum = Number(ex.sets);
        const percentNum = Number(ex.percent);
        const exercise: RankPlanExercise = { name };
        if (Number.isFinite(setsNum)) exercise.sets = clamp(Math.round(setsNum), 1, 20);
        const reps = cleanStr(ex.reps, 24);
        if (reps) exercise.reps = reps;
        if (Number.isFinite(percentNum)) exercise.percent = clamp(round1(percentNum), 30, 110);
        const note = roundWeightsInText(cleanStr(ex.note, 200), stepKg).slice(0, 200);
        if (note) exercise.note = note;
        exercises.push(exercise);
      });
      if (exercises.length === 0) return;
      const day: RankPlanDay = {
        day: cleanStr(dayValue.day, 40) || `День ${dayIndex + 1}`,
        exercises,
      };
      const focus = roundWeightsInText(cleanStr(dayValue.focus, 120), stepKg).slice(0, 120);
      if (focus) day.focus = focus;
      days.push(day);
    });
    if (days.length === 0) return;
    const weekNumber = Number(value.week);
    const week: RankPlanWeek = {
      week: Number.isFinite(weekNumber) ? Math.max(1, Math.round(weekNumber)) : weekIndex + 1,
      label:
        roundWeightsInText(cleanStr(value.label, 80), stepKg).slice(0, 80) || `Неделя ${weekIndex + 1}`,
      days,
    };
    const note = roundWeightsInText(cleanStr(value.note, 240), stepKg).slice(0, 240);
    if (note) week.note = note;
    result.push(week);
  });
  return result;
}

function parseTemplates(raw: unknown, stepKg: number): RankPlanTemplate[] {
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
      const name = roundWeightsInText(cleanStr(ex.name, 100), stepKg).slice(0, 100);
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
      if (Number.isFinite(weightNum) && weightNum > 0) {
        item.targetWeight = clamp(roundToWeightStep(weightNum, stepKg), 0.5, 2000);
      }
      if (Number.isFinite(restNum) && restNum > 0) item.restMinutes = clamp(Math.round(restNum * 2) / 2, 0.5, 15);
      const notes = roundWeightsInText(cleanStr(ex.notes, 240), stepKg).slice(0, 240);
      if (notes) item.notes = notes;
      exercises.push(item);
    });
    if (exercises.length === 0) return;
    const template: RankPlanTemplate = {
      title:
        roundWeightsInText(cleanStr(value.title, 120), stepKg).slice(0, 120) ||
        `Тренировка ${index + 1}`,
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

function parseMilestones(raw: unknown, stepKg: number): Array<{ week?: number; target: string }> {
  if (!Array.isArray(raw)) return [];
  const result: Array<{ week?: number; target: string }> = [];
  raw.slice(0, 12).forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const value = item as Record<string, any>;
    const target = roundWeightsInText(cleanStr(value.target, 200), stepKg).slice(0, 200);
    if (!target) return;
    const weekNum = Number(value.week);
    const entry: { week?: number; target: string } = { target };
    if (Number.isFinite(weekNum) && weekNum > 0) entry.week = Math.round(weekNum);
    result.push(entry);
  });
  return result;
}

export interface NormalizeRankPlanOptions {
  /** Цели совмещённого плана (если их больше одной, план обязан покрыть все). */
  goals?: RankPlanGoalInput[];
  /** Основное движение цели: его упражнение не считаем нарушением ограничений. */
  movementId?: string;
  /** Комментарий правки: запрещённые в нём упражнения тоже нельзя возвращать. */
  comment?: string;
}

function planMainExerciseNames(options: NormalizeRankPlanOptions): string[] {
  const names: string[] = [];
  const addName = (raw: unknown) => {
    const name = normalizePlanText(raw);
    if (name && !names.includes(name)) names.push(name);
  };
  const addMovement = (movementId?: string) => {
    if (!movementId) return;
    const movement = SPORT_MOVEMENTS.find((item) => item.id === movementId);
    if (!movement) return;
    addName(cleanMovementName(movement));
    for (const alias of movement.aliases || []) addName(alias);
  };
  addMovement(options.movementId);
  for (const goal of options.goals || []) addMovement(goal?.movementId);
  return names;
}

function collectPlanExerciseNames(plan: RankGoalPlan): string[] {
  const names: string[] = [];
  for (const week of plan.weeks || []) {
    for (const day of week.days || []) {
      for (const exercise of day.exercises || []) {
        if (exercise?.name) names.push(exercise.name);
      }
    }
  }
  for (const template of plan.templates || []) {
    for (const exercise of template.exercises || []) {
      if (exercise?.name) names.push(exercise.name);
    }
  }
  return names;
}

/**
 * Проверяет, что ответ ИИ не нарушает ответы анкеты и комментарий:
 * число тренировочных дней, доступное оборудование и запрещённые упражнения.
 */
function planAnswerViolations(
  plan: RankGoalPlan,
  fallback: RankGoalPlan,
  options: NormalizeRankPlanOptions,
): string[] {
  const violations: string[] = [];
  const answers = sanitizeAnswers(fallback.answers);
  const fallbackDays = Math.max(
    0,
    ...(fallback.weeks || []).map((week) => (week.days || []).length),
  );
  const answeredDays = parseLeadingNumber(answers.training_days_per_week, 0, 2, 6);
  let maxDays = fallbackDays > 0 ? fallbackDays : 6;
  if (answeredDays > 0) maxDays = Math.min(maxDays, answeredDays);
  if (maxDays > 0) {
    for (const week of plan.weeks || []) {
      if ((week.days || []).length > maxDays) {
        violations.push(`дней в неделе больше ${maxDays}`);
        break;
      }
    }
  }

  const excludedWords = Array.from(
    new Set([
      ...parseExcludedExerciseWords(options.comment),
      ...answerRestrictionWords(answers),
    ]),
  );
  const equipmentCheck = equipmentAccess(answers).check;
  const mainNames = planMainExerciseNames(options);
  const isMainExercise = (name: string) => {
    if (mainNames.length === 0) return false;
    const normalized = normalizePlanText(name);
    return mainNames.some(
      (mainName) =>
        normalized === mainName ||
        normalized.includes(mainName) ||
        (normalized.length >= 4 && mainName.includes(normalized)),
    );
  };
  if (excludedWords.length > 0 || equipmentCheck) {
    for (const name of collectPlanExerciseNames(plan)) {
      if (isMainExercise(name)) continue;
      if (excludedWords.length > 0 && isExcludedExercise(name, excludedWords)) {
        violations.push(`запрещённое упражнение: ${name}`);
        break;
      }
      if (equipmentCheck && !isExerciseAllowedByEquipment(name, answers)) {
        violations.push(`недоступное оборудование: ${name}`);
        break;
      }
    }
  }
  return violations;
}

/**
 * Проверка и нормализация ответа ИИ. Всё, что не прошло проверку,
 * заменяется детерминированным базовым планом; веса округляются до шага.
 */
export function normalizeRankPlan(
  raw: unknown,
  fallback: RankGoalPlan,
  provider: string,
  options: NormalizeRankPlanOptions = {},
): RankGoalPlan {
  const stepKg =
    Number.isFinite(Number(fallback.weightStepKg)) && Number(fallback.weightStepKg) > 0
      ? Number(fallback.weightStepKg)
      : DEFAULT_WEIGHT_STEP_KG;
  if (!raw || typeof raw !== 'object') return { ...fallback, weightStepKg: stepKg };
  const value = raw as Record<string, any>;
  const summary = cleanStr(value.summary, 600);
  const weeks = parseWeeks(value.weeks, stepKg);
  if (!summary && weeks.length === 0) {
    return { ...fallback, weightStepKg: stepKg };
  }

  const roundedList = (rawList: string[]) =>
    rawList.map((line) => roundWeightsInText(line, stepKg).slice(0, 300));
  const weeklySchedule = roundedList(cleanStringList(value.weeklySchedule, 10, 240));
  const nutrition = roundedList(cleanStringList(value.nutrition, 8, 260));
  const sleep = roundedList(cleanStringList(value.sleep, 8, 260));
  const supplements = roundedList(cleanStringList(value.supplements, 8, 260));
  const warnings = roundedList(cleanStringList(value.warnings, 8, 300));
  const templates = parseTemplates(value.templates, stepKg);
  const milestones = parseMilestones(value.milestones, stepKg);

  const aiSummary = roundWeightsInText(summary, stepKg).slice(0, 600);
  const aiFeasibility = roundWeightsInText(cleanStr(value.feasibility, 600), stepKg).slice(0, 600);
  const candidate: RankGoalPlan = {
    id: fallback.id,
    createdAt: fallback.createdAt,
    provider: provider || 'ai',
    summary: aiSummary || fallback.summary,
    feasibility: aiFeasibility || fallback.feasibility || '',
    weeklySchedule: weeklySchedule.length ? weeklySchedule : fallback.weeklySchedule,
    weeks: weeks.length ? weeks : fallback.weeks,
    templates: templates.length ? templates : fallback.templates,
    nutrition: nutrition.length ? nutrition : fallback.nutrition,
    sleep: sleep.length ? sleep : fallback.sleep,
    supplements: supplements.length ? supplements : fallback.supplements,
    milestones: milestones.length ? milestones : fallback.milestones,
    warnings: warnings.length ? warnings : fallback.warnings,
    answers: fallback.answers,
    weightStepKg: stepKg,
    ...(fallback.revisions && fallback.revisions.length > 0 ? { revisions: fallback.revisions } : {}),
  };

  if (planAnswerViolations(candidate, fallback, options).length > 0) {
    return { ...fallback, weightStepKg: stepKg, provider: 'fallback' };
  }
  const combinedGoals = (options.goals || []).filter(
    (goal) => goal && goal.movementId && Number(goal.targetValue) > 0,
  );
  if (combinedGoals.length > 1) {
    // Совмещённый план должен покрывать обе цели именно в ответе ИИ,
    // а не за счёт подставленных предупреждений и ориентиров из fallback.
    const aiCoverage: RankGoalPlan = {
      ...candidate,
      summary: aiSummary,
      feasibility: aiFeasibility,
      weeklySchedule,
      weeks,
      templates,
      milestones,
      warnings,
    };
    if (!planCoversCombinedGoals(aiCoverage, combinedGoals)) {
      return { ...fallback, weightStepKg: stepKg, provider: 'fallback' };
    }
  }
  return candidate;
}

function normalizePlanText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}

function shortValueText(value: number): string {
  return String(Math.round(Number(value) * 10) / 10).replace(/\.0$/, '');
}

/**
 * Проверяет, что ответ ИИ для совмещённого плана действительно покрывает
 * все цели: называет каждое движение и не теряет вторую цель.
 */
export function planCoversCombinedGoals(
  plan: RankGoalPlan,
  goals: RankPlanGoalInput[],
): boolean {
  const validGoals = (goals || []).filter(
    (goal) => goal && typeof goal === 'object' && goal.movementId && Number(goal.targetValue) > 0,
  );
  if (validGoals.length <= 1) return true;
  const parts: string[] = [
    plan.summary || '',
    plan.feasibility || '',
    ...(plan.weeklySchedule || []),
    ...(plan.warnings || []),
    ...(plan.milestones || []).map((item) => item.target || ''),
  ];
  for (const week of plan.weeks || []) {
    parts.push(week.label || '', week.note || '');
    for (const day of week.days || []) {
      parts.push(day.focus || '');
      for (const exercise of day.exercises || []) parts.push(exercise.name || '', exercise.note || '');
    }
  }
  for (const template of plan.templates || []) {
    parts.push(template.title || '');
    for (const exercise of template.exercises || []) parts.push(exercise.name || '', exercise.notes || '');
  }
  const text = normalizePlanText(parts.join(' '));
  if (!text) return false;
  const names = validGoals.map((goal) => {
    const found = SPORT_MOVEMENTS.find((item) => item.id === goal.movementId);
    const raw = found ? cleanMovementName(found) : goal.movementName || '';
    return normalizePlanText(raw);
  });
  const uniqueNames = Array.from(new Set(names.filter(Boolean)));
  if (uniqueNames.length === validGoals.length) {
    return uniqueNames.every((name) => text.includes(name));
  }
  // Варианты одного движения могут называться одинаково — тогда требуем,
  // чтобы в плане были названы и цели (по значению или категории).
  return validGoals.every((goal, index) => {
    const name = names[index];
    if (!name || !text.includes(name)) return false;
    const targetText = shortValueText(goal.targetValue);
    const groupLabel = normalizePlanText(goal.groupLabel || '');
    return text.includes(targetText) || (Boolean(groupLabel) && text.includes(groupLabel));
  });
}
