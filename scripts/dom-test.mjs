/**
 * Интеграционная проверка клиента в настоящем DOM (jsdom):
 * эффекты, гидратация состояния из облака, переключение вкладок.
 * Запуск: npm run test:dom
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures += 1;
};

const projectRoot = process.cwd();
const outDir = path.join(projectRoot, '.tmp-dom');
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
    'src/App.tsx',
  ],
  { stdio: 'inherit' },
);
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }), 'utf-8');

/* ---------------- DOM ---------------- */
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'https://getfitbot.example.com/',
  pretendToBeVisual: true,
});
const { window } = dom;

// В интеграционном тесте не нужен онбординг-оверлей: он сам переключает вкладки
window.localStorage.setItem('getfit_tour_completed', 'true');

// Дневник для проверки микронутриентов: 7 дней с рыбой, овсянкой и брокколи.
const domNow = new Date();
const domDateKey = (offset) => {
  const date = new Date(domNow.getFullYear(), domNow.getMonth(), domNow.getDate() - offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
};
window.localStorage.setItem(
  'getfit_nutrition',
  JSON.stringify(
    Array.from({ length: 7 }, (_, index) => ({
      date: domDateKey(index),
      meals: [
        {
          id: `dom_oats_${index}`,
          foodId: 'food_oats',
          name: 'Овсяная каша / хлопья Геркулес (сухие)',
          grams: 80,
          calories: 282,
          protein: 10,
          fat: 5,
          carbs: 49,
          fiber: 8.5,
          mealType: 'breakfast',
          timestamp: domNow.toISOString(),
        },
        {
          id: `dom_salmon_${index}`,
          foodId: 'food_salmon',
          name: 'Лосось запечённый',
          grams: 150,
          calories: 312,
          protein: 30,
          fat: 20,
          carbs: 0,
          fiber: 0,
          mealType: 'dinner',
          timestamp: domNow.toISOString(),
        },
        {
          id: `dom_broccoli_${index}`,
          foodId: 'food_broccoli',
          name: 'Брокколи свежая / паровая',
          grams: 200,
          calories: 68,
          protein: 5.6,
          fat: 0.8,
          carbs: 13.2,
          fiber: 5.2,
          mealType: 'lunch',
          timestamp: domNow.toISOString(),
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
    })),
  ),
);

const noop = () => undefined;
// В Node 24 часть глобалов (navigator, localStorage) объявлена только для чтения
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

globalThis.window = window;
globalThis.document = window.document;

/** jsdom не реализует clipboard — добавляем его настоящему Navigator (подмена прототипа ломает jsdom) */
let clipboardText = '';
Object.defineProperty(window.navigator, 'clipboard', {
  value: { writeText: async (value) => { clipboardText = String(value); } },
  configurable: true,
});
define('navigator', window.navigator);
define('localStorage', window.localStorage);
define('location', window.location);
globalThis.HTMLElement = window.HTMLElement;
globalThis.Element = window.Element;
globalThis.Node = window.Node;
globalThis.Event = window.Event;
globalThis.MouseEvent = window.MouseEvent;
globalThis.getComputedStyle = window.getComputedStyle.bind(window);
globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window);
globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
globalThis.matchMedia = () => ({ matches: false, addListener: noop, removeListener: noop, addEventListener: noop, removeEventListener: noop });
window.matchMedia = globalThis.matchMedia;
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } };
globalThis.scrollTo = noop;
window.scrollTo = noop;
window.HTMLElement.prototype.scrollIntoView = noop;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/* ---------------- Сервер-заглушка ---------------- */
const CLOUD_USER = 'ИзОблака';
const requests = [];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

