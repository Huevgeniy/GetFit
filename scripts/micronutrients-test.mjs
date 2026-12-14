/**
 * Проверки детерминированного расчёта микронутриентов.
 * Запуск: npm run test:micros
 *
 * Что важно проверить:
 * - отсутствие данных не превращается в ноль и не даёт «дефицит»;
 * - при покрытии ниже 70% статус остаётся unknown;
 * - добавки входят в среднее, а UL проверяется по дозе в день приёма;
 * - клетчатка делится на растворимую/нерастворимую с пометкой «оценка»;
 * - рекомендации продуктов появляются только при низком поступлении.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures += 1;
};

const projectRoot = process.cwd();
const outDir = path.join(projectRoot, '.tmp-micronutrients');
fs.rmSync(outDir, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [
    path.join(projectRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
    '--outDir', outDir,
    '--module', 'commonjs',
    '--target', 'es2022',
    '--moduleResolution', 'node',
    '--esModuleInterop',
    '--skipLibCheck',
    '--lib', 'es2022,dom',
    '--rootDir', 'src',
    'src/lib/micronutrients.ts',
  ],
  { stdio: 'inherit' },
);
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }), 'utf-8');

const require_ = createRequire(import.meta.url);
const micros = require_(path.join(outDir, 'lib', 'micronutrients.js'));
const microData = require_(path.join(outDir, 'data', 'micronutrientsData.js'));
const foodsData = require_(path.join(outDir, 'data', 'foodsData.js'));

/* ------------------------------------------------------------------ */
/* Данные для тестов                                                   */
/* ------------------------------------------------------------------ */

const now = new Date(2026, 4, 20, 12, 0, 0);
const dateKey = (offset) => {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
};

const baseUser = {
  id: 'user_test',
  name: 'Тест',
  telegramUsername: 'test',
  currentWeight: 80,
  targetWeight: 80,
  weightGoalType: 'maintain',
  dailyStepGoal: 10000,
  disciplineScore: 80,
  streakDays: 1,
  longestStreak: 1,
  selectedDisciplines: ['powerlifting'],
  age: 30,
  gender: 'male',
  heightCm: 180,
  activityLevel: 'moderate',
};

let mealSeq = 0;
const meal = (foodId, name, grams, extra = {}) => {
  mealSeq += 1;
  return {
    id: `meal_${mealSeq}`,
    foodId,
    name,
    grams,
    calories: 0,
    protein: 0,
    fat: 0,
    carbs: 0,
    fiber: 0,
    mealType: 'lunch',
    timestamp: now.toISOString(),
    ...extra,
  };
};

const record = (date, meals) => ({
  date,
  meals,
  totalCalories: 0,
  totalProtein: 0,
  totalFat: 0,
  totalCarbs: 0,
  totalFiber: 0,
  targetCalories: 2500,
  targetProtein: 150,
  targetFat: 80,
  targetCarbs: 300,
  targetFiber: 30,
  status: 'open',
});

const days = (count, builder) =>
  Array.from({ length: count }, (_, index) => {
    const date = dateKey(index);
    return record(date, builder(date, index));
  });

const fullDayMeals = () => [
  meal('food_oats', 'Овсяная каша / хлопья Геркулес (сухие)', 80),
  meal('food_milk_25', 'Молоко коровье 2.5%', 300),
  meal('food_chicken_breast', 'Куриное филе (грудка сырая)', 200),
  meal('food_broccoli', 'Брокколи свежая / паровая', 200),
  meal('food_orange', 'Апельсин', 200),
  meal('food_salmon', 'Лосось запечённый', 150),
  meal('food_bread_rye', 'Хлеб ржаной (Бородинский / Дарницкий)', 100),
  meal('food_olive_oil', 'Масло оливковое Extra Virgin', 15),
  meal('food_walnuts', 'Грецкий орех', 30),
];

const fullWeek = days(7, fullDayMeals);

const lowDayMeals = () => [
  meal('food_rice_white', 'Рис белый длиннозерный (сухой)', 300),
  meal('food_chicken_breast', 'Куриное филе (грудка сырая)', 300),
];

const lowWeek = days(7, lowDayMeals);

const rowFor = (analysis, key) => analysis.rows.find((row) => row.key === key);

/* ------------------------------------------------------------------ */
/* 1. Нормы по полу и возрасту                                         */
/* ------------------------------------------------------------------ */

