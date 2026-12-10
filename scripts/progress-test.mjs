/**
 * Unit-проверки расчётов раздела «Прогресс»: хронология, дельта, синонимы,
 * собственный вес, проценты и ручные записи.
 * Запуск: node scripts/progress-test.mjs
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
const outDir = path.join(projectRoot, '.tmp-progress');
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
    'src/lib/progress.ts',
    'src/lib/bodyProgress.ts',
    'src/lib/trainingSessions.ts',
  ],
  { stdio: 'inherit' },
);
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }), 'utf-8');

const require_ = createRequire(import.meta.url);
const progress = require_(path.join(outDir, 'lib', 'progress.js'));
const bodyProgress = require_(path.join(outDir, 'lib', 'bodyProgress.js'));
const trainingSessions = require_(path.join(outDir, 'lib', 'trainingSessions.js'));
const oneRepMax = require_(path.join(outDir, 'utils', 'oneRepMax.js'));

const set = (id, weight, reps) => ({
  id,
  setNumber: 1,
  weight,
  reps,
  timestamp: '',
  calculated1RM: 0,
  normalizedRepsAt100kg: 0,
});
const exercise = (name, sets) => ({ exerciseId: `ex_${name}`, name, sets });
const workout = ({ id, date, title = 'Тренировка', exercises, status = 'completed' }) => ({
  id,
  title,
  startedAt: date,
  completedAt: date,
  durationMinutes: 60,
  totalTonnageKg: 0,
  status,
  exercises,
});

/* 1. Канонические названия */
check(
  '«Жим штанги лёжа» и «Жим лёжа» — одно упражнение',
  progress.canonicalExerciseKey('Жим штанги лёжа') === progress.canonicalExerciseKey('Жим лёжа'),
  progress.canonicalExerciseKey('Жим штанги лёжа'),
);
check(
  '«Жим лёжа узким хватом» не склеивается с обычным',
  progress.canonicalExerciseKey('Жим лёжа узким хватом') !==
    progress.canonicalExerciseKey('Жим лёжа'),
);
check(
  '«Подтягивания на перекладине» — те же подтягивания',
  progress.canonicalExerciseKey('Подтягивания на перекладине') ===
    progress.canonicalExerciseKey('Подтягивания'),
);
check(
  'брусья считаются со своим весом на 100%',
  progress.bodyweightInfoFor('Отжимания на брусьях')?.defaultFactor === 1,
);
check(
  'отжимания от пола — 65%',
  progress.bodyweightInfoFor('Отжимания от пола')?.defaultFactor === 0.65,
);
check('жим лёжа не считается своим весом', progress.bodyweightInfoFor('Жим лёжа') === null);

/* 2. Хронология и дельта */
const benchWorkouts = [
  workout({
    id: 'new',
    date: '2026-03-01T10:00:00.000Z',
    title: 'Новая',
    exercises: [exercise('Жим штанги лёжа', [set('n1', 110, 5)])],
  }),
  workout({
    id: 'old',
    date: '2026-01-01T10:00:00.000Z',
    title: 'Старая',
    exercises: [exercise('Жим лежа', [set('o1', 100, 5)])],
  }),
  workout({
    id: 'mid',
    date: '2026-02-01T10:00:00.000Z',
    title: 'Средняя',
    exercises: [exercise('Жим штанги лёжа', [set('m1', 105, 5)])],
  }),
  workout({
    id: 'narrow',
    date: '2026-02-15T10:00:00.000Z',
    title: 'Узкий хват',
    exercises: [exercise('Жим лёжа узким хватом', [set('u1', 90, 5)])],
  }),
];
const series = progress.buildExerciseSeries(benchWorkouts, 'Жим лёжа', {
  user: { currentWeight: 80 },
});
check(
  'серия идёт по возрастанию даты',
  series.map((point) => point.workoutId).join(',') === 'old,mid,new',
  series.map((point) => point.workoutId).join(','),
);
check('последняя точка — самая свежая', series[series.length - 1]?.workoutId === 'new');
check('дельта положительная', progress.seriesDelta(series, 'one_rep_max') > 0);
check(
  'дельта форматируется без «+-»',
  !String(progress.seriesDelta(series, 'one_rep_max')).includes('+-'),
  String(progress.seriesDelta(series, 'one_rep_max')),
);
check(
  'узкий хват не попадает в обычный жим',
  series.every((point) => point.workoutId !== 'narrow'),
);

/* 3. Метрики */
const metricWorkout = workout({
  id: 'metrics',
  date: '2026-01-10T10:00:00.000Z',
  exercises: [exercise('Жим лёжа', [set('a', 100, 5), set('b', 90, 8)])],
});
const metricPoint = progress.buildExerciseSeries([metricWorkout], 'Жим лёжа', {
  user: { currentWeight: 80 },
})[0];
check('всего повторений за тренировку', metricPoint.repsTotal === 13, String(metricPoint.repsTotal));
check('повторения лучшего подхода', metricPoint.repsBestSet === 5, String(metricPoint.repsBestSet));
check('рабочий вес — пиковый', metricPoint.maxWeight === 100, String(metricPoint.maxWeight));
check('тоннаж упражнения', metricPoint.tonnage === 1220, String(metricPoint.tonnage));
check(
  'метрика повторений переключается',
  progress.metricValue(metricPoint, 'reps', 'total') === 13 &&
    progress.metricValue(metricPoint, 'reps', 'best_set') === 5,
);

/* 4. Собственный вес */
const pullWorkout = workout({
  id: 'pull',
  date: '2026-01-15T10:00:00.000Z',
  exercises: [exercise('Подтягивания на перекладине', [set('p1', 10, 5), set('p2', 10, 4)])],
});
const bodyUser = {
  currentWeight: 95,
  inBodyRecords: [
    { id: 'near', date: '2026-01-10', weightKg: 80 },
    { id: 'far', date: '2026-02-01', weightKg: 85 },
  ],
};
const bodySeries = progress.buildExerciseSeries([pullWorkout], 'Подтягивания', {
  user: bodyUser,
});
check('свой вес добавляется к отягощению', bodySeries[0].bestSetLoadKg === 90, String(bodySeries[0].bestSetLoadKg));
check('тоннаж считает свой вес', bodySeries[0].tonnage === 90 * 9, String(bodySeries[0].tonnage));
check('1ПМ больше общей нагрузки', bodySeries[0].oneRepMax > 90, String(bodySeries[0].oneRepMax));
check(
  'вес тела берётся из ближайшего замера',
  bodySeries[0].bodyWeightKg === 80,
  String(bodySeries[0].bodyWeightKg),
);
const noBodySeries = progress.buildExerciseSeries([pullWorkout], 'Подтягивания', {
  user: bodyUser,
  includeBodyweight: false,
});
check(
  'свой вес можно отключить',
  noBodySeries[0].bestSetLoadKg === 10,
  String(noBodySeries[0].bestSetLoadKg),
);

