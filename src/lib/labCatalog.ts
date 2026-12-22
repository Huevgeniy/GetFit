/**
 * Справочник исказителей и каталог тем для Лаборатории N=1.
 *
 * Модуль намеренно не импортирует labModel (только типы), чтобы labModel мог
 * использовать нормализацию исказителей без циклических зависимостей.
 * В каталоге тем нет выдуманных процентов, ссылок и обещаний: только
 * честные формулировки, что стоит измерить и насколько тема изучена в общем.
 */
import type { ExperimentDesign, ExperimentMetricValueType } from '../types';
import { protocolGuidanceForIdea } from './labGuide';

export type LabConfounderGroup = 'state' | 'health' | 'nutrition' | 'lifestyle' | 'other';

export const LAB_CONFOUNDER_GROUPS: Record<LabConfounderGroup, string> = {
  state: 'Состояние и восстановление',
  health: 'Здоровье',
  nutrition: 'Питание и вода',
  lifestyle: 'Режим и контекст',
  other: 'Другое',
};

export interface LabConfounder {
  id: string;
  label: string;
  shortLabel: string;
  group: LabConfounderGroup;
  groupLabel: string;
  /** Короткая подсказка, что именно отмечать. */
  hint: string;
  /** Ключевые слова для детерминированного подбора по тексту заметки. */
  keywords: string[];
}

const confounder = (
  id: string,
  label: string,
  shortLabel: string,
  group: LabConfounderGroup,
  hint: string,
  keywords: string[],
): LabConfounder => ({
  id,
  label,
  shortLabel,
  group,
  groupLabel: LAB_CONFOUNDER_GROUPS[group],
  hint,
  keywords,
});

