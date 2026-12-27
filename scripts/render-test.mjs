/**
 * Рендер-проверка клиента: компилируем src через tsc (без спавна esbuild)
 * и отрисовываем приложение в react-dom/server. Ловит падения в разметке,
 * которые не видны ни типам, ни бандлеру.
 * Запуск: npm run test:render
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
const outDir = path.join(root, '.tmp-render');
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
    'src/App.tsx',
  ],
  { stdio: 'inherit' },
);
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }), 'utf-8');

// --- минимальные заглушки браузера ---
const storage = new Map();
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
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
  getContext: () => null,
  select: noop,
  focus: noop,
});

globalThis.document = {
  createElement: elementStub,
  createElementNS: elementStub,
  createTextNode: () => ({}),
  documentElement: { style: { setProperty: noop, removeProperty: noop } },
  body: { appendChild: noop, removeChild: noop, style: {} },
  head: { appendChild: noop },
  addEventListener: noop,
  removeEventListener: noop,
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
  hidden: false,
  visibilityState: 'visible',
};

// В Node 24 navigator/location объявлены только для чтения — задаём через defineProperty
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

define('navigator', {
  userAgent: 'node-render-test',
  language: 'ru-RU',
  clipboard: { writeText: async () => undefined },
  vibrate: noop,
});
globalThis.window = globalThis;
define('location', { search: '', href: 'https://example.com/', hash: '', pathname: '/' });
globalThis.matchMedia = () => ({ matches: false, addListener: noop, removeListener: noop, addEventListener: noop, removeEventListener: noop });
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.fetch = async () => new Response(JSON.stringify({ found: false }), { status: 200, headers: { 'Content-Type': 'application/json' } });

// Онбординг не должен попадать в базовую разметку: проверяем именно четыре вкладки
storage.set('getfit_tour_completed', 'true');

const require_ = createRequire(import.meta.url);
const React = require_('react');
const { renderToString } = require_(path.join(root, 'node_modules', 'react-dom', 'server.js'));

let html = '';
let renderError = null;
try {
  const App = require_(path.join(outDir, 'App.js'));
  const AppComponent = App.default || App;
  html = renderToString(React.createElement(AppComponent));
} catch (err) {
  renderError = err;
}

check('приложение рендерится без исключений', !renderError, renderError ? `${renderError.message}` : `${(html.length / 1024).toFixed(1)} КБ HTML`);
if (renderError) {
  console.log(renderError.stack?.split('\n').slice(0, 8).join('\n'));
}

if (html) {
  // Проверяем, что отрисовался настоящий интерфейс, а не пустой каркас
  for (const [name, needle] of [
    ['заголовок GetFit', 'GetFit'],
    ['вкладка «Сегодня»', 'Сегодня'],
    ['вкладка «Тренировки»', 'Тренировки'],
    ['вкладка «Режим»', 'Режим'],
    ['вкладка «Профиль»', 'Профиль'],
    ['кнопка «Ещё»', 'Ещё'],
    ['MINI APP бейдж', 'MINI APP'],
  ]) {
    check(`в разметке есть ${name}`, html.includes(needle));
  }
  check('базовый режим: нет вкладки «Отчёты»', !html.includes('Отчёты'));
  check('базовый режим: индикатор дисциплины скрыт', !html.includes('Дисциплина'));
  check(
    'базовый режим: нет дополнительных вкладок',
    !['Лаборатория', 'Циклы', 'Разряды', 'Зарубы'].some((label) => html.includes(label)),
  );
  check('нет незакрытых React-ошибок в разметке', !/data-reactroot.*error/i.test(html));
}

// --- Каждый экран по отдельности: ловим падения на вкладках, которые не открывались ---
const userStub = {
  id: 'u1',
  name: 'Тест',
  telegramUsername: '@test',
  currentWeight: 80,
  targetWeight: 78,
  weightGoalType: 'maintain',
  stepGoalEnabled: true,
  dailyStepGoal: 10000,
  disciplineScore: 90,
  streakDays: 3,
  longestStreak: 10,
  selectedDisciplines: ['powerlifting'],
  inBodyRecords: [],
  bodyProfile: {
    heightCm: 178,
    sex: 'male',
    measurements: [
      {
        id: 'bm_render_1',
        date: '2026-01-10',
        createdAt: '2026-01-10T08:00:00.000Z',
        weightKg: 81,
        waistCm: 84,
        chestCm: 104,
        shouldersCm: 122,
        bicepLCm: 38,
        bicepRCm: 37.5,
      },
      {
        id: 'bm_render_2',
        date: '2026-02-10',
        createdAt: '2026-02-10T08:00:00.000Z',
        weightKg: 80,
        waistCm: 82,
        chestCm: 105,
        shouldersCm: 123,
        bicepLCm: 38.5,
        bicepRCm: 38,
      },
    ],
  },
};

const nowDate = new Date();
const todayKey = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;

const baseProps = {
  user: userStub,
  pastWorkouts: [],
  workoutPlans: [],
  plans: [],
  templates: [],
  battles: [],
  penalties: [],
  achievements: [],
  personalRecords: [],
  dailyNutritionRecords: [],
  dailyRecords: [],
  sleepRecords: [],
  customFoods: [],
  customMetrics: [],
  experiments: [],
  cycles: [],
  trainingBlocks: [],
  friends: [],
  bets: [],
  foodsDatabase: [],
  // База знаний: пустые коллекции вместо заглушки-функции.
  notes: [],
  reminders: [],
  linkedExercises: [],
  linkedCycles: [],
  // WorkoutsHub ждёт null, а не объект: иначе падает на activeWorkoutPlan.exercises[0]
  activeWorkoutPlan: null,
  // AiWorkoutLive требует план целиком
  plan: { id: 'plan_test', title: 'Тестовая тренировка', scheduledDay: 'Понедельник', exercises: [] },
  isOpen: true,
  // React в dev-режиме копирует только собственные ключи пропсов,
  // поэтому обработчики прогресса должны быть заданы явно, а не через Proxy.
  onAddManualResult: noop,
  onOpenWorkout: noop,
};

/** Любой незаданный проп получает массив, обработчик или безопасную заглушку. */
const propsFor = (overrides = {}) =>
  new Proxy(
    { ...baseProps, ...overrides },
    {
      get: (target, key) => {
        if (key in target) return target[key];
        return noop;
      },
      has: () => true,
    },
  );

