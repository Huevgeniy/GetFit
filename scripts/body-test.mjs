/**
 * Проверка модели тела после удаления раздела «Тело»: замеры в профиле,
 * анализ в прогрессе, библиотека упражнений в тренировках и честные теги мышц.
 * Запуск: npm run test:body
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
const close = (a, b, epsilon = 0.01) => Math.abs(a - b) <= epsilon;
const isoDaysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const projectRoot = process.cwd();
const outDir = path.join(projectRoot, '.tmp-body');
fs.rmSync(outDir, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [
    path.join(projectRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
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
    'src/lib/bodyModel.ts',
    'src/lib/bodyProgress.ts',
    'src/lib/date.ts',
    'src/lib/exerciseTechnique.ts',
    'src/lib/features.ts',
    'src/components/BodyMeasurementForm.tsx',
    'src/components/BodyMeasurementsSection.tsx',
    'src/components/BodyMeasurementsAnalysis.tsx',
    'src/components/ExerciseLibraryPanel.tsx',
    'src/components/ExerciseLibrarySheet.tsx',
    'src/components/ExerciseTechniqueSheet.tsx',
    'src/components/OneRepMaxCalculator.tsx',
  ],
  { stdio: 'inherit' },
);
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }), 'utf-8');

// Компонентам нужен минимальный React SSR, полноценный DOM не требуется.
const require_ = createRequire(import.meta.url);
const React = require_('react');
const { renderToString } = require_(path.join(projectRoot, 'node_modules', 'react-dom', 'server.js'));
const model = require_(path.join(outDir, 'lib', 'bodyModel.js'));
const bodyProgress = require_(path.join(outDir, 'lib', 'bodyProgress.js'));
const dateLib = require_(path.join(outDir, 'lib', 'date.js'));
const technique = require_(path.join(outDir, 'lib', 'exerciseTechnique.js'));
const features = require_(path.join(outDir, 'lib', 'features.js'));

/* ------------------------------------------------------------------ */
/* 1. Нормализация замеров                                             */
/* ------------------------------------------------------------------ */
const rawProfile = {
  heightCm: '180,5',
  sex: 'female',
  avatarUrl: 'javascript:alert(1)',
  measurements: [
    {
      id: 'a',
      date: '2026-01-05',
      weightKg: '80,5',
      waistCm: '82,3',
      notes: '  утро  ',
      createdAt: '2026-01-05T09:00:00.000Z',
    },
    {
      id: 'a',
      date: '2026-01-06',
      weightKg: 81,
      waistCm: 83,
      chestCm: 500,
      createdAt: '2026-01-06T09:00:00.000Z',
    },
    {
      date: 'плохая дата',
      weightKg: 90,
      notes: 'x',
    },
    { weightKg: 0, waistCm: 0 },
    null,
    'нет',
  ],
};
const normalized = model.normalizeBodyProfile(rawProfile);
check('рост нормализуется из строки', normalized.heightCm === 180.5, String(normalized.heightCm));
check('пол сохраняется', normalized.sex === 'female', String(normalized.sex));
check('опасный avatarUrl отбрасывается', normalized.avatarUrl === undefined, String(normalized.avatarUrl));
check('пустые и некорректные замеры отбрасываются', normalized.measurements.length === 3, String(normalized.measurements.length));
check('id дубликата становится уникальным', normalized.measurements[1].id === 'a_1', normalized.measurements[1].id);
check('числа из строки с запятой парсятся', normalized.measurements[0].weightKg === 80.5, String(normalized.measurements[0].weightKg));
check('заметка обрезается', normalized.measurements[0].notes === 'утро', normalized.measurements[0].notes);
check('чрезмерный обхват ограничивается', normalized.measurements[1].chestCm === 200, String(normalized.measurements[1].chestCm));
const localToday = (() => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
})();
check(
  'некорректная дата заменяется сегодняшней',
  normalized.measurements[2].date === localToday,
  normalized.measurements[2].date,
);