export const LAB_CONFOUNDERS: LabConfounder[] = [
  confounder(
    'stress',
    'Сильный стресс',
    'стресс',
    'state',
    'Эмоциональная нагрузка, переживания или нервный день.',
    ['стресс', 'нервы', 'нервничал', 'тревога', 'переживал', 'переживаю', 'напряжение'],
  ),
  confounder(
    'poor_sleep',
    'Недосып',
    'недосып',
    'state',
    'Ночь спал хуже обычного или заметно меньше привычного.',
    ['недосып', 'не выспался', 'не выспалась', 'мало спал', 'плохо спал', 'плохо спала', 'бессонница', 'не спал ночь'],
  ),
  confounder(
    'cold',
    'Простуда или болезнь',
    'простуда',
    'health',
    'Симптомы простуды, температура или общее недомогание.',
    ['простуда', 'простыл', 'простыла', 'болею', 'заболел', 'заболела', 'орви', 'грипп', 'кашель', 'насморк', 'температура', 'болит горло'],
  ),
  confounder(
    'injury_pain',
    'Травма или боль',
    'травма/боль',
    'health',
    'Боль, растяжение, ушиб или другая травма, мешающая обычному режиму.',
    ['травма', 'травмировал', 'травмировала', 'растяжение', 'ушиб', 'боль', 'болит', 'боли', 'болеть', 'прострел'],
  ),
  confounder(
    'undereating',
    'Недоедание или пропуск еды',
    'недоедание',
    'nutrition',
    'Пропущенный приём пищи или день с заметно меньшей калорийностью.',
    ['недоедание', 'недоедал', 'не поел', 'не поела', 'пропустил еду', 'пропустила еду', 'голодал', 'голодала', 'мало ел', 'мало ела'],
  ),
  confounder(
    'dehydration',
    'Мало воды',
    'мало воды',
    'nutrition',
    'Пил заметно меньше обычного или был день без нормального питья.',
    ['мало воды', 'мало пил', 'мало пила', 'обезвоживание', 'не пил воду', 'не пила воду'],
  ),
  confounder(
    'alcohol',
    'Алкоголь',
    'алкоголь',
    'lifestyle',
    'Алкоголь вечером или накануне, включая похмелье.',
    ['алкоголь', 'выпил', 'выпила', 'пиво', 'вино', 'водка', 'похмелье', 'бокал'],
  ),
  confounder(
    'schedule_change',
    'Смена графика',
    'график',
    'lifestyle',
    'Сбитый режим, ночная смена, перелёт или смена часового пояса.',
    ['смена графика', 'сбил режим', 'сбила режим', 'ночная смена', 'ночная', 'перелет', 'перелёт', 'часовой пояс', 'режим сбит'],
  ),
  confounder(
    'travel',
    'Поездка или дорога',
    'поездка',
    'lifestyle',
    'Командировка, отпуск, долгая дорога или смена обстановки.',
    ['поездка', 'поехал', 'поехала', 'командировка', 'отпуск', 'дорога', 'в дороге'],
  ),
  confounder(
    'unplanned_supplement',
    'Незапланированная добавка',
    'добавка',
    'nutrition',
    'Принял добавку или витамин, которых не было в протоколе.',
    ['незапланированная добавка', 'принял добавку', 'приняла добавку', 'витамин', 'мелатонин', 'коллаген', 'незапланированный препарат'],
  ),
  confounder(
    'unplanned_procedure',
    'Незапланированная процедура',
    'процедура',
    'other',
    'Массаж, баня, физио или другая процедура вне протокола.',
    ['процедура', 'массаж', 'баня', 'сауна', 'хамам', 'физио', 'крио', 'иглоукалывание'],
  ),
  confounder(
    'medication',
    'Лекарства',
    'лекарства',
    'health',
    'Приём лекарств или обезболивающих, не входящих в обычный режим.',
    ['лекарство', 'лекарства', 'таблетк', 'антибиотик', 'обезболивающее', 'препарат'],
  ),
  confounder(
    'overtraining',
    'Перегруз или тяжёлая тренировка',
    'перегруз',
    'state',
    'Необычно тяжёлая нагрузка или сильная усталость после тренировки.',
    ['перегруз', 'перетренировался', 'перетренировалась', 'тяжелая тренировка', 'тяжёлая тренировка', 'сильная усталость', 'утомление'],
  ),
  confounder(
    'late_caffeine',
    'Кофеин вечером',
    'кофеин',
    'lifestyle',
    'Кофе, чай или энергетик ближе к вечеру.',
    ['кофеин', 'кофе вечером', 'энергетик', 'чай вечером'],
  ),
  confounder(
    'weather',
    'Погода или жара',
    'погода',
    'other',
    'Жара, духота, резкое похолодание или другой погодный фактор.',
    ['погода', 'жара', 'духота', 'холод', 'похолодание', 'магнитная буря'],
  ),
  confounder(
    'other',
    'Другое',
    'другое',
    'other',
    'Любой другой заметный фактор — опишите его в заметке.',
    ['другое', 'иное', 'другой фактор'],
  ),
];

const CONFOUNDER_BY_ID = new Map(LAB_CONFOUNDERS.map((item) => [item.id, item]));

export function isKnownConfounderId(id: unknown): boolean {
  return typeof id === 'string' && CONFOUNDER_BY_ID.has(id.trim().toLowerCase());
}

export function getLabConfounder(id: unknown): LabConfounder | undefined {
  if (typeof id !== 'string') return undefined;
  return CONFOUNDER_BY_ID.get(id.trim().toLowerCase());
}

/**
 * Оставляет только известные id исказителей: строчные, без дублей, до 12.
 * Принимает массив или строку с разделителями.
 */
