/**
 * Unit-проверки единого ИИ-контекста пользователя и памяти ИИ:
 * нормализация/обновление памяти, сборка снимка из состояния, сжатие,
 * проверка входящего контекста и подстановка в запросы /api/ai/*.
 * Запуск: node scripts/ai-context-test.mjs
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
const outDir = path.join(projectRoot, '.tmp-ai-context');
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
    'src/lib/aiContext.ts',
  ],
  { stdio: 'inherit' },
);
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }), 'utf-8');

const require_ = createRequire(import.meta.url);
const ai = require_(path.join(outDir, 'lib', 'aiContext.js'));

/* 1. Память ИИ */
const fieldKeys = ai.AI_MEMORY_FIELDS.map((field) => field.key);
check(
  'разрешённых полей памяти — 23',
  ai.AI_MEMORY_FIELDS.length === 23,
  `${ai.AI_MEMORY_FIELDS.length}`,
);
check(
  'память покрывает дни, время, график, срок, зал, оборудование, шаг весов, упражнения, белок, сон, добавки, бассейн, травмы и опыт',
  [
    'training_days_per_week',
    'session_minutes',
    'work_schedule',
    'goal_priority',
    'deadline',
    'training_place',
    'equipment',
    'available_weights',
    'experience_level',
    'favorite_exercises',
    'unavailable_exercises',
    'protein_readiness',
    'sleep_readiness',
    'sleep_quality',
    'supplements',
    'pool_access',
    'injuries',
    'weight_cut',
    'competition_date',
    'food_preferences',
  ].every((key) => fieldKeys.includes(key)),
);
check('у каждого поля памяти есть подпись', ai.AI_MEMORY_FIELDS.every((field) => Boolean(field.label)));
const aliasedMemory = ai.normalizeAiMemory([
  { key: 'weight_step', value: '2.5 кг' },
  { key: 'plate_step', value: '5 кг' },
  { key: 'sleep_hours', value: '7 часов' },
  { key: 'experience', value: '2 года' },
]);
check(
  'алиасы памяти приводят шаг весов, сон и опыт к разрешённым полям',
  aliasedMemory.length === 3 &&
    aliasedMemory.every((entry) => fieldKeys.includes(entry.key)) &&
    aliasedMemory.some((entry) => entry.key === 'available_weights') &&
    aliasedMemory.some((entry) => entry.key === 'sleep_quality') &&
    aliasedMemory.some((entry) => entry.key === 'experience_level'),
  aliasedMemory.map((entry) => entry.key).join(','),
);
check(
  'для работы с шагом весов и сном есть отдельные подписи',
  ai.aiMemoryLabel('available_weights').includes('шаг') &&
    ai.aiMemoryLabel('sleep_quality').includes('Сон') &&
    ai.aiMemoryLabel('experience_level').includes('Опыт'),
);

const normalizedMemory = ai.normalizeAiMemory([
  { key: 'training_days_per_week', value: '3', updatedAt: '2026-12-20T10:00:00.000Z' },
  { key: 'training_days_per_week', value: '4', updatedAt: '2026-12-22T10:00:00.000Z' },
  { key: 'session_minutes', value: '  60  ', source: 'user' },
  { key: 'unknown_key', value: 'нельзя сохранять' },
  { key: 'deadline', value: '   ' },
  null,
  'мусор',
]);
check(
  'нормализация памяти оставляет только известные непустые поля',
  normalizedMemory.length === 2 &&
    normalizedMemory.every((entry) => fieldKeys.includes(entry.key)) &&
    !normalizedMemory.some((entry) => entry.key === 'unknown_key' || entry.key === 'deadline'),
  normalizedMemory.map((entry) => entry.key).join(','),
);
check(
  'для дубликата поля остаётся самая свежая запись',
  normalizedMemory.find((entry) => entry.key === 'training_days_per_week')?.value === '4',
);
check(
  'память отсортирована по ключу, у записей есть подпись',
  normalizedMemory.map((entry) => entry.key).join(',') === 'session_minutes,training_days_per_week' &&
    normalizedMemory.every((entry) => Boolean(entry.label)),
);
check(
  'источник сохраняется, а по умолчанию ставится ai; пробелы обрезаются',
  normalizedMemory.find((entry) => entry.key === 'session_minutes')?.source === 'user' &&
    normalizedMemory.find((entry) => entry.key === 'session_minutes')?.value === '60' &&
    ai.normalizeAiMemory([{ key: 'goal_priority', value: ' 4 ' }])[0]?.source === 'ai' &&
    ai.normalizeAiMemory([{ key: 'goal_priority', value: ' 4 ' }])[0]?.value === '4',
);

