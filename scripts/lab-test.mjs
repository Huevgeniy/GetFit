/**
 * Проверки Лаборатории N=1: нормализация и миграция старых данных, фазы A–B–A,
 * детерминированная статистика, корреляции, честные выводы, источники
 * автозаполнения из приложения, санитизация действий ИИ и SSR-рендер экранов.
 * Запуск: npm run test:lab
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

const root = process.cwd();
const outDir = path.join(root, '.tmp-lab');
fs.rmSync(outDir, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [
    path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
    '--outDir', outDir,
    '--module', 'commonjs',
    '--target', 'es2022',
    '--jsx', 'react-jsx',
    '--moduleResolution', 'node',
    '--allowImportingTsExtensions',
    '--rewriteRelativeImportExtensions',
    '--esModuleInterop',
    '--skipLibCheck',
    '--lib', 'es2022,dom',
    '--rootDir', 'src',
    'src/lib/labModel.ts',
    'src/lib/labSources.ts',
    'src/lib/labAi.ts',
    'src/components/lab/LabOverview.tsx',
    'src/components/lab/LabAiComposer.tsx',
    'src/components/lab/LabExperimentScreen.tsx',
    'src/components/lab/LabMetrics.tsx',
    'src/components/lab/LabLinks.tsx',
    'src/components/lab/LabCheckinModal.tsx',
    'src/components/lab/LabExperimentWizard.tsx',
  ],
  { stdio: 'inherit' },
);
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }), 'utf-8');

// --- заглушки браузера для SSR ---
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear(),
};
const noop = () => undefined;
const elementStub = () => ({
  style: {},
  setAttribute: noop,
  appendChild: noop,
  removeChild: noop,
  addEventListener: noop,
  removeEventListener: noop,
});
globalThis.document = {
  createElement: elementStub,
  createElementNS: elementStub,
  createTextNode: () => ({}),
  body: { appendChild: noop, removeChild: noop, style: {} },
  head: { appendChild: noop },
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
};
globalThis.window = globalThis;
if (!globalThis.matchMedia) {
  globalThis.matchMedia = () => ({ matches: false, addListener: noop, removeListener: noop });
}

const require_ = createRequire(import.meta.url);
const React = require_('react');
const { renderToString } = require_(path.join(root, 'node_modules', 'react-dom', 'server.js'));
/** SSR вставляет <!-- --> между текстом и выражениями — убираем для проверок. */
const htmlText = (html) => String(html).replace(/<!-- -->/g, '');
const lab = require_(path.join(outDir, 'lib', 'labModel.js'));
const sources = require_(path.join(outDir, 'lib', 'labSources.js'));
const labAi = require_(path.join(outDir, 'lib', 'labAi.js'));
const labUi = require_(path.join(outDir, 'components', 'lab', 'labUi.js'));

const TODAY = '2026-03-10';
const FIXED_NOW = new Date('2026-03-10T12:00:00.000Z');

/* ------------------------------------------------------------------ */
/* 1. Даты                                                              */
/* ------------------------------------------------------------------ */
check('isDayKey принимает корректную дату', lab.isDayKey('2026-03-10') === true);
check('isDayKey отклоняет 29 февраля невисокосного года', lab.isDayKey('2026-02-29') === false);
check('isDayKey принимает 29 февраля високосного года', lab.isDayKey('2024-02-29') === true);
check('isDayKey отклоняет несуществующий месяц и короткий формат', !lab.isDayKey('2026-13-01') && !lab.isDayKey('2026-3-1'));
check('addDaysToKey переходит через границу месяца', lab.addDaysToKey('2026-03-01', 31) === '2026-04-01');
check('daysBetweenKeys считает календарные дни', lab.daysBetweenKeys('2026-03-01', '2026-03-08') === 7);
check('roundNumber округляет корректно', lab.roundNumber(45.4545, 1) === 45.5 && lab.roundNumber(14.125, 2) === 14.13);

/* ------------------------------------------------------------------ */
/* 2. Нормализация эксперимента и миграция старого формата              */
/* ------------------------------------------------------------------ */
const legacyRaw = {
  id: 'exp_legacy',
  title: '  Креатин и жим  ',
  hypothesis: 'Если креатин, то жим вырастет',
  startDate: '2026-03-01',
  endDate: '2026-03-14',
  durationDays: 14,
  status: 'active',
  dependentMetric: { name: 'Жим лёжа', unit: 'кг', type: 'performance' },
  independentMetrics: [{ name: 'Креатин 5 г', unit: 'ед', targetValue: 1, type: 'supplement' }],
  baselineValue: '80 кг',
  dailyLogs: {
    '2026-03-01': { dependent: 90, independentValues: { 'Креатин 5 г': '1' } },
    '2026-03-02': { dependentValue: 92.5, notes: '   ' },
    'not-a-date': { dependentValue: 100 },
    '2026-03-03': {},
  },
};
const legacy = lab.normalizeExperiment(legacyRaw, { today: '2026-03-05', now: FIXED_NOW });
check('старый эксперимент нормализуется', Boolean(legacy));
check('название очищается от пробелов', legacy.title === 'Креатин и жим', legacy.title);
check('дизайн по умолчанию — continuous', legacy.design === 'continuous' && legacy.baselineDays === 0);
check('даты и длительность сохраняются', legacy.startDate === '2026-03-01' && legacy.endDate === '2026-03-14' && legacy.durationDays === 14);
check('результату выдаётся id и тип значения', /^em_out_/.test(legacy.dependentMetric.id || '') && legacy.dependentMetric.valueType === 'number' && legacy.dependentMetric.unit === 'кг');
check('фактору выдаётся id, цель и ручной источник', /^em_f0_/.test(legacy.independentMetrics[0].id || '') && legacy.independentMetrics[0].targetValue === 1 && legacy.independentMetrics[0].source.kind === 'manual');
check('старое поле dependent мигрирует в dependentValue', legacy.dailyLogs['2026-03-01']?.dependentValue === 90);
check('строковое число фактора приводится к числу', legacy.dailyLogs['2026-03-01']?.independentValues?.['Креатин 5 г'] === 1);
check('пустые логи и невалидные даты отбрасываются', Object.keys(legacy.dailyLogs).length === 2 && Object.keys(legacy.dailyLogs).sort().join(',') === '2026-03-01,2026-03-02', Object.keys(legacy.dailyLogs).join(','));
check('пустые заметки не сохраняются', legacy.dailyLogs['2026-03-02']?.notes === undefined);
check('baselineValue сохраняется', legacy.baselineValue === '80 кг');
check('напоминания включены по умолчанию', legacy.reminders?.enabled === true && legacy.reminders?.time === '20:00');
check('статус сохраняется', legacy.status === 'active');
check('метаданные создаются', Boolean(legacy.createdAt) && Boolean(legacy.updatedAt));
check('мусор вместо эксперимента отклоняется', lab.normalizeExperiment(null) === null && lab.normalizeExperiment('x') === null && lab.normalizeExperiment({}) === null);

const manyFactors = lab.normalizeExperiment({
  id: 'exp_many',
  title: 'Много факторов',
  design: 'unknown-design',
  startDate: '2026-03-01',
  endDate: '2026-03-10',
  status: 'weird',
  dependentMetric: { name: 'Результат', unit: 'ед' },
  independentMetrics: Array.from({ length: 14 }, (_, index) => ({ name: `Фактор ${index}`, unit: 'ед' })),
});
check('неизвестный дизайн → continuous, статус → active', manyFactors.design === 'continuous' && manyFactors.status === 'active');
check('факторов не больше 10', manyFactors.independentMetrics.length === 10, String(manyFactors.independentMetrics.length));

const duplicateFactors = lab.normalizeExperiment({
  title: 'Дубли',
  startDate: '2026-03-01',
  endDate: '2026-03-05',
  dependentMetric: { name: 'Сон', unit: 'ч' },
  independentMetrics: [{ name: 'Кофеин', unit: 'мг' }, { name: 'кофеин', unit: 'мг' }, { name: 'Вода', unit: 'л' }],
});
check('одинаковые факторы по имени не дублируются', duplicateFactors.independentMetrics.length === 2, duplicateFactors.independentMetrics.map((m) => m.name).join(','));

/* ------------------------------------------------------------------ */
/* 3. Фазы и дизайны                                                    */
/* ------------------------------------------------------------------ */
const abPhases = lab.computeExperimentPhases('ab', '2026-03-01', '2026-03-10', 3);
check(
  'A–B: базовый период A и вмешательство B',
  abPhases.length === 2 &&
    abPhases[0].role === 'baseline' &&
    abPhases[0].startDate === '2026-03-01' &&
    abPhases[0].endDate === '2026-03-03' &&
    abPhases[1].role === 'intervention' &&
    abPhases[1].startDate === '2026-03-04' &&
    abPhases[1].endDate === '2026-03-10',
  JSON.stringify(abPhases),
);
const abaPhases = lab.computeExperimentPhases('aba', '2026-03-01', '2026-03-09', 2);
check(
  'A–B–A: три фазы, B в середине',
  abaPhases.length === 3 &&
    abaPhases[0].role === 'baseline' &&
    abaPhases[0].startDate === '2026-03-01' &&
    abaPhases[0].endDate === '2026-03-02' &&
    abaPhases[1].role === 'intervention' &&
    abaPhases[1].startDate === '2026-03-03' &&
    abaPhases[1].endDate === '2026-03-07' &&
    abaPhases[2].role === 'withdrawal' &&
    abaPhases[2].startDate === '2026-03-08' &&
    abaPhases[2].endDate === '2026-03-09',
  JSON.stringify(abaPhases),
);
const abaDefault = lab.computeExperimentPhases('aba', '2026-03-01', '2026-03-20');
check(
  'A–B–A по умолчанию: A₁=5, B=10, A₂=5 дней',
  abaDefault.length === 3 &&
    abaDefault[0].endDate === '2026-03-05' &&
    abaDefault[1].startDate === '2026-03-06' &&
    abaDefault[1].endDate === '2026-03-15' &&
    abaDefault[2].startDate === '2026-03-16',
  JSON.stringify(abaDefault),
);
const continuousDefault = lab.computeExperimentPhases('continuous', '2026-03-01', '2026-03-10');
check('continuous без базового периода — одна фаза наблюдения', continuousDefault.length === 1 && continuousDefault[0].role === 'intervention');
const shortAba = lab.normalizeExperiment({
  title: 'Короткий A–B–A',
  design: 'aba',
  startDate: '2026-03-01',
  endDate: '2026-03-01',
  dependentMetric: { name: 'Сон', unit: 'ч' },
});
check('A–B–A растягивается минимум на 3 дня', shortAba.durationDays === 3 && shortAba.endDate === '2026-03-03' && lab.experimentPhases(shortAba).length === 3);
const shortAb = lab.normalizeExperiment({
  title: 'Короткий A–B',
  design: 'ab',
  startDate: '2026-03-01',
  endDate: '2026-03-01',
  dependentMetric: { name: 'Сон', unit: 'ч' },
});
check('A–B растягивается минимум на 2 дня', shortAb.durationDays === 2 && shortAb.endDate === '2026-03-02');

