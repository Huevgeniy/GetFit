/**
 * Проверка автобэкапа JSON в Telegram (server/backup.ts + журнал в storage.ts).
 * Работает на файловом хранилище во временном каталоге: Telegram и Postgres не нужны,
 * отправка подменяется шпионом.
 * Запуск: npm run test:backup
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures += 1;
};

// --- изолированное окружение ---
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'getfit-backup-'));
process.env.DATA_DIR = dataDir;
process.env.STORAGE = 'file';
process.env.TELEGRAM_BOT_TOKEN = 'test-token';
delete process.env.DATABASE_URL;
delete process.env.BACKUP_INTERVAL_HOURS;
delete process.env.BACKUP_AUTO_RETRY_MINUTES;
delete process.env.BACKUP_MANUAL_COOLDOWN_SECONDS;
delete process.env.BACKUP_CHECK_INTERVAL_MINUTES;

const storage = await import('../server/storage.ts');
const backup = await import('../server/backup.ts');
await storage.initStorage();

const hourMs = 60 * 60 * 1000;
const minuteMs = 60 * 1000;
const NOW = new Date('2026-03-10T12:00:00.000Z');

const USER_A = 'tg:1001';
const USER_B = 'tg:1002';
const USER_C = 'tg:1003'; // включён, но данных нет
const USER_D = 'tg:1004'; // выключен
const USER_E = 'tg:1005'; // свежий для цикла

const stateA = {
  user: { name: 'Иван', weight: 82 },
  pastWorkouts: [{ id: 'w1', title: 'Жим' }],
  dailyNutritionRecords: [{ id: 'n1', kcal: 2400 }],
};
const stateB = { user: { name: 'Пётр' }, pastWorkouts: [{ id: 'w2' }] };

// 1. Формат файла и канонический хэш
const file = backup.buildBackupFile({ ...stateA, lastSyncedAt: '2026-03-10T11:59:00.000Z' }, NOW);
check('имя файла содержит дату', file.fileName === 'getfit-backup-2026-03-10.json', file.fileName);
let parsedFile = null;
try {
  parsedFile = JSON.parse(file.json);
} catch {
  parsedFile = null;
}
check(
  'JSON-файл — копия GetFit с data',
  parsedFile?.app === 'GetFit' &&
    parsedFile?.version === 1 &&
    parsedFile?.exportedAt === NOW.toISOString() &&
    parsedFile?.kind === 'auto-backup' &&
    parsedFile?.data?.user?.name === 'Иван' &&
    parsedFile?.data?.pastWorkouts?.[0]?.id === 'w1',
  JSON.stringify({ app: parsedFile?.app, kind: parsedFile?.kind, user: parsedFile?.data?.user }),
);
check('lastSyncedAt не попадает в копию', !/lastSyncedAt/.test(file.json));
check('размер файла в байтах совпадает', file.bytes === Buffer.byteLength(file.json, 'utf8'), String(file.bytes));
check('хэш — sha256 hex', /^[a-f0-9]{64}$/.test(file.hash), file.hash);

check(
  'хэш не зависит от порядка ключей',
  backup.hashBackupData({ a: 1, b: { c: 2, d: 3 } }) === backup.hashBackupData({ b: { d: 3, c: 2 }, a: 1 }),
);
check(
  'хэш игнорирует lastSyncedAt',
  backup.hashBackupData({ ...stateA, lastSyncedAt: '2026-01-01T00:00:00.000Z' }) ===
    backup.hashBackupData({ ...stateA, lastSyncedAt: '2027-01-01T00:00:00.000Z' }),
);
check(
  'разные данные дают разный хэш',
  backup.hashBackupData({ a: 1 }) !== backup.hashBackupData({ a: 2 }),
);
check(
  'хэш файла совпадает с hashBackupData',
  file.hash === backup.hashBackupData({ ...stateA, lastSyncedAt: '2026-03-10T11:59:00.000Z' }),
);
check(
  'canonicalJson сортирует ключи',
  backup.canonicalJson({ b: 1, a: [2, { z: 0, y: 1 }] }) === '{"a":[2,{"y":1,"z":0}],"b":1}',
  backup.canonicalJson({ b: 1, a: [2, { z: 0, y: 1 }] }),
);

// 2. Настройки по умолчанию
check(
  'значения по умолчанию: 24 ч, пауза 15 мин, cooldown 30 с, проверка 15 мин',
  backup.backupIntervalHours() === 24 &&
    backup.backupRetryMinutes() === 15 &&
    backup.backupManualCooldownSeconds() === 30 &&
    backup.backupCheckIntervalMinutes() === 15,
);

// 3. Чистая логика решения об автоотправке
const baseLog = {
  userId: USER_A,
  enabled: true,
  lastSentAt: null,
  lastAttemptAt: null,
  lastHash: null,
  lastStatus: null,
  lastError: null,
  lastSize: null,
  updatedAt: NOW.toISOString(),
};
const hashA = backup.hashBackupData(stateA);
const hashB = backup.hashBackupData(stateB);

const dDisabled = backup.computeAutoDecision({ ...baseLog, enabled: false }, hashA, NOW);
check('выключенный автобэкап не отправляется', dDisabled.due === false && dDisabled.reason === 'disabled');

const dFirst = backup.computeAutoDecision(baseLog, hashA, NOW);
check('первая отправка назрела сразу', dFirst.due === true && dFirst.reason === 'due');

const sent2hAgo = NOW.getTime() - 2 * hourMs;
const dUnchanged = backup.computeAutoDecision(
  { ...baseLog, lastSentAt: new Date(sent2hAgo).toISOString(), lastHash: hashA, lastStatus: 'sent', lastAttemptAt: new Date(sent2hAgo).toISOString() },
  hashA,
  NOW,
);
check(
  'те же данные не отправляются повторно даже спустя интервал',
  dUnchanged.due === false && dUnchanged.reason === 'unchanged' && dUnchanged.nextAt === null,
  JSON.stringify(dUnchanged),
);

const dInterval = backup.computeAutoDecision(
  { ...baseLog, lastSentAt: new Date(sent2hAgo).toISOString(), lastHash: hashA, lastStatus: 'sent', lastAttemptAt: new Date(sent2hAgo).toISOString() },
  hashB,
  NOW,
);
check(
  'изменённые данные ждут суточный интервал',
  dInterval.due === false &&
    dInterval.reason === 'interval' &&
    dInterval.nextAt === new Date(sent2hAgo + 24 * hourMs).toISOString(),
  JSON.stringify(dInterval),
);

const sent25hAgo = NOW.getTime() - 25 * hourMs;
const dDueChanged = backup.computeAutoDecision(
  { ...baseLog, lastSentAt: new Date(sent25hAgo).toISOString(), lastHash: hashA, lastStatus: 'sent', lastAttemptAt: new Date(sent25hAgo).toISOString() },
  hashB,
  NOW,
);
check('изменённые данные спустя сутки отправляются', dDueChanged.due === true && dDueChanged.reason === 'due');

const attempt5mAgo = NOW.getTime() - 5 * minuteMs;
const dRetryPause = backup.computeAutoDecision(
  { ...baseLog, lastStatus: 'error', lastAttemptAt: new Date(attempt5mAgo).toISOString(), lastError: 'timeout' },
  hashA,
  NOW,
);
check(
  'после ошибки — пауза 15 минут',
  dRetryPause.due === false &&
    dRetryPause.reason === 'retry_pause' &&
    dRetryPause.nextAt === new Date(attempt5mAgo + 15 * minuteMs).toISOString(),
  JSON.stringify(dRetryPause),
);

const attempt20mAgo = NOW.getTime() - 20 * minuteMs;
const dRetryDue = backup.computeAutoDecision(
  { ...baseLog, lastStatus: 'error', lastAttemptAt: new Date(attempt20mAgo).toISOString(), lastError: 'timeout' },
  hashA,
  NOW,
);
check('после паузы ошибка повторяется', dRetryDue.due === true && dRetryDue.reason === 'due');

const dBoth = backup.computeAutoDecision(
  {
    ...baseLog,
    lastSentAt: new Date(sent2hAgo).toISOString(),
    lastHash: hashA,
    lastStatus: 'error',
    lastAttemptAt: new Date(attempt20mAgo).toISOString(),
  },
  hashB,
  NOW,
);
check(
  'интервал важнее истёкшей паузы после ошибки',
  dBoth.due === false && dBoth.reason === 'interval',
  JSON.stringify(dBoth),
);

// 4. Статус до включения
await storage.saveUserState(USER_A, stateA);
const statusOff = await backup.getBackupStatus(USER_A, { now: NOW });
check(
  'статус выключенного автобэкапа',
  statusOff.enabled === false &&
    statusOff.available === true &&
    statusOff.hasData === true &&
    statusOff.changed === true &&
    statusOff.lastSentAt === null &&
    statusOff.autoState === 'disabled',
  JSON.stringify({ ...statusOff, lastHash: undefined }),
);

// 5. Сервис на файловом хранилище
await storage.saveUserState(USER_B, stateB);
await storage.saveUserState(USER_D, stateA);
await storage.saveUserState(USER_E, stateB);

const calls = [];
let failNext = false;
const sender = async (userId, sentFile) => {
  calls.push({ userId, file: sentFile });
  if (failNext) {
    failNext = false;
    return { ok: false, error: 'Forbidden: bot was blocked by the user' };
  }
  return { ok: true };
};

const autoDisabled = await backup.runAutoBackupForUser(USER_A, { sender, now: NOW });
check(
  'выключенному пользователю авто не шлёт',
  autoDisabled.ok === true && autoDisabled.sent === false && autoDisabled.skipped === 'disabled' && calls.length === 0,
  JSON.stringify({ skipped: autoDisabled.skipped, calls: calls.length }),
);

const manualDisabled = await backup.sendManualBackup(USER_A, { sender, now: NOW });
check('ручная отправка работает и при выключенном автобэкапе', manualDisabled.ok === true && manualDisabled.sent === true && calls.length === 1, JSON.stringify(manualDisabled));

// Последняя копия уже совпадает с данными: включаем автобэкап — повторно не шлём.
await storage.setBackupEnabled(USER_A, true, NOW);
check('пользователь попал в список включённых', (await storage.listEnabledBackupUsers()).includes(USER_A));
const statusEnabled = await backup.getBackupStatus(USER_A, { now: NOW });
check(
  'после ручной отправки статус показывает актуальную копию',
  statusEnabled.enabled === true &&
    statusEnabled.lastStatus === 'sent' &&
    statusEnabled.changed === false &&
    statusEnabled.autoState === 'unchanged' &&
    Boolean(statusEnabled.lastSentAt),
  JSON.stringify({ lastStatus: statusEnabled.lastStatus, changed: statusEnabled.changed, autoState: statusEnabled.autoState }),
);

const autoUnchanged = await backup.runAutoBackupForUser(USER_A, { sender, now: new Date(NOW.getTime() + 2 * hourMs) });
check(
  'идемпотентность: те же данные повторно не уходят',
  autoUnchanged.sent === false && autoUnchanged.skipped === 'unchanged' && calls.length === 1,
  JSON.stringify({ skipped: autoUnchanged.skipped, calls: calls.length }),
);

// Меняем данные: до истечения суток авто ждёт
const stateA2 = { ...stateA, pastWorkouts: [...stateA.pastWorkouts, { id: 'w2', title: 'Присед' }] };
await storage.saveUserState(USER_A, stateA2);
const autoInterval = await backup.runAutoBackupForUser(USER_A, { sender, now: new Date(NOW.getTime() + 3 * hourMs) });
check(
  'изменённые данные не уходят раньше суток',
  autoInterval.sent === false && autoInterval.skipped === 'interval' && calls.length === 1,
  JSON.stringify({ skipped: autoInterval.skipped, calls: calls.length }),
);

// Сутки прошли — уходит новая копия с новыми данными
const after24h = new Date(NOW.getTime() + 25 * hourMs);
const autoDue = await backup.runAutoBackupForUser(USER_A, { sender, now: after24h });
check(
  'спустя сутки изменённая копия отправлена',
  autoDue.ok === true && autoDue.sent === true && calls.length === 2 && calls[1].userId === USER_A,
  JSON.stringify({ sent: autoDue.sent, calls: calls.length }),
);
const sentJson = JSON.parse(calls[1]?.file?.json || '{}');
check(
  'в отправленной копии новые данные',
  sentJson?.data?.pastWorkouts?.some((w) => w.id === 'w2') && sentJson?.kind === 'auto-backup',
);
const logAfterSend = await storage.getBackupLog(USER_A);
check(
  'журнал сохранил дату, хэш и размер',
  logAfterSend?.lastSentAt === after24h.toISOString() &&
    logAfterSend?.lastStatus === 'sent' &&
    logAfterSend?.lastHash === calls[1]?.file?.hash &&
    logAfterSend?.lastSize === calls[1]?.file?.bytes &&
    logAfterSend?.lastError === null,
  JSON.stringify(logAfterSend),
);

// Ручная отправка: cooldown против двойного нажатия
const manualTooSoon = await backup.sendManualBackup(USER_A, { sender, now: new Date(after24h.getTime() + 5 * 1000) });
check(
  'ручная отправка в cooldown отклоняется',
  manualTooSoon.ok === false &&
    manualTooSoon.skipped === 'cooldown' &&
    manualTooSoon.retryAfterSeconds === 25 &&
    calls.length === 2,
  JSON.stringify({ skipped: manualTooSoon.skipped, retry: manualTooSoon.retryAfterSeconds, calls: calls.length }),
);

const manualAgain = await backup.sendManualBackup(USER_A, { sender, now: new Date(after24h.getTime() + 31 * 1000) });
check(
  'ручная отправка после паузы проходит, даже если данные не менялись',
  manualAgain.ok === true && manualAgain.sent === true && calls.length === 3,
  JSON.stringify({ ok: manualAgain.ok, sent: manualAgain.sent, calls: calls.length }),
);

// Ошибка отправки и повтор после паузы
await storage.setBackupEnabled(USER_B, true, NOW);
failNext = true;
const failed = await backup.runAutoBackupForUser(USER_B, { sender, now: NOW });
check(
  'ошибка Telegram фиксируется в журнале',
  failed.ok === false &&
    failed.sent === false &&
    /bot was blocked/.test(failed.error || '') &&
    calls.length === 4,
  JSON.stringify({ ok: failed.ok, error: failed.error }),
);
const logFailed = await storage.getBackupLog(USER_B);
check(
  'после ошибки last_hash не меняется, last_error сохранён',
  logFailed?.lastStatus === 'error' &&
    logFailed?.lastHash === null &&
    logFailed?.lastSize === null &&
    /bot was blocked/.test(logFailed?.lastError || '') &&
    logFailed?.lastAttemptAt === NOW.toISOString(),
  JSON.stringify(logFailed),
);

const retryPaused = await backup.runAutoBackupForUser(USER_B, { sender, now: new Date(NOW.getTime() + 5 * minuteMs) });
check(
  'повторная попытка ждёт паузу после ошибки',
  retryPaused.sent === false && retryPaused.skipped === 'retry_pause' && calls.length === 4,
  JSON.stringify({ skipped: retryPaused.skipped, calls: calls.length }),
);

const retried = await backup.runAutoBackupForUser(USER_B, { sender, now: new Date(NOW.getTime() + 16 * minuteMs) });
const logRetried = await storage.getBackupLog(USER_B);
check(
  'после паузы копия успешно отправлена, ошибка очищена',
  retried.sent === true &&
    calls.length === 5 &&
    logRetried?.lastStatus === 'sent' &&
    logRetried?.lastError === null &&
    logRetried?.lastHash === calls[4]?.file?.hash,
  JSON.stringify({ sent: retried.sent, status: logRetried?.lastStatus }),
);

// Нет данных — не шлём и не падаем
await storage.setBackupEnabled(USER_C, true, NOW);
const autoNoData = await backup.runAutoBackupForUser(USER_C, { sender, now: NOW });
check(
  'без данных авто пропускает',
  autoNoData.ok === true && autoNoData.sent === false && autoNoData.skipped === 'no_data',
  JSON.stringify({ skipped: autoNoData.skipped }),
);
const manualNoData = await backup.sendManualBackup(USER_C, { sender, now: NOW });
check(
  'без данных ручная отправка возвращает понятную ошибку',
  manualNoData.ok === false && manualNoData.skipped === 'no_data' && /Данных пока нет/.test(manualNoData.error || ''),
  manualNoData.error,
);
const statusNoData = await backup.getBackupStatus(USER_C, { now: NOW });
check('статус без данных: autoState=no_data', statusNoData.hasData === false && statusNoData.autoState === 'no_data');

// dev-пользователю Telegram-копия недоступна
const devStatus = await backup.getBackupStatus('dev:local', { now: NOW });
check(
  'вне Telegram автобэкап помечен недоступным',
  devStatus.available === false && /Telegram/.test(devStatus.unavailableReason || ''),
  String(devStatus.unavailableReason),
);
const devAuto = await backup.runAutoBackupForUser('dev:local', { sender, now: NOW });
check('вне Telegram авто пропускается', devAuto.ok === false && devAuto.skipped === 'unavailable');

// Выключение автобэкапа останавливает отправку
await storage.setBackupEnabled(USER_A, false, after24h);
const autoOffAgain = await backup.runAutoBackupForUser(USER_A, { sender, now: new Date(after24h.getTime() + 48 * hourMs) });
check('после выключения авто не шлёт', autoOffAgain.sent === false && autoOffAgain.skipped === 'disabled');
const logAfterOff = await storage.getBackupLog(USER_A);
check(
  'выключение не стирает историю отправок',
  logAfterOff?.enabled === false && logAfterOff?.lastSentAt === new Date(after24h.getTime() + 31 * 1000).toISOString(),
  JSON.stringify({ enabled: logAfterOff?.enabled, lastSentAt: logAfterOff?.lastSentAt }),
);

// 6. Плановый проход по всем включённым пользователям
await storage.setBackupEnabled(USER_E, true, NOW);
const cycleNow = new Date(NOW.getTime() + 30 * minuteMs);
const callsBeforeCycle = calls.length;
const cycle = await backup.runAutoBackupCycle({ sender, now: cycleNow });
check(
  'цикл проверяет только включённых и шлёт только назревшим',
  cycle.checked === 3 &&
    cycle.sent === 1 &&
    cycle.failed === 0 &&
    cycle.skipped === 2 &&
    calls.length === callsBeforeCycle + 1 &&
    calls[calls.length - 1]?.userId === USER_E,
  JSON.stringify({
    checked: cycle.checked,
    sent: cycle.sent,
    skipped: cycle.skipped,
    lastUser: calls[calls.length - 1]?.userId,
  }),
);
check(
  'выключенный пользователь не попал в цикл',
  !cycle.entries.some((entry) => entry.userId === USER_D),
);
check(
  'отправленная в цикле копия содержит данные пользователя E',
  JSON.parse(calls[calls.length - 1]?.file?.json || '{}')?.data?.user?.name === 'Пётр',
);

// Настройки из окружения читаются
process.env.BACKUP_INTERVAL_HOURS = '1.5';
process.env.BACKUP_AUTO_RETRY_MINUTES = '2';
process.env.BACKUP_MANUAL_COOLDOWN_SECONDS = '5';
process.env.BACKUP_CHECK_INTERVAL_MINUTES = '7';
check(
  'переменные окружения меняют интервалы',
  backup.backupIntervalHours() === 1.5 &&
    backup.backupRetryMinutes() === 2 &&
    backup.backupManualCooldownSeconds() === 5 &&
    backup.backupCheckIntervalMinutes() === 7,
);
delete process.env.BACKUP_INTERVAL_HOURS;
delete process.env.BACKUP_AUTO_RETRY_MINUTES;
delete process.env.BACKUP_MANUAL_COOLDOWN_SECONDS;
delete process.env.BACKUP_CHECK_INTERVAL_MINUTES;

fs.rmSync(dataDir, { recursive: true, force: true });
console.log(`\n${failures === 0 ? 'ВСЕ ПРОВЕРКИ АВТОБЭКАПА ПРОЙДЕНЫ' : `ПРОВАЛОВ: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