const upserted = ai.upsertAiMemory([], [
  { key: 'training_days_per_week', value: ' 5 ', source: 'user' },
  { key: 'bad_key', value: 'x' },
  { key: 'sleep_readiness', value: '' },
]);
check(
  'upsert добавляет только валидные поля и ставит метку времени',
  upserted.length === 1 &&
    upserted[0].key === 'training_days_per_week' &&
    upserted[0].value === '5' &&
    upserted[0].source === 'user' &&
    typeof upserted[0].updatedAt === 'string' &&
    Boolean(upserted[0].label),
);
const upsertedAgain = ai.upsertAiMemory(upserted, [{ key: 'training_days_per_week', value: '6' }]);
check(
  'повторный upsert обновляет значение, а не дублирует запись',
  upsertedAgain.length === 1 && upsertedAgain[0].value === '6' && upsertedAgain[0].source === 'ai',
);
check(
  'removeAiMemory удаляет поле',
  ai.removeAiMemory(upsertedAgain, 'training_days_per_week').length === 0 &&
    ai.removeAiMemory(upsertedAgain, 'bad_key').length === 1,
);
check('aiMemoryLabel возвращает человеческую подпись', ai.aiMemoryLabel('session_minutes').includes('трениров'));

/* 2. Сборка контекста из состояния */
const now = new Date('2026-12-26T12:00:00');
const state = {
  user: {
    name: 'Иван',
    gender: 'male',
    age: 30,
    heightCm: 178,
    currentWeight: 82,
    targetWeight: 78,
    weightGoalType: 'cut',
    activityLevel: 'moderate',
    dailyStepGoal: 10000,
    selectedDisciplines: ['powerlifting', 'running'],
    trainingStylePreference: 'Зал',
    aiPersonalPrompt: 'Люблю короткие тренировки',
    injuriesAndLimitations: 'Колено',
    activeSupplements: 'Креатин',
    maxHeartRate: 190,
    dailySteps: { '2026-12-26': 8500 },
    aiMemory: [
      { key: 'training_days_per_week', label: '', value: '4', source: 'user', updatedAt: '2026-12-20T10:00:00.000Z' },
      { key: 'unknown_key', value: 'x' },
      { key: 'session_minutes', value: '60', updatedAt: '2026-12-21T10:00:00.000Z' },
    ],
    rankState: {
      manualResults: {
        wrpf_bench_press: { movementId: 'wrpf_bench_press', value: 120, date: '2026-12-20', note: 'зал' },
      },
      goals: [
        {
          id: 'goal_wrpf_bench_press',
          movementId: 'wrpf_bench_press',
          level: 'cms',
          targetValue: 130,
          targetDate: '2027-03-01',
          status: 'active',
          groupId: 'wrpf_bench_press_82_5',
          startValue: 120,
          plan: {
            provider: 'deepseek',
            summary: 'Жим штанги лежа — цель «КМС»: 130 кг',
            weeks: [{ week: 1, days: [] }, { week: 2, days: [] }],
            revisions: [
              { at: '2026-12-25T10:00:00.000Z', comment: 'меньше дней' },
              { at: '2026-12-26T10:00:00.000Z', comment: 'добавь подсобку' },
            ],
          },
        },
        { movementId: 'wrpf_squat', level: 'ms', targetValue: 180, targetDate: '2027-06-01' },
      ],
    },
    targetRankMovement: 'wrpf_bench_press',
    targetRankTitle: 'КМС',
    targetRankGoalValue: 130,
  },
  pastWorkouts: [
    {
      id: 'w1',
      title: 'Жимовая',
      startedAt: '2026-12-24T10:00:00',
      completedAt: '2026-12-24T11:00:00',
      durationMinutes: 60,
      totalTonnageKg: 1500,
      status: 'completed',
      exercises: [
        {
          exerciseId: 'bench',
          name: 'Жим штанги лёжа',
          sets: [
            { setNumber: 1, weight: 90, reps: 8 },
            { setNumber: 2, weight: 100, reps: 5 },
          ],
        },
      ],
    },
  ],
  personalRecords: [{ title: 'Жим лёжа', currentBest: '120 кг', updatedAt: '2026-12-20T10:00:00' }],
  performanceEntries: [{ date: '2026-12-25', activity: 'running', distanceM: 100, timeSeconds: 13.2 }],
  workoutPlans: [{ title: 'Сплит', exercises: [1, 2, 3], daysPerWeek: 3 }],
  customCycles: [{ id: 'c1', title: 'Цикл жима', weeks: [1, 2, 3, 4] }],
  activeCycle: { cycleId: 'c1' },
  dailyNutritionRecords: [
    {
      date: '2026-12-26',
      totalCalories: 2200,
      totalProtein: 150,
      totalFat: 70,
      totalCarbs: 250,
      targetCalories: 2300,
      targetProtein: 160,
      targetFat: 70,
      targetCarbs: 250,
    },
  ],
  sleepRecords: [{ date: '2026-12-26', durationHours: 7.5, qualityScore: 4 }],
  experiments: [
    { title: 'Креатин', status: 'active', metricLabel: '1ПМ' },
    { title: 'Старый опыт', status: 'completed' },
  ],
  customMetrics: [{ name: 'Утренний пульс', unit: 'уд/мин' }],
  knowledgeNotes: [{ title: 'Про сон', summary: 'Ложиться в одно время' }],
};
const ctx = ai.buildUserAiContext({ state, now });
check('версия контекста и дата сохраняются', ctx.version === ai.AI_CONTEXT_VERSION && ctx.today === '2026-12-26');
check('дата сборки контекста фиксируется', ctx.generatedAt === now.toISOString());
check(
  'профиль содержит основные данные и выбранные направления',
  ctx.profile.name === 'Иван' &&
    ctx.profile.gender === 'male' &&
    ctx.profile.age === 30 &&
    ctx.profile.weightKg === 82 &&
    ctx.profile.targetWeightKg === 78 &&
    ctx.profile.stepGoal === 10000 &&
    ctx.profile.disciplines.includes('powerlifting') &&
    ctx.profile.disciplines.includes('running'),
);
check(
  'профиль переносит стиль, травмы, добавки, пульс и личный промпт',
  ctx.profile.trainingStyle === 'Зал' &&
    ctx.profile.personalPrompt === 'Люблю короткие тренировки' &&
    ctx.profile.injuries === 'Колено' &&
    ctx.profile.supplements === 'Креатин' &&
    ctx.profile.maxHeartRate === 190,
);
check(
  'в контекст попадает только валидная память ИИ',
  ctx.memory.length === 2 &&
    ctx.memory.every((entry) => fieldKeys.includes(entry.key)) &&
    ctx.memory.find((entry) => entry.key === 'training_days_per_week')?.value === '4' &&
    Boolean(ctx.memory.find((entry) => entry.key === 'training_days_per_week')?.label),
);
check(
  'активность за 30 дней, последняя тренировка и лучший подход рассчитаны',
  ctx.activity.workouts30d === 1 &&
    ctx.activity.lastWorkoutDate === '2026-12-24' &&
    ctx.activity.recentWorkouts.length === 1 &&
    ctx.activity.recentWorkouts[0].exercises[0].name === 'Жим штанги лёжа' &&
    /кг/.test(ctx.activity.recentWorkouts[0].exercises[0].best) &&
    ctx.activity.exerciseBests.some((item) => item.name === 'Жим штанги лёжа'),
  JSON.stringify(ctx.activity.recentWorkouts[0]?.exercises[0]),
);
check(
  'шаги за сегодня и среднее за 7 дней попадают в контекст',
  ctx.activity.stepsToday === 8500 && ctx.activity.steps7dAvg === 8500,
  `${ctx.activity.stepsToday}/${ctx.activity.steps7dAvg}`,
);
check(
  'личные рекорды, кардио, планы и циклы попадают в контекст',
  ctx.activity.personalRecords[0]?.title === 'Жим лёжа' &&
    ctx.activity.performance[0]?.result.includes('100 м') &&
    ctx.activity.workoutPlans[0]?.title === 'Сплит' &&
    ctx.activity.cycles[0]?.active === true,
  JSON.stringify(ctx.activity.performance[0]),
);
check(
  'питание: цели и последние дни',
  ctx.nutrition.targets?.calories === 2300 &&
    ctx.nutrition.targets?.protein === 160 &&
    ctx.nutrition.averages7d?.calories === 2200 &&
    ctx.nutrition.lastDays[0]?.date === '2026-12-26',
);
check(
  'сон: последняя ночь и средние за неделю',
  ctx.sleep.latest?.hours === 7.5 &&
    ctx.sleep.latest?.quality === 4 &&
    ctx.sleep.avg7dHours === 7.5 &&
    ctx.sleep.avg7dQuality === 4 &&
    ctx.sleep.nights7d === 1,
);
check(
  'разряды: ручные результаты, цели и старая цель',
  ctx.ranks.manualResults[0]?.movementId === 'wrpf_bench_press' &&
    ctx.ranks.goals[0]?.targetValue === 130 &&
    ctx.ranks.goals[0]?.status === 'active' &&
    ctx.ranks.goals[0]?.groupId === 'wrpf_bench_press_82_5' &&
    ctx.ranks.goals[1]?.targetValue === 180 &&
    ctx.ranks.goals[1]?.plan === undefined &&
    ctx.ranks.legacyGoal?.value === 130,
);
check(
  'разряды: цель передаёт выжимку плана и последнюю правку',
  ctx.ranks.goals[0]?.plan?.provider === 'deepseek' &&
    ctx.ranks.goals[0]?.plan?.weeks === 2 &&
    ctx.ranks.goals[0]?.plan?.summary?.includes('130 кг') &&
    ctx.ranks.goals[0]?.plan?.revisions === 2 &&
    ctx.ranks.goals[0]?.plan?.lastRevisionComment === 'добавь подсобку' &&
    ctx.ranks.goals[0]?.plan?.lastRevisionAt === '2026-12-26T10:00:00.000Z',
  JSON.stringify(ctx.ranks.goals[0]?.plan),
);
check(
  'лаборатория и база знаний попадают в контекст',
  ctx.lab.activeExperiments.length === 1 &&
    ctx.lab.completedExperiments === 1 &&
    ctx.lab.customMetrics?.[0]?.name === 'Утренний пульс' &&
    ctx.knowledge?.[0]?.title === 'Про сон',
);

