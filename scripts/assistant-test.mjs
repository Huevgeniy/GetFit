/**
 * Проверка ответов бота по данным приложения и сохранённых блюд.
 * Работает на файловом хранилище во временном каталоге.
 * Запуск: npm run test:assistant
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures += 1;
};

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'getfit-assistant-'));
process.env.DATA_DIR = dataDir;
process.env.NOTIFY_TZ_OFFSET_HOURS = '3';
delete process.env.DATABASE_URL;

const storage = await import('../server/storage.ts');
const ingest = await import('../server/bot-ingestion.ts');
const qa = await import('../server/state-context.ts');
const { sanitizeCustomFoods } = await import('../src/lib/customFoods.ts');
const { BASE_FOODS_DATABASE } = await import('../src/data/foodsData.ts');
await storage.initStorage();

const userId = 'tg:5555';
const today = ingest.localDayKey();
const yesterday = ingest.localDayKey(new Date(Date.now() - 86400000));
const monthAgo = ingest.localDayKey(new Date(Date.now() - 30 * 86400000));
const yesterdayHuman = yesterday.split('-').reverse().join('.');

/* ---------- 1. Чистка старых customFoods ---------- */
const sanitized = sanitizeCustomFoods([
  {
    id: 'food_chicken_breast',
    name: 'Куриное филе (грудка сырая)',
    category: 'meat',
    caloriesPer100g: 113,
    proteinPer100g: 23.6,
    fatPer100g: 1.9,
    carbsPer100g: 0.4,
    fiberPer100g: 0,
  },
  {
    id: 'dish_1',
    name: 'Завтрак стандартный',
    category: 'custom',
    caloriesPer100g: 120,
    proteinPer100g: 7,
    fatPer100g: 4,
    carbsPer100g: 12,
    fiberPer100g: 1.6,
    defaultGrams: 500,
  },
  {
    id: 'dish_1_dup',
    name: 'Завтрак стандартный',
    category: 'custom',
    caloriesPer100g: 120,
    proteinPer100g: 7,
    fatPer100g: 4,
    carbsPer100g: 12,
    fiberPer100g: 1.6,
  },
], BASE_FOODS_DATABASE);
check(
  'базовые продукты и дубли удалены из своих блюд',
  sanitized.length === 1 && sanitized[0].name === 'Завтрак стандартный',
  JSON.stringify(sanitized),
);

