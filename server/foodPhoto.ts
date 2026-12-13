/**
 * Разбор ответа vision-модели по фото еды.
 *
 * Модель только читает/оценивает цифры. Все пересчёты «на 100 г», «на порцию»
 * и проверку ккал по БЖУ делаем здесь, чтобы в дневник не попали арифметические
 * ошибки из ответа ИИ.
 */

export type FoodPhotoMode = 'dish' | 'label';

export type FoodMealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type FoodLabelBasis = 'per_100g' | 'per_serving' | 'per_package';

export interface FoodPhotoLabelInfo {
  per100g: {
    calories: number;
    protein: number;
    fat: number;
    carbs: number;
    fiber: number;
  };
  basis: FoodLabelBasis;
  packageGrams?: number;
  servingGrams?: number;
}

export interface FoodPhotoMealDraft {
  name: string;
  grams: number;
  mealType: FoodMealType;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
  source: 'estimated';
  saveToBase: boolean;
}

export interface FoodPhotoResult {
  meal: FoodPhotoMealDraft;
  label?: FoodPhotoLabelInfo;
  confidence: 'low' | 'medium' | 'high';
  notes?: string;
}

const MEAL_TYPES: FoodMealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

const round1 = (value: number): number => Math.round(value * 10 + 1e-9) / 10;
const roundInt = (value: number): number => Math.round(value);

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const toNumber = (value: unknown): number | undefined => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const cleaned = value
    .replace(/\s/g, '')
    .replace(/,/g, '.')
    .replace(/[^0-9.-]/g, '');
  if (!cleaned) return undefined;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const cleanText = (value: unknown, maxLength: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, maxLength) : '';

const macroCalories = (protein: number, fat: number, carbs: number): number =>
  protein * 4 + fat * 9 + carbs * 4;

const normalizeConfidence = (
  value: unknown,
  mode: FoodPhotoMode,
): 'low' | 'medium' | 'high' => {
  if (value === 'low' || value === 'medium' || value === 'high') return value;
  return mode === 'label' ? 'high' : 'medium';
};

/** Модель может вернуть «per serving», «на порцию» или «per_100g» — понимаем все варианты. */
const normalizeBasis = (value: unknown): FoodLabelBasis => {
  const text = String(value ?? '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ');
  if (/serv|port|порц/.test(text)) return 'per_serving';
  if (/pack|упак/.test(text)) return 'per_package';
  return 'per_100g';
};

export function normalizeMealType(value: unknown): FoodMealType {
  return MEAL_TYPES.includes(value as FoodMealType) ? (value as FoodMealType) : 'snack';
}

export function parseFoodPhotoJson(text: string): any | null {
  const raw = String(text || '').trim();
  if (!raw) return null;

  const candidates = [
    raw,
    raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''),
  ];
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Пробуем следующий вариант.
    }
  }

  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(raw.slice(start, end + 1));
    } catch {
      // Ниже вернём null.
    }
  }
  return null;
}

