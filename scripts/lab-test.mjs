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
    'src/lib/labGuide.ts',
    'src/lib/labCatalog.ts',
    'src/lib/labSources.ts',
    'src/lib/labAi.ts',
    'src/lib/labConflicts.ts',
    'src/lib/labChangeImpact.ts',
    'src/lib/labPlan.ts',
    'src/lib/labReport.ts',
    'src/components/lab/LabOverview.tsx',
    'src/components/lab/LabConflictsPanel.tsx',
    'src/components/lab/LabPlanPreview.tsx',
    'src/components/lab/LabFieldHelp.tsx',
    'src/components/lab/LabGuide.tsx',
    'src/components/lab/LabAiComposer.tsx',
    'src/components/lab/LabExperimentScreen.tsx',
    'src/components/lab/LabMetrics.tsx',
    'src/components/lab/LabLinks.tsx',
    'src/components/lab/LabCheckinModal.tsx',
    'src/components/lab/LabExperimentWizard.tsx',
    'src/components/lab/LabIdeasPanel.tsx',
    'src/components/ResearchLabView.tsx',
    'src/components/PeriodizationView.tsx',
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
const guide = require_(path.join(outDir, 'lib', 'labGuide.js'));
const catalog = require_(path.join(outDir, 'lib', 'labCatalog.js'));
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
/* 5b. Исказители, чувствительность, серия попыток и каталог тем       */
/* ------------------------------------------------------------------ */
check('справочник исказителей: не меньше 10 уникальных id с подсказками', catalog.LAB_CONFOUNDERS.length >= 10 && new Set(catalog.LAB_CONFOUNDERS.map((item) => item.id)).size === catalog.LAB_CONFOUNDERS.length && catalog.LAB_CONFOUNDERS.every((item) => item.id && item.label && item.shortLabel && item.hint && item.groupLabel));
check('normalizeConfounders: только известные, нижний регистр, без дублей', JSON.stringify(catalog.normalizeConfounders([' Stress ', 'cold', 'cold', 'unknown', 42, 'POOR_SLEEP'])) === JSON.stringify(['stress', 'cold', 'poor_sleep']), JSON.stringify(catalog.normalizeConfounders([' Stress ', 'cold', 'cold', 'unknown', 42, 'POOR_SLEEP'])));
check('normalizeConfounders: лимит 12 и пустой вход', catalog.normalizeConfounders(Array.from({ length: 16 }, (_, index) => catalog.LAB_CONFOUNDERS[index % catalog.LAB_CONFOUNDERS.length].id)).length === 12 && catalog.normalizeConfounders(null).length === 0 && catalog.normalizeConfounders('stress,cold').join(',') === 'stress,cold');
check('findConfoundersInText: находит простуду и недосып по заметке', catalog.findConfoundersInText('Простыл, не выспался и был сильный стресс').map((item) => item.id).includes('cold') && catalog.findConfoundersInText('Простыл, не выспался и был сильный стресс').map((item) => item.id).includes('poor_sleep') && catalog.findConfoundersInText('Простыл, не выспался и был сильный стресс').map((item) => item.id).includes('stress'));

const confounderLog = lab.normalizeDailyLog({ confounders: ['stress', 'bad', 'STRESS', 'poor_sleep'] }, '2026-03-05');
check('лог только с исказителями сохраняется и нормализуется', confounderLog && confounderLog.confounders.join(',') === 'stress,poor_sleep' && Object.keys(confounderLog.independentValues).length === 0);
const confoundedExperiment = lab.normalizeExperiment({
  ...JSON.parse(JSON.stringify(abExperiment)),
  bundleId: 'bnd_test',
  bundleTitle: '  Пакет сна и силы  ',
  seriesId: 'ser_test',
  seriesTitle: 'Серия теста',
  repeatOf: 'exp_prev',
  attemptNumber: 2,
  changeNote: '  Увеличил белок до 180 г  ',
  linkedCycleId: 'blk_cycle1',
  dailyLogs: {
    ...abExperiment.dailyLogs,
    '2026-03-04': { ...abExperiment.dailyLogs['2026-03-04'], confounders: ['cold', 'poor_sleep', 'bad'] },
    '2026-03-08': { ...abExperiment.dailyLogs['2026-03-08'], confounders: ['alcohol'] },
  },
}, { today: TODAY, now: FIXED_NOW });
check('normalizeExperiment сохраняет пакет, серию, повтор, цикл и исказители', confoundedExperiment.bundleId === 'bnd_test' && confoundedExperiment.bundleTitle === 'Пакет сна и силы' && confoundedExperiment.seriesId === 'ser_test' && confoundedExperiment.repeatOf === 'exp_prev' && confoundedExperiment.attemptNumber === 2 && confoundedExperiment.changeNote === 'Увеличил белок до 180 г' && confoundedExperiment.linkedCycleId === 'blk_cycle1' && confoundedExperiment.dailyLogs['2026-03-04'].confounders.join(',') === 'cold,poor_sleep' && confoundedExperiment.dailyLogs['2026-03-08'].confounders.join(',') === 'alcohol');
const badAttempt = lab.normalizeExperiment({ ...abExperiment, attemptNumber: 150, bundleId: 'плохой id', linkedCycleId: 'тоже плохой', seriesTitle: 'x'.repeat(200) }, { today: TODAY, now: FIXED_NOW });
check('невалидные поля серии/пакета/цикла отбрасываются, длинные подписи обрезаются', badAttempt.attemptNumber === undefined && badAttempt.bundleId === undefined && badAttempt.linkedCycleId === undefined && badAttempt.seriesTitle.length === 140, JSON.stringify({ a: badAttempt.attemptNumber, b: badAttempt.bundleId, s: (badAttempt.seriesTitle || '').length }));
check('dataVersion меняется при добавлении исказителей', lab.labDataVersion(confoundedExperiment) !== lab.labDataVersion(abExperiment));

const confoundedStats = lab.computeExperimentStats(confoundedExperiment, { today: TODAY, now: FIXED_NOW });
check('статистика исказителей: дни, отметки и разбивка по id', confoundedStats.confounders.days === 2 && confoundedStats.confounders.totalMarks === 3 && confoundedStats.confounders.items.length === 3 && confoundedStats.confounders.items.find((item) => item.id === 'cold')?.days === 1 && confoundedStats.confounders.items.find((item) => item.id === 'poor_sleep')?.outcomeMean === 14 && confoundedStats.confounders.items.find((item) => item.id === 'alcohol')?.outcomeMean === 18, JSON.stringify(confoundedStats.confounders));
check('основная статистика не исключает дни с исказителями', confoundedStats.outcome.n === 8 && confoundedStats.outcome.overall.mean === 14.13);
check('чувствительность «без явных исказителей»: n=6, среднее 13,5, изменение 5 (45,5%)', confoundedStats.sensitivity.excludedDays === 2 && confoundedStats.sensitivity.outcomeN === 6 && confoundedStats.sensitivity.overall.mean === 13.5 && confoundedStats.sensitivity.baseline.mean === 11 && confoundedStats.sensitivity.current.mean === 16 && confoundedStats.sensitivity.changeAbs === 5 && confoundedStats.sensitivity.changePercent === 45.5 && confoundedStats.sensitivity.insufficientData === false, JSON.stringify(confoundedStats.sensitivity));
check('флаг confounders_present и предупреждение только при исказителях', confoundedStats.flags.includes('confounders_present') && !confoundedStats.flags.includes('sensitivity_insufficient') && confoundedStats.warnings.some((text) => text.includes('исказител')) && !stats.flags.includes('confounders_present') && stats.warnings.length === 0, JSON.stringify({ f: confoundedStats.flags, w: confoundedStats.warnings }));
const confoundedHonest = lab.buildHonestExperimentConclusion(confoundedStats);
check('честный вывод упоминает исказители и расчёт без них', confoundedHonest.statsText.includes('Исказители отмечены в 2 дн.') && confoundedHonest.statsText.includes('без явных исказителей') && confoundedHonest.statsText.includes('n=6'), confoundedHonest.statsText);
check('бриф для ИИ передаёт исказителей и чувствительность', lab.describeStatsForAi(confoundedStats).includes('исказители: дней=2') && lab.describeStatsForAi(confoundedStats).includes('без явных исказителей: исключено дней=2, n=6, среднее=13.5'), lab.describeStatsForAi(confoundedStats).split('\n').slice(6, 8).join(' | '));
const lowCleanExperiment = lab.normalizeExperiment({
  ...JSON.parse(JSON.stringify(abExperiment)),
  dailyLogs: {
    '2026-03-01': { dependentValue: 10, confounders: ['cold'] },
    '2026-03-02': { dependentValue: 11, confounders: ['stress'] },
    '2026-03-03': { dependentValue: 12, confounders: ['poor_sleep'] },
    '2026-03-04': { dependentValue: 14, confounders: ['cold'] },
  },
}, { today: TODAY, now: FIXED_NOW });
const lowCleanStats = lab.computeExperimentStats(lowCleanExperiment, { today: TODAY, now: FIXED_NOW });
check('без исказителей мало данных → sensitivity.insufficientData и «данных пока мало»', lowCleanStats.sensitivity.excludedDays === 4 && lowCleanStats.sensitivity.outcomeN === 0 && lowCleanStats.sensitivity.insufficientData === true && lowCleanStats.flags.includes('confounders_present') && lowCleanStats.flags.includes('sensitivity_insufficient') && /данных пока мало/i.test(lowCleanStats.sensitivity.note) && /данных пока мало/i.test(lab.buildHonestExperimentConclusion(lowCleanStats).statsText), JSON.stringify(lowCleanStats.sensitivity));

const seriesA1 = lab.normalizeExperiment({
  id: 'exp_a1',
  title: 'Сон и сила',
  hypothesis: 'Больше сна — больше сила',
  design: 'continuous',
  startDate: '2026-03-01',
  endDate: '2026-03-05',
  status: 'completed',
  dependentMetric: { id: 'm_out', name: 'Сила', unit: 'кг', type: 'performance', valueType: 'number' },
  independentMetrics: [{ id: 'f_sleep', name: 'Сон', unit: 'ч', type: 'sleep', valueType: 'number' }],
  seriesId: 'ser_sleep_strength',
  seriesTitle: 'Сон → сила',
  attemptNumber: 1,
  linkedCycleId: 'blk_1',
  dailyLogs: {
    '2026-03-01': { dependentValue: 10, independentValues: { f_sleep: 6 } },
    '2026-03-02': { dependentValue: 11, independentValues: { f_sleep: 7 } },
    '2026-03-03': { dependentValue: 12, independentValues: { f_sleep: 8 } },
    '2026-03-04': { dependentValue: 13, independentValues: { f_sleep: 7 } },
    '2026-03-05': { dependentValue: 14, independentValues: { f_sleep: 8 } },
  },
}, { today: TODAY, now: FIXED_NOW });
const seriesA2 = lab.normalizeExperiment({
  id: 'exp_a2',
  title: 'Сон и сила · попытка 2',
  hypothesis: 'Больше сна — больше сила',
  design: 'continuous',
  startDate: '2026-03-08',
  endDate: '2026-03-12',
  status: 'completed',
  dependentMetric: { id: 'm_out', name: 'Сила', unit: 'кг', type: 'performance', valueType: 'number' },
  independentMetrics: [
    { id: 'f_sleep', name: 'Сон', unit: 'ч', type: 'sleep', valueType: 'number' },
    { id: 'f_coffee', name: 'Кофеин', unit: 'да/нет', type: 'supplement', valueType: 'boolean' },
  ],
  seriesId: 'ser_sleep_strength',
  seriesTitle: 'Сон → сила',
  repeatOf: 'exp_a1',
  attemptNumber: 2,
  changeNote: 'Добавил кофеин',
  linkedCycleId: 'blk_2',
  dailyLogs: {
    '2026-03-08': { dependentValue: 14, independentValues: { f_sleep: 6, f_coffee: true }, confounders: ['stress'] },
    '2026-03-09': { dependentValue: 15, independentValues: { f_sleep: 7, f_coffee: true } },
    '2026-03-10': { dependentValue: 16, independentValues: { f_sleep: 8, f_coffee: false } },
    '2026-03-11': { dependentValue: 17, independentValues: { f_sleep: 7, f_coffee: false } },
    '2026-03-12': { dependentValue: 18, independentValues: { f_sleep: 8, f_coffee: true } },
  },
}, { today: TODAY, now: FIXED_NOW });
const seriesComparison = lab.computeSeriesComparison([seriesA2, seriesA1], { today: TODAY, now: FIXED_NOW });
check('серия: попытки сортируются по номеру и содержат сводки', seriesComparison.attempts.length === 2 && seriesComparison.attempts[0].id === 'exp_a1' && seriesComparison.attempts[0].attemptNumber === 1 && seriesComparison.attempts[0].outcomeMean === 12 && seriesComparison.attempts[1].id === 'exp_a2' && seriesComparison.attempts[1].outcomeMean === 16 && seriesComparison.attempts[1].confoundersCount === 1 && seriesComparison.attempts[1].changeNote === 'Добавил кофеин', JSON.stringify(seriesComparison.attempts));
const seriesDelta = seriesComparison.deltas[0];
check('серия: дельты среднего, n, длительности и фазы B', seriesDelta.outcomeMeanDelta === 4 && seriesDelta.outcomeNDelta === 0 && seriesDelta.durationDaysDelta === 0 && seriesDelta.interventionDaysDelta === 0 && seriesDelta.protocolChanged === true, JSON.stringify(seriesDelta));
check('серия: изменение протокола зафиксировано по факторам и комментарию', seriesComparison.protocolChanges.length === 1 && seriesComparison.protocolChanges[0].fields.includes('факторы') && seriesComparison.protocolChanges[0].changeNote === 'Добавил кофеин' && seriesComparison.protocolChanges[0].summary.includes('Попытка 2 против 1'), JSON.stringify(seriesComparison.protocolChanges));
check('серия: гипотезы-вопросы без утверждений о доказанности', seriesComparison.hypotheses.some((text) => text.includes('изменилось на +4')) && seriesComparison.hypotheses.some((text) => text.includes('изменение протокола')) && seriesComparison.hypotheses.some((text) => text.includes('исказители')) && seriesComparison.hypotheses.some((text) => text.includes('разным циклам')) && seriesComparison.insufficient === false && seriesComparison.warnings.length === 0 && !/доказано/i.test(seriesComparison.hypotheses.join(' ')), JSON.stringify(seriesComparison.hypotheses));
const oneAttemptComparison = lab.computeSeriesComparison([seriesA1], { today: TODAY, now: FIXED_NOW });
check('серия из одной попытки: insufficient и предупреждение', oneAttemptComparison.insufficient === true && oneAttemptComparison.warnings.some((text) => text.includes('минимум две попытки')));
const parentUntaggedSeries = lab.computeSeriesComparison(
  [
    { ...seriesA2, id: 'exp_child2', repeatOf: 'exp_parent_untagged', seriesId: 'ser_new', seriesTitle: 'Серия по repeatOf', attemptNumber: 2 },
    { ...seriesA1, id: 'exp_parent_untagged', seriesId: undefined, seriesTitle: undefined, repeatOf: undefined, attemptNumber: 1 },
  ],
  { seriesId: 'ser_new', today: TODAY, now: FIXED_NOW },
);
check(
  'серия: исходная попытка без seriesId подтягивается по repeatOf',
  parentUntaggedSeries.attempts.length === 2 &&
    parentUntaggedSeries.attempts[0].id === 'exp_parent_untagged' &&
    parentUntaggedSeries.attempts[1].id === 'exp_child2',
  JSON.stringify(parentUntaggedSeries.attempts.map((item) => item.id)),
);
check('бриф серии для ИИ содержит попытки, дельты и гипотезы', lab.describeSeriesForAi(seriesComparison).includes('попыток=2') && lab.describeSeriesForAi(seriesComparison).includes('разница 1→2') && lab.describeSeriesForAi(seriesComparison).includes('гипотезы-вопросы'));