/* 5. Периоды и подписи */
const filtered = progress.filterSeriesByPeriod(
  series,
  30,
  Date.parse('2026-03-15T00:00:00.000Z'),
);
check('фильтр периода оставляет свежие точки', filtered.length === 1 && filtered[0].workoutId === 'new');
const labels = progress.pickLabelIndices(20, 6);
check(
  'подписи дат прореживаются, но крайние остаются',
  labels.length <= 6 && labels[0] === 0 && labels[labels.length - 1] === 19,
  JSON.stringify(labels),
);

/* 6. Ручные записи */
const manual = progress.buildManualWorkoutRecord({
  exerciseName: 'Жим лёжа',
  dateKey: '2026-01-20',
  weight: 100,
  reps: 5,
  note: 'тест',
});
check('ручная запись завершена', manual.status === 'completed');
check('ручная запись имеет выбранную дату', manual.startedAt.startsWith('2026-01-20'));
check('тоннаж ручной записи', manual.totalTonnageKg === 500, String(manual.totalTonnageKg));
check('1ПМ ручной записи рассчитан', manual.exercises[0].best1RM > 100);
check(
  'ручная запись попадает в серию',
  progress.buildExerciseSeries([manual], 'Жим штанги лёжа', { user: { currentWeight: 80 } })
    .length === 1,
);

const manualPull = progress.buildManualWorkoutRecord({
  exerciseName: 'Подтягивания',
  dateKey: '2026-01-20',
  weight: 10,
  reps: 5,
  bodyWeightKg: 80,
  bodyweightFactor: 1,
  includeBodyweight: true,
});
check('ручная запись с весом тела', manualPull.totalTonnageKg === 450, String(manualPull.totalTonnageKg));
check('ручная запись с весом тела даёт 1ПМ', manualPull.exercises[0].best1RM > 90);

const manualPushup = progress.buildManualWorkoutRecord({
  exerciseName: 'Отжимания от пола',
  dateKey: '2026-01-20',
  weight: 0,
  reps: 20,
  bodyWeightKg: 80,
  bodyweightFactor: 0.65,
  includeBodyweight: true,
});
check(
  'ручная запись отжиманий не считает 1ПМ',
  manualPushup.exercises[0].sets[0].calculated1RM === 0 &&
    manualPushup.exercises[0].best1RM === undefined,
  String(manualPushup.exercises[0].best1RM),
);
check(
  'ручная запись отжиманий считает тоннаж по 65% веса',
  manualPushup.totalTonnageKg === 1040,
  String(manualPushup.totalTonnageKg),
);

const rmRecord = progress.buildOneRepMaxWorkoutRecord({
  exerciseName: 'Подтягивания',
  oneRepMaxKg: 120,
  bodyWeightKg: 80,
  dateKey: '2026-01-20',
});
check(
  'ручной 1ПМ хранится как добавка',
  rmRecord.exercises[0].sets[0].weight === 40,
  String(rmRecord.exercises[0].sets[0].weight),
);
check('ручной 1ПМ восстанавливается', rmRecord.exercises[0].best1RM === 120);

const inserted = progress.insertWorkoutByDate(
  [benchWorkouts[0]],
  workout({
    id: 'older',
    date: '2025-12-01T10:00:00.000Z',
    exercises: [exercise('Жим лёжа', [set('z', 80, 5)])],
  }),
);
check('вставка сохраняет порядок «сначала новые»', inserted[0].id === 'new' && inserted[1].id === 'older');

/* 7. Проценты и рекорды */
const calc = oneRepMax.calculateOneRepMax(100, 5);
const percentages = calc.percentages
  .filter((item) => item.percentage >= 70 && item.percentage <= 100)
  .map((item) => item.percentage);
check(
  'в калькуляторе есть 100/95/90/85/80/75/70',
  JSON.stringify(percentages) === JSON.stringify([100, 95, 90, 85, 80, 75, 70]),
  JSON.stringify(percentages),
);

const records = [
  {
    id: 'pr1',
    title: 'Жим штанги лёжа',
    category: 'strength',
    currentBest: '120 кг × 3',
    numericValue: 120,
    history: [],
    createdAt: '',
    updatedAt: '',
  },
];
check(
  'личный рекорд находится по синониму',
  progress.findMatchingPersonalRecord(records, 'Жим лёжа')?.id === 'pr1',
);
check(
  'узкий хват не обновляет рекорд обычного жима',
  progress.findMatchingPersonalRecord(records, 'Жим лёжа узким хватом') === undefined,
);

const options = progress.buildExerciseOptions(benchWorkouts);
const benchOption = options.find(
  (option) => option.key === progress.canonicalExerciseKey('Жим лёжа'),
);
check('варианты названий сгруппированы', benchOption?.count === 3, String(benchOption?.count));
check(
  'узкий хват остаётся отдельной опцией',
  options.some(
    (option) => option.key === progress.canonicalExerciseKey('Жим лёжа узким хватом'),
  ),
);

const dateOnly = { ...benchWorkouts[0], startedAt: '', completedAt: undefined, date: '2026-03-01' };
check(
  'дата берётся из date, если нет ISO-полей',
  progress.workoutTimestamp(dateOnly) === Date.parse('2026-03-01'),
  String(progress.workoutTimestamp(dateOnly)),
);

