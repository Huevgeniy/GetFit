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
    '--esModuleInterop',
    '--skipLibCheck',
    '--lib', 'es2022,dom',
    '--rootDir', 'src',
    'src/lib/progress.ts',
  ],
  { stdio: 'inherit' },
);
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }), 'utf-8');

const require_ = createRequire(import.meta.url);
const progress = require_(path.join(outDir, 'lib', 'progress.js'));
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

if (failures > 0) {
  console.error(`\n${failures} проверок не прошло`);
  process.exit(1);
}
console.log('\nВсе проверки прогресса прошли');