const safeAvatar = model.normalizeBodyProfile({
  avatarUrl: 'https://t.me/i/userpic/320/abc.jpg',
  measurements: [],
});
check('https-аватар сохраняется', safeAvatar.avatarUrl.startsWith('https://'), safeAvatar.avatarUrl);
const dataAvatar = model.normalizeBodyProfile({ avatarUrl: 'data:image/jpeg;base64,AAAA' });
check('data-url аватар сохраняется', dataAvatar.avatarUrl.startsWith('data:image/'), dataAvatar.avatarUrl);
check('пустой профиль безопасен', model.normalizeBodyProfile(undefined).measurements.length === 0);
check('рост вне диапазона ограничивается', model.normalizeBodyProfile({ heightCm: 300 }).heightCm === 250);
const rmProfile = model.normalizeBodyProfile({
  measurements: [],
  oneRepMaxKg: { bench: 120, squat: '90,5', x: 50 },
});
check('ручной 1ПМ сохраняется', rmProfile.oneRepMaxKg?.bench === 120, JSON.stringify(rmProfile.oneRepMaxKg));
check('числовой 1ПМ из строки парсится', rmProfile.oneRepMaxKg?.squat === 90.5, JSON.stringify(rmProfile.oneRepMaxKg));
check('слишком короткий ключ 1ПМ отбрасывается', rmProfile.oneRepMaxKg?.x === undefined);

const customNormalized = model.normalizeBodyProfile({
  customMetrics: [
    {
      id: 'cm',
      name: '  Обхват шеи  ',
      unit: ' см ',
      values: [
        { date: '2026-02-01', value: '38,5' },
        { date: '2026-02-01', value: 40 },
        { date: 'плохо', value: 1 },
        { date: '2026-01-01', value: 37 },
      ],
    },
    { name: '' },
  ],
});
check('свои метрики тела нормализуются', customNormalized.customMetrics.length === 1, String(customNormalized.customMetrics.length));
check('название и единица своей метрики чистятся', customNormalized.customMetrics[0].name === 'Обхват шеи' && customNormalized.customMetrics[0].unit === 'см');
check(
  'точки своей метрики сортируются и без дублей дат',
  customNormalized.customMetrics[0].values.length === 2 &&
    customNormalized.customMetrics[0].values[0].date === '2026-02-01' &&
    customNormalized.customMetrics[0].values[0].value === 38.5,
  JSON.stringify(customNormalized.customMetrics[0].values),
);

/* ------------------------------------------------------------------ */
/* 2. Эффективный профиль, сортировка и серии                          */
/* ------------------------------------------------------------------ */
const effectiveProfile = model.effectiveBodyProfile(undefined, { heightCm: 188, gender: 'female' });
check(
  'рост и пол подставляются из профиля пользователя',
  effectiveProfile.heightCm === 188 && effectiveProfile.sex === 'female',
  JSON.stringify({ heightCm: effectiveProfile.heightCm, sex: effectiveProfile.sex }),
);
const overrideProfile = model.effectiveBodyProfile(
  { heightCm: 170, sex: 'male', measurements: [] },
  { heightCm: 188, gender: 'female' },
);
check('рост и пол из профиля тела важнее общих', overrideProfile.heightCm === 170 && overrideProfile.sex === 'male');

const orderedProfile = {
  heightCm: 178,
  measurements: [
    { id: 'm1', date: '2026-01-01', createdAt: '2026-01-01T09:00:00Z', waistCm: 84 },
    { id: 'm2', date: '2026-02-01', createdAt: '2026-02-01T09:00:00Z', waistCm: 82 },
    { id: 'm3', date: '2026-03-01', createdAt: '2026-03-01T09:00:00Z', waistCm: 80 },
  ],
};
const sorted = model.sortMeasurements(orderedProfile.measurements);
check('свежие замеры идут первыми', sorted.map((entry) => entry.id).join(',') === 'm3,m2,m1');
check('последний замер определяется верно', model.latestMeasurement(orderedProfile).id === 'm3');
check('предыдущий замер определяется верно', model.previousMeasurement(orderedProfile).id === 'm2');
const delta = model.metricDelta(orderedProfile, 'waistCm');
check(
  'дельта к прошлому замеру считается',
  delta.current === 80 && delta.previous === 82 && delta.delta === -2,
  JSON.stringify(delta),
);
const series = model.measurementSeries(orderedProfile, 'waistCm');
check('серия замеров идёт по возрастанию даты', series.map((point) => point.value).join(',') === '84,82,80');
check('значение последнего замера читается', model.measurementValue(model.latestMeasurement(orderedProfile), 'waistCm') === 80);
check('даты форматируются для интерфейса', model.formatDateLong('2026-02-10') === '10.02.2026' && model.formatDateShort('2026-02-10') === '10.02');
check('сегодняшняя дата в формате ISO', /^\d{4}-\d{2}-\d{2}$/.test(model.todayKey()));

