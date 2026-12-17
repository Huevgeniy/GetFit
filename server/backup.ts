/**
 * Автобэкап данных в личный Telegram-чат с ботом.
 *
 * Идея: раз в сутки (или реже — настраивается BACKUP_INTERVAL_HOURS) бот
 * присылает пользователю JSON-файл со всеми его данными. Если клиент потеряет
 * данные или облако окажется недоступно, копия останется в переписке.
 *
 * Здесь только логика: что и когда отправлять. Доступ к хранилищу идёт через
 * storage.ts (журнал user_backup_log), а отправка файла передаётся снаружи
 * (sender) — так модуль тестируется без Telegram и без реальной базы.
 *
 * Повторные отправки исключаются по хэшу содержимого (last_hash) и интервалу;
 * после ошибки включается пауза, чтобы не долбить Telegram на каждом проходе.
 */
import crypto from 'crypto';
import {
  getBackupLog,
  getUserState,
  listEnabledBackupUsers,
  recordBackupFailure,
  recordBackupSent,
} from './storage.ts';
import type { BackupLogRecord } from './storage.ts';

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

/* ------------------------------------------------------------------ */
/* Настройки из окружения                                               */
/* ------------------------------------------------------------------ */

function readNumber(raw: string | undefined, fallback: number, min: number): number {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min) return fallback;
  return value;
}

/** Интервал автоматической отправки, часов (по умолчанию 24). */
export function backupIntervalHours(): number {
  return readNumber(process.env.BACKUP_INTERVAL_HOURS, 24, 0.01);
}

/** Пауза после ошибки до следующей попытки, минут (по умолчанию 15). */
export function backupRetryMinutes(): number {
  return readNumber(process.env.BACKUP_AUTO_RETRY_MINUTES, 15, 0);
}

/** Минимальная пауза между ручными отправками, секунд (по умолчанию 30). */
export function backupManualCooldownSeconds(): number {
  return readNumber(process.env.BACKUP_MANUAL_COOLDOWN_SECONDS, 30, 0);
}

/** Как часто сервер проверяет, кому пора отправить бэкап, минут (по умолчанию 15). */
export function backupCheckIntervalMinutes(): number {
  return readNumber(process.env.BACKUP_CHECK_INTERVAL_MINUTES, 15, 0.1);
}

/* ------------------------------------------------------------------ */
/* Содержимое копии и хэш                                               */
/* ------------------------------------------------------------------ */

/**
 * Стабильная JSON-сериализация: ключи объектов сортируются, лишние пробелы
 * не влияют на результат. Нужна, чтобы одинаковые данные всегда давали
 * одинаковый SHA-256 независимо от порядка ключей.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (typeof value !== 'object') {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? 'null' : serialized;
  }
  if (Array.isArray(value)) {
    return `[${value
      .map((item) => {
        if (item === undefined || typeof item === 'function' || typeof item === 'symbol') return 'null';
        return canonicalJson(item);
      })
      .join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const parts = Object.keys(record)
    .filter((key) => {
      const item = record[key];
      return item !== undefined && typeof item !== 'function' && typeof item !== 'symbol';
    })
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${parts.join(',')}}`;
}

/** Копия состояния без служебной метки синхронизации (она меняется при каждом сохранении). */
export function stripVolatileState(state: unknown): Record<string, any> {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return {};
  const { lastSyncedAt: _lastSyncedAt, ...data } = state as Record<string, any>;
  return data;
}

/** SHA-256 канонического JSON состояния (без lastSyncedAt). */
export function hashBackupData(state: unknown): string {
  return crypto
    .createHash('sha256')
    .update(canonicalJson(stripVolatileState(state)))
    .digest('hex');
}

export interface BackupFile {
  fileName: string;
  json: string;
  bytes: number;
  hash: string;
}

/** Собирает файл резервной копии в том же формате, что понимает импорт в приложении. */
export function buildBackupFile(state: unknown, now: Date = new Date()): BackupFile {
  const data = stripVolatileState(state);
  const exportedAt = now.toISOString();
  const payload = {
    app: 'GetFit',
    version: 1,
    exportedAt,
    kind: 'auto-backup',
    data,
  };
  const json = JSON.stringify(payload, null, 2);
  return {
    fileName: `getfit-backup-${exportedAt.slice(0, 10)}.json`,
    json,
    bytes: Buffer.byteLength(json, 'utf8'),
    hash: crypto.createHash('sha256').update(canonicalJson(data)).digest('hex'),
  };
}

