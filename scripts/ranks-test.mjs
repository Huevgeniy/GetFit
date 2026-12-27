/**
 * Unit-проверки раздела «Разряды»: каталог нормативов, автосбор результатов,
 * миграция целей, разбор свободного текста, вопросы наставника, базовый план
 * без ИИ, конвертация плана в шаблоны/цикл.
 * Запуск: node scripts/ranks-test.mjs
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
const outDir = path.join(projectRoot, '.tmp-ranks');
fs.rmSync(outDir, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [
    path.join(projectRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
    '--outDir', outDir,
    '--module', 'commonjs',
    '--target', 'es2022',
    '--moduleResolution', 'node',
    '--allowImportingTsExtensions',
    '--rewriteRelativeImportExtensions',
    '--esModuleInterop',
    '--skipLibCheck',
    '--lib', 'es2022,dom',
    '--rootDir', 'src',
    'src/data/ranksData.ts',
    'src/lib/rankResults.ts',
    'src/lib/rankText.ts',
    'src/lib/rankMentor.ts',
    'src/lib/rankWizard.ts',
    'src/lib/rankPlan.ts',
  ],
  { stdio: 'inherit' },
);
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }), 'utf-8');

const require_ = createRequire(import.meta.url);
const ranksData = require_(path.join(outDir, 'data', 'ranksData.js'));
const rankResults = require_(path.join(outDir, 'lib', 'rankResults.js'));
const rankText = require_(path.join(outDir, 'lib', 'rankText.js'));
const rankMentor = require_(path.join(outDir, 'lib', 'rankMentor.js'));
const rankWizard = require_(path.join(outDir, 'lib', 'rankWizard.js'));
const rankPlan = require_(path.join(outDir, 'lib', 'rankPlan.js'));
const cycleTemplates = require_(path.join(outDir, 'lib', 'cycleTemplates.js'));

const movement = (id) => ranksData.SPORT_MOVEMENTS.find((item) => item.id === id);

/* 1. Каталог нормативов */
const catalog = ranksData.rankCatalogSummary();
check('в каталоге не меньше 50 движений', catalog.movements >= 50, `${catalog.movements}`);
check(
  'идентификаторы движений уникальны',
  new Set(ranksData.SPORT_MOVEMENTS.map((item) => item.id)).size === ranksData.SPORT_MOVEMENTS.length,
);
check(
  'у каждого движения есть источник и пометка редакции',
  ranksData.SPORT_MOVEMENTS.every((item) => item.source && item.source.title && item.source.edition),
);
check('в каталоге 11 движений с загруженными таблицами', catalog.withStandards === 11, `${catalog.withStandards}`);
check(
  'новые версии без официальных таблиц не содержат выдуманных цифр',
  ['wrpf_bench_press_single_ply', 'wsf_pullups_multirep_10', 'strongman_bench', 'fpr_squat', 'run_400m', 'gto_stage'].every(
    (id) => {
      const item = movement(id);
      return item && ranksData.getMovementGroups(item).every((group) => (group.ranks || []).length === 0);
    },
  ),
);
check(
  'отсутствующие таблицы перечислены в сводке',
  catalog.missingTables.includes('wrpf_squat_single_ply') &&
    catalog.missingTables.includes('wsf_dips_multirep_20') &&
    catalog.missingTables.includes('fpr_bench_press_equipped'),
);

check(
  'есть версии однослойной экипировки WRPF и ФПР',
  Boolean(movement('wrpf_deadlift_single_ply')) && Boolean(movement('fpr_deadlift_equipped')),
);
check(
  'есть многоповторные версии стритлифтинга с фиксированными весами',
  [10, 15, 20, 25, 30].every(
    (weight) => movement(`wsf_pullups_multirep_${weight}`) && movement(`wsf_dips_multirep_${weight}`),
  ),
);
check(
  'есть бицепс классический, экстремальный и многоповторный',
  Boolean(movement('strongman_biceps_curl_classic')) &&
    Boolean(movement('strongman_biceps_curl_extreme')) &&
    Boolean(movement('strongman_biceps_curl_multirep')),
);
check(
  'есть отдельные стили плавания и дистанции бега',
  Boolean(movement('swim_50m_breaststroke')) &&
    Boolean(movement('swim_100m_freestyle')) &&
    Boolean(movement('run_60m')) &&
    Boolean(movement('run_1500m')),
);

/* 2. Сравнение с нормативами */
const benchComparison = ranksData.compareResultWithRanks('wrpf_bench_press', 82.5, 100, {
  gender: 'male',
  age: 25,
  weightKg: 82.5,
});
check(
  'жим 100 кг в категории до 82.5 кг даёт III взрослый разряд',
  benchComparison?.available === true &&
    benchComparison.currentRank?.title === 'III Взрослый разряд' &&
    benchComparison.groupLabel === 'До 82.5 кг',
  benchComparison?.currentRank?.title || 'нет',
);
check(
  'для жима 100 кг показан следующий разряд и остаток',
  benchComparison?.nextRank?.title === 'II Взрослый разряд' && benchComparison.remainingToNext === 10,
  `next=${benchComparison?.nextRank?.title}; остаток=${benchComparison?.remainingToNext}`,
);
const lowBench = ranksData.compareResultWithRanks('wrpf_bench_press', 82.5, 60, {
  gender: 'male',
  age: 25,
  weightKg: 82.5,
});
check('при результате ниже первого норматива разряд не присваивается', lowBench?.currentRank === null && lowBench?.nextRank?.title === '3 Юношеский');
const plySquat = ranksData.compareResultWithRanks('wrpf_squat_single_ply', 82, 150, {
  gender: 'male',
  age: 25,
  weightKg: 82,
});
check(
  'движение без таблицы честно сообщает об отсутствии нормативов',
  plySquat?.available === false && Boolean(plySquat.missingReason) && plySquat.allRanks.length === 0,
  plySquat?.missingReason?.slice(0, 60),
);
const pullupsComparison = ranksData.compareResultWithRanks('wsf_pullups', 75, 20, {
  gender: 'male',
  age: 25,
  weightKg: 75,
  addedWeightKg: 20,
});
check(
  'подтягивания с весом сравниваются в весовой категории',
  pullupsComparison?.available === true &&
    pullupsComparison.groupLabel === 'До 75 кг' &&
    pullupsComparison.currentRank?.title === '2 Юношеский',
  `${pullupsComparison?.groupLabel}; ${pullupsComparison?.currentRank?.title}`,
);
const swimComparison = ranksData.compareResultWithRanks('swim_50m', 75, 30, {
  gender: 'male',
  age: 25,
});
check(
  'плавание 50 м за 30 с даёт III взрослый разряд',
  swimComparison?.available === true && swimComparison.currentRank?.title === 'III Взрослый разряд',
  swimComparison?.currentRank?.title || 'нет',
);
const runComparison = ranksData.compareResultWithRanks('run_100m', 75, 13.2, {
  gender: 'male',
  age: 25,
});
check(
  'бег 100 м за 13.2 с даёт 1 юношеский разряд и 0.2 с до следующего',
  runComparison?.currentRank?.title === '1 Юношеский' &&
    runComparison.nextRank?.title === 'III Взрослый разряд' &&
    Math.abs(runComparison.remainingToNext - 0.2) < 0.001,
  `${runComparison?.currentRank?.title}; next=${runComparison?.nextRank?.title}; rem=${runComparison?.remainingToNext}`,
);
check(
  'группы плавания содержат нормативы',
  ranksData.getMovementGroups(movement('swim_50m')).some((group) => (group.ranks || []).length > 0),
);