export function normalizeConfounders(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[;,|]/)
      : [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (result.length >= 12) break;
    if (typeof item !== 'string') continue;
    const id = item.trim().toLowerCase();
    if (!id || seen.has(id) || !CONFOUNDER_BY_ID.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

export function confounderLabel(id: unknown, fallback = ''): string {
  return getLabConfounder(id)?.label || fallback || String(id ?? '');
}

const normalizeSearchText = (value: unknown): string =>
  String(value ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function keywordMatches(text: string, keyword: string): boolean {
  const clean = normalizeSearchText(keyword);
  if (!clean) return false;
  if (clean.includes('*')) {
    const stem = clean.replace(/\*/g, '');
    if (!stem) return false;
    const re = new RegExp(`(?:^|[^а-яa-z])${escapeRegExp(stem)}[а-яa-z]*`, 'i');
    return re.test(text);
  }
  const re = new RegExp(`(?:^|[^а-яa-z])${escapeRegExp(clean)}(?=$|[^а-яa-z])`, 'i');
  return re.test(text);
}

/** Детерминированно подбирает исказителей, упомянутых в тексте заметки. */
export function findConfoundersInText(text: unknown, limit = 6): LabConfounder[] {
  const haystack = normalizeSearchText(text);
  if (!haystack) return [];
  const found: LabConfounder[] = [];
  for (const item of LAB_CONFOUNDERS) {
    if (item.id === 'other') continue;
    if (item.keywords.some((keyword) => keywordMatches(haystack, keyword))) {
      found.push(item);
      if (found.length >= Math.max(1, Math.min(12, Math.round(Number(limit) || 6)))) break;
    }
  }
  return found;
}

/* ------------------------------------------------------------------ */
/* Каталог тем «Что проверить?»                                        */
/* ------------------------------------------------------------------ */

export type LabIdeaPredictability = 'well_studied' | 'mixed' | 'individual';

export const LAB_PREDICTABILITY_LABELS: Record<LabIdeaPredictability, string> = {
  well_studied: 'Хорошо изучено в общем',
  mixed: 'Смешанные данные',
  individual: 'Очень индивидуально',
};

export const LAB_IDEA_CATEGORY_LABELS: Record<string, string> = {
  sleep: 'Сон',
  recovery: 'Восстановление',
  training: 'Тренировки',
  nutrition: 'Питание',
  supplements: 'Добавки и кофеин',
  lifestyle: 'Образ жизни',
  health: 'Самочувствие',
  cycle: 'Циклы тренировок',
};

export interface LabIdeaMetric {
  name: string;
  unit: string;
  valueType: ExperimentMetricValueType;
  type: string;
  /** Валидный id источника приложения (sleep.duration, steps.count…). */
  sourceId?: string;
  /** Упражнение для источников exercise.*. */
  exercise?: string;
  targetValue?: number | string;
  lowerBetter?: boolean;
}

export interface LabResearchIdea {
  id: string;
  title: string;
  category: string;
  summary: string;
  /** Зачем это может быть интересно именно в личном наблюдении. */
  why: string;
  /** Что реально измерять, чтобы не подменять данные ощущениями. */
  whatToMeasure: string;
  predictability: LabIdeaPredictability;
  predictabilityLabel: string;
  suggestedOutcome: LabIdeaMetric;
  suggestedFactors: LabIdeaMetric[];
  suggestedDesign: ExperimentDesign;
  durationDays: number;
  baselineDays?: number;
  keywords: string[];
  /** Профиль сроков из labGuide (для подсказок в мастере и карточках). */
  protocolProfileId?: string;
  /** Почему рекомендуется такой срок — честно и без выдуманных цифр. */
  durationWhy?: string;
  minDurationDays?: number;
  maxDurationDays?: number;
}

export const LAB_IDEAS_NOTE =
  'Общие данные не гарантируют ваш результат: это идея для личного наблюдения N=1, а не обещание эффекта.';

const idea = (
  id: string,
  title: string,
  category: string,
  predictability: LabIdeaPredictability,
  summary: string,
  why: string,
  whatToMeasure: string,
  suggestedOutcome: LabIdeaMetric,
  suggestedFactors: LabIdeaMetric[],
  suggestedDesign: ExperimentDesign,
  durationDays: number,
  keywords: string[],
  baselineDays?: number,
): LabResearchIdea => {
  const profile = protocolGuidanceForIdea(id);
  return {
    id,
    title,
    category,
    summary,
    why,
    whatToMeasure,
    predictability,
    predictabilityLabel: LAB_PREDICTABILITY_LABELS[predictability],
    suggestedOutcome,
    suggestedFactors,
    suggestedDesign,
    durationDays,
    ...(baselineDays !== undefined ? { baselineDays } : {}),
    keywords,
    ...(profile
      ? {
          protocolProfileId: profile.id,
          durationWhy: profile.why,
          minDurationDays: profile.minDays,
          maxDurationDays: profile.maxDays,
        }
      : {}),
  };
};

export const LAB_RESEARCH_IDEAS: LabResearchIdea[] = [
  idea(
    'idea_sauna_sleep',
    'Сауна или хамам → сон и восстановление',
    'recovery',
    'mixed',
    'Проверить, как банные процедуры соотносятся с качеством сна и субъективным восстановлением на следующий день.',
    'Тема популярна среди тренирующихся, но эффект зависит от температуры, времени и вашего обычного режима.',
    'Качество сна по шкале и самочувствие утром; отдельно отмечайте сауну или хамам, воду и поздний кофеин.',
    { name: 'Качество сна', unit: 'баллы (1–10)', valueType: 'scale', type: 'sleep', sourceId: 'sleep.quality' },
    [
      { name: 'Сауна или хамам', unit: 'да/нет', valueType: 'boolean', type: 'recovery' },
      { name: 'Вода', unit: 'л', valueType: 'number', type: 'hydration', sourceId: 'nutrition.water' },
    ],
    'continuous',
    28,
    ['сауна', 'хамам', 'баня', 'восстановление', 'сон', 'тепло', 'термотерапия'],
  ),
  idea(
    'idea_sleep_strength',
    'Сон 7,5+ ч → сила в базовом упражнении',
    'sleep',
    'well_studied',
    'Сопоставить длительность сна с расчётным 1ПМ или рабочим весом в базовом упражнении.',
    'Сон — один из самых понятных факторов восстановления, но на силу влияют и тренировочная нагрузка, и питание.',
    'Сон по часам из приложения и результат упражнения в тренировках; фиксируйте тяжёлые тренировки и недосып.',
    { name: 'Жим лёжа · 1ПМ', unit: 'кг', valueType: 'number', type: 'performance', sourceId: 'exercise.one_rep_max', exercise: 'Жим лёжа' },
    [
      { name: 'Сон', unit: 'ч', valueType: 'number', type: 'sleep', sourceId: 'sleep.duration' },
      { name: 'Самочувствие', unit: 'баллы (1–10)', valueType: 'scale', type: 'mental' },
    ],
    'continuous',
    28,
    ['сон', 'сила', 'жим', 'присед', '1пм', 'восстановление', 'высыпаться'],
  ),
  idea(
    'idea_creatine_volume',
    'Креатин 5 г → объём тренировок',
    'supplements',
    'well_studied',
    'Проверить, как ежедневный приём креатина соотносится с тоннажом и числом подходов на тренировках.',
    'Добавка широко обсуждается в контексте силовых тренировок, но важны регулярность приёма и ваш тренировочный план.',
    'Креатин отмечайте каждый день, а результат берите из тоннажа тренировки; следите за водой и сном.',
    { name: 'Тоннаж за тренировку', unit: 'кг', valueType: 'number', type: 'volume', sourceId: 'workout.tonnage' },
    [
      { name: 'Креатин 5 г', unit: 'да/нет', valueType: 'boolean', type: 'supplement' },
      { name: 'Сон', unit: 'ч', valueType: 'number', type: 'sleep', sourceId: 'sleep.duration' },
    ],
    'ab',
    42,
    ['креатин', 'добавки', 'объём', 'тоннаж', 'сила', 'мышцы'],
    7,
  ),
  idea(
    'idea_protein_sleep',
    'Белок 1,8 г/кг → качество сна',
    'nutrition',
    'mixed',
    'Посмотреть, меняется ли субъективное качество сна в дни, когда белок ближе к выбранной цели.',
    'Связь питания и сна обсуждается, но сильно зависит от общего рациона, времени приёмов пищи и режима.',
    'Белок из дневника питания и оценку сна; дополнительно отмечайте поздние приёмы пищи и алкоголь.',
    { name: 'Качество сна', unit: 'баллы (1–10)', valueType: 'scale', type: 'sleep', sourceId: 'sleep.quality' },
    [
      { name: 'Белок', unit: 'г', valueType: 'number', type: 'nutrition', sourceId: 'nutrition.protein' },
      { name: 'Калории', unit: 'ккал', valueType: 'number', type: 'nutrition', sourceId: 'nutrition.calories' },
    ],
    'aba',
    28,
    ['белок', 'протеин', 'питание', 'сон', 'рацион', 'еда'],
    7,
  ),
  idea(
    'idea_water_steps',
    'Вода 2,5 л → шаги за день',
    'nutrition',
    'mixed',
    'Проверить, растёт ли дневная активность в дни с достаточным количеством воды.',
    'Питьевой режим легко отслеживать, но шаги зависят от графика, погоды и тренировок — это стоит учитывать.',
    'Воду из дневника питания и шаги из приложения; помечайте жару, поездки и тяжёлые тренировки.',
    { name: 'Шаги за день', unit: 'шагов', valueType: 'number', type: 'physical', sourceId: 'steps.count' },
    [
      { name: 'Вода', unit: 'л', valueType: 'number', type: 'hydration', sourceId: 'nutrition.water' },
      { name: 'Тренировка', unit: 'да/нет', valueType: 'boolean', type: 'training', sourceId: 'workout.count' },
    ],
    'continuous',
    21,
    ['вода', 'питьевой режим', 'шаги', 'активность', 'ходьба', 'прогулка'],
  ),
  idea(
    'idea_caffeine_lift',
    'Кофеин перед тренировкой → сила',
    'supplements',
    'mixed',
    'Сравнить результат базового упражнения в дни с кофеином перед тренировкой и без него.',
    'Кофеин часто используют для бодрости, но отклик очень индивидуален, а вечерний кофеин может портить сон.',
    'Отмечайте кофеин до тренировки и время приёма, результат берите из 1ПМ или рабочего веса; фиксируйте сон.',
    { name: 'Жим лёжа · 1ПМ', unit: 'кг', valueType: 'number', type: 'performance', sourceId: 'exercise.one_rep_max', exercise: 'Жим лёжа' },
    [
      { name: 'Кофеин перед тренировкой', unit: 'да/нет', valueType: 'boolean', type: 'supplement' },
      { name: 'Сон', unit: 'ч', valueType: 'number', type: 'sleep', sourceId: 'sleep.duration' },
    ],
    'continuous',
    21,
    ['кофеин', 'кофе', 'энергетик', 'бодрость', 'сила', 'тренировка'],
  ),
  idea(
    'idea_alcohol_sleep',
    'Алкоголь вечером → качество сна',
    'lifestyle',
    'well_studied',
    'Сопоставить вечерний алкоголь с качеством сна и утренним самочувствием.',
    'Влияние алкоголя на сон часто обсуждается, но важны доза, время и ваш обычный режим.',
    'Качество сна и самочувствие утром, отметку алкоголя вечером; не меняйте сразу другие привычки.',
    { name: 'Качество сна', unit: 'баллы (1–10)', valueType: 'scale', type: 'sleep', sourceId: 'sleep.quality' },
    [
      { name: 'Алкоголь вечером', unit: 'да/нет', valueType: 'boolean', type: 'lifestyle' },
      { name: 'Самочувствие утром', unit: 'баллы (1–10)', valueType: 'scale', type: 'mental' },
    ],
    'continuous',
    28,
    ['алкоголь', 'пиво', 'вино', 'сон', 'похмелье', 'вечер'],
  ),
  idea(
    'idea_stress_sleep',
    'Вечер без экранов → сон и стресс',
    'sleep',
    'individual',
    'Проверить, как отказ от экранов за час до сна связан с засыпанием и утренним настроением.',
    'Реакция на вечерние привычки очень индивидуальна; важнее ваши реальные оценки, чем общие ожидания.',
    'Оценку сна и стресса, отметку «без экранов»; отдельно фиксируйте недосып и поздний кофеин.',
    { name: 'Качество сна', unit: 'баллы (1–10)', valueType: 'scale', type: 'sleep', sourceId: 'sleep.quality' },
    [
      { name: 'Без экранов за час до сна', unit: 'да/нет', valueType: 'boolean', type: 'lifestyle' },
      { name: 'Уровень стресса', unit: 'баллы (1–10)', valueType: 'scale', type: 'mental', lowerBetter: true },
    ],
    'aba',
    28,
    ['экран', 'телефон', 'стресс', 'сон', 'засыпание', 'вечер', 'привычка'],
    7,
  ),
  idea(
    'idea_walk_soreness',
    'Прогулка 20+ минут → крепатура и восстановление',
    'recovery',
    'mixed',
    'Посмотреть, как спокойная прогулка в день отдыха связана с ощущением крепатуры и восстановления.',
    'Лёгкая активность часто упоминается для восстановления, но ощущения субъективны и зависят от нагрузки.',
    'Оценку крепатуры и восстановления, отметку прогулки; учитывайте тяжесть тренировок и сон.',
    { name: 'Крепатура', unit: 'баллы (1–10)', valueType: 'scale', type: 'recovery', lowerBetter: true },
    [
      { name: 'Прогулка 20+ минут', unit: 'да/нет', valueType: 'boolean', type: 'recovery' },
      { name: 'Шаги за день', unit: 'шагов', valueType: 'number', type: 'physical', sourceId: 'steps.count' },
    ],
    'continuous',
    21,
    ['прогулка', 'ходьба', 'крепатура', 'боль', 'восстановление', 'лёгкая активность', 'отдых'],
  ),
  idea(
    'idea_mobility_pain',
    'Растяжка и мобилити → боль в спине',
    'recovery',
    'individual',
    'Проверить, меняется ли интенсивность привычной боли в спине в дни с короткой растяжкой.',
    'Боль очень индивидуальна и может зависеть от сна, нагрузки и стресса — наблюдение не заменяет врача.',
    'Интенсивность боли по шкале и минуты растяжки; отмечайте перегруз, недосып и другие факторы.',
    { name: 'Боль в спине', unit: 'баллы (1–10)', valueType: 'scale', type: 'recovery', lowerBetter: true },
    [
      { name: 'Растяжка и мобилити', unit: 'да/нет', valueType: 'boolean', type: 'recovery' },
      { name: 'Силовая тренировка', unit: 'да/нет', valueType: 'boolean', type: 'training', sourceId: 'workout.count' },
    ],
    'aba',
    28,
    ['растяжка', 'мобилити', 'гибкость', 'спина', 'боль', 'шея', 'суставы'],
    7,
  ),
  idea(
    'idea_breathing_stress',
    'Дыхательная практика → уровень стресса',
    'health',
    'mixed',
    'Проверить, как короткая дыхательная практика связана с субъективным уровнем стресса.',
    'Техники расслабления обсуждаются широко, но отклик зависит от регулярности и вашего состояния.',
    'Уровень стресса и настроение по шкале, отметку практики; фиксируйте сон и конфликтные ситуации.',
    { name: 'Уровень стресса', unit: 'баллы (1–10)', valueType: 'scale', type: 'mental', lowerBetter: true },
    [
      { name: 'Дыхательная практика', unit: 'да/нет', valueType: 'boolean', type: 'mental' },
      { name: 'Качество сна', unit: 'баллы (1–10)', valueType: 'scale', type: 'sleep', sourceId: 'sleep.quality' },
    ],
    'aba',
    28,
    ['дыхание', 'медитация', 'стресс', 'тревога', 'расслабление', 'настроение'],
    7,
  ),
  idea(
    'idea_steps_mood',
    'Шаги 8 тысяч+ → настроение',
    'lifestyle',
    'mixed',
    'Сопоставить дневную активность с настроением и энергией в течение дня.',
    'Активность связана с самочувствием, но настроение зависит и от сна, работы, общения и стресса.',
    'Настроение и энергию по шкале, шаги из приложения; отмечайте стресс, погоду и недосып.',
    { name: 'Настроение', unit: 'баллы (1–10)', valueType: 'scale', type: 'mental' },
    [
      { name: 'Шаги за день', unit: 'шагов', valueType: 'number', type: 'physical', sourceId: 'steps.count' },
      { name: 'Сон', unit: 'ч', valueType: 'number', type: 'sleep', sourceId: 'sleep.duration' },
    ],
    'continuous',
    21,
    ['шаги', 'активность', 'настроение', 'энергия', 'ходьба', 'прогулка'],
  ),
  idea(
    'idea_evening_meal_sleep',
    'Поздний тяжёлый ужин → сон',
    'nutrition',
    'mixed',
    'Проверить, как плотный приём пищи за пару часов до сна связан с качеством сна.',
    'Пищеварение и сон связаны, но эффект зависит от размера порции, времени и ваших привычек.',
    'Качество сна, отметку позднего ужина и калории; отдельно фиксируйте алкоголь и кофеин.',
    { name: 'Качество сна', unit: 'баллы (1–10)', valueType: 'scale', type: 'sleep', sourceId: 'sleep.quality' },
    [
      { name: 'Поздний тяжёлый ужин', unit: 'да/нет', valueType: 'boolean', type: 'nutrition' },
      { name: 'Калории', unit: 'ккал', valueType: 'number', type: 'nutrition', sourceId: 'nutrition.calories' },
    ],
    'continuous',
    28,
    ['ужин', 'еда', 'питание', 'сон', 'калории', 'вечер'],
  ),
  idea(
    'idea_training_cycle_progress',
    'Цикл тренировок → прогресс силы и восстановление',
    'cycle',
    'individual',
    'Запустить исследование на период тренировочного цикла: как сон, питание и самочувствие связаны с прогрессом и восстановлением.',
    'Цикл задаёт контекст: без учёта тренировочной нагрузки отдельные дни трудно сравнивать между собой.',
    'Силу в базовом упражнении, сон, белок, воду, самочувствие и крепатуру; при повторном цикле сравните попытки.',
    { name: 'Жим лёжа · 1ПМ', unit: 'кг', valueType: 'number', type: 'performance', sourceId: 'exercise.one_rep_max', exercise: 'Жим лёжа' },
    [
      { name: 'Сон', unit: 'ч', valueType: 'number', type: 'sleep', sourceId: 'sleep.duration' },
      { name: 'Белок', unit: 'г', valueType: 'number', type: 'nutrition', sourceId: 'nutrition.protein' },
      { name: 'Вода', unit: 'л', valueType: 'number', type: 'hydration', sourceId: 'nutrition.water' },
      { name: 'Самочувствие', unit: 'баллы (1–10)', valueType: 'scale', type: 'mental' },
      { name: 'Крепатура', unit: 'баллы (1–10)', valueType: 'scale', type: 'recovery', lowerBetter: true },
    ],
    'continuous',
    28,
    ['цикл', 'периодизация', 'прогресс', 'сила', 'тренировки', 'восстановление', 'нагрузка'],
  ),
];

const IDEA_BY_ID = new Map(LAB_RESEARCH_IDEAS.map((item) => [item.id, item]));

export function findLabResearchIdea(id: unknown): LabResearchIdea | undefined {
  return typeof id === 'string' ? IDEA_BY_ID.get(id) : undefined;
}

const tokenize = (text: string): string[] =>
  Array.from(new Set(text.split(/[^a-zа-я0-9]+/i).filter((token) => token.length >= 3)));

/**
 * Подбирает темы под интересы пользователя по ключевым словам и названию
 * категории. Если совпадений нет — возвращает популярные темы каталога.
 */
export function suggestIdeasByInterests(interests: string | string[], limit = 8): LabResearchIdea[] {
  const rawText = Array.isArray(interests) ? interests.join(' ') : String(interests ?? '');
  const text = normalizeSearchText(rawText);
  const max = Math.max(1, Math.min(LAB_RESEARCH_IDEAS.length, Math.round(Number(limit) || 8)));
  if (!text) return LAB_RESEARCH_IDEAS.slice(0, max);
  const tokens = tokenize(text);
  const scored = LAB_RESEARCH_IDEAS.map((item, index) => {
    const haystack = normalizeSearchText(
      [
        item.title,
        LAB_IDEA_CATEGORY_LABELS[item.category] || item.category,
        item.summary,
        item.why,
        item.whatToMeasure,
        ...item.keywords,
      ].join(' '),
    );
    let score = 0;
    const normalizedTitle = normalizeSearchText(item.title);
    if (text.length >= 3 && normalizedTitle.includes(text)) score += 8;
    for (const keyword of item.keywords) {
      const cleanKeyword = normalizeSearchText(keyword);
      if (!cleanKeyword) continue;
      if (text.includes(cleanKeyword)) score += 4;
      else if (cleanKeyword.includes(text) && text.length >= 3) score += 2;
    }
    for (const token of tokens) {
      if (haystack.includes(token)) score += 1;
    }
    return { item, index, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
  if (!scored.length) return LAB_RESEARCH_IDEAS.slice(0, max);
  return scored.slice(0, max).map((entry) => entry.item);
}