/* 8. Матрица рекордов и ключевой подход */
const matrixWorkout = workout({
  id: 'matrix',
  date: '2026-02-10T10:00:00.000Z',
  exercises: [
    exercise('Жим лёжа', [set('m1', 100, 5), set('m2', 90, 8), set('m3', 110, 3)]),
  ],
});
const benchMatrix = progress.buildRecordMatrix([matrixWorkout], 'Жим лёжа', {
  user: { currentWeight: 80 },
});
check(
  'матрица: вес на 5 повторов',
  benchMatrix.weightForReps[5]?.value === 100,
  String(benchMatrix.weightForReps[5]?.value),
);
check('матрица: вес на 8 повторов', benchMatrix.weightForReps[8]?.value === 90);
check('матрица: вес на 3 повтора — лучший', benchMatrix.weightForReps[3]?.value === 110);
check('матрица: повторы на 100 кг', benchMatrix.repsAtWeight[100]?.value === 5);
check(
  'матрица: 1ПМ рассчитан и выше рабочего веса',
  benchMatrix.oneRepMax?.value > 110,
  String(benchMatrix.oneRepMax?.value),
);
check(
  'матрица: тоннаж за тренировку',
  benchMatrix.tonnage?.value === 100 * 5 + 90 * 8 + 110 * 3,
  String(benchMatrix.tonnage?.value),
);
check('матрица: максимальная нагрузка', benchMatrix.maxLoad?.value === 110);

const singleSetWorkout = workout({
  id: 'single',
  date: '2026-02-11T10:00:00.000Z',
  exercises: [exercise('Жим лёжа', [set('s1', 100, 5)])],
});
const singleSetMatrix = progress.buildRecordMatrix([singleSetWorkout], 'Жим лёжа');
check(
  'один подход обновляет вес, повторы, 1ПМ и максимум',
  singleSetMatrix.weightForReps[5]?.setId === 's1' &&
    singleSetMatrix.repsAtWeight[100]?.setId === 's1' &&
    singleSetMatrix.oneRepMax?.setId === 's1' &&
    singleSetMatrix.maxLoad?.setId === 's1',
);

const keyWorkout = workout({
  id: 'key',
  date: '2026-02-12T10:00:00.000Z',
  exercises: [
    exercise('Жим лёжа', [{ ...set('k1', 100, 5), isKey: true }, set('k2', 90, 8)]),
  ],
});
const keyPoint = progress.buildExerciseSeries([keyWorkout], 'Жим лёжа', {
  user: { currentWeight: 80 },
})[0];
check('ключевой подход — первый рабочий по умолчанию', keyPoint.keySetId === 'k1');
const keyMatrix = progress.buildRecordMatrix([keyWorkout], 'Жим лёжа');
check(
  'в матрицу попадают все рабочие подходы',
  keyMatrix.weightForReps[5]?.value === 100 && keyMatrix.weightForReps[8]?.value === 90,
);
check(
  'серия отмечает ключевой подход отдельно',
  keyPoint.keySetWeight === 100 && keyPoint.keySetLoadKg === 100,
);

const bodyweightMatrix = progress.buildRecordMatrix([pullWorkout], 'Подтягивания', {
  user: bodyUser,
});
check(
  'свой вес: рекорд по весу — доп. отягощение',
  bodyweightMatrix.weightForReps[5]?.value === 10,
  String(bodyweightMatrix.weightForReps[5]?.value),
);
check('свой вес: повторы считаются по добавке', bodyweightMatrix.repsAtWeight[10]?.value === 5);
check(
  'свой вес: 1ПМ — полная нагрузка',
  bodyweightMatrix.oneRepMax?.value > 90,
  String(bodyweightMatrix.oneRepMax?.value),
);
check('свой вес: матрица помечена usesBodyweight', bodyweightMatrix.usesBodyweight === true);
check(
  'свой вес: тоннаж по полной нагрузке',
  bodyweightMatrix.tonnage?.value === 810,
  String(bodyweightMatrix.tonnage?.value),
);

const pushupWorkout = workout({
  id: 'push',
  date: '2026-02-13T10:00:00.000Z',
  exercises: [exercise('Отжимания от пола', [set('u1', 10, 20)])],
});
const pushupMatrix = progress.buildRecordMatrix([pushupWorkout], 'Отжимания от пола', {
  user: { currentWeight: 80 },
});
check('отжимания: 1ПМ не считается', pushupMatrix.oneRepMax === undefined);
check('отжимания: вес на 20 повторов — доп. вес', pushupMatrix.weightForReps[20]?.value === 10);

/* 9. Реестр вариантов: переименование и объединение */
const renamedWorkout = workout({
  id: 'renamed',
  date: '2026-03-05T10:00:00.000Z',
  exercises: [exercise('Жим гантелей лёжа', [set('r1', 40, 10)])],
});
const renamedVariant = {
  ...progress.createProgressVariant('Жим гантелей лёжа', 'strength'),
  name: 'Жим штанги лёжа',
  aliases: ['Жим гантелей лёжа'],
};
check(
  'переименование сохраняет историю по алиасу',
  progress.buildExerciseSeries([renamedWorkout], renamedVariant.name, {
    aliases: renamedVariant.aliases,
  }).length === 1,
);
check(
  'вариант находится по старому названию',
  progress.resolveProgressVariant([renamedVariant], 'Жим гантелей лёжа')?.id ===
    renamedVariant.id,
);

const orphanWorkout = workout({
  id: 'orphan',
  date: '2026-03-06T10:00:00.000Z',
  exercises: [
    { ...exercise('Совсем другое имя', [set('o1', 50, 6)]), variantId: renamedVariant.id },
  ],
});
check(
  'старые записи находятся по variantId даже без совпадения имени',
  progress.buildExerciseSeries([orphanWorkout], renamedVariant.name, {
    variantId: renamedVariant.id,
  }).length === 1,
);

const mergeTarget = progress.createProgressVariant('Жим штанги лёжа', 'strength');
const mergeSource = progress.createProgressVariant('Жим гантелей лёжа', 'strength');
const mergedVariants = progress.mergeProgressVariants(
  [mergeTarget, mergeSource],
  mergeTarget.id,
  mergeSource.id,
);
check(
  'объединение убирает исходный вариант',
  mergedVariants.length === 1 && mergedVariants[0].id === mergeTarget.id,
  String(mergedVariants.length),
);
check(
  'объединение добавляет имя источника в алиасы',
  mergedVariants[0].aliases.includes('Жим гантелей лёжа'),
);
const mergedMatrix = progress.buildRecordMatrix([renamedWorkout], mergedVariants[0].name, {
  aliases: mergedVariants[0].aliases,
  variantId: mergedVariants[0].id,
});
check(
  'объединение сохраняет записи источника',
  mergedMatrix.weightForReps[10]?.value === 40,
  String(mergedMatrix.weightForReps[10]?.value),
);