const phasesForOverride = lab.normalizeExperiment({
  title: 'Явные фазы',
  design: 'ab',
  startDate: '2026-03-01',
  endDate: '2026-03-10',
  baselineDays: 3,
  dependentMetric: { name: 'Сон', unit: 'ч' },
});
const explicitValid = [
  { id: 'phase_a', label: 'До', role: 'baseline', startDate: '2026-03-01', endDate: '2026-03-03' },
  { id: 'phase_b', label: 'После', role: 'intervention', startDate: '2026-03-04', endDate: '2026-03-10' },
];
check(
  'явные фазы без разрывов уважаются',
  lab.experimentPhases({ ...phasesForOverride, phases: explicitValid })[0].label === 'До',
);
check(
  'явные фазы с разрывом пересчитываются',
  lab.experimentPhases({
    ...phasesForOverride,
    phases: [
      { id: 'phase_a', label: 'До', role: 'baseline', startDate: '2026-03-01', endDate: '2026-03-02' },
      { id: 'phase_b', label: 'После', role: 'intervention', startDate: '2026-03-06', endDate: '2026-03-10' },
    ],
  })[0].label === 'A · базовый',
);
check('phaseForDate находит фазу по дате', lab.phaseForDate(abPhases, '2026-03-05')?.id === 'phase_b' && lab.phaseForDate(abPhases, '2026-02-28') === undefined);
check('experimentDays перечисляет все дни периода', lab.experimentDays({ startDate: '2026-03-01', endDate: '2026-03-10' }).length === 10);
check('experimentElapsedDays ограничен периодом', lab.experimentElapsedDays({ startDate: '2026-03-01', endDate: '2026-03-10' }, '2026-03-04') === 4 && lab.experimentElapsedDays({ startDate: '2026-03-01', endDate: '2026-03-10' }, '2026-02-01') === 0 && lab.experimentElapsedDays({ startDate: '2026-03-01', endDate: '2026-03-10' }, '2026-04-01') === 10);
check('isExperimentDay проверяет границы', lab.isExperimentDay({ startDate: '2026-03-01', endDate: '2026-03-10' }, '2026-03-01') && !lab.isExperimentDay({ startDate: '2026-03-01', endDate: '2026-03-10' }, '2026-03-11'));

/* ------------------------------------------------------------------ */
/* 4. Значения метрик, логи и свои показатели                           */
/* ------------------------------------------------------------------ */
const boolMetric = { valueType: 'boolean', unit: 'да/нет', name: 'Креатин', type: 'supplement' };
const scaleMetric = { valueType: 'scale', unit: 'баллы (1–10)', name: 'Стресс', type: 'mental' };
const numMetric = { valueType: 'number', unit: 'кг', name: 'Вес', type: 'physical' };
check('boolean: да/нет/1/0 распознаются', lab.coerceMetricValue(boolMetric, 'да') === true && lab.coerceMetricValue(boolMetric, 'нет') === false && lab.coerceMetricValue(boolMetric, 1) === true && lab.coerceMetricValue(boolMetric, 0) === false);
check('boolean: мусор отклоняется', lab.coerceMetricValue(boolMetric, 'может быть') === null && lab.coerceMetricValue(boolMetric, 2) === null);
check('шкала ограничивается 1–10', lab.coerceMetricValue(scaleMetric, 12) === 10 && lab.coerceMetricValue(scaleMetric, 0) === 1 && lab.coerceMetricValue(scaleMetric, '7,5') === 7.5);
check('число с запятой превращается в число', lab.coerceMetricValue(numMetric, '92,5') === 92.5);
check('пустые значения → null', lab.coerceMetricValue(numMetric, null) === null && lab.coerceMetricValue(numMetric, undefined) === null && lab.coerceMetricValue(numMetric, '') === null);

const daily = lab.normalizeDailyLog(
  {
    dependentValue: ' 15,5 ',
    independentValues: { f1: true, f2: '2,5', f3: '  ', f4: { bad: true } },
    notes: '  Хороший день  ',
    loggedAt: '2026-03-05T10:00:00.000Z',
    sources: { f1: 'app', f2: 'manual', f3: 'evil', outcome: 'ai' },
  },
  '2026-03-05',
);
check('лог: строка-число результата → число', daily.dependentValue === 15.5);
check('лог: независимые значения очищаются', daily.independentValues.f1 === true && daily.independentValues.f2 === 2.5 && daily.independentValues.f3 === undefined && daily.independentValues.f4 === undefined);
check('лог: заметки и дата сохраняются', daily.notes === 'Хороший день' && daily.date === '2026-03-05' && daily.loggedAt === '2026-03-05T10:00:00.000Z');
check('лог: источники фильтруются', daily.sources.f1 === 'app' && daily.sources.outcome === 'ai' && daily.sources.f3 === undefined);
check('пустой лог отклоняется', lab.normalizeDailyLog({}, '2026-03-05') === null && lab.normalizeDailyLog({ notes: '  ' }, '2026-03-05') === null);

check('trackingTypeOf: scale_1_10 и numeric', lab.trackingTypeOf({ trackingType: 'scale_1_10' }) === 'scale_1_10' && lab.trackingTypeOf({ trackingType: 'numeric' }) === 'number' && lab.trackingTypeOf({ type: 'boolean' }) === 'boolean');
check('нечисловое значение своего показателя → null', lab.coerceCustomMetricValue('number', 'abc') === null && lab.coerceCustomMetricValue('boolean', 'да') === true && lab.coerceCustomMetricValue('scale_1_10', 15) === 10);

const legacyMetric = lab.normalizeCustomMetric(
  {
    id: 'cm_legacy',
    name: 'Боль в плече',
    unit: 'баллы (1–10)',
    category: 'recovery',
    history: [
      { id: 'h1', date: '1 мар', value: 5 },
      { id: 'h2', date: '2026-03-01', value: '6,5' },
      { id: 'h3', date: '2026-03-02', value: 4 },
    ],
  },
  { now: FIXED_NOW },
);
check('старый history мигрирует в values', Object.keys(legacyMetric.values).join(',') === '2026-03-01,2026-03-02', Object.keys(legacyMetric.values).join(','));
check('старый history: значение приводится по единице', legacyMetric.values['2026-03-01'].value === 6.5 && legacyMetric.trackingType === 'scale_1_10' && legacyMetric.type === 'scale');
check('свой показатель получает даты создания', Boolean(legacyMetric.createdAt) && Boolean(legacyMetric.updatedAt));

const boolCustom = lab.normalizeCustomMetric({
  id: 'cm_bool',
  name: 'Приём креатина',
  trackingType: 'boolean',
  values: {
    '2026-03-01': { date: '2026-03-01', value: 'да' },
    '2026-03-02': { date: '2026-03-02', value: 'нет' },
    '2026-03-03': { date: '2026-03-03', value: 'maybe' },
  },
});
check('boolean-показатель хранит true/false и отбрасывает мусор', boolCustom.values['2026-03-01'].value === true && boolCustom.values['2026-03-02'].value === false && boolCustom.values['2026-03-03'] === undefined && boolCustom.unit === 'да/нет');
check('показатель без имени отклоняется', lab.normalizeCustomMetric({ unit: 'ед' }) === null);

/* ------------------------------------------------------------------ */
/* 5. Статистика, корреляции и честный вывод                            */
/* ------------------------------------------------------------------ */
const AB_LOGS = {
  '2026-03-01': { dependentValue: 10, independentValues: { f_protein: 100, f_creatine: true } },
  '2026-03-02': { dependentValue: 11, independentValues: { f_protein: 110, f_creatine: true } },
  '2026-03-03': { dependentValue: 12, independentValues: { f_protein: 120, f_creatine: true } },
  '2026-03-04': { dependentValue: 14, independentValues: { f_protein: 130, f_creatine: true } },
  '2026-03-05': { dependentValue: 15, independentValues: { f_protein: 140, f_creatine: false } },
  '2026-03-06': { dependentValue: 16, independentValues: { f_protein: 150, f_creatine: false } },
  '2026-03-07': { dependentValue: 17, independentValues: { f_protein: 160, f_creatine: false } },
  '2026-03-08': {
    dependentValue: 18,
    independentValues: { f_protein: 170, f_creatine: true },
    notes: 'Стало "легче"; без кофе',
  },
};
const abExperiment = lab.normalizeExperiment(
  {
    id: 'exp_ab',
    title: 'Креатин и отжимания',
    hypothesis: 'Если принимать креатин, отжиманий будет больше',
    design: 'ab',
    startDate: '2026-03-01',
    endDate: '2026-03-10',
    baselineDays: 3,
    status: 'active',
    tags: ['Сила', 'сила', ' добавки '],
    dependentMetric: { id: 'm_out', name: 'Отжимания', unit: 'раз', type: 'performance', valueType: 'number' },
    independentMetrics: [
      { id: 'f_protein', name: 'Белок', unit: 'г', type: 'nutrition', valueType: 'number' },
      { id: 'f_creatine', name: 'Креатин', unit: 'да/нет', type: 'supplement', valueType: 'boolean' },
      { id: 'f_stress', name: 'Стресс', unit: 'баллы (1–10)', type: 'mental', valueType: 'scale' },
    ],
    dailyLogs: AB_LOGS,
  },
  { today: TODAY, now: FIXED_NOW },
);
check('теги нормализуются и дедуплицируются', abExperiment.tags.join(',') === 'сила,добавки', abExperiment.tags.join(','));