globalThis.fetch = async (url, init = {}) => {
  const target = String(url);
  requests.push({ url: target, method: init.method || 'GET', body: init.body });
  if (target === '/api/auth/telegram') {
    return json({ valid: true, userId: 'tg:555', token: 'dom-token', devMode: false, user: { first_name: CLOUD_USER } });
  }
  if (target === '/api/me') return json({ userId: 'tg:555', storage: 'file' });
  if (target === '/api/db/sync' && (init.method || 'GET') === 'GET') {
    return json({
      found: true,
      data: {
        user: {
          name: CLOUD_USER,
          currentWeight: 77,
          telegramUsername: '@fromcloud',
          inBodyRecords: [
            {
              id: 'dom_inbody_1',
              date: '2026-12-01',
              weightKg: 77,
              skeletalMuscleMassKg: 36,
              bodyFatMassKg: 12,
              bodyFatPercent: 15.6,
              totalBodyWaterL: 42,
              coachNotes: 'Замер добавлен вручную.',
              source: 'manual',
            },
          ],
        },
        progressVariants: [
          {
            id: 'dom-bench',
            name: 'Жим штанги лежа',
            kind: 'strength',
            aliases: [],
            createdAt: '2026-01-01T00:00:00.000Z',
          },
          {
            id: 'dom-run',
            name: 'Бег 5 км',
            kind: 'cardio',
            activity: 'running',
            paceUnit: 'min_km',
            aliases: [],
            createdAt: '2026-01-01T00:00:00.000Z',
          },
          {
            id: 'dom-empty',
            name: 'Пустой график',
            kind: 'strength',
            aliases: [],
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        performanceEntries: [
          {
            id: 'dom-run-entry-1',
            variantId: 'dom-run',
            variantName: 'Бег 5 км',
            kind: 'cardio',
            date: domDateKey(1),
            timeSeconds: 1500,
            distanceM: 5000,
            paceSecPerKm: 300,
            source: 'manual',
            createdAt: '2026-01-02T00:00:00.000Z',
          },
        ],
        pastWorkouts: [
          {
            id: 'dom-workout-1',
            title: 'Грудь',
            date: domDateKey(2),
            startedAt: '2026-01-03T10:00:00.000Z',
            completedAt: '2026-01-03T11:00:00.000Z',
            durationMinutes: 60,
            totalTonnageKg: 800,
            status: 'completed',
            source: 'manual',
            exercises: [
              {
                exerciseId: 'dom-ex-bench',
                name: 'Жим штанги лежа',
                best1RM: 93.3,
                sets: [
                  {
                    id: 'dom-set-bench-1',
                    setNumber: 1,
                    weight: 80,
                    reps: 5,
                    timestamp: '2026-01-03T10:10:00.000Z',
                    calculated1RM: 93.3,
                    normalizedRepsAt100kg: 4,
                  },
                ],
              },
            ],
          },
        ],
      },
    });
  }
  if (target === '/api/db/sync') return json({ success: true, lastSyncedAt: new Date().toISOString() });
  if (target === '/api/battles') {
    return json({
      battles: [
        {
          id: 'b1', title: 'Заруба из облака', friendName: 'Боб', friendTelegram: '@bob', avatarBg: '',
          challengeType: 'steps', duration: '1 неделя', startDate: '2026-03-01', endDate: '2026-03-08',
          userProgress: 10, friendProgress: 20, targetGoal: 100, unit: 'шагов',
          wagerTerms: { condition: 'кто больше', penaltyLoser: 'кофе', rewardWinner: '+250' },
          status: 'active', inviteLink: 'https://t.me/get_fitbot?start=ABCD1234', mySide: 'creator',
        },
      ],
    });
  }
  if (target === '/api/knowledge/verify-batch') {
    const payload = JSON.parse(init.body || '{}');
    const notes = Array.isArray(payload.notes) ? payload.notes : [];
    return json({
      results: notes.map((note) => ({
        id: note.id,
        ok: true,
        review: {
          mode: 'retrieval',
          provider: 'test',
          summary: 'Дом-проверка: формулировки корректны.',
          claims: [
            {
              quote: 'После лёгкой тренировки сауна может быть способом расслабиться',
              verdict: 'supported',
              evidenceLevel: 'moderate',
              explanation: 'Проверено тестовым ответом.',
              sources: [
                {
                  title: 'PubMed: баня и восстановление',
                  url: 'https://pubmed.ncbi.nlm.nih.gov/12345678/',
                  pmid: '12345678',
                  verified: true,
                  verifiedBy: 'pubmed',
                },
                {
                  title: 'Неподтверждённая ссылка',
                  url: 'https://example.com/fake',
                  verified: false,
                },
                {
                  title: 'Без проверки',
                  url: 'https://example.com/unchecked',
                },
              ],
            },
          ],
        },
      })),
    });
  }
  if (target === '/api/notifications/test') return json({ delivered: true });
  if (target === '/api/nutrition/micronutrients/explain') {
    return json({ explanation: 'Тестовое объяснение готовых цифр без пересчёта.', aiProvider: 'test' });
  }
  if (target === '/api/ai/parse-food-photo') {
    return json({
      success: true,
      provider: 'test',
      mode: 'label',
      confidence: 'high',
      meal: {
        name: 'Батончик Bombbar',
        grams: 60,
        mealType: 'snack',
        calories: 228,
        protein: 12,
        fat: 6,
        carbs: 30,
        fiber: 3,
        source: 'estimated',
        saveToBase: false,
      },
      label: {
        per100g: { calories: 380, protein: 20, fat: 10, carbs: 50, fiber: 5 },
        basis: 'per_100g',
        packageGrams: 60,
      },
      notes: 'Цифры прочитаны с упаковки.',
    });
  }
  if (target === '/api/ai/inbody-review') {
    return json({
      success: true,
      provider: 'test',
      review: {
        summary: 'Тестовый разбор замера: динамика спокойная.',
        comparison: 'С прошлого замера без резких изменений.',
        pace: 'Здоровый темп.',
        goalFit: 'Соответствует цели поддержания.',
        explanations: ['Белок в рационе достаточный.'],
        actions: ['Повторить замер через 3 недели.'],
        generatedAt: new Date().toISOString(),
        provider: 'test',
      },
    });
  }
  if (target === '/api/ai/parse-daily') {
    return json({
      success: true,
      found: true,
      provider: 'test',
      reply: 'Понял, подготовил запись.',
      draft: {
        date: domDateKey(0),
        meals: [
          {
            name: 'Овсянка с бананом',
            grams: 250,
            mealType: 'breakfast',
            calories: 320,
            protein: 9,
            fat: 6,
            carbs: 55,
            fiber: 6,
            source: 'estimated',
            saveToBase: false,
          },
          {
            name: 'Молоко 2.5%',
            grams: 300,
            mealType: 'breakfast',
            calories: 156,
            protein: 8.4,
            fat: 7.5,
            carbs: 14.1,
            fiber: 0,
            source: 'base',
          },
          {
            name: 'Курица филе грудки',
            grams: 200,
            mealType: 'dinner',
            calories: 226,
            protein: 47.2,
            fat: 3.8,
            carbs: 0.8,
            fiber: 0,
            source: 'base',
          },
          {
            name: 'Яблоко',
            grams: 150,
            mealType: 'snack',
            calories: 78,
            protein: 0.5,
            fat: 0.3,
            carbs: 20.7,
            fiber: 3.6,
            source: 'base',
          },
          {
            name: 'Торт наполеон',
            grams: 100,
            mealType: 'snack',
            calories: 300,
            protein: 4,
            fat: 17,
            carbs: 33,
            fiber: 1,
            source: 'estimated',
            saveToBase: false,
          },
        ],
        sleep: { hours: 7.5, quality: 8, bedtime: '23:30', wakeTime: '07:00' },
        waterLiters: 2,
        steps: 9500,
        weightKg: 77,
      },
    });
  }
  return json({});
};
window.fetch = globalThis.fetch;
// jsdom не реализует confirm: для теста удаления приёма считаем, что пользователь подтвердил.
window.confirm = () => true;

/* ---------------- Рендер в DOM ---------------- */
const require_ = createRequire(import.meta.url);
const React = require_('react');
const { createRoot } = require_('react-dom/client');
const { act } = React;

const App = require_(path.join(outDir, 'App.js'));
const AppComponent = App.default || App;

const container = window.document.getElementById('root');
let reactRoot;
let renderError = null;
try {
  await act(async () => {
    reactRoot = createRoot(container);
    reactRoot.render(React.createElement(AppComponent));
  });
  // Даём завершиться цепочке асинхронных эффектов (сессия -> состояние -> зарубы)
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
} catch (err) {
  renderError = err;
}

check('приложение монтируется в DOM без исключений', !renderError, renderError ? renderError.message : '');
if (renderError) console.log(renderError.stack?.split('\n').slice(0, 6).join('\n'));

const text = () => container.textContent || '';
const buttons = () => [...container.querySelectorAll('button')];
const buttonByTitle = (title) =>
  buttons().find((el) => el.getAttribute('title') === title);
const labels = () => buttons().map((el) => (el.textContent || '').trim().slice(0, 20));
const navLabels = () =>
  [...container.querySelectorAll('nav button')].map((el) => (el.textContent || '').trim().slice(0, 20));
const navButton = (label) =>
  [...container.querySelectorAll('nav button')].find((el) => (el.textContent || '').includes(label));

const clickNav = async (label) => {
  const button = navButton(label);
  if (!button) return false;
  await act(async () => {
    button.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
  });
  return true;
};

/** Открывает нижнее меню «Ещё»: профиль и дополнительные разделы живут там. */
const openMore = async () => {
  const button = navButton('Ещё');
  if (!button) return false;
  await act(async () => {
    button.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  return true;
};

const moreEntry = (label) =>
  [...container.querySelectorAll('[role="dialog"] button')].find((el) =>
    (el.textContent || '').trim().startsWith(label),
  );

const clickMoreEntry = async (label) => {
  if (!(await openMore())) return false;
  const entry = moreEntry(label);
  if (!entry) return false;
  await act(async () => {
    entry.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 180));
  });
  return true;
};

/** В профиле данные и настройки разделены: переключатели живут на вкладке «Настройки». */
const openProfileSettings = async () => {
  const tab = container.querySelector('#profile-tab-settings');
  if (!tab) return false;
  await act(async () => {
    tab.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  return true;
};

/** Переключает под-вкладку «Профиля» по id (general, records, inbody, notes, settings). */
const clickProfileTab = async (id) => {
  const tab = container.querySelector(`#profile-tab-${id}`);
  if (!tab) return false;
  await act(async () => {
    tab.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 140));
  });
  return true;
};

// 1. Сессия и цепочка запросов
check('выполнен вход по initData', requests.some((r) => r.url === '/api/auth/telegram'));
check('запрошен режим хранилища', requests.some((r) => r.url === '/api/me'));
check('состояние загружено из облака', requests.some((r) => r.url === '/api/db/sync' && r.method === 'GET'));
check('зарубы запрошены с сервера', requests.some((r) => r.url === '/api/battles'));

// 2. Данные из облака попали в интерфейс
check('имя пользователя подставлено из облака', text().includes(CLOUD_USER));
check('вес из облака отображается в шапке', text().includes('77'));
check('телеграм-ник из облака отображается', text().includes('@fromcloud'));

// 3. Индикатор хранилища: сервер сообщил file -> предупреждение
check('показано предупреждение об отсутствии базы (storage=file)', text().includes('без базы данных'));

// 4. Переключение вкладок в реальном DOM
const clickByText = async (label) => {
  const button = buttons().find((el) => (el.textContent || '').includes(label));
  if (!button) return false;
  await act(async () => {
    button.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  return true;
};

if (process.env.DOM_DEBUG === '1') {
  console.log('  кнопок:', labels().length, JSON.stringify(labels()));
  console.log('  nav есть:', Boolean(container.querySelector('nav')));
}

const BASIC_TABS = ['Сегодня', 'Тренировки', 'Режим', 'Профиль', 'Ещё'];
const ADVANCED_TABS = ['Лаборатория', 'Циклы', 'Разряды', 'Дисциплина', 'Зарубы'];
check(
  'базовый режим: внизу ежедневные разделы, профиль и «Ещё»',
  BASIC_TABS.every((label) => navLabels().some((l) => l.includes(label))) &&
    navLabels().length === BASIC_TABS.length,
  JSON.stringify(navLabels()),
);
check(
  'базовый режим: дополнительные вкладки скрыты',
  ADVANCED_TABS.every((label) => !navLabels().some((l) => l.includes(label))),
  JSON.stringify(navLabels()),
);

// 4a. Карточки «Сегодня» открывают нужную под-вкладку, а не просто раздел
const sleepTile = buttons().find((el) => {
  const value = (el.textContent || '').trim();
  return value.startsWith('Сон') && value.includes('нет');
});
if (sleepTile) {
  await act(async () => {
    sleepTile.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 320));
  });
}
check(
  'карточка «Сон» открывает «Сон и отдых»',
  Boolean(sleepTile) && text().includes('Сон и отдых') && text().includes('Качество сна'),
  text().slice(0, 200),
);

await clickNav('Сегодня');
const microsSummary = buttons().find((el) =>
  (el.textContent || '').includes('Нутриенты за 7 дней'),
);
if (microsSummary) {
  await act(async () => {
    microsSummary.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 320));
  });
}
check(
  'сводка нутриентов открывает под-вкладку «Нутриенты»',
  Boolean(microsSummary) && text().includes('Клетчатка') && text().includes('Покрытие'),
  text().slice(0, 200),
);

await clickNav('Сегодня');
const addFoodButton = buttons().find((el) => (el.textContent || '').trim() === 'Добавить еду');
if (addFoodButton) {
  await act(async () => {
    addFoodButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 320));
  });
}
check(
  '«Добавить еду» сразу открывает форму',
  Boolean(addFoodButton) && text().includes('Добавить блюдо в дневник'),
  text().slice(0, 200),
);
const foodModalClose = buttonByTitle('Закрыть');
if (foodModalClose) {
  await act(async () => {
    foodModalClose.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
  });
}

// Прогресс живёт под-вкладкой внутри «Тренировок»
const progressSwitched = await clickNav('Тренировки');
let progressTabOpened = false;
if (progressSwitched) {
  const progressTab = container.querySelector('#tour-workout-progress-tab');
  if (progressTab) {
    await act(async () => {
      progressTab.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    progressTabOpened = true;
  }
}
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 300));
});
check(
  'переключение на «Тренировки → Прогресс» не падает',
  progressSwitched && progressTabOpened && !renderError,
  JSON.stringify(navLabels()),
);
const openStats = container.querySelector('#open-period-stats');
check('в «Прогрессе» есть кнопка отчёта за период', Boolean(openStats), text().slice(0, 120));
check('в «Прогрессе» есть калькулятор 1ПМ', text().includes('Калькулятор 1ПМ'));
check('в «Прогрессе» есть «Лучшие результаты»', text().includes('Лучшие результаты'));
check('в «Прогрессе» есть ИИ-ввод текстом', text().includes('Внести текстом'));