const minimalCtx = ai.buildUserAiContext({ state: {}, now });
check(
  'пустое состояние не ломает сборку контекста',
  minimalCtx.today === '2026-12-26' &&
    Array.isArray(minimalCtx.memory) &&
    Array.isArray(minimalCtx.profile.disciplines) &&
    Array.isArray(minimalCtx.activity.recentWorkouts),
);
check(
  'buildContextFromState даёт тот же базовый контекст',
  ai.buildContextFromState(state).profile.name === 'Иван' &&
    ai.buildContextFromState(null).version === ai.AI_CONTEXT_VERSION,
);

/* 3. Сжатие и текстовый блок */
const bigCtx = {
  ...ctx,
  activity: {
    ...ctx.activity,
    recentWorkouts: Array.from({ length: 30 }, (_, index) => ({
      date: `2026-12-${String((index % 28) + 1).padStart(2, '0')}`,
      title: `Тренировка номер ${index} с длинным названием`,
      exercises: Array.from({ length: 8 }, (__, ex) => ({
        name: `Упражнение ${ex} с длинным названием`,
        best: '100 кг × 5',
      })),
    })),
    exerciseBests: Array.from({ length: 40 }, (_, index) => ({
      name: `Упражнение ${index}`,
      best: '120 кг × 5',
      date: '2026-12-20',
    })),
    personalRecords: Array.from({ length: 20 }, (_, index) => ({
      title: `Рекорд ${index} с длинным названием`,
      best: '130 кг',
      date: '2026-12-20',
    })),
  },
};
const originalSize = JSON.stringify(bigCtx).length;
const compacted = ai.compactAiContext(bigCtx, 3500);
const compactedSize = JSON.stringify(compacted).length;
check(
  'сжатие уменьшает слишком большой контекст и сохраняет базовые поля',
  compactedSize < originalSize &&
    compactedSize <= 3500 &&
    compacted.version === ai.AI_CONTEXT_VERSION &&
    compacted.today === '2026-12-26' &&
    compacted.profile.name === 'Иван',
  `${originalSize} -> ${compactedSize}`,
);
check(
  'сжатие оставляет только свежие тренировки и лимитированные списки',
  compacted.activity.recentWorkouts.length <= 4 &&
    compacted.activity.exerciseBests.length <= 12 &&
    compacted.activity.personalRecords.length <= 4,
  `тренировок=${compacted.activity.recentWorkouts.length}`,
);
const smallCtx = ai.buildUserAiContext({ state: {}, now });
check(
  'маленький контекст сжатие не меняет',
  ai.compactAiContext(smallCtx, 7000) === smallCtx,
);