/* ---------- 2. Начальное состояние ---------- */
await storage.saveUserState(userId, {
  user: {
    id: userId,
    name: 'Тест',
    telegramUsername: '@test',
    currentWeight: 80.5,
    targetWeight: 75,
    weightGoalType: 'lose',
    dailyStepGoal: 10000,
    dailySteps: { [today]: 12400, [yesterday]: 8000 },
    disciplineScore: 90,
    streakDays: 0,
    longestStreak: 0,
    selectedDisciplines: ['powerlifting'],
    inBodyRecords: [],
    bodyProfile: {
      heightCm: 180,
      sex: 'male',
      measurements: [
        {
          id: 'bm_old',
          date: monthAgo,
          createdAt: `${monthAgo}T08:00:00.000Z`,
          weightKg: 81,
          waistCm: 84,
          chestCm: 100,
          shouldersCm: 120,
          bicepLCm: 38,
          bicepRCm: 38,
          forearmLCm: 29,
          forearmRCm: 29,
          thighLCm: 58,
          thighRCm: 58,
          calfLCm: 37,
          calfRCm: 37,
        },
        {
          id: 'bm_new',
          date: today,
          createdAt: `${today}T08:00:00.000Z`,
          weightKg: 80.5,
          waistCm: 82,
          chestCm: 103,
          shouldersCm: 125,
          bicepLCm: 39,
          bicepRCm: 39,
          forearmLCm: 30,
          forearmRCm: 30,
          thighLCm: 60,
          thighRCm: 60,
          calfLCm: 38,
          calfRCm: 38,
        },
      ],
    },
  },
  pastWorkouts: [
    {
      id: 'w1',
      title: 'Грудь',
      date: yesterday,
      startedAt: `${yesterday}T12:00:00.000Z`,
      durationMinutes: 60,
      totalTonnageKg: 900,
      status: 'completed',
      exercises: [
        {
          exerciseId: 'e_bench',
          name: 'Жим штанги лёжа',
          sets: [
            { id: 's1', setNumber: 1, weight: 100, reps: 5, timestamp: '', calculated1RM: 116.7, normalizedRepsAt100kg: 5 },
            { id: 's2', setNumber: 2, weight: 100, reps: 4, timestamp: '', calculated1RM: 113.3, normalizedRepsAt100kg: 4 },
          ],
        },
      ],
    },
  ],
  personalRecords: [
    {
      id: 'pr1',
      title: 'Жим штанги лёжа',
      category: 'strength',
      currentBest: '100 кг × 5',
      history: [],
      createdAt: `${yesterday}T12:00:00.000Z`,
      updatedAt: `${yesterday}T12:00:00.000Z`,
    },
  ],
  sleepRecords: [
    {
      id: 'sl1',
      date: today,
      bedtime: '23:30',
      wakeTime: '07:00',
      durationHours: 7.5,
      qualityScore: 8,
      feeling: 'rested',
    },
  ],
  dailyNutritionRecords: [
    {
      date: today,
      meals: [
        { id: 'm1', name: 'Овсянка', grams: 150, calories: 550, protein: 18, fat: 10, carbs: 90, fiber: 8, mealType: 'breakfast', timestamp: '' },
        { id: 'm2', name: 'Куриная грудка', grams: 200, calories: 330, protein: 62, fat: 8, carbs: 0, fiber: 0, mealType: 'lunch', timestamp: '' },
      ],
      totalCalories: 880,
      totalProtein: 80,
      totalFat: 18,
      totalCarbs: 90,
      totalFiber: 8,
      targetCalories: 2200,
      targetProtein: 160,
      targetFat: 70,
      targetCarbs: 240,
      targetFiber: 30,
      status: 'open',
    },
  ],
  penalties: [],
  marathons: [],
  customFoods: [],
});

let stored = await storage.getUserState(userId);
let state = stored.state;

/* ---------- 3. Вопросы по данным ---------- */
const answered = (question) => qa.answerDataQuestion(question, state) || '';

check('калории за сегодня', /880 ккал/.test(answered('сколько калорий я съел сегодня?')), answered('сколько калорий я съел сегодня?'));
check('белок за сегодня', /80 г из 160/.test(answered('сколько белка набрал?')), answered('сколько белка набрал?'));
check('остаток калорий', /1\s?320 ккал/.test(answered('сколько калорий осталось?')), answered('сколько калорий осталось?'));
check('шаги за сегодня', /12\s?400/.test(answered('сколько шагов сегодня?')), answered('сколько шагов сегодня?'));
check('сон', /7\.5 ч/.test(answered('сколько я спал?')), answered('сколько я спал?'));
check('вес', /80\.5 кг/.test(answered('какой у меня вес?')), answered('какой у меня вес?'));
check('последняя тренировка', /Жим штанги лёжа/.test(answered('когда была последняя тренировка?')), answered('когда была последняя тренировка?'));
check('повторы с 100 кг', /5, 4 повт/.test(answered('сколько раз я жал 100 кг?')), answered('сколько раз я жал 100 кг?'));
check('дата подхода со 100 кг', answered('когда я жал 100 кг?').includes(yesterdayHuman), answered('когда я жал 100 кг?'));
check('личный рекорд', /100 кг × 5/.test(answered('какой рекорд в жиме?')), answered('какой рекорд в жиме?'));
check('что ел сегодня', /Овсянка/.test(answered('что я ел сегодня?')), answered('что я ел сегодня?'));
check(
  'обхват талии из замеров тела',
  /Талия: 82 см, -2 см/.test(answered('какой у меня обхват талии?')),
  answered('какой у меня обхват талии?'),
);
check(
  'обхват груди и динамика',
  /Грудь: 103 см, \+3 см/.test(answered('какая у меня грудь?')),
  answered('какая у меня грудь?'),
);
check(
  'пропорции тела',
  /V-образный силуэт/.test(answered('какие у меня пропорции?')) &&
    /1\.52 : 1/.test(answered('какие у меня пропорции?')),
  answered('какие у меня пропорции?'),
);
check(
  'симметрия сторон',
  /Бицепс: Л 39 \/ П 39/.test(answered('какая у меня симметрия рук?')),
  answered('какая у меня симметрия рук?'),
);
check('количество замеров тела', /Замеров тела: 2/.test(answered('сколько у меня замеров тела?')), answered('сколько у меня замеров тела?'));
check(
  'сводка по телу',
  /Последний замер тела/.test(answered('что по телу?')) && /Талия: 82/.test(answered('что по телу?')),
  answered('что по телу?'),
);