const calculatorTab = container.querySelector('#progress-calculator-tab');
if (calculatorTab) {
  await act(async () => {
    calculatorTab.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
}
check(
  'калькулятор 1ПМ открывается',
  text().includes('Расчётный 1ПМ') && text().includes('Свой вес + отягощение'),
  text().slice(0, 160),
);
check(
  'в калькуляторе есть 70, 75 и 80 процентов',
  text().includes('70%') && text().includes('75%') && text().includes('80%'),
);
check(
  'в калькуляторе нет пересчёта на 100 кг',
  !text().includes('В пересчете на 100 кг'),
);

const chartTab = container.querySelector('#progress-chart-tab');
if (chartTab) {
  await act(async () => {
    chartTab.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
}

// Кнопки полного ручного ввода, кардио и ИИ доступны из «Прогресса».
const addWorkoutButton = container.querySelector('#progress-add-workout');
const addPerformanceButton = container.querySelector('#progress-add-performance');
const aiEntryButton = container.querySelector('#progress-ai-entry');
check(
  'в «Прогрессе» есть тренировка, кардио и ИИ-ввод',
  Boolean(addWorkoutButton) && Boolean(addPerformanceButton) && Boolean(aiEntryButton),
);
check(
  'в «Прогрессе» нет реестра вариантов',
  !container.querySelector('#progress-variant-manager-open'),
);
check(
  'в «Прогрессе» нет вкладки рекордов',
  !container.querySelector('#progress-records-tab'),
);

// Поле выбора графика: клик показывает все графики, крестик очищает.
const variantPicker = container.querySelector('#progress-variant-picker');
check('в «Прогрессе» есть выбор графика', Boolean(variantPicker));
if (variantPicker) {
  await act(async () => {
    variantPicker.dispatchEvent(new window.FocusEvent('focus', { bubbles: true }));
    variantPicker.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  const variantList = container.querySelector('#progress-variant-picker-list');
  const filterLabels = new Set(['Все', 'Силовые', 'Своё тело', 'Кардио', 'Комплексы']);
  const variantRows = variantList
    ? [...variantList.querySelectorAll('button')].filter(
        (button) => !filterLabels.has(button.textContent.trim()),
      ).length
    : 0;
  check(
    'в списке графиков только варианты с реальными записями',
    variantRows === 2 &&
      String(variantList?.textContent || '').includes('Бег 5 км') &&
      String(variantList?.textContent || '').includes('Жим штанги лежа') &&
      !String(variantList?.textContent || '').includes('Пустой график'),
    `${variantRows}: ${String(variantList?.textContent || '').slice(0, 160)}`,
  );

  const clearButton = variantPicker.parentElement?.querySelector('[aria-label="Очистить"]');
  if (clearButton) {
    await act(async () => {
      clearButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
  }
  check('крестик очищает поле графика', variantPicker.value === '', variantPicker.value);
}

if (addPerformanceButton) {
  await act(async () => {
    addPerformanceButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  const performanceModal = container.querySelector('#performance-entry-modal');
  check('форма кардио и комплекса открывается', Boolean(performanceModal));
  check(
    'в форме кардио есть время, дистанция и темп',
    Boolean(container.querySelector('#performance-time')) &&
      Boolean(container.querySelector('#performance-distance')) &&
      Boolean(container.querySelector('#performance-pace')),
  );
  const closePerformance = performanceModal?.querySelector('[aria-label="Закрыть"]');
  if (closePerformance) {
    await act(async () => {
      closePerformance.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
  }
}

if (addWorkoutButton) {
  await act(async () => {
    addWorkoutButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  const fullWorkoutModal = container.querySelector('#full-workout-modal');
  check('полная тренировка открывается из «Прогресса»', Boolean(fullWorkoutModal));
  check(
    'в полной тренировке нет разминочных подходов',
    !String(fullWorkoutModal?.textContent || '').toLowerCase().includes('разминочн'),
    String(fullWorkoutModal?.textContent || '').slice(0, 160),
  );
  const closeFullWorkout = fullWorkoutModal?.querySelector('[aria-label="Закрыть"]');
  if (closeFullWorkout) {
    await act(async () => {
      closeFullWorkout.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
  }
}

// Лучшие результаты: поиск по реальным записям и режим «Своё тело».
check(
  'в «Динамике» есть блок «Лучшие результаты»',
  Boolean(container.querySelector('#progress-best-results')),
);
check(
  'в «Лучших результатах» есть поиск',
  Boolean(container.querySelector('#progress-best-search')),
);
const bestSearch = container.querySelector('#progress-best-search');
if (bestSearch) {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  )?.set;
  await act(async () => {
    setter?.call(bestSearch, 'жим');
    bestSearch.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  check(
    'поиск по лучшим результатам фильтрует список',
    text().includes('Жим'),
    text().slice(0, 200),
  );
}

const bodyModeButton = container.querySelector('#progress-mode-body');
check('есть переключатель «Своё тело»', Boolean(bodyModeButton));
if (bodyModeButton) {
  await act(async () => {
    bodyModeButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  check(
    'режим «Своё тело» показывает состав, замеры и свои метрики',
    Boolean(container.querySelector('#progress-body-group-composition')) &&
      Boolean(container.querySelector('#progress-body-group-measurements')) &&
      Boolean(container.querySelector('#progress-body-group-custom')),
  );
  const measurementsGroup = container.querySelector('#progress-body-group-measurements');
  if (measurementsGroup) {
    await act(async () => {
      measurementsGroup.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    check(
      'группа «Замеры» показывает анализ без манекена',
      text().includes('Объём по группам') &&
        text().includes('Рост замеров и нагрузка') &&
        !text().includes('Анатомическая модель') &&
        !text().includes('Плечо момента'),
      text().slice(-220),
    );
  }
  const customGroup = container.querySelector('#progress-body-group-custom');
  if (customGroup) {
    await act(async () => {
      customGroup.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    check(
      'в «Своём теле» можно завести свою метрику',
      Boolean(container.querySelector('#progress-body-add-metric')),
    );
  }
}

if (openStats) {
  await act(async () => {
    openStats.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  check('отчёт открывается по кнопке', text().includes('Отчёты и статистика'), text().slice(0, 140));
  check('в отчёте есть периоды', text().includes('30 дней') && text().includes('Всё время'));
  const closeStats = container.querySelector('#close-period-stats');
  check('у модального отчёта есть кнопка закрытия', Boolean(closeStats));
  if (closeStats) {
    await act(async () => {
      closeStats.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    check('отчёт закрывается', !text().includes('Отчёты и статистика'));
  }
}

const profileSwitched = await clickNav('Профиль');
check('профиль открывается из нижней панели без падения', profileSwitched && !renderError);
check('в профиле видны данные из облака', text().includes(CLOUD_USER));

// 2b. Направления в «Параметрах», вкладки «Профиля» и InBody.
const disciplineNames = [
  'powerlifting',
  'streetlifting',
  'bodybuilding',
  'fitness',
  'athletics',
  'swimming',
  'crossfit',
  'combat',
];
check(
  'в «Параметрах» есть карточка направлений тренировок',
  Boolean(container.querySelector('#profile-disciplines-card')) &&
    disciplineNames.every((id) => Boolean(container.querySelector(`#discipline-toggle-${id}`))),
  String(container.querySelectorAll('[id^="discipline-toggle-"]').length),
);
const powerliftingToggle = container.querySelector('#discipline-toggle-powerlifting');
const streetliftingToggle = container.querySelector('#discipline-toggle-streetlifting');
check(
  'по умолчанию выбраны пауэрлифтинг и стритлифтинг',
  Boolean(powerliftingToggle && streetliftingToggle) &&
    powerliftingToggle.getAttribute('aria-pressed') === 'true' &&
    streetliftingToggle.getAttribute('aria-pressed') === 'true',
);
if (powerliftingToggle && streetliftingToggle) {
  await act(async () => {
    streetliftingToggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 90));
  });
  check(
    'снятие второго направления блокирует снятие последнего',
    streetliftingToggle.getAttribute('aria-pressed') === 'false' &&
      powerliftingToggle.getAttribute('aria-pressed') === 'true' &&
      powerliftingToggle.disabled === true,
    `${streetliftingToggle.getAttribute('aria-pressed')} / ${powerliftingToggle.disabled}`,
  );
  await act(async () => {
    powerliftingToggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 90));
  });
  check(
    'последнее направление нельзя снять кликом',
    powerliftingToggle.getAttribute('aria-pressed') === 'true' &&
      container.querySelectorAll('[id^="discipline-toggle-"][aria-pressed="true"]').length === 1,
  );
  await act(async () => {
    streetliftingToggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 90));
  });
  check(
    'направление можно вернуть обратно',
    streetliftingToggle.getAttribute('aria-pressed') === 'true' && powerliftingToggle.disabled === false,
  );
}
const bodyTab = await clickProfileTab('inbody');
check('в профиле открывается вкладка «Тело»', bodyTab, text().slice(-200));
if (bodyTab) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
  });
  check(
    'заглушка ручного замера не показывается как заключение ИИ',
    !text().includes('Замер добавлен вручную.') && !text().includes('ИИ-тренера'),
    text().slice(-300),
  );
  const reviewButton = buttons().find((el) =>
    (el.textContent || '').includes('Получить разбор ИИ'),
  );
  check('есть кнопка получить разбор ИИ', Boolean(reviewButton));
  if (reviewButton) {
    await act(async () => {
      reviewButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 180));
    });
    check(
      'разбор ИИ показывает сравнение, причины и действия',
      text().includes('Разбор тренера') &&
        text().includes('Тестовый разбор замера') &&
        text().includes('Что изменилось') &&
        text().includes('Что делать дальше'),
      text().slice(-500),
    );
  }
}

// 3a. Микронутриенты: экран, период, объяснение ИИ и проверка UL добавки
const nutritionSwitched = await clickNav('Режим');
check('переключение на «Режим» не падает', nutritionSwitched && !renderError);
if (nutritionSwitched) {
  const microsTab = await clickByText('Нутриенты');
  check('в питании есть вкладка «Нутриенты»', microsTab);
  if (microsTab) {
    check(
      'экран микронутриентов показывает покрытие и клетчатку',
      text().includes('Витамины, минералы и клетчатка') &&
        text().includes('Покрытие по массе') &&
        text().includes('Клетчатка') &&
        text().includes('Добавки'),
      text().slice(0, 200),
    );
    await clickByText('28 дн');
    check('период 28 дней переключается', text().includes('последние 28 дней'), text().slice(0, 200));
    check(
      'электролиты не показаны отдельной группой',
      !text().includes('Электролиты') && text().includes('Минералы'),
    );
    check(
      'в «Подробнее» видно, откуда засчитаны нутриенты',
      text().includes('Откуда засчитано за 28 дн.') && text().includes('Брокколи'),
      text().slice(-600),
    );

    const explainButton = buttons().find((el) => (el.textContent || '').includes('Объяснить цифры'));
    if (explainButton) {
      await act(async () => {
        explainButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 120));
      });
      check(
        'ИИ объясняет готовые цифры',
        text().includes('Тестовое объяснение готовых цифр'),
        text().slice(-260),
      );
    } else {
      check('есть кнопка объяснения ИИ', false);
    }

    const doseInput = container.querySelector('input[placeholder^="Доза"]');
    check('в добавках есть поле дозы', Boolean(doseInput));
    if (doseInput) {
      const setInput = (input, value) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, value);
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
      };
      await act(async () => {
        setInput(doseInput, '200');
      });
      const addSupplement = buttons().find((el) => (el.textContent || '').includes('Добавить добавку'));
      if (addSupplement) {
        await act(async () => {
          addSupplement.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 200));
        });
        check(
          'добавка выше UL показывает предупреждение',
          text().includes('выше верхнего предела') && text().includes('Витамин D'),
          text().slice(-320),
        );
        const removeSupplement = container.querySelector('[aria-label="Удалить добавку"]');
        check('добавку можно удалить', Boolean(removeSupplement));
        if (removeSupplement) {
          await act(async () => {
            removeSupplement.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
          });
          await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 160));
          });
          check('после удаления предупреждение исчезает', !text().includes('выше верхнего предела'));
        }
      } else {
        check('есть кнопка добавления добавки', false);
      }
    }
  }

  // 3a-2. Фото еды: окно с двумя режимами, закрытие и защита без фото.
  const foodPhotoOpen = container.querySelector('#nutrition-photo-open');
  check('в «Режиме» есть кнопка «Фото еды»', Boolean(foodPhotoOpen));
  if (foodPhotoOpen) {
    await act(async () => {
      foodPhotoOpen.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });

    const photoModal = container.querySelector('#food-photo-modal');
    const dishMode = container.querySelector('#food-photo-mode-dish');
    const labelMode = container.querySelector('#food-photo-mode-label');
    const photoParse = container.querySelector('#food-photo-parse');
    check(
      'окно фото еды открывается',
      Boolean(photoModal) && Boolean(dishMode) && Boolean(labelMode) && Boolean(photoParse),
      text().slice(-200),
    );
    check(
      'кнопка распознавания заблокирована без фото',
      Boolean(photoParse) && photoParse.disabled === true,
    );

    if (labelMode) {
      await act(async () => {
        labelMode.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 60));
      });
      check('режим упаковки объясняет, что снимать', text().includes('Таблица состава.'));
    }

    const photoClose = container.querySelector('#food-photo-close');
    check('у окна фото еды есть кнопка закрытия', Boolean(photoClose));
    if (photoClose) {
      await act(async () => {
        photoClose.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 60));
      });
      check('окно фото еды закрывается', !container.querySelector('#food-photo-modal'));
    }
  }

  // 3a-3. Текстовый ввод в «Режиме»: разбор и предпросмотр перед применением.
  const dailyTextOpen = container.querySelector('#nutrition-ai-open');
  check('в «Режиме» есть кнопка «Внести текстом»', Boolean(dailyTextOpen));
  if (dailyTextOpen) {
    await act(async () => {
      dailyTextOpen.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });

    const dailyInput = container.querySelector('#daily-text-entry-input');
    const dailyParse = container.querySelector('#daily-text-entry-parse');
    check(
      'окно текстового ввода открывается',
      Boolean(dailyInput) && Boolean(dailyParse),
      text().slice(-200),
    );

    if (dailyInput && dailyParse) {
      const textareaSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value',
      ).set;
      await act(async () => {
        textareaSetter.call(
          dailyInput,
          'Съел овсянку с бананом 250 г, выпил 2 л воды, спал 7,5 ч, прошёл 9500 шагов, вес 77 кг',
        );
        dailyInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      await act(async () => {
        dailyParse.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
      });

      check(
        'предпросмотр показывает новые продукты и источники',
        text().includes('Овсянка с бананом') &&
          text().includes('новый продукт · БЖУ оценены') &&
          text().includes('Сохранить «Овсянка с бананом»') &&
          text().includes('Вода, л') &&
          text().includes('Шаги') &&
          text().includes('Вес, кг'),
        text().slice(-400),
      );
      const saveLabel = [...container.querySelectorAll('label')].find((el) =>
        String(el.textContent || '').includes('Сохранить «Овсянка с бананом»'),
      );
      const saveCheckbox = saveLabel?.querySelector('input[type="checkbox"]');
      check(
        'галочка сохранения нового продукта снята по умолчанию',
        Boolean(saveCheckbox) && saveCheckbox.checked === false,
        String(saveCheckbox?.checked),
      );

      const dailyApply = container.querySelector('#daily-text-entry-apply');
      check('есть кнопка «Применить»', Boolean(dailyApply));
      if (dailyApply) {
        await act(async () => {
          dailyApply.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 120));
        });

        const appliedBanner = container.querySelector('#daily-text-applied');
        check(
          'после применения показан итог по разделам',
          Boolean(appliedBanner) &&
            String(appliedBanner.textContent || '').includes('вода 2 л') &&
            String(appliedBanner.textContent || '').includes('сон 7.5 ч') &&
            !String(appliedBanner.textContent || '').includes('новых продуктов'),
          String(appliedBanner?.textContent || text().slice(-200)),
        );
        check(
          'окно закрывается после применения',
          !container.querySelector('#daily-text-entry-input'),
        );

        await clickByText('Калории и БЖУ');
        check(
          'вода из текста попала в дневник',
          text().includes('2000 мл'),
          text().slice(-300),
        );
        await clickByText('Приемы пищи');
        check(
          'счётчик считает приёмы, а не продукты',
          text().includes('Приемы пищи (5)'),
          text().slice(-300),
        );
        check(
          'в разделе приёмов есть кнопка фото еды',
          Boolean(container.querySelector('#nutrition-photo-open-meals')),
        );
        check(
          'завтрак, обед, ужин и перекусы показаны отдельными карточками',
          text().includes('Завтрак') &&
            text().includes('3 продукта') &&
            text().includes('Обед') &&
            text().includes('Ужин') &&
            text().includes('2 продукта') &&
            text().includes('Яблоко') &&
            text().includes('Торт наполеон'),
          text().slice(-400),
        );

        const breakfastComposition = buttons().find((el) =>
          String(el.textContent || '').includes('Состав (3)'),
        );
        check('у завтрака раскрывается состав', Boolean(breakfastComposition));
        if (breakfastComposition) {
          await act(async () => {
            breakfastComposition.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
          });
          await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 80));
          });
          check(
            'в раскрытом завтраке видны продукты',
            text().includes('Овсянка с бананом') && text().includes('Молоко 2.5%'),
            text().slice(-400),
          );

          const removeOats = buttonByTitle('Удалить «Овсянка с бананом»');
          check('у продукта есть удаление', Boolean(removeOats));
          if (removeOats) {
            await act(async () => {
              removeOats.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
            });
            await act(async () => {
              await new Promise((resolve) => setTimeout(resolve, 80));
            });
            check(
              'удаление продукта не удаляет весь приём',
              !text().includes('Овсянка с бананом') && text().includes('Приемы пищи (5)'),
              text().slice(-300),
            );
          }
        }

        const removeBreakfast = buttonByTitle('Удалить весь приём «Завтрак»');
        check('у приёма есть удаление целиком', Boolean(removeBreakfast));
        if (removeBreakfast) {
          await act(async () => {
            removeBreakfast.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
          });
          await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 80));
          });
          check(
            'удаление всего приёма убирает карточку завтрака',
            text().includes('Приемы пищи (4)') && !text().includes('Завтрак'),
            text().slice(-300),
          );
        }
      }
    }
  }
}

