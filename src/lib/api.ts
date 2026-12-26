/**
 * Клиент API: получение сессии по Telegram initData и запросы с авторизацией.
 *
 * Токен сессии подписан сервером; в нём же лежит идентификатор пользователя,
 * поэтому подставить чужой id клиент не может.
 */
import { getInitData } from './telegram';
import { WorkoutPlan } from '../types';
import type { AiProvidersInfo, DisciplineContractInfo } from '../types';
import { augmentAiRequestBody } from './aiContext';

const TOKEN_KEY = 'getfit_session_token';
const DEV_ID_KEY = 'getfit_dev_id';

export interface SessionInfo {
  authorized: boolean;
  userId: string | null;
  devMode: boolean;
  name?: string;
  username?: string;
  error?: string;
}

let sessionInfo: SessionInfo | null = null;
let sessionPromise: Promise<SessionInfo> | null = null;

export function getSession(): SessionInfo | null {
  return sessionInfo;
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* ignore */ }
}

/** Локальный идентификатор для разработки вне Telegram (постоянный для браузера). */
function getDevId(): string {
  try {
    const saved = localStorage.getItem(DEV_ID_KEY);
    if (saved) return saved;
    const generated = Math.random().toString(36).slice(2, 10);
    localStorage.setItem(DEV_ID_KEY, generated);
    return generated;
  } catch {
    return 'local';
  }
}

export async function ensureSession(force = false): Promise<SessionInfo> {
  if (!force && sessionInfo?.authorized) return sessionInfo;
  if (!force && sessionPromise) return sessionPromise;

  sessionPromise = (async (): Promise<SessionInfo> => {
    const initData = getInitData();
    const body = initData ? { initData } : { devId: getDevId() };
    try {
      const res = await fetch('/api/auth/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.token) {
        setToken(data.token);
        const firstName = data.user?.first_name ? String(data.user.first_name) : undefined;
        const lastName = data.user?.last_name ? String(data.user.last_name) : undefined;
        sessionInfo = {
          authorized: true,
          userId: data.userId ?? null,
          devMode: Boolean(data.devMode),
          name: [firstName, lastName].filter(Boolean).join(' ') || undefined,
          username: data.user?.username ? String(data.user.username) : undefined,
        };
      } else {
        setToken(null);
        sessionInfo = {
          authorized: false,
          userId: null,
          devMode: false,
          error: data?.error || `HTTP ${res.status}`,
        };
      }
    } catch (err: any) {
      sessionInfo = {
        authorized: false,
        userId: null,
        devMode: false,
        error: err?.message || 'network error',
      };
    }
    sessionPromise = null;
    return sessionInfo as SessionInfo;
  })();

  return sessionPromise;
}

/** fetch с авторизацией: сам поднимает сессию и один раз повторяет при 401. */
export async function apiFetch(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  await ensureSession();
  const headers = new Headers(init.headers || {});
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const body = augmentAiRequestBody(path, init.body);

  const res = await fetch(path, { ...init, body, headers });

  if (res.status === 401 && retry) {
    setToken(null);
    sessionInfo = null;
    await ensureSession(true);
    if (getToken()) return apiFetch(path, init, false);
  }
  return res;
}