check(
  'обычная запись еды не перехватывается как вопрос',
  qa.answerDataQuestion('съел 500 ккал, сколько осталось?', state) === null,
);
check(
  'вопрос о калориях в продукте уходит ИИ, а не в личный дневник',
  qa.answerDataQuestion('сколько калорий в банане?', state) === null &&
    qa.answerDataQuestion('сколько калорий в 100 г банана?', state) === null,
);
check(
  'вопрос о грудке не перехватывается замерами тела',
  qa.answerDataQuestion('сколько калорий в куриной грудке?', state) === null,
);
check(
  'вопрос об упражнениях на грудь не перехватывается замерами',
  qa.answerDataQuestion('какие упражнения на грудь?', state) === null,
);
check(
  'вопрос «сколько калорий у меня» остаётся личным',
  /880 ккал/.test(answered('сколько калорий у меня?')),
  answered('сколько калорий у меня?'),
);

/* ---------- 4. Сохранение блюда без ИИ ---------- */
const dishAction = ingest.parseDishSaveCommand(
  'Запомни блюдо «Завтрак стандартный»: 500 г, 600 ккал, 35 белка, 20 жиров, 60 углеводов, 8 клетчатки',
);
check(
  'блюдо разобрано без ИИ',
  dishAction?.function === 'save_dish' &&
    dishAction?.args?.grams === 500 &&
    dishAction?.args?.calories === 600 &&
    dishAction?.args?.protein === 35,
  JSON.stringify(dishAction),
);

const savedDish = await ingest.ingestBotTurn({
  userId,
  userName: 'Тест',
  text: 'Запомни блюдо «Завтрак стандартный»: 500 г, 600 ккал, 35 белка, 20 жиров, 60 углеводов, 8 клетчатки',
  actions: dishAction ? [dishAction] : [],
  wantsSave: false,
});
check('блюдо сохранено сразу', savedDish.mode === 'applied' && savedDish.notices.some((line) => line.includes('Блюдо сохранено')), JSON.stringify(savedDish.notices));

stored = await storage.getUserState(userId);
state = stored.state;
const saved = state.customFoods.find((food) => food.name.toLowerCase() === 'завтрак стандартный');
check('блюдо попало в customFoods', Boolean(saved), JSON.stringify(state.customFoods));
check(
  'БЖУ пересчитано на 100 г',
  saved?.caloriesPer100g === 120 && saved?.proteinPer100g === 7 && saved?.defaultGrams === 500,
  JSON.stringify(saved),
);

/* ---------- 5. Внесение блюда по названию ---------- */
const stagedMeal = await ingest.ingestBotTurn({
  userId,
  userName: 'Тест',
  text: 'Съел завтрак стандартный',
  actions: [{ function: 'log_daily', args: { meals: [{ name: 'Завтрак стандартный' }] } }],
  wantsSave: false,
});
check('блюдо по названию ждёт «внеси»', stagedMeal.mode === 'staged', stagedMeal.mode);