/* ------------------------------------------------------------------ */
/* 3. Группы мышц и объём                                              */
/* ------------------------------------------------------------------ */
check('жим лёжа относится к груди', model.muscleGroupForExercise('Жим лёжа') === 'chest');
check('приседания относятся к квадрицепсу', model.muscleGroupForExercise('Приседания со штангой') === 'quads');
check('становая тяга относится к задней цепи', model.muscleGroupForExercise('Становая тяга') === 'hamstrings');
check('подтягивания относятся к спине', model.muscleGroupForExercise('Подтягивания') === 'back');
check('подъём на носки относится к голеням', model.muscleGroupForExercise('Подъём на носки') === 'calves');
check('жим стоя относится к плечам', model.muscleGroupForExercise('Жим стоя') === 'shoulders');
check('неизвестное упражнение не сопоставляется', model.muscleGroupForExercise('Странное движение') === null);

const now = Date.now();
const recentIso = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
const oldIso = new Date(now - 60 * 24 * 60 * 60 * 1000).toISOString();
const volumeWorkouts = [
  {
    id: 'w1',
    title: 'Объём',
    completedAt: recentIso,
    exercises: [
      { name: 'Жим лёжа', sets: [{ weight: 100, reps: 5 }, { weight: 100, reps: 5 }] },
      { name: 'Приседания', sets: [{ weight: 0, reps: 10 }, { weight: 0, reps: 0 }] },
      { name: 'Странное движение', sets: [{ weight: 100, reps: 10 }] },
    ],
  },
  {
    id: 'w2',
    title: 'Старое',
    completedAt: oldIso,
    exercises: [{ name: 'Жим лёжа', sets: [{ weight: 100, reps: 5 }] }],
  },
];
const volumes = model.muscleVolumesFromWorkouts(volumeWorkouts, 30, 80, now);
const chestVolume = volumes.find((item) => item.group === 'chest');
const quadsVolume = volumes.find((item) => item.group === 'quads');
check('объём груди считается по весу и повторениям', chestVolume.volumeKg === 1000, String(chestVolume.volumeKg));
check('старые тренировки не входят в период', chestVolume.sessions === 1, String(chestVolume.sessions));
check('собственный вес учитывается для приседа', quadsVolume.volumeKg === 520, String(quadsVolume.volumeKg));
check('объёмы отсортированы по убыванию', volumes[0].volumeKg >= volumes[1].volumeKg);
check('группа с нулём остаётся в списке', volumes.length === model.MUSCLE_GROUPS.length, String(volumes.length));

/* ------------------------------------------------------------------ */
/* 4. Рост замеров и нагрузка                                          */
/* ------------------------------------------------------------------ */
const growthProfile = {
  heightCm: 180,
  measurements: [
    {
      id: 'g1',
      date: isoDaysAgo(40),
      createdAt: `${isoDaysAgo(40)}T09:00:00Z`,
      chestCm: 100,
      waistCm: 84,
      bicepLCm: 38,
      bicepRCm: 38,
    },
    {
      id: 'g2',
      date: isoDaysAgo(2),
      createdAt: `${isoDaysAgo(2)}T09:00:00Z`,
      chestCm: 103,
      waistCm: 82,
      bicepLCm: 39,
      bicepRCm: 39,
    },
  ],
};
const growthWorkouts = [
  {
    id: 'gw1',
    title: 'Грудь',
    completedAt: recentIso,
    exercises: [{ name: 'Жим лёжа', sets: [{ weight: 100, reps: 10 }] }],
  },
];
const growth = model.buildGrowthRows(growthProfile, growthWorkouts, 90, 80);
const chestGrowth = growth.find((row) => row.key === 'chestCm');
const waistGrowth = growth.find((row) => row.key === 'waistCm');
check('рост груди считается между замерами', chestGrowth && chestGrowth.deltaCm === 3, JSON.stringify(chestGrowth));
check('рост связан с объёмом груди', chestGrowth && chestGrowth.volumeKg === 1000, String(chestGrowth?.volumeKg));
check('см на тонну считаются', chestGrowth && close(chestGrowth.ratioCmPerTon, 3, 0.001), String(chestGrowth?.ratioCmPerTon));
check('рост отмечается статусом grow', chestGrowth?.status === 'grow', String(chestGrowth?.status));
check('снижение талии помечается down', waistGrowth?.status === 'down', JSON.stringify(waistGrowth));
check('росту нужен второй замер', model.buildGrowthRows({ measurements: [growthProfile.measurements[1]] }, [], 90, 80).length === 0);