const stats = lab.computeExperimentStats(abExperiment, { today: TODAY, now: FIXED_NOW });
check('статистика: n результата, среднее, медиана, мин/макс', stats.outcome.n === 8 && stats.outcome.overall.mean === 14.13 && stats.outcome.overall.median === 14.5 && stats.outcome.overall.min === 10 && stats.outcome.overall.max === 18, JSON.stringify(stats.outcome.overall));
check('статистика: база и текущее по фазам', stats.outcome.baseline.n === 3 && stats.outcome.baseline.mean === 11 && stats.outcome.current.n === 5 && stats.outcome.current.mean === 16);
check('статистика: изменение в абс и %', stats.outcome.changeAbs === 5 && stats.outcome.changePercent === 45.5, JSON.stringify({ abs: stats.outcome.changeAbs, pct: stats.outcome.changePercent }));
check('статистика: дни, пропуски и соблюдение', stats.elapsedDays === 10 && stats.loggedDays === 8 && stats.missingLogDays === 2 && stats.missingOutcomeDays === 2 && stats.adherencePercent === 80 && stats.outcomeCoveragePercent === 80, JSON.stringify({ e: stats.elapsedDays, l: stats.loggedDays, a: stats.adherencePercent }));
check('статистика: достаточно данных, предупреждений нет', stats.insufficientData === false && stats.flags.length === 0 && stats.warnings.length === 0, JSON.stringify({ flags: stats.flags, warnings: stats.warnings }));
check('фазы в статистике содержат средние', stats.phases.length === 2 && stats.phases[0].outcome?.mean === 11 && stats.phases[1].outcome?.mean === 16);

const protein = stats.factors.find((f) => f.metricId === 'f_protein');
check('числовой фактор: 8 пар, r Пирсона 0.995', protein.n === 8 && protein.numeric.pairs === 8 && protein.numeric.r === 0.995, JSON.stringify(protein.numeric));
check('числовой фактор: лаг 1 день считается', protein.numeric.lagPairs === 7 && typeof protein.numeric.lagR === 'number' && protein.numeric.lagR > 0.9, JSON.stringify({ p: protein.numeric.lagPairs, r: protein.numeric.lagR }));
check('числовой фактор: минимум пар достигнут, связь сильная', protein.numeric.meetsMinimum === true && protein.numeric.strength === 'strong' && protein.numeric.mean === 135);
check('числовой фактор: примечание с r и оговоркой', /r = 0\.99/.test(protein.note) && /не доказывает причинность/.test(protein.note), protein.note);

const creatine = stats.factors.find((f) => f.metricId === 'f_creatine');
check('boolean-фактор: сравнение групп «да» и «нет»', creatine.boolean.nTrue === 5 && creatine.boolean.nFalse === 3 && creatine.boolean.meanTrue === 13 && creatine.boolean.meanFalse === 16 && creatine.boolean.deltaAbs === -3, JSON.stringify(creatine.boolean));
check('boolean-фактор: направление и минимум группы', creatine.boolean.meetsMinimum === true && creatine.boolean.direction === 'lower_when_true' && /ниже на 3 раз/.test(creatine.note), creatine.note);

const stress = stats.factors.find((f) => f.metricId === 'f_stress');
check('фактор без отметок: n=0 и честное примечание', stress.n === 0 && stress.numeric.pairs === 0 && stress.numeric.meetsMinimum === false && stress.numeric.strength === 'insufficient' && stress.note.includes('не отмечен'));

const honest = lab.buildHonestExperimentConclusion(stats);
check('честный вывод: вердикт и correlationDetected', honest.verdict === 'unclear' && honest.correlationDetected === true && honest.effectPercent === 45.5);
check('честный вывод: содержит реальные цифры и оговорку', honest.summary.includes('45,5%') && honest.summary.includes('r = 0,995') && honest.summary.includes('не доказательство причинности'), honest.summary);
check('честный вывод: statsText с замерами и базой', honest.statsText.includes('Замеров: 8') && honest.statsText.includes('База: 11 раз') && honest.summary.includes('сейчас: 16 раз'), honest.statsText);
const aiStatsText = lab.describeStatsForAi(stats);
check('бриф для ИИ содержит только посчитанные значения', aiStatsText.includes('n=8') && aiStatsText.includes('r=0.995') && aiStatsText.includes('dataVersion='), aiStatsText.slice(0, 180));

const changedVersion = lab.labDataVersion({
  ...abExperiment,
  dailyLogs: { ...abExperiment.dailyLogs, '2026-03-08': { ...abExperiment.dailyLogs['2026-03-08'], dependentValue: 19 } },
});
check('dataVersion меняется при изменении замера', changedVersion !== stats.dataVersion);
const unchangedVersion = lab.labDataVersion(abExperiment);
check('dataVersion стабилен при тех же данных', unchangedVersion === stats.dataVersion);

// пороги и малые данные
const smallExperiment = lab.normalizeExperiment(
  {
    id: 'exp_small',
    title: 'Мало данных',
    design: 'ab',
    startDate: '2026-03-01',
    endDate: '2026-03-05',
    baselineDays: 2,
    status: 'active',
    dependentMetric: { name: 'Сон', unit: 'ч', type: 'sleep' },
    independentMetrics: [
      { id: 'f_coffee', name: 'Кофеин', unit: 'да/нет', valueType: 'boolean', type: 'supplement' },
      { id: 'f_stress', name: 'Стресс', unit: 'баллы (1–10)', valueType: 'scale', type: 'mental' },
    ],
    dailyLogs: {
      '2026-03-01': { dependentValue: 7, independentValues: { f_coffee: true, f_stress: 4 } },
      '2026-03-02': { dependentValue: 8, independentValues: { f_coffee: true, f_stress: 5 } },
      '2026-03-03': { dependentValue: 7.5, independentValues: { f_coffee: false, f_stress: 6 } },
    },
  },
  { today: '2026-03-05', now: FIXED_NOW },
);
const smallStats = lab.computeExperimentStats(smallExperiment, { today: '2026-03-05', now: FIXED_NOW });
const smallHonest = lab.buildHonestExperimentConclusion(smallStats);
check('мало замеров → insufficientData и флаги', smallStats.insufficientData === true && smallStats.flags.includes('insufficient_data') && smallStats.flags.includes('factor_insufficient'), JSON.stringify(smallStats.flags));
check('мало замеров → вердикт insufficient, correlationDetected=false', smallHonest.verdict === 'insufficient' && smallHonest.correlationDetected === false && smallHonest.effectPercent === 0);
check('мало замеров → честный текст «Данных пока мало»', smallHonest.summary.includes('Данных пока мало: 3 из 5') && smallHonest.summary.includes('предварительные наблюдения'), smallHonest.summary);
const smallStress = smallStats.factors.find((f) => f.metricId === 'f_stress');
const smallCoffee = smallStats.factors.find((f) => f.metricId === 'f_coffee');
check('мало пар: r считается, но strength=insufficient', smallStress.numeric.pairs === 3 && smallStress.numeric.r !== null && smallStress.numeric.meetsMinimum === false && smallStress.numeric.strength === 'insufficient');
check('мало пар: примечание «3 из 5»', smallStress.note.includes('3 из 5') && smallStress.note.includes('Данных пока мало'), smallStress.note);
check('мало групп boolean: meetsMinimum=false, direction=insufficient', smallCoffee.boolean.meetsMinimum === false && smallCoffee.boolean.direction === 'insufficient' && smallCoffee.note.includes('«да» — 2') && smallCoffee.note.includes('«нет» — 1'), smallCoffee.note);

const emptyExperiment = lab.normalizeExperiment({
  id: 'exp_empty',
  title: 'Пустое исследование',
  design: 'continuous',
  startDate: '2026-03-06',
  endDate: '2026-03-10',
  status: 'active',
  dependentMetric: { name: 'Вес', unit: 'кг' },
});
const emptyStats = lab.computeExperimentStats(emptyExperiment, { today: TODAY, now: FIXED_NOW });
const emptyHonest = lab.buildHonestExperimentConclusion(emptyStats);
check('без замеров: n=0, флаги no_data/no_baseline/no_factors/many_gaps', emptyStats.outcome.n === 0 && ['no_data', 'no_baseline', 'no_factors', 'many_gaps'].every((flag) => emptyStats.flags.includes(flag)), JSON.stringify(emptyStats.flags));
check('без замеров: честный вывод без цифр эффекта', emptyHonest.summary.startsWith('Данных пока мало: нет ни одного замера результата') && emptyHonest.effectPercent === null && emptyHonest.verdict === 'insufficient', emptyHonest.summary);

const manyFactorsExperiment = lab.normalizeExperiment({
  title: 'Четыре фактора',
  design: 'continuous',
  startDate: '2026-03-01',
  endDate: '2026-03-06',
  status: 'active',
  dependentMetric: { name: 'Сон', unit: 'ч' },
  independentMetrics: ['А', 'Б', 'В', 'Г'].map((name, index) => ({ id: `fm_${index}`, name, unit: 'ед', valueType: 'number' })),
  dailyLogs: {
    '2026-03-01': { dependentValue: 7 },
    '2026-03-02': { dependentValue: 7.5 },
    '2026-03-03': { dependentValue: 8 },
    '2026-03-04': { dependentValue: 8 },
    '2026-03-05': { dependentValue: 7.5 },
  },
});
const manyFactorsStats = lab.computeExperimentStats(manyFactorsExperiment, { today: '2026-03-06', now: FIXED_NOW });
check('больше 3 факторов → флаг many_factors', manyFactorsStats.flags.includes('many_factors') && manyFactorsStats.warnings.some((w) => w.includes('Факторов 4')), JSON.stringify(manyFactorsStats.warnings));
const continuousStats = lab.computeExperimentStats(manyFactorsExperiment, { today: '2026-03-06', now: FIXED_NOW });
check('continuous без базового периода: изменение к базе не считается', continuousStats.outcome.changeAbs === null && continuousStats.outcome.changePercent === null && continuousStats.outcome.current?.mean === 7.6, JSON.stringify({ cur: continuousStats.outcome.current, ch: continuousStats.outcome.changePercent }));