await ingest.ingestBotTurn({
  userId,
  userName: 'Тест',
  text: 'внеси',
  actions: [],
  wantsSave: true,
});
stored = await storage.getUserState(userId);
state = stored.state;
const todayRecord = state.dailyNutritionRecords.find((record) => record.date === today);
const loggedDish = todayRecord?.meals?.find((meal) => meal.name.toLowerCase() === 'завтрак стандартный');
check('блюдо записано в дневник', Boolean(loggedDish), JSON.stringify(todayRecord?.meals));
check(
  'подставилась привычная порция и БЖУ',
  loggedDish?.grams === 500 && loggedDish?.calories === 600 && loggedDish?.protein === 35,
  JSON.stringify(loggedDish),
);
check(
  'калории дня пересчитаны',
  todayRecord?.totalCalories === 1480 && todayRecord?.totalProtein === 115,
  `${todayRecord?.totalCalories}/${todayRecord?.totalProtein}`,
);

/* ---------- 6. Разбор еды с сохранённым блюдом ---------- */
const heuristic = ingest.heuristicMeals('на обед съел завтрак стандартный и банан', state.customFoods);
check(
  'сохранённое блюдо не разваливается на базовые продукты',
  heuristic.some((meal) => meal.name.toLowerCase() === 'завтрак стандартный') &&
    heuristic.some((meal) => /банан/i.test(meal.name)) &&
    !heuristic.some((meal) => /овсян|куриное филе|макароны/i.test(meal.name)),
  JSON.stringify(heuristic),
);

/* ---------- 7. Контекст для ИИ ---------- */
const context = qa.buildStateContext(state);
check('контекст содержит питание', context.nutritionToday?.calories === 1480, JSON.stringify(context.nutritionToday));
check('контекст содержит шаги', context.steps?.today === 12400, String(context.steps?.today));
check('контекст содержит сохранённые блюда', context.savedDishes?.some((food) => /завтрак/i.test(food.name)), JSON.stringify(context.savedDishes));
check('контекст содержит замеры тела', context.body?.measurements === 2, JSON.stringify(context.body));
check('контекст содержит последний обхват талии', context.body?.metrics?.waistCm?.cm === 82, JSON.stringify(context.body?.metrics));
check(
  'контекст содержит пропорции',
  context.body?.insights?.some((insight) => /V-образный/.test(insight.title)),
  JSON.stringify(context.body?.insights),
);
check(
  'контекст содержит объём по группам мышц',
  context.body?.volume30d?.[0]?.group === 'Грудь' && context.body.volume30d[0].kg === 900,
  JSON.stringify(context.body?.volume30d),
);

/* ---------- 8. Составной приём пищи ---------- */
const compositeState = {
  ...state,
  dailyNutritionRecords: state.dailyNutritionRecords.map((record) =>
    record.date === today
      ? {
          ...record,
          meals: [
            ...record.meals,
            {
              id: 'm3',
              name: 'Завтрак',
              grams: 550,
              calories: 744,
              protein: 39.8,
              fat: 31,
              carbs: 77,
              fiber: 10.6,
              mealType: 'breakfast',
              timestamp: '',
              components: [
                { name: 'Овсяная каша', grams: 100, calories: 352, protein: 12.3, fat: 6.2, carbs: 61.8, fiber: 10.6 },
                { name: 'Молоко 2.5%', grams: 300, calories: 156, protein: 8.4, fat: 7.5, carbs: 14.1, fiber: 0 },
                { name: 'Яйцо куриное', grams: 150, calories: 236, protein: 19.1, fat: 17.3, carbs: 1.1, fiber: 0 },
              ],
            },
          ],
        }
      : record,
  ),
};
const compositeAnswer = qa.answerDataQuestion('что я ел сегодня?', compositeState) || '';
check(
  'бот показывает состав составного приёма',
  compositeAnswer.includes('состав:') &&
    compositeAnswer.includes('Овсяная каша 100 г') &&
    compositeAnswer.includes('Молоко 2.5% 300 г') &&
    compositeAnswer.includes('Яйцо куриное 150 г'),
  compositeAnswer,
);
const compositeContext = qa.buildStateContext(compositeState);
const compositeContextMeal = compositeContext.nutritionToday?.meals?.find((meal) => meal.name === 'Завтрак');
check(
  'в контексте ИИ есть состав приёма',
  compositeContextMeal?.components?.length === 3,
  JSON.stringify(compositeContextMeal),
);