const block = ai.formatAiContextBlock(ctx);
check(
  'текстовый блок содержит маркеры и данные пользователя',
  block.includes('[ЕДИНЫЙ КОНТЕКСТ ПОЛЬЗОВАТЕЛЯ') &&
    block.includes('[/ЕДИНЫЙ КОНТЕКСТ]') &&
    block.includes('"name":"Иван"') &&
    block.includes('"today":"2026-12-26"'),
);
check('для пустого контекста блок не создаётся', ai.formatAiContextBlock(null) === '' && ai.formatAiContextBlock({}) === '');
const shortBlock = ai.formatAiContextBlock(ctx, 120);
check(
  'блок контекста обрезается по лимиту символов',
  shortBlock.includes('[ЕДИНЫЙ КОНТЕКСТ ПОЛЬЗОВАТЕЛЯ') && shortBlock.length < 400,
  `${shortBlock.length} символов`,
);

/* 4. Нормализация входящего контекста */
check('мусор вместо контекста отклоняется', ai.normalizeIncomingAiContext(null) === null && ai.normalizeIncomingAiContext({}) === null);
const incoming = ai.normalizeIncomingAiContext({
  today: '2026-12-26',
  memory: [
    { key: 'training_days_per_week', value: '5' },
    { key: 'hack', value: 'x' },
  ],
  profile: { name: 'Пётр', disciplines: ['running'] },
});
check(
  'валидный входящий контекст очищается и получает версию',
  incoming !== null &&
    incoming.version === ai.AI_CONTEXT_VERSION &&
    incoming.today === '2026-12-26' &&
    incoming.profile.name === 'Пётр' &&
    incoming.memory.length === 1 &&
    incoming.memory[0].key === 'training_days_per_week' &&
    Boolean(incoming.memory[0].label) &&
    Array.isArray(incoming.activity.recentWorkouts),
);
check(
  'слишком большой входящий контекст отклоняется',
  ai.normalizeIncomingAiContext({ today: '2026-12-26', blob: 'x'.repeat(61000) }) === null,
);