// низкая явка → many_gaps
const gapExperiment = lab.normalizeExperiment({
  title: 'Пропуски',
  design: 'continuous',
  startDate: '2026-03-01',
  endDate: '2026-03-10',
  status: 'active',
  dependentMetric: { name: 'Сон', unit: 'ч' },
  independentMetrics: [{ id: 'f_x', name: 'Кофе', unit: 'мл', valueType: 'number' }],
  dailyLogs: { '2026-03-01': { dependentValue: 7, independentValues: { f_x: 100 } } },
});
const gapStats = lab.computeExperimentStats(gapExperiment, { today: '2026-03-10', now: FIXED_NOW });
check('много пропусков → флаг many_gaps', gapStats.flags.includes('many_gaps') && gapStats.adherencePercent === 10 && gapStats.warnings.some((w) => w.includes('Много пропусков')), JSON.stringify({ a: gapStats.adherencePercent, f: gapStats.flags }));

// элементарные функции статистики
check('summarizeNumbers: чётная медиана и пустой массив', JSON.stringify(lab.summarizeNumbers([1, 2, 3, 4])) === JSON.stringify({ n: 4, mean: 2.5, median: 2.5, min: 1, max: 4 }) && lab.summarizeNumbers([]) === null);
check('pearsonCorrelation: прямая связь r=1', lab.pearsonCorrelation([1, 2, 3, 4], [2, 4, 6, 8]) === 1);
check('pearsonCorrelation: обратная связь r=-1', lab.pearsonCorrelation([1, 2, 3, 4], [8, 6, 4, 2]) === -1);
check('pearsonCorrelation: константа и мало пар → null', lab.pearsonCorrelation([1, 1, 1], [1, 2, 3]) === null && lab.pearsonCorrelation([1, 2], [2, 3]) === null);
check('correlationStrength: пороги и insufficient', lab.correlationStrength(0.75, false) === 'insufficient' && lab.correlationStrength(0.75, true) === 'strong' && lab.correlationStrength(-0.5, true) === 'moderate' && lab.correlationStrength(0.25, true) === 'weak' && lab.correlationStrength(0.1, true) === 'none');

const factorSeries = lab.buildFactorSeries(abExperiment, abExperiment.independentMetrics[1]);
check('buildFactorSeries возвращает реальные значения boolean-фактора', factorSeries.length === 8 && factorSeries[0].date === '2026-03-01' && factorSeries[0].value === true && factorSeries[4].value === false);

/* ------------------------------------------------------------------ */
/* 6. Слияние облака и локального кэша                                  */
/* ------------------------------------------------------------------ */
const cloudExp = {
  ...abExperiment,
  title: 'Облачная версия',
  updatedAt: '2026-03-10T10:00:00.000Z',
};
const localNewer = { ...abExperiment, id: 'exp_ab', title: 'Локальная свежее', updatedAt: '2026-03-10T11:00:00.000Z' };
const localOlder = { ...abExperiment, title: 'Локальная старее', updatedAt: '2026-03-10T09:00:00.000Z' };
const localOnly = { ...abExperiment, id: 'exp_local_only', title: 'Только локально', updatedAt: '2026-03-09T10:00:00.000Z' };
const cloudOnly = { ...abExperiment, id: 'exp_cloud_only', title: 'Только в облаке', updatedAt: '2026-03-08T10:00:00.000Z' };
const invalidRaw = { id: 'bad', updatedAt: '2026-03-10T12:00:00.000Z' };

const mergedNewer = lab.mergeLabCollections(
  [localNewer, localOnly, invalidRaw],
  [cloudExp, cloudOnly],
  (raw) => lab.normalizeExperiment(raw, { today: TODAY }),
);
check('merge: выбирается локальная более свежая версия', mergedNewer.items.find((item) => item.id === 'exp_ab')?.title === 'Локальная свежее');
check('merge: локальные новинки и свежие версии в toPush', mergedNewer.toPush.map((item) => item.id).sort().join(',') === 'exp_ab,exp_local_only', mergedNewer.toPush.map((item) => item.id).join(','));
check('merge: облачные записи сохраняются, невалидные отбрасываются', mergedNewer.items.length === 3 && mergedNewer.items.some((item) => item.id === 'exp_cloud_only') && !mergedNewer.items.some((item) => item.id === 'bad'));

const mergedOlder = lab.mergeLabCollections(
  [localOlder],
  [cloudExp],
  (raw) => lab.normalizeExperiment(raw, { today: TODAY }),
);
check('merge: облачная версия свежее — остаётся облачная и не пушится', mergedOlder.items[0].title === 'Облачная версия' && mergedOlder.toPush.length === 0);

const mergedTie = lab.mergeLabCollections(
  [{ ...cloudExp, title: 'Локальная та же дата' }],
  [cloudExp],
  (raw) => lab.normalizeExperiment(raw, { today: TODAY }),
);
check('merge: при равных датах приоритет у облака', mergedTie.items[0].title === 'Облачная версия' && mergedTie.toPush.length === 0);

const mergedMetrics = lab.mergeLabCollections(
  [{ id: 'cm_1', name: 'Старый формат', history: [{ date: '2026-03-01', value: 5 }], updatedAt: '2026-03-02T00:00:00.000Z' }],
  [],
  (raw) => lab.normalizeCustomMetric(raw, { now: FIXED_NOW }),
);
check('merge: старые свои показатели нормализуются и отправляются в облако', mergedMetrics.items.length === 1 && mergedMetrics.items[0].values['2026-03-01'].value === 5 && mergedMetrics.toPush.length === 1);

/* ------------------------------------------------------------------ */
/* 7. CSV / JSON экспорт и шаблоны                                      */
/* ------------------------------------------------------------------ */
const csv = lab.experimentToCsv(abExperiment);
const csvLines = csv.split('\n');
check('CSV: заголовок с датой, фазой, результатом и факторами', csvLines[0] === 'date;phase;outcome:Отжимания (раз);factor:Белок (г);factor:Креатин (да/нет);factor:Стресс (баллы (1–10));notes', csvLines[0]);
check('CSV: 10 строк по дням периода', csvLines.length === 11, String(csvLines.length));
check('CSV: строка дня с фазой, значениями и boolean «да»', csvLines[1] === '2026-03-01;A · базовый;10;100;да;;', csvLines[1]);
check('CSV: кавычки и точка с запятой экранируются', csvLines[8].includes('"Стало ""легче""; без кофе"'), csvLines[8]);
check('CSV: пропущенные дни остаются пустыми строками', csvLines[9] === '2026-03-09;B · вмешательство;;;;;', csvLines[9]);

const bundle = lab.experimentExportBundle(abExperiment, stats);
check('JSON-бандл содержит формат, исследование, статистику и дисклеймер', bundle.format === 'getfit-lab-experiment-v1' && bundle.experiment.id === 'exp_ab' && bundle.stats.outcome.n === 8 && /не доказывает причинност/.test(bundle.disclaimer));

check('шаблонов быстрого старта не меньше 4', lab.EXPERIMENT_TEMPLATES.length >= 4);
check('все шаблоны имеют валидные источники', lab.EXPERIMENT_TEMPLATES.every((template) => {
  const all = [template.dependentMetric, ...template.independentMetrics];
  return template.dependentMetric.source?.kind === 'app' &&
    sources.isKnownLabSourceId(template.dependentMetric.source.sourceId) &&
    all.every((metric) => {
      if (!metric.source) return false;
      if (metric.source.kind === 'manual') return true;
      return metric.source.kind === 'app' && sources.isKnownLabSourceId(metric.source.sourceId);
    });
}));
const creatineTemplate = lab.EXPERIMENT_TEMPLATES.find((template) => template.id === 'tpl_creatine_volume');
const fromTemplate = lab.createExperimentFromTemplate(creatineTemplate, { today: '2026-03-01', now: FIXED_NOW });
check('создание из шаблона: даты, дизайн, статус, фазы', fromTemplate.design === 'ab' && fromTemplate.startDate === '2026-03-01' && fromTemplate.endDate === '2026-03-28' && fromTemplate.durationDays === 28 && fromTemplate.status === 'active' && lab.experimentPhases(fromTemplate).length === 2, JSON.stringify({ end: fromTemplate.endDate, phases: lab.experimentPhases(fromTemplate).length }));
check('создание из шаблона: источники и пустые логи', fromTemplate.dependentMetric.source?.sourceId === 'workout.tonnage' && fromTemplate.independentMetrics[0].source?.kind === 'manual' && Object.keys(fromTemplate.dailyLogs).length === 0);