/* 3. Поиск движения по тексту */
check('поиск находит жим лёжа', ranksData.findMovementByText('жим лежа 100')?.id === 'wrpf_bench_press');
check('поиск находит подтягивания с весом', ranksData.findMovementByText('подтягивания с весом +20 кг')?.id === 'wsf_pullups');
check('поиск находит бег 100 метров', ranksData.findMovementByText('бег 100 метров')?.id === 'run_100m');
check('поиск находит плавание 50 м', ranksData.findMovementByText('плавание 50')?.id === 'swim_50m');

/* 3.1 Поиск движений для «Нормативов» и ручного ввода */
const powerliftingMovements = ranksData.SPORT_MOVEMENTS.filter((item) => item.category === 'powerlifting');
const swimMatches = ranksData.searchRankMovements('плавание 50', ranksData.SPORT_MOVEMENTS);
check(
  'живой поиск находит жим лёжа по названию и алиасу',
  ranksData.searchRankMovements('жим лежа')[0]?.id === 'wrpf_bench_press' &&
    ranksData.searchRankMovements('bench press')[0]?.id === 'wrpf_bench_press',
);
check(
  'живой поиск учитывает федерацию и несколько слов',
  ranksData
    .searchRankMovements('WRPF жим', ranksData.SPORT_MOVEMENTS)
    .every((item) => item.federation === 'WRPF') &&
    ranksData.searchRankMovements('WRPF жим', ranksData.SPORT_MOVEMENTS).length >= 2,
);
check(
  'живой поиск находит плавание 50 м и учитывает переданный список направлений',
  swimMatches.some((item) => item.id === 'swim_50m') &&
    swimMatches.every((item) => item.category === 'swimming') &&
    ranksData.searchRankMovements('плавание 50', powerliftingMovements).length === 0,
  swimMatches.slice(0, 3).map((item) => item.id).join(','),
);
check(
  'у вкладок дисциплин есть человеческие подписи',
  ranksData.rankCategoryLabel('powerlifting') === 'Пауэрлифтинг' &&
    ranksData.rankCategoryLabel('streetlifting') === 'Стритлифтинг' &&
    ranksData.rankCategoryLabel('athletics') === 'Лёгкая атлетика' &&
    ranksData.rankCategoryLabel('swimming') === 'Плавание' &&
    ranksData.rankCategoryLabel('steps') === 'Шаги' &&
    ranksData.rankCategoryLabel('strongman') === 'Силовое многоборье' &&
    ranksData.RANK_CATEGORY_LABELS.gto === 'ГТО',
);

/* 4. Автосбор результатов и миграция */
const testUser = {
  gender: 'male',
  age: 25,
  currentWeight: 82,
  rankState: {
    manualResults: {
      wrpf_bench_press: { movementId: 'wrpf_bench_press', value: 105, date: '2026-12-20' },
      run_100m: { movementId: 'run_100m', value: 13.1, date: '2026-12-20' },
      bodyweight_pullups: {
        movementId: 'bodyweight_pullups',
        value: 22,
        date: '2026-12-22',
      },
    },
    goals: [],
  },
};
const testWorkouts = [
  {
    id: 'w_rank_1',
    title: 'Зал',
    startedAt: '2026-12-24T10:00:00',
    completedAt: '2026-12-24T11:00:00',
    status: 'completed',
    exercises: [
      {
        exerciseId: 'ex_bench',
        name: 'Жим лёжа',
        sets: [
          {
            id: 's_rank_1',
            setNumber: 1,
            weight: 100,
            reps: 5,
            timestamp: '',
            calculated1RM: 116.7,
            normalizedRepsAt100kg: 5,
          },
        ],
      },
    ],
  },
];
const testPerformance = [
  {
    id: 'p_rank_1',
    variantId: '',
    variantName: 'Бег 100 м',
    kind: 'cardio',
    date: '2026-12-25',
    timeSeconds: 13.4,
    distanceM: 100,
    source: 'manual',
    createdAt: '2026-12-25T10:00:00.000Z',
  },
];
const summaries = rankResults.collectRankSummaries({
  user: testUser,
  workouts: testWorkouts,
  performanceEntries: testPerformance,
  today: '2026-12-26',
});
const benchSummary = summaries.find((item) => item.movement.id === 'wrpf_bench_press');
check(
  'в «Мои разряды» попадает лучший результат из тренировки',
  benchSummary?.best?.source === 'workout' &&
    Math.abs(benchSummary.best.value - 116.7) < 0.1 &&
    benchSummary.sources.length === 2,
  `${benchSummary?.best?.source}:${benchSummary?.best?.value}`,
);
check('ручной результат ниже рекорда тренировки не просит синхронизацию', benchSummary?.needsProgressSync === false);
const runSummary = summaries.find((item) => item.movement.id === 'run_100m');
check(
  'для времени выбирается минимальный результат, а ручной лучший просит синхронизацию',
  runSummary?.best?.source === 'manual' &&
    runSummary.best.value === 13.1 &&
    runSummary.needsProgressSync === true,
  `${runSummary?.best?.source}:${runSummary?.best?.value}`,
);
const pullupsSummary = summaries.find((item) => item.movement.id === 'bodyweight_pullups');
check(
  'ручной результат без автоподбора остаётся единственным источником',
  pullupsSummary?.sources.length === 1 && pullupsSummary.best?.source === 'manual' && pullupsSummary.needsProgressSync === true,
);
check(
  'ручной результат всегда смешивается с лучшим автоподбором из других источников',
  benchSummary?.best?.source === 'workout' &&
    benchSummary.sources.some((item) => item.source === 'manual') &&
    benchSummary.sources.some((item) => item.source === 'workout'),
  benchSummary?.sources.map((item) => item.source).join(','),
);
check(
  'pendingManualProgressSync возвращает только ручные результаты к внесению',
  rankResults
    .pendingManualProgressSync({ user: testUser, workouts: testWorkouts, performanceEntries: testPerformance, today: '2026-12-26' })
    .some((item) => item.movement.id === 'run_100m'),
);

const normalizedState = rankResults.normalizeRankState({
  manualResults: {
    wrpf_bench_press: { movementId: 'wrpf_bench_press', value: '120,5', date: '2026-12-20T10:00:00', manualOnly: true },
    unknown_movement: { movementId: 'nope', value: 50 },
    zero: { movementId: 'wrpf_squat', value: 0 },
  },
  goals: [{ movementId: 'wrpf_bench_press', targetValue: 130, level: 'cms' }],
});
check(
  'нормализация состояния отбрасывает неизвестные движения и нули',
  normalizedState.manualResults.wrpf_bench_press?.value === 120.5 &&
    !normalizedState.manualResults.unknown_movement &&
    !normalizedState.manualResults.zero,
);
check(
  'поле manualOnly не сохраняется в ручных результатах',
  !('manualOnly' in (normalizedState.manualResults.wrpf_bench_press || {})),
);
check('цель сохраняется в нормализованном состоянии', normalizedState.goals.length === 1 && normalizedState.goals[0].targetValue === 130);