await clickNav('Профиль');
await openProfileSettings();
const advancedToggle = container.querySelector('#advanced-mode-toggle');
check('в профиле есть переключатель расширенного режима', Boolean(advancedToggle));
check('в базовом режиме описано, что остаётся', text().includes('Что остаётся в базовом режиме'));
if (advancedToggle) {
  await act(async () => {
    advancedToggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  const featureToggles = ['marathons', 'battles', 'discipline', 'ranks', 'lab', 'periodization'];
  check(
    'расширенный режим показывает все тумблеры разделов',
    featureToggles.every((key) => Boolean(container.querySelector(`#feature-toggle-${key}`))) &&
      !container.querySelector('#feature-toggle-knowledge'),
  );
  check(
    'каждый тумблер объясняет, что включает',
    text().includes('Серии дней с шагами') &&
      text().includes('Дуэли 1 на 1') &&
      text().includes('Нормативы по пауэрлифтингу') &&
      text().includes('Личные эксперименты') &&
      text().includes('Блоки роста мышц'),
    text().slice(-400),
  );
  check(
    'после включения расширенного режима вкладки пока не добавились',
    navLabels().length === BASIC_TABS.length,
    JSON.stringify(navLabels()),
  );

  const battlesToggle = container.querySelector('#feature-toggle-battles');
  if (battlesToggle) {
    await act(async () => {
      battlesToggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    await openMore();
    check(
      'включение заруб добавляет раздел в «Ещё»',
      Boolean(moreEntry('Зарубы')),
      text().slice(-200),
    );
    const battlesOpened = await clickMoreEntry('Зарубы');
    if (battlesOpened) {
      check('раздел «Зарубы» открывается', !renderError && text().length > 0);
      check(
        'на вкладке видны зарубы с сервера',
        text().includes('Заруба из облака') || text().includes('Боб'),
        text().slice(0, 140),
      );
    }
  }
}

// Возвращаемся в профиль: настройки напоминаний и резервная копия
await clickNav('Профиль');
await openProfileSettings();

// 4a-2. Много дополнительных разделов: нижняя панель не разрастается
const enableAll = buttons().find((el) => (el.textContent || '').trim() === 'Включить всё');
check('в профиле есть кнопка включить все разделы', Boolean(enableAll));
if (enableAll) {
  await act(async () => {
    enableAll.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
  });
  check(
    'при многих разделах внизу стабильные пять кнопок',
    navLabels().length === 5 && navLabels().some((label) => label.includes('Ещё')),
    JSON.stringify(navLabels()),
  );
  check(
    'дополнительные разделы убраны в «Ещё»',
    !['Зарубы', 'Дисциплина', 'Разряды', 'Лаборатория', 'Циклы'].some((label) =>
      navLabels().some((item) => item.includes(label)),
    ),
    JSON.stringify(navLabels()),
  );
  const moreButton = navButton('Ещё');
  if (moreButton) {
    await act(async () => {
      moreButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    check(
      'меню «Ещё» показывает все включённые разделы',
      ['Зарубы', 'Дисциплина', 'Разряды', 'Лаборатория', 'Циклы'].every((label) => text().includes(label)),
      text().slice(-260),
    );
    const closeMore = container.querySelector('[role="dialog"] [aria-label="Закрыть"]');
    if (closeMore) {
      await act(async () => {
        closeMore.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 80));
      });
      check('меню «Ещё» закрывается', !text().includes('Ещё разделы'));
    }
  }
}

// 4a-3. Раздел «Тело» удалён: в «Ещё» его нет, а его функции живут в профиле, тренировках и прогрессе
const moreForBody = navButton('Ещё');
if (moreForBody) {
  await act(async () => {
    moreForBody.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  const bodyEntry = [...container.querySelectorAll('[role="dialog"] button')].find((el) =>
    (el.textContent || '').trim().startsWith('Тело'),
  );
  check('в меню «Ещё» больше нет раздела «Тело»', !bodyEntry, text().slice(-220));
  check('нет экрана «Тело и биомеханика»', !text().includes('Тело и биомеханика') && !renderError);
  const closeMoreBody = container.querySelector('[role="dialog"] [aria-label="Закрыть"]');
  if (closeMoreBody) {
    await act(async () => {
      closeMoreBody.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
  }
}

// 4a-4. Заметки переехали в «Профиль → Заметки»: поиск, редактор и батч-проверка ИИ
await clickNav('Профиль');
const notesTabOpened = await clickProfileTab('notes');
check(
  'в профиле открывается вкладка «Заметки»',
  notesTabOpened &&
    !renderError &&
    text().includes('Личные шпаргалки с источниками, проверкой ИИ и напоминаниями') &&
    Boolean(container.querySelector('input[placeholder*="Поиск по заметкам"]')),
  text().slice(0, 200),
);
check(
  'в заметках есть батч-проверка ИИ: изменённые, все, выбранные',
  Boolean(container.querySelector('#knowledge-batch-panel')) &&
    Boolean(container.querySelector('#knowledge-verify-changed')) &&
    Boolean(container.querySelector('#knowledge-verify-all')) &&
    Boolean(container.querySelector('#knowledge-verify-selected')) &&
    text().includes('Проверка заметок ИИ'),
  text().slice(0, 280),
);
check(
  'пустые заметки предлагают стартовые примеры',
  text().includes('Пока нет заметок') && text().includes('Начать с примера'),
  text().slice(-260),
);
const newNoteButton = buttons().find((el) => (el.textContent || '').trim() === 'Заметка');
check('в заметках можно создать заметку', Boolean(newNoteButton));
if (newNoteButton) {
  await act(async () => {
    newNoteButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 140));
  });
  const dialogTabs = [...container.querySelectorAll('[role="dialog"] button')].map((el) =>
    (el.textContent || '').trim(),
  );
  check(
    'редактор заметки открывается с текстом, привязкой и проверкой ИИ',
    text().includes('Новая заметка') &&
      text().includes('Текст заметки') &&
      dialogTabs.includes('Текст') &&
      dialogTabs.includes('Привязка') &&
      dialogTabs.includes('Проверка ИИ'),
    JSON.stringify(dialogTabs.slice(0, 12)),
  );
  check(
    'в редакторе заметки нет вкладки источников',
    dialogTabs.every((label) => label !== 'Источники'),
  );
  const cancelNote = buttons().find((el) => (el.textContent || '').trim() === 'Отмена');
  if (cancelNote) {
    await act(async () => {
      cancelNote.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
  }
}
const starterButton = buttons().find((el) =>
  (el.textContent || '').includes('Сауна после лёгкой тренировки'),
);
check('пример заметки можно открыть', Boolean(starterButton));
if (starterButton) {
  await act(async () => {
    starterButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 160));
  });
  const starterTextarea = container.querySelector('[role="dialog"] textarea');
  check(
    'пример открывается в редакторе с заполненным текстом',
    text().includes('Новая заметка') &&
      Boolean(starterTextarea) &&
      String(starterTextarea?.value || '').includes('сауну'),
    text().slice(-240),
  );
  const saveNoteButton = [...container.querySelectorAll('[role="dialog"] button')].find(
    (el) => (el.textContent || '').trim() === 'Сохранить',
  );
  check('заметку-пример можно сохранить', Boolean(saveNoteButton));
  if (saveNoteButton) {
    await act(async () => {
      saveNoteButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 220));
    });
  }
}
check(
  'сохранённая заметка появилась в списке с чекбоксом выбора',
  text().includes('Сауна после лёгкой тренировки') &&
    Boolean(container.querySelector('input[type="checkbox"][aria-label*="Выбрать заметку"]')),
  text().slice(-260),
);
const verifyAllButton = container.querySelector('#knowledge-verify-all');
check(
  'кнопка «Все» доступна, когда есть заметки',
  Boolean(verifyAllButton) && verifyAllButton.disabled === false,
  verifyAllButton ? String(verifyAllButton.disabled) : 'нет кнопки',
);
if (verifyAllButton && verifyAllButton.disabled === false) {
  await act(async () => {
    verifyAllButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
  const batchRequest = requests.find(
    (r) => r.url === '/api/knowledge/verify-batch' && r.method === 'POST',
  );
  check(
    'батч-проверка отправляет заметки на /api/knowledge/verify-batch',
    Boolean(batchRequest) &&
      String(batchRequest.body || '').includes('Сауна после лёгкой тренировки'),
    batchRequest ? String(batchRequest.body).slice(0, 220) : 'нет запроса',
  );
  check(
    'батч-проверка показывает итог и отметку «проверено»',
    text().includes('Проверено 1 из 1.') && text().includes('проверено'),
    text().slice(-300),
  );

  const noteCardButton = buttons().find((el) =>
    (el.textContent || '').includes('Сауна после лёгкой тренировки'),
  );
  if (noteCardButton) {
    await act(async () => {
      noteCardButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 160));
    });
    const reviewTab = [...container.querySelectorAll('[role="dialog"] button')].find(
      (el) => (el.textContent || '').trim() === 'Проверка ИИ',
    );
    check('у проверенной заметки открывается вкладка «Проверка ИИ»', Boolean(reviewTab));
    if (reviewTab) {
      await act(async () => {
        reviewTab.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 120));
      });
      const dialog = container.querySelector('[role="dialog"]');
      const dialogHtml = dialog ? dialog.innerHTML : '';
      const dialogText = dialog ? dialog.textContent || '' : '';
      check(
        'в разборе ИИ подтверждённый источник кликабелен с бейджем PubMed',
        dialogText.includes('Дом-проверка: формулировки корректны.') &&
          dialogText.includes('PubMed: баня и восстановление') &&
          dialogText.includes('PubMed') &&
          dialogHtml.includes('href="https://pubmed.ncbi.nlm.nih.gov/12345678/"'),
        dialogText.slice(0, 260),
      );
      check(
        'неподтверждённый источник помечен и не является ссылкой',
        dialogText.includes('не подтверждён') && !dialogHtml.includes('https://example.com/fake'),
        dialogText.slice(0, 380),
      );
      check(
        'непроверенный источник помечен «не проверен»',
        dialogText.includes('не проверен') && !dialogHtml.includes('https://example.com/unchecked'),
      );
    }
    const closeReview = container.querySelector('[role="dialog"] [aria-label="Закрыть"]');
    if (closeReview) {
      await act(async () => {
        closeReview.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
    }
  }
}

// 4a-5. Замеры тела переехали в «Профиль» → «Тело»
const bodyTabClicked = await clickProfileTab('inbody');
check('в профиле открывается вкладка «Тело»', bodyTabClicked);
if (bodyTabClicked) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 160));
  });
  check(
    'во вкладке «Состав тела» есть блок замеров',
    Boolean(container.querySelector('#profile-body-measurements')) &&
      text().includes('Замеры тела') &&
      text().includes('Начните с первого замера'),
    text().slice(-240),
  );
  const addMeasurement = container.querySelector('#body-add-measurement');
  check('новый замер открывается из «Состава тела»', Boolean(addMeasurement));
  if (addMeasurement) {
    await act(async () => {
      addMeasurement.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    check('форма замера открывается', Boolean(container.querySelector('#body-measurement-form')));
    const weightInput = container.querySelector('#body-measurement-weight');
    const waistInput = container.querySelector('#body-measurement-waistCm');
    check('в форме есть вес и обхваты', Boolean(weightInput) && Boolean(waistInput));
    if (weightInput && waistInput) {
      const setValue = (input, value) => {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          'value',
        ).set;
        setter.call(input, value);
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
      };
      await act(async () => {
        setValue(weightInput, '77');
        setValue(waistInput, '82');
      });
      const saveMeasurement = container.querySelector('#body-measurement-save');
      check('замер можно сохранить', Boolean(saveMeasurement));
      if (saveMeasurement) {
        await act(async () => {
          saveMeasurement.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 1700));
        });
        check('замер появился в истории', text().includes('Все замеры') && text().includes('82'), text().slice(0, 200));
        check(
          'замер уходит в облако вместе с профилем',
          requests.some(
            (r) => r.url === '/api/db/sync' && String(r.body || '').includes('bodyProfile'),
          ),
        );
      }
    }
  }
}