/* ------------------------------------------------------------------ */
/* 5. Пропорции и симметрия                                            */
/* ------------------------------------------------------------------ */
const idealProfile = {
  heightCm: 180,
  measurements: [
    {
      id: 'ideal',
      date: '2026-01-01',
      createdAt: '2026-01-01T09:00:00Z',
      shouldersCm: 130,
      chestCm: 110,
      waistCm: 80,
      hipsCm: 100,
      bicepLCm: 40,
      bicepRCm: 40,
      forearmLCm: 30,
      forearmRCm: 30,
      thighLCm: 60,
      thighRCm: 60,
      calfLCm: 38,
      calfRCm: 38,
    },
  ],
};
const insights = model.buildProportionInsights(idealProfile);
const vTaper = insights.find((insight) => insight.id === 'v-taper');
const shoulderHip = insights.find((insight) => insight.id === 'shoulder-hip');
const chestWaist = insights.find((insight) => insight.id === 'chest-waist');
const symmetry = insights.find((insight) => insight.id === 'symmetry');
const thighCalf = insights.find((insight) => insight.id === 'thigh-calf');
const bicepForearm = insights.find((insight) => insight.id === 'bicep-forearm');
check('V-образный силуэт рассчитывается', vTaper?.value === '1.63 : 1', vTaper?.value);
check('плечи к тазу рассчитываются', shoulderHip?.value === '1.30 : 1', shoulderHip?.value);
check('грудь к талии рассчитывается', chestWaist?.value === '1.38 : 1', chestWaist?.value);
check('симметрия сильная при равных сторонах', symmetry?.status === 'strong', symmetry?.value);
check('бедро к голени рассчитывается', thighCalf?.status === 'strong', thighCalf?.value);
check('бицепс к предплечью рассчитывается', bicepForearm?.status === 'strong', bicepForearm?.value);
check('без замеров пропорций нет', model.buildProportionInsights({ measurements: [] }).length === 0);

const asymmetric = model.buildProportionInsights({
  measurements: [
    {
      id: 'asym',
      date: '2026-01-01',
      createdAt: '2026-01-01T09:00:00Z',
      bicepLCm: 40,
      bicepRCm: 36,
      forearmLCm: 30,
      forearmRCm: 30,
      thighLCm: 60,
      thighRCm: 60,
      calfLCm: 38,
      calfRCm: 38,
    },
  ],
});
const asymRow = asymmetric.find((insight) => insight.id === 'symmetry');
check('асимметрия рук определяется', asymRow?.status === 'grow' && asymRow.value.includes('10.0%'), asymRow?.value);

/* ------------------------------------------------------------------ */
/* 6. «Своё тело» в прогрессе: метрики, серии и свои метрики           */
/* ------------------------------------------------------------------ */
const todayKey = dateLib.localDayKey();
const progressProfile = {
  heightCm: 180,
  sex: 'male',
  measurements: [
    { id: 'pm1', date: '2026-03-01', createdAt: '2026-03-01T09:00:00Z', weightKg: 82, waistCm: 84 },
    { id: 'pm2', date: '2026-04-01', createdAt: '2026-04-01T09:00:00Z', weightKg: 80, waistCm: 81 },
  ],
  customMetrics: [
    {
      id: 'neck',
      name: 'Обхват шеи',
      unit: 'см',
      values: [
        { id: 'nv2', date: '2026-04-02', value: 38, createdAt: '2026-04-02T09:00:00Z' },
        { id: 'nv1', date: '2026-03-02', value: 37.5, createdAt: '2026-03-02T09:00:00Z' },
      ],
      createdAt: '2026-03-01T09:00:00Z',
    },
    {
      id: 'sleep',
      name: 'Качество сна',
      unit: 'балл',
      values: [],
      createdAt: '2026-03-01T09:00:00Z',
    },
  ],
};
const progressUser = {
  currentWeight: 79,
  inBodyRecords: [
    { id: 'ib1', date: '2026-04-01', weightKg: 79.5, bodyFatPercent: 15, coachNotes: 'замер' },
    { id: 'ib2', date: '2026-04-03', weightKg: 79.2, bodyFatPercent: 0 },
  ],
};
const metricList = bodyProgress.listBodyProgressMetrics(progressProfile);
check('список метрик включает вес из состава', metricList.some((metric) => metric.key === 'body.weight' && metric.group === 'composition'));
check('список метрик включает замеры талии', metricList.some((metric) => metric.key === 'measure.waistCm' && metric.group === 'measurements'));
check(
  'своя метрика-обхват попадает в группу «Замеры»',
  metricList.some((metric) => metric.key === 'custom.neck' && metric.group === 'measurements'),
  JSON.stringify(metricList.find((metric) => metric.key === 'custom.neck')),
);
check(
  'своя метрика другого типа попадает в группу «Своё»',
  metricList.some((metric) => metric.key === 'custom.sleep' && metric.group === 'custom'),
);
check(
  'описание метрики по ключу возвращает единицу и группу',
  bodyProgress.bodyProgressMetricInfo(progressProfile, 'measure.waistCm')?.unit === 'см' &&
    bodyProgress.bodyProgressMetricInfo(progressProfile, 'measure.waistCm')?.group === 'measurements',
);