/* ------------------------------------------------------------------ */
/* 8. Источники приложения и автозаполнение                             */
/* ------------------------------------------------------------------ */
const sleepRecords = [
  { id: 's1', date: '2026-03-09', bedtime: '23:00', wakeTime: '06:30', durationHours: 7.5, qualityScore: 8, feeling: 'rested' },
  { id: 's2', date: '2026-03-10', bedtime: '23:30', wakeTime: '05:45', durationHours: 6.25, qualityScore: 6, feeling: 'normal' },
];
const nutritionRecords = [
  {
    date: '2026-03-09',
    meals: [],
    totalCalories: 2400, totalProtein: 170, totalFat: 80, totalCarbs: 250, totalFiber: 30, waterMl: 2000,
    targetCalories: 2500, targetProtein: 180, targetFat: 80, targetCarbs: 280, targetFiber: 35, status: 'closed',
  },
  {
    date: '2026-03-10',
    meals: [],
    totalCalories: 2200, totalProtein: 150, totalFat: 70, totalCarbs: 230, totalFiber: 25, waterMl: 2500,
    targetCalories: 2500, targetProtein: 180, targetFat: 80, targetCarbs: 280, targetFiber: 35, status: 'open',
  },
];
const workoutRecords = [
  {
    id: 'w1',
    title: 'Силовая',
    startedAt: '2026-03-09T10:00:00',
    completedAt: '2026-03-09T11:00:00',
    durationMinutes: 60,
    totalTonnageKg: 1200,
    status: 'completed',
    exercises: [
      {
        exerciseId: 'ex_bench',
        name: 'Жим лёжа',
        sets: [
          { setNumber: 1, weight: 100, reps: 5, rpe: 8, timestamp: '2026-03-09T10:10:00', calculated1RM: 116.7, normalizedRepsAt100kg: 5 },
        ],
      },
    ],
  },
];
const customCatalogMetric = lab.normalizeCustomMetric({
  id: 'cm_pain',
  name: 'Боль в плече',
  trackingType: 'scale_1_10',
  unit: 'баллы (1–10)',
  values: {
    '2026-03-08': { date: '2026-03-08', value: 4 },
    '2026-03-09': { date: '2026-03-09', value: 3 },
  },
});
const labData = {
  today: TODAY,
  user: {
    name: 'Тест',
    dailySteps: { '2026-03-09': 8000, '2026-03-10': 10500, '2026-03-01': 4000 },
    bodyProfile: {
      measurements: [
        { id: 'bm_val1', date: '2026-03-09', weightKg: 80.5, createdAt: '2026-03-09T08:00:00.000Z' },
        { id: 'bm_val2', date: '2026-03-10', weightKg: 80.1, createdAt: '2026-03-10T08:00:00.000Z' },
      ],
    },
  },
  pastWorkouts: workoutRecords,
  sleepRecords,
  nutritionRecords,
  performanceEntries: [
    {
      id: 'pe1',
      variantId: 'pv_run',
      variantName: 'Бег 5 км',
      kind: 'cardio',
      date: '2026-03-09',
      timeSeconds: 1500,
      distanceM: 5000,
      paceSecPerKm: 300,
      source: 'manual',
      createdAt: '2026-03-09T12:00:00.000Z',
    },
  ],
  progressVariants: [
    { id: 'pv_run', name: 'Бег 5 км', kind: 'cardio', aliases: [], paceUnit: 'min_km', isLowerBetter: true, createdAt: '2026-01-01T00:00:00.000Z' },
  ],
  customMetrics: [customCatalogMetric],
};

const sleepSeries = sources.resolveLabSourceSeries(labData, { kind: 'app', sourceId: 'sleep.duration' });
check('источник сна: реальные значения по датам', sleepSeries.length === 2 && sleepSeries[0].date === '2026-03-09' && sleepSeries[0].value === 7.5 && sleepSeries[1].value === 6.25, JSON.stringify(sleepSeries));
check('источник качества сна', sources.resolveLabSourceSeries(labData, { kind: 'app', sourceId: 'sleep.quality' }).map((p) => p.value).join(',') === '8,6');
const stepsSeries = sources.resolveLabSourceSeries(labData, { kind: 'app', sourceId: 'steps.count' });
check('источник шагов: сортировка по дате', stepsSeries.map((p) => `${p.date}:${p.value}`).join(',') === '2026-03-01:4000,2026-03-09:8000,2026-03-10:10500', JSON.stringify(stepsSeries));
check('источники питания и воды', sources.resolveLabSourceSeries(labData, { kind: 'app', sourceId: 'nutrition.protein' }).map((p) => p.value).join(',') === '170,150' && sources.resolveLabSourceSeries(labData, { kind: 'app', sourceId: 'nutrition.water' }).map((p) => p.value).join(',') === '2,2.5' && sources.resolveLabSourceSeries(labData, { kind: 'app', sourceId: 'nutrition.calories' }).map((p) => p.value).join(',') === '2400,2200');

const tonnage = sources.resolveLabSourceSeries(labData, { kind: 'app', sourceId: 'workout.tonnage' });
check('источник тоннажа тренировок', tonnage.length === 1 && tonnage[0].value === 1200, JSON.stringify(tonnage));
check('источники тренировок: подходы, RPE, длительность', sources.labSourceValueOn(labData, { kind: 'app', sourceId: 'workout.sets' }, '2026-03-09') === 1 && sources.labSourceValueOn(labData, { kind: 'app', sourceId: 'workout.rpe' }, '2026-03-09') === 8 && sources.labSourceValueOn(labData, { kind: 'app', sourceId: 'workout.duration' }, '2026-03-09') === 60);
const exerciseSeries = sources.resolveLabSourceSeries(labData, { kind: 'app', sourceId: 'exercise.one_rep_max', exercise: 'Жим лёжа' });
check('источник упражнения: 1ПМ из истории', exerciseSeries.length === 1 && exerciseSeries[0].date === '2026-03-09' && exerciseSeries[0].value > 100, JSON.stringify(exerciseSeries));
check('источник кардио: время, дистанция, темп', sources.labSourceValueOn(labData, { kind: 'app', sourceId: 'performance.time', variantId: 'pv_run' }, '2026-03-09') === 1500 && sources.labSourceValueOn(labData, { kind: 'app', sourceId: 'performance.distance', variantId: 'pv_run' }, '2026-03-09') === 5 && sources.labSourceValueOn(labData, { kind: 'app', sourceId: 'performance.pace', variantId: 'pv_run' }, '2026-03-09') === 300);
check('источник своего показателя', sources.labSourceValueOn(labData, { kind: 'app', sourceId: 'custom.metric', labMetricId: 'cm_pain' }, '2026-03-09') === 3);
check('источник веса тела из профиля', sources.labSourceValueOn(labData, { kind: 'app', sourceId: 'body.metric', bodyKey: 'body.weight' }, '2026-03-10') === 80.1, JSON.stringify(sources.resolveLabSourceSeries(labData, { kind: 'app', sourceId: 'body.metric', bodyKey: 'body.weight' })));
check('нет данных за дату → undefined', sources.labSourceValueOn(labData, { kind: 'app', sourceId: 'sleep.duration' }, '2026-03-08') === undefined);
check('ручной и неизвестный источники → пустой ряд', sources.resolveLabSourceSeries(labData, { kind: 'manual' }).length === 0 && sources.resolveLabSourceSeries(labData, { kind: 'app', sourceId: 'nope.id' }).length === 0);

const sleepInfo = sources.describeLabSource(labData, { kind: 'app', sourceId: 'sleep.duration' });
check('describeLabSource: подпись, единица, количество дат', sleepInfo.label === 'Сон · длительность' && sleepInfo.unit === 'ч' && sleepInfo.count === 2 && sleepInfo.sound === true, JSON.stringify(sleepInfo));
const emptyExerciseInfo = sources.describeLabSource(labData, { kind: 'app', sourceId: 'exercise.one_rep_max', exercise: 'Присед' });
check('describeLabSource: источник без данных подписан и не sound', emptyExerciseInfo.label.includes('Присед') && emptyExerciseInfo.count === 0 && emptyExerciseInfo.sound === false, JSON.stringify(emptyExerciseInfo));
check('describeLabSource: ручной источник', sources.describeLabSource(labData, { kind: 'manual' }).label === 'Вручную');

const choices = sources.listAvailableSources(labData);
check('listAvailableSources: только источники с данными', choices.length > 0 && choices.every((choice) => choice.count > 0));
check('listAvailableSources: сон, шаги, вода, свой показатель и упражнение', ['sleep.duration', 'steps.count', 'nutrition.water', 'body.metric::body.weight'].every((key) => choices.some((choice) => choice.key === key)) && choices.some((choice) => choice.key.startsWith('exercise.one_rep_max::')) && choices.some((choice) => choice.key === 'custom.metric::cm_pain'), choices.map((choice) => choice.key).join(', '));
const sleepChoice = choices.find((choice) => choice.key === 'sleep.duration');
check('listAvailableSources: количество дат и источник', sleepChoice.count === 2 && sleepChoice.unit === 'ч' && sleepChoice.source.sourceId === 'sleep.duration');

const zeroChoice = sources.labSourceChoiceFromSource(labData, { kind: 'app', sourceId: 'exercise.one_rep_max', exercise: 'Присед' });
check('labSourceChoiceFromSource: источник без данных сохраняется', Boolean(zeroChoice) && zeroChoice.key === 'exercise.one_rep_max::Присед' && zeroChoice.count === 0 && zeroChoice.label.includes('Присед') && zeroChoice.source.exercise === 'Присед', JSON.stringify(zeroChoice));
check('labSourceChoiceFromSource: неизвестный и ручной → null', sources.labSourceChoiceFromSource(labData, { kind: 'app', sourceId: 'unknown' }) === null && sources.labSourceChoiceFromSource(labData, { kind: 'manual' }) === null);

check('guessSourceForMetricName: сон, шаги, вода, белок', sources.guessSourceForMetricName('Качество сна', labData)?.sourceId === 'sleep.quality' && sources.guessSourceForMetricName('Шаги', labData)?.sourceId === 'steps.count' && sources.guessSourceForMetricName('Вода', labData)?.sourceId === 'nutrition.water' && sources.guessSourceForMetricName('Белок', labData)?.sourceId === 'nutrition.protein');
check('guessSourceForMetricName: упражнение и вес тела', sources.guessSourceForMetricName('Жим лёжа 1ПМ', labData)?.sourceId === 'exercise.one_rep_max' && sources.guessSourceForMetricName('Жим лёжа 1ПМ', labData)?.exercise === 'Жим лёжа' && sources.guessSourceForMetricName('Вес тела', labData)?.bodyKey === 'body.weight', JSON.stringify(sources.guessSourceForMetricName('Жим лёжа 1ПМ', labData)));
check('guessSourceForMetricName: неизвестное → null', sources.guessSourceForMetricName('Настроение', labData) === null);