const maleDefs = micros.getMicronutrientDefinitions(baseUser);
const femaleDefs = micros.getMicronutrientDefinitions({ ...baseUser, gender: 'female' });
const female55Defs = micros.getMicronutrientDefinitions({ ...baseUser, gender: 'female', age: 55 });
const def = (defs, key) => defs.find((item) => item.key === key);

check('мужчине 30 лет нужно 8 мг железа', def(maleDefs, 'iron').target === 8);
check('женщине 30 лет нужно 18 мг железа', def(femaleDefs, 'iron').target === 18);
check('женщине 55 лет нужно 8 мг железа', def(female55Defs, 'iron').target === 8);
check('женщине 55 лет нужно 1200 мг кальция', def(female55Defs, 'calcium').target === 1200);
check('мужчине 30 лет нужно 400 мг магния', def(maleDefs, 'magnesium').target === 400);
check('женщине 30 лет нужно 310 мг магния', def(femaleDefs, 'magnesium').target === 310);
check(
  'мужчине 35 лет нужно 420 мг магния',
  def(micros.getMicronutrientDefinitions({ ...baseUser, age: 35 }), 'magnesium').target === 420,
);
check(
  'женщине 35 лет нужно 320 мг магния',
  def(micros.getMicronutrientDefinitions({ ...baseUser, gender: 'female', age: 35 }), 'magnesium').target === 320,
);
check('витамин D имеет UL 100 мкг', def(maleDefs, 'vitaminD').upperLimit === 100);
check('натрий — ограничение сверху, а не цель', def(maleDefs, 'sodium').kind === 'limit');
check(
  'медь использует те же единицы, что и данные (мг)',
  def(maleDefs, 'copper').unit === 'мг' && def(maleDefs, 'copper').target === 0.9,
  `${def(maleDefs, 'copper').unit} / ${def(maleDefs, 'copper').target}`,
);
check('EPA+DHA — цель 250 мг', def(maleDefs, 'omega3EpaDha').target === 250);
check(
  'калий относится к минералам, а не к отдельной группе электролитов',
  def(maleDefs, 'potassium').group === 'mineral',
  def(maleDefs, 'potassium').group,
);
check(
  'натрий относится к минералам',
  def(maleDefs, 'sodium').group === 'mineral',
  def(maleDefs, 'sodium').group,
);
check(
  'отдельной группы «электролиты» больше нет',
  maleDefs.every((item) => item.group !== 'electrolyte'),
);

/* ------------------------------------------------------------------ */
/* 2. Пустой дневник: данных нет, а не нули                            */
/* ------------------------------------------------------------------ */

const empty = micros.analyzeMicronutrients([], baseUser, { periodDays: 7, now });
check('пустой дневник: нет дней с едой', empty.daysWithFood === 0);
check('пустой дневник: покрытие по дням 0', empty.dayCoverage === 0);
check('пустой дневник: данные недостаточны', empty.dataInsufficient === true);
check('пустой дневник: все средние null, а не 0', empty.rows.every((row) => row.average === null));
check('пустой дневник: все статусы unknown', empty.rows.every((row) => row.status === 'unknown'));
check('пустой дневник: клетчатка null', empty.fiber.averageTotal === null && empty.fiber.status === 'unknown');
check(
  'пустой дневник: сводка не делает вывод о дефиците',
  empty.summary.includes('вывод о дефиците не делаем'),
  empty.summary,
);

/* ------------------------------------------------------------------ */
/* 3. Неизвестный продукт: отсутствие данных не ноль                   */
/* ------------------------------------------------------------------ */

const unknownWeek = days(7, () => [
  meal('food_custom_unknown', 'Домашний суп без рецепта', 400),
]);
const unknown = micros.analyzeMicronutrients(unknownWeek, baseUser, { periodDays: 7, now });
check('неизвестный продукт: дни учтены', unknown.daysWithFood === 7);
check('неизвестный продукт: покрытие по массе 0', unknown.massCoverage === 0);
check(
  'неизвестный продукт: витамин C остаётся null, а не 0',
  rowFor(unknown, 'vitaminC').average === null,
);
check(
  'неизвестный продукт: статус unknown, а не risk_low',
  rowFor(unknown, 'vitaminC').status === 'unknown',
  rowFor(unknown, 'vitaminC').status,
);
check('неизвестный продукт: клетчатка unknown, а не дефицит', unknown.fiber.status === 'unknown');