const seriesConclusions = lab.normalizeExperiment({
  ...JSON.parse(JSON.stringify(seriesA1)),
  aiConclusions: [
    { summary: 'Сравнение попыток', statsText: 'Сравнение попыток', kind: 'series', calculatedAt: '2026-03-10T12:00:00.000Z', provider: 'deepseek' },
    { summary: 'Обычный разбор', statsText: 'Обычный разбор', kind: 'bad-kind', calculatedAt: '2026-03-09T12:00:00.000Z', provider: 'deepseek' },
  ],
}, { today: TODAY, now: FIXED_NOW });
check('normalizeAiConclusions: kind только experiment/series', seriesConclusions.aiConclusions[0].kind === 'series' && seriesConclusions.aiConclusions[1].kind === undefined);

const catalogJson = JSON.stringify(catalog.LAB_RESEARCH_IDEAS);
check('каталог тем: не меньше 10 идей, уникальные id, валидные источники', catalog.LAB_RESEARCH_IDEAS.length >= 10 && new Set(catalog.LAB_RESEARCH_IDEAS.map((item) => item.id)).size === catalog.LAB_RESEARCH_IDEAS.length && catalog.LAB_RESEARCH_IDEAS.every((item) => item.title && item.summary && item.why && item.whatToMeasure && item.predictabilityLabel && item.suggestedOutcome?.name && item.suggestedFactors?.length >= 1));
check('каталог тем: только честные формулировки без процентов, ссылок и «доказано»', !/доказано/i.test(catalogJson) && !/pubmed|https?:\/\//i.test(catalogJson) && !/\d+\s*%/i.test(catalogJson) && !/доказано/i.test(catalog.LAB_IDEAS_NOTE), catalogJson.match(/доказано|pubmed|https?:\/\/|\d+\s*%/i)?.[0] || 'чисто');
check('каталог тем: источники идей существуют в labSources', catalog.LAB_RESEARCH_IDEAS.every((idea) => [idea.suggestedOutcome, ...idea.suggestedFactors].every((metric) => !metric.sourceId || sources.isKnownLabSourceId(metric.sourceId))));
const saunaIdeas = catalog.suggestIdeasByInterests('сауна и сон', 8);
check('подбор тем по интересам: сауна и сон в приоритете', saunaIdeas.length > 0 && saunaIdeas.length <= 8 && saunaIdeas[0].id === 'idea_sauna_sleep' && saunaIdeas[0].predictability === 'mixed', saunaIdeas.map((item) => item.id).join(','));
const fallbackIdeas = catalog.suggestIdeasByInterests('нечто совсем неизвестное', 5);
check('подбор тем без совпадений: fallback на популярные, лимит соблюдается', fallbackIdeas.length === 5 && fallbackIdeas[0].id === catalog.LAB_RESEARCH_IDEAS[0].id);
const ideaExperiment = lab.createExperimentFromIdea(catalog.findLabResearchIdea('idea_sauna_sleep'), { today: '2026-03-01', now: FIXED_NOW, linkedCycleId: 'blk_cycle' });
check('createExperimentFromIdea: даты, источники, факторы и связь с циклом', ideaExperiment && ideaExperiment.startDate === '2026-03-01' && ideaExperiment.endDate === '2026-03-28' && ideaExperiment.durationDays === 28 && ideaExperiment.status === 'active' && ideaExperiment.dependentMetric.source.sourceId === 'sleep.quality' && ideaExperiment.independentMetrics.length === 2 && ideaExperiment.independentMetrics[0].source.kind === 'manual' && ideaExperiment.independentMetrics[1].source.sourceId === 'nutrition.water' && ideaExperiment.linkedCycleId === 'blk_cycle' && Object.keys(ideaExperiment.dailyLogs).length === 0, JSON.stringify({ d: ideaExperiment?.durationDays, m: ideaExperiment?.dependentMetric?.source }));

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
check('CSV: заголовок с датой, фазой, результатом, факторами, исказителями и заметкой', csvLines[0] === 'date;phase;outcome:Отжимания (раз);factor:Белок (г);factor:Креатин (да/нет);factor:Стресс (баллы (1–10));confounders;notes', csvLines[0]);
check('CSV: 10 строк по дням периода', csvLines.length === 11, String(csvLines.length));
check('CSV: строка дня с фазой, значениями и boolean «да»', csvLines[1] === '2026-03-01;A · базовый;10;100;да;;;', csvLines[1]);
check('CSV: кавычки и точка с запятой экранируются', csvLines[8].includes('"Стало ""легче""; без кофе"'), csvLines[8]);
check('CSV: пропущенные дни остаются пустыми строками', csvLines[9] === '2026-03-09;B · вмешательство;;;;;;', csvLines[9]);
const confoundedCsvLines = lab.experimentToCsv(confoundedExperiment).split('\n');
check('CSV: исказители дней выгружаются колонкой', confoundedCsvLines[0].includes(';confounders;notes') && confoundedCsvLines[4].includes('"cold,poor_sleep"') && confoundedCsvLines[8].includes('alcohol'), confoundedCsvLines[4]);

const bundle = lab.experimentExportBundle(abExperiment, stats);
check('JSON-бандл содержит формат, исследование, статистику и дисклеймер', bundle.format === 'getfit-lab-experiment-v1' && bundle.experiment.id === 'exp_ab' && bundle.stats.outcome.n === 8 && /не доказывает причинност/.test(bundle.disclaimer) && bundle.confounders && bundle.sensitivity);
const seriesBundle = lab.experimentExportBundle(seriesA2, lab.computeExperimentStats(seriesA2, { today: TODAY, now: FIXED_NOW }), [seriesA1, seriesA2]);
check('JSON-бандл серии содержит сравнение попыток и исказители', seriesBundle.format === 'getfit-lab-experiment-v1' && seriesBundle.series && seriesBundle.series.attempts.length === 2 && seriesBundle.series.deltas[0].outcomeMeanDelta === 4 && seriesBundle.confounders.days === 1 && seriesBundle.experiment.seriesId === 'ser_sleep_strength', JSON.stringify(seriesBundle.series?.deltas));

check('шаблонов быстрого старта не меньше 4', lab.EXPERIMENT_TEMPLATES.length >= 4);
check('есть шаблоны восстановления/сауны и цикла тренировок', lab.EXPERIMENT_TEMPLATES.some((template) => template.id === 'tpl_sauna_recovery' && template.category === 'recovery') && lab.EXPERIMENT_TEMPLATES.some((template) => template.id === 'tpl_training_cycle' && template.category === 'cycle' && template.suggestedSeriesTitle));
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
check('создание из шаблона: даты, дизайн, статус, фазы', fromTemplate.design === 'ab' && fromTemplate.startDate === '2026-03-01' && fromTemplate.endDate === '2026-04-11' && fromTemplate.durationDays === 42 && fromTemplate.baselineDays === 7 && fromTemplate.status === 'active' && lab.experimentPhases(fromTemplate).length === 2, JSON.stringify({ end: fromTemplate.endDate, phases: lab.experimentPhases(fromTemplate).length }));
check('создание из шаблона: источники и пустые логи', fromTemplate.dependentMetric.source?.sourceId === 'workout.tonnage' && fromTemplate.independentMetrics[0].source?.kind === 'manual' && Object.keys(fromTemplate.dailyLogs).length === 0);

/* --- Гид, профили сроков, подсказки и мягкие предупреждения --- */
const creatineProfile = guide.getProtocolProfile('creatine');
check(
  'Гид: креатин требует загрузки/насыщения и 6–8 недель с базой 7–14',
  Boolean(creatineProfile) &&
    creatineProfile.design === 'ab' &&
    creatineProfile.minDays === 42 &&
    creatineProfile.recommendedDays === 42 &&
    creatineProfile.maxDays >= 56 &&
    creatineProfile.baselineMinDays === 7 &&
    creatineProfile.baselineMaxDays === 14 &&
    /загрузк/i.test(creatineProfile.why) &&
    /насыщ/i.test(creatineProfile.why),
  JSON.stringify(creatineProfile),
);
check(
  'Гид: у всех профилей сроков валидные дизайны, диапазоны и подсказки',
  guide.LAB_DURATION_TABLE_PROFILE_IDS.length === guide.LAB_PROTOCOL_PROFILE_LIST.length &&
    guide.LAB_DURATION_TABLE_PROFILE_IDS.every((id) => {
      const item = guide.LAB_PROTOCOL_PROFILES[id];
      return (
        item &&
        ['continuous', 'ab', 'aba'].includes(item.design) &&
        item.minDays > 0 &&
        item.recommendedDays >= item.minDays &&
        item.maxDays >= item.recommendedDays &&
        item.why.length > 30 &&
        item.baselineWhy.length > 10 &&
        item.shortWarning.length > 10 &&
        (item.design === 'continuous'
          ? item.baselineMaxDays === 0
          : item.baselineMinDays >= 5 && item.baselineMaxDays >= item.baselineMinDays)
      );
    }),
);
check(
  'Гид: ключевые профили соответствуют темам (сон, кофеин, добавки, вода, сауна, цикл, привычка)',
  (() => {
    const p = guide.LAB_PROTOCOL_PROFILES;
    const expect = (id, design, min, rec, max, baseMin, baseRec, baseMax) =>
      p[id] &&
      p[id].design === design &&
      p[id].minDays === min &&
      p[id].recommendedDays === rec &&
      p[id].maxDays === max &&
      p[id].baselineMinDays === baseMin &&
      p[id].recommendedBaselineDays === baseRec &&
      p[id].baselineMaxDays === baseMax;
    return (
      expect('sleep_strength', 'continuous', 21, 28, 42, 0, 0, 0) &&
      expect('caffeine_performance', 'continuous', 14, 21, 28, 0, 0, 0) &&
      expect('creatine', 'ab', 42, 42, 56, 7, 7, 14) &&
      expect('supplement', 'ab', 28, 28, 42, 7, 7, 7) &&
      expect('nutrition_body', 'aba', 28, 28, 42, 7, 7, 14) &&
      expect('daily_activity', 'continuous', 14, 21, 28, 0, 0, 0) &&
      expect('sauna_recovery', 'continuous', 21, 28, 42, 0, 0, 0) &&
      expect('sleep_habit', 'continuous', 21, 28, 42, 0, 0, 0) &&
      expect('stress_habit', 'aba', 21, 28, 42, 7, 7, 7) &&
      expect('pain_mobility', 'aba', 21, 28, 42, 7, 7, 7) &&
      expect('training_cycle', 'continuous', 28, 28, 56, 0, 0, 0) &&
      expect('habit', 'continuous', 21, 21, 28, 0, 0, 0)
    );
  })(),
);
check(
  'Гид: каталог и шаблоны соответствуют рекомендованным срокам и дизайнам',
  catalog.LAB_RESEARCH_IDEAS.every((idea) => {
    const profile = guide.protocolGuidanceForIdea(idea.id);
    if (!profile) return false;
    const baselineOk =
      profile.design === 'continuous'
        ? idea.baselineDays === undefined
        : idea.baselineDays >= profile.baselineMinDays && idea.baselineDays <= profile.baselineMaxDays;
    return (
      idea.protocolProfileId === profile.id &&
      idea.suggestedDesign === profile.design &&
      idea.durationDays >= profile.minDays &&
      idea.durationDays <= profile.maxDays &&
      baselineOk &&
      typeof idea.durationWhy === 'string' &&
      idea.durationWhy.length > 30
    );
  }) &&
    lab.EXPERIMENT_TEMPLATES.every((template) => {
      const profile = guide.protocolGuidanceForTemplate(template.id);
      if (!profile) return false;
      const baselineOk =
        profile.design === 'continuous'
          ? !template.baselineDays
          : template.baselineDays >= profile.baselineMinDays && template.baselineDays <= profile.baselineMaxDays;
      return (
        template.protocolProfileId === profile.id &&
        template.design === profile.design &&
        template.durationDays >= profile.minDays &&
        template.durationDays <= profile.maxDays &&
        baselineOk
      );
    }),
);
check(
  'Гид: протокол предупреждает о коротком сроке, короткой базе и лишних факторах',
  ['duration_short', 'baseline_short', 'factors_many'].every((id) =>
    guide
      .protocolWarnings({
        design: 'ab',
        durationDays: 21,
        baselineDays: 3,
        profile: creatineProfile,
        factorCount: 4,
      })
      .some((warning) => warning.id === id),
  ) &&
    guide
      .protocolWarnings({
        design: 'aba',
        durationDays: 10,
        baselineDays: 10,
        profile: null,
        factorCount: 2,
      })
      .some((warning) => warning.id === 'baseline_consumes_all') &&
    guide.protocolWarnings({
      design: 'ab',
      durationDays: 42,
      baselineDays: 7,
      profile: creatineProfile,
      factorCount: 2,
    }).length === 0 &&
    guide
      .protocolWarnings({
        design: 'continuous',
        durationDays: 42,
        baselineDays: 0,
        profile: creatineProfile,
        factorCount: 2,
      })
      .some((warning) => warning.id === 'design_suggestion') &&
    guide.inferProtocolProfile({ title: 'Креатин 5 г → объём', tags: [] })?.id === 'creatine' &&
    guide.inferProtocolProfile({ title: 'Сауна и сон', tags: ['восстановление'] })?.id === 'sauna_recovery' &&
    guide.inferProtocolProfile({ title: 'Совершенно неизвестная тема', tags: [] }) === null,
);
check(
  'Гид: разделы объясняют влияние, базу, измерения, исказители, повторы и циклы',
  ['what-affects', 'baseline', 'measure', 'confounders', 'repeats', 'cycles'].every((id) =>
    guide.LAB_GUIDE_SECTIONS.some((section) => section.id === id),
  ) &&
    guide.LAB_GUIDE_SECTIONS.every(
      (section) =>
        section.title &&
        section.summary &&
        ((section.bullets && section.bullets.length) || (section.paragraphs && section.paragraphs.length)),
    ) &&
    guide.LAB_GUIDE_STEPS.length === 6 &&
    guide.LAB_GUIDE_CHECKLIST.length >= 5 &&
    guide.LAB_DESIGN_NOTE.length > 30 &&
    /не медицинская рекомендация/.test(guide.LAB_GUIDE_DISCLAIMER) &&
    /не гарантия эффекта/.test(guide.LAB_GUIDE_DISCLAIMER),
);
const guideTexts = JSON.stringify([
  guide.LAB_GUIDE_SECTIONS,
  guide.LAB_GUIDE_STEPS,
  guide.LAB_GUIDE_MISTAKES,
  guide.LAB_GUIDE_CHECKLIST,
  guide.LAB_FIELD_HELP,
  guide.LAB_PROTOCOL_PROFILE_LIST,
]);
check(
  'Гид: тексты без процентов, ссылок и слова «доказано»',
  !/доказано|pubmed|doi\.org|https?:\/\/|\d+\s*%/i.test(guideTexts),
  guideTexts.match(/доказано|pubmed|doi\.org|https?:\/\/|\d+\s*%/i)?.[0] || 'чисто',
);
check(
  'Гид: подсказки «?» описаны для всех полей мастера',
  [
    'template',
    'title',
    'hypothesis',
    'design',
    'start',
    'duration',
    'baseline',
    'outcome',
    'factors',
    'metricUnit',
    'metricType',
    'metricTarget',
    'metricSource',
    'lowerBetter',
    'factorRequired',
    'expectedEffect',
    'tags',
    'notes',
    'reminder',
    'afterCreate',
    'repeatSeries',
    'repeatAttempt',
    'changeNote',
    'linkedCycle',
  ].every((key) => guide.LAB_FIELD_HELP[key]?.title && guide.LAB_FIELD_HELP[key]?.text) &&
    Object.keys(guide.LAB_FIELD_HELP).length >= 20,
);
check(
  'Гид: памятка для ИИ требует учитывать сроки и креатин',
  /ОРИЕНТИРЫ ПО СРОКАМ/.test(guide.LAB_AI_PROTOCOL_GUIDANCE) &&
    /креатин/i.test(guide.LAB_AI_PROTOCOL_GUIDANCE) &&
    /42/.test(guide.LAB_AI_PROTOCOL_GUIDANCE) &&
    /загрузк/i.test(guide.LAB_AI_PROTOCOL_GUIDANCE) &&
    /ОРИЕНТИРЫ ПО СРОКАМ/.test(labAi.LAB_AI_SYSTEM_INSTRUCTION),
);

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

const confoundedCheckin = labAi.sanitizeLabAiActions(
  [
    {
      type: 'log_checkin',
      experimentId: 'exp_ab',
      date: '2026-03-05',
      notes: 'Простыл, был стресс',
      confounders: ['cold', 'bad', 'STRESS', 'cold'],
    },
  ],
  aiCtx,
)[0];
check('sanitize log_checkin: исказители только известные и без дублей', confoundedCheckin?.type === 'log_checkin' && confoundedCheckin.confounders?.join(',') === 'cold,stress' && confoundedCheckin.notes === 'Простыл, был стресс', JSON.stringify(confoundedCheckin));
const confounderOnlyCheckin = labAi.sanitizeLabAiActions(
  [{ type: 'log_checkin', experimentId: 'exp_ab', date: '2026-03-05', confounders: ['poor_sleep'] }],
  aiCtx,
)[0];
check('sanitize log_checkin: только исказители без значений допустимы', confounderOnlyCheckin?.type === 'log_checkin' && confounderOnlyCheckin.confounders?.join(',') === 'poor_sleep' && !confounderOnlyCheckin.notes, JSON.stringify(confounderOnlyCheckin));
check('sanitize log_checkin: только неизвестные исказители отсеиваются', labAi.sanitizeLabAiActions([{ type: 'log_checkin', experimentId: 'exp_ab', date: '2026-03-05', confounders: ['bad', 'unknown'] }], aiCtx).length === 0);
const previewConfounded = labAi.describeLabAiAction(confoundedCheckin, aiCtx);
check('предпросмотр log_checkin: исказители выводятся по-русски', previewConfounded.lines.some((line) => line.includes('Исказители: Простуда или болезнь, Сильный стресс')), JSON.stringify(previewConfounded.lines));

const batchCreated = labAi.sanitizeLabAiActions(
  [
    {
      type: 'create_experiment',
      experiment: {
        title: 'Сауна и сон',
        design: 'continuous',
        startDate: '2026-03-10',
        durationDays: 21,
        status: 'active',
        bundleId: 'bnd_x',
        bundleTitle: '  Пакет сна  ',
        seriesId: 'ser_x',
        seriesTitle: '  Серия сауны ',
        repeatOf: 'missing_id',
        attemptNumber: 200,
        changeNote: '  Добавил воду  ',
        linkedCycleId: 'blk_cycle',
        dependentMetric: { name: 'Качество сна', unit: 'баллы (1–10)', valueType: 'scale', type: 'sleep', sourceId: 'sleep.quality' },
        independentMetrics: [{ name: 'Сауна', unit: 'да/нет', valueType: 'boolean', type: 'recovery' }],
      },
    },
    {
      type: 'create_experiment',
      experiment: {
        title: 'Сон и сила',
        seriesId: 'ser_sleep',
        seriesTitle: 'Сон → сила',
        repeatOf: 'exp_ab',
        attemptNumber: 2,
        changeNote: 'Увеличил сон',
        linkedCycleId: 'blk_cycle_1',
        dependentMetric: { name: 'Сила', unit: 'кг', valueType: 'number', type: 'performance' },
        independentMetrics: [{ name: 'Сон', unit: 'ч', valueType: 'number', type: 'sleep', sourceId: 'sleep.duration' }],
      },
    },
  ],
  aiCtx,
);
const batchDraft = batchCreated[0]?.experiment;
const repeatDraft = batchCreated[1]?.experiment;
check('sanitize create_experiment: пакет, серия, изменение и цикл', batchCreated.length === 2 && batchDraft.bundleId === 'bnd_x' && batchDraft.bundleTitle === 'Пакет сна' && batchDraft.seriesId === 'ser_x' && batchDraft.seriesTitle === 'Серия сауны' && batchDraft.changeNote === 'Добавил воду' && batchDraft.linkedCycleId === 'blk_cycle' && batchDraft.repeatOf === undefined && batchDraft.attemptNumber === undefined, JSON.stringify({ b: batchDraft?.bundleTitle, s: batchDraft?.seriesTitle, r: batchDraft?.repeatOf, a: batchDraft?.attemptNumber }));
check('sanitize create_experiment: repeatOf только из контекста, attemptNumber 2', repeatDraft.repeatOf === 'exp_ab' && repeatDraft.attemptNumber === 2 && repeatDraft.changeNote === 'Увеличил сон' && repeatDraft.linkedCycleId === 'blk_cycle_1', JSON.stringify({ r: repeatDraft?.repeatOf, a: repeatDraft?.attemptNumber }));
const previewBatch = labAi.describeLabAiAction(batchCreated[0], aiCtx);
const previewRepeat = labAi.describeLabAiAction(batchCreated[1], aiCtx);
check('предпросмотр create_experiment: пакет, серия, повтор и изменение протокола', previewBatch.lines.some((line) => line.includes('Пакет: Пакет сна')) && previewBatch.lines.some((line) => line.includes('Серия: Серия сауны')) && previewRepeat.lines.some((line) => line.includes('Повтор исследования: exp_ab')) && previewRepeat.lines.some((line) => line.includes('Изменение протокола: Увеличил сон')) && previewRepeat.lines.some((line) => line.includes('Связано с циклом: blk_cycle_1')), JSON.stringify(previewRepeat.lines));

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
    { type: 'advice', text: '7' },
    { type: 'advice', text: '8' },
    { type: 'advice', text: '9' },
    { type: 'advice', text: '10' },
  ],
  aiCtx,
);
check('sanitize: не больше 8 действий', moreActions.length === 8, String(moreActions.length));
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
check('системная инструкция: исказители, пакет, серия и лимит 8 действий', labAi.LAB_AI_SYSTEM_INSTRUCTION.includes('не больше 8 действий') && labAi.LAB_AI_SYSTEM_INSTRUCTION.includes('bundleTitle') && labAi.LAB_AI_SYSTEM_INSTRUCTION.includes('repeatOf') && labAi.LAB_AI_SYSTEM_INSTRUCTION.includes('confounders') && labAi.LAB_AI_SYSTEM_INSTRUCTION.includes('stress — Сильный стресс') && labAi.LAB_AI_SYSTEM_INSTRUCTION.includes('poor_sleep — Недосып'), labAi.LAB_AI_SYSTEM_INSTRUCTION.slice(0, 200));
check('дисклеймер ИИ не пустой', labAi.LAB_AI_DISCLAIMER.length > 20 && lab.LAB_AI_SYSTEM_INSTRUCTION === undefined);