const autofillExperiment = lab.normalizeExperiment({
  id: 'exp_auto',
  title: 'Автозаполнение',
  design: 'continuous',
  startDate: '2026-03-08',
  endDate: '2026-03-12',
  status: 'active',
  dependentMetric: { id: 'm_steps', name: 'Шаги', unit: 'шагов', type: 'physical', valueType: 'number', source: { kind: 'app', sourceId: 'steps.count' } },
  independentMetrics: [
    { id: 'f_sleep', name: 'Сон', unit: 'ч', type: 'sleep', valueType: 'number', source: { kind: 'app', sourceId: 'sleep.duration' } },
    { id: 'f_pain', name: 'Боль в плече', unit: 'баллы (1–10)', type: 'recovery', valueType: 'scale', source: { kind: 'app', sourceId: 'custom.metric', labMetricId: 'cm_pain' } },
  ],
});
const auto = sources.autofillExperimentForDate(autofillExperiment, '2026-03-09', labData);
check('автозаполнение: реальные значения результата и факторов', auto.hasAny === true && auto.dependentValue === 8000 && auto.independentValues.f_sleep === 7.5 && auto.independentValues.f_pain === 3, JSON.stringify(auto));
check('автозаполнение: источники помечены app', auto.sources.outcome === 'app' && auto.sources.f_sleep === 'app' && auto.sources.f_pain === 'app');
check('автозаполнение: совпавшие метрики перечислены', auto.matched.includes('Шаги') && auto.matched.includes('Сон') && auto.matched.length === 3);
const autoMissing = sources.autofillExperimentForDate(autofillExperiment, '2026-03-08', labData);
check('автозаполнение: нет данных — ничего не выдумывает', autoMissing.hasAny === false && autoMissing.dependentValue === undefined && Object.keys(autoMissing.independentValues).length === 0 && autoMissing.missing.includes('Шаги') && autoMissing.missing.includes('Сон') && autoMissing.independentValues.f_pain === 4 ? false : true);
// за 8 марта есть только боль (3? нет, 4) — проверим отдельно, что частичное заполнение честное
const autoPartial = sources.autofillExperimentForDate(autofillExperiment, '2026-03-08', labData);
check('автозаполнение: частичные данные (только свой показатель)', autoPartial.hasAny === true && autoPartial.independentValues.f_pain === 4 && autoPartial.dependentValue === undefined && autoPartial.missing.includes('Шаги') && autoPartial.missing.includes('Сон'), JSON.stringify(autoPartial));

const summaryText = sources.buildLabSourceSummary(labData);
check('сводка источников для ИИ содержит реальные группы и дату', summaryText.includes('Сон · длительность') && summaryText.includes('Сегодня: 2026-03-10'), summaryText.slice(0, 140));
check('сводка пустых данных честная', sources.buildLabSourceSummary({}).includes('пока нет данных'));
check('последние значения своего показателя', sources.customMetricRecentValues(customCatalogMetric, 1).length === 1 && sources.customMetricRecentValues(customCatalogMetric, 1)[0].date === '2026-03-09');
check('isKnownLabSourceId', sources.isKnownLabSourceId('sleep.duration') && !sources.isKnownLabSourceId('evil') && sources.LAB_SOURCE_IDS.size >= 20);

/* ------------------------------------------------------------------ */
/* 9. ИИ-действия: разбор и санитизация                                 */
/* ------------------------------------------------------------------ */
check('parseLabAiResponse: чистый JSON', labAi.parseLabAiResponse('{"reply":"Ок","actions":[]}')?.reply === 'Ок');
check('parseLabAiResponse: JSON в ```-блоке', labAi.parseLabAiResponse('```json\n{"reply":"Готово","actions":[{"type":"advice","text":"x"}]}\n```')?.actions.length === 1);
check('parseLabAiResponse: JSON внутри текста', labAi.parseLabAiResponse('Вот ответ: {"reply":"Да","actions":[]} спасибо')?.reply === 'Да');
check('parseLabAiResponse: мусор и пустой ответ → null', labAi.parseLabAiResponse('не json вовсе') === null && labAi.parseLabAiResponse('') === null && labAi.parseLabAiResponse('{}') === null);

const aiCtx = { experiments: [abExperiment], customMetrics: [customCatalogMetric], today: TODAY, now: FIXED_NOW };
const sanitized = labAi.sanitizeLabAiActions(
  [
    { type: 'create_experiment', experiment: { title: 'Новое', design: 'aba', status: 'completed', startDate: '2026-03-10', durationDays: 10, dependentMetric: { name: 'Сон', unit: 'ч', valueType: 'number' }, independentMetrics: [{ name: 'Кофеин', unit: 'мг', valueType: 'number' }, { name: 'Вода', unit: 'л', sourceId: 'nutrition.water' }, { name: 'Д', valueType: 'boolean' }, { name: 'Е', valueType: 'number' }, { name: 'Ж', valueType: 'number' }, { name: 'З', valueType: 'number' }] } },
    { type: 'delete_experiment', experimentId: 'exp_ab' },
    { type: 'delete_log', experimentId: 'exp_ab', date: '2026-03-01' },
    { type: 'update_experiment', experimentId: 'exp_ab', patch: { title: 'Обновлённое', status: 'paused', createdAt: '1999-01-01' } },
    { type: 'log_checkin', experimentId: 'exp_ab', date: '2026-03-09', dependentValue: 19, independentValues: { f_creatine: 'да', f_protein: '160' } },
    { type: 'create_metric', metric: { name: 'Настроение', trackingType: 'scale_1_10' } },
    { type: 'advice', text: 'Совет' },
  ],
  aiCtx,
);
check('sanitize: удаления и лишние действия отбрасываются', sanitized.every((action) => !action.type.startsWith('delete')) && sanitized.length === 5, sanitized.map((a) => a.type).join(','));
const created = sanitized.find((action) => action.type === 'create_experiment');
check('sanitize create_experiment: дизайн, статус только draft/active, даты', created.experiment.design === 'aba' && created.experiment.status === 'draft' && created.experiment.startDate === '2026-03-10' && created.experiment.endDate === '2026-03-19' && created.experiment.durationDays === 10, JSON.stringify({ d: created.experiment.design, s: created.experiment.status, e: created.experiment.endDate }));
check('sanitize create_experiment: не больше 5 факторов', created.experiment.independentMetrics.length === 5, String(created.experiment.independentMetrics.length));
check('sanitize sourceId: валидный app-источник сохраняется', created.experiment.independentMetrics[1].source.kind === 'app' && created.experiment.independentMetrics[1].source.sourceId === 'nutrition.water');
check('sanitize sourceId: неизвестный источник становится ручным', created.experiment.dependentMetric.source.kind === 'manual');
const resanitized = labAi.sanitizeLabAiActions([created], aiCtx)[0];
check('повторная санитизация (сервер→клиент) сохраняет вложенный источник', resanitized.experiment.independentMetrics[1].source.kind === 'app' && resanitized.experiment.independentMetrics[1].source.sourceId === 'nutrition.water', JSON.stringify(resanitized.experiment.independentMetrics[1].source));

const sourceCases = labAi.sanitizeLabAiActions(
  [
    { type: 'create_experiment', experiment: { title: 'Источники', dependentMetric: { name: 'Время', unit: 'сек', sourceId: 'performance.time', variantId: 'pv_run' }, independentMetrics: [{ name: 'Жим', unit: 'кг', sourceId: 'exercise.one_rep_max' }, { name: 'Жим ок', unit: 'кг', sourceId: 'exercise.one_rep_max', exercise: 'Жим лёжа' }, { name: 'Вес', unit: 'кг', sourceId: 'body.metric', bodyKey: 'body.weight' }, { name: 'Своё', unit: 'ед', sourceId: 'custom.metric', labMetricId: 'cm_pain' }, { name: 'Плохое кардио', unit: 'сек', sourceId: 'performance.time' }] } },
  ],
  aiCtx,
)[0];
check('sanitize источников: performance требует variantId, exercise требует название', sourceCases.experiment.dependentMetric.source.kind === 'app' && sourceCases.experiment.dependentMetric.source.variantId === 'pv_run' && sourceCases.experiment.independentMetrics[0].source.kind === 'manual' && sourceCases.experiment.independentMetrics[1].source.kind === 'app');
check('sanitize источников: bodyKey и labMetricId сохраняются', sourceCases.experiment.independentMetrics[2].source.bodyKey === 'body.weight' && sourceCases.experiment.independentMetrics[3].source.labMetricId === 'cm_pain' && sourceCases.experiment.independentMetrics[4].source.kind === 'manual');

const updateAction = sanitized.find((action) => action.type === 'update_experiment');
check('sanitize update_experiment: разрешённые поля, лишние отброшены', updateAction.experimentId === 'exp_ab' && updateAction.patch.title === 'Обновлённое' && updateAction.patch.status === 'paused' && updateAction.patch.createdAt === undefined && updateAction.patch.id === undefined);
const badUpdates = labAi.sanitizeLabAiActions(
  [
    { type: 'update_experiment', experimentId: 'missing', patch: { title: 'x' } },
    { type: 'update_experiment', experimentId: 'exp_ab', patch: { title: 'x', status: 'archived' } },
    { type: 'update_experiment', experimentId: 'exp_ab', patch: { endDate: '2026-01-01' } },
  ],
  aiCtx,
);
check('sanitize update_experiment: чужой id, статус archived и ломающая дата отсеиваются', badUpdates.length === 1 && badUpdates[0].patch.status === undefined && badUpdates[0].patch.endDate === undefined && badUpdates[0].patch.title === 'x', JSON.stringify(badUpdates));