const screens = [
  'WorkoutsHub',
  'NutritionSleepTracker',
  'ProgressCharts',
  'StatsView',
  'ResearchLabView',
  'PeriodizationView',
  'SportsRanks',
  'DisciplineTracker',
  'ProfileView',
  'FriendBattles',
  'FriendsAndBattlesView',
  'AiWorkoutLive',
  'GlobalAiChatModal',
  'AiSettingsModal',
  'InteractiveTour',
  'WorkoutTemplateModal',
  'SavedTemplatesModal',
  'DailyReadinessModal',
  'KnowledgeBaseView',
];

const broken = [];
for (const name of screens) {
  const file = path.join(outDir, 'components', `${name}.js`);
  if (!fs.existsSync(file)) {
    check(`экран ${name} найден`, false, 'нет скомпилированного файла');
    continue;
  }
  const mod = require_(file);
  const Component = Object.values(mod).find((value) => typeof value === 'function');
  if (!Component) {
    check(`экран ${name} экспортирует компонент`, false);
    continue;
  }
  try {
    const markup = renderToString(React.createElement(Component, propsFor()));
    check(`экран ${name} рендерится`, markup.length > 50, `${(markup.length / 1024).toFixed(1)} КБ`);
  } catch (err) {
    broken.push({ name, message: err.message });
    check(`экран ${name} рендерится`, false, err.message.split('\n')[0]);
  }
}

// --- Режимы и точки входа в дополнительные функции ---
const ProgressChartsMod = require_(path.join(outDir, 'components', 'ProgressCharts.js'));
const progressHtml = renderToString(
  React.createElement(ProgressChartsMod.ProgressCharts, propsFor({ onOpenStats: noop })),
);
check('в «Прогрессе» есть кнопка отчёта за период', progressHtml.includes('Отчёт за период'));
check('в «Прогрессе» есть калькулятор 1ПМ', progressHtml.includes('Калькулятор 1ПМ'));
check('в «Прогрессе» есть «Лучшие результаты»', progressHtml.includes('Лучшие результаты'));
check('в «Прогрессе» есть ИИ-ввод', progressHtml.includes('Внести текстом'));