const migrated = rankResults.migrateLegacyRankState({
  gender: 'male',
  age: 25,
  currentWeight: 82,
  targetRankMovement: 'wrpf_bench_press',
  targetRankTitle: 'КМС',
  targetRankGoalValue: 120,
});
check(
  'старая цель из профиля мигрирует в rankState.goals',
  migrated?.goals.length === 1 &&
    migrated.goals[0].movementId === 'wrpf_bench_press' &&
    migrated.goals[0].targetValue === 120 &&
    migrated.goals[0].level === 'cms',
  migrated?.goals?.[0]?.level,
);
check(
  'повторная миграция не дублирует цель',
  rankResults.migrateLegacyRankState({
    currentWeight: 82,
    targetRankMovement: 'wrpf_bench_press',
    targetRankValue: 120,
    targetRankGoalValue: 120,
    rankState: migrated,
  })?.goals.length === 1,
);

/* 5. Запись результата разряда в прогресс */
const benchProgress = rankResults.buildRankProgressRecord(
  movement('wrpf_bench_press'),
  { movementId: 'wrpf_bench_press', value: 120, dateKey: '2026-12-26' },
  { bodyWeightKg: 82 },
);
check(
  'силовой результат разряда превращается в ручную тренировку',
  benchProgress?.kind === 'workout' &&
    benchProgress.workout?.source === 'manual' &&
    benchProgress.workout.exercises[0]?.sets[0]?.weight === 120 &&
    benchProgress.workout.startedAt.startsWith('2026-12-26'),
);
const runProgress = rankResults.buildRankProgressRecord(movement('run_100m'), {
  movementId: 'run_100m',
  value: 13.2,
  dateKey: '2026-12-26',
});
check(
  'результат на время превращается в кардио-запись',
  runProgress?.kind === 'performance' &&
    runProgress.performance?.distanceM === 100 &&
    runProgress.performance?.timeSeconds === 13.2 &&
    runProgress.performance?.date === '2026-12-26',
);
const pullupsProgress = rankResults.buildRankProgressRecord(movement('bodyweight_pullups'), {
  movementId: 'bodyweight_pullups',
  value: 20,
  dateKey: '2026-12-26',
});
check(
  'повторения превращаются в подход на своём весе',
  pullupsProgress?.kind === 'workout' &&
    pullupsProgress.workout.exercises[0]?.sets[0]?.weight === 0 &&
    pullupsProgress.workout.exercises[0]?.sets[0]?.reps === 20,
);
check(
  'шаги не создают запись прогресса, нулевой результат отклоняется',
  rankResults.buildRankProgressRecord(movement('daily_steps'), {
    movementId: 'daily_steps',
    value: 12000,
    dateKey: '2026-12-26',
  }) === null &&
    rankResults.buildRankProgressRecord(movement('wrpf_bench_press'), {
      movementId: 'wrpf_bench_press',
      value: 0,
      dateKey: '2026-12-26',
    }) === null,
);
check(
  'название упражнения для движения подбирается без федерации',
  rankResults.exerciseNameForMovement(movement('wrpf_bench_press')) === 'Жим лёжа' &&
    rankResults.exerciseNameForMovement(movement('run_100m')) === 'Бег 100 м',
);

/* 6. Разбор свободного текста и серверная валидация */
const now = new Date('2026-12-26T10:00:00');
const benchText = 'Жим штанги лежа 100 кг на 5';
const benchAnalysis = rankText.analyzeRankTextLocal(benchText, now);
const benchFinding = benchAnalysis.findings[0];
check(
  'свободный текст с весом и повторами даёт расчётный 1ПМ',
  benchFinding?.movementId === 'wrpf_bench_press' &&
    benchFinding.value === 116.7 &&
    benchFinding.calculated === true &&
    benchFinding.rawValue === 100 &&
    benchFinding.reps === 5 &&
    benchFinding.quote.includes('100 кг'),
  `${benchFinding?.movementId}:${benchFinding?.value}`,
);
check(
  'локальный разбор всегда помечен как fallback',
  benchAnalysis.provider === 'local' && benchAnalysis.fallback === true,
);
const weightOnly = rankText.analyzeRankTextLocal('Жим лёжа 100 кг', now);
check(
  'одиночный вес без повторов не пересчитывается',
  weightOnly.findings[0]?.value === 100 && weightOnly.findings[0]?.calculated !== true,
);
const timeAnalysis = rankText.analyzeRankTextLocal('Пробежал 100 м за 13,2 с', now);
check(
  'текст про бег распознаёт дистанцию и время',
  timeAnalysis.findings[0]?.movementId === 'run_100m' && timeAnalysis.findings[0]?.value === 13.2,
  `${timeAnalysis.findings[0]?.movementId}:${timeAnalysis.findings[0]?.value}`,
);
const swimTextAnalysis = rankText.analyzeRankTextLocal('Плавание 50 м вольный стиль за 35 секунд', now);
check(
  'текст про плавание распознаёт стиль и время',
  swimTextAnalysis.findings[0]?.movementId === 'swim_50m' && swimTextAnalysis.findings[0]?.value === 35,
);
const pullupTextAnalysis = rankText.analyzeRankTextLocal('Подтягивания с весом +20 кг на 5', now);
check(
  'подтягивания с доп. весом считают оценку 1ПМ',
  pullupTextAnalysis.findings[0]?.movementId === 'wsf_pullups' &&
    pullupTextAnalysis.findings[0]?.value === 23.3,
  `${pullupTextAnalysis.findings[0]?.movementId}:${pullupTextAnalysis.findings[0]?.value}`,
);
const multirepAnalysis = rankText.analyzeRankTextLocal('Многоповторные подтягивания +20 кг 12 раз', now);
check(
  'многоповторные подтягивания с фиксированным весом дают повторения',
  multirepAnalysis.findings[0]?.movementId === 'wsf_pullups_multirep_20' &&
    multirepAnalysis.findings[0]?.value === 12,
);
const emptyAnalysis = rankText.analyzeRankTextLocal('   ', now);
check(
  'пустой текст просит пример записи',
  emptyAnalysis.findings.length === 0 && emptyAnalysis.questions.some((question) => question.includes('Не нашёл')),
);

