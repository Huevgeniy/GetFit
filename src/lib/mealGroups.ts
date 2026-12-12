import type { LoggedMealItem } from '../types';

export const MEAL_GROUP_LABELS: Record<LoggedMealItem['mealType'], string> = {
  breakfast: 'Завтрак',
  lunch: 'Обед',
  dinner: 'Ужин',
  snack: 'Перекус',
};

export interface MealGroupItem {
  /** Уникальный ключ строки: сам продукт или ингредиент составного блюда. */
  key: string;
  mealId: string;
  /** Если продукт — часть составного блюда, здесь его индекс. */
  componentIndex?: number;
  name: string;
  grams: number;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
}

export interface MealGroupTotals {
  grams: number;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
}

export interface MealGroup {
  /** Завтрак/обед/ужин — один на тип, каждый перекус — отдельно. */
  key: string;
  mealType: LoggedMealItem['mealType'];
  label: string;
  /** Исходные записи облака, чтобы удалять приём целиком. */
  meals: LoggedMealItem[];
  /** Продукты для раскрытого состава. */
  items: MealGroupItem[];
  totals: MealGroupTotals;
}

const MAIN_MEAL_ORDER: LoggedMealItem['mealType'][] = ['breakfast', 'lunch', 'dinner'];

const num = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const round1 = (value: number): number => Math.round(value * 10 + 1e-9) / 10;

const itemsForMeal = (meal: LoggedMealItem): MealGroupItem[] => {
  const components = Array.isArray(meal.components) ? meal.components : [];
  if (components.length > 0) {
    return components.map((component, index) => ({
      key: `${meal.id}:component:${index}`,
      mealId: meal.id,
      componentIndex: index,
      name: component.name,
      grams: num(component.grams),
      calories: num(component.calories),
      protein: num(component.protein),
      fat: num(component.fat),
      carbs: num(component.carbs),
      fiber: num(component.fiber),
    }));
  }
  return [
    {
      key: meal.id,
      mealId: meal.id,
      name: meal.name,
      grams: num(meal.grams),
      calories: num(meal.calories),
      protein: num(meal.protein),
      fat: num(meal.fat),
      carbs: num(meal.carbs),
      fiber: num(meal.fiber),
    },
  ];
};

/** Ключ группы: у перекуса он свой у каждой записи, у остальных — по типу. */
export function mealGroupKey(meal: Pick<LoggedMealItem, 'id' | 'mealType'>): string {
  return meal.mealType === 'snack' ? `snack:${meal.id}` : meal.mealType;
}

/**
 * Группирует записи дня по приёмам пищи для отображения.
 *
 * Завтрак, обед и ужин склеиваются в одну карточку каждый, потому что человек
 * воспринимает их как один приём. Перекусы не смешиваются: каждый остаётся
 * отдельной карточкой, ведь они бывают в разное время и не связаны между собой.
 * Исходные записи не меняются — группировка только для интерфейса.
 */
export function groupMealsForDay(meals: LoggedMealItem[]): MealGroup[] {
  const groups = new Map<
    string,
    {
      mealType: LoggedMealItem['mealType'];
      meals: LoggedMealItem[];
      items: MealGroupItem[];
      firstIndex: number;
    }
  >();

  meals.forEach((meal, index) => {
    if (!meal || !meal.id) return;
    const mealType = MEAL_GROUP_LABELS[meal.mealType] ? meal.mealType : 'snack';
    const key = mealGroupKey({ id: meal.id, mealType });
    const existing = groups.get(key);
    if (existing) {
      existing.meals.push(meal);
      existing.items.push(...itemsForMeal(meal));
      return;
    }
    groups.set(key, {
      mealType,
      meals: [meal],
      items: itemsForMeal(meal),
      firstIndex: index,
    });
  });

  return [...groups.entries()]
    .sort(([, left], [, right]) => {
      const leftOrder = MAIN_MEAL_ORDER.indexOf(left.mealType);
      const rightOrder = MAIN_MEAL_ORDER.indexOf(right.mealType);
      if (leftOrder !== rightOrder) {
        if (leftOrder < 0) return 1;
        if (rightOrder < 0) return -1;
        return leftOrder - rightOrder;
      }
      return left.firstIndex - right.firstIndex;
    })
    .map(([key, group]) => {
      const totals = group.items.reduce<MealGroupTotals>(
        (acc, item) => {
          acc.grams += item.grams;
          acc.calories += item.calories;
          acc.protein += item.protein;
          acc.fat += item.fat;
          acc.carbs += item.carbs;
          acc.fiber += item.fiber;
          return acc;
        },
        { grams: 0, calories: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 },
      );
      return {
        key,
        mealType: group.mealType,
        label: MEAL_GROUP_LABELS[group.mealType],
        meals: group.meals,
        items: group.items,
        totals: {
          grams: Math.round(totals.grams),
          calories: Math.round(totals.calories),
          protein: round1(totals.protein),
          fat: round1(totals.fat),
          carbs: round1(totals.carbs),
          fiber: round1(totals.fiber),
        },
      };
    });
}

/** Удаляет продукт или ингредиент составного блюда из списка записей дня. */
export function removeMealGroupItem(
  meals: LoggedMealItem[],
  mealId: string,
  componentIndex?: number,
): LoggedMealItem[] {
  if (componentIndex === undefined) {
    return meals.filter((meal) => meal.id !== mealId);
  }
  return meals.flatMap((meal) => {
    if (meal.id !== mealId) return [meal];
    const components = (Array.isArray(meal.components) ? meal.components : []).filter(
      (_, index) => index !== componentIndex,
    );
    if (components.length === 0) return [];
    const totals = components.reduce(
      (acc, component) => {
        acc.grams += num(component.grams);
        acc.calories += num(component.calories);
        acc.protein += num(component.protein);
        acc.fat += num(component.fat);
        acc.carbs += num(component.carbs);
        acc.fiber += num(component.fiber);
        return acc;
      },
      { grams: 0, calories: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 },
    );
    return [
      {
        ...meal,
        components,
        grams: Math.round(totals.grams),
        calories: Math.round(totals.calories),
        protein: round1(totals.protein),
        fat: round1(totals.fat),
        carbs: round1(totals.carbs),
        fiber: round1(totals.fiber),
      },
    ];
  });
}

/** Удаляет весь приём: все исходные записи, входящие в группу. */
export function removeMealGroup(meals: LoggedMealItem[], group: MealGroup): LoggedMealItem[] {
  const ids = new Set(group.meals.map((meal) => meal.id));
  return meals.filter((meal) => !ids.has(meal.id));
}

/** Склонение слова «продукт» для счётчика. */
export function productsWord(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'продукт';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'продукта';
  return 'продуктов';
}

/** Склонение слова «приём» для счётчика и кнопки повтора. */
export function mealsWord(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'приём';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'приёма';
  return 'приёмов';
}