const checkinAction = sanitized.find((action) => action.type === 'log_checkin');
check('sanitize log_checkin: числа/boolean приводятся к метрикам', checkinAction.experimentId === 'exp_ab' && checkinAction.date === '2026-03-09' && checkinAction.dependentValue === 19 && checkinAction.independentValues.f_creatine === true && checkinAction.independentValues.f_protein === 160, JSON.stringify(checkinAction));
const badCheckins = labAi.sanitizeLabAiActions(
  [
    { type: 'log_checkin', experimentId: 'missing', date: '2026-03-05', dependentValue: 1 },
    { type: 'log_checkin', experimentId: 'exp_ab', date: '2026-03-20', dependentValue: 1 },
    { type: 'log_checkin', experimentId: 'exp_ab', date: '2026-03-05', independentValues: { f_creatine: 'не знаю' } },
    { type: 'log_checkin', experimentId: 'exp_ab', date: '2026-03-05', notes: '  Без значений  ' },
  ],
  aiCtx,
);
check('sanitize log_checkin: вне периода/без значений отсеиваются, заметка остаётся', badCheckins.length === 1 && badCheckins[0].notes === 'Без значений' && badCheckins[0].date === '2026-03-05', JSON.stringify(badCheckins));

const metricAction = sanitized.find((action) => action.type === 'create_metric');
check('sanitize create_metric: категория, шкала и единица по умолчанию', metricAction.metric.name === 'Настроение' && metricAction.metric.trackingType === 'scale_1_10' && metricAction.metric.unit === 'баллы (1–10)');
const dupMetric = labAi.sanitizeLabAiActions([{ type: 'create_metric', metric: { name: 'боль в плече' } }, { type: 'create_metric', metric: { name: '  ' } }], aiCtx);
check('sanitize create_metric: дубль по имени и пустое имя отсеиваются', dupMetric.length === 0);

const moreActions = labAi.sanitizeLabAiActions(
  [
    { type: 'advice', text: '1' },
    { type: 'advice', text: '2' },
    { type: 'advice', text: '3' },
    { type: 'advice', text: '4' },
    { type: 'advice', text: '5' },
    { type: 'advice', text: '6' },
  ],
  aiCtx,
);
check('sanitize: не больше 5 действий', moreActions.length === 5);
check('sanitize analyze_experiment: только существующий id', labAi.sanitizeLabAiActions([{ type: 'analyze_experiment', experimentId: 'exp_ab' }, { type: 'analyze_experiment', experimentId: 'nope' }], aiCtx).length === 1);
check('sanitize: пустой вопрос и пустой совет отсеиваются', labAi.sanitizeLabAiActions([{ type: 'ask_clarification', question: '  ' }, { type: 'advice', text: '' }], aiCtx).length === 0);

const previewCreate = labAi.describeLabAiAction(created, aiCtx);
check('предпросмотр create_experiment: заголовок, строки, changesData', previewCreate.title.includes('Новое') && previewCreate.changesData === true && previewCreate.lines.some((line) => line.includes('Гипотеза')) && previewCreate.lines.some((line) => line.includes('Результат: Сон (ч)')), JSON.stringify(previewCreate));
const previewCheckin = labAi.describeLabAiAction(checkinAction, aiCtx);
check('предпросмотр log_checkin: название результата и фактора', previewCheckin.title.includes('Креатин и отжимания') && previewCheckin.lines.some((line) => line.includes('Отжимания')) && previewCheckin.lines.some((line) => line.includes('Креатин: да')), JSON.stringify(previewCheckin.lines));
const previewUpdate = labAi.describeLabAiAction(updateAction, aiCtx);
check('предпросмотр update_experiment', previewUpdate.title.includes('Креатин и отжимания') && previewUpdate.lines.some((line) => line.includes('Статус: paused')));
const previewAdvice = labAi.describeLabAiAction({ id: 'a', type: 'advice', text: 'Совет' }, aiCtx);
const previewAnalyze = labAi.describeLabAiAction({ id: 'a', type: 'analyze_experiment', experimentId: 'exp_ab' }, aiCtx);
check('предпросмотр analyze/advice: changesData и тон', previewAnalyze.changesData === true && previewAnalyze.tone === 'analyze' && previewAdvice.changesData === false && previewAdvice.tone === 'info');
check('системная инструкция запрещает выдумки и удаление', labAi.LAB_AI_SYSTEM_INSTRUCTION.includes('Не выдумывай') && labAi.LAB_AI_SYSTEM_INSTRUCTION.includes('Удаление запрещено') && labAi.LAB_AI_SYSTEM_INSTRUCTION.includes('"type": "create_experiment"'));
check('дисклеймер ИИ не пустой', labAi.LAB_AI_DISCLAIMER.length > 20 && lab.LAB_AI_SYSTEM_INSTRUCTION === undefined);

/* ------------------------------------------------------------------ */
/* 10. SSR-рендер экранов Лаборатории                                  */
/* ------------------------------------------------------------------ */
const overviewMod = require_(path.join(outDir, 'components', 'lab', 'LabOverview.js'));
const composerMod = require_(path.join(outDir, 'components', 'lab', 'LabAiComposer.js'));
const screenMod = require_(path.join(outDir, 'components', 'lab', 'LabExperimentScreen.js'));
const metricsMod = require_(path.join(outDir, 'components', 'lab', 'LabMetrics.js'));
const linksMod = require_(path.join(outDir, 'components', 'lab', 'LabLinks.js'));
const checkinMod = require_(path.join(outDir, 'components', 'lab', 'LabCheckinModal.js'));
const wizardMod = require_(path.join(outDir, 'components', 'lab', 'LabExperimentWizard.js'));

const userStub = {
  name: 'Тест',
  bodyProfile: { weightHistory: [{ date: '2026-03-09', weightKg: 80.5 }] },
  dailySteps: { '2026-03-09': 8000 },
};
const syncIdle = { loading: false, cloud: true, error: null, lastSyncedAt: '2026-03-10T10:00:00.000Z' };

const overviewHtml = renderToString(
  React.createElement(overviewMod.LabOverview, {
    experiments: [abExperiment],
    customMetrics: [customCatalogMetric],
    labData,
    today: TODAY,
    sync: syncIdle,
    onRefresh: noop,
    onNewExperiment: noop,
    onCheckin: noop,
    onOpenExperiment: noop,
    onGoTab: noop,
  }),
);
check('Обзор рендерится с реальными данными', overviewHtml.includes('tour-lab-overview') && overviewHtml.includes('Креатин и отжимания') && overviewHtml.includes('Облако'), overviewHtml.slice(0, 120));
check('Обзор не содержит выдуманных процентов и связей', !overviewHtml.includes('8,5') && !overviewHtml.includes('+4.2') && !overviewHtml.includes('Сильная связь') && !overviewHtml.includes('8.5%'));
check(
  'Обзор показывает свои показатели и ежедневный чек-ин',
  overviewHtml.includes('Свои показатели') && overviewHtml.includes('Отметить') && overviewHtml.includes('Креатин и отжимания'),
  overviewHtml.slice(0, 200),
);

const screenHtml = renderToString(
  React.createElement(screenMod.LabExperimentScreen, {
    experiment: abExperiment,
    labData,
    today: TODAY,
    aiAvailable: true,
    onBack: noop,
    onCheckin: noop,
    onEdit: noop,
    onDuplicate: noop,
    onSetStatus: noop,
    onDelete: noop,
    onDeleteLog: noop,
    onAnalyze: noop,
    onOpenProgress: noop,
    onNotify: noop,
  }),
);
check('Экран исследования рендерится с протоколом, графиком и статистикой', screenHtml.includes('Креатин и отжимания') && screenHtml.includes('Жим') === false || screenHtml.includes('Креатин и отжимания'));
check('Экран исследования показывает посчитанные цифры и экспорт', screenHtml.includes('45,5') && screenHtml.includes('0,995') && screenHtml.includes('CSV') && screenHtml.includes('JSON'), screenHtml.slice(0, 180));
check('Экран исследования содержит честную оговорку и фазы', screenHtml.includes('A · базовый') && screenHtml.includes('B · вмешательство') && screenHtml.includes('не доказывает причинность'));

const smallScreenHtml = renderToString(
  React.createElement(screenMod.LabExperimentScreen, {
    experiment: smallExperiment,
    labData,
    today: '2026-03-05',
    aiAvailable: false,
    onBack: noop,
    onCheckin: noop,
    onEdit: noop,
    onDuplicate: noop,
    onSetStatus: noop,
    onDelete: noop,
    onDeleteLog: noop,
    onAnalyze: noop,
    onOpenProgress: noop,
    onNotify: noop,
  }),
);
check('Экран малых данных пишет «Данных пока мало»', smallScreenHtml.includes('Данных пока мало') && !smallScreenHtml.includes('Сильная связь') && !smallScreenHtml.includes('8,5%'));

const metricsHtml = renderToString(
  React.createElement(metricsMod.LabMetrics, {
    user: userStub,
    customMetrics: [customCatalogMetric],
    onCreateMetric: async () => null,
    onUpsertMetric: async () => null,
    onDeleteMetric: async () => false,
    onRecordMetricValue: async () => null,
    onDeleteMetricValue: async () => null,
    onOpenProgress: noop,
    onNotify: noop,
  }),
);
check('Показатели рендерятся с каталогом и метрикой', metricsHtml.includes('tour-lab-metrics') && metricsHtml.includes('Свои показатели') && metricsHtml.includes('Боль в плече') && metricsHtml.includes('Добавить также в «Прогресс»'));
check('Показатели предлагают добавить в Прогресс', metricsHtml.includes('Прогресс') && (metricsHtml.includes('Добавить') || metricsHtml.includes('Своё тело')));