const validAi = rankText.validateRankAnalysis(
  {
    summary: 'Проверено',
    findings: [
      {
        movementId: 'wrpf_bench_press',
        value: 116.7,
        quote: benchText,
        calculated: true,
        weightKg: 100,
        reps: 5,
      },
    ],
    questions: [],
  },
  benchText,
  'gemini',
);
check(
  'сервер принимает ответ ИИ с числом из цитаты и расчётом',
  validAi.provider === 'gemini' && validAi.fallback === false && validAi.findings.length === 1,
);
check(
  'оценка 1ПМ повторений ограничена сверху 15 повторами',
  rankText.estimateRankOneRepMax(100, 5) === 116.7 &&
    rankText.estimateRankOneRepMax(100, 30) === 150,
);
const inventedAi = rankText.validateRankAnalysis(
  {
    summary: 'Придумано',
    findings: [{ movementId: 'wrpf_bench_press', value: 250, quote: benchText }],
    questions: [],
  },
  benchText,
  'gemini',
);
check(
  'выдуманное ИИ число отклоняется и заменяется локальным разбором',
  inventedAi.provider === 'local' &&
    inventedAi.fallback === true &&
    inventedAi.findings.length === 1 &&
    inventedAi.findings[0].value !== 250,
  `${inventedAi.provider}:${inventedAi.findings[0]?.value}`,
);
const wrongQuoteAi = rankText.validateRankAnalysis(
  {
    summary: 'Чужая цитата',
    findings: [{ movementId: 'wrpf_bench_press', value: 100, quote: 'Жим 300 кг' }],
    questions: [],
  },
  'Жим лёжа 100 кг',
  'gemini',
);
check(
  'результат с цитатой не из текста отклоняется',
  wrongQuoteAi.provider === 'local' && wrongQuoteAi.findings.every((item) => item.quote !== 'Жим 300 кг'),
);

/* 7. ИИ-наставник: вопросы и память */
const mentorMovement = movement('wrpf_bench_press');
const baseMentorUser = {
  name: 'Тест',
  gender: 'male',
  age: 25,
  currentWeight: 82,
  selectedDisciplines: ['powerlifting'],
  aiMemory: [],
};
const initialQuestions = rankMentor.buildMentorQuestions({ user: baseMentorUser, movement: mentorMovement });
const questionKeys = initialQuestions.map((item) => item.key);
check(
  'наставник спрашивает про дни, время, место, оборудование и готовность',
  ['training_days_per_week', 'session_minutes', 'training_place', 'equipment', 'protein_readiness', 'sleep_readiness'].every(
    (key) => questionKeys.includes(key),
  ),
  questionKeys.join(','),
);
check(
  'наставник задаёт подробные вопросы про график, упражнения, шаг весов, сон и питание',
  [
    'work_schedule',
    'available_weights',
    'experience_level',
    'favorite_exercises',
    'unavailable_exercises',
    'injuries',
    'weight_cut',
    'competition_date',
    'sleep_quality',
    'food_preferences',
  ].every((key) => questionKeys.includes(key)),
  questionKeys.join(','),
);
const answers = {
  training_days_per_week: '4',
  session_minutes: '60',
  training_place: 'Зал',
  equipment: 'Штанга, стойки, скамья',
  protein_readiness: 'Да, готов',
  favorite_exercises: 'Жим, тяга',
};
const memoryAfter = rankMentor.applyMentorAnswers([], answers);
check(
  'ответы наставника сохраняются в память ИИ',
  memoryAfter.length === Object.keys(answers).length &&
    memoryAfter.every((entry) => entry.source === 'user') &&
    memoryAfter.some((entry) => entry.key === 'training_days_per_week' && entry.value === '4'),
);
const repeated = rankMentor.buildMentorQuestions({
  user: { ...baseMentorUser, aiMemory: memoryAfter },
  movement: mentorMovement,
});
check(
  'наставник не переспрашивает уже известные факты',
  Object.keys(answers).every((key) => !repeated.some((item) => item.key === key)) &&
    repeated.some((item) => item.key === 'goal_priority'),
);
const editQuestions = rankMentor.buildMentorQuestions(
  { user: { ...baseMentorUser, aiMemory: memoryAfter }, movement: mentorMovement },
  { includeKnown: true },
);
check(
  'для правки ответов анкета возвращает уже известные вопросы',
  editQuestions.length > repeated.length &&
    ['training_days_per_week', 'session_minutes', 'training_place', 'equipment'].every((key) =>
      editQuestions.some((item) => item.key === key),
    ),
  `${editQuestions.length} > ${repeated.length}`,
);
const swimQuestions = rankMentor.buildMentorQuestions({
  user: baseMentorUser,
  movement: movement('swim_50m'),
});
const swimQuestionKeys = swimQuestions.map((item) => item.key);
check(
  'для плавания наставник спрашивает доступ к бассейну',
  swimQuestionKeys.includes('pool_access'),
);
check(
  'для плавания и бега не спрашивают шаг блинов и сгонку категории',
  swimQuestionKeys.includes('sleep_quality') &&
    !swimQuestionKeys.includes('available_weights') &&
    !swimQuestionKeys.includes('weight_cut') &&
    rankMentor
      .buildMentorQuestions({ user: baseMentorUser, movement: movement('run_100m') })
      .every((item) => item.key !== 'available_weights' && item.key !== 'weight_cut'),
);
check(
  'название движения очищается от федерации и скобок',
  rankMentor.cleanMovementName(movement('wrpf_bench_press')) === 'Жим штанги лежа' &&
    rankMentor.rankLevelTitle('cms') === 'КМС',
);

/* 8. Базовый план без ИИ и нормализация ответа ИИ */
const fallbackPlan = rankMentor.buildFallbackRankPlan(
  {
    movementId: 'wrpf_bench_press',
    level: 'cms',
    targetValue: 120,
    currentValue: 100,
    targetDate: '2027-02-20',
    today: '2026-12-26',
    answers,
  },
  mentorMovement,
);
check(
  'базовый план строится без ИИ на 8 недель по 4 дня',
  fallbackPlan.provider === 'fallback' &&
    fallbackPlan.weeks.length === 8 &&
    fallbackPlan.weeks.every((week) => week.days.length === 4) &&
    fallbackPlan.summary.includes('120'),
  `недель=${fallbackPlan.weeks.length}; дней=${fallbackPlan.weeks[0]?.days.length}`,
);
check(
  'в плане есть шаблоны, питание, сон и ответы пользователя',
  fallbackPlan.templates.length > 0 &&
    fallbackPlan.nutrition.length > 0 &&
    fallbackPlan.sleep.length > 0 &&
    fallbackPlan.answers?.training_days_per_week === '4',
);
check(
  'в плане все подходы и повторы положительные',
  fallbackPlan.weeks.every((week) =>
    week.days.every((day) =>
      day.exercises.every(
        (exercise) => exercise.sets > 0 && rankPlan.parseRankPlanReps(exercise.reps) > 0,
      ),
    ),
  ),
);
const noDeadlinePlan = rankMentor.buildFallbackRankPlan(
  {
    movementId: 'wrpf_bench_press',
    targetValue: 120,
    currentValue: 100,
    today: '2026-12-26',
    answers: { deadline: 'Без срока' },
  },
  mentorMovement,
);
check(
  'без срока план всё равно имеет горизонт и не падает',
  noDeadlinePlan.weeks.length >= 4 && noDeadlinePlan.provider === 'fallback',
);