const waistSeries = bodyProgress.buildBodyProgressSeries(progressProfile, progressUser, 'measure.waistCm');
check(
  'серия замеров талии строится по датам',
  waistSeries.length === 2 && waistSeries[0].value === 84 && waistSeries[1].value === 81,
  JSON.stringify(waistSeries.map((point) => [point.date, point.value])),
);
const weightSeries = bodyProgress.buildBodyProgressSeries(progressProfile, progressUser, 'body.weight');
const sameDateWeight = weightSeries.find((point) => point.date === '2026-04-01');
check(
  'InBody важнее замера за ту же дату',
  sameDateWeight?.value === 79.5 && sameDateWeight?.source === 'inbody',
  JSON.stringify(sameDateWeight),
);
check(
  'вес из профиля добавляется на сегодня при отсутствии замера',
  weightSeries.some((point) => point.date === todayKey && point.value === 79),
  JSON.stringify(weightSeries.map((point) => [point.date, point.value, point.source])),
);
const fatSeries = bodyProgress.buildBodyProgressSeries(progressProfile, progressUser, 'body.fatPercent');
check(
  'нулевые значения InBody не строят точки',
  fatSeries.length === 1 && fatSeries[0].value === 15,
  JSON.stringify(fatSeries.map((point) => point.value)),
);
const neckSeries = bodyProgress.buildBodyProgressSeries(progressProfile, progressUser, 'custom.neck');
check(
  'серия своей метрики строится по датам',
  neckSeries.length === 2 && neckSeries[0].value === 37.5 && neckSeries[1].value === 38,
  JSON.stringify(neckSeries.map((point) => point.value)),
);
check(
  'счётчик точек метрики работает',
  bodyProgress.bodyProgressPointCount(progressProfile, progressUser, 'measure.waistCm') === 2,
);

const emptyBodyProfile = model.normalizeBodyProfile(undefined);
const addedNeck = bodyProgress.addBodyCustomMetric(emptyBodyProfile, {
  name: ' Обхват шеи ',
  unit: 'см',
});
check('своя метрика добавляется в профиль', Boolean(addedNeck.metric) && addedNeck.profile.customMetrics.length === 1);
const duplicateNeck = bodyProgress.addBodyCustomMetric(addedNeck.profile, { name: 'обхват шеи', unit: 'см' });
check('дубль своей метрики не создаётся', duplicateNeck.profile.customMetrics.length === 1 && duplicateNeck.metric?.id === addedNeck.metric.id);
let customProfile = bodyProgress.setBodyCustomMetricValue(addedNeck.profile, addedNeck.metric.id, {
  date: '2026-05-01',
  value: 38.2,
  note: ' утро ',
});
customProfile = bodyProgress.setBodyCustomMetricValue(customProfile, addedNeck.metric.id, {
  date: '2026-05-01',
  value: 38.6,
});
const customMetric = customProfile.customMetrics[0];
check(
  'значение своей метрики обновляется за ту же дату',
  customMetric.values.length === 1 && customMetric.values[0].value === 38.6 && customMetric.values[0].note === undefined,
  JSON.stringify(customMetric.values),
);
check(
  'нечисловое значение своей метрики игнорируется',
  bodyProgress.setBodyCustomMetricValue(customProfile, addedNeck.metric.id, { date: '2026-05-02', value: NaN }) === customProfile,
);
const renamedProfile = bodyProgress.renameBodyCustomMetric(customProfile, addedNeck.metric.id, 'Шея');
check('своя метрика переименовывается', renamedProfile.customMetrics[0].name === 'Шея');
check('пустое имя не меняет метрику', bodyProgress.renameBodyCustomMetric(customProfile, addedNeck.metric.id, '  ') === customProfile);
const removedProfile = bodyProgress.removeBodyCustomMetric(customProfile, addedNeck.metric.id);
check('своя метрика удаляется целиком', removedProfile.customMetrics.length === 0);