export async function apiJson<T = any>(path: string, init: RequestInit = {}): Promise<T | null> {
  try {
    const res = await apiFetch(path, init);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function postJson<T = any>(path: string, body: unknown): Promise<T | null> {
  return apiJson<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

/* ------------------------------------------------------------------ */
/* Облачное состояние пользователя                                     */
/* ------------------------------------------------------------------ */

export interface CloudStateResponse {
  found: boolean;
  data?: Record<string, any>;
  updatedAt?: string;
}

export type StorageMode = 'postgres' | 'file' | 'unavailable';

/** Кто мы для сервера, куда он пишет данные и какие ключи ИИ настроены. */
export async function fetchMe(): Promise<{
  userId: string;
  name?: string;
  storage: StorageMode;
  ai?: AiProvidersInfo;
} | null> {
  return apiJson<{ userId: string; name?: string; storage: StorageMode; ai?: AiProvidersInfo }>('/api/me');
}

export async function loadCloudState(): Promise<CloudStateResponse | null> {
  return apiJson<CloudStateResponse>('/api/db/sync');
}

export async function saveCloudState(state: Record<string, any>): Promise<boolean> {
  const res = await apiJson<{ success: boolean }>('/api/db/sync', {
    method: 'POST',
    body: JSON.stringify(state),
  });
  return Boolean(res?.success);
}

/* ------------------------------------------------------------------ */
/* Зарубы                                                              */
/* ------------------------------------------------------------------ */

export async function fetchBattles(): Promise<any[] | null> {
  const data = await apiJson<{ battles: any[] }>('/api/battles');
  return data?.battles ?? null;
}

export function createBattle(battle: Record<string, any>): Promise<{ success: boolean; battle: any } | null> {
  return postJson('/api/battles/create', { battle });
}

export function joinBattle(inviteCode: string): Promise<{ success: boolean; battle: any; alreadyMember?: boolean } | null> {
  return postJson('/api/battles/join', { inviteCode });
}

export function updateBattleProgress(
  battleId: string,
  amount: number,
): Promise<{ success: boolean; battle: any } | null> {
  return postJson('/api/battles/update-progress', { battleId, amount });
}

/* ------------------------------------------------------------------ */
/* Договоры дисциплины                                                 */
/* ------------------------------------------------------------------ */

type ApiResult<T> = { ok: boolean; data?: T; error?: string };

async function postResult<T>(path: string, body: unknown): Promise<ApiResult<T>> {
  try {
    const res = await apiFetch(path, { method: 'POST', body: JSON.stringify(body) });
    const data = await readJson(res);
    if (res.ok) return { ok: true, data };
    return { ok: false, error: data?.error || data?.message || `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'network error' };
  }
}

export async function fetchDisciplineContracts(): Promise<{
  ok: boolean;
  contracts: DisciplineContractInfo[];
  error?: string;
}> {
  try {
    const res = await apiFetch('/api/discipline/contracts');
    const data = await readJson(res);
    if (res.ok && Array.isArray(data?.contracts)) {
      return { ok: true, contracts: data.contracts as DisciplineContractInfo[] };
    }
    return { ok: false, contracts: [], error: data?.error || `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, contracts: [], error: err?.message || 'network error' };
  }
}

export async function fetchDisciplineContractInvite(code: string): Promise<{
  ok: boolean;
  contract?: DisciplineContractInfo;
  error?: string;
}> {
  try {
    const res = await apiFetch(`/api/discipline/contracts/invite/${encodeURIComponent(code)}`);
    const data = await readJson(res);
    if (res.ok && data?.contract) {
      return { ok: true, contract: data.contract as DisciplineContractInfo };
    }
    return { ok: false, error: data?.error || `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'network error' };
  }
}

export async function createDisciplineContract(input: {
  id?: string;
  text: string;
  friendName: string;
}): Promise<{ ok: boolean; contract?: DisciplineContractInfo; error?: string }> {
  const result = await postResult<{ contract: DisciplineContractInfo }>('/api/discipline/contracts/create', input);
  return { ok: result.ok, contract: result.data?.contract, error: result.error };
}

export async function joinDisciplineContract(code: string): Promise<{
  ok: boolean;
  contract?: DisciplineContractInfo;
  alreadyMember?: boolean;
  error?: string;
}> {
  const result = await postResult<{ contract: DisciplineContractInfo; alreadyMember?: boolean }>(
    '/api/discipline/contracts/join',
    { inviteCode: code },
  );
  return {
    ok: result.ok,
    contract: result.data?.contract,
    alreadyMember: Boolean(result.data?.alreadyMember),
    error: result.error,
  };
}

export async function declineDisciplineContract(code: string): Promise<{
  ok: boolean;
  contract?: DisciplineContractInfo;
  error?: string;
}> {
  const result = await postResult<{ contract: DisciplineContractInfo }>('/api/discipline/contracts/decline', {
    inviteCode: code,
  });
  return { ok: result.ok, contract: result.data?.contract, error: result.error };
}

export async function cancelDisciplineContract(id: string): Promise<{
  ok: boolean;
  contract?: DisciplineContractInfo;
  error?: string;
}> {
  const result = await postResult<{ contract: DisciplineContractInfo }>('/api/discipline/contracts/cancel', { id });
  return { ok: result.ok, contract: result.data?.contract, error: result.error };
}

/* ------------------------------------------------------------------ */
/* Общие шаблоны тренировок                                            */
/* ------------------------------------------------------------------ */

export interface SharedTemplateInfo {
  id: string;
  code: string;
  link: string;
  title: string;
  isPublic: boolean;
  copies: number;
  ownerName: string;
  ownerUsername: string;
  mine: boolean;
  template: WorkoutPlan;
  createdAt: string;
  updatedAt: string;
}

async function readJson(res: Response): Promise<any> {
  return res.json().catch(() => null);
}

export async function fetchMySharedTemplates(): Promise<SharedTemplateInfo[]> {
  const data = await apiJson<{ templates: SharedTemplateInfo[] }>('/api/templates/mine');
  return data?.templates ?? [];
}

export async function fetchPublicTemplates(): Promise<SharedTemplateInfo[]> {
  const data = await apiJson<{ templates: SharedTemplateInfo[] }>('/api/templates/public');
  return data?.templates ?? [];
}

export async function shareTemplate(
  template: WorkoutPlan,
  isPublic: boolean,
): Promise<{ ok: boolean; shared?: SharedTemplateInfo; error?: string }> {
  try {
    const res = await apiFetch('/api/templates/share', {
      method: 'POST',
      body: JSON.stringify({ template, isPublic }),
    });
    const data = await readJson(res);
    if (res.ok && data?.template) return { ok: true, shared: data.template as SharedTemplateInfo };
    return { ok: false, error: data?.message || data?.error || `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'network error' };
  }
}

export async function importSharedTemplate(
  code: string,
): Promise<{ ok: boolean; template?: WorkoutPlan; alreadyOwned?: boolean; error?: string }> {
  try {
    const res = await apiFetch('/api/templates/import', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    const data = await readJson(res);
    if (res.ok && data?.template?.template) {
      return {
        ok: true,
        template: data.template.template as WorkoutPlan,
        alreadyOwned: Boolean(data.alreadyOwned),
      };
    }
    return { ok: false, error: data?.message || data?.error || `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'network error' };
  }
}

export async function removeSharedTemplate(
  id: string,
  mode: 'unpublish' | 'delete' = 'unpublish',
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await apiFetch('/api/templates/remove', {
      method: 'POST',
      body: JSON.stringify({ id, mode }),
    });
    const data = await readJson(res);
    return res.ok && data?.success ? { ok: true } : { ok: false, error: data?.message || `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'network error' };
  }
}

/* ------------------------------------------------------------------ */
/* Уведомления                                                         */
/* ------------------------------------------------------------------ */

/** Просим сервер отправить тестовое сообщение — проверка, что бот может нам писать. */
export async function testNotification(): Promise<{ delivered: boolean; error?: string }> {
  try {
    const res = await apiFetch('/api/notifications/test', { method: 'POST' });
    const data = await res.json().catch(() => null);
    return {
      delivered: Boolean(data?.delivered),
      error: data?.error || (res.ok ? undefined : `HTTP ${res.status}`),
    };
  } catch (err: any) {
    return { delivered: false, error: err?.message || 'network error' };
  }
}

/** Выгрузка дневника в CSV: сервер отправляет файл в чат с ботом. */
export async function exportDiaryCsv(): Promise<{ sent: boolean; fileName?: string; error?: string }> {
  try {
    const res = await apiFetch('/api/export/csv', { method: 'POST' });
    const data = await res.json().catch(() => null);
    return {
      sent: Boolean(data?.sent),
      fileName: data?.fileName,
      error: data?.error || (res.ok ? undefined : `HTTP ${res.status}`),
    };
  } catch (err: any) {
    return { sent: false, error: err?.message || 'network error' };
  }
}

/* ------------------------------------------------------------------ */
/* Автобэкап JSON в личный Telegram-чат                                 */
/* ------------------------------------------------------------------ */

export interface BackupStatusInfo {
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
  hasData: boolean;
  changed: boolean;
  nextAutoAt: string | null;
  autoState: 'disabled' | 'no_data' | 'unchanged' | 'interval' | 'retry_pause' | 'due';
  manualAvailableAt: string | null;
}

export interface BackupActionResult {
  ok: boolean;
  sent?: boolean;
  skipped?: string;
  error?: string;
  retryAfterSeconds?: number;
  status?: BackupStatusInfo;
}

async function postBackup(path: string, body: unknown): Promise<BackupActionResult> {
  try {
    const res = await apiFetch(path, { method: 'POST', body: JSON.stringify(body) });
    const data = await res.json().catch(() => null);
    return {
      ok: Boolean(data?.ok),
      sent: Boolean(data?.sent),
      skipped: data?.skipped,
      error: data?.error || (res.ok ? undefined : `HTTP ${res.status}`),
      retryAfterSeconds: typeof data?.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined,
      status: data?.status,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'network error' };
  }
}

/** Статус автобэкапа: включён ли, когда была последняя копия, что дальше. */
export async function fetchBackupStatus(): Promise<BackupStatusInfo | null> {
  try {
    const res = await apiFetch('/api/backup/status');
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return (data?.status as BackupStatusInfo) || null;
  } catch {
    return null;
  }
}

/** Включить или выключить автобэкап JSON в личный Telegram-чат. */
export async function setTelegramBackupEnabled(enabled: boolean): Promise<BackupActionResult> {
  return postBackup('/api/backup/telegram', { enabled });
}

/** Отправить резервную копию в чат прямо сейчас. */
export async function sendTelegramBackupNow(): Promise<BackupActionResult> {
  return postBackup('/api/backup/telegram', { sendNow: true });
}

/** Плановая проверка: отправить копию, если автобэкап включён и назрел. */
export async function runTelegramBackupAuto(): Promise<BackupActionResult> {
  return postBackup('/api/backup/auto', {});
}