const registry = progress.mergeProgressVariantRegistry(
  [mergeTarget],
  [progress.createProgressVariant('Жим лёжа', 'strength')],
);
check('реестр склеивает дубли по названию', registry.length === 1, String(registry.length));
check(
  'вариант находится по id',
  progress.resolveProgressVariant(registry, mergeTarget.id)?.id === mergeTarget.id,
);

/* 10. Кардио и комплексы */
check('темп 5 км за 25 минут — 5:00/км', progress.paceSecPerKm(1500, 5000) === 300);
check('длительность форматируется', progress.formatDuration(3723) === '1:02:03');
check('длительность разбирается из строки', progress.parseDuration('1:02:03') === 3723);
check('минуты и секунды разбираются', progress.parseDuration('24:10') === 1450);
check('минуты без секунд разбираются', progress.parseDuration('5') === 300);

const defaultSwimVariant = progress.createProgressVariant('Плавание', 'cardio');
check(
  'новое плавание получает темп на 100 м и «меньше = лучше»',
  defaultSwimVariant.paceUnit === 'min_100m' && defaultSwimVariant.isLowerBetter === true,
  `${defaultSwimVariant.paceUnit}/${defaultSwimVariant.isLowerBetter}`,
);

const swimVariant = progress.createProgressVariant('Плавание 1 км', 'cardio', {
  activity: 'swimming',
  paceUnit: 'min_100m',
  isLowerBetter: true,
});
const swimEntry = {
  id: 'swim1',
  variantId: swimVariant.id,
  variantName: swimVariant.name,
  kind: 'cardio',
  date: '2026-02-02',
  timeSeconds: 1200,
  distanceM: 1000,
  source: 'manual',
  createdAt: '',
};
check(
  'плавание: темп пересчитывается на 100 м',
  progress.performancePace(swimEntry, swimVariant) === 120,
  String(progress.performancePace(swimEntry, swimVariant)),
);
check('темп форматируется с единицей', progress.formatPace(120, 'min_100m') === '2:00 /100 м');

const runVariant = progress.createProgressVariant('Бег 5 км', 'cardio', {
  activity: 'running',
  paceUnit: 'min_km',
  isLowerBetter: true,
});
const performanceSeries = progress.buildPerformanceSeries(
  [
    swimEntry,
    { ...swimEntry, id: 'swim-dup' },
    { ...swimEntry, id: 'swim2', date: '2026-03-02', timeSeconds: 1500 },
  ],
  swimVariant.id,
  swimVariant,
);
check(
  'кардио-серия сортируется и склеивает дубли',
  performanceSeries.length === 2 &&
    performanceSeries[0].id === 'swim1' &&
    performanceSeries[1].id === 'swim2',
  performanceSeries.map((point) => point.id).join(','),
);
check(
  'кардио-метрика дистанции — в километрах',
  progress.performanceMetricValue(performanceSeries[0], 'distance') === 1,
);

/* 11. Автообновление рекордов профиля */
const strengthRecord = (overrides) => ({
  id: 'rec_strength',
  title: 'Жим лёжа',
  category: 'strength',
  currentBest: '90 кг × 5',
  numericValue: 90,
  history: [],
  createdAt: '',
  updatedAt: '',
  ...overrides,
});
const autoContext = {
  variantId: 'var_strength_test',
  variantName: 'Жим лёжа',
  dateKey: '2026-02-10',
  matrix: benchMatrix,
};
const autoWeight = progress.applyAutoRecordUpdates(
  [strengthRecord({ metric: 'weight_for_reps', targetReps: 5 })],
  autoContext,
);
check(
  'автообновление: вес на N повторов',
  autoWeight.records[0].numericValue === 100 && autoWeight.records[0].currentBest.includes('100'),
  autoWeight.records[0].currentBest,
);
check(
  'автообновление: дата рекорда обновляется',
  autoWeight.records[0].recordDate === '2026-02-10',
);
check(
  'автообновление: рекорд связывается с тренировкой',
  autoWeight.records[0].linkedEntryIds.includes('matrix'),
);

const autoOlder = progress.applyAutoRecordUpdates(
  [strengthRecord({ metric: 'weight_for_reps', targetReps: 5 })],
  { ...autoContext, dateKey: '2026-03-15' },
);
check(
  'автообновление: дата берётся из события, а не из даты новой записи',
  autoOlder.records[0].recordDate === '2026-02-10',
  String(autoOlder.records[0].recordDate),
);

const autoReps = progress.applyAutoRecordUpdates(
  [
    strengthRecord({
      metric: 'reps_at_weight',
      targetWeightKg: 100,
      currentBest: '4 повт. × 100 кг',
      numericValue: 4,
    }),
  ],
  autoContext,
);
check(
  'автообновление: повторы на X кг',
  autoReps.records[0].numericValue === 5,
  String(autoReps.records[0].numericValue),
);

const autoOneRm = progress.applyAutoRecordUpdates(
  [strengthRecord({ metric: 'one_rep_max', currentBest: '100 кг (1ПМ)', numericValue: 100 })],
  autoContext,
);
check(
  'автообновление: 1ПМ',
  autoOneRm.records[0].numericValue > 110,
  String(autoOneRm.records[0].numericValue),
);

const autoTonnage = progress.applyAutoRecordUpdates(
  [strengthRecord({ metric: 'tonnage', currentBest: '400 кг', numericValue: 400 })],
  autoContext,
);
check(
  'автообновление: тоннаж',
  autoTonnage.records[0].numericValue === 1550,
  String(autoTonnage.records[0].numericValue),
);

