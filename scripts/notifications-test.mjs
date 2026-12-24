/**
 * Проверка логики напоминаний (server/notifications.ts).
 * Работает на файловом хранилище во временном каталоге, внешняя база не нужна.
 * Запуск: npm run test:notify
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures += 1;
};

// --- изолированное хранилище ---
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'getfit-notify-'));
process.env.DATA_DIR = dataDir;
process.env.NOTIFY_TZ_OFFSET_HOURS = '3'; // Москва
delete process.env.DATABASE_URL;

const dayMs = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-03-10T16:30:00Z'); // 19:30 по Москве: окно тренировки и эксперимента
const todayKey = '2026-03-10';
const yesterdayKey = '2026-03-09';

const planUser = {
  user: { name: 'Тест' },
  workoutPlans: [{ id: 'p1', title: 'День ног', scheduledDay: 'Вторник', status: 'scheduled' }],
  pastWorkouts: [],
  sleepRecords: [],
  dailyNutritionRecords: [],
  experiments: [],
};

const seed = {
  users: {
    'tg:1001': planUser,
    'dev:local': planUser,
  },
  battles: [],
  experiments: [],
  cycles: [],
  customMetrics: [],
  notifications: [],
};
fs.writeFileSync(path.join(dataDir, 'cloud_db.json'), JSON.stringify(seed, null, 2), 'utf-8');

const storage = await import('../server/storage.ts');
const notify = await import('../server/notifications.ts');
await storage.initStorage();

const typesFor = (state, now) => notify.decideReminders('tg:1001', state, now).map((d) => d.type).sort();

// 1. Вечер в окне тренировки: план есть, тренировки нет
const evening = typesFor(planUser, NOW);
check('вечером напоминание о тренировке', evening.includes('workout'), JSON.stringify(evening));

// 2. Ночь/день вне окна — тишина
const atNoon = new Date('2026-03-10T09:00:00Z'); // 12:00 МСК
check('днём напоминаний нет', typesFor(planUser, atNoon).length === 0, JSON.stringify(typesFor(planUser, atNoon)));

// 3. Утро: нет записей о сне и питании за вчера
const morning = new Date('2026-03-10T06:30:00Z'); // 09:30 МСК
check('утром просит внести сон и питание', typesFor(planUser, morning).join() === 'morning_log', JSON.stringify(typesFor(planUser, morning)));

// 4. Если сон вчера внесён — утреннего напоминания нет
const slept = { ...planUser, sleepRecords: [{ id: 's1', date: yesterdayKey, durationHours: 7 }] };
check('после внесения сна утром не беспокоит', typesFor(slept, morning).length === 0, JSON.stringify(typesFor(slept, morning)));

// 5. Тренировка уже отмечена сегодня — вечером не напоминаем
const trained = { ...planUser, pastWorkouts: [{ id: 'w1', completedAt: '2026-03-10T12:00:00Z' }] };
check('после тренировки вечером не напоминаем', !typesFor(trained, NOW).includes('workout'), JSON.stringify(typesFor(trained, NOW)));

// 6. Активный эксперимент без отметки за сегодня
const withExperiment = {
  ...planUser,
  experiments: [{ id: 'e1', title: 'Креатин', status: 'active', dailyLogs: {} }],
};
check('вечером напоминает про эксперимент', typesFor(withExperiment, NOW).includes('experiment'), JSON.stringify(typesFor(withExperiment, NOW)));
const loggedExperiment = {
  ...planUser,
  experiments: [{ id: 'e1', title: 'Креатин', status: 'active', dailyLogs: { [todayKey]: { note: 'ок' } } }],
};
check('отмеченный день эксперимента не напоминает', !typesFor(loggedExperiment, NOW).includes('experiment'), JSON.stringify(typesFor(loggedExperiment, NOW)));

// 6b. Эксперименты из коллекции лаборатории (options.experiments)
const withOptions = (options) => notify.decideReminders('tg:1001', planUser, NOW, options).map((d) => d.type);
const collectionExperiment = {
  id: 'exp_col',
  title: 'Сон и жим',
  status: 'active',
  startDate: '2026-03-01',
  endDate: '2026-03-20',
  reminders: { enabled: true },
  dailyLogs: {},
};
const collectionDue = notify.decideReminders('tg:1001', planUser, NOW, { experiments: [collectionExperiment] });
check(
  'эксперимент из коллекции попадает в напоминания с названием',
  collectionDue.some((d) => d.type === 'experiment' && d.text.includes('Сон и жим')),
  JSON.stringify(collectionDue.map((d) => d.type)),
);
check(
  'выключенные напоминания эксперимента молчат',
  !withOptions({ experiments: [{ ...collectionExperiment, reminders: { enabled: false } }] }).includes('experiment'),
);
check(
  'пауза/завершение/архив не напоминают',
  !withOptions({ experiments: [{ ...collectionExperiment, status: 'paused' }] }).includes('experiment') &&
    !withOptions({ experiments: [{ ...collectionExperiment, status: 'completed' }] }).includes('experiment') &&
    !withOptions({ experiments: [{ ...collectionExperiment, status: 'archived' }] }).includes('experiment'),
);
check(
  'эксперимент до старта и после конца не напоминает',
  !withOptions({ experiments: [{ ...collectionExperiment, startDate: '2026-03-11' }] }).includes('experiment') &&
    !withOptions({ experiments: [{ ...collectionExperiment, endDate: '2026-03-09' }] }).includes('experiment'),
);
check(
  'отмеченный день в коллекции не напоминает',
  !withOptions({ experiments: [{ ...collectionExperiment, dailyLogs: { [todayKey]: { outcomeValue: 1 } } }] }).includes('experiment'),
);
check(
  'коллекция важнее старого state.experiments',
  !withOptions({
    experiments: [{ ...collectionExperiment, status: 'paused' }],
  }).includes('experiment') &&
    (() => {
      const stateWithActive = { ...planUser, experiments: [collectionExperiment] };
      return !notify
        .decideReminders('tg:1001', stateWithActive, NOW, { experiments: [{ ...collectionExperiment, reminders: { enabled: false } }] })
        .some((d) => d.type === 'experiment');
    })(),
);

// 6c. Несколько исследований: у каждого своё время и расписание
const firstMulti = {
  ...collectionExperiment,
  id: 'exp_multi_1',
  title: 'Жим и цикл',
  reminders: { enabled: true, time: '19:30' },
};
const secondMulti = {
  ...collectionExperiment,
  id: 'exp_multi_2',
  title: 'Сон и добавки',
  reminders: { enabled: true, time: '19:30' },
};
const multiDue = notify.decideReminders('tg:1001', planUser, NOW, {
  experiments: [firstMulti, secondMulti],
});
const experimentDecisions = multiDue.filter((d) => d.type.startsWith('experiment'));
check(
  'несколько исследований: напоминание на каждое, у каждого свой тип',
  experimentDecisions.length === 2 &&
    experimentDecisions.some(
      (d) => d.type === 'experiment:exp_multi_1' && d.text.includes('Жим и цикл'),
    ) &&
    experimentDecisions.some(
      (d) => d.type === 'experiment:exp_multi_2' && d.text.includes('Сон и добавки'),
    ),
  JSON.stringify(experimentDecisions.map((d) => d.type)),
);
const ownTimeLater = new Date('2026-03-10T17:10:00Z'); // 20:10 МСК
const laterDue = notify
  .decideReminders('tg:1001', planUser, ownTimeLater, {
    experiments: [
      { ...firstMulti, reminders: { enabled: true, time: '19:00' } },
      { ...secondMulti, reminders: { enabled: true, time: '20:00' } },
    ],
  })
  .filter((d) => d.type.startsWith('experiment'));
check(
  'своё время напоминания: в 20:10 срабатывает только исследование на 20:00',
  laterDue.length === 1 && laterDue[0].type === 'experiment:exp_multi_2',
  JSON.stringify(laterDue.map((d) => d.type)),
);
check(
  'расписание по дням недели: вторник срабатывает, среда молчит',
  withOptions({
    experiments: [
      { ...collectionExperiment, reminders: { enabled: true, time: '19:30', schedule: 'weekdays', weekdays: [2, 4] } },
    ],
  }).includes('experiment') &&
    !withOptions({
      experiments: [
        { ...collectionExperiment, reminders: { enabled: true, time: '19:30', schedule: 'weekdays', weekdays: [1, 3, 5] } },
      ],
    }).includes('experiment'),
);
check(
  'расписание по интервалу дней считается от старта исследования',
  withOptions({
    experiments: [
      { ...collectionExperiment, startDate: '2026-03-01', reminders: { enabled: true, time: '19:30', schedule: 'interval', intervalDays: 3 } },
    ],
  }).includes('experiment') &&
    !withOptions({
      experiments: [
        { ...collectionExperiment, startDate: '2026-03-02', reminders: { enabled: true, time: '19:30', schedule: 'interval', intervalDays: 3 } },
      ],
    }).includes('experiment'),
);
check(
  'напоминания в профиле отключены — исследования молчат',
  notify.decideReminders(
    'tg:1001',
    { ...planUser, user: { notificationsEnabled: false } },
    NOW,
    { experiments: [firstMulti] },
  ).length === 0,
);

// 7. Цикл отправки: dry-run ничего не отправляет и не ставит отметку
const sentCalls = [];
const send = async (userId, text) => {
  sentCalls.push({ userId, text });
};

const dry = await notify.runNotificationCycle(send, { dryRun: true, now: NOW });
check('dry-run формирует список к отправке', dry.due.length === 1 && dry.sent.length === 0, JSON.stringify(dry.due.map((d) => d.type)));
check('dry-run не отправляет сообщения', sentCalls.length === 0);
check('dry-run не оставляет отметку', (await storage.getLastNotification('tg:1001', 'workout')) === null);

// 8. Реальный проход отправляет и запоминает
const real = await notify.runNotificationCycle(send, { now: NOW });
check('сообщение отправлено', real.sent.length === 1 && sentCalls.length === 1 && sentCalls[0].userId === 'tg:1001', JSON.stringify(sentCalls));
check('в тексте есть название тренировки', /День ног/.test(sentCalls[0]?.text || ''), (sentCalls[0]?.text || '').slice(0, 60));
check('отметка об отправке сохранена', (await storage.getLastNotification('tg:1001', 'workout')) !== null);

// 9. Повторный проход в тот же вечер не спамит
const repeat = await notify.runNotificationCycle(send, { now: NOW });
check('повторная отправка заблокирована (cooldown)', repeat.sent.length === 0 && repeat.skippedByCooldown >= 1 && sentCalls.length === 1, JSON.stringify({ sent: repeat.sent.length, skipped: repeat.skippedByCooldown }));

// 10. На следующий день напоминание снова уместно.
// Отметку об отправке хранилище пишет по реальным часам, поэтому проверяем
// решение, а не цикл: смешивать симулированное и настоящее время нельзя.
const tomorrow = new Date(NOW.getTime() + dayMs);
check('на следующий день напоминание снова уместно', typesFor(planUser, tomorrow).includes('workout'), JSON.stringify(typesFor(planUser, tomorrow)));

// 11. Пользователи без Telegram пропускаются
check('dev-пользователю не пишем', !real.due.some((d) => d.userId === 'dev:local') && !dry.due.some((d) => d.userId === 'dev:local'));check('состояние пользователя не перетёрто напоминаниями', (await storage.getUserState('tg:1001'))?.state?.workoutPlans?.length === 1);

// 12. Пользователь отключил напоминания в профиле
const disabledUser = { ...planUser, user: { ...planUser.user, notificationsEnabled: false } };
check('при notificationsEnabled=false напоминаний нет', typesFor(disabledUser, NOW).length === 0, JSON.stringify(typesFor(disabledUser, NOW)));

// 13. Неудачная доставка: отметка не ставится, попытка повторится
const dataDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'getfit-notify2-'));
fs.writeFileSync(
  path.join(dataDir2, 'cloud_db.json'),
  JSON.stringify({ users: { 'tg:2002': planUser }, battles: [], experiments: [], cycles: [], customMetrics: [], notifications: [] }, null, 2),
  'utf-8',
);
process.env.DATA_DIR = dataDir2;
await storage.initStorage(); // переключаем файловое хранилище на новый каталог

const failedCycle = await notify.runNotificationCycle(async () => false, { now: NOW });
check('недоставленное попадает в failed, а не в sent', failedCycle.failed.length === 1 && failedCycle.sent.length === 0, JSON.stringify({ sent: failedCycle.sent.length, failed: failedCycle.failed.length }));
check('при неудаче отметка не ставится (напоминание не «сгорает»)', (await storage.getLastNotification('tg:2002', 'workout')) === null);
const retryCycle = await notify.runNotificationCycle(async () => true, { now: NOW });
check('повторный проход доставляет то же напоминание', retryCycle.sent.length === 1, JSON.stringify(retryCycle.sent.map((d) => d.type)));

fs.rmSync(dataDir2, { recursive: true, force: true });

// 14. Цикл напоминаний читает активные эксперименты из коллекции лаборатории
const dataDir3 = fs.mkdtempSync(path.join(os.tmpdir(), 'getfit-notify3-'));
fs.writeFileSync(
  path.join(dataDir3, 'cloud_db.json'),
  JSON.stringify(
    {
      users: { 'tg:3003': { ...planUser, experiments: [] } },
      battles: [],
      experiments: [
        {
          id: 'exp_col_1',
          userId: 'tg:3003',
          title: 'Коллекционный сон',
          status: 'active',
          startDate: '2026-03-01',
          endDate: '2026-03-20',
          dailyLogs: {},
        },
      ],
      cycles: [],
      customMetrics: [],
      notifications: [],
    },
    null,
    2,
  ),
  'utf-8',
);
process.env.DATA_DIR = dataDir3;
await storage.initStorage();
const collectionCycle = await notify.runNotificationCycle(async () => true, { now: NOW });
check(
  'цикл напоминаний берёт эксперимент из коллекции',
  collectionCycle.sent.some((d) => d.type === 'experiment') &&
    collectionCycle.sent.some((d) => /Коллекционный сон/.test(d.text || '')),
  JSON.stringify(collectionCycle.sent.map((d) => ({ type: d.type, text: String(d.text || '').slice(0, 40) }))),
);
fs.rmSync(dataDir3, { recursive: true, force: true });

// 15. Цикл напоминаний: несколько исследований со своим временем не глушат друг друга
const dataDir4 = fs.mkdtempSync(path.join(os.tmpdir(), 'getfit-notify4-'));
const multiUser = { ...planUser, workoutPlans: [], experiments: [] };
const multiExperiments = [
  {
    id: 'exp_morning',
    userId: 'tg:4004',
    title: 'Утренний сон',
    status: 'active',
    startDate: '2026-03-01',
    endDate: '2026-03-20',
    reminders: { enabled: true, time: '09:00' },
    dailyLogs: {},
  },
  {
    id: 'exp_evening',
    userId: 'tg:4004',
    title: 'Вечерний жим',
    status: 'active',
    startDate: '2026-03-01',
    endDate: '2026-03-20',
    reminders: { enabled: true, time: '19:00' },
    dailyLogs: {},
  },
];
fs.writeFileSync(
  path.join(dataDir4, 'cloud_db.json'),
  JSON.stringify(
    {
      users: { 'tg:4004': multiUser },
      battles: [],
      experiments: multiExperiments,
      cycles: [],
      customMetrics: [],
      notifications: [],
    },
    null,
    2,
  ),
  'utf-8',
);
process.env.DATA_DIR = dataDir4;
await storage.initStorage();

const morningRun = await notify.runNotificationCycle(async () => true, {
  now: new Date('2026-03-10T06:10:00Z'), // 09:10 МСК
});
const morningExp = morningRun.sent.filter((d) => d.type.startsWith('experiment'));
check(
  'цикл: утром отправляется только утреннее исследование',
  morningExp.length === 1 &&
    morningExp[0].type === 'experiment:exp_morning' &&
    morningExp[0].text.includes('Утренний сон'),
  JSON.stringify(morningExp.map((d) => d.type)),
);

const eveningRun = await notify.runNotificationCycle(async () => true, {
  now: new Date('2026-03-10T16:10:00Z'), // 19:10 МСК
});
const eveningExp = eveningRun.sent.filter((d) => d.type.startsWith('experiment'));
check(
  'цикл: вечернее исследование не подавлено утренним напоминанием',
  eveningExp.length === 1 &&
    eveningExp[0].type === 'experiment:exp_evening' &&
    eveningExp[0].text.includes('Вечерний жим'),
  JSON.stringify(eveningExp.map((d) => d.type)),
);
check(
  'цикл: отметки об отправке хранятся по каждому исследованию',
  (await storage.getLastNotification('tg:4004', 'experiment:exp_morning')) !== null &&
    (await storage.getLastNotification('tg:4004', 'experiment:exp_evening')) !== null,
);
const repeatEvening = await notify.runNotificationCycle(async () => true, {
  now: new Date('2026-03-10T16:20:00Z'), // 19:20 МСК — в окне, но уже отправлено
});
check(
  'цикл: повторный проход не дублирует напоминание по тому же исследованию',
  repeatEvening.sent.filter((d) => d.type.startsWith('experiment')).length === 0 &&
    repeatEvening.skippedByCooldown >= 1,
  JSON.stringify({ sent: repeatEvening.sent.map((d) => d.type), skipped: repeatEvening.skippedByCooldown }),
);
fs.rmSync(dataDir4, { recursive: true, force: true });

fs.rmSync(dataDir, { recursive: true, force: true });
console.log(`\n${failures === 0 ? 'ВСЕ ПРОВЕРКИ НАПОМИНАНИЙ ПРОЙДЕНЫ' : `ПРОВАЛОВ: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