/* 8.1 Шаг весов, правка по комментарию и история ревизий */
check(
  'веса округляются до доступного шага 2.5 кг',
  rankMentor.roundToWeightStep(104.2, 2.5) === 105 &&
    rankMentor.roundUpToWeightStep(104.2, 2.5) === 105 &&
    rankMentor.roundToWeightStep(101.2, 2.5) === 100 &&
    rankMentor.roundUpToWeightStep(101.2, 2.5) === 102.5 &&
    rankMentor.roundToWeightStep(95, 2.5) === 95,
);
check(
  'выбор шага весов: комментарий, затем прошлый план, затем ответы, затем 2.5 кг',
  rankMentor.resolveWeightStepKg({ available_weights: 'Шаг 5 кг' }, 'шаг блинов 2.5 кг') === 2.5 &&
    rankMentor.resolveWeightStepKg({ available_weights: 'Шаг 5 кг' }, 'убери становую', 1.25) === 1.25 &&
    rankMentor.resolveWeightStepKg({ available_weights: 'Шаг 5 кг' }, 'убери становую') === 5 &&
    rankMentor.resolveWeightStepKg({}, 'ориентир 104.2 кг') === 2.5 &&
    rankMentor.resolveWeightStepKg({}, '') === 2.5,
);
const defaultStepPlan = rankMentor.buildFallbackRankPlan(
  {
    movementId: 'wrpf_bench_press',
    level: 'cms',
    targetValue: 104.2,
    currentValue: 95,
    targetDate: '2027-02-20',
    today: '2026-12-26',
    answers: { training_days_per_week: '4' },
  },
  mentorMovement,
);
check(
  'базовый план округляет цель 104.2 кг до шага 2.5 кг',
  defaultStepPlan.weightStepKg === 2.5 &&
    defaultStepPlan.summary.includes('105 кг') &&
    !defaultStepPlan.summary.includes('104.2') &&
    !defaultStepPlan.feasibility.includes('104.2') &&
    defaultStepPlan.milestones.every((item) => !item.target.includes('104.2')) &&
    !JSON.stringify(defaultStepPlan.templates).includes('104.2'),
  defaultStepPlan.summary,
);
const commentedPlan = rankMentor.buildFallbackRankPlan(
  {
    movementId: 'wrpf_bench_press',
    level: 'cms',
    targetValue: 104.2,
    currentValue: 95,
    targetDate: '2027-02-20',
    today: '2026-12-26',
    answers: { training_days_per_week: '4', available_weights: 'Шаг 5 кг' },
    comment: 'Ориентир 104.2 кг при шаге блинов 2.5 кг; меньше дней; убери жим гантелей',
  },
  mentorMovement,
);
check(
  'комментарий задаёт шаг весов, сокращает дни и убирает упражнение',
  commentedPlan.weightStepKg === 2.5 &&
    commentedPlan.summary.includes('105 кг') &&
    !commentedPlan.summary.includes('104.2') &&
    commentedPlan.weeks[0].days.length === 3 &&
    commentedPlan.weeks.every((week) => week.days.length === 3) &&
    !JSON.stringify(commentedPlan.weeks).includes('Жим гантелей под углом') &&
    commentedPlan.revisions?.length === 1 &&
    commentedPlan.revisions[0].comment.includes('шаге блинов 2.5 кг'),
  `шаг=${commentedPlan.weightStepKg}; дней=${commentedPlan.weeks[0]?.days.length}; ревизий=${commentedPlan.revisions?.length || 0}`,
);
const fiveStepPlan = rankMentor.buildFallbackRankPlan(
  {
    movementId: 'wrpf_bench_press',
    level: 'cms',
    targetValue: 102,
    currentValue: 95,
    targetDate: '2027-02-20',
    today: '2026-12-26',
    answers: { training_days_per_week: '4' },
    comment: 'шаг блинов 5 кг',
  },
  mentorMovement,
);
const revisedPlan = rankMentor.buildFallbackRankPlan(
  {
    movementId: 'wrpf_bench_press',
    level: 'cms',
    targetValue: 104.2,
    currentValue: 95,
    targetDate: '2027-02-20',
    today: '2026-12-26',
    answers: { training_days_per_week: '4' },
    comment: 'ориентир 104.2 кг, меньше дней',
    previousPlan: fiveStepPlan,
  },
  mentorMovement,
);
check(
  'правка по комментарию сохраняет прошлый шаг весов и историю ревизий',
  fiveStepPlan.weightStepKg === 5 &&
    revisedPlan.weightStepKg === 5 &&
    revisedPlan.summary.includes('105 кг') &&
    revisedPlan.weeks[0].days.length === 3 &&
    revisedPlan.revisions?.length === 2 &&
    revisedPlan.revisions[0].comment === 'шаг блинов 5 кг' &&
    revisedPlan.revisions[1].comment === 'ориентир 104.2 кг, меньше дней',
  `шаг=${revisedPlan.weightStepKg}; ревизий=${revisedPlan.revisions?.length || 0}`,
);
const revisionPrompt = rankMentor.buildRankPlanPrompt(
  {
    movementId: 'wrpf_bench_press',
    targetValue: 104.2,
    today: '2026-12-26',
    answers: { training_days_per_week: '4' },
    comment: 'ориентир 104.2 кг, меньше дней',
    previousPlan: fiveStepPlan,
  },
  mentorMovement,
  revisedPlan,
);
check(
  'промпт правки передаёт шаг весов, комментарий и предыдущий план',
  revisionPrompt.includes('Доступный шаг весов: 5 кг') &&
    revisionPrompt.includes('Итоговый ориентир цели после округления к шагу: 105 кг') &&
    revisionPrompt.includes('Комментарий пользователя') &&
    revisionPrompt.includes('ориентир 104.2 кг') &&
    revisionPrompt.includes('104.2 при шаге') &&
    revisionPrompt.includes('Предыдущая версия плана'),
);