/* ---------- 9. Свободный дневной текст: вода, подтверждение, новый продукт ---------- */
check(
  'вода «1,5 л» распознаётся',
  ingest.parseWaterLiters('выпил 1,5 л воды') === 1.5,
  String(ingest.parseWaterLiters('выпил 1,5 л воды')),
);
check(
  'вода «500 мл» переводится в литры',
  ingest.parseWaterLiters('500 мл воды') === 0.5,
  String(ingest.parseWaterLiters('500 мл воды')),
);
check(
  'молоко не считается водой',
  ingest.parseWaterLiters('выпил 1,5 л молока') === undefined,
  String(ingest.parseWaterLiters('выпил 1,5 л молока')),
);
check(
  '«да» и «всё верно» подтверждают запись',
  ingest.isSaveConfirmation('да') &&
    ingest.isSaveConfirmation('всё верно') &&
    ingest.isSaveConfirmation('подходит') &&
    ingest.isSaveConfirmation('внеси'),
);
check(
  '«нет» и «неверно» отменяют запись',
  ingest.isCancelConfirmation('нет') &&
    ingest.isCancelConfirmation('неверно') &&
    ingest.isCancelConfirmation('отмена'),
);
check(
  'вопрос не считается подтверждением',
  !ingest.isSaveConfirmation('да?'),
);

const freeMeals = ingest.heuristicMeals('овсянка 80 г и два яйца', [], { requireHint: false });
const freeOats = freeMeals.find((meal) => /овсян/i.test(meal.name));
const freeEggs = freeMeals.find((meal) => /яйц/i.test(meal.name));
check(
  'еда без слова «съел» распознаётся с граммовкой',
  freeOats?.grams === 80 && freeEggs?.grams === 110,
  JSON.stringify(freeMeals),
);

/* ---------- 3.1. Подробный текст: продукты и приёмы пищи ---------- */
const detailedText =
  'завтрак овсянка 100г на молоке 2.5% 300мл + 4 яйца с 30гр сыра. ' +
  'потом сухари протеиновые бомбар 50г пачка, на ужин курица филе грудки 200гр ' +
  'и 100гр макарон обычных, и еще потом творог 200гр с греческим йогуртом 30 гр';
