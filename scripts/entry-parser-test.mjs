/**
 * Проверка локального разбора текста: комплексы, тренировки и замеры.
 * Запуск: node scripts/entry-parser-test.mjs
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
const outDir = path.join(projectRoot, '.tmp-entry-parser');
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
    'src/lib/entryParser.ts',
  ],
  { stdio: 'inherit' },
);
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }), 'utf-8');

const require_ = createRequire(import.meta.url);
const { parseEntryText } = require_(path.join(outDir, 'lib', 'entryParser.js'));

// Живой случай из скриншота: два упражнения через запятую, время словами.
const commaComplex = parseEntryText(
  'сделал комплекс 100 брусьев, 50 подтягиваний за 5 минут',
  'performance',
);
check('комплекс с запятой распознан', commaComplex.kind === 'complex', commaComplex.kind);
check(
  'оба упражнения комплекса на месте',
  commaComplex.components?.length === 2 &&
    commaComplex.components[0].name === 'Брусья' &&
    commaComplex.components[0].totalReps === 100 &&
    commaComplex.components[1].name === 'Подтягивания' &&
    commaComplex.components[1].totalReps === 50,
  JSON.stringify(commaComplex.components),
);
check('время «5 минут» разобрано', commaComplex.timeSeconds === 300, String(commaComplex.timeSeconds));
check(
  'название собрано из упражнений',
  commaComplex.variantName === 'Брусья + Подтягивания',
  String(commaComplex.variantName),
);

// Старый сценарий не должен сломаться.
const andComplex = parseEntryText(
  'комплекс 100 отжиманий и 50 подтягиваний за 12:30, 3 круга',
  'performance',
);
check(
  'комплекс через «и» по-прежнему работает',
  andComplex.kind === 'complex' &&
    andComplex.components?.length === 2 &&
    andComplex.components[0].totalReps === 100 &&
    andComplex.components[1].totalReps === 50 &&
    andComplex.timeSeconds === 750 &&
    andComplex.rounds === 3,
  JSON.stringify(andComplex),
);

// Десятичная запятая не должна разрезать упражнение.
const workout = parseEntryText('жим 82,5 на 8, 3 подхода', 'workout');
check('десятичная запятая не ломает тренировку', workout.kind === 'workout', workout.kind);
check(
  'жим разобран с весом и подходами',
  workout.exercises?.[0]?.name === 'Жим' &&
    workout.exercises[0].sets.length === 3 &&
    workout.exercises[0].sets[0].weightKg === 82.5 &&
    workout.exercises[0].sets[0].reps === 8,
  JSON.stringify(workout.exercises),
);

// Живой случай: последовательность подходов, отдых и доп. вес.
const setSequence = parseEntryText(
  'сделал 3 подхода подтягиваний с 30 кг, 4мин отдых, 1 подход 10 раз, потом 7 и потом 6',
  'workout',
);
check(
  'последовательность подходов 10/7/6 разобрана',
  setSequence.kind === 'workout' &&
    setSequence.exercises?.[0]?.name === 'Подтягивания' &&
    setSequence.exercises[0].sets.length === 3 &&
    setSequence.exercises[0].sets.map((set) => set.reps).join('/') === '10/7/6',
  JSON.stringify(setSequence.exercises),
);
check(
  'доп. вес 30 кг попал в каждый подход',
  setSequence.exercises?.[0]?.sets.every((set) => set.weightKg === 30),
  JSON.stringify(setSequence.exercises?.[0]?.sets),
);
check(
  'отдых 4 мин стал отдыхом, а не длительностью',
  setSequence.exercises?.[0]?.sets.every((set) => set.restSeconds === 240) &&
    setSequence.durationMinutes === undefined,
  JSON.stringify({ duration: setSequence.durationMinutes, sets: setSequence.exercises?.[0]?.sets }),
);

const setSlash = parseEntryText('подтягивания 3 подхода: 10/8/6', 'workout');
check(
  'подходы через слэш не превращаются в дату',
  setSlash.date === undefined &&
    setSlash.exercises?.[0]?.sets.map((set) => set.reps).join('/') === '10/8/6',
  JSON.stringify({ date: setSlash.date, sets: setSlash.exercises?.[0]?.sets }),
);

const singleComplex = parseEntryText('100 подтягиваний за 5 минут', 'performance');
check(
  'одиночное упражнение на время — комплекс',
  singleComplex.kind === 'complex' &&
    singleComplex.components?.[0]?.name === 'Подтягивания' &&
    singleComplex.components[0].totalReps === 100 &&
    singleComplex.timeSeconds === 300,
  JSON.stringify(singleComplex),
);

const cardioOnly = parseEntryText('бег 5 км за 25 минут', 'performance');
check(
  'бег остаётся кардио',
  cardioOnly.kind === 'cardio' && cardioOnly.distanceM === 5000 && cardioOnly.timeSeconds === 1500,
  JSON.stringify(cardioOnly),
);

// Живые случаи из скриншотов: «+» и упражнения без разделителя.
const plusComplex = parseEntryText(
  'сделал жим 100кг на 10 раз + брусья 60кг 10 раз 3 круга отдых 5 минут',
  'performance',
);
check(
  'комплекс через «+» сохраняет оба упражнения',
  plusComplex.kind === 'complex' &&
    plusComplex.components?.length === 2 &&
    plusComplex.components[0].name === 'Жим' &&
    plusComplex.components[0].weightKg === 100 &&
    plusComplex.components[0].totalReps === 10 &&
    plusComplex.components[1].name === 'Брусья' &&
    plusComplex.components[1].addedWeightKg === 60 &&
    plusComplex.components[1].totalReps === 10,
  JSON.stringify(plusComplex.components),
);
check(
  'круги и отдых не стали общим временем',
  plusComplex.rounds === 3 &&
    plusComplex.restSeconds === 300 &&
    plusComplex.timeSeconds === undefined,
  JSON.stringify({
    rounds: plusComplex.rounds,
    rest: plusComplex.restSeconds,
    time: plusComplex.timeSeconds,
  }),
);

const plusBodyweight = parseEntryText(
  'комплекс 50 подтягиваний + 100 брусьев за 5 минут 20 секунд',
  'performance',
);
check(
  '«50 подтягиваний + 100 брусьев» — оба упражнения',
  plusBodyweight.components?.length === 2 &&
    plusBodyweight.components[0].totalReps === 50 &&
    plusBodyweight.components[1].totalReps === 100 &&
    plusBodyweight.timeSeconds === 320,
  JSON.stringify(plusBodyweight),
);

const adjacentComplex = parseEntryText(
  'комплекс 3 круга 15 подтягиваний 30 брусьев за 5 минут 20 секунд',
  'performance',
);
check(
  'упражнения без «и» и запятой делятся',
  adjacentComplex.components?.length === 2 &&
    adjacentComplex.components[0].totalReps === 15 &&
    adjacentComplex.components[1].totalReps === 30 &&
    adjacentComplex.rounds === 3 &&
    adjacentComplex.timeSeconds === 320,
  JSON.stringify(adjacentComplex),
);

// Замеры: несколько показателей в одной строке.
const measurement = parseEntryText('вес 82, талия 80, грудь 105, шея 38', 'measurement');
check(
  'замеры разобраны',
  measurement.kind === 'measurement' &&
    measurement.measurements?.weightKg === 82 &&
    measurement.measurements?.waistCm === 80 &&
    measurement.measurements?.chestCm === 105 &&
    measurement.measurements?.neckCm === 38,
  JSON.stringify(measurement.measurements),
);

console.log(`\n${failures === 0 ? 'РАЗБОР ТЕКСТА КОРРЕКТЕН' : `ПРОВАЛОВ: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
