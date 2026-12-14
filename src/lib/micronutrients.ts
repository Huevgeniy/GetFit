import type {
  DailyNutritionRecord,
  FoodItem,
  MealComponent,
  MicronutrientKey,
  SupplementNutrientEntry,
  UserProfile,
} from '../types';
import { BASE_FOODS_DATABASE } from '../data/foodsData';
import { FOOD_MICRONUTRIENTS } from '../data/micronutrientsData';
import { calculateNutritionTargets } from './nutritionTargets';

/* ------------------------------------------------------------------ */
/* Справочники                                                         */
/* ------------------------------------------------------------------ */

export type MicronutrientGroup = 'vitamin' | 'mineral' | 'fat' | 'fiber';
export type MicronutrientStatus = 'unknown' | 'risk_low' | 'below_target' | 'ok' | 'high';

export const MICRONUTRIENT_STATUS_LABELS: Record<MicronutrientStatus, string> = {
  unknown: 'Мало данных',
  risk_low: 'Низкое поступление',
  below_target: 'Ниже ориентира',
  ok: 'В пределах ориентира',
  high: 'Выше верхнего предела',
};

export const MICRONUTRIENT_GROUP_LABELS: Record<MicronutrientGroup, string> = {
  vitamin: 'Витамины',
  mineral: 'Минералы',
  fat: 'Омега-3',
  fiber: 'Клетчатка',
};

export interface MicronutrientDefinition {
  key: MicronutrientKey;
  label: string;
  short: string;
  unit: string;
  group: MicronutrientGroup;
  kind: 'target' | 'limit' | 'info';
  target?: number;
  upperLimit?: number;
  upperLimitScope?: 'total' | 'supplement';
  note?: string;
}

/**
 * Нормы RDA/AI и верхние пределы (UL) для взрослых.
 * Ориентиры: USDA Dietary Reference Intakes, EFSA, WHO.
 * Для железа, магния, ниацина и фолата UL относится к добавкам, а не к еде.
 */