const detailedMeals = ingest.heuristicMeals(detailedText, [], { requireHint: false });
const byName = (pattern) => detailedMeals.find((meal) => pattern.test(meal.name));
const detailOats = byName(/овсян/i);
const detailMilk = byName(/молок/i);
const detailEggs = byName(/яйц/i);
const detailCheese = byName(/сыр/i);
const detailCrackers = byName(/сухар/i);
const detailChicken = byName(/филе/i);
const detailPasta = byName(/макарон/i);
const detailCottage = byName(/творог/i);
const detailYogurt = byName(/йогурт/i);
check(
  'подробный текст: найдены все продукты, лишней гречки нет',
  detailedMeals.length === 9 &&
    Boolean(detailOats && detailMilk && detailEggs && detailCheese && detailCrackers) &&
    Boolean(detailChicken && detailPasta && detailCottage && detailYogurt) &&
    !detailedMeals.some((meal) => /гречн/i.test(meal.name)),
  JSON.stringify(detailedMeals),
);
check(
  'подробный текст: граммовки взяты из сообщения',
  detailOats?.grams === 100 &&
    detailMilk?.grams === 300 &&
    detailEggs?.grams === 220 &&
    detailCheese?.grams === 30 &&
    detailCrackers?.grams === 50 &&
    detailChicken?.grams === 200 &&
    detailPasta?.grams === 100 &&
    detailCottage?.grams === 200 &&
    detailYogurt?.grams === 30,
  JSON.stringify(detailedMeals.map((meal) => [meal.name, meal.grams])),
);
check(
  'подробный текст: приёмы пищи взяты из текста',
  detailOats?.mealType === 'breakfast' &&
    detailChicken?.mealType === 'dinner' &&
    detailCottage?.mealType === 'dinner' &&
    detailYogurt?.mealType === 'dinner',
  JSON.stringify(detailedMeals.map((meal) => [meal.name, meal.mealType])),
);
check(
  'продукты показаны в порядке упоминания',
  /овсян/i.test(detailedMeals[0]?.name || '') &&
    /йогурт/i.test(detailedMeals[detailedMeals.length - 1]?.name || ''),
  JSON.stringify(detailedMeals.map((meal) => meal.name)),
);
const afterMarkerMeals = ingest.heuristicMeals('курица 200г на ужин', [], { requireHint: false });
check(
  'приём после продукта («курица на ужин») тоже распознаётся',
  afterMarkerMeals[0]?.mealType === 'dinner',
  JSON.stringify(afterMarkerMeals),
);
const wrongTypePreview = ingest.buildDailyPreview(
  [
    {
      function: 'log_daily',
      args: {
        meals: detailedMeals.map((meal) => ({
          name: meal.name,
          grams: meal.grams,
          meal_type: 'dinner',
          text_index: meal.index,
        })),
      },
    },
  ],
  { user: { id: 'preview' }, customFoods: [] },
  detailedText,
);
const wrongTypeOats = wrongTypePreview.meals.find((meal) => /овсян/i.test(meal.name));
const wrongTypeChicken = wrongTypePreview.meals.find((meal) => /филе/i.test(meal.name));
check(
  'текст важнее ошибочного приёма, который вернула модель',
  wrongTypeOats?.mealType === 'breakfast' && wrongTypeChicken?.mealType === 'dinner',
  JSON.stringify(wrongTypePreview.meals.map((meal) => [meal.name, meal.mealType])),
);
const previewCrackers = wrongTypePreview.meals.find((meal) => /сухар/i.test(meal.name));
const previewChicken = wrongTypePreview.meals.find((meal) => /филе/i.test(meal.name));
const previewYogurt = wrongTypePreview.meals.find((meal) => /йогурт/i.test(meal.name));
check(
  'новый продукт не выглядит как базовый: своё название, оценка, без foodId',
  previewCrackers?.name === 'Сухари протеиновые бомбар' &&
    previewCrackers?.source === 'estimated' &&
    !previewCrackers?.foodId &&
    previewYogurt?.source === 'estimated' &&
    !previewYogurt?.foodId,
  JSON.stringify({ previewCrackers, previewYogurt }),
);
check(
  'базовый продукт по-прежнему узнаётся и получает foodId',
  previewChicken?.source === 'base' && Boolean(previewChicken?.foodId),
  JSON.stringify(previewChicken),
);
const detailedLines = ingest.describeDailyPreview(wrongTypePreview).join('\n');
check(
  'предпросмотр подписывает приёмы пищи',
  detailedLines.includes('Завтрак ·') && detailedLines.includes('Ужин ·'),
  detailedLines,
);

const dailyUserId = 'tg:8888';
const dailyActions = [
  {
    function: 'log_daily',
    args: {
      date: today,
      sleep_hours: 7.5,
      sleep_quality: 8,
      water_liters: 2,
      steps: 9000,
      weight_kg: 81,
      meals: [
        {
          name: 'Торт наполеон',
          grams: 150,
          calories: 450,
          protein: 6,
          fat: 25,
          carbs: 50,
          meal_type: 'snack',
        },
      ],
    },
  },
];
const emptyDailyState = { user: { id: dailyUserId }, customFoods: [] };
const dailyPreview = ingest.buildDailyPreview(dailyActions, emptyDailyState, '');
const previewMeal = dailyPreview.meals.find((meal) => meal.name === 'Торт наполеон');
check(
  'черновик содержит еду, сон, воду, шаги и вес',
  dailyPreview.meals.length === 1 &&
    dailyPreview.sleep?.hours === 7.5 &&
    dailyPreview.waterLiters === 2 &&
    dailyPreview.steps === 9000 &&
    dailyPreview.weightKg === 81,
  JSON.stringify(dailyPreview),
);
check(
  'новый продукт помечен как оценка, но не сохраняется без согласия',
  previewMeal?.source === 'estimated' &&
    previewMeal?.saveToBase === false &&
    previewMeal?.calories === 450 &&
    previewMeal?.protein === 6,
  JSON.stringify(previewMeal),
);
const previewLines = ingest.describeDailyPreview(dailyPreview).join('\n');
check(
  'предпросмотр описывает еду, сон, воду, шаги и вес',
  previewLines.includes('Торт наполеон') &&
    previewLines.includes('Сон') &&
    previewLines.includes('Вода') &&
    previewLines.includes('Шаги') &&
    previewLines.includes('Вес'),
  previewLines,
);
const confirmText = ingest.pendingReply(['🍽 Торт наполеон']);
check(
  'бот предлагает «да/внеси» и «нет/отмена»',
  confirmText.includes('«да»') &&
    confirmText.includes('«внеси»') &&
    confirmText.includes('«нет»') &&
    confirmText.includes('«отмена»'),
  confirmText,
);