/* ------------------------------------------------------------------ */
/* Отправка и решение «пора ли»                                          */
/* ------------------------------------------------------------------ */

export interface BackupSenderResult {
  ok: boolean;
  error?: string;
}

/** Отправляет файл пользователю. Реализация в server.ts (Telegram sendDocument). */
export type BackupSender = (userId: string, file: BackupFile) => Promise<BackupSenderResult>;

export type AutoSkipReason = 'disabled' | 'unchanged' | 'interval' | 'retry_pause';

export interface AutoDecision {
  due: boolean;
  reason: AutoSkipReason | 'due';
  nextAt: string | null;
}

/**
 * Решение об автоматической отправке.
 *  - выключено → не отправляем;
 *  - данные не изменились с последней успешной копии → не отправляем (идемпотентность);
 *  - не прошёл интервал с последней отправки → ждём;
 *  - была ошибка и пауза ещё не вышла → ждём.
 */
export function computeAutoDecision(
  log: BackupLogRecord | null,
  currentHash: string,
  now: Date,
): AutoDecision {
  if (!log?.enabled) return { due: false, reason: 'disabled', nextAt: null };
  if (log.lastSentAt && log.lastHash === currentHash) {
    return { due: false, reason: 'unchanged', nextAt: null };
  }

  const nowMs = now.getTime();
  const intervalAt = log.lastSentAt
    ? new Date(log.lastSentAt).getTime() + backupIntervalHours() * HOUR_MS
    : 0;
  const retryAt =
    log.lastStatus === 'error' && log.lastAttemptAt
      ? new Date(log.lastAttemptAt).getTime() + backupRetryMinutes() * MINUTE_MS
      : 0;
  const earliest = Math.max(
    Number.isFinite(intervalAt) ? intervalAt : 0,
    Number.isFinite(retryAt) ? retryAt : 0,
  );
  if (earliest > nowMs) {
    return {
      due: false,
      reason: intervalAt >= retryAt ? 'interval' : 'retry_pause',
      nextAt: new Date(earliest).toISOString(),
    };
  }
  return { due: true, reason: 'due', nextAt: now.toISOString() };
}

/* ------------------------------------------------------------------ */
/* Доступность и статус                                                 */
/* ------------------------------------------------------------------ */

/** Почему отправка в Telegram сейчас невозможна (null — всё доступно). */
export function backupUnavailableReason(userId: string): string | null {
  if (!userId.startsWith('tg:')) {
    return 'Резервная копия в Telegram доступна только при открытии приложения внутри Telegram.';
  }
  if (!process.env.TELEGRAM_BOT_TOKEN) {
    return 'TELEGRAM_BOT_TOKEN не настроен на сервере — отправка файла в Telegram недоступна.';
  }
  return null;
}

export function isBackupAvailable(userId: string): boolean {
  return backupUnavailableReason(userId) === null;
}

export type BackupAutoState = 'disabled' | 'no_data' | 'unchanged' | 'interval' | 'retry_pause' | 'due';

export interface BackupStatus {
  enabled: boolean;
  available: boolean;
  unavailableReason: string | null;
  intervalHours: number;
  retryMinutes: number;
  manualCooldownSeconds: number;
  lastSentAt: string | null;
  lastAttemptAt: string | null;
  lastStatus: 'sent' | 'error' | null;
  lastError: string | null;
  lastSize: number | null;
  lastHash: string | null;
  /** Есть ли в облаке данные, которые можно отправить. */
  hasData: boolean;
  /** Текущие данные отличаются от последней успешной копии. */
  changed: boolean;
  /** Ближайшая автоматическая отправка (если она вообще ожидается). */
  nextAutoAt: string | null;
  /** Что сейчас произойдёт с автобэкапом при очередной проверке. */
  autoState: BackupAutoState;
  /** Когда снова можно нажать «Отправить сейчас» после недавней попытки. */
  manualAvailableAt: string | null;
}