const normalizedPlan = rankMentor.normalizeRankPlan(
  {
    summary: 'План от ИИ',
    weeklySchedule: ['Пн — жим'],
    weeks: [
      {
        label: 'Неделя 1',
        days: [
          {
            label: 'День 1',
            focus: 'Жим',
            exercises: [{ name: 'Жим лёжа', sets: 4, reps: '6', targetWeight: 90, notes: 'Техника' }],
          },
        ],
      },
    ],
  },
  fallbackPlan,
  'deepseek',
);
check(
  'нормальный ответ ИИ принимается с указанием провайдера',
  normalizedPlan.provider === 'deepseek' &&
    normalizedPlan.summary === 'План от ИИ' &&
    normalizedPlan.weeks.length === 1 &&
    normalizedPlan.weeks[0].days[0].exercises[0].name === 'Жим лёжа',
);
check(
  'мусор вместо плана возвращает базовый fallback',
  rankMentor.normalizeRankPlan({}, fallbackPlan, 'deepseek').provider === 'fallback' &&
    rankMentor.normalizeRankPlan(null, fallbackPlan, 'deepseek').id === fallbackPlan.id,
);
const garbageWithStep = rankMentor.normalizeRankPlan({}, commentedPlan, 'deepseek');
check(
  'fallback из нормализации сохраняет шаг весов и ревизии',
  garbageWithStep.provider === 'fallback' &&
    garbageWithStep.weightStepKg === 2.5 &&
    garbageWithStep.revisions?.length === 1,
  `шаг=${garbageWithStep.weightStepKg}; ревизий=${garbageWithStep.revisions?.length || 0}`,
);
const roundedAiPlan = rankMentor.normalizeRankPlan(
  {
    summary: 'Цель 104.2 кг',
    feasibility: 'Ориентир 101.2 кг',
    weeklySchedule: ['День 1 — жим 101.2 кг'],
    weeks: [
      {
        week: 1,
        label: 'Неделя 1 · 104.2 кг',
        note: 'Пик 101.2 кг',
        days: [
          {
            day: 'День 1',
            focus: 'Жим 101.2 кг',
            exercises: [
              {
                name: 'Жим лёжа 101.2 кг',
                sets: 4,
                reps: '6',
                percent: 70,
                note: 'Рабочий 101.2 кг',
              },
            ],
          },
        ],
      },
    ],
    templates: [
      {
        title: 'Шаблон 101.2 кг',
        exercises: [
          { name: 'Жим лёжа', sets: 4, reps: 6, targetWeight: 104.2, notes: 'Вес 101.2 кг' },
        ],
      },
    ],
    nutrition: ['Белок к 101.2 кг'],
    sleep: ['Сон 101.2 кг'],
    supplements: ['Добавки 101.2 кг'],
    milestones: [{ week: 4, target: 'Ориентир 101.2 кг' }],
    warnings: ['Не гнать выше 101.2 кг'],
  },
  commentedPlan,
  'deepseek',
);
const roundedExercise = roundedAiPlan.weeks[0]?.days[0]?.exercises[0];
const roundedTemplateExercise = roundedAiPlan.templates[0]?.exercises[0];
check(
  'ответ ИИ с весами округляется до шага и сохраняет ревизии и ответы',
  roundedAiPlan.provider === 'deepseek' &&
    roundedAiPlan.weightStepKg === 2.5 &&
    roundedAiPlan.summary === 'Цель 105 кг' &&
    roundedAiPlan.feasibility === 'Ориентир 100 кг' &&
    roundedAiPlan.weeklySchedule[0] === 'День 1 — жим 100 кг' &&
    roundedAiPlan.weeks[0]?.label === 'Неделя 1 · 105 кг' &&
    roundedAiPlan.weeks[0]?.note === 'Пик 100 кг' &&
    roundedAiPlan.weeks[0]?.days[0]?.focus === 'Жим 100 кг' &&
    roundedExercise?.name === 'Жим лёжа 100 кг' &&
    roundedExercise?.note === 'Рабочий 100 кг' &&
    roundedAiPlan.templates[0]?.title === 'Шаблон 100 кг' &&
    roundedTemplateExercise?.targetWeight === 105 &&
    roundedTemplateExercise?.notes === 'Вес 100 кг' &&
    roundedAiPlan.milestones[0]?.target === 'Ориентир 100 кг' &&
    roundedAiPlan.warnings[0] === 'Не гнать выше 100 кг' &&
    roundedAiPlan.nutrition[0] === 'Белок к 100 кг' &&
    roundedAiPlan.sleep[0] === 'Сон 100 кг' &&
    roundedAiPlan.supplements[0] === 'Добавки 100 кг' &&
    roundedAiPlan.answers?.training_days_per_week === '4' &&
    roundedAiPlan.revisions?.length === 1,
  `${roundedAiPlan.summary}; вес шаблона=${roundedTemplateExercise?.targetWeight}`,
);

/* 9. План в шаблоны и цикл */
const templates = rankPlan.planToWorkoutTemplates(fallbackPlan, mentorMovement);
check(
  'план превращается в пользовательские шаблоны тренировок',
  templates.length > 0 &&
    templates.every(
      (template) =>
        template.isCustomTemplate === true &&
        template.sourceCode === 'rank_goal_plan' &&
        template.id.startsWith('rankplan_') &&
        template.exercises.length > 0,
    ),
  `${templates.length} шаблонов`,
);
const cycleTemplate = rankPlan.planToCycleTemplate(fallbackPlan, mentorMovement);
check(
  'план превращается в пользовательский цикл',
  cycleTemplate !== null &&
    cycleTemplate.custom === true &&
    cycleTemplate.weeks.length === fallbackPlan.weeks.length &&
    cycleTemplate.id === `rankplan_${fallbackPlan.id}` &&
    cycleTemplate.mainLifts.includes('bench'),
  `id=${cycleTemplate?.id}; недель=${cycleTemplate?.weeks?.length}`,
);
check(
  'шаги и плавание не ломают определение основного лифта цикла',
  rankPlan.mainCycleLiftForMovement(movement('run_100m')) === null &&
    rankPlan.mainCycleLiftForMovement(movement('wrpf_squat')) === 'squat',
);
const benchMaxes = rankPlan.buildInitialCycleMaxes(movement('wrpf_bench_press'), {
  currentValue: 100,
  oneRepMaxKg: { 'жим лежа': '120,5' },
});
check(
  'ручной 1ПМ в профиле имеет приоритет над текущим значением',
  benchMaxes.bench === 120 && benchMaxes.bench > 100,
  `${benchMaxes.bench}`,
);