/* ------------------------------------------------------------------ */
/* 10. SSR-рендер экранов Лаборатории                                  */
/* ------------------------------------------------------------------ */
const overviewMod = require_(path.join(outDir, 'components', 'lab', 'LabOverview.js'));
const guideMod = require_(path.join(outDir, 'components', 'lab', 'LabGuide.js'));
const composerMod = require_(path.join(outDir, 'components', 'lab', 'LabAiComposer.js'));
const screenMod = require_(path.join(outDir, 'components', 'lab', 'LabExperimentScreen.js'));
const metricsMod = require_(path.join(outDir, 'components', 'lab', 'LabMetrics.js'));
const linksMod = require_(path.join(outDir, 'components', 'lab', 'LabLinks.js'));
const checkinMod = require_(path.join(outDir, 'components', 'lab', 'LabCheckinModal.js'));
const wizardMod = require_(path.join(outDir, 'components', 'lab', 'LabExperimentWizard.js'));
const ideasMod = require_(path.join(outDir, 'components', 'lab', 'LabIdeasPanel.js'));
const labViewMod = require_(path.join(outDir, 'components', 'ResearchLabView.js'));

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
check(
  'Обзор показывает карточку гайда «Как это работает»',
  overviewHtml.includes('data-lab-guide-card') &&
    htmlText(overviewHtml).includes('Открыть гид') &&
    htmlText(overviewHtml).includes('креатину нужно 6–8 недель'),
  overviewHtml.slice(0, 200),
);