/* ------------------------------------------------------------------ */
/* 7. Библиотека техники без геометрии и процентов                     */
/* ------------------------------------------------------------------ */
const catalog = technique.EXERCISE_CATALOG;
check('в библиотеке не меньше 24 упражнений', catalog.length >= 24, String(catalog.length));
check('id упражнений уникальны', new Set(catalog.map((item) => item.id)).size === catalog.length);
check('румынская тяга есть в библиотеке', catalog.some((item) => item.id === 'rdl' && item.name === 'Румынская тяга'));
check(
  'поиск находит румынскую тягу',
  technique.searchTechniqueExercises('румын').some((item) => item.id === 'rdl'),
);
check(
  'поиск не чувствителен к «ё»',
  technique.searchTechniqueExercises('подъем').length > 0,
);
const barbellSquats = technique.searchTechniqueExercises('', 'squat', 'barbell');
check(
  'фильтр по категории и инвентарю работает',
  barbellSquats.length > 0 && barbellSquats.every((item) => item.category === 'squat' && item.equipment === 'barbell'),
);
check('по id упражнение находится', technique.techniqueExerciseById('rdl')?.name === 'Румынская тяга');
check('неизвестное упражнение не находится', technique.techniqueExerciseById('unknown') === undefined);
check(
  'у каждого упражнения есть риски, FAQ и источники',
  catalog.every((item) => item.risks.length > 0 && item.faq.length > 0 && item.sources.length > 0),
);
check(
  'у каждого упражнения есть основная мышца',
  catalog.every((item) => item.primary.length > 0),
);
const validLevels = new Set(['info', 'caution', 'warning']);
const catalogProblem = catalog.find((item) => {
  const muscleIdsOk = [item.primary, item.secondary, item.stabilizers].every((ids) =>
    Array.isArray(ids) && ids.every((id) => Boolean(technique.MUSCLES[id])),
  );
  const risksOk = item.risks.every(
    (risk) => risk.title && risk.text && risk.prevention && validLevels.has(risk.level),
  );
  const sourcesOk = item.sources.every((key) => Boolean(technique.SOURCES[key]));
  const faqOk = item.faq.every((entry) => entry.question && entry.answer);
  const textOk = item.name && item.summary && item.setup && item.execution.length > 0;
  return !muscleIdsOk || !risksOk || !sourcesOk || !faqOk || !textOk;
});
check('все записи каталога структурно корректны', !catalogProblem, catalogProblem ? catalogProblem.id : '');
const catalogJson = JSON.stringify(catalog);
check(
  'в тексте техники нет угловых диапазонов и процентов нагрузки',
  !/[°]|градус/i.test(catalogJson) && !/\d+\s*%/.test(catalogJson),
  (catalogJson.match(/.{0,30}(?:°|градус|%)\S*/i) || [''])[0],
);
check(
  'каталог не хранит стойки, позы и нагрузку мышц',
  !/\b(stances?|poses?|muscleIntensity|momentArms?|angles?)\b/i.test(catalogJson),
);
const techniqueSource = fs.readFileSync(path.join(projectRoot, 'src', 'lib', 'exerciseTechnique.ts'), 'utf8');
check(
  'модуль техники не содержит старых расчётов манекена',
  !['buildTechniquePose', 'muscleIntensity', 'techniqueStances', 'estimateTechniqueOneRepMax', 'Карта работы', 'Плечо момента', 'Н·м'].some((token) =>
    techniqueSource.includes(token),
  ),
);

/* ------------------------------------------------------------------ */
/* 8. Удалённые файлы и фича «body»                                    */
/* ------------------------------------------------------------------ */
for (const removed of [
  'src/components/BodyBiomechanicsView.tsx',
  'src/components/BodyMannequin.tsx',
  'src/components/TechniquePanel.tsx',
  'src/lib/exerciseSimulation.ts',
]) {
  check(`удалён старый файл ${removed}`, !fs.existsSync(path.join(projectRoot, removed)));
}
check(
  'фича «body» и «knowledge» убраны из списка дополнительных разделов',
  features.FEATURES.length === 6 &&
    !features.FEATURES.some((feature) => feature.key === 'body' || feature.key === 'knowledge'),
);
check(
  'в базовых флагах нет ключей body и knowledge',
  features.DEFAULT_FEATURES.body === undefined &&
    features.DEFAULT_FEATURES.knowledge === undefined &&
    features.ALL_FEATURES_ON.body === undefined &&
    features.ALL_FEATURES_ON.knowledge === undefined,
);