const autoDisabled = progress.applyAutoRecordUpdates(
  [strengthRecord({ metric: 'one_rep_max', numericValue: 100, autoUpdate: false })],
  autoContext,
);
check(
  'автообновление выключено — рекорд не меняется',
  autoDisabled.records[0].numericValue === 100 && autoDisabled.updatedIds.length === 0,
);
const autoEmpty = progress.applyAutoRecordUpdates([], autoContext);
check(
  'новые рекорды автоматически не создаются',
  autoEmpty.records.length === 0 && autoEmpty.updatedIds.length === 0,
);

const runPersonalRecord = {
  id: 'rec_run',
  title: 'Бег 5 км',
  category: 'cardio',
  metric: 'time',
  currentBest: '25:00',
  numericValue: 1500,
  history: [],
  createdAt: '',
  updatedAt: '',
};
const cardioContext = {
  variantId: runVariant.id,
  variantName: runVariant.name,
  dateKey: '2026-02-01',
  performance: {
    id: 'perf1',
    variantId: runVariant.id,
    variantName: runVariant.name,
    kind: 'cardio',
    date: '2026-02-01',
    timeSeconds: 1400,
    distanceM: 5000,
    source: 'manual',
    createdAt: '',
  },
};
const autoCardio = progress.applyAutoRecordUpdates([runPersonalRecord], {
  ...cardioContext,
  entryId: 'perf1',
});
check(
  'автообновление: меньшее время лучше',
  autoCardio.records[0].numericValue === 1400 && autoCardio.records[0].currentBest === '23:20',
  autoCardio.records[0].currentBest,
);
check(
  'автообновление: кардио-рекорд связан с записью',
  autoCardio.records[0].linkedEntryIds.includes('perf1'),
);
const autoCardioSlower = progress.applyAutoRecordUpdates([runPersonalRecord], {
  ...cardioContext,
  entryId: 'perf2',
  performance: { ...cardioContext.performance, id: 'perf2', timeSeconds: 1600 },
});
check(
  'автообновление: большее время не улучшает рекорд',
  autoCardioSlower.records[0].numericValue === 1500 && autoCardioSlower.updatedIds.length === 0,
);
const autoCardioDuplicate = progress.applyAutoRecordUpdates(
  [{ ...autoCardio.records[0] }],
  { ...cardioContext, entryId: 'perf1' },
);
check(
  'повторная запись не дублирует историю',
  autoCardioDuplicate.updatedIds.length === 0 &&
    autoCardioDuplicate.records[0].history.length === 1,
);
const autoCrossCategory = progress.applyAutoRecordUpdates(
  [strengthRecord({ metric: 'one_rep_max', numericValue: 100 })],
  { ...cardioContext, performance: cardioContext.performance },
);
check(
  'кардио не обновляет силовой рекорд',
  autoCrossCategory.records[0].numericValue === 100,
);
const autoMatrixOnCardio = progress.applyAutoRecordUpdates(
  [runPersonalRecord],
  { ...autoContext, variantId: runVariant.id, variantName: runVariant.name },
);
check('силовая тренировка не обновляет кардио-рекорд', autoMatrixOnCardio.updatedIds.length === 0);

/* 12. Создание записей из рекордов профиля */
const runResultRecord = {
  id: 'rec_run_result',
  title: 'Бег 5 км',
  category: 'cardio',
  metric: 'time',
  currentBest: '24:10, 5 км, 2 раунда',
  numericValue: 1450,
  recordDate: '2026-03-03',
  history: [],
  createdAt: '',
  updatedAt: '',
};
const runEntry = progress.buildPerformanceEntryFromRecord(runResultRecord, runVariant);
check(
  'рекорд кардио создаёт запись с временем, дистанцией и раундами',
  runEntry &&
    runEntry.timeSeconds === 1450 &&
    runEntry.distanceM === 5000 &&
    runEntry.rounds === 2 &&
    runEntry.paceSecPerKm === 290,
  JSON.stringify(runEntry),
);
check(
  'рекорд кардио датируется днём внесения',
  runEntry?.date === '2026-03-03',
  String(runEntry?.date),
);
check('рекорд кардио помечен источником', runEntry?.source === 'record');

const complexVariant = progress.createProgressVariant('Комплекс: 100 отжиманий', 'complex', {
  isLowerBetter: true,
});
const complexEntry = progress.buildPerformanceEntryFromRecord(
  {
    ...runResultRecord,
    id: 'rec_complex',
    title: complexVariant.name,
    category: 'complex',
    currentBest: '12:30',
  },
  complexVariant,
);
check(
  'рекорд комплекса создаёт запись комплекса',
  complexEntry?.kind === 'complex' && complexEntry?.timeSeconds === 750,
  JSON.stringify(complexEntry),
);

const strengthFromRecord = progress.buildWorkoutFromPersonalRecord(
  {
    ...runPersonalRecord,
    id: 'rec_bench',
    title: 'Жим лёжа',
    category: 'strength',
    currentBest: '120 кг × 3',
    recordDate: '2026-01-05',
  },
  progress.createProgressVariant('Жим штанги лёжа', 'strength'),
  { currentWeight: 80 },
);
check(
  'силовой рекорд создаёт одно-подходную запись',
  strengthFromRecord?.exercises[0].sets[0].weight === 120 &&
    strengthFromRecord?.exercises[0].sets[0].reps === 3,
  JSON.stringify(strengthFromRecord?.exercises[0].sets[0]),
);
check(
  'запись из рекорда помечена источником и датой',
  strengthFromRecord?.source === 'profile_record' &&
    Boolean(strengthFromRecord) &&
    progress.localDateKey(Date.parse(strengthFromRecord.startedAt)) === '2026-01-05',
  strengthFromRecord?.startedAt,
);
check(
  'запись из рекорда помнит вариант',
  strengthFromRecord?.exercises[0].variantId ===
    progress.progressVariantId('Жим штанги лёжа', 'strength'),
);

const bodyweightFromRecord = progress.buildWorkoutFromPersonalRecord(
  {
    ...runPersonalRecord,
    id: 'rec_pull',
    title: 'Подтягивания',
    category: 'strength',
    currentBest: '15 повт.',
    recordDate: '2026-01-06',
  },
  progress.createProgressVariant('Подтягивания', 'strength'),
  { currentWeight: 80 },
);
check(
  'рекорд своего веса создаёт запись с повторами',
  bodyweightFromRecord?.exercises[0].sets[0].reps === 15 &&
    bodyweightFromRecord?.exercises[0].sets[0].weight === 0,
  JSON.stringify(bodyweightFromRecord?.exercises[0].sets[0]),
);
check(
  'в записи своего веса зафиксирован вес тела',
  bodyweightFromRecord?.exercises[0].bodyWeightKg === 80,
  String(bodyweightFromRecord?.exercises[0].bodyWeightKg),
);
check(
  'кардио-рекорд не создаёт силовую тренировку',
  progress.buildWorkoutFromPersonalRecord(runPersonalRecord, runVariant) === null,
);