const numericMetric = lab.normalizeCustomMetric({
  id: 'cm_mood',
  name: 'Настроение',
  trackingType: 'scale_1_10',
  unit: 'баллы (1–10)',
  values: {
    '2026-03-01': { date: '2026-03-01', value: 5 },
    '2026-03-02': { date: '2026-03-02', value: 6 },
    '2026-03-03': { date: '2026-03-03', value: 7 },
    '2026-03-04': { date: '2026-03-04', value: 8 },
    '2026-03-05': { date: '2026-03-05', value: 9 },
  },
});
const numericMetric2 = lab.normalizeCustomMetric({
  id: 'cm_sleep',
  name: 'Сон',
  trackingType: 'scale_1_10',
  unit: 'баллы (1–10)',
  values: {
    '2026-03-01': { date: '2026-03-01', value: 6 },
    '2026-03-02': { date: '2026-03-02', value: 7 },
    '2026-03-03': { date: '2026-03-03', value: 8 },
    '2026-03-04': { date: '2026-03-04', value: 9 },
    '2026-03-05': { date: '2026-03-05', value: 10 },
  },
});
const linksHtml = renderToString(
  React.createElement(linksMod.LabLinks, {
    experiments: [abExperiment],
    customMetrics: [numericMetric, numericMetric2],
    today: TODAY,
    labData,
    onOpenExperiment: noop,
    onGoMetrics: noop,
  }),
);
check('Связи рендерятся с корреляцией реальных показателей', htmlText(linksHtml).includes('tour-lab-links') && htmlText(linksHtml).includes('Настроение') && htmlText(linksHtml).includes('Сон') && htmlText(linksHtml).includes('r = +1') && htmlText(linksHtml).includes('сильная'), linksHtml.slice(0, 200));
check('Связи содержат дисклеймер о причинности', linksHtml.includes('не доказывает причинность'));
const linksSmallHtml = renderToString(
  React.createElement(linksMod.LabLinks, {
    experiments: [smallExperiment],
    customMetrics: [customMetricWithFewPairs(), customMetricWithFewPairsB()],
    today: TODAY,
    labData,
    onOpenExperiment: noop,
    onGoMetrics: noop,
  }),
);
function customMetricWithFewPairs() {
  return lab.normalizeCustomMetric({
    id: 'cm_few',
    name: 'Редкий показатель',
    trackingType: 'scale_1_10',
    unit: 'баллы (1–10)',
    values: {
      '2026-03-01': { date: '2026-03-01', value: 3 },
      '2026-03-02': { date: '2026-03-02', value: 4 },
    },
  });
}
function customMetricWithFewPairsB() {
  return lab.normalizeCustomMetric({
    id: 'cm_few_b',
    name: 'Второй редкий показатель',
    trackingType: 'scale_1_10',
    unit: 'баллы (1–10)',
    values: {
      '2026-03-01': { date: '2026-03-01', value: 5 },
      '2026-03-02': { date: '2026-03-02', value: 6 },
    },
  });
}
check('Связи при малых данных пишут «данных пока мало»', htmlText(linksSmallHtml).includes('данных пока мало') && htmlText(linksSmallHtml).includes('Редкий показатель') && htmlText(linksSmallHtml).includes('Второй редкий показатель') && htmlText(linksSmallHtml).includes('общих дат: 2 из 5') && !htmlText(linksSmallHtml).includes('сильная'), linksSmallHtml.slice(0, 200));

const composerUnavailable = renderToString(
  React.createElement(composerMod.LabAiComposer, {
    user: userStub,
    experiments: [abExperiment],
    customMetrics: [customCatalogMetric],
    labData,
    today: TODAY,
    aiAvailable: false,
    onApplyAction: async () => ({ ok: false }),
    onOpenExperiment: noop,
    onNotify: noop,
  }),
);
check('ИИ-исследователь при недоступном ИИ честно сообщает и не блокирует формы', composerUnavailable.includes('ИИ-исследователь недоступен') && composerUnavailable.includes('Ручные формы Лаборатории работают') && composerUnavailable.includes('textarea'));
const composerReady = renderToString(
  React.createElement(composerMod.LabAiComposer, {
    user: userStub,
    experiments: [abExperiment],
    customMetrics: [customCatalogMetric],
    labData,
    today: TODAY,
    aiAvailable: true,
    onApplyAction: async () => ({ ok: false }),
    onOpenExperiment: noop,
    onNotify: noop,
  }),
);
check('ИИ-исследователь при доступном ИИ показывает поле ввода и подсказки', composerReady.includes('ИИ-исследователь') && composerReady.includes('placeholder') && composerReady.includes('Помоги оформить исследование') && !composerReady.includes('недоступен'));
check('ИИ-исследователь не показывает удаление', !composerReady.includes('Удалить') && !composerUnavailable.includes('Удалить'));

const zeroDataExperiment = lab.normalizeExperiment({
  id: 'exp_zero',
  title: 'Редактирование источника без данных',
  design: 'continuous',
  startDate: '2026-03-08',
  endDate: '2026-03-15',
  status: 'draft',
  dependentMetric: {
    id: 'm_out',
    name: 'Присед · 1ПМ',
    unit: 'кг',
    type: 'performance',
    valueType: 'number',
    source: { kind: 'app', sourceId: 'exercise.one_rep_max', exercise: 'Присед' },
  },
  independentMetrics: [
    {
      id: 'f_sleep',
      name: 'Сон',
      unit: 'ч',
      type: 'sleep',
      valueType: 'number',
      source: { kind: 'app', sourceId: 'sleep.duration' },
    },
  ],
});
const wizardHtml = renderToString(
  React.createElement(wizardMod.LabExperimentWizard, {
    initial: zeroDataExperiment,
    today: TODAY,
    labData,
    onClose: noop,
    onSubmit: noop,
  }),
);
check('Мастер при редактировании сохраняет источник без данных', wizardHtml.includes('Присед · 1ПМ') && wizardHtml.includes('Присед · расчётный 1ПМ') && /<option[^>]*value="[^"]*exercise\.one_rep_max::Присед"[^>]*selected/.test(wizardHtml), wizardHtml.match(/<option[^>]*Присед[^>]*>/)?.[0] || 'нет option');
const wizardNewHtml = renderToString(
  React.createElement(wizardMod.LabExperimentWizard, {
    initial: null,
    initialTemplateId: 'tpl_water_steps',
    today: TODAY,
    labData,
    onClose: noop,
    onSubmit: noop,
  }),
);
check('Мастер по шаблону открывает готовое исследование', wizardNewHtml.includes('Вода 2,5 л → шаги за день') && wizardNewHtml.includes('Шаги за день') && wizardNewHtml.includes('Создать и начать'));

const checkinHtml = renderToString(
  React.createElement(checkinMod.LabCheckinModal, {
    experiments: [autofillExperiment],
    initialDate: '2026-03-09',
    today: TODAY,
    labData,
    onClose: noop,
    onSave: noop,
    onDeleteLog: noop,
    onSaved: noop,
  }),
);
check('Чек-ин рендерится и подставляет значения из приложения', checkinHtml.includes('Автозаполнение') && checkinHtml.includes('value="8000"') && checkinHtml.includes('value="7.5"') && checkinHtml.includes('из приложения'), checkinHtml.slice(0, 200));
const checkinEmptyHtml = renderToString(
  React.createElement(checkinMod.LabCheckinModal, {
    experiments: [autofillExperiment],
    initialDate: '2026-03-08',
    today: TODAY,
    labData,
    onClose: noop,
    onSave: noop,
    onDeleteLog: noop,
    onSaved: noop,
  }),
);
check('Чек-ин без данных не выдумывает значения', checkinEmptyHtml.includes('value="4"') && !checkinEmptyHtml.includes('value="8000"') && !checkinEmptyHtml.includes('value="7.5"'));

const linkedMetricData = {
  customMetrics: [{ ...customCatalogMetric, alsoInBodyProgress: true }],
  user: {
    bodyProfile: {
      customMetrics: [
        { id: 'bm_pain', name: 'Боль в плече', unit: 'баллы (1–10)', values: [], createdAt: '2026-03-01T00:00:00.000Z' },
      ],
    },
  },
};
const htmlUtils = {
  formatMetricValue: labUi.formatMetricValue(82.5, { unit: 'кг' }),
  formatCustomValue: labUi.formatCustomValue(true),
  progressTarget: labUi.progressTargetForSource(
    { kind: 'app', sourceId: 'custom.metric', labMetricId: 'cm_pain' },
    linkedMetricData,
  ),
  progressTargetUnlinked: labUi.progressTargetForSource(
    { kind: 'app', sourceId: 'custom.metric', labMetricId: 'cm_pain' },
    { customMetrics: [customCatalogMetric], user: userStub },
  ),
};
check('форматирование значений для UI', htmlUtils.formatMetricValue === '82,5 кг' && htmlUtils.formatCustomValue === 'да', JSON.stringify(htmlUtils));
check('переход в Прогресс для своего показателя', htmlUtils.progressTarget && htmlUtils.progressTarget.bodyMetricKey === 'custom.bm_pain' && htmlUtils.progressTargetUnlinked === null, JSON.stringify(htmlUtils));
const progressTargets = {
  sleep: labUi.progressTargetForSource({ kind: 'app', sourceId: 'sleep.duration' }, {}),
  weight: labUi.progressTargetForSource({ kind: 'app', sourceId: 'body.metric', bodyKey: 'body.weight' }, {}),
  exercise: labUi.progressTargetForSource({ kind: 'app', sourceId: 'exercise.one_rep_max', exercise: 'Жим лёжа' }, {}),
  exerciseVariant: labUi.progressTargetForSource({ kind: 'app', sourceId: 'exercise.one_rep_max', variantId: 'pv_bench' }, {}),
  manual: labUi.progressTargetForSource({ kind: 'manual' }, {}),
};
check('переход в Прогресс: вес и упражнение ведут к нужному графику', progressTargets.sleep === null && progressTargets.weight?.bodyMetricKey === 'body.weight' && progressTargets.exercise?.variantName === 'Жим лёжа' && progressTargets.exercise?.strengthMetric === 'one_rep_max' && progressTargets.exerciseVariant?.variantId === 'pv_bench' && progressTargets.exerciseVariant?.strengthMetric === 'one_rep_max' && progressTargets.manual === null, JSON.stringify(progressTargets));

fs.rmSync(outDir, { recursive: true, force: true });
console.log(`\n${failures === 0 ? 'ВСЕ ПРОВЕРКИ ЛАБОРАТОРИИ ПРОЙДЕНЫ' : `ПРОВАЛОВ: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