export function getMicronutrientDefinitions(user: UserProfile): MicronutrientDefinition[] {
  const age = user.age && user.age > 0 ? user.age : 30;
  const male = user.gender !== 'female';
  const older = age >= 51;
  const senior = age >= 71;
  const female51 = !male && older;

  const vitaminA = male ? 900 : 700;
  const vitaminC = male ? 90 : 75;
  const vitaminD = senior ? 20 : 15;
  const vitaminE = 15;
  const vitaminK = male ? 120 : 90;
  const thiamin = male ? 1.2 : 1.1;
  const riboflavin = male ? 1.3 : 1.1;
  const niacin = male ? 16 : 14;
  const vitaminB6 = older ? (male ? 1.7 : 1.5) : 1.3;
  const folate = 400;
  const vitaminB12 = 2.4;
  const calcium = female51 || senior ? 1200 : 1000;
  const iron = male || older ? 8 : 18;
  const magnesium = male ? (age >= 31 ? 420 : 400) : age >= 31 ? 320 : 310;
  const zinc = male ? 11 : 8;
  const potassium = male ? 3400 : 2600;
  const copper = 0.9;
  const manganese = male ? 2.3 : 1.8;
  const selenium = 55;

  return [
    {
      key: 'vitaminA',
      label: 'Витамин A',
      short: 'A',
      unit: 'мкг RAE',
      group: 'vitamin',
      kind: 'target',
      target: vitaminA,
      upperLimit: 3000,
      upperLimitScope: 'total',
      note: 'UL относится к преформированному витамину A; бета-каротин из растений не токсичен в таких дозах.',
    },
    {
      key: 'vitaminC',
      label: 'Витамин C',
      short: 'C',
      unit: 'мг',
      group: 'vitamin',
      kind: 'target',
      target: vitaminC,
      upperLimit: 2000,
      upperLimitScope: 'total',
    },
    {
      key: 'vitaminD',
      label: 'Витамин D',
      short: 'D',
      unit: 'мкг',
      group: 'vitamin',
      kind: 'target',
      target: vitaminD,
      upperLimit: 100,
      upperLimitScope: 'total',
      note: 'Основной источник — солнце и жирная рыба; зимой данным о еде доверять сложнее.',
    },
    {
      key: 'vitaminE',
      label: 'Витамин E',
      short: 'E',
      unit: 'мг',
      group: 'vitamin',
      kind: 'target',
      target: vitaminE,
      upperLimit: 1000,
      upperLimitScope: 'total',
    },
    {
      key: 'vitaminK',
      label: 'Витамин K',
      short: 'K',
      unit: 'мкг',
      group: 'vitamin',
      kind: 'target',
      target: vitaminK,
    },
    {
      key: 'thiamin',
      label: 'Витамин B1',
      short: 'B1',
      unit: 'мг',
      group: 'vitamin',
      kind: 'target',
      target: thiamin,
    },
    {
      key: 'riboflavin',
      label: 'Витамин B2',
      short: 'B2',
      unit: 'мг',
      group: 'vitamin',
      kind: 'target',
      target: riboflavin,
    },
    {
      key: 'niacin',
      label: 'Витамин B3 (ниацин)',
      short: 'B3',
      unit: 'мг NE',
      group: 'vitamin',
      kind: 'target',
      target: niacin,
      upperLimit: 35,
      upperLimitScope: 'supplement',
      note: 'UL относится к никотиновой кислоте в добавках; из еды передозировка маловероятна.',
    },
    {
      key: 'vitaminB6',
      label: 'Витамин B6',
      short: 'B6',
      unit: 'мг',
      group: 'vitamin',
      kind: 'target',
      target: vitaminB6,
      upperLimit: 100,
      upperLimitScope: 'total',
    },
    {
      key: 'folate',
      label: 'Фолат (B9)',
      short: 'B9',
      unit: 'мкг DFE',
      group: 'vitamin',
      kind: 'target',
      target: folate,
      upperLimit: 1000,
      upperLimitScope: 'supplement',
      note: 'UL относится к синтетической фолиевой кислоте; фолат из еды обычно не превышает предел.',
    },
    {
      key: 'vitaminB12',
      label: 'Витамин B12',
      short: 'B12',
      unit: 'мкг',
      group: 'vitamin',
      kind: 'target',
      target: vitaminB12,
    },
    {
      key: 'calcium',
      label: 'Кальций',
      short: 'Ca',
      unit: 'мг',
      group: 'mineral',
      kind: 'target',
      target: calcium,
      upperLimit: 2500,
      upperLimitScope: 'total',
    },
    {
      key: 'iron',
      label: 'Железо',
      short: 'Fe',
      unit: 'мг',
      group: 'mineral',
      kind: 'target',
      target: iron,
      upperLimit: 45,
      upperLimitScope: 'supplement',
      note: 'UL 45 мг относится к добавкам. Железо из еды усваивается хуже и само по себе не превышает предел.',
    },
    {
      key: 'magnesium',
      label: 'Магний',
      short: 'Mg',
      unit: 'мг',
      group: 'mineral',
      kind: 'target',
      target: magnesium,
      upperLimit: 350,
      upperLimitScope: 'supplement',
      note: 'UL 350 мг относится к добавкам; магний из еды не считается опасным.',
    },
    {
      key: 'zinc',
      label: 'Цинк',
      short: 'Zn',
      unit: 'мг',
      group: 'mineral',
      kind: 'target',
      target: zinc,
      upperLimit: 40,
      upperLimitScope: 'total',
    },
    {
      key: 'copper',
      label: 'Медь',
      short: 'Cu',
      unit: 'мг',
      group: 'mineral',
      kind: 'target',
      target: copper,
      upperLimit: 10,
      upperLimitScope: 'total',
    },
    {
      key: 'manganese',
      label: 'Марганец',
      short: 'Mn',
      unit: 'мг',
      group: 'mineral',
      kind: 'target',
      target: manganese,
      upperLimit: 11,
      upperLimitScope: 'total',
    },
    {
      key: 'selenium',
      label: 'Селен',
      short: 'Se',
      unit: 'мкг',
      group: 'mineral',
      kind: 'target',
      target: selenium,
      upperLimit: 400,
      upperLimitScope: 'total',
    },
    {
      key: 'potassium',
      label: 'Калий',
      short: 'K',
      unit: 'мг',
      group: 'mineral',
      kind: 'target',
      target: potassium,
      note: 'Ориентир по калию; при болезнях почек и приёме некоторых лекарств дозу обсуждают с врачом.',
    },
    {
      key: 'sodium',
      label: 'Натрий',
      short: 'Na',
      unit: 'мг',
      group: 'mineral',
      kind: 'limit',
      target: 1500,
      upperLimit: 2300,
      upperLimitScope: 'total',
      note: 'Верхний ориентир 2300 мг натрия в день. Соль — основной источник; учитывайте также готовые продукты. Это пищевой минерал, а не трекер регидратации: солевые напитки и растворы нужны ситуативно.',
    },
    {
      key: 'omega3',
      label: 'Омега-3 суммарно',
      short: 'ω-3',
      unit: 'мг',
      group: 'fat',
      kind: 'info',
      note: 'Сумма ALA + EPA + DHA. Растительная ALA не заменяет EPA/DHA полностью — смотрите строку ниже.',
    },
    {
      key: 'omega3EpaDha',
      label: 'EPA + DHA',
      short: 'EPA/DHA',
      unit: 'мг',
      group: 'fat',
      kind: 'target',
      target: 250,
      note: 'Ориентир EFSA/WHO для взрослых — около 250 мг EPA+DHA в день. Основные источники: жирная рыба.',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Цели и статусы                                                      */
/* ------------------------------------------------------------------ */

function statusFor(
  def: MicronutrientDefinition,
  average: number | null,
  coverage: number,
  dayCoverage: number,
  supplementDaily: number,
  supplementPeak: number,
): MicronutrientStatus {
  const ul = def.upperLimit;

  // UL — это предел хронического суточного поступления. Добавку проверяем по
  // дозе в день приёма, а не по среднему за неделю: 2 приёма по 2×UL всё равно
  // дают превышение в дни приёма.
  const supplementUlExceeded =
    ul !== undefined && def.upperLimitScope === 'supplement' && supplementPeak > ul;

  // Для «общих» UL превышение засчитываем только при достаточном покрытии
  // дневника, иначе один случайный день с печенью даст ложную тревогу.
  const extraOnIntakeDay = Math.max(0, supplementPeak - supplementDaily);
  const totalPeak = (average ?? 0) + extraOnIntakeDay;
  const totalUlExceeded =
    ul !== undefined &&
    def.upperLimitScope !== 'supplement' &&
    coverage >= 0.7 &&
    dayCoverage >= 0.7 &&
    totalPeak > ul;

  if (supplementUlExceeded || totalUlExceeded) return 'high';

  if (average === null) return 'unknown';
  if (coverage < 0.7 || dayCoverage < 0.7) return 'unknown';

  if (def.kind === 'limit') {
    return average > (ul ?? 2300) ? 'high' : 'ok';
  }
  if (def.kind === 'info' || !def.target) return 'unknown';

  const ratio = average / def.target;
  if (ratio < 0.5) return 'risk_low';
  if (ratio < 0.8) return 'below_target';
  return 'ok';
}

/* ------------------------------------------------------------------ */
/* Подбор продуктов                                                    */
/* ------------------------------------------------------------------ */

export interface FoodSourceSuggestion {
  foodId: string;
  name: string;
  grams: number;
  amount: number;
  unit: string;
  /** Сколько процентов суточной нормы даёт порция. */
  percentOfTarget?: number;
}

/** Фактический вклад продукта или блюда из дневника в поступление нутриента. */
export interface MicronutrientIntakeSource {
  foodId: string;
  name: string;
  /** Всего граммов за период. */
  grams: number;
  /** Всего нутриента за период. */
  amount: number;
  /** Сколько дней продукт встречался в дневнике. */
  days: number;
  /** Доля в общем поступлении нутриента, 0..1. */
  share: number;
  /** Среднее за день к ориентиру, %. */
  percentOfTarget?: number;
}

const DEFAULT_PORTION_GRAMS: Record<FoodItem['category'], number> = {
  meat: 150,
  fish: 150,
  dairy: 200,
  grains: 60,
  fruits: 150,
  vegetables: 150,
  oils_nuts: 30,
  custom: 100,
};

const FIBER_SOLUBLE_RATIO: Record<FoodItem['category'], number> = {
  meat: 0,
  fish: 0,
  dairy: 0,
  grains: 0.25,
  fruits: 0.3,
  vegetables: 0.25,
  oils_nuts: 0.2,
  custom: 0.25,
};

const FIBER_SOLUBLE_OVERRIDES: Record<string, number> = {
  food_oats: 0.4,
  food_chia: 0.3,
  food_flaxseed: 0.3,
  food_lentils: 0.4,
  food_chickpeas: 0.4,
  food_broccoli: 0.3,
};

function portionForFood(food: FoodItem): number {
  const fallback = DEFAULT_PORTION_GRAMS[food.category] ?? 100;
  const grams = food.defaultGrams && food.defaultGrams > 0 ? food.defaultGrams : fallback;
  return Math.max(10, Math.min(400, grams));
}

function buildFoodSources(
  key: MicronutrientKey,
  target: number | undefined,
  foods: FoodItem[],
): FoodSourceSuggestion[] {
  return foods
    .map((food): FoodSourceSuggestion | null => {
      const per100 = FOOD_MICRONUTRIENTS[food.id]?.[key];
      if (per100 === undefined || per100 <= 0) return null;
      const grams = portionForFood(food);
      const amount = (per100 * grams) / 100;
      return {
        foodId: food.id,
        name: food.name,
        grams,
        amount,
        unit: '',
        percentOfTarget: target ? (amount / target) * 100 : undefined,
      };
    })
    .filter((item): item is FoodSourceSuggestion => Boolean(item))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3);
}

function buildFiberSources(foods: FoodItem[]): FoodSourceSuggestion[] {
  return foods
    .map((food) => {
      if (!food.fiberPer100g || food.fiberPer100g <= 0) return null;
      const grams = portionForFood(food);
      return {
        foodId: food.id,
        name: food.name,
        grams,
        amount: (food.fiberPer100g * grams) / 100,
        unit: 'г',
      };
    })
    .filter((item): item is FoodSourceSuggestion => Boolean(item))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3);
}

interface IntakeAccumulator {
  foodId: string;
  name: string;
  grams: number;
  amount: number;
  days: Set<string>;
}

function buildIntakeSources(
  buckets: Map<string, IntakeAccumulator> | undefined,
  total: number,
  target: number | undefined,
  daysWithFood: number,
): MicronutrientIntakeSource[] {
  if (!buckets || buckets.size === 0) return [];
  return Array.from(buckets.values())
    .filter((bucket) => bucket.amount > 0)
    .map((bucket) => ({
      foodId: bucket.foodId,
      name: bucket.name,
      grams: roundValue(bucket.grams),
      amount: roundValue(bucket.amount),
      days: bucket.days.size,
      share: total > 0 ? bucket.amount / total : 0,
      ...(target && daysWithFood > 0
        ? { percentOfTarget: (bucket.amount / daysWithFood / target) * 100 }
        : {}),
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 50);
}

/* ------------------------------------------------------------------ */
/* Расчёт                                                              */
/* ------------------------------------------------------------------ */

export interface MicronutrientRow extends MicronutrientDefinition {
  /** Среднее по дням с едой, включая добавки. null — данных нет. */
  average: number | null;
  /** Среднее только из еды. */
  foodAverage: number | null;
  supplementDaily: number;
  /** Максимальная суточная доза добавки в день приёма — для проверки UL. */
  supplementPeak: number;
  percentOfTarget: number | null;
  /** Доля массы продуктов, для которых есть значение этого нутриента. */
  coverage: number;
  status: MicronutrientStatus;
  /** Подсказка: чем добрать нутриент до ориентира. */
  sources: FoodSourceSuggestion[];
  /** Фактический вклад продуктов и блюд из дневника. */
  intakeSources: MicronutrientIntakeSource[];
}

export interface FiberAnalysis {
  averageTotal: number | null;
  averageSoluble: number | null;
  averageInsoluble: number | null;
  target: number;
  percentOfTarget: number | null;
  coverage: number;
  status: MicronutrientStatus;
  /** Расщепление на растворимую/нерастворимую — оценка по типу продукта. */
  estimatedSplit: boolean;
  sources: FoodSourceSuggestion[];
  intakeSources: MicronutrientIntakeSource[];
  note: string;
}

export interface MicronutrientAnalysis {
  periodDays: number;
  daysWithFood: number;
  dayCoverage: number;
  massCoverage: number;
  weighedGrams: number;
  unweighedMeals: number;
  rows: MicronutrientRow[];
  fiber: FiberAnalysis;
  supplementWarnings: string[];
  dataInsufficient: boolean;
  summary: string;
}

interface MealFoodRef {
  food: FoodItem | null;
  grams: number;
  fiber: number;
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

function normalizeName(value: string): string {
  return String(value || '').trim().toLocaleLowerCase('ru-RU');
}

function resolveFood(
  foodId: string | undefined,
  name: string,
  byId: Map<string, FoodItem>,
  byName: Map<string, FoodItem>,
): FoodItem | null {
  if (foodId && byId.has(foodId)) return byId.get(foodId)!;
  const normalized = normalizeName(name);
  return byName.get(normalized) || null;
}

function mealRefs(
  meal: DailyNutritionRecord['meals'][number],
  byId: Map<string, FoodItem>,
  byName: Map<string, FoodItem>,
): MealFoodRef[] {
  if (Array.isArray(meal.components) && meal.components.length > 0) {
    return meal.components.map((component: MealComponent) => ({
      food: resolveFood(component.foodId, component.name, byId, byName),
      grams: Math.max(0, Number(component.grams) || 0),
      fiber: Math.max(0, Number(component.fiber) || 0),
    }));
  }
  return [
    {
      food: resolveFood(meal.foodId, meal.name, byId, byName),
      grams: Math.max(0, Number(meal.grams) || 0),
      fiber: Math.max(0, Number(meal.fiber) || 0),
    },
  ];
}

function roundValue(value: number): number {
  if (value >= 100) return Math.round(value);
  if (value >= 10) return Math.round(value * 10) / 10;
  return Math.round(value * 100) / 100;
}

function formatNumber(value: number | null): string {
  if (value === null) return '—';
  return String(roundValue(value));
}

export function analyzeMicronutrients(
  records: DailyNutritionRecord[],
  user: UserProfile,
  options: { periodDays?: 7 | 14 | 28; now?: Date; foods?: FoodItem[] } = {},
): MicronutrientAnalysis {
  const periodDays = options.periodDays ?? 7;
  const now = options.now ?? new Date();
  const foods = options.foods?.length ? options.foods : BASE_FOODS_DATABASE;
  const byId = new Map(foods.map((food) => [food.id, food]));
  const byName = new Map(foods.map((food) => [normalizeName(food.name), food]));

  const periodKeys = new Set<string>();
  for (let offset = periodDays - 1; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    periodKeys.add(dateKey(date));
  }

  const periodRecords = records.filter((record) => periodKeys.has(record.date));
  const foodRecords = periodRecords.filter((record) =>
    Array.isArray(record.meals) && record.meals.some((meal) => (Number(meal.grams) || 0) > 0 || meal.components?.length),
  );
  const daysWithFood = foodRecords.length;

  const keys = getMicronutrientDefinitions(user).map((definition) => definition.key);
  const foodTotals = new Map<MicronutrientKey, number>();
  const coveredGrams = new Map<MicronutrientKey, number>();
  const intakeByKey = new Map<MicronutrientKey, Map<string, IntakeAccumulator>>();
  keys.forEach((key) => {
    foodTotals.set(key, 0);
    coveredGrams.set(key, 0);
    intakeByKey.set(key, new Map());
  });
  const fiberIntake = new Map<string, IntakeAccumulator>();
  const addIntake = (
    buckets: Map<string, IntakeAccumulator>,
    id: string,
    name: string,
    grams: number,
    amount: number,
    day: string,
  ) => {
    if (!id || !name || grams <= 0 || amount <= 0) return;
    const bucket = buckets.get(id) || {
      foodId: id,
      name,
      grams: 0,
      amount: 0,
      days: new Set<string>(),
    };
    bucket.grams += grams;
    bucket.amount += amount;
    bucket.days.add(day);
    buckets.set(id, bucket);
  };

  let weighedGrams = 0;
  let coveredMassGrams = 0;
  let fiberTotal = 0;
  let solubleFiberTotal = 0;
  let insolubleFiberTotal = 0;
  let unweighedMeals = 0;

  for (const record of foodRecords) {
    for (const meal of record.meals) {
      const refs = mealRefs(meal, byId, byName);
      const mealGrams = refs.reduce((sum, ref) => sum + ref.grams, 0);
      if (mealGrams <= 0) {
        unweighedMeals += 1;
        continue;
      }

      for (const ref of refs) {
        if (ref.grams <= 0) continue;
        weighedGrams += ref.grams;
        const profile = ref.food ? FOOD_MICRONUTRIENTS[ref.food.id] : undefined;
        if (profile) coveredMassGrams += ref.grams;

        for (const key of keys) {
          const per100 = profile?.[key];
          if (per100 === undefined) continue;
          const amount = (per100 * ref.grams) / 100;
          foodTotals.set(key, (foodTotals.get(key) || 0) + amount);
          coveredGrams.set(key, (coveredGrams.get(key) || 0) + ref.grams);
          if (ref.food) {
            addIntake(
              intakeByKey.get(key)!,
              ref.food.id,
              ref.food.name,
              ref.grams,
              amount,
              record.date,
            );
          }
        }

        // Клетчатка: берём значение из записи, а если его нет — из продукта.
        const fiber =
          ref.fiber > 0
            ? ref.fiber
            : ref.food?.fiberPer100g
              ? (ref.food.fiberPer100g * ref.grams) / 100
              : 0;
        if (fiber > 0) {
          fiberTotal += fiber;
          const ratio = ref.food
            ? (FIBER_SOLUBLE_OVERRIDES[ref.food.id] ?? FIBER_SOLUBLE_RATIO[ref.food.category] ?? 0.25)
            : 0.25;
          solubleFiberTotal += fiber * ratio;
          insolubleFiberTotal += fiber * (1 - ratio);
          addIntake(
            fiberIntake,
            ref.food?.id || `meal:${normalizeName(meal.name)}`,
            ref.food?.name || meal.name,
            ref.grams,
            fiber,
            record.date,
          );
        }
      }
    }
  }

  // Если составной приём записан без компонентов, клетчатка могла быть в meal.fiber.
  if (fiberTotal === 0) {
    for (const record of foodRecords) {
      for (const meal of record.meals) {
        if (meal.components?.length) continue;
        const grams = Number(meal.grams) || 0;
        if (grams <= 0) continue;
        const fiber = Number(meal.fiber) || 0;
        if (fiber <= 0) continue;
        const ref = mealRefs(meal, byId, byName)[0];
        const ratio = ref?.food
          ? (FIBER_SOLUBLE_OVERRIDES[ref.food.id] ?? FIBER_SOLUBLE_RATIO[ref.food.category] ?? 0.25)
          : 0.25;
        fiberTotal += fiber;
        solubleFiberTotal += fiber * ratio;
        insolubleFiberTotal += fiber * (1 - ratio);
        addIntake(
          fiberIntake,
          ref?.food?.id || `meal:${normalizeName(meal.name)}`,
          ref?.food?.name || meal.name,
          grams,
          fiber,
          record.date,
        );
      }
    }
  }

  const supplementEntries = (user.micronutrientSupplements || []).filter(
    (entry): entry is SupplementNutrientEntry =>
      Boolean(entry?.id) && Number.isFinite(Number(entry.amount)) && Number(entry.amount) > 0,
  );
  const supplementDaily = new Map<MicronutrientKey, number>();
  const supplementPeak = new Map<MicronutrientKey, number>();
  for (const entry of supplementEntries) {
    const days = Math.max(0, Math.min(7, Number(entry.daysPerWeek ?? 7)));
    if (days <= 0) continue;
    const amount = Number(entry.amount);
    const daily = (amount * days) / 7;
    supplementDaily.set(entry.nutrient, (supplementDaily.get(entry.nutrient) || 0) + daily);
    supplementPeak.set(entry.nutrient, (supplementPeak.get(entry.nutrient) || 0) + amount);
  }

  const definitions = getMicronutrientDefinitions(user);
  const dayCoverage = periodDays > 0 ? daysWithFood / periodDays : 0;
  const massCoverage = weighedGrams > 0 ? coveredMassGrams / weighedGrams : 0;

  const rows: MicronutrientRow[] = definitions.map((definition) => {
    const total = foodTotals.get(definition.key) || 0;
    const coverage = weighedGrams > 0 ? (coveredGrams.get(definition.key) || 0) / weighedGrams : 0;
    const supplement = supplementDaily.get(definition.key) || 0;
    const peak = supplementPeak.get(definition.key) || 0;
    const foodAverage = coverage > 0 && daysWithFood > 0 ? total / daysWithFood : null;
    const average =
      coverage > 0 && daysWithFood > 0 ? total / daysWithFood + supplement : null;
    const status = statusFor(definition, average, coverage, dayCoverage, supplement, peak);
    const percentOfTarget =
      average !== null && definition.target ? (average / definition.target) * 100 : null;
    return {
      ...definition,
      average,
      foodAverage,
      supplementDaily: supplement,
      supplementPeak: peak,
      percentOfTarget,
      coverage,
      status,
      sources:
        definition.kind === 'target' && definition.target
          ? buildFoodSources(definition.key, definition.target, foods)
          : [],
      intakeSources: buildIntakeSources(
        intakeByKey.get(definition.key),
        total,
        definition.kind === 'target'
          ? definition.target
          : definition.kind === 'limit'
            ? definition.upperLimit ?? definition.target
            : undefined,
        daysWithFood,
      ),
    };
  });

  const fiberTarget = calculateNutritionTargets(user).fiber;
  const fiberAverageTotal = daysWithFood > 0 && weighedGrams > 0 ? fiberTotal / daysWithFood : null;
  const fiberAverageSoluble = fiberAverageTotal !== null ? solubleFiberTotal / daysWithFood : null;
  const fiberAverageInsoluble = fiberAverageTotal !== null ? insolubleFiberTotal / daysWithFood : null;
  const fiberStatus: MicronutrientStatus =
    fiberAverageTotal === null || dayCoverage < 0.7 || massCoverage < 0.7
      ? 'unknown'
      : fiberAverageTotal / fiberTarget < 0.5
        ? 'risk_low'
        : fiberAverageTotal / fiberTarget < 0.8
          ? 'below_target'
          : 'ok';
  const fiber: FiberAnalysis = {
    averageTotal: fiberAverageTotal,
    averageSoluble: fiberAverageSoluble,
    averageInsoluble: fiberAverageInsoluble,
    target: fiberTarget,
    percentOfTarget: fiberAverageTotal !== null ? (fiberAverageTotal / fiberTarget) * 100 : null,
    coverage: massCoverage,
    status: fiberStatus,
    estimatedSplit: true,
    sources: buildFiberSources(foods),
    intakeSources: buildIntakeSources(fiberIntake, fiberTotal, fiberTarget, daysWithFood),
    note:
      'Общую клетчатку считаем по дневнику. Деление на растворимую и нерастворимую — оценка по типу продукта: точных значений в большинстве справочников нет.',
  };

  const supplementWarnings: string[] = [];
  for (const definition of definitions) {
    if (definition.upperLimit === undefined) continue;
    const peak = supplementPeak.get(definition.key) || 0;
    if (peak > definition.upperLimit) {
      supplementWarnings.push(
        `${definition.label}: доза добавки ${formatNumber(peak)} ${definition.unit} выше верхнего предела ${formatNumber(
          definition.upperLimit,
        )} ${definition.unit} в день приёма.`,
      );
    }
  }

  const dataInsufficient = dayCoverage < 0.7 || massCoverage < 0.7;
  const low = rows.filter((row) => row.status === 'risk_low' || row.status === 'below_target');
  const high = rows.filter((row) => row.status === 'high');
  const unknownCount = rows.filter((row) => row.status === 'unknown' && row.kind === 'target').length;
  const unknownNote = unknownCount
    ? ` По ${unknownCount} нутриентам пока мало данных — это не ноль и не дефицит.`
    : '';
  const summary = dataInsufficient
    ? `Данных пока мало: ${daysWithFood} из ${periodDays} дней с едой, покрытие по массе ${Math.round(
        massCoverage * 100,
      )}%. Цифры ниже — ориентир, но вывод о дефиците не делаем.`
    : low.length || high.length
      ? `Данных достаточно. Ниже ориентира: ${
          low.length ? low.map((row) => row.label).join(', ') : 'нет'
        }. Выше верхнего предела: ${high.length ? high.map((row) => row.label).join(', ') : 'нет'}.${unknownNote}`
      : `Данных достаточно. Все проверенные нутриенты в пределах ориентиров.${unknownNote}`;

  return {
    periodDays,
    daysWithFood,
    dayCoverage,
    massCoverage,
    weighedGrams,
    unweighedMeals,
    rows,
    fiber,
    supplementWarnings,
    dataInsufficient,
    summary,
  };
}

/* ------------------------------------------------------------------ */
/* Помощники для интерфейса                                            */
/* ------------------------------------------------------------------ */

export function micronutrientStatusTone(status: MicronutrientStatus): string {
  switch (status) {
    case 'ok':
      return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
    case 'below_target':
      return 'border-amber-500/30 bg-amber-500/10 text-amber-300';
    case 'risk_low':
      return 'border-orange-500/30 bg-orange-500/10 text-orange-300';
    case 'high':
      return 'border-rose-500/30 bg-rose-500/10 text-rose-300';
    default:
      return 'border-slate-500/30 bg-slate-500/10 text-slate-400';
  }
}

export function formatMicronutrientAmount(value: number | null, unit: string): string {
  if (value === null) return `— ${unit}`;
  return `${formatNumber(value)} ${unit}`;
}