/* 13. Повторные упражнения, дедуп и свой вес после переименования */
const repeatedWorkout = workout({
  id: 'repeat',
  date: '2026-04-01T10:00:00.000Z',
  exercises: [
    exercise('Жим лёжа', [set('r1', 100, 5)]),
    exercise('Жим штанги лёжа', [set('r2', 95, 8), set('r3', 90, 10)]),
  ],
});
const repeatedSeries = progress.buildExerciseSeries([repeatedWorkout], 'Жим лёжа');
check(
  'повторное упражнение в тренировке даёт одну точку',
  repeatedSeries.length === 1,
  String(repeatedSeries.length),
);
check(
  'подходы повторного упражнения суммируются',
  repeatedSeries[0]?.setCount === 3 && repeatedSeries[0]?.repsTotal === 23,
  `${repeatedSeries[0]?.setCount}/${repeatedSeries[0]?.repsTotal}`,
);
check(
  'тоннаж повторного упражнения суммируется',
  repeatedSeries[0]?.tonnage === 100 * 5 + 95 * 8 + 90 * 10,
  String(repeatedSeries[0]?.tonnage),
);

const profilePoint = workout({
  id: 'profile_point',
  date: '2026-04-02T01:00:00.000Z',
  title: 'Рекорд профиля: Жим лёжа',
  exercises: [exercise('Жим лёжа', [set('pp1', 110, 3)])],
});
profilePoint.source = 'profile_record';
const realWorkout = workout({
  id: 'real_workout',
  date: '2026-04-02T10:00:00.000Z',
  title: 'Жим',
  exercises: [exercise('Жим лёжа', [set('rw1', 110, 3), set('rw2', 100, 5)])],
});
realWorkout.source = 'manual';
const dedupedSeries = progress.buildExerciseSeries([profilePoint, realWorkout], 'Жим лёжа', {
  dedupe: true,
});
check(
  'профиль + тренировка склеены по дате и значению',
  dedupedSeries.length === 1,
  String(dedupedSeries.length),
);
check(
  'из дубля остаётся более полная тренировка',
  dedupedSeries[0]?.workoutId === 'real_workout' && dedupedSeries[0]?.setCount === 2,
  `${dedupedSeries[0]?.workoutId}/${dedupedSeries[0]?.setCount}`,
);
const undedupedSeries = progress.buildExerciseSeries([profilePoint, realWorkout], 'Жим лёжа', {
  dedupe: false,
});
check('дедуп можно отключить', undedupedSeries.length === 2, String(undedupedSeries.length));

const renamedPull = progress.createProgressVariant('Турник', 'bodyweight');
check(
  'переименованный вариант своего веса остаётся своим весом',
  progress.bodyweightInfoForVariant(renamedPull)?.defaultFactor === 1,
);
check(
  'bodyweightInfoForExercise учитывает вариант',
  progress.bodyweightInfoForExercise('Турник', renamedPull)?.defaultFactor === 1,
);

const pushVariant = progress.createProgressVariant('Отжимания от пола', 'bodyweight');
const renamedPush = {
  ...pushVariant,
  name: 'Отжимки',
  aliases: ['Отжимания от пола'],
};
check(
  'после переименования отжимания остаются без 1ПМ',
  progress.bodyweightInfoForVariant(renamedPush)?.supportsOneRepMax === false,
);
const manualRenamedPush = progress.buildManualWorkoutRecord({
  exerciseName: 'Отжимки',
  dateKey: '2026-06-01',
  weight: 0,
  reps: 20,
  bodyWeightKg: 80,
  bodyweightFactor: 0.65,
  includeBodyweight: true,
  supportsOneRepMax: false,
});
check(
  'ручные отжимания после переименования не считают 1ПМ',
  manualRenamedPush.exercises[0].sets[0].calculated1RM === 0 &&
    !manualRenamedPush.exercises[0].best1RM,
  String(manualRenamedPush.exercises[0].best1RM),
);
const renamedVariantWorkout = workout({
  id: 'renamed_variant',
  date: '2026-04-03T10:00:00.000Z',
  exercises: [
    {
      ...exercise('Турник', [set('rp1', 10, 5)]),
      variantId: renamedPull.id,
    },
  ],
});
const renamedSeries = progress.buildExerciseSeries([renamedVariantWorkout], 'Турник', {
  variantId: renamedPull.id,
  variant: renamedPull,
  user: { currentWeight: 80 },
});
check(
  'серия своего веса работает после переименования',
  renamedSeries[0]?.bestSetLoadKg === 90,
  String(renamedSeries[0]?.bestSetLoadKg),
);

/* 14. Уникальные id и metric-aware конвертация рекордов */
const manualA = progress.buildManualWorkoutRecord({
  exerciseName: 'Жим лёжа',
  dateKey: '2026-05-01',
  weight: 100,
  reps: 5,
});
const manualB = progress.buildManualWorkoutRecord({
  exerciseName: 'Жим лёжа',
  dateKey: '2026-05-01',
  weight: 100,
  reps: 5,
});
check('ручные записи получают уникальные id', manualA.id !== manualB.id, `${manualA.id}/${manualB.id}`);
const perfA = progress.buildPerformanceEntryFromRecord(runResultRecord, runVariant);
const perfB = progress.buildPerformanceEntryFromRecord(runResultRecord, runVariant);
check(
  'записи кардио из рекорда получают уникальные id',
  perfA.id !== perfB.id,
  `${perfA.id}/${perfB.id}`,
);