/* ------------------------------------------------------------------ */
/* 4. Мало дней: покрытие <70% блокирует вывод о дефиците               */
/* ------------------------------------------------------------------ */

const sparse = micros.analyzeMicronutrients(
  [record(dateKey(0), [meal('food_rice_white', 'Рис белый длиннозерный (сухой)', 300)])],
  baseUser,
  { periodDays: 7, now },
);
check('один день из семи: покрытие по дням <70%', sparse.dayCoverage < 0.7);
check('один день из семи: витамин C unknown', rowFor(sparse, 'vitaminC').status === 'unknown');
check('один день из семи: клетчатка unknown', sparse.fiber.status === 'unknown');
check(
  'один день из семи: сводка предупреждает о нехватке данных',
  sparse.summary.includes('вывод о дефиците не делаем'),
  sparse.summary,
);

/* ------------------------------------------------------------------ */
/* 5. Достаточные данные и низкое поступление                         */
/* ------------------------------------------------------------------ */

const low = micros.analyzeMicronutrients(lowWeek, baseUser, { periodDays: 7, now });
check('низкий рацион: данные достаточны', low.dataInsufficient === false);
check('низкий рацион: покрытие по массе 100%', Math.abs(low.massCoverage - 1) < 0.0001);
check(
  'низкий рацион: витамин C получает статус низкого поступления',
  rowFor(low, 'vitaminC').status === 'risk_low',
  rowFor(low, 'vitaminC').status,
);
check(
  'низкий рацион: рекомендации по витамину C не пустые',
  rowFor(low, 'vitaminC').sources.length > 0,
  JSON.stringify(rowFor(low, 'vitaminC').sources.map((source) => source.name)),
);
check(
  'низкий рацион: рекомендован продукт-источник витамина C',
  rowFor(low, 'vitaminC').sources.some((source) => source.name.includes('Брокколи')),
);
check('низкий рацион: клетчатка ниже ориентира', low.fiber.status === 'risk_low');
check(
  'низкий рацион: растворимая + нерастворимая = общая',
  Math.abs(low.fiber.averageTotal - (low.fiber.averageSoluble + low.fiber.averageInsoluble)) < 0.01,
);
check('низкий рацион: деление клетчатки помечено как оценка', low.fiber.estimatedSplit === true);
check(
  'низкий рацион: сводка перечисляет витамин C',
  low.summary.includes('Витамин C'),
  low.summary,
);
check(
  'низкий рацион: нет ложного превышения UL из еды',
  low.rows.every((row) => row.status !== 'high'),
  JSON.stringify(low.rows.filter((row) => row.status === 'high').map((row) => row.label)),
);

/* ------------------------------------------------------------------ */
/* 6. Достаточный рацион: EPA+DHA без рыбы — известный ноль            */
/* ------------------------------------------------------------------ */

const noFish = micros.analyzeMicronutrients(
  days(7, () => [
    meal('food_oats', 'Овсяная каша / хлопья Геркулес (сухие)', 80),
    meal('food_chicken_breast', 'Куриное филе (грудка сырая)', 200),
    meal('food_rice_white', 'Рис белый длиннозерный (сухой)', 200),
    meal('food_broccoli', 'Брокколи свежая / паровая', 200),
  ]),
  baseUser,
  { periodDays: 7, now },
);
check(
  'EPA+DHA без рыбы: среднее 0, а не null',
  rowFor(noFish, 'omega3EpaDha').average === 0,
  rowFor(noFish, 'omega3EpaDha').average,
);
check(
  'EPA+DHA без рыбы: низкое поступление, а не unknown',
  rowFor(noFish, 'omega3EpaDha').status === 'risk_low',
  rowFor(noFish, 'omega3EpaDha').status,
);
check(
  'EPA+DHA без рыбы: рекомендации указывают на рыбу',
  rowFor(noFish, 'omega3EpaDha').sources.some((source) => source.name.includes('Лосось')),
  JSON.stringify(rowFor(noFish, 'omega3EpaDha').sources.map((source) => source.name)),
);

const full = micros.analyzeMicronutrients(fullWeek, baseUser, { periodDays: 7, now });
check('полный рацион: данные достаточны', full.dataInsufficient === false);
check(
  'полный рацион: EPA+DHA из рыбы считается',
  rowFor(full, 'omega3EpaDha').average > 2500,
  rowFor(full, 'omega3EpaDha').average,
);
check(
  'полный рацион: все нутриенты имеют числовое среднее',
  full.rows.every((row) => row.average !== null),
);