// Старт цикла пишет пользовательский цикл и активный цикл в localStorage.
const storage = new Map();
const previousWindow = globalThis.window;
const previousLocalStorage = globalThis.localStorage;
const memoryStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};
globalThis.localStorage = memoryStorage;
globalThis.window = {
  localStorage: memoryStorage,
  dispatchEvent: () => true,
};
try {
  const started = rankPlan.startRankPlanCycle(fallbackPlan, mentorMovement, {
    startDate: '2026-12-28',
    maxes: { bench: 100 },
  });
  const storedCycles = JSON.parse(storage.get(cycleTemplates.CYCLE_CUSTOM_STORAGE_KEY) || '[]');
  const storedActive = JSON.parse(storage.get(cycleTemplates.CYCLE_ACTIVE_STORAGE_KEY) || 'null');
  check(
    '«Запустить цикл» сохраняет пользовательский цикл и делает его активным',
    started !== null &&
      storedCycles.length === 1 &&
      storedCycles[0].id === cycleTemplate.id &&
      storedActive?.templateId === cycleTemplate.id &&
      storedActive?.startDate === '2026-12-28' &&
      storedActive?.maxes?.bench === 100,
    `активных=${storedActive ? 1 : 0}`,
  );
  rankPlan.removeRankPlanStoredCycle(fallbackPlan.id);
  const afterRemove = JSON.parse(storage.get(cycleTemplates.CYCLE_CUSTOM_STORAGE_KEY) || '[]');
  check('пересборка плана удаляет старый сохранённый цикл', afterRemove.length === 0);
} finally {
  if (previousWindow === undefined) delete globalThis.window;
  else globalThis.window = previousWindow;
  if (previousLocalStorage === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = previousLocalStorage;
}

/* 12. Мастер цели: категория, старт, пересечения и совмещённый план */
const wizardProfile = { gender: 'male', age: 25, currentWeight: 82.5 };
const benchAutoGroup = rankWizard.resolveGoalGroup(movement('wrpf_bench_press'), wizardProfile);
check(
  'весовая категория определяется автоматически по весу тела, полу и возрасту',
  benchAutoGroup.groupId === 'wrpf_bench_press_82_5' &&
    benchAutoGroup.groupLabel === 'До 82.5 кг' &&
    benchAutoGroup.isManual === false,
  `${benchAutoGroup.groupId} / ${benchAutoGroup.groupLabel}`,
);
const benchManualGroup = rankWizard.resolveGoalGroup(
  movement('wrpf_bench_press'),
  wizardProfile,
  'wrpf_bench_press_100',
);
check(
  'категорию можно изменить вручную, и она влияет на норматив',
  benchManualGroup.groupId === 'wrpf_bench_press_100' &&
    benchManualGroup.groupLabel === 'До 100 кг' &&
    benchManualGroup.isManual === true &&
    benchManualGroup.group?.ranks?.length > 0,
  `${benchManualGroup.groupId} / ${benchManualGroup.isManual}`,
);
const manualGroupCms = rankWizard.rankValueForLevel(
  movement('wrpf_bench_press'),
  benchManualGroup.group,
  'cms',
);
check(
  'любой разряд переводится в число по таблице выбранной категории',
  manualGroupCms === 160 &&
    rankWizard.rankValueForLevel(movement('wrpf_bench_press'), benchAutoGroup.group, 'cms') === 137.5,
  `cms 82.5=${rankWizard.rankValueForLevel(movement('wrpf_bench_press'), benchAutoGroup.group, 'cms')}; cms 100=${manualGroupCms}`,
);
const exactCmsMatch = rankWizard.levelForValue(
  movement('wrpf_bench_press'),
  wizardProfile,
  160,
  'wrpf_bench_press_100',
);
check(
  'число из выбранной категории распознаётся как точный разряд',
  exactCmsMatch.exact === true && exactCmsMatch.level === 'cms',
  `${exactCmsMatch.level} / exact=${exactCmsMatch.exact}`,
);
const emptyGroup = rankWizard.resolveGoalGroup(
  movement('wrpf_bench_press_single_ply'),
  wizardProfile,
);
check(
  'категория без загруженной таблицы честно остаётся без нормативов',
  emptyGroup.groupId === 'single-ply_82_5' &&
    emptyGroup.group?.ranks?.length === 0 &&
    rankWizard.rankOptionsForGroup(movement('wrpf_bench_press_single_ply'), emptyGroup.group).length === 0,
);
check(
  'поиск в мастере идёт по всему справочнику',
  rankWizard.searchWizardMovements('жим лежа').some((item) => item.id === 'wrpf_bench_press') &&
    rankWizard.searchWizardMovements('').length === 0,
);

const manualStartEntry = rankWizard.buildManualResultEntry({
  movementId: 'wrpf_bench_press',
  value: 110.25,
  date: '2026-12-27',
  note: 'старт',
  groupId: 'wrpf_bench_press_100',
  progressLinked: true,
  progressRef: 'w_start',
});
const normalizedWithStart = rankResults.normalizeRankState({
  manualResults: { wrpf_bench_press: manualStartEntry },
  goals: [
    {
      id: 'goal_bench',
      movementId: 'wrpf_bench_press',
      groupId: 'wrpf_bench_press_100',
      startValue: 110.2,
      startLevel: '2_adult',
      level: 'cms',
      targetValue: 160,
      targetDate: '2027-03-01',
      status: 'active',
      comboId: 'combo_1',
      mergedWith: ['goal_variant'],
    },
    {
      id: 'goal_variant',
      movementId: 'wrpf_bench_press_single_ply',
      level: 'cms',
      targetValue: 140,
      status: 'deferred',
    },
  ],
});
check(
  'ручной старт сохраняет категорию и связь с прогрессом',
  normalizedWithStart.manualResults.wrpf_bench_press?.value === 110.3 &&
    normalizedWithStart.manualResults.wrpf_bench_press?.groupId === 'wrpf_bench_press_100' &&
    normalizedWithStart.manualResults.wrpf_bench_press?.progressLinked === true,
  JSON.stringify(normalizedWithStart.manualResults.wrpf_bench_press),
);
check(
  'нормализация сохраняет id, статус, категорию, старт и совмещение целей',
  normalizedWithStart.goals.length === 2 &&
    normalizedWithStart.goals[0].id === 'goal_bench' &&
    normalizedWithStart.goals[0].status === 'active' &&
    normalizedWithStart.goals[0].groupId === 'wrpf_bench_press_100' &&
    normalizedWithStart.goals[0].startValue === 110.2 &&
    normalizedWithStart.goals[0].startLevel === '2_adult' &&
    normalizedWithStart.goals[0].comboId === 'combo_1' &&
    normalizedWithStart.goals[0].mergedWith?.includes('goal_variant') &&
    normalizedWithStart.goals[1].status === 'deferred' &&
    normalizedWithStart.goals[1].baseKey === 'bench_press',
  normalizedWithStart.goals[0].status,
);

const wizardGoalOne = rankWizard.buildGoalRecord({
  goals: [],
  movement: movement('wrpf_bench_press'),
  groupId: 'wrpf_bench_press_82_5',
  startValue: 110,
  startLevel: '2_adult',
  level: 'cms',
  targetValue: 137.5,
  targetDate: '2027-03-01',
  now: '2026-12-27T10:00:00.000Z',
}).goal;
const wizardGoalVariant = rankWizard.buildGoalRecord({
  goals: [wizardGoalOne],
  movement: movement('wrpf_bench_press_single_ply'),
  groupId: 'single-ply_82_5',
  startValue: 110,
  level: 'cms',
  targetValue: 140,
  now: '2026-12-27T10:05:00.000Z',
}).goal;
const wizardGoalWithPlan = { ...wizardGoalOne, plan: fallbackPlan };
const sameTargetEdit = rankWizard.buildGoalRecord({
  goals: [wizardGoalWithPlan],
  existing: wizardGoalWithPlan,
  movement: movement('wrpf_bench_press'),
  groupId: 'wrpf_bench_press_82_5',
  startValue: 110,
  startLevel: '2_adult',
  level: 'cms',
  targetValue: 137.5,
  targetDate: '2027-03-01',
});
const movedTargetEdit = rankWizard.buildGoalRecord({
  goals: [wizardGoalWithPlan],
  existing: wizardGoalWithPlan,
  movement: movement('wrpf_bench_press'),
  groupId: 'wrpf_bench_press_82_5',
  startValue: 110,
  startLevel: '2_adult',
  level: 'cms',
  targetValue: 150,
  targetDate: '2027-03-01',
});
check(
  'правка без изменения цели сохраняет план, а смена цели или категории сбрасывает старый',
  sameTargetEdit.planReset === false &&
    sameTargetEdit.goal.plan?.id === fallbackPlan.id &&
    movedTargetEdit.planReset === true &&
    !movedTargetEdit.goal.plan &&
    movedTargetEdit.goal.id === wizardGoalOne.id,
  `same=${sameTargetEdit.planReset}; moved=${movedTargetEdit.planReset}`,
);
check(
  'одна цель на вариант упражнения, у разных вариантов разные id и общая база',
  wizardGoalOne.id === 'goal_wrpf_bench_press' &&
    wizardGoalVariant.id === 'goal_wrpf_bench_press_single_ply' &&
    wizardGoalOne.baseKey === 'bench_press' &&
    wizardGoalVariant.baseKey === 'bench_press' &&
    wizardGoalOne.targetValue === 137.5 &&
    wizardGoalVariant.targetValue === 140,
  `${wizardGoalOne.id} / ${wizardGoalVariant.id}`,
);
const overlapActive = rankWizard.findOverlappingActiveGoals(
  [wizardGoalOne],
  rankWizard.movementBaseKey('wrpf_bench_press_single_ply'),
  { excludeGoalId: wizardGoalVariant.id },
);
check(
  'пересечение ищется по базе упражнения среди активных целей',
  overlapActive.length === 1 && overlapActive[0].id === wizardGoalOne.id,
  `пересечений=${overlapActive.length}`,
);
const mergedGoalsResult = rankWizard.mergeGoalsForCombo(
  [wizardGoalOne],
  wizardGoalVariant,
  wizardGoalOne,
);
check(
  '«Совместить» связывает две цели общим comboId и обоими id',
  mergedGoalsResult.goals.length === 2 &&
    Boolean(mergedGoalsResult.comboId) &&
    mergedGoalsResult.goals.every(
      (goal) =>
        goal.comboId === mergedGoalsResult.comboId &&
        goal.status === 'active' &&
        goal.mergedWith?.length === 1,
    ) &&
    new Set(mergedGoalsResult.goals.map((goal) => goal.id)).size === 2,
  `${mergedGoalsResult.comboId} / ${mergedGoalsResult.memberIds.join(',')}`,
);
const planFixture = { ...fallbackPlan, id: 'combo_plan' };
const withComboPlans = mergedGoalsResult.goals.map((goal) => ({ ...goal, plan: planFixture }));
const deferredCombo = rankWizard.deferGoalSafely(
  withComboPlans,
  mergedGoalsResult.memberIds[1],
);
check(
  '«Отложить» распадает совмещение и сбрасывает общий план у обеих целей',
  deferredCombo.find((goal) => goal.id === mergedGoalsResult.memberIds[1])?.status === 'deferred' &&
    deferredCombo.every((goal) => !goal.comboId && !goal.plan && !goal.mergedWith),
  deferredCombo.map((goal) => `${goal.id}:${goal.status}:${goal.plan ? 'plan' : 'no-plan'}`).join(','),
);
const reactivated = rankWizard.setGoalStatusInList(
  deferredCombo,
  mergedGoalsResult.memberIds[1],
  'active',
);
check(
  'отложенную цель можно вернуть в активные',
  reactivated.find((goal) => goal.id === mergedGoalsResult.memberIds[1])?.status === 'active',
);

const comboRequest = {
  goalId: wizardGoalOne.id,
  movementId: 'wrpf_bench_press',
  level: 'cms',
  targetValue: 137.5,
  targetDate: '2027-03-01',
  currentValue: 110,
  groupId: 'wrpf_bench_press_82_5',
  groupLabel: 'До 82.5 кг',
  startValue: 110,
  answers,
  today: '2026-12-27',
  goals: [
    {
      goalId: wizardGoalVariant.id,
      movementId: 'wrpf_bench_press_single_ply',
      level: 'cms',
      targetValue: 140,
      targetDate: '2027-03-01',
      currentValue: 110,
      groupId: 'single-ply_82_5',
      groupLabel: 'До 82.5 кг',
      startValue: 110,
    },
  ],
};
const comboFallback = rankMentor.buildFallbackRankPlan(comboRequest, mentorMovement);
check(
  'совмещённый fallback-план покрывает обе цели и честно предупреждает о медленном темпе',
  comboFallback.summary.includes('Совмещённый план') &&
    comboFallback.summary.includes('137.5') &&
    comboFallback.summary.includes('140') &&
    comboFallback.weeks.length >= 8 &&
    comboFallback.warnings.some((line) => line.includes('обе цели растут медленнее')),
  comboFallback.summary.slice(0, 180),
);
const comboGoalInputs = [
  {
    goalId: wizardGoalOne.id,
    movementId: 'wrpf_bench_press',
    movementName: mentorMovement.name,
    level: 'cms',
    targetValue: 137.5,
    groupLabel: 'До 82.5 кг',
  },
  comboRequest.goals[0],
];
check(
  'проверка совмещённого плана принимает план с обеими целями и отклоняет потерю второй',
  rankMentor.planCoversCombinedGoals(comboFallback, comboGoalInputs) &&
    !rankMentor.planCoversCombinedGoals(
      {
        ...comboFallback,
        summary: 'Жим штанги лежа 137.5 кг',
        feasibility: '',
        weeks: [],
        weeklySchedule: [],
        templates: [],
        milestones: [],
        warnings: [],
      },
      comboGoalInputs,
    ),
);
const comboPrompt = rankMentor.buildRankPlanPrompt(comboRequest, mentorMovement, comboFallback);
check(
  'промпт совмещённого плана перечисляет обе цели и категорию',
  comboPrompt.includes('Совмещённые цели') &&
    comboPrompt.includes('До 82.5 кг') &&
    comboPrompt.includes('140') &&
    comboPrompt.includes('обе цели растут одновременно'),
);
const comboSwimQuestions = rankMentor.buildMentorQuestions({
  user: baseMentorUser,
  movement: mentorMovement,
  goals: [{ movementId: 'swim_50m' }],
});
check(
  'вопросы наставника для совмещённой цели учитывают второе движение',
  comboSwimQuestions.some((question) => question.key === 'pool_access'),
);
const startOnlyComboPlan = rankMentor.buildFallbackRankPlan(
  { ...comboRequest, goals: [], currentValue: undefined, startValue: 110 },
  mentorMovement,
);
const withoutStartPlan = rankMentor.buildFallbackRankPlan(
  { ...comboRequest, goals: [], currentValue: undefined, startValue: undefined },
  mentorMovement,
);
check(
  'одиночный fallback-план использует стартовую отметку вместо пустого текущего результата',
  startOnlyComboPlan.milestones.some((item) => item.target.includes('Ориентир')) &&
    !withoutStartPlan.milestones.some((item) => item.target.includes('Ориентир')) &&
    startOnlyComboPlan.warnings.some((line) => line.includes('До 82.5 кг')),
  startOnlyComboPlan.milestones.map((item) => item.target).join(' | ').slice(0, 140),
);

console.log(failures === 0 ? '\nВСЕ ПРОВЕРКИ РАЗРЯДОВ ПРОЙДЕНЫ' : `\nПРОВАЛОВ: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