const progressWorkouts = [
  {
    id: 'w_progress_old',
    title: 'Старая жимовая',
    startedAt: '2026-01-10T10:00:00.000Z',
    completedAt: '2026-01-10T11:00:00.000Z',
    durationMinutes: 60,
    totalTonnageKg: 500,
    status: 'completed',
    exercises: [
      {
        exerciseId: 'bench',
        name: 'Жим штанги лёжа',
        best1RM: 116.7,
        sets: [
          {
            id: 's_old',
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
  {
    id: 'w_progress_new',
    title: 'Свежая жимовая',
    startedAt: '2026-02-10T10:00:00.000Z',
    completedAt: '2026-02-10T11:00:00.000Z',
    durationMinutes: 60,
    totalTonnageKg: 550,
    status: 'completed',
    exercises: [
      {
        exerciseId: 'bench',
        name: 'Жим лёжа',
        best1RM: 128.3,
        sets: [
          {
            id: 's_new',
            setNumber: 1,
            weight: 110,
            reps: 5,
            timestamp: '',
            calculated1RM: 128.3,
            normalizedRepsAt100kg: 5.5,
          },
        ],
      },
    ],
  },
];
const progressDataHtml = renderToString(
  React.createElement(
    ProgressChartsMod.ProgressCharts,
    propsFor({ pastWorkouts: progressWorkouts }),
  ),
);
check(
  'в «Динамике» виден выбранный вариант',
  progressDataHtml.includes('Жим штанги лёжа'),
);
check(
  'в «Динамике» есть «Лучшие результаты»',
  progressDataHtml.includes('Лучшие результаты'),
);
check(
  'в «Динамике» нет пересчёта на 100 кг',
  !progressDataHtml.includes('Пересчет') && !progressDataHtml.includes('пересчет'),
);
check('в «Динамике» есть метрика повторений', progressDataHtml.includes('Повторения'));
check(
  'в «Динамике» есть тоннаж упражнения',
  progressDataHtml.includes('Тоннаж упражнения'),
);

// Deep-link из профиля: график рекорда и его старые/новые значения.
const progressLib = require_(path.join(outDir, 'lib', 'progress.js'));
const benchVariant = progressLib.createProgressVariant('Жим штанги лёжа', 'strength');
const progressRecordHtml = renderToString(
  React.createElement(
    ProgressChartsMod.ProgressCharts,
    propsFor({
      pastWorkouts: progressWorkouts,
      variants: [benchVariant],
      personalRecords: [
        {
          id: 'rec_deep',
          title: 'Жим штанги лёжа',
          category: 'strength',
          currentBest: '110 кг × 5',
          numericValue: 110,
          metric: 'weight_for_reps',
          variantId: benchVariant.id,
          recordDate: '2026-02-10',
          history: [
            { id: 'h2', date: '10 февраля 2026', value: '110 кг × 5', numericValue: 110 },
            { id: 'h1', date: '10 января 2026', value: '100 кг × 5', numericValue: 100 },
          ],
          createdAt: '',
          updatedAt: '',
        },
      ],
      initialTarget: { nonce: 1, recordId: 'rec_deep', variantId: benchVariant.id },
    }),
  ),
);
check(
  'deep-link рекорда показывает историю значений',
  progressRecordHtml.includes('История рекорда') &&
    progressRecordHtml.includes('100 кг × 5') &&
    progressRecordHtml.includes('110 кг × 5'),
);

const progressCalculatorHtml = renderToString(
  React.createElement(
    ProgressChartsMod.ProgressCharts,
    propsFor({ pastWorkouts: progressWorkouts, initialTab: 'calculator' }),
  ),
);
check(
  'калькулятор называется «Калькулятор 1ПМ»',
  progressCalculatorHtml.includes('Калькулятор 1ПМ'),
);
const progressCalculatorPlain = progressCalculatorHtml.replace(/<!-- -->/g, '');
check(
  'в калькуляторе есть 70, 75 и 80 процентов',
  progressCalculatorPlain.includes('70%') &&
    progressCalculatorPlain.includes('75%') &&
    progressCalculatorPlain.includes('80%'),
);
check(
  'в калькуляторе нет пересчёта на 100 кг',
  !progressCalculatorHtml.includes('В пересчете на 100 кг'),
);

const ProfileViewMod = require_(path.join(outDir, 'components', 'ProfileView.js'));
const basicProfileHtml = renderToString(
  React.createElement(ProfileViewMod.ProfileView, propsFor()),
);
const settingsProfileHtml = renderToString(
  React.createElement(ProfileViewMod.ProfileView, propsFor({ initialTab: 'settings' })),
);
check('в базовом профиле есть переключатель режима', settingsProfileHtml.includes('Базовый режим'));
check(
  'в базовом профиле описано, что остаётся',
  settingsProfileHtml.includes('Что остаётся в базовом режиме'),
);
check(
  'в базовом профиле нет вкладки «Друзья»',
  !basicProfileHtml.includes('Друзья'),
);
const profileTabsHtml = renderToString(
  React.createElement(ProfileViewMod.ProfileView, propsFor({ initialTab: 'records' })),
);
check(
  'в профиле пять вкладок: параметры, рекорды, тело, заметки, настройки',
  ['general', 'records', 'inbody', 'notes', 'settings'].every((id) =>
    basicProfileHtml.includes(`id="profile-tab-${id}"`),
  ) &&
    basicProfileHtml.includes('Параметры') &&
    basicProfileHtml.includes('Заметки') &&
    basicProfileHtml.includes('Настройки') &&
    basicProfileHtml.includes('grid-cols-5') &&
    profileTabsHtml.includes('aria-selected="true"') &&
    basicProfileHtml.includes('id="profile-disciplines-card"'),
);
check(
  'у профиля нет старых разделов «Мои дисциплины» и «Награды»',
  !basicProfileHtml.includes('Мои дисциплины') && !basicProfileHtml.includes('Награды'),
);
check(
  'карточка направлений в «Параметрах» показывает 8 направлений',
  basicProfileHtml.includes('Направления тренировок') &&
    [
      'powerlifting',
      'streetlifting',
      'bodybuilding',
      'fitness',
      'athletics',
      'swimming',
      'crossfit',
      'combat',
    ].every((id) => basicProfileHtml.includes(`id="discipline-toggle-${id}"`)),
);
const powerliftingToggleHtml =
  basicProfileHtml.match(/<button[^>]*id="discipline-toggle-powerlifting"[^>]*>/)?.[0] || '';
const streetliftingToggleHtml =
  basicProfileHtml.match(/<button[^>]*id="discipline-toggle-streetlifting"[^>]*>/)?.[0] || '';
check(
  'последнее выбранное направление защищено от снятия',
  /aria-pressed="true"/.test(powerliftingToggleHtml) &&
    /\sdisabled=""/.test(powerliftingToggleHtml) &&
    /aria-pressed="false"/.test(streetliftingToggleHtml) &&
    !/\sdisabled=""/.test(streetliftingToggleHtml),
  powerliftingToggleHtml,
);
const stepsProfileHtml = renderToString(
  React.createElement(
    ProfileViewMod.ProfileView,
    propsFor({ user: { ...userStub, dailySteps: { [todayKey]: 12345 } } }),
  ),
);
check(
  'профиль показывает шаги из синхронизированного журнала',
  stepsProfileHtml.includes('12\u00A0345'),
  stepsProfileHtml.slice(0, 160),
);

const advancedUser = {
  ...userStub,
  uiMode: 'advanced',
  enabledFeatures: {
    marathons: true,
    battles: true,
    discipline: true,
    ranks: true,
    lab: true,
    periodization: true,
  },
};
const advancedProfileHtml = renderToString(
  React.createElement(ProfileViewMod.ProfileView, propsFor({ user: advancedUser, initialTab: 'settings' })),
);
check(
  'расширенный профиль показывает все тумблеры',
  [
    'Марафоны целей',
    'Зарубы с друзьями',
    'Дисциплина и штрафы',
    'Спортивные разряды',
    'Лаборатория привычек',
    'Циклы тренировок',
  ].every((label) => advancedProfileHtml.includes(label)) &&
    !advancedProfileHtml.includes('База знаний'),
);
check(
  'расширенный профиль объясняет тумблеры',
  advancedProfileHtml.includes('Серии дней с шагами') &&
    advancedProfileHtml.includes('Нормативы по пауэрлифтингу') &&
    advancedProfileHtml.includes('Блоки роста мышц'),
);
check(
  'в расширенном профиле нет вкладок «Друзья», «Мои дисциплины» и «Награды»',
  !advancedProfileHtml.includes('Друзья') &&
    !advancedProfileHtml.includes('Мои дисциплины') &&
    !advancedProfileHtml.includes('Награды'),
);

// --- Замеры тела: профиль, анализ в «Прогрессе» и библиотека в «Тренировках» ---
const MeasurementsSectionMod = require_(path.join(outDir, 'components', 'BodyMeasurementsSection.js'));
const measurementsHtml = renderToString(
  React.createElement(MeasurementsSectionMod.BodyMeasurementsSection, {
    user: userStub,
    onUpdateUser: noop,
  }),
);
const measurementsPlain = measurementsHtml.replace(/<!-- -->/g, '');
check(
  'блок замеров показывает последний замер, динамику и историю',
  measurementsPlain.includes('profile-body-measurements') &&
    measurementsPlain.includes('Замеры тела') &&
    measurementsPlain.includes('10.02.2026') &&
    measurementsPlain.includes('Все замеры') &&
    measurementsPlain.includes('Динамика') &&
    measurementsPlain.includes('История замеров'),
  measurementsPlain.slice(0, 220),
);
check(
  'блок замеров даёт кнопку нового замера',
  measurementsPlain.includes('body-add-measurement') && measurementsPlain.includes('Новый замер'),
);

const MeasurementsAnalysisMod = require_(path.join(outDir, 'components', 'BodyMeasurementsAnalysis.js'));
const analysisHtml = renderToString(
  React.createElement(MeasurementsAnalysisMod.BodyMeasurementsAnalysis, {
    profile: userStub.bodyProfile,
    pastWorkouts: progressWorkouts,
    bodyWeight: 80,
  }),
);
const analysisPlain = analysisHtml.replace(/<!-- -->/g, '');
check(
  'анализ замеров показывает объём, рост, пропорции, симметрию и советы',
  [
    'Объём по группам',
    'Рост замеров и нагрузка',
    'Сильные стороны и пропорции',
    'Симметрия сторон',
    'Что сделать дальше',
  ].every((label) => analysisPlain.includes(label)),
  analysisPlain.slice(0, 240),
);
check(
  'анализ замеров не содержит манекена, стойки и Н·м',
  !analysisHtml.includes('Анатомическая модель') &&
    !analysisPlain.includes('Плечо момента') &&
    !analysisPlain.includes('Н·м') &&
    !analysisHtml.includes('data-stance'),
);

const techniqueLib = require_(path.join(outDir, 'lib', 'exerciseTechnique.js'));
const TechniqueSheetMod = require_(path.join(outDir, 'components', 'ExerciseTechniqueSheet.js'));
const techniqueHtml = renderToString(
  React.createElement(TechniqueSheetMod.ExerciseTechniqueSheet, {
    exercise: techniqueLib.TECHNIQUE_BY_ID.rdl,
    user: userStub,
    onClose: noop,
    onBack: noop,
    onAddOneRepMaxToProgress: noop,
  }),
);
const techniquePlain = techniqueHtml.replace(/<!-- -->/g, '');
check(
  'техника показывает честные теги мышц, риски, FAQ и источники',
  techniquePlain.includes('Румынская тяга') &&
    techniquePlain.includes('Основные') &&
    techniquePlain.includes('Вспомогательные') &&
    techniquePlain.includes('Стабилизаторы') &&
    techniquePlain.includes('не проценты активации') &&
    techniquePlain.includes('Риски и что с ними делать') &&
    techniquePlain.includes('Вопросы по упражнению') &&
    techniquePlain.includes('Источники'),
  techniquePlain.slice(0, 220),
);
check(
  'техника содержит калькулятор 1ПМ без манекена и момента',
  techniquePlain.includes('one-rm-calculator') &&
    techniquePlain.includes('one-rm-result') &&
    techniquePlain.includes('Добавить 1ПМ в прогресс') &&
    !techniquePlain.includes('Анатомическая модель') &&
    !techniquePlain.includes('Плечо момента') &&
    !techniquePlain.includes('Н·м') &&
    !techniquePlain.includes('Карта работы') &&
    !techniqueHtml.includes('data-stance'),
);

const LibrarySheetMod = require_(path.join(outDir, 'components', 'ExerciseLibrarySheet.js'));
const libraryHtml = renderToString(
  React.createElement(LibrarySheetMod.ExerciseLibrarySheet, {
    isOpen: true,
    onClose: noop,
    user: userStub,
    onAddOneRepMaxToProgress: noop,
  }),
);
const libraryPlain = libraryHtml.replace(/<!-- -->/g, '');
check(
  'библиотека упражнений рендерит поиск и карточки',
  libraryPlain.includes('Библиотека упражнений') &&
    libraryPlain.includes('body-exercise-search') &&
    libraryPlain.includes('tour-body-exercises') &&
    libraryPlain.includes('body-library-rdl'),
  libraryPlain.slice(0, 220),
);
const libraryClosedHtml = renderToString(
  React.createElement(LibrarySheetMod.ExerciseLibrarySheet, { isOpen: false, onClose: noop }),
);
check('закрытая библиотека упражнений ничего не рендерит', libraryClosedHtml === '');

// --- База знаний: заметки, напоминания и проверка ИИ ---
const KnowledgeViewMod = require_(path.join(outDir, 'components', 'KnowledgeBaseView.js'));
const knowledgeNow = new Date().toISOString();
const knowledgeNote = {
  id: 'note_render',
  title: 'Сауна после лёгкой тренировки',
  content: 'Пей воду и не иди в сауну при плохом самочувствии.',
  category: 'recovery',
  tags: ['сауна', 'вода'],
  status: 'ai_checked',
  archived: false,
  pinned: true,
  linkedExerciseIds: [],
  linkedCycleIds: [],
  sources: [{ id: 'src_render', title: 'PubMed', url: 'https://pubmed.ncbi.nlm.nih.gov/' }],
  aiReview: {
    id: 'review_render',
    createdAt: knowledgeNow,
    mode: 'model',
    provider: 'test',
    summary: 'Формулировки корректны.',
    claims: [
      {
        id: 'claim_render',
        quote: 'Пей воду',
        verdict: 'supported',
        evidenceLevel: 'moderate',
        explanation: 'Потоотделение увеличивает потребность в воде.',
        sources: [],
      },
    ],
  },
  lastVerifiedAt: knowledgeNow,
  createdAt: knowledgeNow,
  updatedAt: knowledgeNow,
  revisions: [],
};
const knowledgeReminder = {
  id: 'rem_render',
  noteId: 'note_render',
  kind: 'daily',
  enabled: true,
  weekdays: [1, 2, 3, 4, 5, 6, 7],
  quietStart: '23:00',
  quietEnd: '08:00',
  createdAt: knowledgeNow,
  updatedAt: knowledgeNow,
};
const knowledgeHtml = renderToString(
  React.createElement(
    KnowledgeViewMod.KnowledgeBaseView,
    propsFor({
      notes: [knowledgeNote],
      reminders: [knowledgeReminder],
      onChangeNotes: noop,
      onChangeReminders: noop,
    }),
  ),
);
// React SSR вставляет <!-- --> между текстовыми узлами, поэтому для проверок
// склеиваем соседние куски текста.
const knowledgePlain = knowledgeHtml.replace(/<!-- -->/g, '');
check(
  'экран «Заметки» показывает заголовок, поиск и разделы',
  ['Заметки', 'Поиск по заметкам', 'Восстановление', 'Питание', 'Тренировки'].every((label) =>
    knowledgeHtml.includes(label),
  ) &&
    !knowledgePlain.includes('База знаний'),
  knowledgeHtml.slice(0, 220),
);
check(
  'заметка отображается с тегами, источником и проверкой',
  knowledgePlain.includes('Сауна после лёгкой тренировки') &&
    knowledgePlain.includes('#сауна') &&
    knowledgePlain.includes('1 ист.') &&
    knowledgePlain.includes('проверено'),
  knowledgePlain.slice(0, 260),
);
check(
  'напоминание отображается в карточке',
  knowledgeHtml.includes('Каждый день') || knowledgeHtml.includes('напоминание'),
  knowledgeHtml.slice(-260),
);
check(
  'внизу заметок есть дисклеймер',
  knowledgeHtml.includes('образовательный инструмент') && knowledgeHtml.includes('проверяйте важные утверждения'),
);
check(
  'в заметках есть батч-проверка ИИ: изменённые, все, выбранные',
  knowledgeHtml.includes('id="knowledge-batch-panel"') &&
    knowledgeHtml.includes('id="knowledge-verify-changed"') &&
    knowledgeHtml.includes('id="knowledge-verify-all"') &&
    knowledgeHtml.includes('id="knowledge-verify-selected"') &&
    knowledgePlain.includes('Изменённые (0)') &&
    knowledgePlain.includes('Все (1)') &&
    knowledgePlain.includes('Выбранные (0)') &&
    !knowledgeHtml.includes('id="knowledge-batch-cancel"'),
  knowledgePlain.slice(1200, 1600),
);
check(
  'у заметки есть чекбокс выбора для пакетной проверки',
  /type="checkbox"[^>]*aria-label="Выбрать заметку: Сауна после лёгкой тренировки"/.test(knowledgeHtml),
);
const profileNotesHtml = renderToString(
  React.createElement(
    ProfileViewMod.ProfileView,
    propsFor({
      initialTab: 'notes',
      knowledgeNotes: [knowledgeNote],
      knowledgeReminders: [knowledgeReminder],
      aiAvailable: true,
    }),
  ),
);
check(
  'вкладка «Заметки» профиля встраивает заметки с батч-проверкой',
  profileNotesHtml.includes('id="profile-tab-notes"') &&
    profileNotesHtml.includes('id="knowledge-batch-panel"') &&
    profileNotesHtml.includes('id="knowledge-verify-changed"') &&
    profileNotesHtml.includes('Сауна после лёгкой тренировки'),
  profileNotesHtml.slice(0, 200),
);
const profileNotesNoAiHtml = renderToString(
  React.createElement(
    ProfileViewMod.ProfileView,
    propsFor({
      initialTab: 'notes',
      knowledgeNotes: [knowledgeNote],
      aiAvailable: false,
    }),
  ),
);
check(
  'при недоступном ИИ батч-проверка объясняет причину',
  profileNotesNoAiHtml.includes('Проверка ИИ недоступна'),
);

// --- Разряды: без постоянного баннера, три вкладки, мастер цели и объединённый блок ввода ---
const SportsRanksMod = require_(path.join(outDir, 'components', 'SportsRanks.js'));
const ranksSingleHtml = renderToString(
  React.createElement(SportsRanksMod.SportsRanks, {
    user: userStub,
    onSetTargetRank: noop,
  }),
);
check(
  'разряды по умолчанию открывают «Мои разряды» с объединённым блоком ввода',
  ranksSingleHtml.includes('id="ranks-tab-my"') &&
    ranksSingleHtml.includes('id="ranks-tab-norms"') &&
    ranksSingleHtml.includes('id="ranks-tab-ai"') &&
    ranksSingleHtml.includes('ИИ План') &&
    ranksSingleHtml.includes('id="tour-ranks-header"') &&
    ranksSingleHtml.includes('id="tour-ranks-form"') &&
    ranksSingleHtml.includes('id="ranks-mode-text"') &&
    ranksSingleHtml.includes('id="ranks-mode-manual"') &&
    ranksSingleHtml.includes('id="ranks-ai-text"') &&
    ranksSingleHtml.includes('id="ranks-ai-analyze"') &&
    ranksSingleHtml.includes('id="ranks-open-wizard"') &&
    ranksSingleHtml.includes('Текстом') &&
    ranksSingleHtml.includes('Вручную'),
  ranksSingleHtml.slice(0, 260),
);
check(
  'в разрядах убраны баннер, вкладки проверки, старый блок целей внизу и лишние иконки сохранения',
  !ranksSingleHtml.includes('tour-ranks-banner') &&
    !ranksSingleHtml.includes('ranks-tab-check') &&
    !ranksSingleHtml.includes('Проверить') &&
    !ranksSingleHtml.includes('lucide-save') &&
    !ranksSingleHtml.includes('manualOnly') &&
    !ranksSingleHtml.includes('id="ranks-goals"'),
  ranksSingleHtml.slice(0, 260),
);
const ranksStreetHtml = renderToString(
  React.createElement(SportsRanksMod.SportsRanks, {
    user: { ...userStub, selectedDisciplines: ['streetlifting'] },
    onSetTargetRank: noop,
  }),
);
check(
  'смена направления в профиле не ломает рендер разрядов',
  ranksStreetHtml.includes('id="ranks-tab-my"') &&
    ranksStreetHtml.includes('id="ranks-tab-norms"') &&
    ranksStreetHtml.includes('id="ranks-tab-ai"') &&
    ranksStreetHtml.includes('tour-ranks-form') &&
    !ranksStreetHtml.includes('tour-ranks-banner'),
  ranksStreetHtml.slice(0, 260),
);

// --- Микронутриенты: покрытие, группы, клетчатка и добавки ---
const MicrosMod = require_(path.join(outDir, 'components', 'MicronutrientsView.js'));
const microsNow = new Date();
const microsDate = (offset) => {
  const date = new Date(microsNow.getFullYear(), microsNow.getMonth(), microsNow.getDate() - offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
};
const microsRecords = Array.from({ length: 7 }, (_, index) => ({
  date: microsDate(index),
  meals: [
    {
      id: `micros_meal_${index}`,
      foodId: 'food_oats',
      name: 'Овсяная каша / хлопья Геркулес (сухие)',
      grams: 80,
      calories: 282,
      protein: 10,
      fat: 5,
      carbs: 49,
      fiber: 8.5,
      mealType: 'breakfast',
      timestamp: microsNow.toISOString(),
    },
    {
      id: `micros_meal_salmon_${index}`,
      foodId: 'food_salmon',
      name: 'Лосось запечённый',
      grams: 150,
      calories: 312,
      protein: 30,
      fat: 20,
      carbs: 0,
      fiber: 0,
      mealType: 'dinner',
      timestamp: microsNow.toISOString(),
    },
    {
      id: `micros_meal_broccoli_${index}`,
      foodId: 'food_broccoli',
      name: 'Брокколи свежая / паровая',
      grams: 200,
      calories: 68,
      protein: 5.6,
      fat: 0.8,
      carbs: 13.2,
      fiber: 5.2,
      mealType: 'lunch',
      timestamp: microsNow.toISOString(),
    },
  ],
  totalCalories: 662,
  totalProtein: 45.6,
  totalFat: 25.8,
  totalCarbs: 62.2,
  totalFiber: 13.7,
  targetCalories: 2500,
  targetProtein: 150,
  targetFat: 80,
  targetCarbs: 300,
  targetFiber: 30,
  status: 'closed',
}));
const microsUser = {
  ...userStub,
  age: 30,
  gender: 'male',
  heightCm: 180,
  micronutrientSupplements: [
    { id: 'supp_render_d', nutrient: 'vitaminD', amount: 25, daysPerWeek: 7, label: 'Витамин D' },
  ],
};
const microsHtml = renderToString(
  React.createElement(MicrosMod.MicronutrientsView, {
    user: microsUser,
    dailyRecords: microsRecords,
    customFoods: [],
    onUpdateUser: noop,
  }),
);
const microsPlain = microsHtml.replace(/<!-- -->/g, '');
check(
  'экран «Нутриенты» показывает заголовок, покрытие и группы',
  ['Витамины, минералы и клетчатка', 'Покрытие по массе', 'Клетчатка', 'Добавки', 'Методика и ограничения'].every(
    (label) => microsPlain.includes(label),
  ),
  microsPlain.slice(0, 240),
);
check(
  'экран «Нутриенты» показывает омега-3 и источники',
  microsPlain.includes('EPA + DHA') && microsPlain.includes('Лосось запечённый'),
);
check(
  'экран «Нутриенты» объясняет роль ИИ',
  microsPlain.includes('Объяснить цифры') && microsPlain.includes('ИИ не пересчитывает нутриенты'),
);

const WorkoutsHubMod = require_(path.join(outDir, 'components', 'WorkoutsHub.js'));
const basicWorkoutsHtml = renderToString(
  React.createElement(WorkoutsHubMod.WorkoutsHub, propsFor()),
);
check('в базовых тренировках нет марафонов', !basicWorkoutsHtml.includes('Марафоны целей'));
const advancedWorkoutsHtml = renderToString(
  React.createElement(WorkoutsHubMod.WorkoutsHub, propsFor({
    features: {
      marathons: true,
      battles: false,
      discipline: false,
      ranks: false,
      lab: false,
      periodization: false,
    },
  })),
);
check('при включении марафонов появляется вкладка', advancedWorkoutsHtml.includes('Марафоны'));
check(
  'в «Тренировках» есть под-вкладка «Прогресс»',
  basicWorkoutsHtml.includes('Прогресс') && basicWorkoutsHtml.includes('tour-workout-progress-tab'),
);
check(
  'в «Тренировках» есть карточка библиотеки упражнений',
  basicWorkoutsHtml.includes('workouts-exercise-library') && basicWorkoutsHtml.includes('Библиотека упражнений'),
);

const StatsMod = require_(path.join(outDir, 'components', 'StatsView.js'));
const nowIso = new Date().toISOString();
const statsWorkout = {
  id: 'w_stats',
  title: 'Тестовая тренировка',
  startedAt: nowIso,
  completedAt: nowIso,
  durationMinutes: 60,
  totalTonnageKg: 1500,
  status: 'completed',
  exercises: [
    {
      exerciseId: 'e1',
      name: 'Жим лёжа',
      sets: [
        {
          id: 's1',
          setNumber: 1,
          weight: 100,
          reps: 5,
          rpe: 8,
          timestamp: nowIso,
          calculated1RM: 116,
          normalizedRepsAt100kg: 5,
        },
      ],
    },
  ],
};
const statsFood = {
  date: todayKey,
  meals: [],
  morningWeightKg: 80,
  totalCalories: 2200,
  totalProtein: 150,
  totalFat: 70,
  totalCarbs: 250,
  totalFiber: 30,
  targetCalories: 2500,
  targetProtein: 180,
  targetFat: 80,
  targetCarbs: 280,
  targetFiber: 35,
  status: 'open',
};
const statsSleep = {
  id: 'sleep_stats',
  date: todayKey,
  bedtime: '23:00',
  wakeTime: '07:00',
  durationHours: 8,
  qualityScore: 8,
  feeling: 'rested',
};
const statsHtml = renderToString(
  React.createElement(
    StatsMod.StatsView,
    propsFor({
      user: { ...userStub, dailySteps: { [todayKey]: 12345 } },
      pastWorkouts: [statsWorkout],
      dailyNutritionRecords: [statsFood],
      sleepRecords: [statsSleep],
      showBattles: false,
    }),
  ),
);
check(
  'отчёт за период содержит метрики',
  ['Тренировок', 'Общий вес', 'Подходов', 'Средний сон', 'Калории', 'Шаги', 'Вес'].every((label) =>
    statsHtml.includes(label),
  ),
  statsHtml.slice(0, 200),
);
check('в базовом отчёте нет блока заруб', !statsHtml.includes('Зарубы'));
check('отчёт берёт шаги из синхронизированного профиля', statsHtml.includes('12\u00A0345'), statsHtml.slice(0, 200));

// --- Лаборатория N=1: вкладки, ИИ-исследователь и честные пустые состояния ---
const LabViewMod = require_(path.join(outDir, 'components', 'ResearchLabView.js'));
const labHtml = renderToString(
  React.createElement(LabViewMod.ResearchLabView, propsFor({ aiAvailable: true })),
);
check(
  '«Лаборатория»: пять вкладок с id для тура, включая гид',
  ['tour-lab-tab-overview', 'tour-lab-tab-experiments', 'tour-lab-tab-metrics', 'tour-lab-tab-links', 'tour-lab-tab-guide'].every((id) =>
    labHtml.includes(id),
  ) &&
    ['Обзор', 'Исследования', 'Показатели', 'Связи', 'Гид'].every((label) => labHtml.includes(label)) &&
    labHtml.includes('data-lab-guide-button') &&
    labHtml.includes('data-lab-guide-card'),
  labHtml.slice(0, 200),
);
check('«Лаборатория»: на обзоре есть тур-якорь и пустое состояние без выдуманных цифр', labHtml.includes('tour-lab-overview') && labHtml.includes('Активных исследований пока нет'));
check(
  '«Лаборатория»: нет фиктивных процентов и «сильной связи»',
  !/8,5\s*%|\+?4,2\s*%|Сильная связь/.test(labHtml),
);
check(
  '«Лаборатория»: ИИ-исследователь с полем ввода доступен',
  labHtml.includes('ИИ-исследователь') && labHtml.includes('lab-ai-input') && !labHtml.includes('ИИ-исследователь недоступен'),
);
const labNoAiHtml = renderToString(
  React.createElement(LabViewMod.ResearchLabView, propsFor({ aiAvailable: false })),
);
check(
  '«Лаборатория»: при недоступном ИИ честно сообщает и не блокирует вкладки',
  labNoAiHtml.includes('ИИ-исследователь недоступен') &&
    labNoAiHtml.includes('tour-lab-tab-overview') &&
    labNoAiHtml.includes('Активных исследований пока нет'),
);

if (broken.length > 0) {
  console.log('\nТребуют ручного разбора:');
  for (const item of broken) console.log(`  • ${item.name}: ${item.message.split('\n')[0]}`);
}

fs.rmSync(outDir, { recursive: true, force: true });
console.log(`\n${failures === 0 ? 'РЕНДЕР ПРОХОДИТ' : `ПРОВАЛОВ: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