/* ------------------------------------------------------------------ */
/* 6a. Фактический вклад продуктов в нутриенты                         */
/* ------------------------------------------------------------------ */

const vitaminCSources = rowFor(full, 'vitaminC').intakeSources;
check(
  'витамин C: вклад разложен по продуктам из дневника',
  vitaminCSources.length > 0,
  JSON.stringify(vitaminCSources.map((source) => source.name)),
);
const orangeSource = vitaminCSources.find((source) => source.name.includes('Апельсин'));
check(
  'витамин C: апельсин указан с граммами и количеством',
  Boolean(orangeSource) && orangeSource.grams > 0 && orangeSource.amount > 0,
  JSON.stringify(orangeSource),
);
check(
  'витамин C: источник встречается все 7 дней',
  orangeSource?.days === 7,
  String(orangeSource?.days),
);
check(
  'витамин C: у источника есть процент от нормы в день',
  typeof orangeSource?.percentOfTarget === 'number' && orangeSource.percentOfTarget > 0,
);
check(
  'витамин C: доли источников складываются в 100%',
  Math.abs(vitaminCSources.reduce((sum, source) => sum + source.share, 0) - 1) < 0.01,
  vitaminCSources.reduce((sum, source) => sum + source.share, 0),
);
check(
  'источники отсортированы по вкладу',
  vitaminCSources.every(
    (source, index) => index === 0 || vitaminCSources[index - 1].amount >= source.amount,
  ),
);
check(
  'калий раскладывается по продуктам',
  rowFor(full, 'potassium').intakeSources.length > 0,
);
check(
  'натрий остаётся ограничением, но показывает фактический вклад',
  rowFor(full, 'sodium').kind === 'limit' && rowFor(full, 'sodium').intakeSources.length > 0,
);
check(
  'клетчатка раскладывается по продуктам',
  full.fiber.intakeSources.some((source) => source.name.includes('Овсяная')),
  JSON.stringify(full.fiber.intakeSources.map((source) => source.name)),
);
check(
  'неизвестный продукт не даёт выдуманных источников',
  unknown.rows.every((row) => row.intakeSources.length === 0),
);

const monthRecords = days(28, fullDayMeals);
const week7 = micros.analyzeMicronutrients(monthRecords, baseUser, { periodDays: 7, now });
const week14 = micros.analyzeMicronutrients(monthRecords, baseUser, { periodDays: 14, now });
const week28 = micros.analyzeMicronutrients(monthRecords, baseUser, { periodDays: 28, now });
check('период 7 дней берёт ровно 7 записей', week7.daysWithFood === 7, week7.daysWithFood);
check('период 14 дней берёт ровно 14 записей', week14.daysWithFood === 14, week14.daysWithFood);
check('период 28 дней берёт ровно 28 записей', week28.daysWithFood === 28, week28.daysWithFood);
check(
  'старые записи за пределами периода не учитываются',
  micros.analyzeMicronutrients(monthRecords, baseUser, { periodDays: 7, now }).weighedGrams <
    micros.analyzeMicronutrients(monthRecords, baseUser, { periodDays: 28, now }).weighedGrams,
);

/* ------------------------------------------------------------------ */
/* 7. Добавки: среднее и UL по дозе в день приёма                      */
/* ------------------------------------------------------------------ */