function normalizeDish(raw: any, mealType: FoodMealType): FoodPhotoResult | null {
  const calories = toNumber(raw?.calories ?? raw?.kcal ?? raw?.energyKcal);
  const energyKj = toNumber(raw?.energyKj ?? raw?.kilojoules ?? raw?.energy_kj);
  const protein = clamp(toNumber(raw?.protein ?? raw?.proteins) ?? 0, 0, 500);
  const fat = clamp(toNumber(raw?.fat ?? raw?.fats) ?? 0, 0, 500);
  const carbs = clamp(toNumber(raw?.carbs ?? raw?.carbohydrates) ?? 0, 0, 500);
  const fiber = clamp(toNumber(raw?.fiber ?? raw?.fibre) ?? 0, 0, 100);

  const hasNutrition =
    calories !== undefined ||
    energyKj !== undefined ||
    protein > 0 ||
    fat > 0 ||
    carbs > 0;
  if (!hasNutrition) return null;

  const grams = clamp(
    roundInt(toNumber(raw?.grams ?? raw?.portionGrams ?? raw?.weightGrams) ?? 250),
    20,
    3000,
  );

  const macrosKcal = macroCalories(protein, fat, carbs);
  const resolvedCalories =
    calories ?? (energyKj !== undefined ? energyKj / 4.184 : macrosKcal);
  const roundedCalories = clamp(roundInt(resolvedCalories), 0, 5000);

  const notes: string[] = [];
  if (calories !== undefined && macrosKcal > 0) {
    const difference = Math.abs(calories - macrosKcal) / Math.max(calories, macrosKcal);
    if (difference > 0.35) {
      notes.push('Ккал расходятся с БЖУ — проверьте цифры перед сохранением.');
    }
  }

  const name =
    cleanText(raw?.name ?? raw?.dishName ?? raw?.productName, 120) || 'Блюдо с фото';

  return {
    meal: {
      name,
      grams,
      mealType,
      calories: roundedCalories,
      protein: clamp(round1(protein), 0, 500),
      fat: clamp(round1(fat), 0, 500),
      carbs: clamp(round1(carbs), 0, 500),
      fiber: clamp(round1(fiber), 0, 100),
      source: 'estimated',
      saveToBase: false,
    },
    confidence: normalizeConfidence(raw?.confidence, 'dish'),
    ...(notes.length > 0 ? { notes: notes.join(' ') } : {}),
  };
}

function normalizeLabel(raw: any, mealType: FoodMealType): FoodPhotoResult | null {
  const basis = normalizeBasis(raw?.basis);

  const packageGrams = toNumber(
    raw?.packageGrams ?? raw?.packageWeight ?? raw?.netWeight,
  );
  const servingGrams = toNumber(raw?.servingGrams ?? raw?.portionGrams);

  const rawCalories = toNumber(raw?.calories ?? raw?.kcal ?? raw?.energyKcal);
  const energyKj = toNumber(raw?.energyKj ?? raw?.kilojoules ?? raw?.energy_kj);
  const protein = clamp(toNumber(raw?.protein ?? raw?.proteins) ?? 0, 0, 500);
  const fat = clamp(toNumber(raw?.fat ?? raw?.fats) ?? 0, 0, 500);
  const carbs = clamp(toNumber(raw?.carbs ?? raw?.carbohydrates) ?? 0, 0, 500);
  const fiber = clamp(toNumber(raw?.fiber ?? raw?.fibre) ?? 0, 0, 100);

  const printedCalories =
    rawCalories ?? (energyKj !== undefined ? energyKj / 4.184 : undefined);
  const hasNutrition =
    printedCalories !== undefined ||
    protein > 0 ||
    fat > 0 ||
    carbs > 0;
  if (!hasNutrition) return null;

  const referenceGrams =
    basis === 'per_serving'
      ? servingGrams ?? packageGrams
      : basis === 'per_package'
        ? packageGrams ?? servingGrams
        : undefined;

  if (basis !== 'per_100g' && (!referenceGrams || referenceGrams <= 0)) {
    // Не знаем, на сколько грамм напечатаны цифры, — пересчитать нельзя.
    return null;
  }

  const factor = basis === 'per_100g' ? 1 : 100 / (referenceGrams as number);
  const per100 = {
    calories: clamp(
      roundInt((printedCalories ?? macroCalories(protein, fat, carbs)) * factor),
      0,
      1000,
    ),
    protein: clamp(round1(protein * factor), 0, 100),
    fat: clamp(round1(fat * factor), 0, 100),
    carbs: clamp(round1(carbs * factor), 0, 100),
    fiber: clamp(round1(fiber * factor), 0, 100),
  };

  const portionGrams = clamp(
    Math.round(
      servingGrams ??
        (packageGrams && packageGrams <= 250 ? packageGrams : 100),
    ),
    1,
    5000,
  );
  const portionRatio = portionGrams / 100;
  const mealCalories = clamp(roundInt(per100.calories * portionRatio), 0, 5000);

  const notes: string[] = [];
  const macroKcal = macroCalories(per100.protein, per100.fat, per100.carbs);
  if (per100.calories > 0 && macroKcal > 0) {
    const difference =
      Math.abs(per100.calories - macroKcal) / Math.max(per100.calories, macroKcal);
    if (difference > 0.35) {
      notes.push('На упаковке ккал расходятся с БЖУ — проверьте таблицу.');
    }
  }

  const brand = cleanText(raw?.brand, 80);
  const productName = cleanText(raw?.name ?? raw?.productName, 120);
  const name = productName || brand || 'Продукт с фото';

  return {
    meal: {
      name,
      grams: portionGrams,
      mealType,
      calories: mealCalories,
      protein: clamp(round1(per100.protein * portionRatio), 0, 500),
      fat: clamp(round1(per100.fat * portionRatio), 0, 500),
      carbs: clamp(round1(per100.carbs * portionRatio), 0, 500),
      fiber: clamp(round1(per100.fiber * portionRatio), 0, 100),
      source: 'estimated',
      saveToBase: false,
    },
    label: {
      per100g: per100,
      basis,
      ...(packageGrams !== undefined ? { packageGrams: round1(packageGrams) } : {}),
      ...(servingGrams !== undefined ? { servingGrams: round1(servingGrams) } : {}),
    },
    confidence: normalizeConfidence(raw?.confidence, 'label'),
    ...(notes.length > 0 ? { notes: notes.join(' ') } : {}),
  };
}