/* ------------------------------------------------------------------ */
/* 9. SSR компонентов                                                  */
/* ------------------------------------------------------------------ */
const user = {
  id: 'u1',
  name: 'Тест',
  telegramUsername: '@test',
  currentWeight: 80,
  targetWeight: 78,
  weightGoalType: 'maintain',
  stepGoalEnabled: true,
  dailyStepGoal: 10000,
  disciplineScore: 100,
  streakDays: 0,
  longestStreak: 0,
  selectedDisciplines: ['fitness'],
  inBodyRecords: [],
  bodyProfile: {
    heightCm: 180,
    sex: 'male',
    measurements: [
      {
        id: 'c1',
        date: '2026-01-01',
        createdAt: '2026-01-01T09:00:00Z',
        weightKg: 81,
        shouldersCm: 130,
        chestCm: 110,
        waistCm: 82,
        hipsCm: 100,
        bicepLCm: 38,
        bicepRCm: 37.5,
      },
      {
        id: 'c2',
        date: '2026-02-01',
        createdAt: '2026-02-01T09:00:00Z',
        weightKg: 80,
        shouldersCm: 131,
        chestCm: 112,
        waistCm: 80,
        hipsCm: 100,
        bicepLCm: 38.5,
        bicepRCm: 38,
      },
    ],
  },
};
const forbiddenTerms = ['Анатомическая модель', 'Плечо момента', 'Н·м', 'data-stance', 'Карта работы'];
const hasForbidden = (html) => forbiddenTerms.some((token) => html.includes(token));

const Form = require_(path.join(outDir, 'components', 'BodyMeasurementForm.js')).BodyMeasurementForm;
let formHtml = '';
let formError = null;
try {
  formHtml = renderToString(
    React.createElement(Form, { initial: null, heightCm: 180, onSave: () => undefined, onClose: () => undefined }),
  );
} catch (err) {
  formError = err;
}
check('форма замера рендерится', !formError && formHtml.includes('Новый замер'), formError ? formError.message : '');
if (!formError) {
  check('в форме есть дата и вес', formHtml.includes('body-measurement-date') && formHtml.includes('body-measurement-weight'));
  check('в форме есть обхваты', formHtml.includes('body-measurement-waistCm') && formHtml.includes('body-measurement-bicepLCm'));
  check('в форме есть сохранение', formHtml.includes('body-measurement-save'));
  check('в форме есть запись замеров текстом', formHtml.includes('body-measurement-ai'));
}

const MeasurementsSection = require_(path.join(outDir, 'components', 'BodyMeasurementsSection.js')).BodyMeasurementsSection;
let sectionHtml = '';
let sectionError = null;
try {
  sectionHtml = renderToString(
    React.createElement(MeasurementsSection, { user, onUpdateUser: () => undefined }),
  );
} catch (err) {
  sectionError = err;
}
const sectionPlain = sectionHtml.replace(/<!-- -->/g, '');
check(
  'блок замеров рендерится в профиле',
  !sectionError &&
    sectionPlain.includes('profile-body-measurements') &&
    sectionPlain.includes('Замеры тела') &&
    sectionPlain.includes('Новый замер'),
  sectionError ? sectionError.message : sectionPlain.slice(0, 200),
);
if (!sectionError) {
  check(
    'блок замеров показывает последний замер и историю',
    sectionPlain.includes('01.02.2026') && sectionPlain.includes('Все замеры') && sectionPlain.includes('Динамика') && sectionPlain.includes('История замеров') && sectionPlain.includes('80'),
  );
  check('блок замеров без манекена и момента', !hasForbidden(sectionHtml));
}

const MeasurementsAnalysis = require_(path.join(outDir, 'components', 'BodyMeasurementsAnalysis.js')).BodyMeasurementsAnalysis;
let analysisHtml = '';
let analysisError = null;
try {
  analysisHtml = renderToString(
    React.createElement(MeasurementsAnalysis, {
      profile: user.bodyProfile,
      pastWorkouts: growthWorkouts,
      bodyWeight: 80,
    }),
  );
} catch (err) {
  analysisError = err;
}
const analysisPlain = analysisHtml.replace(/<!-- -->/g, '');
check(
  'анализ замеров рендерится',
  !analysisError &&
    ['Объём по группам', 'Рост замеров и нагрузка', 'Сильные стороны и пропорции', 'Симметрия сторон', 'Что сделать дальше'].every(
      (label) => analysisPlain.includes(label),
    ),
  analysisError ? analysisError.message : analysisPlain.slice(0, 220),
);
if (!analysisError) {
  check('анализ замеров без манекена и момента', !hasForbidden(analysisHtml));
}