const supplementedUser = {
  ...baseUser,
  micronutrientSupplements: [
    { id: 'supp_d', nutrient: 'vitaminD', amount: 200, daysPerWeek: 2, label: 'Витамин D' },
    { id: 'supp_mg', nutrient: 'magnesium', amount: 400, daysPerWeek: 7 },
  ],
};
const supplemented = micros.analyzeMicronutrients(lowWeek, supplementedUser, { periodDays: 7, now });
const vitaminDRow = rowFor(supplemented, 'vitaminD');
const magnesiumRow = rowFor(supplemented, 'magnesium');
check(
  'добавка витамина D входит в среднее с учётом дней приёма',
  Math.abs(vitaminDRow.supplementDaily - (200 * 2) / 7) < 0.01,
  vitaminDRow.supplementDaily,
);
check(
  'добавка витамина D: пиковая доза 200 мкг',
  vitaminDRow.supplementPeak === 200,
  vitaminDRow.supplementPeak,
);
check(
  'витамин D выше UL: статус high, хотя среднее ниже UL',
  vitaminDRow.status === 'high' &&
    vitaminDRow.supplementDaily < 100 &&
    vitaminDRow.supplementPeak > 100,
  `${vitaminDRow.status}, среднее ${vitaminDRow.supplementDaily}`,
);
check(
  'витамин D выше UL: есть предупреждение',
  supplemented.supplementWarnings.some((warning) => warning.includes('Витамин D')),
  JSON.stringify(supplemented.supplementWarnings),
);
check(
  'магний 400 мг выше UL для добавок: статус high',
  magnesiumRow.status === 'high',
  magnesiumRow.status,
);
check(
  'магний 400 мг: предупреждение содержит дозу',
  supplemented.supplementWarnings.some((warning) => warning.includes('Магний') && warning.includes('400')),
  JSON.stringify(supplemented.supplementWarnings),
);
check(
  'добавка не превышающая UL не даёт high',
  (() => {
    const safeUser = {
      ...baseUser,
      micronutrientSupplements: [{ id: 'safe_d', nutrient: 'vitaminD', amount: 25, daysPerWeek: 7 }],
    };
    const safe = micros.analyzeMicronutrients(fullWeek, safeUser, { periodDays: 7, now });
    return rowFor(safe, 'vitaminD').status !== 'high' && safe.supplementWarnings.length === 0;
  })(),
);
check(
  'добавка с 0 дней в неделю не учитывается',
  (() => {
    const zeroUser = {
      ...baseUser,
      micronutrientSupplements: [{ id: 'zero_d', nutrient: 'vitaminD', amount: 500, daysPerWeek: 0 }],
    };
    const zero = micros.analyzeMicronutrients(fullWeek, zeroUser, { periodDays: 7, now });
    return rowFor(zero, 'vitaminD').supplementPeak === 0 && zero.supplementWarnings.length === 0;
  })(),
);

/* ------------------------------------------------------------------ */
/* 8. Один день с печенью не должен давать ложный «high»               */
/* ------------------------------------------------------------------ */

const oneLiverDay = micros.analyzeMicronutrients(
  [record(dateKey(0), [meal('food_beef_liver', 'Печень говяжья тушёная', 200)])],
  baseUser,
  { periodDays: 7, now },
);
check(
  'печень один день из семи: витамин A не объявляется выше UL',
  rowFor(oneLiverDay, 'vitaminA').status === 'unknown',
  rowFor(oneLiverDay, 'vitaminA').status,
);
check(
  'печень один день из семи: данные недостаточны',
  oneLiverDay.dataInsufficient === true,
);

/* ------------------------------------------------------------------ */
/* 9. Форматирование и справочники                                     */
/* ------------------------------------------------------------------ */

check('null форматируется как прочерк с единицей', micros.formatMicronutrientAmount(null, 'мг') === '— мг');
check('ноль форматируется как 0', micros.formatMicronutrientAmount(0, 'мг') === '0 мг');
check(
  'все продукты имеют явное значение EPA+DHA',
  Object.values(microData.FOOD_MICRONUTRIENTS).every((values) => values.omega3EpaDha !== undefined),
);
check(
  'в базе есть рыба с категорией fish',
  foodsData.BASE_FOODS_DATABASE.filter((food) => food.category === 'fish').length >= 3,
);
check(
  'у всех базовых продуктов есть микропрофиль',
  (() => {
    const missing = foodsData.BASE_FOODS_DATABASE
      .map((food) => food.id)
      .filter((foodId) => !microData.FOOD_MICRONUTRIENTS[foodId]);
    return missing.length === 0;
  })(),
  JSON.stringify(
    foodsData.BASE_FOODS_DATABASE
      .map((food) => food.id)
      .filter((foodId) => !microData.FOOD_MICRONUTRIENTS[foodId]),
  ),
);
check(
  'статус risk_low подписан без медицинского диагноза',
  micros.MICRONUTRIENT_STATUS_LABELS.risk_low === 'Низкое поступление',
);

/* ------------------------------------------------------------------ */

if (failures > 0) {
  console.log(`\nПРОВАЛОВ: ${failures}`);
  process.exitCode = 1;
} else {
  console.log('\nВСЕ ПРОВЕРКИ МИКРОНУТРИЕНТОВ ПРОЙДЕНЫ');
}