export function normalizeFoodPhoto(
  raw: any,
  mode: FoodPhotoMode,
  mealType: FoodMealType = 'snack',
): FoodPhotoResult | null {
  if (!raw || typeof raw !== 'object') return null;
  return mode === 'label'
    ? normalizeLabel(raw, normalizeMealType(mealType))
    : normalizeDish(raw, normalizeMealType(mealType));
}

export const FOOD_PHOTO_SYSTEM_PROMPT = `Ты — нутрициолог и OCR-помощник. Отвечай только валидным JSON без markdown и пояснений.
Твоя задача — по фотографии определить еду и её пищевую ценность.
Правила:
- Для готового блюда дай примерную оценку порции и КБЖУ. Не выдавай оценку за точное измерение.
- Для упаковки читай название продукта и таблицу пищевой ценности как напечатано.
- Если на упаковке указано «на 100 г», поставь basis = "per_100g"; если «на порцию» — "per_serving"; если «на упаковку» — "per_package".
- Если энергия указана только в кДж, верни energyKj, а калории не выдумывай.
- Не пересчитывай значения на 100 г и не меняй местами порцию и упаковку: пересчёт сделает сервер.
- Если цифры не читаются, поставь confidence = "low" и объясни в notes, что именно не видно.
- Название продукта пиши так, как на упаковке; бренд — отдельным полем brand.`;

export function buildFoodPhotoPrompt(mode: FoodPhotoMode, hint = ''): string {
  const cleanHint = cleanText(hint, 300);
  const hintLine = cleanHint ? `\nКомментарий пользователя: "${cleanHint}".` : '';

  if (mode === 'label') {
    return `На фото упаковка продукта. Прочитай название, бренд и таблицу пищевой ценности.${hintLine}
Верни JSON строго такого вида:
{
  "name": "название продукта",
  "brand": "бренд или пустая строка",
  "basis": "per_100g | per_serving | per_package",
  "calories": 380,
  "protein": 20,
  "fat": 10,
  "carbs": 50,
  "fiber": 5,
  "energyKj": null,
  "packageGrams": 60,
  "servingGrams": 60,
  "confidence": "low | medium | high",
  "notes": "что не удалось прочитать"
}
Все числа — как напечатано на упаковке для выбранного basis. Если поле отсутствует, верни null.`;
  }

  return `На фото готовое блюдо. Определи примерное название блюда, вес порции и КБЖУ.${hintLine}
Верни JSON строго такого вида:
{
  "name": "название блюда",
  "grams": 350,
  "calories": 520,
  "protein": 30,
  "fat": 18,
  "carbs": 55,
  "fiber": 5,
  "confidence": "low | medium | high",
  "notes": "из чего состоит и насколько точна оценка"
}
Если блюдо смешанное, оценивай всю видимую порцию целиком. Не добавляй markdown.`;
}
