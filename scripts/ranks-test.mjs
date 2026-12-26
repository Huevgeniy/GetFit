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
        manualOnly: true,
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
  'режим «только вручную» исключает автоподбор из других источников',
  pullupsSummary?.sources.length === 1 && pullupsSummary.best?.source === 'manual' && pullupsSummary.needsProgressSync === false,
);
check(
  'pendingManualProgressSync возвращает только ручные результаты к внесению',
  rankResults
    .pendingManualProgressSync({ user: testUser, workouts: testWorkouts, performanceEntries: testPerformance, today: '2026-12-26' })
    .some((item) => item.movement.id === 'run_100m'),
);

const normalizedState = rankResults.normalizeRankState({
  manualResults: {
    wrpf_bench_press: { movementId: 'wrpf_bench_press', value: '120,5', date: '2026-12-20T10:00:00' },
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
const swimQuestions = rankMentor.buildMentorQuestions({
  user: baseMentorUser,
  movement: movement('swim_50m'),
});
check(
  'для плавания наставник спрашивает доступ к бассейну',
  swimQuestions.some((item) => item.key === 'pool_access'),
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

console.log(failures === 0 ? '\nВСЕ ПРОВЕРКИ РАЗРЯДОВ ПРОЙДЕНЫ' : `\nПРОВАЛОВ: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