export function makeBackupStatus(
  userId: string,
  log: BackupLogRecord | null,
  state: any,
  now: Date,
): BackupStatus {
  const hasData = Boolean(state && typeof state === 'object' && !Array.isArray(state));
  const currentHash = hasData ? hashBackupData(state) : null;
  const enabled = Boolean(log?.enabled);
  const lastHash = log?.lastHash ?? null;
  const changed = Boolean(currentHash && currentHash !== lastHash);

  let autoState: BackupAutoState = 'disabled';
  let nextAutoAt: string | null = null;
  if (enabled) {
    if (!currentHash) {
      autoState = 'no_data';
    } else {
      const decision = computeAutoDecision(log, currentHash, now);
      autoState = decision.reason === 'disabled' ? 'disabled' : decision.reason;
      nextAutoAt = decision.nextAt;
    }
  }

  const cooldownMs = backupManualCooldownSeconds() * 1000;
  const lastAttemptMs = log?.lastAttemptAt ? new Date(log.lastAttemptAt).getTime() : 0;
  const manualAvailableAt =
    Number.isFinite(lastAttemptMs) && lastAttemptMs > 0 && now.getTime() - lastAttemptMs < cooldownMs
      ? new Date(lastAttemptMs + cooldownMs).toISOString()
      : null;

  const unavailableReason = backupUnavailableReason(userId);
  return {
    enabled,
    available: unavailableReason === null,
    unavailableReason,
    intervalHours: backupIntervalHours(),
    retryMinutes: backupRetryMinutes(),
    manualCooldownSeconds: backupManualCooldownSeconds(),
    lastSentAt: log?.lastSentAt ?? null,
    lastAttemptAt: log?.lastAttemptAt ?? null,
    lastStatus: log?.lastStatus ?? null,
    lastError: log?.lastError ?? null,
    lastSize: log?.lastSize ?? null,
    lastHash,
    hasData,
    changed,
    nextAutoAt,
    autoState,
    manualAvailableAt,
  };
}

/** Статус для профиля: настройка, последняя отправка и что будет дальше. */
export async function getBackupStatus(
  userId: string,
  options: { now?: Date; state?: any; log?: BackupLogRecord | null } = {},
): Promise<BackupStatus> {
  const now = options.now || new Date();
  const log = options.log !== undefined ? options.log : await getBackupLog(userId);
  let state: any = null;
  if ('state' in options) {
    state = options.state ?? null;
  } else {
    state = (await getUserState(userId))?.state ?? null;
  }
  return makeBackupStatus(userId, log ?? null, state, now);
}

/* ------------------------------------------------------------------ */
/* Отправка копии                                                       */
/* ------------------------------------------------------------------ */

export type BackupSkipReason =
  | 'disabled'
  | 'no_data'
  | 'unchanged'
  | 'interval'
  | 'retry_pause'
  | 'cooldown'
  | 'unavailable'
  | 'busy';

export interface BackupResult {
  ok: boolean;
  sent: boolean;
  skipped?: BackupSkipReason;
  error?: string;
  retryAfterSeconds?: number;
  status?: BackupStatus;
}

export interface BackupRunOptions {
  sender: BackupSender;
  now?: Date;
  /** Готовое состояние вместо чтения из хранилища (тесты). */
  state?: any;
}

/** Защита от одновременной отправки одному пользователю (таймер + клиент). */
const inFlight = new Set<string>();