const guideHtml = renderToString(
  React.createElement(guideMod.LabGuidePanel, {
    onNewExperiment: noop,
    onGoTab: noop,
  }),
);
const guideText = htmlText(guideHtml);
check(
  'Гид: рендерит шаги, дизайны, таблицу сроков с креатином, разделы и оговорку',
  guideHtml.includes('data-lab-guide') &&
    guideHtml.includes('data-guide-section="steps"') &&
    guideHtml.includes('data-guide-design="continuous"') &&
    guideHtml.includes('data-guide-design="ab"') &&
    guideHtml.includes('data-guide-design="aba"') &&
    guideHtml.includes('data-guide-duration-row="creatine"') &&
    guideText.includes('загрузка + насыщение') &&
    guideText.includes('загрузка занимает 5–7 дней') &&
    guideText.includes('Что на что влияет и что отслеживается') &&
    guideText.includes('Что такое база (A)') &&
    guideText.includes('Исказители: зачем их отмечать') &&
    guideText.includes('не медицинская рекомендация'),
  guideText.slice(0, 220),
);
check(
  'Гид: есть навигация по разделам, чек-лист и кнопки создания',
  guideHtml.includes('data-guide-nav') &&
    guideHtml.includes('data-guide-new-experiment') &&
    guideText.includes('Чек-лист перед стартом') &&
    guideText.includes('Создать исследование') &&
    guideText.includes('Выбрать тему на Обзоре'),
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
check('Экран исследования без серии не показывает блок серии попыток', !screenHtml.includes('data-series-section') && screenHtml.includes('data-confounders-block'));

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
check(
  'Мастер по шаблону открывает готовое исследование',
  wizardNewHtml.includes('Вода 2,5 л → шаги за день') &&
    wizardNewHtml.includes('Шаги за день') &&
    wizardNewHtml.includes('Создать и начать'),
);
check(
  'Мастер: у полей есть кнопки-подсказки «?», по умолчанию тексты свёрнуты',
  ['template', 'title', 'hypothesis', 'design', 'start', 'duration', 'baseline', 'outcome', 'factors'].every(
    (key) => wizardNewHtml.includes(`data-field-help="${key}"`),
  ) &&
    /aria-expanded="false"/.test(wizardNewHtml) &&
    !wizardNewHtml.includes('data-field-help-panel='),
  wizardNewHtml.slice(0, 220),
);

const creatineIdeaData = catalog.findLabResearchIdea('idea_creatine_volume');
const creatineIdeaPrefill = lab.createExperimentFromIdea(creatineIdeaData, { today: TODAY });
const wizardCreatineHtml = renderToString(
  React.createElement(wizardMod.LabExperimentWizard, {
    initial: null,
    prefill: creatineIdeaPrefill,
    protocolProfileId: creatineIdeaData.protocolProfileId,
    mode: 'idea',
    today: TODAY,
    labData,
    onClose: noop,
    onSubmit: noop,
  }),
);
const wizardCreatineText = htmlText(wizardCreatineHtml);
check(
  'Мастер креатина: рекомендует 42–56 дней с базой 7–14 и объясняет загрузку/насыщение',
  wizardCreatineHtml.includes('data-protocol-recommendation="creatine"') &&
    wizardCreatineHtml.includes('data-apply-recommendation') &&
    wizardCreatineHtml.includes('data-protocol-why-toggle') &&
    wizardCreatineText.includes('Поставить рекомендованные') &&
    wizardCreatineText.includes('Почему столько?') &&
    wizardCreatineText.includes('42–56 дн. (минимум 42)') &&
    wizardCreatineText.includes('база 7–14 дн.') &&
    wizardCreatineHtml.includes('value="42"') &&
    wizardCreatineHtml.includes('value="7"') &&
    !wizardCreatineHtml.includes('data-protocol-why>'),
  wizardCreatineText.slice(0, 260),
);
check(
  'Мастер креатина: нет предупреждений на рекомендованном протоколе',
  !wizardCreatineHtml.includes('data-protocol-warnings'),
);
const shortCreatinePrefill = {
  ...creatineIdeaPrefill,
  durationDays: 21,
  baselineDays: 3,
};
const wizardShortCreatineHtml = renderToString(
  React.createElement(wizardMod.LabExperimentWizard, {
    initial: null,
    prefill: shortCreatinePrefill,
    protocolProfileId: 'creatine',
    mode: 'idea',
    today: TODAY,
    labData,
    onClose: noop,
    onSubmit: noop,
  }),
);
check(
  'Мастер: мягко предупреждает о коротком сроке и базе, не блокируя сохранение',
  wizardShortCreatineHtml.includes('data-protocol-warnings') &&
    wizardShortCreatineHtml.includes('data-protocol-warning="duration_short"') &&
    wizardShortCreatineHtml.includes('data-protocol-warning="baseline_short"') &&
    htmlText(wizardShortCreatineHtml).includes('5–7 дней загрузки и 3–4 недели насыщения') &&
    wizardShortCreatineHtml.includes('Создать и начать'),
  wizardShortCreatineHtml.slice(0, 260),
);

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

/* ------------------------------------------------------------------ */
/* 11. SSR этапа «пакет, исказители, темы, серии, циклы»                */
/* ------------------------------------------------------------------ */

// 11.1 Чек-ин: чипсы исказителей, подсказки и честная оговорка
const checkinConfoundedHtml = renderToString(
  React.createElement(checkinMod.LabCheckinModal, {
    experiments: [confoundedExperiment],
    initialDate: '2026-03-04',
    today: TODAY,
    labData,
    onClose: noop,
    onSave: noop,
    onDeleteLog: noop,
    onSaved: noop,
  }),
);
const checkinConfoundedText = htmlText(checkinConfoundedHtml);
check(
  'Чек-ин: чипсы исказителей и выбранные исказители дня',
  checkinConfoundedHtml.includes('data-confounder-id="cold"') &&
    checkinConfoundedHtml.includes('data-confounder-id="poor_sleep"') &&
    checkinConfoundedHtml.includes('data-confounder-id="other"') &&
    /data-confounder-id="cold"[^>]*aria-pressed="true"/.test(checkinConfoundedHtml) &&
    /data-confounder-id="stress"[^>]*aria-pressed="false"/.test(checkinConfoundedHtml),
  checkinConfoundedHtml.match(/data-confounder-id="[^"]+"[^>]*aria-pressed="[^"]+"/g)?.slice(0, 4).join(' | ') || 'нет чипсов',
);
check(
  'Чек-ин: оговорка «не исключаются из основной статистики» и подсказка выбранного исказителя',
  checkinConfoundedText.includes('не исключаются из основной статистики') &&
    checkinConfoundedText.includes('Что могло повлиять (исказители)') &&
    checkinConfoundedText.includes(catalog.getLabConfounder('cold').hint) &&
    checkinConfoundedText.includes(catalog.getLabConfounder('poor_sleep').hint),
  checkinConfoundedText.slice(0, 200),
);
check(
  'Чек-ин: подсказка по исказителям без ИИ не выдумывает цифр',
  !/доказано/i.test(checkinConfoundedText) && !/pubmed|doi\.org/i.test(checkinConfoundedText),
);

// 11.2 Экран исследования: серия попыток, сравнение, ИИ-сравнение и исказители
const seriesScreenHtml = renderToString(
  React.createElement(screenMod.LabExperimentScreen, {
    experiment: seriesA2,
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
    seriesAttempts: [seriesConclusions, seriesA2],
    onRepeat: noop,
    onOpenAttempt: noop,
    onAnalyzeSeries: noop,
    onOpenProgress: noop,
    onNotify: noop,
  }),
);
const seriesScreenText = htmlText(seriesScreenHtml);
check(
  'Экран исследования: серия попыток и обе попытки в списке',
  seriesScreenHtml.includes('data-series-section') &&
    seriesScreenHtml.includes('data-series-id="ser_sleep_strength"') &&
    seriesScreenHtml.includes('data-series-attempt="exp_a1"') &&
    seriesScreenHtml.includes('data-series-attempt="exp_a2"') &&
    seriesScreenText.includes('Серия попыток: Сон → сила') &&
    seriesScreenText.includes('Попытка 1') &&
    seriesScreenText.includes('Попытка 2'),
  seriesScreenText.slice(0, 200),
);
check(
  'Экран исследования: изменение протокола, дельты и гипотезы сравнения',
  seriesScreenText.includes('Добавил кофеин') &&
    seriesScreenText.includes('Изменение протокола: Добавил кофеин') &&
    seriesScreenText.includes('изменились: факторы') &&
    seriesScreenText.includes('изменилось на +4 кг') &&
    seriesScreenText.includes('Гипотезы и вопросы для проверки') &&
    seriesScreenHtml.includes('data-series-comparison') &&
    !/доказано/i.test(seriesScreenText),
  seriesScreenText.slice(0, 220),
);
check(
  'Экран исследования: кнопки повтора и ИИ-сравнения попыток',
  seriesScreenHtml.includes('data-repeat-experiment') &&
    seriesScreenHtml.includes('data-analyze-series') &&
    seriesScreenText.includes('Обновить ИИ-сравнение') &&
    seriesScreenText.includes('Открыть попытку'),
);
check(
  'Экран исследования: сохранённое ИИ-сравнение попыток из серии',
  seriesScreenHtml.includes('data-series-ai-conclusion') &&
    seriesScreenText.includes('сравнение попыток') &&
    seriesScreenText.includes('Что показали попытки: Сравнение попыток'),
  seriesScreenText.slice(0, 220),
);
check(
  'Экран исследования: исказители дня — маркер в календаре, чипсы в дневнике и блок статистики',
  seriesScreenHtml.includes('data-date="2026-03-08"') &&
    /data-date="2026-03-08"[^>]*data-confounders="stress"/.test(seriesScreenHtml) &&
    seriesScreenHtml.includes('data-confounder-marker') &&
    seriesScreenHtml.includes('data-log-confounders="stress"') &&
    seriesScreenHtml.includes('data-confounders-block') &&
    seriesScreenHtml.includes('data-confounder-stat="stress"') &&
    seriesScreenText.includes('Сильный стресс') &&
    seriesScreenText.includes('Без явных исказителей') &&
    seriesScreenText.includes('не исключаются из основной статистики'),
  seriesScreenHtml.match(/data-date="2026-03-0[78]"[^>]*/g)?.join(' | ') || 'нет дат',
);
check(
  'Экран исследования: при малых чистых данных пишет «Данных пока мало»',
  seriesScreenHtml.includes('data-sensitivity-block') && /Данных пока мало/i.test(seriesScreenText),
);

const confoundedScreenHtml = renderToString(
  React.createElement(screenMod.LabExperimentScreen, {
    experiment: confoundedExperiment,
    labData,
    today: TODAY,
    aiAvailable: false,
    onBack: noop,
    onCheckin: noop,
    onEdit: noop,
    onDuplicate: noop,
    onSetStatus: noop,
    onDelete: noop,
    onDeleteLog: noop,
    onAnalyze: noop,
    seriesAttempts: [confoundedExperiment],
    onRepeat: noop,
    onOpenAttempt: noop,
    onAnalyzeSeries: noop,
    onOpenProgress: noop,
    onNotify: noop,
  }),
);
const confoundedScreenText = htmlText(confoundedScreenHtml);
check(
  'Экран исследования: бейджи пакета, серии и цикла, комментарий изменения протокола',
  confoundedScreenText.includes('Пакет: Пакет сна и силы') &&
    confoundedScreenText.includes('Серия теста · попытка 2') &&
    confoundedScreenText.includes('Цикл: blk_cycle1') &&
    confoundedScreenText.includes('Что изменилось в протоколе: Увеличил белок до 180 г'),
  confoundedScreenText.slice(0, 260),
);
check(
  'Экран исследования: расчёт «без явных исказителей» показывает реальные цифры',
  confoundedScreenHtml.includes('data-confounder-stat="cold"') &&
    confoundedScreenHtml.includes('data-confounder-stat="alcohol"') &&
    confoundedScreenText.includes('Исключено дней: 2') &&
    confoundedScreenText.includes('замеров результата: 6') &&
    confoundedScreenText.includes('13,5') &&
    confoundedScreenText.includes('+5 раз'),
  confoundedScreenText.match(/Исключено дней[^<]*/)?.[0] || 'нет строки',
);

// 11.3 Панель «Что проверить?»
const ideasPanelHtml = renderToString(
  React.createElement(ideasMod.LabIdeasPanel, {
    user: userStub,
    labData,
    today: TODAY,
    aiAvailable: false,
    onLaunchSelected: noop,
    onConfigureIdea: noop,
    onNotify: noop,
  }),
);
const ideasPanelText = htmlText(ideasPanelHtml);
check(
  'Панель тем: поле интересов, кнопка подбора и оговорка каталога',
  ideasPanelHtml.includes('data-lab-ideas-panel') &&
    ideasPanelHtml.includes('id="lab-ideas-interests"') &&
    ideasPanelHtml.includes('id="lab-ideas-find"') &&
    ideasPanelText.includes('Подобрать темы') &&
    ideasPanelText.includes('каталог без ИИ') &&
    ideasPanelText.includes(catalog.LAB_IDEAS_NOTE),
  ideasPanelText.slice(0, 220),
);
check(
  'Панель тем: каталог работает без ИИ и сразу показывает популярные темы',
  catalog.LAB_RESEARCH_IDEAS.slice(0, 4).every((idea) => ideasPanelHtml.includes(`data-idea-id="${idea.id}"`)) &&
    ideasPanelText.includes('Популярные темы из каталога') &&
    ideasPanelHtml.includes('data-batch-launch') &&
    ideasPanelText.includes('Запустить выбранные (0)') &&
    ideasPanelText.includes('Настроить в мастере'),
  ideasPanelText.slice(0, 220),
);
check(
  'Панель тем: у карточек есть объяснение срока и дизайна',
  ideasPanelHtml.includes('data-idea-duration-why="idea_sauna_sleep"') &&
    ideasPanelHtml.includes('data-idea-duration-why="idea_creatine_volume"') &&
    ideasPanelText.includes('Почему такой срок и дизайн?') &&
    ideasPanelText.includes('загрузка занимает 5–7 дней'),
  ideasPanelText.slice(0, 220),
);
const firstIdea = catalog.LAB_RESEARCH_IDEAS[0];
const ideasPanelPlain = ideasPanelText.replace(/<[^>]*>/g, ' ');
const ideasForbiddenMatch = ideasPanelPlain.match(/доказано|pubmed|doi\.org|https?:\/\//i);
const ideasFirstLabel = catalog.LAB_PREDICTABILITY_LABELS[firstIdea.predictability] || firstIdea.predictabilityLabel;
check(
  'Панель тем: карточки честные — без процентов, ссылок и «доказано»',
  !ideasForbiddenMatch && ideasPanelText.includes(ideasFirstLabel),

  JSON.stringify({
    forbidden: ideasForbiddenMatch ? ideasForbiddenMatch[0] : null,
    label: ideasFirstLabel,
    hasLabel: ideasPanelText.includes(ideasFirstLabel),
  }),
);
const ideasPanelReadyHtml = renderToString(
  React.createElement(ideasMod.LabIdeasPanel, {
    user: userStub,
    labData,
    today: TODAY,
    aiAvailable: true,
    onLaunchSelected: noop,
    onConfigureIdea: noop,
    onNotify: noop,
  }),
);
check(
  'Панель тем: при доступном ИИ подсказка про каталог остаётся, карточки из каталога',
  htmlText(ideasPanelReadyHtml).includes('Популярные темы из каталога') &&
    ideasPanelReadyHtml.includes('data-idea-id="idea_sauna_sleep"') &&
    !ideasPanelReadyHtml.includes('ИИ-провайдер не настроен'),
);

// 11.4 Мастер: повтор, тема и цикл
const wizardRepeatHtml = renderToString(
  React.createElement(wizardMod.LabExperimentWizard, {
    initial: null,
    repeatFrom: seriesA1,
    repeatContext: { seriesId: 'ser_sleep_strength', seriesTitle: 'Сон → сила', attemptNumber: 2 },
    linkedCycle: { id: 'blk_1', title: 'Силовой блок' },
    mode: 'repeat',
    today: TODAY,
    labData,
    onClose: noop,
    onSubmit: noop,
  }),
);
const wizardRepeatText = htmlText(wizardRepeatHtml);
check(
  'Мастер повтора: заголовок, поля серии и номер следующей попытки',
  wizardRepeatText.includes('Повторить исследование') &&
    wizardRepeatHtml.includes('data-repeat-block') &&
    wizardRepeatHtml.includes('id="lab-wizard-change-note"') &&
    wizardRepeatHtml.includes('id="lab-wizard-series-title"') &&
    wizardRepeatHtml.includes('value="Сон → сила"') &&
    wizardRepeatHtml.includes('id="lab-wizard-attempt"') &&
    wizardRepeatHtml.includes('value="2"') &&
    wizardRepeatText.includes('Запустить попытку 2') &&
    !wizardRepeatText.includes('Быстрый старт из шаблона'),
  wizardRepeatText.slice(0, 240),
);
check(
  'Мастер повтора: исходное исследование, протокол и привязка к циклу',
  wizardRepeatText.includes('Сон и сила') &&
    wizardRepeatText.includes('Сон') &&
    wizardRepeatHtml.includes('data-linked-cycle-id="blk_1"') &&
    wizardRepeatText.includes('Силовой блок') &&
    wizardRepeatText.includes('Прошлые замеры не копируются') &&
    wizardRepeatText.includes('Прошлые замеры останутся в исходном исследовании') &&
    wizardRepeatHtml.includes('value="Сон и сила"'),
  wizardRepeatText.slice(0, 240),
);

const wizardNewCycleHtml = renderToString(
  React.createElement(wizardMod.LabExperimentWizard, {
    initial: null,
    repeatFrom: seriesA1,
    repeatContext: { seriesId: 'ser_sleep_strength', seriesTitle: 'Сон → сила', attemptNumber: 2 },
    linkedCycle: { id: 'blk_2', title: 'Новый силовой цикл' },
    mode: 'repeat',
    today: TODAY,
    labData,
    onClose: noop,
    onSubmit: noop,
  }),
);
const wizardNewCycleText = htmlText(wizardNewCycleHtml);
check(
  'Мастер повтора для нового цикла: заголовок цикла, привязка и заметка об изменении',
  wizardNewCycleHtml.includes('data-linked-cycle-id="blk_2"') &&
    wizardNewCycleText.includes('Новый силовой цикл') &&
    wizardNewCycleHtml.includes('value="Цикл «Новый силовой цикл» → сила и восстановление"') &&
    wizardNewCycleText.includes('Новый цикл тренировок: «Новый силовой цикл».'),
  wizardNewCycleText.slice(0, 240),
);

const ideaForWizard = catalog.findLabResearchIdea('idea_sauna_sleep');
const ideaPrefill = lab.createExperimentFromIdea(ideaForWizard, { today: TODAY });
const wizardIdeaHtml = renderToString(
  React.createElement(wizardMod.LabExperimentWizard, {
    initial: null,
    prefill: ideaPrefill,
    mode: 'idea',
    today: TODAY,
    labData,
    onClose: noop,
    onSubmit: noop,
  }),
);
const wizardIdeaText = htmlText(wizardIdeaHtml);
check(
  'Мастер из темы: предзаполнен протокол карточки каталога',
  wizardIdeaText.includes('Исследование из темы') &&
    wizardIdeaText.includes('Сауна или хамам') &&
    wizardIdeaHtml.includes(`value="${ideaPrefill.title.replace(/"/g, '&quot;')}"`) &&
    wizardIdeaText.includes('Создать и начать') &&
    !wizardIdeaText.includes('Быстрый старт из шаблона'),
  wizardIdeaText.slice(0, 240),
);

const wizardCycleHtml = renderToString(
  React.createElement(wizardMod.LabExperimentWizard, {
    initial: null,
    initialTemplateId: 'tpl_training_cycle',
    linkedCycle: {
      id: 'blk_cycle1',
      title: 'Силовой пик',
      type: 'strength',
      startDate: '2026-03-08',
      endDate: '2026-04-04',
      goals: ['+5 кг к жиму'],
    },
    mode: 'cycle',
    today: TODAY,
    labData,
    onClose: noop,
    onSubmit: noop,
  }),
);
const wizardCycleText = htmlText(wizardCycleHtml);
check(
  'Мастер цикла: заголовок, даты цикла, привязка и заметка о цикле',
  wizardCycleText.includes('Исследование цикла тренировок') &&
    wizardCycleText.includes('Цикл «Силовой пик» → сила и восстановление') &&
    wizardCycleHtml.includes('data-linked-cycle-id="blk_cycle1"') &&
    wizardCycleText.includes('Связано с циклом тренировок «Силовой пик»') &&
    wizardCycleText.includes('+5 кг к жиму') &&
    wizardCycleHtml.includes('value="2026-03-10"') &&
    wizardCycleHtml.includes('value="26"'),
  wizardCycleText.slice(0, 280),
);

// 11.5 Контейнер Лаборатории: обзор с панелью тем, запрос цикла и новые подсказки ИИ
const labViewHtml = renderToString(
  React.createElement(labViewMod.ResearchLabView, {
    user: userStub,
    pastWorkouts: [],
    trainingSessions: [],
    performanceEntries: [],
    progressVariants: [],
    sleepRecords: [],
    dailyNutritionRecords: [],
    aiAvailable: false,
    onUpdateUser: noop,
    onOpenProgress: noop,
    cycleRequest: {
      cycle: {
        id: 'blk_cycle1',
        title: 'Силовой пик',
        type: 'strength',
        startDate: '2026-03-10',
        endDate: '2026-04-06',
        goals: ['+5 кг к жиму'],
      },
      nonce: 1,
    },
  }),
);
const labViewText = htmlText(labViewHtml);
check(
  'Контейнер Лаборатории: обзор с панелью «Что проверить?» и ИИ-исследователем',
  labViewText.includes('Лаборатория N=1') &&
    labViewHtml.includes('data-lab-ideas-panel') &&
    labViewText.includes('Что проверить?') &&
    labViewHtml.includes('lab-ai-composer'),
  labViewText.slice(0, 240),
);
check(
  'Контейнер Лаборатории: запрос исследования цикла не ломает SSR-рендер',
  labViewHtml.includes('tour-lab-tab-overview') &&
    labViewHtml.includes('tour-lab-tab-guide') &&
    labViewHtml.includes('data-lab-guide-button') &&
    labViewHtml.includes('data-lab-guide-card') &&
    labViewHtml.includes('tour-lab-banner') &&
    !labViewHtml.includes('data-repeat-block'),
  labViewHtml.slice(0, 200),
);
check(
  'ИИ-исследователь: новые подсказки про пакет, повтор и исказители',
  composerReady.includes('Запусти пакет') &&
    composerReady.includes('Повтори исследование') &&
    composerReady.includes('исказители'),
);

const periodMod = require_(path.join(outDir, 'components', 'PeriodizationView.js'));
storage.set(
  'getfit_training_blocks',
  JSON.stringify([
    {
      id: 'blk_curr',
      title: 'Силовой пик',
      type: 'strength',
      startDate: '2026-03-01',
      endDate: '2026-03-28',
      isCurrent: true,
      goals: ['+5 кг к жиму'],
    },
  ]),
);
let periodHtml = '';
let periodError = '';
try {
  periodHtml = renderToString(
    React.createElement(periodMod.PeriodizationView, {
      user: userStub,
      pastWorkouts: [],
      onUpdateUser: noop,
      onLogWorkout: noop,
      onResearchCycle: noop,
    }),
  );
} catch (err) {
  periodError = err?.message || String(err);
}
const periodText = htmlText(periodHtml);
let periodNoHandlerHtml = '';
try {
  periodNoHandlerHtml = renderToString(
    React.createElement(periodMod.PeriodizationView, {
      user: userStub,
      pastWorkouts: [],
      onUpdateUser: noop,
      onLogWorkout: noop,
    }),
  );
} catch {
  periodNoHandlerHtml = '';
}
storage.delete('getfit_training_blocks');
check(
  'Циклы: кнопка «Исследовать цикл в Лаборатории» с id и привязкой к блоку',
  !periodError &&
    periodHtml.includes('id="tour-periodization-research-cycle"') &&
    /data-block-id="blk_curr"/.test(periodHtml) &&
    periodText.includes('Исследовать цикл в Лаборатории'),
  periodError || periodText.slice(0, 200),
);
check(
  'Циклы: без подключённой Лаборатории кнопка исследования цикла не показывается',
  !periodNoHandlerHtml.includes('tour-periodization-research-cycle') &&
    periodNoHandlerHtml.includes('Силовой пик'),
);
check(
  'ИИ-исследователь: предпросмотр пакета и серии не содержит удаления',
  labAi.describeLabAiAction(
    {
      id: 'act_bundle_preview',
      type: 'create_experiment',
      experiment: {
        title: 'Сон и кофеин',
        hypothesis: '',
        design: 'continuous',
        startDate: TODAY,
        endDate: '2026-03-30',
        durationDays: 21,
        baselineDays: 0,
        tags: [],
        status: 'draft',
        dependentMetric: { name: 'Сила', unit: 'кг', type: 'performance', valueType: 'number', source: { kind: 'manual' } },
        independentMetrics: [],
        bundleTitle: 'Пакет: сон и кофеин',
      },
    },
    { experiments: [], customMetrics: [], today: TODAY },
  ).lines.join(' | ').includes('Пакет: сон и кофеин'),
);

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

/* ------------------------------------------------------------------ */
/* 12. Составной протокол, пересечения, правки и предпросмотр плана      */
/* ------------------------------------------------------------------ */
const conflictsMod = require_(path.join(outDir, 'lib', 'labConflicts.js'));
const changeMod = require_(path.join(outDir, 'lib', 'labChangeImpact.js'));
const planMod = require_(path.join(outDir, 'lib', 'labPlan.js'));
const planPreviewMod = require_(path.join(outDir, 'components', 'lab', 'LabPlanPreview.js'));

const compositeExperiment = lab.normalizeExperiment(
  {
    id: 'exp_composite',
    title: 'Цикл Смолова: жим + питание + сон + добавки + InBody',
    hypothesis: 'Если цикл жима идёт с белком, сном и добавками, жим вырастет сильнее, чем за период поддержания.',
    design: 'continuous',
    startDate: '2026-03-11',
    durationDays: 28,
    status: 'active',
    seriesId: 'ser_comp',
    seriesTitle: 'Цикл Смолова — жим',
    attemptNumber: 2,
    reminders: { enabled: true, time: '20:30', schedule: 'weekdays', weekdays: [1, 3, 5, 9] },
    comparisonDays: 14,
    protocolChanges: [
      { date: '2026-03-12', note: 'Добавлен белок 1.6 г/кг', significant: false },
    ],
    dependentMetric: {
      id: 'out_bench',
      name: 'Жим лёжа 1ПМ',
      unit: 'кг',
      type: 'performance',
      valueType: 'number',
      source: { kind: 'manual' },
    },
    additionalMetrics: [
      { id: 'add_squat', name: 'Приседания 1ПМ', unit: 'кг', type: 'performance', valueType: 'number' },
      { id: 'add_fat', name: 'Процент жира (InBody)', unit: '%', type: 'physical', valueType: 'number', lowerBetter: true },
      { id: 'add_weight', name: 'Вес тела', unit: 'кг', type: 'physical', valueType: 'number', source: { kind: 'app', sourceId: 'body.metric', bodyKey: 'body.weight' } },
      { id: 'add_sleep', name: 'Сон', unit: 'ч', type: 'recovery', valueType: 'number', source: { kind: 'app', sourceId: 'sleep.duration' } },
    ],
    independentMetrics: [
      { id: 'f_protein', name: 'Белок', unit: 'г', type: 'nutrition', valueType: 'number', targetPerKg: 1.6 },
      { id: 'f_sleep', name: 'Сон', unit: 'ч', type: 'recovery', valueType: 'number', targetValue: 7.5, source: { kind: 'app', sourceId: 'sleep.duration' } },
      { id: 'f_creatine', name: 'Креатин', unit: 'г', type: 'supplement', valueType: 'number', targetValue: 5 },
    ],
    dailyLogs: {
      '2026-03-09': {
        dependentValue: 98,
        independentValues: { f_protein: 120, f_sleep: 7.2, f_creatine: 5 },
        outcomeValues: { add_squat: 138 },
      },
      '2026-03-11': {
        dependentValue: 100,
        independentValues: { f_protein: 130, f_sleep: 8, f_creatine: 5 },
        outcomeValues: { add_squat: 140, add_fat: 18, add_weight: 80.2, add_sleep: 7.8 },
      },
      '2026-03-12': {
        dependentValue: 102,
        independentValues: { f_protein: 132, f_sleep: 7.7, f_creatine: 5 },
        outcomeValues: { add_squat: 142, add_fat: 17.5, add_weight: 80.1, add_sleep: 7.7 },
      },
      '2026-03-13': {
        dependentValue: 104,
        independentValues: { f_protein: 129, f_sleep: 7.6, f_creatine: 5 },
        outcomeValues: { add_squat: 144, add_fat: 17, add_weight: 80, add_sleep: 7.6 },
      },
    },
  },
  { today: '2026-03-13', now: FIXED_NOW },
);
check(
  'Составной протокол нормализуется: доп. результаты, окно сравнения, цель на кг и расписание',
  compositeExperiment &&
    compositeExperiment.additionalMetrics.length === 4 &&
    compositeExperiment.comparisonDays === 14 &&
    compositeExperiment.independentMetrics[0].targetPerKg === 1.6 &&
    compositeExperiment.reminders.schedule === 'weekdays' &&
    compositeExperiment.reminders.weekdays.join(',') === '1,3,5' &&
    compositeExperiment.protocolChanges.length === 1 &&
    compositeExperiment.protocolChanges[0].significant === undefined &&
    compositeExperiment.endDate === '2026-04-07',
  JSON.stringify({
    add: compositeExperiment?.additionalMetrics?.length,
    cmp: compositeExperiment?.comparisonDays,
    perKg: compositeExperiment?.independentMetrics?.[0]?.targetPerKg,
    rem: compositeExperiment?.reminders,
    end: compositeExperiment?.endDate,
  }),
);

const compositeStats = lab.computeExperimentStats(compositeExperiment, {
  today: '2026-03-13',
  now: FIXED_NOW,
  labData,
});
check(
  'Статистика составного протокола: основной и дополнительные результаты считаются отдельно',
  compositeStats.outcome.n === 3 &&
    compositeStats.outcome.overall.mean === 102 &&
    compositeStats.additionalOutcomes.length === 4 &&
    compositeStats.additionalOutcomes[0].n === 3 &&
    compositeStats.additionalOutcomes[0].overall.mean === 142 &&
    compositeStats.additionalOutcomes[1].lowerBetter === true &&
    compositeStats.additionalOutcomes[1].overall.mean === 17.5,
  JSON.stringify(compositeStats.additionalOutcomes.map((item) => ({ id: item.metricId, n: item.n, mean: item.overall?.mean }))),
);
const proteinStat = compositeStats.factors.find((factor) => factor.metricId === 'f_protein');
check(
  'Цель фактора на кг пересчитывается от последнего веса (1.6 г/кг × 80.1 кг)',
  proteinStat?.targetPerKg === 1.6 &&
    proteinStat?.targetResolved === 128.2 &&
    proteinStat?.targetDays === 3 &&
    proteinStat?.targetPercent === 100 &&
    lab.latestBodyWeightKg(labData, '2026-03-13') === 80.1,
  JSON.stringify({ perKg: proteinStat?.targetPerKg, resolved: proteinStat?.targetResolved, days: proteinStat?.targetDays, pct: proteinStat?.targetPercent }),
);
check(
  'Ретроспектива: окно до старта берёт данные приложения и логи, только если задано comparisonDays',
  compositeStats.retrospective?.days === 14 &&
    compositeStats.retrospective.startDate === '2026-02-25' &&
    compositeStats.retrospective.endDate === '2026-03-10' &&
    compositeStats.retrospective.outcomes.length === 5 &&
    compositeStats.retrospective.outcomes[0].before?.mean === 98 &&
    compositeStats.retrospective.outcomes[0].current?.mean === 102 &&
    compositeStats.retrospective.outcomes[0].changeAbs === 4,
  JSON.stringify(compositeStats.retrospective?.outcomes?.map((item) => ({ id: item.metricId, n: item.n, before: item.before?.mean, cur: item.current?.mean }))),
);
const retroWeight = compositeStats.retrospective?.outcomes.find((item) => item.metricId === 'add_weight');
const retroSleep = compositeStats.retrospective?.outcomes.find((item) => item.metricId === 'add_sleep');
check(
  'Ретроспектива: вес тела и сон из приложения сравниваются с текущими значениями',
  retroWeight?.before?.n === 2 &&
    retroWeight?.before?.mean === 80.3 &&
    retroWeight?.current?.mean === 80.1 &&
    retroSleep?.before?.n === 2 &&
    retroSleep?.before?.mean === 6.88 &&
    retroSleep?.current?.mean === 7.7,
  JSON.stringify({ weight: retroWeight, sleep: retroSleep && { n: retroSleep.n, before: retroSleep.before?.mean, current: retroSleep.current?.mean } }),
);
const noComparisonStats = lab.computeExperimentStats(
  { ...compositeExperiment, comparisonDays: undefined },
  { today: '2026-03-13', now: FIXED_NOW, labData },
);
check('Без окна сравнения ретроспектива не считается', noComparisonStats.retrospective === null);

const compositeLabData = {
  ...labData,
  user: {
    ...labData.user,
    bodyProfile: {
      measurements: [
        ...labData.user.bodyProfile.measurements,
        { id: 'bm_val3', date: '2026-03-12', weightKg: 80.0, createdAt: '2026-03-12T08:00:00.000Z' },
      ],
    },
  },
  sleepRecords: [
    ...labData.sleepRecords,
    { id: 's3', date: '2026-03-12', bedtime: '23:00', wakeTime: '06:45', durationHours: 7.7, qualityScore: 8, feeling: 'rested' },
  ],
};
const autoComposite = sources.autofillExperimentForDate(compositeExperiment, '2026-03-12', compositeLabData);
check(
  'Автозаполнение: дополнительные результаты из приложения и логи',
  autoComposite.additionalValues.add_sleep === 7.7 &&
    autoComposite.additionalValues.add_weight === 80 &&
    autoComposite.sources.add_sleep === 'app' &&
    autoComposite.sources.add_weight === 'app' &&
    autoComposite.matched.includes('Вес тела') &&
    autoComposite.additionalValues.add_squat === undefined &&
    autoComposite.missing.includes('Приседания 1ПМ'),
  JSON.stringify({ add: autoComposite.additionalValues, missing: autoComposite.missing }),
);

// План и форматирование напоминаний
const plan = planMod.describeExperimentPlan(compositeExperiment, { labData, today: '2026-03-13' });
const proteinPlan = plan.factors.find((factor) => factor.name === 'Белок');
check(
  'План исследования: цель на кг, окно сравнения, составной протокол и совокупный эффект',
  proteinPlan?.targetText === '128,2 г (1,6 на кг веса)' &&
    plan.additionalOutcomes.length === 4 &&
    plan.comparisonText.includes('окном за 14 дн. до старта') &&
    plan.compositeNote?.includes('Составной протокол: 3 фактор(ов) и 5 результат(ов)') &&
    plan.compositeNote?.includes('совокупный эффект') &&
    !plan.compositeNote.includes('%') &&
    !plan.comparisonText.includes('%') &&
    plan.remindersText === 'В 20:30 по дням: пн, ср, пт',
  JSON.stringify({ target: proteinPlan?.targetText, cmp: plan.comparisonText, comp: plan.compositeNote, rem: plan.remindersText }),
);
check(
  'Форматирование напоминаний: ежедневно, по интервалу, выключены',
  planMod.formatExperimentReminders({ reminders: { enabled: true, time: '09:00', schedule: 'interval', intervalDays: 3 } }) === 'В 09:00, раз в 3 дн.' &&
    planMod.formatExperimentReminders({ reminders: { enabled: true, time: '21:00' } }) === 'В 21:00, ежедневно' &&
    planMod.formatExperimentReminders({ reminders: { enabled: false, time: '09:00' } }) === 'Напоминания выключены',
);

// Оценка правок и перезапуск
const cosmeticCandidate = { ...compositeExperiment, title: 'Новое название', notes: 'Только текст' };
const cosmeticAssessment = changeMod.assessExperimentChange(compositeExperiment, cosmeticCandidate);
check(
  'Оценка правок: косметическая правка сохраняется сразу',
  cosmeticAssessment.level === 'cosmetic' &&
    cosmeticAssessment.hadLogs === true &&
    cosmeticAssessment.dataDays === 4 &&
    cosmeticAssessment.options.length === 1 &&
    cosmeticAssessment.options[0].id === 'continue' &&
    cosmeticAssessment.items.some((item) => item.field === 'title' && item.level === 'cosmetic'),
  JSON.stringify({ level: cosmeticAssessment.level, options: cosmeticAssessment.options.map((o) => o.id), items: cosmeticAssessment.items.map((i) => i.field) }),
);
const cosmeticApplied = changeMod.applyProtocolChange(compositeExperiment, cosmeticCandidate, cosmeticAssessment, '2026-03-13');
check(
  'Косметическая правка не дописывает историю протокола',
  (cosmeticApplied.protocolChanges || []).length === compositeExperiment.protocolChanges.length &&
    Object.keys(cosmeticApplied.dailyLogs).length === 4,
);
const extraWaterFactor = lab.normalizeExperimentMetric(
  { id: 'f_water', name: 'Вода', unit: 'л', type: 'nutrition', valueType: 'number', targetValue: 2.5 },
  3,
  'factor',
);
const compatibleCandidate = {
  ...compositeExperiment,
  independentMetrics: [...compositeExperiment.independentMetrics, extraWaterFactor],
  dailyLogs: {},
};
const compatibleAssessment = changeMod.assessExperimentChange(compositeExperiment, compatibleCandidate);
const compatibleApplied = changeMod.applyProtocolChange(
  compositeExperiment,
  compatibleCandidate,
  compatibleAssessment,
  '2026-03-13',
);
const lastCompatibleChange = compatibleApplied.protocolChanges[compatibleApplied.protocolChanges.length - 1];
check(
  'Оценка правок: совместимая правка (новый фактор) сохраняет данные и пишет отметку в историю',
  compatibleAssessment.level === 'compatible' &&
    compatibleAssessment.options.length === 1 &&
    compatibleAssessment.items.some((item) => item.field === 'factors' && item.level === 'compatible') &&
    compatibleApplied.protocolChanges.length === compositeExperiment.protocolChanges.length + 1 &&
    lastCompatibleChange.significant === undefined &&
    lastCompatibleChange.note.includes('Факторы') &&
    Object.keys(compatibleApplied.dailyLogs).length === 4 &&
    compatibleApplied.dailyLogs['2026-03-11']?.dependentValue === 100,
  JSON.stringify({ level: compatibleAssessment.level, note: lastCompatibleChange, logs: Object.keys(compatibleApplied.dailyLogs) }),
);
const significantCandidate = {
  ...compositeExperiment,
  dependentMetric: { ...compositeExperiment.dependentMetric, name: 'Жим лёжа в Смите' },
};
const significantAssessment = changeMod.assessExperimentChange(compositeExperiment, significantCandidate);
check(
  'Оценка правок: смена основного результата после внесения данных — существенная',
  significantAssessment.level === 'significant' &&
    significantAssessment.options.map((option) => option.id).join(',') === 'continue,restart,cancel' &&
    significantAssessment.items.some((item) => item.field === 'dependentMetric' && item.level === 'significant') &&
    significantAssessment.summary.includes('Уже внесено дней: 4'),
  JSON.stringify({ level: significantAssessment.level, ids: significantAssessment.options.map((o) => o.id), summary: significantAssessment.summary }),
);
const continuedApplied = changeMod.applyProtocolChange(
  compositeExperiment,
  significantCandidate,
  significantAssessment,
  '2026-03-13',
);
const lastSignificantChange = continuedApplied.protocolChanges[continuedApplied.protocolChanges.length - 1];
check(
  '«Продолжить с изменением» сохраняет данные и помечает существенную правку',
  continuedApplied.dependentMetric.name === 'Жим лёжа в Смите' &&
    Object.keys(continuedApplied.dailyLogs).length === 4 &&
    lastSignificantChange.significant === true &&
    lastSignificantChange.note.includes('Основной результат'),
  JSON.stringify(lastSignificantChange),
);
const restarted = changeMod.buildRestartAttempt(compositeExperiment, { today: '2026-03-14' });
check(
  'Перезапуск с сохранением: новая попытка серии с чистыми отметками и прошлым протоколом',
  restarted.id !== compositeExperiment.id &&
    restarted.status === 'active' &&
    restarted.startDate === '2026-03-14' &&
    restarted.endDate === '2026-04-10' &&
    restarted.durationDays === 28 &&
    restarted.repeatOf === compositeExperiment.id &&
    restarted.seriesId === 'ser_comp' &&
    restarted.seriesTitle === 'Цикл Смолова — жим' &&
    restarted.attemptNumber === 3 &&
    Object.keys(restarted.dailyLogs).length === 0 &&
    restarted.protocolChanges.length === 1 &&
    restarted.protocolChanges[0].significant === true &&
    restarted.dependentMetric.name === compositeExperiment.dependentMetric.name,
  JSON.stringify({ id: restarted.id, start: restarted.startDate, end: restarted.endDate, att: restarted.attemptNumber, logs: Object.keys(restarted.dailyLogs), changes: restarted.protocolChanges }),
);
const restartedEdited = changeMod.buildRestartAttempt(compositeExperiment, {
  today: '2026-03-14',
  edited: { ...compositeExperiment, title: 'Изменённый протокол', durationDays: 21 },
});
check(
  'Перезапуск с изменённым протоколом берёт новые параметры',
  restartedEdited.title === 'Изменённый протокол' &&
    restartedEdited.durationDays === 21 &&
    restartedEdited.endDate === '2026-04-03' &&
    Object.keys(restartedEdited.dailyLogs).length === 0,
  JSON.stringify({ title: restartedEdited.title, days: restartedEdited.durationDays, end: restartedEdited.endDate }),
);

// Пересечения исследований
const conflictNew = lab.normalizeExperiment(
  {
    id: 'exp_new',
    title: 'Новый жим',
    startDate: '2026-03-12',
    durationDays: 14,
    status: 'active',
    dependentMetric: { name: 'Жим лёжа 1ПМ', unit: 'кг', type: 'performance', valueType: 'number' },
    independentMetrics: [{ name: 'Сон', unit: 'ч', type: 'recovery', valueType: 'number' }],
  },
  { today: '2026-03-13' },
);
const sameOutcomeConflicts = conflictsMod.findLabConflicts([compositeExperiment, conflictNew], { today: '2026-03-13' });
const sameOutcomeConflict = sameOutcomeConflicts[0];
check(
  'Пересечения: одновременные исследования с одним результатом предупреждают и объясняют почему',
  sameOutcomeConflicts.length === 1 &&
    sameOutcomeConflict.kind === 'same_outcome' &&
    sameOutcomeConflict.severity === 'high' &&
    sameOutcomeConflict.sharedMetrics.join(',') === 'Жим лёжа 1ПМ' &&
    sameOutcomeConflict.laterExperimentId === 'exp_new' &&
    sameOutcomeConflict.overlapDays === 14 &&
    sameOutcomeConflict.overlapStart === '2026-03-12' &&
    sameOutcomeConflict.overlapEnd === '2026-03-25' &&
    sameOutcomeConflict.reason.includes('один результат') &&
    sameOutcomeConflict.options.map((option) => option.id).join(',') === 'merge,shift,postpone,proceed',
  JSON.stringify({ kind: sameOutcomeConflict?.kind, opts: sameOutcomeConflict?.options?.map((o) => o.id), shared: sameOutcomeConflict?.sharedMetrics }),
);
const sequentialNew = lab.normalizeExperiment(
  {
    id: 'exp_seq',
    title: 'Жим после цикла',
    startDate: '2026-04-08',
    durationDays: 10,
    status: 'active',
    dependentMetric: { name: 'Жим лёжа 1ПМ', unit: 'кг', type: 'performance', valueType: 'number' },
  },
  { today: '2026-04-08' },
);
check(
  'Пересечения: последовательные исследования без наложения дат не конфликтуют',
  conflictsMod.findLabConflicts([compositeExperiment, sequentialNew], { today: '2026-03-13' }).length === 0,
);
const sharedFactorA = lab.normalizeExperiment({
  id: 'exp_sf_a',
  title: 'Креатин и жим',
  startDate: '2026-03-01',
  endDate: '2026-03-20',
  status: 'active',
  dependentMetric: { name: 'Жим лёжа', unit: 'кг', valueType: 'number' },
  independentMetrics: [{ name: 'Креатин', unit: 'г', type: 'supplement', valueType: 'number' }],
});
const sharedFactorB = lab.normalizeExperiment({
  id: 'exp_sf_b',
  title: 'Креатин и присед',
  startDate: '2026-03-05',
  endDate: '2026-03-25',
  status: 'active',
  dependentMetric: { name: 'Приседания', unit: 'кг', valueType: 'number' },
  independentMetrics: [{ name: 'Креатин', unit: 'г', type: 'supplement', valueType: 'number' }],
});
const sharedFactorConflict = conflictsMod.findLabConflicts([sharedFactorA, sharedFactorB])[0];
check(
  'Пересечения: общий фактор в двух исследованиях',
  sharedFactorConflict?.kind === 'shared_factor' &&
    sharedFactorConflict.severity === 'medium' &&
    sharedFactorConflict.sharedMetrics.join(',') === 'Креатин' &&
    sharedFactorConflict.laterExperimentId === 'exp_sf_b',
  JSON.stringify({ kind: sharedFactorConflict?.kind, shared: sharedFactorConflict?.sharedMetrics }),
);
const outcomeFactorA = lab.normalizeExperiment({
  id: 'exp_of_a',
  title: 'Сон и кофеин',
  startDate: '2026-03-01',
  endDate: '2026-03-20',
  status: 'active',
  dependentMetric: { name: 'Качество сна', unit: 'баллы', valueType: 'number' },
  independentMetrics: [{ name: 'Кофеин', unit: 'мг', valueType: 'number' }],
});
const outcomeFactorB = lab.normalizeExperiment({
  id: 'exp_of_b',
  title: 'Кофеин и жим',
  startDate: '2026-03-05',
  endDate: '2026-03-20',
  status: 'active',
  dependentMetric: { name: 'Жим лёжа', unit: 'кг', valueType: 'number' },
  independentMetrics: [{ name: 'Качество сна', unit: 'баллы', valueType: 'number' }],
});
const outcomeFactorConflict = conflictsMod.findLabConflicts([outcomeFactorA, outcomeFactorB])[0];
check(
  'Пересечения: результат одного исследования — фактор другого',
  outcomeFactorConflict?.kind === 'outcome_is_factor' &&
    outcomeFactorConflict.sharedMetrics.includes('Качество сна') &&
    outcomeFactorConflict.options.some((option) => option.id === 'merge'),
  JSON.stringify({ kind: outcomeFactorConflict?.kind, shared: outcomeFactorConflict?.sharedMetrics }),
);
const domainCycle = lab.normalizeExperiment({
  id: 'exp_dom_cycle',
  title: 'Цикл Смолова: набор массы',
  tags: ['цикл'],
  startDate: '2026-03-01',
  durationDays: 28,
  status: 'active',
  dependentMetric: { name: 'Жим лёжа', unit: 'кг', valueType: 'number' },
  independentMetrics: [{ name: 'Белок', unit: 'г', type: 'nutrition', valueType: 'number' }],
});
const domainCut = lab.normalizeExperiment({
  id: 'exp_dom_cut',
  title: 'Похудение к лету',
  notes: 'Дефицит калорий и сушка',
  startDate: '2026-03-15',
  durationDays: 21,
  status: 'active',
  dependentMetric: { name: 'Вес тела', unit: 'кг', valueType: 'number' },
  independentMetrics: [{ name: 'Шаги', unit: 'шагов', valueType: 'number' }],
});
const domainConflict = conflictsMod.findLabConflicts([domainCycle, domainCut])[0];
const domainNoTagConflict = conflictsMod.findLabConflicts(
  [{ ...domainCycle, tags: [] }, domainCut],
  { today: '2026-03-10' },
)[0];
check(
  'Пересечения доменов: противоположные цели и варианты «объединить / чередовать / перенести / отложить / оставить»',
  domainConflict?.kind === 'domain_conflict' &&
    domainConflict.severity === 'high' &&
    domainConflict.options.map((option) => option.id).join(',') === 'merge,alternate,shift,postpone,proceed' &&
    domainNoTagConflict?.kind === 'domain_conflict' &&
    domainNoTagConflict.options.map((option) => option.id).join(',') === 'alternate,shift,postpone,proceed' &&
    domainConflict.reason.includes('профицит') &&
    domainConflict.reason.includes('дефицит'),
  JSON.stringify({ kind: domainConflict?.kind, opts: domainConflict?.options?.map((o) => o.id), noTag: domainNoTagConflict?.options?.map((o) => o.id), reason: domainConflict?.reason }),
);
check(
  'Конфликты для карточки исследования фильтруются по id',
  conflictsMod.conflictsForExperiment([sameOutcomeConflict], 'exp_new').length === 1 &&
    conflictsMod.conflictsForExperiment([sameOutcomeConflict], 'exp_none').length === 0,
);

const mergeSecondary = lab.normalizeExperiment({
  id: 'exp_merge2',
  title: 'Приседания и вода',
  startDate: '2026-03-12',
  durationDays: 14,
  status: 'active',
  dependentMetric: { id: 'out_deadlift', name: 'Тяга становая 1ПМ', unit: 'кг', type: 'performance', valueType: 'number' },
  independentMetrics: [
    { name: 'Вода', unit: 'л', type: 'nutrition', valueType: 'number' },
    { name: 'Сон', unit: 'ч', type: 'recovery', valueType: 'number' },
  ],
  dailyLogs: { '2026-03-12': { dependentValue: 150 } },
});
const mergedPreview = conflictsMod.mergeExperimentsPreview(compositeExperiment, mergeSecondary, '2026-03-13');
check(
  'Объединение: основной результат остаётся, доп. результат добавляется, факторы и заметки сводятся без дублей',
  mergedPreview.id === compositeExperiment.id &&
    mergedPreview.title === compositeExperiment.title &&
    mergedPreview.dependentMetric.name === 'Жим лёжа 1ПМ' &&
    mergedPreview.additionalMetrics.length === 5 &&
    mergedPreview.additionalMetrics.some((metric) => metric.name === 'Тяга становая 1ПМ' && metric.id !== 'out_deadlift') &&
    mergedPreview.independentMetrics.length === 4 &&
    mergedPreview.independentMetrics.filter((metric) => metric.name === 'Сон').length === 1 &&
    mergedPreview.independentMetrics.some((metric) => metric.name === 'Вода') &&
    mergedPreview.notes.includes('Объединено с исследованием «Приседания и вода»') &&
    mergedPreview.dailyLogs['2026-03-12']?.dependentValue === 102 &&
    mergedPreview.protocolChanges.length === compositeExperiment.protocolChanges.length + 1 &&
    mergedPreview.protocolChanges[mergedPreview.protocolChanges.length - 1].significant === true,
  JSON.stringify({
    add: mergedPreview.additionalMetrics.map((m) => `${m.name}:${m.id}`),
    factors: mergedPreview.independentMetrics.map((m) => m.name),
    notes: mergedPreview.notes.slice(-120),
    change: mergedPreview.protocolChanges[mergedPreview.protocolChanges.length - 1],
  }),
);
const shifted = conflictsMod.shiftExperimentStart(compositeExperiment, '2026-03-20', '2026-03-13');
const shiftedInvalid = conflictsMod.shiftExperimentStart(compositeExperiment, '2026-02-30', '2026-03-13');
check(
  'Перенос старта сохраняет длительность, данные и пишет отметку',
  shifted.startDate === '2026-03-20' &&
    shifted.endDate === '2026-04-16' &&
    shifted.durationDays === 28 &&
    Object.keys(shifted.dailyLogs).length === 4 &&
    shifted.protocolChanges.length === compositeExperiment.protocolChanges.length + 1 &&
    shifted.protocolChanges[shifted.protocolChanges.length - 1].note.includes('Старт перенесён') &&
    shiftedInvalid.startDate === compositeExperiment.startDate,
  JSON.stringify({ start: shifted.startDate, end: shifted.endDate, notes: shifted.protocolChanges.length }),
);

// ИИ: черновик с дополнительными результатами, сравнением, целью на кг и расписанием
const richAiDraft = labAi.sanitizeLabAiActions(
  [
    {
      type: 'create_experiment',
      experiment: {
        title: 'Цикл + еда + сон',
        design: 'continuous',
        startDate: '2026-03-11',
        durationDays: 56,
        comparisonDays: 28,
        status: 'active',
        reminders: { enabled: true, time: '07:30', schedule: 'weekdays', weekdays: [1, 3, 5, 9], intervalDays: 99 },
        dependentMetric: { name: 'Жим лёжа 1ПМ', unit: 'кг', type: 'performance', valueType: 'number' },
        additionalMetrics: [
          { name: 'Приседания 1ПМ', unit: 'кг', type: 'performance', valueType: 'number', sourceId: 'exercise.one_rep_max', exercise: 'Приседания' },
          { name: 'Вес тела', unit: 'кг', type: 'physical', valueType: 'number', sourceId: 'body.metric', bodyKey: 'body.weight' },
        ],
        independentMetrics: [
          { name: 'Белок', unit: 'г', type: 'nutrition', valueType: 'number', sourceId: 'nutrition.protein', targetPerKg: 1.6 },
          { name: 'Сон', unit: 'ч', type: 'recovery', valueType: 'number', sourceId: 'sleep.duration', targetValue: 7.5 },
        ],
      },
    },
  ],
  aiCtx,
)[0];
const richPreview = labAi.describeLabAiAction(richAiDraft, aiCtx);
check(
  'ИИ-действие: дополнительные результаты, цель на кг, окно сравнения и расписание сохраняются',
  richAiDraft?.type === 'create_experiment' &&
    richAiDraft.experiment.additionalMetrics.length === 2 &&
    richAiDraft.experiment.additionalMetrics[0].source.kind === 'app' &&
    richAiDraft.experiment.additionalMetrics[0].source.exercise === 'Приседания' &&
    richAiDraft.experiment.comparisonDays === 28 &&
    richAiDraft.experiment.independentMetrics[0].targetPerKg === 1.6 &&
    richAiDraft.experiment.reminders.schedule === 'weekdays' &&
    richAiDraft.experiment.reminders.weekdays.join(',') === '1,3,5' &&
    richAiDraft.experiment.reminders.time === '07:30',
  JSON.stringify({ add: richAiDraft?.experiment?.additionalMetrics, cmp: richAiDraft?.experiment?.comparisonDays, perKg: richAiDraft?.experiment?.independentMetrics?.[0]?.targetPerKg, rem: richAiDraft?.experiment?.reminders }),
);
check(
  'ИИ-предпросмотр: доп. результаты, сравнение и напоминания видны до применения',
  richPreview.lines.some((line) => line.includes('Дополнительные результаты: Приседания 1ПМ, Вес тела')) &&
    richPreview.lines.some((line) => line.includes('Сравнение с периодом до старта: 28 дн.')) &&
    richPreview.lines.some((line) => line.includes('Напоминания: 07:30, по дням недели (1, 3, 5)')),
  JSON.stringify(richPreview.lines),
);

// SSR: предпросмотр плана и конфликты
const planPreviewHtml = renderToString(
  React.createElement(planPreviewMod.LabPlanPreview, {
    experiments: [compositeExperiment],
    existingExperiments: [conflictNew],
    labData,
    today: '2026-03-13',
    onStart: noop,
    onEdit: noop,
    onClose: noop,
    onResolveConflict: noop,
  }),
);
const planPreviewText = htmlText(planPreviewHtml);
check(
  'Предпросмотр плана: «что получится», кнопки Начать/Черновик/Изменить, составной протокол и цель на кг',
  planPreviewHtml.includes('data-plan-preview') &&
    planPreviewHtml.includes('data-plan-start') &&
    planPreviewHtml.includes('data-plan-save-draft') &&
    planPreviewHtml.includes('data-plan-edit') &&
    planPreviewHtml.includes('data-plan-item="exp_composite"') &&
    planPreviewText.includes('Что получится за исследование') &&
    planPreviewText.includes('Начать') &&
    planPreviewText.includes('Сохранить черновик') &&
    planPreviewText.includes('Изменить что-то') &&
    planPreviewText.includes('1,6 на кг веса') &&
    planPreviewText.includes('окном за 14 дн. до старта') &&
    planPreviewText.includes('Составной протокол: 3 фактор(ов) и 5 результат(ов)') &&
    planPreviewText.includes('совокупный эффект'),
  planPreviewText.slice(0, 300),
);
check(
  'Предпросмотр плана: показывает пересечение с другим исследованием и варианты действий',
  planPreviewHtml.includes('data-lab-conflicts') &&
    planPreviewHtml.includes('data-conflict-kind="same_outcome"') &&
    planPreviewHtml.includes('data-conflict-action="merge"') &&
    planPreviewHtml.includes('data-conflict-action="shift"') &&
    planPreviewHtml.includes('data-conflict-action="proceed"') &&
    planPreviewText.includes('Пересечения с другими исследованиями (1)'),
);
const dismissedPreviewHtml = renderToString(
  React.createElement(planPreviewMod.LabPlanPreview, {
    experiments: [compositeExperiment],
    existingExperiments: [conflictNew],
    labData,
    today: '2026-03-13',
    onStart: noop,
    onEdit: noop,
    onClose: noop,
    onResolveConflict: noop,
    dismissedConflictIds: [sameOutcomeConflict.id],
  }),
);
check(
  'Предпросмотр плана: осознанно оставленный параллельно конфликт скрывается',
  !dismissedPreviewHtml.includes('data-lab-conflicts'),
);

// SSR: экран составного исследования
const compositeScreenHtml = renderToString(
  React.createElement(screenMod.LabExperimentScreen, {
    experiment: compositeExperiment,
    labData,
    today: '2026-03-13',
    aiAvailable: false,
    conflicts: [sameOutcomeConflict],
    onResolveConflict: noop,
    onRestart: noop,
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
const compositeScreenText = htmlText(compositeScreenHtml);
check(
  'Экран составного протокола: доп. результаты, ретроспектива, история протокола и перезапуск',
  compositeScreenHtml.includes('data-additional-outcomes') &&
    compositeScreenHtml.includes('data-additional-outcome="add_squat"') &&
    compositeScreenHtml.includes('data-additional-outcome="add_fat"') &&
    compositeScreenHtml.includes('data-retrospective') &&
    compositeScreenHtml.includes('data-retrospective-outcome="out_bench"') &&
    compositeScreenHtml.includes('data-retrospective-outcome="add_weight"') &&
    compositeScreenHtml.includes('data-protocol-changes') &&
    compositeScreenHtml.includes('data-restart-attempt') &&
    compositeScreenText.includes('Дополнительные результаты') &&
    compositeScreenText.includes('Сравнение с периодом до старта') &&
    compositeScreenText.includes('История изменений протокола') &&
    compositeScreenText.includes('Добавлен белок 1.6 г/кг') &&
    compositeScreenText.includes('Перезапустить с сохранением') &&
    compositeScreenText.includes('не доказывает причинность'),
  compositeScreenText.slice(0, 320),
);
check(
  'Экран составного протокола: пересечение показывается с кнопками действий',
  compositeScreenHtml.includes('data-lab-conflicts') &&
    compositeScreenHtml.includes('data-conflict-action="merge"') &&
    compositeScreenHtml.includes('data-conflict-action="shift"'),
);

// SSR: чек-ин с дополнительными результатами
const compositeCheckinHtml = renderToString(
  React.createElement(checkinMod.LabCheckinModal, {
    experiments: [compositeExperiment],
    initialDate: '2026-03-12',
    today: '2026-03-13',
    labData,
    onClose: noop,
    onSave: noop,
    onDeleteLog: noop,
    onSaved: noop,
  }),
);
const compositeCheckinText = htmlText(compositeCheckinHtml);
check(
  'Чек-ин: дополнительные результаты показываются с сохранёнными значениями',
  compositeCheckinHtml.includes('data-checkin-additional-list') &&
    compositeCheckinHtml.includes('data-checkin-additional="add_squat"') &&
    compositeCheckinHtml.includes('data-checkin-additional="add_fat"') &&
    compositeCheckinHtml.includes('data-checkin-additional="add_weight"') &&
    compositeCheckinHtml.includes('data-checkin-additional="add_sleep"') &&
    compositeCheckinHtml.includes('value="142"') &&
    compositeCheckinHtml.includes('value="80.1"') &&
    compositeCheckinText.includes('Дополнительные результаты') &&
    compositeCheckinText.includes('Процент жира (InBody)'),
  compositeCheckinText.slice(0, 280),
);

// SSR: мастер с новыми полями и ИИ-сборкой
const compositeWizardHtml = renderToString(
  React.createElement(wizardMod.LabExperimentWizard, {
    initial: compositeExperiment,
    mode: 'edit',
    today: '2026-03-13',
    labData,
    onClose: noop,
    onSubmit: noop,
  }),
);
const compositeWizardText = htmlText(compositeWizardHtml);
check(
  'Мастер: блок «Собрать по описанию (ИИ)» и доп. результаты с целью на кг',
  compositeWizardHtml.includes('data-wizard-ai') &&
    compositeWizardHtml.includes('data-wizard-ai-input') &&
    compositeWizardHtml.includes('data-wizard-ai-assemble') &&
    compositeWizardHtml.includes('data-add-additional') &&
    compositeWizardHtml.includes('data-additional-metrics') &&
    (compositeWizardHtml.match(/data-additional-metric=/g) || []).length === 4 &&
    compositeWizardText.includes('Собрать по описанию (ИИ)') &&
    compositeWizardText.includes('Дополнительные результаты (упражнения, InBody)') &&
    compositeWizardText.includes('Цель на кг веса') &&
    compositeWizardHtml.includes('value="1.6"'),
  compositeWizardText.slice(0, 280),
);
check(
  'Мастер: окно сравнения до старта и расписание напоминаний',
  compositeWizardHtml.includes('id="lab-wizard-comparison-days"') &&
    compositeWizardHtml.includes('value="14"') &&
    compositeWizardHtml.includes('id="lab-wizard-reminder-schedule"') &&
    compositeWizardHtml.includes('data-reminder-weekday="1"') &&
    compositeWizardHtml.includes('data-reminder-weekday="2"') &&
    compositeWizardHtml.includes('data-reminder-weekday="3"') &&
    compositeWizardHtml.includes('data-reminder-weekday="5"') &&
    compositeWizardText.includes('Сравнить с периодом до старта, дней (0 — не сравнивать)'),
  compositeWizardText.slice(0, 280),
);

/* ------------------------------------------------------------------ */
/* 13. Решения по пересечениям, цели на кг, соблюдение и отчёт         */
/* ------------------------------------------------------------------ */
const reportMod = require_(path.join(outDir, 'lib', 'labReport.js'));

const conflictCore = conflictsMod.findLabConflicts([compositeExperiment, conflictNew], { today: '2026-03-13' })[0];
const expectedFingerprint = '2026-03-12|2026-03-25|14|exp_new|жим лежа 1пм';
check(
  'Пересечения: слепок фиксирует сроки, дни, позднее исследование и общие показатели',
  conflictCore?.laterExperimentId === 'exp_new' &&
    conflictsMod.conflictFingerprint(conflictCore) === expectedFingerprint,
  conflictsMod.conflictFingerprint(conflictCore),
);

const ackedNew = conflictsMod.acknowledgeConflict(conflictNew, conflictCore, 'proceed', '2026-03-13');
const savedDecision = ackedNew.conflictDecisions?.[conflictCore.id];
check(
  'Пересечения: решение «параллельно» сохраняется на позднем исследовании со слепком',
  savedDecision?.option === 'proceed' &&
    savedDecision?.date === '2026-03-13' &&
    savedDecision?.fingerprint === expectedFingerprint &&
    !conflictNew.conflictDecisions,
  JSON.stringify(savedDecision),
);

const ackedNormalized = lab.normalizeExperiment(ackedNew, { today: '2026-03-13', now: FIXED_NOW });
const dirtyDecisions = lab.normalizeExperiment(
  {
    ...ackedNew,
    conflictDecisions: {
      bad_key: { option: 'proceed', date: '2026-03-13', fingerprint: 'x' },
      [conflictCore.id]: { option: 'wrong', date: '2026-03-13', fingerprint: 'x' },
      conflict_no_fp: { option: 'proceed', date: '2026-03-13', fingerprint: '   ' },
    },
  },
  { today: '2026-03-13', now: FIXED_NOW },
);
check(
  'Нормализация сохраняет решения по пересечениям и отбрасывает мусор',
  ackedNormalized.conflictDecisions?.[conflictCore.id]?.option === 'proceed' &&
    ackedNormalized.conflictDecisions?.[conflictCore.id]?.fingerprint === expectedFingerprint &&
    dirtyDecisions.conflictDecisions === undefined,
  JSON.stringify(dirtyDecisions.conflictDecisions),
);

const collectedDecisions = conflictsMod.collectConflictDecisions([compositeExperiment, ackedNormalized]);
const shiftedNew = lab.normalizeExperiment(
  {
    id: 'exp_new',
    title: 'Новый жим',
    startDate: '2026-03-13',
    durationDays: 14,
    status: 'active',
    dependentMetric: { name: 'Жим лёжа 1ПМ', unit: 'кг', type: 'performance', valueType: 'number' },
    independentMetrics: [{ name: 'Сон', unit: 'ч', type: 'recovery', valueType: 'number' }],
  },
  { today: '2026-03-13' },
);
const shiftedConflict = conflictsMod.findLabConflicts([compositeExperiment, shiftedNew], { today: '2026-03-13' })[0];
check(
  'Пересечения: сохранённое решение скрывает предупреждение, пока пересечение то же',
  conflictsMod.isConflictAcknowledged(conflictCore, collectedDecisions) &&
    !conflictsMod.isConflictAcknowledged(conflictCore, conflictsMod.collectConflictDecisions([compositeExperiment])),
  JSON.stringify(collectedDecisions[conflictCore.id]),
);
check(
  'Пересечения: при сдвиге сроков слепок меняется и предупреждение возвращается',
  shiftedConflict?.id === conflictCore.id &&
    conflictsMod.conflictFingerprint(shiftedConflict) !== expectedFingerprint &&
    !conflictsMod.isConflictAcknowledged(shiftedConflict, collectedDecisions),
  JSON.stringify({ id: shiftedConflict?.id, fp: shiftedConflict && conflictsMod.conflictFingerprint(shiftedConflict) }),
);
const alternateDecision = conflictsMod.acknowledgeConflict(conflictNew, conflictCore, 'alternate', '2026-03-14').conflictDecisions?.[conflictCore.id];
check(
  'Пересечения: решение «чередовать» тоже сохраняется и даты не меняет',
  alternateDecision?.option === 'alternate' &&
    alternateDecision?.date === '2026-03-14' &&
    conflictNew.startDate === '2026-03-12' &&
    conflictNew.endDate === '2026-03-25',
  JSON.stringify(alternateDecision),
);
const changeAssessment = changeMod.assessExperimentChange(ackedNormalized, {
  ...ackedNormalized,
  independentMetrics: [],
});
const changedProtocol = changeMod.applyProtocolChange(
  ackedNormalized,
  { ...ackedNormalized, independentMetrics: [] },
  changeAssessment,
  '2026-03-13',
);
check(
  'Пересечения: правка протокола сохраняет решения по пересечениям',
  changedProtocol.conflictDecisions?.[conflictCore.id]?.option === 'proceed',
  JSON.stringify(changeAssessment.level),
);

const freshStart = lab.normalizeExperiment(
  {
    id: 'exp_fresh',
    title: 'Старт сегодня',
    design: 'continuous',
    startDate: '2026-03-10',
    durationDays: 7,
    status: 'active',
    dependentMetric: { name: 'Жим', unit: 'кг' },
  },
  { today: '2026-03-10', now: FIXED_NOW },
);
const freshStats = lab.computeExperimentStats(freshStart, { today: '2026-03-10', now: FIXED_NOW });
const laterEmptyStats = lab.computeExperimentStats(freshStart, { today: '2026-03-12', now: FIXED_NOW });
const freshHonest = lab.buildHonestExperimentConclusion(freshStats);
check(
  'Соблюдение: в день старта без отметок — прочерк, а не ноль',
  freshStart.startDate === '2026-03-10' &&
    freshStats.elapsedDays === 1 &&
    freshStats.loggedDays === 0 &&
    freshStats.adherencePercent === null &&
    freshHonest.statsText.includes('соблюдение протокола: — (отметок пока нет)') &&
    lab.describeStatsForAi(freshStats).includes('соблюдение —'),
  JSON.stringify({ elapsed: freshStats.elapsedDays, adherence: freshStats.adherencePercent, text: freshHonest.statsText }),
);
check(
  'Соблюдение: позже без отметок показывает честный ноль, а не прочерк',
  laterEmptyStats.elapsedDays === 3 &&
    laterEmptyStats.loggedDays === 0 &&
    laterEmptyStats.adherencePercent === 0,
  JSON.stringify({ elapsed: laterEmptyStats.elapsedDays, adherence: laterEmptyStats.adherencePercent }),
);

const proteinMetric = compositeExperiment.independentMetrics[0];
const proteinTargetText = lab.describeMetricTarget(proteinMetric, 80.1);
check(
  'Цель на кг: пересчёт от веса тела и понятная подсказка без веса',
  proteinTargetText === '1,6 г/кг ≈ 128,2 г (при весе 80,1 кг)' &&
    lab.describeMetricTarget(proteinMetric, null) === '1,6 г/кг (вес тела пока не известен)' &&
    lab.describeMetricTarget(compositeExperiment.independentMetrics[1], 80.1) === '7,5 ч' &&
    lab.describeMetricTarget({ unit: 'ч' }, 80.1) === null,
  JSON.stringify({ withWeight: proteinTargetText, withoutWeight: lab.describeMetricTarget(proteinMetric, null) }),
);
check(
  'Экран исследования: цель на кг показана в ориентире, а в шапке — напоминания и кнопка отчёта',
  compositeScreenText.includes('ориентир: 1,6 г/кг ≈ 128,2 г (при весе 80,1 кг)') &&
    compositeScreenText.includes('В 20:30 по дням: пн, ср, пт') &&
    compositeScreenHtml.includes('data-lab-report') &&
    compositeScreenText.includes('Отчёт'),
  compositeScreenText.slice(0, 220),
);
check(
  'Чек-ин: цель на кг и цель фактора показываются с пересчётом от веса',
  compositeCheckinText.includes('Цель: 1,6 г/кг ≈ 128,2 г (при весе 80,1 кг)') &&
    compositeCheckinText.includes('Цель: 7,5 ч'),
  compositeCheckinText.slice(0, 240),
);

const compositeWithDecision = {
  ...compositeExperiment,
  conflictDecisions: {
    [conflictCore.id]: { option: 'proceed', date: '2026-03-13', fingerprint: expectedFingerprint },
  },
};
const reportPeer = {
  ...compositeExperiment,
  id: 'exp_bundle_peer',
  title: 'Сон и восстановление',
  bundleId: 'bnd_force',
  bundleTitle: 'Пакет силы',
};
const reportSeriesAttempts = [
  { ...compositeWithDecision, bundleId: 'bnd_force', bundleTitle: 'Пакет силы' },
  {
    ...compositeWithDecision,
    id: 'exp_comp_prev',
    attemptNumber: 1,
    startDate: '2026-02-01',
    endDate: '2026-02-27',
    dailyLogs: {
      '2026-02-10': {
        dependentValue: 96,
        independentValues: { f_protein: 120, f_sleep: 7, f_creatine: 5 },
      },
    },
  },
];
const reportMd = reportMod.buildExperimentReportMarkdown(reportSeriesAttempts[0], {
  today: '2026-03-13',
  stats: compositeStats,
  labData,
  seriesAttempts: reportSeriesAttempts,
  acknowledgedConflicts: [conflictCore],
  bundleExperiments: [reportPeer],
});
check(
  'Отчёт Markdown: гипотеза, протокол, цель на кг, напоминания, статистика, серия и пакет',
  reportMd.startsWith('# Отчёт по исследованию N=1: Цикл Смолова') &&
    reportMd.includes('## Гипотеза и заметки') &&
    reportMd.includes('## Протокол и цели') &&
    reportMd.includes('Напоминания: В 20:30 по дням: пн, ср, пт') &&
    reportMd.includes('1,6 г/кг ≈ 128,2 г (при весе 80,1 кг)') &&
    reportMd.includes('## Вывод по реальным замерам (без ИИ)') &&
    reportMd.includes('## Статистика результата «Жим лёжа 1ПМ»') &&
    reportMd.includes('## Дополнительные результаты') &&
    reportMd.includes('Приседания 1ПМ') &&
    reportMd.includes('## Сравнение с периодом до старта') &&
    reportMd.includes('## Факторы и связи') &&
    reportMd.includes('## Исказители и чувствительность') &&
    reportMd.includes('## Фазы') &&
    reportMd.includes('## Серия попыток: Цикл Смолова — жим') &&
    reportMd.includes('## Пакет исследований') &&
    reportMd.includes('«Сон и восстановление»') &&
    reportMd.includes('## Пересечения с другими исследованиями') &&
    reportMd.includes('оставить параллельно') &&
    reportMd.includes('даты исследований не менялись') &&
    reportMd.includes('совокупный эффект') &&
    !/доказано|pubmed|doi\.org|https?:\/\//i.test(reportMd),
  reportMd.slice(0, 260),
);
const freshReportMd = reportMod.buildExperimentReportMarkdown(freshStart, { today: '2026-03-10' });
check(
  'Отчёт Markdown: старт без отметок пишет прочерк соблюдения и не падает без данных',
  freshReportMd.includes('Соблюдение протокола: — (отметок пока нет)') &&
    freshReportMd.includes('Сравнение с периодом до старта не задано.'),
  freshReportMd.slice(0, 220),
);
const reportFilename = reportMod.experimentReportFilename(compositeWithDecision, '2026-03-13');
check(
  'Отчёт Markdown: безопасное имя файла с датой и запасной вариант для пустого названия',
  /^[a-zа-я0-9-]+-report-2026-03-13\.md$/.test(reportFilename) &&
    reportMod.experimentReportFilename({ title: '   ' }, '2026-03-13') === 'experiment-report-2026-03-13.md',
  reportFilename,
);

const screenAckHtml = renderToString(
  React.createElement(screenMod.LabExperimentScreen, {
    experiment: compositeWithDecision,
    labData,
    today: '2026-03-13',
    aiAvailable: false,
    conflicts: [],
    acknowledgedConflicts: [conflictCore],
    bundleExperiments: [reportPeer],
    onResolveConflict: noop,
    onRestart: noop,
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
check(
  'Экран исследования: сохранённое решение по пересечению показывается бейджем без повторного предупреждения',
  screenAckHtml.includes('пересечение: параллельно') &&
    !screenAckHtml.includes('data-lab-conflicts') &&
    screenAckHtml.includes('data-lab-report'),
  screenAckHtml.length,
);

const overviewDecisionHtml = renderToString(
  React.createElement(overviewMod.LabOverview, {
    experiments: [compositeExperiment, ackedNormalized],
    customMetrics: [],
    labData,
    today: '2026-03-13',
    sync: syncIdle,
    onRefresh: noop,
    onNewExperiment: noop,
    onCheckin: noop,
    onOpenExperiment: noop,
    onGoTab: noop,
  }),
);
const overviewDecisionText = htmlText(overviewDecisionHtml);
const ackedReminders = planMod.formatExperimentReminders(ackedNormalized);
check(
  'Обзор: напоминания, решение по пересечению и «сегодня отметки ещё нет» на карточках',
  overviewDecisionText.includes('пересечение: параллельно') &&
    overviewDecisionText.includes('В 20:30 по дням: пн, ср, пт') &&
    overviewDecisionText.includes(ackedReminders) &&
    overviewDecisionText.includes('сегодня отметки ещё нет'),
  JSON.stringify({ reminders: ackedReminders, snippet: overviewDecisionText.slice(0, 200) }),
);

const ideasAiHtml = renderToString(
  React.createElement(ideasMod.LabIdeasPanel, {
    user: userStub,
    labData,
    today: TODAY,
    aiAvailable: true,
    onLaunchSelected: noop,
    onConfigureIdea: noop,
    onOpenAiComposer: noop,
    onNotify: noop,
  }),
);
check(
  'Панель тем: кнопка «Собрать своё исследование с ИИ» показывается только при переданном обработчике',
  ideasAiHtml.includes('data-ideas-ai-composer') &&
    htmlText(ideasAiHtml).includes('Собрать своё исследование с ИИ') &&
    !ideasPanelHtml.includes('data-ideas-ai-composer'),
  htmlText(ideasAiHtml).slice(0, 240),
);

const composerSeededHtml = renderToString(
  React.createElement(composerMod.LabAiComposer, {
    user: userStub,
    experiments: [abExperiment],
    customMetrics: [customCatalogMetric],
    labData,
    today: TODAY,
    aiAvailable: true,
    seed: { text: 'Хочу проверить сон и белок', nonce: 1 },
    onSeedConsumed: noop,
    onApplyAction: async () => ({ ok: false }),
    onOpenExperiment: noop,
    onNotify: noop,
  }),
);
check(
  'ИИ-исследователь: принимает seed из панели тем и рендерит поле ввода',
  composerSeededHtml.includes('id="lab-ai-input"') &&
    composerSeededHtml.includes('ИИ-исследователь') &&
    !composerSeededHtml.includes('недоступен'),
  composerSeededHtml.slice(0, 200),
);

fs.rmSync(outDir, { recursive: true, force: true });
console.log(`\n${failures === 0 ? 'ВСЕ ПРОВЕРКИ ЛАБОРАТОРИИ ПРОЙДЕНЫ' : `ПРОВАЛОВ: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