// 4a-6. Библиотека упражнений переехала в «Тренировки»
await clickNav('Тренировки');
const libraryBtn = container.querySelector('#workouts-exercise-library');
check('в «Тренировках» есть карточка библиотеки упражнений', Boolean(libraryBtn) && !renderError);
if (libraryBtn) {
  await act(async () => {
    libraryBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 320));
  });
  check(
    'карточка открывает библиотеку упражнений с поиском',
    Boolean(container.querySelector('#body-exercise-search')) &&
      Boolean(container.querySelector('#tour-body-exercises')) &&
      text().includes('Библиотека упражнений'),
    text().slice(-220),
  );
  check(
    'в библиотеке много упражнений',
    container.querySelectorAll('[id^="body-library-"]').length >= 24,
    String(container.querySelectorAll('[id^="body-library-"]').length),
  );
  const search = container.querySelector('#body-exercise-search');
  if (search) {
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    await act(async () => {
      setter?.call(search, 'румын');
      search.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 160));
    });
    check(
      'поиск находит румынскую тягу',
      Boolean(container.querySelector('#body-library-rdl')) && text().includes('Румынская тяга'),
    );
    const rdlCard = container.querySelector('#body-library-rdl');
    if (rdlCard) {
      await act(async () => {
        rdlCard.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 200));
      });
      const techniqueText = text();
      check(
        'карточка открывает разбор техники',
        Boolean(container.querySelector('#tour-body-technique')) &&
          techniqueText.includes('Румынская тяга') &&
          techniqueText.includes('Как выполнять'),
        techniqueText.slice(-260),
      );
      check(
        'мышцы описаны честными тегами без процентов',
        techniqueText.includes('Основные') &&
          techniqueText.includes('Вспомогательные') &&
          techniqueText.includes('Стабилизаторы') &&
          techniqueText.includes('не проценты активации') &&
          !techniqueText.includes('Карта работы'),
      );
      check(
        'манекен, стойки и момент удалены из техники',
        !container.querySelector('svg[role="img"][aria-label*="Анатомическая модель"]') &&
          !container.querySelector('[data-stance]') &&
          !techniqueText.includes('Анатомическая модель') &&
          !techniqueText.includes('Плечо момента') &&
          !techniqueText.includes('Н·м'),
      );
      check(
        'в технике есть риски, FAQ и источники',
        techniqueText.includes('Риски и что с ними делать') &&
          techniqueText.includes('Что снижает риск') &&
          techniqueText.includes('Вопросы по упражнению') &&
          techniqueText.includes('Источники'),
      );
      check(
        'в технике есть калькулятор 1ПМ',
        Boolean(container.querySelector('#one-rm-calculator')) &&
          Boolean(container.querySelector('#one-rm-weight')) &&
          Boolean(container.querySelector('#one-rm-reps')) &&
          Boolean(container.querySelector('#one-rm-result')),
      );
      const rmWeight = container.querySelector('#one-rm-weight');
      const rmResult = container.querySelector('#one-rm-result');
      if (rmWeight && rmResult) {
        const before = rmResult.textContent || '';
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          'value',
        )?.set;
        await act(async () => {
          setter?.call(rmWeight, '150');
          rmWeight.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 100));
        });
        const after = container.querySelector('#one-rm-result')?.textContent || '';
        check('калькулятор 1ПМ пересчитывает результат', after !== before && after.includes('кг'), `${before} -> ${after}`);
      }
      const addOneRm = buttons().find((el) =>
        (el.textContent || '').includes('Добавить 1ПМ в прогресс'),
      );
      check('в технике есть кнопка «Добавить 1ПМ в прогресс»', Boolean(addOneRm));
      if (addOneRm) {
        await act(async () => {
          addOneRm.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 240));
        });
        const history = String(window.localStorage.getItem('getfit_history') || '');
        check(
          '1ПМ из библиотеки попадает в историю прогресса',
          history.includes('Внесено из библиотеки упражнений') && history.includes('Румынская тяга'),
          history.slice(-240),
        );
      }
      const backToLibrary = buttons().find((el) => (el.textContent || '').trim() === 'К библиотеке');
      check('из техники можно вернуться к библиотеке', Boolean(backToLibrary));
      if (backToLibrary) {
        await act(async () => {
          backToLibrary.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 160));
        });
        check(
          'возврат к списку библиотеки работает',
          !container.querySelector('#tour-body-technique') &&
            Boolean(container.querySelector('#body-exercise-search')),
        );
      }
      const closeLibrary = container.querySelector('[aria-label="Закрыть библиотеку упражнений"]');
      if (closeLibrary) {
        await act(async () => {
          closeLibrary.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 160));
        });
        check('библиотека упражнений закрывается', !container.querySelector('#body-exercise-search'));
      }
    }
  }
}