const repsAtWeightWorkout = progress.buildWorkoutFromPersonalRecord(
  {
    ...runPersonalRecord,
    id: 'rec_reps_weight',
    title: 'Жим лёжа',
    category: 'strength',
    metric: 'reps_at_weight',
    currentBest: '100 кг × 8',
    numericValue: 8,
    targetWeightKg: 100,
  },
  progress.createProgressVariant('Жим штанги лёжа', 'strength'),
);
check(
  'metric reps_at_weight: вес и повторы из рекорда',
  repsAtWeightWorkout?.exercises[0].sets[0].weight === 100 &&
    repsAtWeightWorkout?.exercises[0].sets[0].reps === 8,
  JSON.stringify(repsAtWeightWorkout?.exercises[0].sets[0]),
);
const tonnageRecordWorkout = progress.buildWorkoutFromPersonalRecord(
  {
    ...runPersonalRecord,
    id: 'rec_tonnage',
    title: 'Жим лёжа',
    category: 'strength',
    metric: 'tonnage',
    currentBest: '5000 кг',
    numericValue: 5000,
  },
  progress.createProgressVariant('Жим штанги лёжа', 'strength'),
);
check('тоннажный рекорд не превращается в фиктивный подход', tonnageRecordWorkout === null);

check(
  'метрики силового ограничены силовыми',
  JSON.stringify(progress.recordMetricsForCategory('strength')) ===
    JSON.stringify(['weight_for_reps', 'reps_at_weight', 'one_rep_max', 'tonnage']),
);
check(
  'кардио не предлагает тоннаж',
  !progress.recordMetricsForCategory('cardio').includes('tonnage'),
);

const scopedCardio = progress.createProgressVariant('Бег 5 км', 'cardio');
const scopedStrength = progress.createProgressVariant('Бег 5 км', 'strength');
check(
  'поиск варианта ограничен видом',
  progress.resolveProgressVariantForKinds(
    [scopedCardio, scopedStrength],
    'Бег 5 км',
    ['cardio'],
  )?.id === scopedCardio.id,
);

/* 15. Backfill старых рекордов профиля */
const legacyRecords = [
  {
    id: 'legacy_strength',
    title: 'Жим лёжа',
    category: 'strength',
    currentBest: '100 кг × 5',
    history: [],
    createdAt: '2026-01-02T10:00:00.000Z',
    updatedAt: '',
  },
  {
    id: 'legacy_cardio',
    title: 'Бег 5 км',
    category: 'cardio',
    currentBest: '25:00, 5 км',
    history: [],
    createdAt: '2026-01-03T10:00:00.000Z',
    updatedAt: '',
  },
];
const backfillFirst = progress.backfillProgressFromPersonalRecords(legacyRecords, [], {
  currentWeight: 80,
});
check(
  'backfill создаёт точки и связи',
  backfillFirst.changed &&
    backfillFirst.workouts.length === 1 &&
    backfillFirst.entries.length === 1 &&
    backfillFirst.records.every((record) => (record.linkedEntryIds || []).length > 0),
);
check(
  'backfill датирует рекорд днём внесения',
  backfillFirst.records[0].recordDate ===
    progress.localDateKey(Date.parse(legacyRecords[0].createdAt)),
  String(backfillFirst.records[0].recordDate),
);
const backfillSecond = progress.backfillProgressFromPersonalRecords(
  backfillFirst.records,
  backfillFirst.variants,
  { currentWeight: 80 },
);
check(
  'повторный backfill идемпотентен',
  !backfillSecond.changed &&
    backfillSecond.workouts.length === 0 &&
    backfillSecond.entries.length === 0,
);

/* 15. Своё тело: классификация своих метрик и нулевые показатели InBody */
const neckMetric = {
  id: 'bm_custom_neck',
  name: 'Обхват шеи',
  unit: 'см',
  isLowerBetter: false,
  values: [],
  createdAt: '2026-01-01T00:00:00.000Z',
};
const glucoseMetric = {
  ...neckMetric,
  id: 'bm_custom_glucose',
  name: 'Глюкоза',
  unit: 'ммоль/л',
};
const bodyMetrics = bodyProgress.listBodyProgressMetrics({
  customMetrics: [neckMetric, glucoseMetric],
});
const neckInfo = bodyMetrics.find((metric) => metric.customMetricId === neckMetric.id);
const glucoseInfo = bodyMetrics.find((metric) => metric.customMetricId === glucoseMetric.id);
check(
  'своя метрика-замер попадает в «Замеры»',
  neckInfo?.group === 'measurements',
  String(neckInfo?.group),
);
check(
  'остальные свои метрики остаются в «Другом»',
  glucoseInfo?.group === 'custom',
  String(glucoseInfo?.group),
);

const zeroWaterUser = {
  inBodyRecords: [
    {
      id: 'ib_zero',
      date: '2026-05-01',
      weightKg: 80,
      skeletalMuscleMassKg: 37,
      bodyFatMassKg: 12,
      bodyFatPercent: 15,
      totalBodyWaterL: 0,
    },
  ],
};
check(
  'нулевая вода не создаёт точку на графике',
  bodyProgress.buildBodyProgressSeries({}, zeroWaterUser, 'body.water').length === 0,
);
const realWaterUser = {
  inBodyRecords: [{ ...zeroWaterUser.inBodyRecords[0], totalBodyWaterL: 42 }],
};
const waterSeries = bodyProgress.buildBodyProgressSeries({}, realWaterUser, 'body.water');
check(
  'реальная вода попадает на график',
  waterSeries.length === 1 && waterSeries[0].value === 42,
  JSON.stringify(waterSeries),
);

const sameDayProfile = {
  measurements: [{ id: 'm1', date: '2026-05-02', weightKg: 82, createdAt: '' }],
};
const sameDayUser = {
  inBodyRecords: [
    {
      id: 'ib1',
      date: '2026-05-02',
      weightKg: 80.5,
      skeletalMuscleMassKg: 37,
      bodyFatMassKg: 12,
      bodyFatPercent: 15,
    },
  ],
};
const weightSeries = bodyProgress.buildBodyProgressSeries(
  sameDayProfile,
  sameDayUser,
  'body.weight',
);
check(
  'InBody важнее замера за ту же дату',
  weightSeries.length === 1 && weightSeries[0].value === 80.5,
  JSON.stringify(weightSeries),
);

