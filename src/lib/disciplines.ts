import type { SportCategory } from '../types';

/**
 * Направления тренировок — единый справочник для профиля, разрядов и ИИ.
 *
 * Выбор хранится в `UserProfile.selectedDisciplines`. Минимум одно
 * направление обязательно, неизвестные значения отбрасываются, а старый
 * алиас `gym` приводится к «Общей форме».
 */
export type TrainingDisciplineId =
  | 'powerlifting'
  | 'streetlifting'
  | 'bodybuilding'
  | 'fitness'
  | 'athletics'
  | 'swimming'
  | 'crossfit'
  | 'combat';

export interface TrainingDiscipline {
  id: TrainingDisciplineId;
  label: string;
  short: string;
  icon: string;
  desc: string;
}

export const AVAILABLE_DISCIPLINES: TrainingDiscipline[] = [
  {
    id: 'powerlifting',
    label: 'Пауэрлифтинг (WRPF)',
    short: 'Пауэрлифтинг',
    icon: '🏋️',
    desc: 'Жим, присед, становая тяга',
  },
  {
    id: 'streetlifting',
    label: 'Стритлифтинг (WSF)',
    short: 'Стритлифтинг',
    icon: '⛓️',
    desc: 'Подтягивания и брусья с весом',
  },
  {
    id: 'bodybuilding',
    label: 'Бодибилдинг',
    short: 'Бодибилдинг',
    icon: '💪',
    desc: 'Рост мышц и пропорции',
  },
  {
    id: 'fitness',
    label: 'Общая форма и уличные тренировки',
    short: 'Общая форма',
    icon: '🤸',
    desc: 'Турники, брусья, функционал',
  },
  {
    id: 'athletics',
    label: 'Лёгкая атлетика',
    short: 'Лёгкая атлетика',
    icon: '🏃',
    desc: 'Бег 100 м, 1000 м, выносливость',
  },
  {
    id: 'swimming',
    label: 'Плавание',
    short: 'Плавание',
    icon: '🏊',
    desc: 'Вольный стиль, дыхание',
  },
  {
    id: 'crossfit',
    label: 'Кроссфит и комплексы',
    short: 'Кроссфит',
    icon: '⏱️',
    desc: 'Интенсивные комплексы и связки',
  },
  {
    id: 'combat',
    label: 'Единоборства',
    short: 'Единоборства',
    icon: '🥊',
    desc: 'Бокс, борьба, общая форма',
  },
];

export const DEFAULT_SELECTED_DISCIPLINES: TrainingDisciplineId[] = [
  'powerlifting',
  'streetlifting',
];

const DISCIPLINE_BY_ID = new Map<string, TrainingDiscipline>(
  AVAILABLE_DISCIPLINES.map((discipline) => [discipline.id, discipline]),
);

function canonicalDisciplineId(value: unknown): TrainingDisciplineId | null {
  const key = String(value || '').trim().toLowerCase();
  if (!key) return null;
  if (key === 'gym') return 'fitness';
  return DISCIPLINE_BY_ID.has(key) ? (key as TrainingDisciplineId) : null;
}

/** Нормализует выбранные направления: минимум одно, только из справочника. */
export function normalizeSelectedDisciplines(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;]+/)
      : [];
  const result: string[] = [];
  for (const item of list) {
    const id = canonicalDisciplineId(item);
    if (id && !result.includes(id)) result.push(id);
  }
  return result.length ? result : [...DEFAULT_SELECTED_DISCIPLINES];
}

export function disciplineLabel(id: string): string {
  return DISCIPLINE_BY_ID.get(id)?.short || id;
}

export function disciplineFullLabel(id: string): string {
  return DISCIPLINE_BY_ID.get(id)?.label || id;
}

/**
 * Категории движений из `ranksData`, релевантные выбранным направлениям.
 * Порядок повторяет порядок выбранных направлений — первое движение
 * становится движением по умолчанию в «Разрядах».
 */
export function rankCategoriesForDisciplines(raw: unknown): SportCategory[] {
  const categories: SportCategory[] = [];
  const add = (category: SportCategory) => {
    if (!categories.includes(category)) categories.push(category);
  };
  for (const id of normalizeSelectedDisciplines(raw)) {
    switch (id) {
      case 'powerlifting':
        add('powerlifting');
        break;
      case 'streetlifting':
        add('streetlifting');
        break;
      case 'athletics':
        add('athletics');
        break;
      case 'swimming':
        add('swimming');
        break;
      case 'fitness':
      case 'crossfit':
        add('fitness');
        add('steps');
        break;
      case 'bodybuilding':
      case 'combat':
        add('fitness');
        break;
    }
  }
  return categories.length ? categories : ['powerlifting', 'streetlifting'];
}

export const DEFAULT_RANK_CATEGORIES: SportCategory[] =
  rankCategoriesForDisciplines(DEFAULT_SELECTED_DISCIPLINES);

/** Текстовый блок о выбранных направлениях для системных промптов ИИ. */
export function buildDisciplinesPromptBlock(raw: unknown): string {
  const selected = normalizeSelectedDisciplines(raw);
  const selectedLabels = selected
    .map((id) => DISCIPLINE_BY_ID.get(id)?.label || id)
    .join(', ');
  const focus = selected
    .map((id) => DISCIPLINE_BY_ID.get(id)?.desc)
    .filter(Boolean)
    .join('; ');
  const alternatives = AVAILABLE_DISCIPLINES.filter((discipline) => !selected.includes(discipline.id))
    .slice(0, 2)
    .map((discipline) => discipline.short)
    .join(' или ');

  return `Выбранные направления тренировок пользователя: ${selectedLabels}.
Фокус направлений: ${focus}.
Строй рекомендации, подбор упражнений, нормативы и акценты вокруг этих направлений. Если пользователь просит программу или совет, который им противоречит, или если для баланса нагрузки полезна другая направленность, кратко предложи альтернативу${alternatives ? ` (например, ${alternatives})` : ''} как вариант, а не навязывай её. Не добавляй упражнения и нормативы из невыбранных направлений без такого пояснения.`;
}