/* 5. Реестр контекста и подстановка в запросы */
const body = JSON.stringify({ message: 'Привет' });
check(
  'без провайдера тело запроса не меняется',
  ai.getCurrentAiContext() === null && ai.augmentAiRequestBody('/api/ai/chat', body) === body,
);
ai.setAiContextProvider(() => ctx);
check('провайдер возвращает текущий контекст', ai.getCurrentAiContext()?.profile.name === 'Иван');
const augmented = ai.augmentAiRequestBody('/api/ai/chat', body);
const augmentedParsed = JSON.parse(augmented);
check(
  'контекст автоматически добавляется в JSON-запрос к /api/ai/*',
  augmentedParsed.message === 'Привет' &&
    augmentedParsed.aiContext?.version === ai.AI_CONTEXT_VERSION &&
    augmentedParsed.aiContext?.profile?.name === 'Иван' &&
    augmentedParsed.aiContext?.memory?.length === 2,
);
check(
  'существующий aiContext, не-ИИ путь, невалидный JSON и пустое тело не перезаписываются',
  ai.augmentAiRequestBody('/api/ai/chat', JSON.stringify({ aiContext: { today: 'x' } })) ===
    JSON.stringify({ aiContext: { today: 'x' } }) &&
    ai.augmentAiRequestBody('/api/other', body) === body &&
    ai.augmentAiRequestBody('/api/ai/chat', '{bad json') === '{bad json' &&
    ai.augmentAiRequestBody('/api/ai/chat', null) === null &&
    ai.augmentAiRequestBody('/api/ai/chat', undefined) === undefined,
);
ai.setAiContextProvider(() => {
  throw new Error('provider failed');
});
check(
  'ошибка провайдера не ломает запрос',
  ai.getCurrentAiContext() === null && ai.augmentAiRequestBody('/api/ai/chat', body) === body,
);
ai.setAiContextProvider(null);
check('провайдер можно сбросить', ai.getCurrentAiContext() === null);

console.log(failures === 0 ? '\nВСЕ ПРОВЕРКИ ИИ-КОНТЕКСТА ПРОЙДЕНЫ' : `\nПРОВАЛОВ: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