/* 16. Метрики комплексов, дубли, условия и общий прогресс */
const pullDipVariant = progress.createProgressVariant('Подтягивания + Брусья', 'complex');
const pullDipEntry = (id, timeSeconds, rounds, pull, dip, addedPull) => ({
  id,
  variantId: pullDipVariant.id,
  variantName: pullDipVariant.name,
  kind: 'complex',
  date: '2026-06-01',
  timeSeconds,
  rounds,
  source: 'manual',
  createdAt: `2026-06-01T10:0${id.slice(-1)}:00.000Z`,
  components: [
    {
      id: `${id}_p`,
      kind: 'bodyweight',
      name: 'Подтягивания',
      totalReps: pull,
      ...(addedPull ? { addedWeightKg: addedPull } : {}),
    },
    { id: `${id}_d`, kind: 'bodyweight', name: 'Брусья', totalReps: dip },
  ],
});
const pullDipBase = pullDipEntry('e1', 320, 3, 15, 30);
const pullDipFaster = pullDipEntry('e2', 300, 3, 15, 30);
const pullDipImproved = pullDipEntry('e3', 300, 3, 20, 40);
const pullDipWeighted = pullDipEntry('e4', 300, 3, 15, 30, 10);
const pullDipEntries = [pullDipBase, pullDipFaster, pullDipImproved, pullDipWeighted];
const pullDipMetrics = progress.performanceChartMetrics(pullDipEntries, pullDipVariant);
check(
  'комплекс: нет дистанции и темпа',
  !pullDipMetrics.some((metric) => metric.kind === 'distance' || metric.kind === 'pace'),
  pullDipMetrics.map((metric) => metric.id).join(','),
);
check(
  'комплекс: есть время, раунды и повторения по упражнениям',
  ['time', 'rounds'].every((id) => pullDipMetrics.some((metric) => metric.id === id)) &&
    pullDipMetrics.some((metric) => metric.id.startsWith('reps:')),
  pullDipMetrics.map((metric) => metric.id).join(','),
);
check(
  'комплекс: доп. вес появляется только после ввода',
  pullDipMetrics.some((metric) => metric.id.startsWith('added:')),
  pullDipMetrics.map((metric) => metric.id).join(','),
);
check(
  'комплекс: есть общий прогресс',
  pullDipMetrics.some((metric) => metric.id === 'overall'),
  pullDipMetrics.map((metric) => metric.id).join(','),
);

const pullKey = progress.canonicalExerciseKey('Подтягивания');
const pullReps = pullDipMetrics.find((metric) => metric.id === `reps:${pullKey}`);
check(
  'повторения подтягиваний растут 15 → 20',
  progress.performanceChartMetricValue(pullDipBase, pullReps, pullDipVariant) === 15 &&
    progress.performanceChartMetricValue(pullDipImproved, pullReps, pullDipVariant) === 20,
);
const pullAdded = pullDipMetrics.find((metric) => metric.id === `added:${pullKey}`);
check(
  'доп. вес 0 → 10 кг не теряется',
  progress.performanceChartMetricValue(pullDipBase, pullAdded, pullDipVariant) === 0 &&
    progress.performanceChartMetricValue(pullDipWeighted, pullAdded, pullDipVariant) === 10,
);
check(
  'дубль отличается по составу, а не только по времени',
  progress.performanceEntrySignature(pullDipFaster) !==
    progress.performanceEntrySignature(pullDipImproved) &&
    progress.buildPerformanceSeries(
      [pullDipFaster, pullDipImproved],
      pullDipVariant.id,
      pullDipVariant,
    ).length === 2,
  JSON.stringify([
    progress.performanceEntrySignature(pullDipFaster),
    progress.performanceEntrySignature(pullDipImproved),
  ]),
);
check(
  'улучшение повторов и доп. вес не меняют формат комплекса',
  progress.performanceStructureSignature(pullDipBase) ===
    progress.performanceStructureSignature(pullDipImproved) &&
    progress.performanceStructureSignature(pullDipBase) ===
      progress.performanceStructureSignature(pullDipWeighted),
);
const noTimeEntry = { ...pullDipBase, timeSeconds: undefined };
check(
  'комплекс без времени — другой формат',
  progress.performanceStructureSignature(pullDipBase) !==
    progress.performanceStructureSignature(noTimeEntry),
);

const overallSeries = progress.buildPerformanceOverallSeries(
  [pullDipBase, pullDipFaster, pullDipImproved],
  pullDipVariant,
);
check(
  'общий прогресс: первая точка 100%, улучшение повторов 133,3%',
  overallSeries[0]?.value === 100 &&
    overallSeries[1]?.value === 100 &&
    overallSeries[2]?.value === 133.3,
  overallSeries.map((point) => point.value).join(','),
);
const conditions = progress.performanceEntryConditions(pullDipBase);
check(
  'условия показывают круги, упражнения и время',
  conditions.summary.includes('3 круга') &&
    conditions.summary.includes('Подтягивания 15') &&
    conditions.summary.includes('5:20'),
  conditions.summary,
);
check(
  'название варианта получает суффикс формата',
  progress
    .suggestProgressVariantName('Подтягивания + Брусья', 'на время', [pullDipVariant], 'complex')
    .includes('на время'),
);

const projected = trainingSessions.performanceEntryToWorkoutRecord(
  pullDipBase,
  pullDipVariant,
  { currentWeight: 80 },
);
check(
  'проекция комплекса создаёт тренировку в истории',
  projected.source === 'performance' &&
    projected.exercises.length === 2 &&
    projected.exercises[0].sets.length === 3 &&
    projected.exercises[0].sets[0].reps === 15,
  JSON.stringify({
    source: projected.source,
    exercises: projected.exercises.map((exercise) => ({
      name: exercise.name,
      sets: exercise.sets.length,
      reps: exercise.sets[0]?.reps,
    })),
  }),
);
const mergedSessions = trainingSessions.mergeTrainingSessions(
  [],
  pullDipEntries,
  [pullDipVariant],
  { currentWeight: 80 },
);
check(
  'единая история включает все записи комплекса',
  mergedSessions.length === pullDipEntries.length,
  String(mergedSessions.length),
);

if (failures > 0) {
  console.error(`\n${failures} проверок не прошло`);
  process.exit(1);
}
console.log('\nВсе проверки прогресса прошли');