const LibraryPanel = require_(path.join(outDir, 'components', 'ExerciseLibraryPanel.js')).ExerciseLibraryPanel;
let panelHtml = '';
let panelError = null;
try {
  panelHtml = renderToString(React.createElement(LibraryPanel, { onSelect: () => undefined }));
} catch (err) {
  panelError = err;
}
check(
  'панель библиотеки рендерит поиск и карточки',
  !panelError &&
    panelHtml.includes('body-exercise-search') &&
    panelHtml.includes('tour-body-exercises') &&
    (panelHtml.match(/id="body-library-/g) || []).length >= 24,
  panelError ? panelError.message : '',
);
if (!panelError) {
  check('панель библиотеки без старых подписей', !hasForbidden(panelHtml) && !panelHtml.includes('манекен'));
}

const LibrarySheet = require_(path.join(outDir, 'components', 'ExerciseLibrarySheet.js')).ExerciseLibrarySheet;
let libraryHtml = '';
let libraryError = null;
try {
  libraryHtml = renderToString(
    React.createElement(LibrarySheet, {
      isOpen: true,
      onClose: () => undefined,
      user,
      onAddOneRepMaxToProgress: () => undefined,
    }),
  );
} catch (err) {
  libraryError = err;
}
const libraryPlain = libraryHtml.replace(/<!-- -->/g, '');
check(
  'шит библиотеки упражнений рендерится',
  !libraryError &&
    libraryPlain.includes('Библиотека упражнений') &&
    libraryPlain.includes('body-exercise-search') &&
    libraryPlain.includes('body-library-rdl'),
  libraryError ? libraryError.message : libraryPlain.slice(0, 200),
);
let closedLibraryHtml = null;
try {
  closedLibraryHtml = renderToString(
    React.createElement(LibrarySheet, { isOpen: false, onClose: () => undefined }),
  );
} catch {
  closedLibraryHtml = null;
}
check('закрытый шит библиотеки пустой', closedLibraryHtml === '');

const TechniqueSheet = require_(path.join(outDir, 'components', 'ExerciseTechniqueSheet.js')).ExerciseTechniqueSheet;
const rdl = technique.TECHNIQUE_BY_ID.rdl;
let sheetHtml = '';
let sheetError = null;
try {
  sheetHtml = renderToString(
    React.createElement(TechniqueSheet, {
      exercise: rdl,
      user,
      onClose: () => undefined,
      onBack: () => undefined,
      onAddOneRepMaxToProgress: () => undefined,
    }),
  );
} catch (err) {
  sheetError = err;
}
const sheetPlain = sheetHtml.replace(/<!-- -->/g, '');
check(
  'разбор техники рендерится',
  !sheetError && sheetPlain.includes('Румынская тяга') && sheetPlain.includes('tour-body-technique'),
  sheetError ? sheetError.message : sheetPlain.slice(0, 200),
);
if (!sheetError) {
  check(
    'в технике есть честные теги мышц без процентов',
    sheetPlain.includes('Основные') &&
      sheetPlain.includes('Вспомогательные') &&
      sheetPlain.includes('Стабилизаторы') &&
      sheetPlain.includes(technique.MUSCLES[rdl.primary[0]].label) &&
      sheetPlain.includes('не проценты активации'),
  );
  check(
    'в технике есть риски, FAQ и источники',
    sheetPlain.includes('Риски и что с ними делать') &&
      sheetPlain.includes('Что снижает риск') &&
      sheetPlain.includes('Вопросы по упражнению') &&
      sheetPlain.includes('Источники') &&
      sheetPlain.includes('Как выполнять'),
  );
  check(
    'в технике есть калькулятор 1ПМ с кнопкой в прогресс',
    sheetPlain.includes('one-rm-calculator') &&
      sheetPlain.includes('one-rm-weight') &&
      sheetPlain.includes('one-rm-reps') &&
      sheetPlain.includes('one-rm-result') &&
      sheetPlain.includes('Добавить 1ПМ в прогресс'),
  );
  check('в технике нет манекена, стоек, момента и углов', !hasForbidden(sheetHtml) && !sheetHtml.includes('svg role="img"'));
}

const OneRepMax = require_(path.join(outDir, 'components', 'OneRepMaxCalculator.js')).OneRepMaxCalculator;
let oneRmHtml = '';
let oneRmError = null;
try {
  oneRmHtml = renderToString(
    React.createElement(OneRepMax, { user, onAddToProgress: () => undefined }),
  );
} catch (err) {
  oneRmError = err;
}
check(
  'калькулятор 1ПМ рендерится отдельно',
  !oneRmError &&
    oneRmHtml.includes('Калькулятор 1ПМ') &&
    oneRmHtml.includes('one-rm-result') &&
    oneRmHtml.includes('Среднее по Epley, Brzycki и Lander') &&
    !oneRmHtml.includes('Плечо момента'),
  oneRmError ? oneRmError.message : '',
);
check('калькулятор 1ПМ считает итог для 105×9', oneRmHtml.includes('135') || oneRmHtml.includes('136'), oneRmHtml.match(/one-rm-result[^>]*>([^<]+)/)?.[1] || '');

fs.rmSync(outDir, { recursive: true, force: true });
console.log(`\n${failures === 0 ? 'ТЕЛО: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ' : `ПРОВАЛОВ: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