function truncateError(message: unknown): string {
  const text = String(message ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return 'Не удалось отправить файл в Telegram';
  return text.length > 300 ? `${text.slice(0, 297)}…` : text;
}

async function deliverBackup(
  userId: string,
  state: any,
  now: Date,
  sender: BackupSender,
): Promise<BackupResult> {
  const file = buildBackupFile(state, now);
  let outcome: BackupSenderResult;
  try {
    outcome = await sender(userId, file);
  } catch (err: any) {
    outcome = { ok: false, error: err?.message || 'Ошибка отправки в Telegram' };
  }
  if (!outcome?.ok) {
    const error = truncateError(outcome?.error);
    const failedLog = await recordBackupFailure(userId, error, now);
    return {
      ok: false,
      sent: false,
      error,
      status: makeBackupStatus(userId, failedLog, state, now),
    };
  }
  const sentLog = await recordBackupSent(userId, { hash: file.hash, size: file.bytes, at: now });
  return {
    ok: true,
    sent: true,
    status: makeBackupStatus(userId, sentLog, state, now),
  };
}

/**
 * Автоматическая проверка одного пользователя.
 * Отправляет копию, только если автобэкап включён, данные изменились,
 * прошёл интервал и нет паузы после ошибки.
 */
export async function runAutoBackupForUser(userId: string, options: BackupRunOptions): Promise<BackupResult> {
  const now = options.now || new Date();

  if (!isBackupAvailable(userId)) {
    const status = await getBackupStatus(userId, { now });
    return {
      ok: false,
      sent: false,
      skipped: 'unavailable',
      error: status.unavailableReason || 'Отправка в Telegram недоступна',
      status,
    };
  }

  if (inFlight.has(userId)) {
    return { ok: true, sent: false, skipped: 'busy', status: await getBackupStatus(userId, { now }) };
  }
  inFlight.add(userId);
  try {
    const log = await getBackupLog(userId);
    const state = 'state' in options ? options.state ?? null : (await getUserState(userId))?.state ?? null;

    if (!log?.enabled) {
      return { ok: true, sent: false, skipped: 'disabled', status: makeBackupStatus(userId, log, state, now) };
    }
    const hasState = Boolean(state && typeof state === 'object' && !Array.isArray(state));
    if (!hasState) {
      return { ok: true, sent: false, skipped: 'no_data', status: makeBackupStatus(userId, log, state, now) };
    }

    const decision = computeAutoDecision(log, hashBackupData(state), now);
    if (!decision.due) {
      return {
        ok: true,
        sent: false,
        skipped: decision.reason as BackupSkipReason,
        status: makeBackupStatus(userId, log, state, now),
      };
    }
    return await deliverBackup(userId, state, now, options.sender);
  } finally {
    inFlight.delete(userId);
  }
}

/**
 * Ручная отправка («Отправить сейчас»): не ждёт интервала и не смотрит на хэш,
 * но соблюдает короткую паузу против случайного двойного нажатия.
 */
export async function sendManualBackup(userId: string, options: BackupRunOptions): Promise<BackupResult> {
  const now = options.now || new Date();

  if (!isBackupAvailable(userId)) {
    const status = await getBackupStatus(userId, { now });
    return {
      ok: false,
      sent: false,
      skipped: 'unavailable',
      error: status.unavailableReason || 'Отправка в Telegram недоступна',
      status,
    };
  }

  if (inFlight.has(userId)) {
    return { ok: true, sent: false, skipped: 'busy', status: await getBackupStatus(userId, { now }) };
  }
  inFlight.add(userId);
  try {
    const log = await getBackupLog(userId);
    const state = 'state' in options ? options.state ?? null : (await getUserState(userId))?.state ?? null;
    const hasState = Boolean(state && typeof state === 'object' && !Array.isArray(state));
    if (!hasState) {
      return {
        ok: false,
        sent: false,
        skipped: 'no_data',
        error: 'Данных пока нет — сначала внеси их в приложение',
        status: makeBackupStatus(userId, log, state, now),
      };
    }

    const lastAttemptMs = log?.lastAttemptAt ? new Date(log.lastAttemptAt).getTime() : 0;
    const cooldownMs = backupManualCooldownSeconds() * 1000;
    if (Number.isFinite(lastAttemptMs) && lastAttemptMs > 0 && now.getTime() - lastAttemptMs < cooldownMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((lastAttemptMs + cooldownMs - now.getTime()) / 1000));
      return {
        ok: false,
        sent: false,
        skipped: 'cooldown',
        error: `Слишком часто: следующую копию можно отправить через ${retryAfterSeconds} с`,
        retryAfterSeconds,
        status: makeBackupStatus(userId, log, state, now),
      };
    }
    return await deliverBackup(userId, state, now, options.sender);
  } finally {
    inFlight.delete(userId);
  }
}

/* ------------------------------------------------------------------ */
/* Фоновый проход по всем включённым пользователям                      */
/* ------------------------------------------------------------------ */

export interface AutoCycleEntry {
  userId: string;
  result: BackupResult;
}

export interface AutoCycleResult {
  checked: number;
  sent: number;
  failed: number;
  skipped: number;
  entries: AutoCycleEntry[];
}

export async function runAutoBackupCycle(options: {
  sender: BackupSender;
  now?: Date;
}): Promise<AutoCycleResult> {
  const now = options.now || new Date();
  const userIds = await listEnabledBackupUsers();
  const entries: AutoCycleEntry[] = [];
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const userId of userIds) {
    try {
      const result = await runAutoBackupForUser(userId, { sender: options.sender, now });
      entries.push({ userId, result });
      if (result.sent) sent += 1;
      else if (!result.ok && result.skipped !== 'unavailable') failed += 1;
      else skipped += 1;
    } catch (err: any) {
      failed += 1;
      console.error(`[backup] ошибка автобэкапа ${userId}:`, err?.message);
      entries.push({
        userId,
        result: { ok: false, sent: false, error: truncateError(err?.message || 'Ошибка автобэкапа') },
      });
    }
  }

  return { checked: userIds.length, sent, failed, skipped, entries };
}