const stagedDaily = await ingest.ingestBotTurn({
  userId: dailyUserId,
  userName: 'Дневной тест',
  text: 'Съел торт наполеон 150 г, выпил 2 л воды, спал 7,5 ч, прошёл 9000 шагов, вес 81 кг',
  actions: dailyActions,
  wantsSave: false,
});
check(
  'дневные данные ждут подтверждения и показывают новый продукт',
  stagedDaily.mode === 'staged' &&
    stagedDaily.preview.some((line) => line.includes('Вода')) &&
    stagedDaily.preview.some((line) => line.includes('Новые продукты')) &&
    stagedDaily.preview.some((line) => line.includes('В базу не сохраняю')),
  JSON.stringify(stagedDaily.preview),
);

const confirmedDaily = await ingest.ingestBotTurn({
  userId: dailyUserId,
  userName: 'Дневной тест',
  text: 'да',
  actions: [],
  wantsSave: true,
});
check(
  'подтверждение «да» сохраняет дневные данные',
  confirmedDaily.mode === 'applied' &&
    confirmedDaily.notices.some((line) => line.includes('Вода')) &&
    confirmedDaily.notices.some((line) => line.includes('Сон')) &&
    confirmedDaily.notices.some((line) => line.includes('Шаги')) &&
    confirmedDaily.notices.some((line) => line.includes('Вес')) &&
    confirmedDaily.notices.some((line) => line.includes('Записано в питание')),
  JSON.stringify(confirmedDaily.notices),
);

const dailyStored = await storage.getUserState(dailyUserId);
const dailyState = dailyStored.state;
const dailyRecord = dailyState.dailyNutritionRecords.find((record) => record.date === today);
const learnedDish = dailyState.customFoods.find((food) => food.name === 'Торт наполеон');
const dailySleep = dailyState.sleepRecords.find((record) => record.date === today);
check('вода записана в дневной рацион', dailyRecord?.waterMl === 2000, JSON.stringify(dailyRecord?.waterMl));
check(
  'новый продукт не попал в личную базу без отдельного согласия',
  !learnedDish && (dailyState.customFoods || []).length === 0,
  JSON.stringify({ learnedDish, customFoods: dailyState.customFoods }),
);
check(
  'новый продукт записан в дневник без чужого foodId',
  dailyRecord?.meals?.some(
    (meal) => meal.name === 'Торт наполеон' && meal.calories === 450 && !meal.foodId,
  ),
  JSON.stringify(dailyRecord?.meals),
);
check(
  'сон, шаги и вес применились из того же текста',
  dailySleep?.durationHours === 7.5 &&
    dailyState.user.dailySteps?.[today] === 9000 &&
    dailyState.user.currentWeight === 81,
  JSON.stringify({
    sleep: dailySleep?.durationHours,
    steps: dailyState.user.dailySteps?.[today],
    weight: dailyState.user.currentWeight,
  }),
);
check(
  'новый продукт посчитан в дне',
  dailyRecord?.meals?.some((meal) => meal.name === 'Торт наполеон' && meal.calories === 450),
  JSON.stringify(dailyRecord?.meals),
);

console.log(failures === 0 ? '\nОТВЕТЫ И БЛЮДА РАБОТАЮТ' : `\nПРОВАЛОВ: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
