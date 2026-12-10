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