// 4a-7. Анализ замеров переехал в «Прогресс» → «Своё тело» → «Замеры»
const workoutProgressTab = container.querySelector('#tour-workout-progress-tab');
check('в «Тренировках» есть под-вкладка «Прогресс»', Boolean(workoutProgressTab));
if (workoutProgressTab) {
  await act(async () => {
    workoutProgressTab.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
  const bodyModeButton = container.querySelector('#progress-mode-body');
  if (bodyModeButton) {
    await act(async () => {
      bodyModeButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
  }
  const measurementsGroup = container.querySelector('#progress-body-group-measurements');
  check('в «Прогрессе» есть группа «Замеры»', Boolean(measurementsGroup));
  if (measurementsGroup) {
    await act(async () => {
      measurementsGroup.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 160));
    });
    const analysisText = text();
    check(
      'в «Замерах» прогресса показывается анализ замеров',
      ['Объём по группам', 'Рост замеров и нагрузка', 'Сильные стороны и пропорции', 'Симметрия сторон', 'Что сделать дальше'].every(
        (label) => analysisText.includes(label),
      ),
      analysisText.slice(-260),
    );
    check(
      'в анализе замеров нет манекена и Н·м',
      !container.querySelector('svg[role="img"][aria-label*="Анатомическая модель"]') &&
        !analysisText.includes('Анатомическая модель') &&
        !analysisText.includes('Плечо момента') &&
        !analysisText.includes('Н·м'),
    );
  }
}

// 4a-8. Лаборатория: гид, подсказки «?» в мастере и рекомендации по срокам
const labSectionOpened = await clickMoreEntry('Лаборатория');
if (labSectionOpened) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 160));
  });
  check(
    'лаборатория открывается после включения раздела',
    !renderError &&
      Boolean(container.querySelector('#tour-lab-tab-guide')) &&
      Boolean(container.querySelector('[data-lab-guide-card]')),
    text().slice(0, 180),
  );

  const guideTab = container.querySelector('#tour-lab-tab-guide');
  if (guideTab) {
    await act(async () => {
      guideTab.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 140));
    });
    const guidePanel = container.querySelector('[data-lab-guide]');
    check(
      'вкладка «Гид» показывает шаги, дизайны, сроки и креатин',
      Boolean(guidePanel) &&
        Boolean(container.querySelector('[data-guide-design="ab"]')) &&
        Boolean(container.querySelector('[data-guide-duration-row="creatine"]')) &&
        text().includes('загрузка + насыщение') &&
        text().includes('не медицинская рекомендация'),
      text().slice(0, 220),
    );

    const newFromGuide = container.querySelector('[data-guide-new-experiment]');
    check('из гида можно открыть мастер нового исследования', Boolean(newFromGuide));
    if (newFromGuide) {
      await act(async () => {
        newFromGuide.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 160));
      });
      const titleHelp = container.querySelector('[data-field-help="title"]');
      check(
        'в мастере у поля названия есть кнопка-подсказка «?»',
        Boolean(container.querySelector('[role="dialog"]')) && Boolean(titleHelp),
      );
      if (titleHelp) {
        await act(async () => {
          titleHelp.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 80));
        });
        const panel = container.querySelector('[data-field-help-panel="title"]');
        check(
          'клик по «?» раскрывает понятный текст подсказки',
          Boolean(panel) &&
            titleHelp.getAttribute('aria-expanded') === 'true' &&
            String(panel?.textContent || '').includes('Название исследования'),
          String(panel?.textContent || '').slice(0, 180),
        );

        await act(async () => {
          titleHelp.dispatchEvent(
            new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
          );
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 60));
        });
        check(
          'Esc закрывает подсказку поля',
          !container.querySelector('[data-field-help-panel="title"]') &&
            titleHelp.getAttribute('aria-expanded') === 'false',
        );

        await act(async () => {
          titleHelp.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 60));
        });
        await act(async () => {
          titleHelp.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 60));
        });
        check(
          'повторный клик по «?» закрывает подсказку',
          !container.querySelector('[data-field-help-panel="title"]') &&
            titleHelp.getAttribute('aria-expanded') === 'false',
        );

        await act(async () => {
          titleHelp.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 60));
        });
        const hideButton = [...container.querySelectorAll('[data-field-help-panel="title"] button')].find(
          (el) => (el.textContent || '').includes('Понятно, скрыть'),
        );
        if (hideButton) {
          await act(async () => {
            hideButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
          });
          await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 60));
          });
        }
        check(
          'кнопка «Понятно, скрыть» закрывает подсказку',
          Boolean(hideButton) && !container.querySelector('[data-field-help-panel="title"]'),
        );
      }

      const creatineTemplateButton = buttons().find((el) =>
        (el.textContent || '').includes('Креатин 5 г → объём тренировок'),
      );
      check('в мастере есть шаблон креатина', Boolean(creatineTemplateButton));
      if (creatineTemplateButton) {
        await act(async () => {
          creatineTemplateButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 100));
        });
        const recommendation = container.querySelector('[data-protocol-recommendation="creatine"]');
        const durationInput = container.querySelector('#lab-wizard-duration');
        const baselineInput = container.querySelector('#lab-wizard-baseline');
        check(
          'шаблон креатина показывает рекомендацию 42 дня и базу 7 дней',
          Boolean(recommendation) &&
            String(durationInput?.value || '') === '42' &&
            String(baselineInput?.value || '') === '7' &&
            String(recommendation?.textContent || '').includes('42–56 дн.'),
          String(recommendation?.textContent || '').slice(0, 180),
        );

        const whyToggle = container.querySelector('[data-protocol-why-toggle]');
        if (whyToggle) {
          await act(async () => {
            whyToggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
          });
          await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 60));
          });
        }
        check(
          'кнопка «Почему столько?» объясняет загрузку и насыщение',
          Boolean(whyToggle) &&
            String(container.querySelector('[data-protocol-why]')?.textContent || '').includes(
              'загрузка занимает 5–7 дней',
            ),
        );

        if (durationInput) {
          const setInputValue = (input, value) => {
            const setter = Object.getOwnPropertyDescriptor(
              window.HTMLInputElement.prototype,
              'value',
            )?.set;
            setter?.call(input, value);
            input.dispatchEvent(new window.Event('input', { bubbles: true }));
          };
          await act(async () => {
            setInputValue(durationInput, '21');
          });
          await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 80));
          });
          check(
            'короткий срок креатина подсвечивается мягким предупреждением',
            Boolean(container.querySelector('[data-protocol-warning="duration_short"]')) &&
              text().includes('загрузки и 3–4 недели насыщения'),
          );

          const applyButton = container.querySelector('[data-apply-recommendation]');
          check('в рекомендации есть кнопка «Поставить рекомендованные»', Boolean(applyButton));
          if (applyButton) {
            await act(async () => {
              applyButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
            });
            await act(async () => {
              await new Promise((resolve) => setTimeout(resolve, 80));
            });
            check(
              'кнопка возвращает рекомендованные 42 дня и 7 дней базы и снимает предупреждение',
              String(container.querySelector('#lab-wizard-duration')?.value || '') === '42' &&
                String(container.querySelector('#lab-wizard-baseline')?.value || '') === '7' &&
                !container.querySelector('[data-protocol-warning="duration_short"]'),
            );
          }
        }
      }

      const closeWizard = container.querySelector('[role="dialog"] [aria-label="Закрыть"]');
      if (closeWizard) {
        await act(async () => {
          closeWizard.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 100));
        });
      }
    }
  }
}

// Возвращаемся в профиль для проверок напоминаний и резервной копии.
await clickNav('Профиль');
await openProfileSettings();

// 4b. Напоминания: переключатель и проверка доставки
if (!container.querySelector('#notifications-toggle')) {
  await clickNav('Профиль');
  await openProfileSettings();
}
const toggle = container.querySelector('#notifications-toggle');
check('в профиле есть переключатель напоминаний', Boolean(toggle));
if (toggle) {
  await act(async () => {
    toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  check('переключатель отключает напоминания', text().includes('Отключены'), text().slice(-160));
  await act(async () => {
    toggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  check('переключатель включает напоминания обратно', text().includes('Тренировка вечером'), text().slice(-160));
}

const testButton = container.querySelector('#notifications-test');
check('кнопка проверки уведомлений доступна', Boolean(testButton) && testButton.disabled === false);
if (testButton) {
  await act(async () => {
    testButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
  });
  check('запрос проверки уведомлений ушёл на сервер', requests.some((r) => r.url === '/api/notifications/test' && r.method === 'POST'));
  check('пользователю показан успешный результат', text().includes('Отправлено'), text().slice(-160));
}

// 4c. Резервная копия: экспорт в буфер и восстановление
const exportButton = container.querySelector('#backup-export');
check('в профиле есть кнопка создания копии', Boolean(exportButton));
if (exportButton) {
  await act(async () => {
    exportButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
  });
  check('копия попала в буфер обмена', clipboardText.includes('GetFit') && clipboardText.includes('workoutPlans'), clipboardText.slice(0, 60));
  check('в копии есть состояние пользователя', clipboardText.includes('@fromcloud'));
  check('пользователю сообщили об успехе', text().includes('буфер'));
}

const importToggle = container.querySelector('#backup-import-toggle');
check('есть кнопка восстановления', Boolean(importToggle));
if (importToggle) {
  await act(async () => {
    importToggle.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  const area = container.querySelector('#backup-import-text');
  check('открылось поле для вставки копии', Boolean(area));
  if (area) {
    const restored = JSON.stringify({
      app: 'GetFit',
      version: 1,
      data: { user: { name: 'ИзКопии', telegramUsername: '@restored' }, workoutPlans: [{ id: 'p9', title: 'Восстановленный план', scheduledDay: 'Среда', exercises: [] }] },
    });
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    await act(async () => {
      setter.call(area, restored);
      area.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    const applyButton = container.querySelector('#backup-import-apply');
    check('кнопка применения доступна после вставки', Boolean(applyButton) && applyButton.disabled === false);
    if (applyButton) {
      await act(async () => {
        applyButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 120));
      });
      check('данные восстановлены из копии', text().includes('ИзКопии') && text().includes('@restored'), text().slice(0, 120));
      check('показано подтверждение восстановления', text().includes('восстановлены'));
    }
  }
}

// 4d. Шаблоны: библиотека и общая витрина
const backToWorkouts = await clickNav('Тренировки');
check('возврат на «Тренировки» работает', backToWorkouts && !renderError);

const savedTemplatesBtn = container.querySelector('#tour-saved-templates-btn');
check('в тренировках есть кнопка «Мои шаблоны»', Boolean(savedTemplatesBtn));
if (savedTemplatesBtn) {
  await act(async () => {
    savedTemplatesBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
  check(
    'библиотека шаблонов запросила свои шаблоны',
    requests.some((r) => r.url === '/api/templates/mine'),
    JSON.stringify(requests.map((r) => r.url).slice(-8)),
  );
  check('в библиотеке есть вкладка «Общие шаблоны»', text().includes('Общие шаблоны'), text().slice(-200));

  const communityTab = buttons().find((el) => (el.textContent || '').includes('Общие шаблоны'));
  if (communityTab) {
    await act(async () => {
      communityTab.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    check(
      'общая библиотека запрошена с сервера',
      requests.some((r) => r.url === '/api/templates/public'),
      JSON.stringify(requests.map((r) => r.url).slice(-8)),
    );
    check('есть импорт по коду или ссылке', text().includes('Забрать по коду или ссылке'));
  }

  const closeTemplates = buttons().find((el) => (el.textContent || '').trim() === 'Закрыть');
  if (closeTemplates) {
    await act(async () => {
      closeTemplates.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
  }
  check('библиотека шаблонов закрывается', !text().includes('GetFit Workout Templates Engine'));
}

// 5. Состояние после переключений и модалок не потерялось
// Импорт заменил имя на «ИзКопии», но не затёр остальные поля из облака
check(
  'восстановленные данные и данные из облака сосуществуют',
  text().includes('ИзКопии') && text().includes('@restored') && text().includes('77'),
  text().slice(0, 140),
);

if (reactRoot) {
  await act(async () => {
    reactRoot.unmount();
  });
}

/* ---------------- Сценарий 2: приглашение в зарубу по deep-link ---------------- */
const INVITE_CODE = 'ABC123XY';
window.history.replaceState({}, '', `/?startapp=${INVITE_CODE}`);
container.innerHTML = '';
requests.length = 0;
// Сервер после принятия приглашения отдаёт зарубу в списке — как в реальности
let joined = false;
const JOINED_BATTLE = {
  id: 'joined-battle', title: 'Заруба по приглашению', friendName: 'Аня', friendTelegram: '@anya', avatarBg: '',
  challengeType: 'steps', duration: '1 неделя', startDate: '2026-03-01', endDate: '2026-03-08',
  userProgress: 0, friendProgress: 0, targetGoal: 50, unit: 'км',
  wagerTerms: { condition: 'кто больше', penaltyLoser: 'кофе', rewardWinner: '+250' },
  status: 'active', mySide: 'opponent',
};

globalThis.fetch = async (url, init = {}) => {
  const target = String(url);
  requests.push({ url: target, method: init.method || 'GET', body: init.body });
  if (target === '/api/auth/telegram') return json({ valid: true, userId: 'tg:777', token: 'dom-token-2', devMode: false });
  if (target === '/api/me') return json({ userId: 'tg:777', storage: 'postgres' });
  if (target === '/api/db/sync' && (init.method || 'GET') === 'GET') return json({ found: false });
  if (target === '/api/db/sync') return json({ success: true, lastSyncedAt: new Date().toISOString() });
  if (target === '/api/battles/join') {
    joined = true;
    return json({ success: true, battle: JOINED_BATTLE });
  }
  if (target === '/api/battles') return json({ battles: joined ? [JOINED_BATTLE] : [] });
  return json({});
};
window.fetch = globalThis.fetch;

let inviteError = null;
try {
  await act(async () => {
    reactRoot = createRoot(container);
    reactRoot.render(React.createElement(AppComponent));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
} catch (err) {
  inviteError = err;
}

const joinCall = requests.find((r) => r.url === '/api/battles/join');
check('сценарий приглашения: приложение монтируется', !inviteError, inviteError ? inviteError.message : '');
check('приглашение принято автоматически (POST /api/battles/join)', Boolean(joinCall), JSON.stringify(requests.map((r) => r.url)));
check('в запрос ушёл код из ссылки', String(joinCall?.body || '').includes(INVITE_CODE), String(joinCall?.body));
check('показано уведомление о принятой зарубе', text().includes('принял зарубу'), text().slice(0, 120));
await clickMoreEntry('Зарубы');
check('принятая заруба видна в списке (её не перетёр устаревший список)', text().includes('Аня') && text().includes('Заруба по приглашению'), text().slice(0, 160));
check('повторный запрос приглашения не уходит', requests.filter((r) => r.url === '/api/battles/join').length === 1);

if (reactRoot) {
  await act(async () => {
    reactRoot.unmount();
  });
}

/* ---------------- Сценарий 3: договор дисциплины по deep-link ---------------- */
const CONTRACT_CODE = 'DCTEST01';
const CONTRACT_TEXT = 'Я обязуюсь тренироваться 4 раза в неделю и спать не меньше 7 часов.';
window.history.replaceState({}, '', `/?startapp=dc_${CONTRACT_CODE}`);
container.innerHTML = '';
requests.length = 0;
let contractAccepted = false;
const pendingContract = {
  id: 'contract_dom',
  inviteCode: CONTRACT_CODE,
  inviteLink: `https://t.me/get_fitbot?start=dc_${CONTRACT_CODE}`,
  status: 'pending',
  mySide: 'friend',
  isOwner: false,
  canAccept: true,
  canDecline: true,
  ownerName: 'Алиса',
  friendName: '',
  text: CONTRACT_TEXT,
  ownerAcceptedAt: '2026-03-01T10:00:00.000Z',
  friendAcceptedAt: null,
  createdAt: '2026-03-01T10:00:00.000Z',
  updatedAt: '2026-03-01T10:00:00.000Z',
};
const activeContract = {
  ...pendingContract,
  status: 'active',
  canAccept: false,
  canDecline: false,
  friendAcceptedAt: '2026-03-02T10:00:00.000Z',
};

globalThis.fetch = async (url, init = {}) => {
  const target = String(url);
  requests.push({ url: target, method: init.method || 'GET', body: init.body });
  if (target === '/api/auth/telegram') return json({ valid: true, userId: 'tg:888', token: 'dom-token-3', devMode: false });
  if (target === '/api/me') return json({ userId: 'tg:888', storage: 'file' });
  if (target === '/api/db/sync' && (init.method || 'GET') === 'GET') return json({ found: false });
  if (target === '/api/db/sync') return json({ success: true, lastSyncedAt: new Date().toISOString() });
  if (target === `/api/discipline/contracts/invite/${CONTRACT_CODE}`) {
    return json({ contract: contractAccepted ? activeContract : pendingContract });
  }
  if (target === '/api/discipline/contracts/join') {
    contractAccepted = true;
    return json({ success: true, contract: activeContract });
  }
  if (target === '/api/discipline/contracts/decline') {
    return json({ success: true, contract: { ...pendingContract, status: 'declined', canAccept: false, canDecline: false } });
  }
  if (target === '/api/discipline/contracts') {
    return json({ contracts: contractAccepted ? [activeContract] : [] });
  }
  if (target === '/api/battles') return json({ battles: [] });
  if (target === '/api/notifications/test') return json({ delivered: true });
  return json({});
};
window.fetch = globalThis.fetch;

// canvas-confetti не должен падать в jsdom без настоящего canvas
const originalGetContext = window.HTMLCanvasElement.prototype.getContext;
window.HTMLCanvasElement.prototype.getContext = function getContextStub() {
  return new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === 'createRadialGradient') return () => ({ addColorStop: () => undefined });
        if (prop === 'canvas') return this;
        return () => undefined;
      },
      set: () => true,
    },
  );
};

let contractRenderError = null;
try {
  await act(async () => {
    reactRoot = createRoot(container);
    reactRoot.render(React.createElement(AppComponent));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
} catch (err) {
  contractRenderError = err;
}

check('договор: приложение открывается по dc_-ссылке', !contractRenderError, contractRenderError ? contractRenderError.message : '');
check(
  'договор: раздел дисциплины открыт, условия показаны',
  text().includes('Тебе предлагают договор') && text().includes(CONTRACT_TEXT.slice(0, 24)),
  text().slice(-260),
);
check(
  'договор: друг НЕ подтверждается автоматически',
  !requests.some((request) => request.url === '/api/discipline/contracts/join'),
  JSON.stringify(requests.map((request) => request.url)),
);
const confirmContractButton = buttons().find((el) => (el.textContent || '').includes('Подтвердить'));
check('договор: есть кнопка «Подтвердить»', Boolean(confirmContractButton), JSON.stringify(labels()));
if (confirmContractButton) {
  await act(async () => {
    confirmContractButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
}
const joinContractCall = requests.find((request) => request.url === '/api/discipline/contracts/join');
check(
  'договор: подтверждение уходит на сервер с кодом из ссылки',
  Boolean(joinContractCall) && String(joinContractCall.body || '').includes(CONTRACT_CODE),
  String(joinContractCall?.body),
);
check(
  'договор: после подтверждения показан активный статус',
  text().includes('Договор активен'),
  text().slice(-260),
);

// Циклы: локальное сохранение должно попасть в облачный sync-blob.
const cycles = require_(path.join(outDir, 'lib', 'cycleTemplates.js'));
const smokeCycle = cycles.parseCustomCycle(
  'Смоук-цикл',
  'strength',
  'intermediate',
  'Тест',
  'Неделя 1 | День 1 | Присед 5x5 70%',
);
await act(async () => {
  cycles.saveCustomCycles([smokeCycle]);
  cycles.saveActiveCycle({
    templateId: smokeCycle.id,
    startDate: '2026-01-05',
    weekIndex: 0,
    maxes: { squat: 100 },
    completed: {},
  });
});
// Debounced-синхронизация ждёт 1,5 с. Ждём появления циклов в теле запроса
// короткими шагами act: так эффект успевает запустить таймер, а таймер — сработать.
let cycleSyncBody = '';
const cycleSyncDeadline = Date.now() + 7000;
while (Date.now() < cycleSyncDeadline) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  const body = String(
    [...requests].reverse().find((request) => request.url === '/api/db/sync' && request.method === 'POST')?.body || '',
  );
  if (body.includes('Смоук-цикл')) {
    cycleSyncBody = body;
    break;
  }
}
if (!cycleSyncBody) {
  cycleSyncBody = String(
    [...requests].reverse().find((request) => request.url === '/api/db/sync' && request.method === 'POST')?.body || '',
  );
}
check(
  'циклы: сохраняются в localStorage',
  String(window.localStorage.getItem('getfit_custom_cycles') || '').includes('Смоук-цикл'),
);
check(
  'циклы: попадают в облачный sync-blob',
  cycleSyncBody.includes('customCycles') &&
    cycleSyncBody.includes('activeCycle') &&
    cycleSyncBody.includes('Смоук-цикл'),
  cycleSyncBody.slice(0, 220),
);

// 5. InBody ↔ «Прогресс»: кнопки не должны приводить в пустой раздел
await clickNav('Тренировки');
const finalProgressTab = container.querySelector('#tour-workout-progress-tab');
if (finalProgressTab) {
  await act(async () => {
    finalProgressTab.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 260));
  });
}
const finalBodyMode = container.querySelector('#progress-mode-body');
if (finalBodyMode) {
  await act(async () => {
    finalBodyMode.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
  });
}
const finalMeasurements = container.querySelector('#progress-body-group-measurements');
if (finalMeasurements) {
  await act(async () => {
    finalMeasurements.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 140));
  });
  check(
    'в «Прогрессе» → «Замеры» есть анализ перенесённых данных',
    ['Объём по группам', 'Рост замеров и нагрузка', 'Сильные стороны и пропорции', 'Симметрия сторон', 'Что сделать дальше'].every(
      (label) => text().includes(label),
    ),
    text().slice(-260),
  );
}
const finalComposition = container.querySelector('#progress-body-group-composition');
if (finalComposition) {
  await act(async () => {
    finalComposition.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
  });
}
const addInBodyButton = buttons().find((el) => (el.textContent || '').trim() === 'Добавить InBody');
check('в «Масса и состав» есть кнопка «Добавить InBody»', Boolean(addInBodyButton));
if (addInBodyButton) {
  await act(async () => {
    addInBodyButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
}
check(
  '«Добавить InBody» открывает профиль на «Составе тела»',
  Boolean(addInBodyButton) &&
    text().includes('Биоимпеданс InBody') &&
    text().includes('История замеров InBody'),
  text().slice(0, 200),
);

const inBodyDynamics = buttons().find((el) =>
  (el.textContent || '').includes('Показать динамику в «Прогрессе»'),
);
check('у разбора InBody есть обратная ссылка на график', Boolean(inBodyDynamics));
if (inBodyDynamics) {
  await act(async () => {
    inBodyDynamics.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
}
check(
  'из InBody открывается «Прогресс → Масса и состав»',
  Boolean(inBodyDynamics) && text().includes('Масса и состав') && text().includes('Вес'),
  text().slice(0, 200),
);

window.HTMLCanvasElement.prototype.getContext = originalGetContext;

if (reactRoot) {
  await act(async () => {
    reactRoot.unmount();
  });
}

fs.rmSync(outDir, { recursive: true, force: true });
console.log(`\n${failures === 0 ? 'DOM-ПРОВЕРКИ ПРОЙДЕНЫ' : `ПРОВАЛОВ: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
