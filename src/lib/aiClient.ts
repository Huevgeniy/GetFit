/**
 * Клиент ИИ-запросов. Единый контекст пользователя подставляется в каждый
 * запрос к /api/ai/* на уровне apiFetch, а aiFetch — явная точка входа для
 * новых вызовов и разделов.
 */
import { apiFetch } from './api';
import { getCurrentAiContext, setAiContextProvider } from './aiContext';

export function registerAiContextProvider(provider: (() => import('./aiContext').UserAiContext | null) | null): void {
  setAiContextProvider(provider);
}

export async function aiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return apiFetch(path, init);
}

export async function aiJson<T = any>(path: string, body: unknown): Promise<T | null> {
  try {
    const res = await aiFetch(path, { method: 'POST', body: JSON.stringify(body) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export { getCurrentAiContext };
export {
  buildUserAiContext,
  upsertAiMemory,
  normalizeAiMemory,
  removeAiMemory,
  AI_MEMORY_FIELDS,
  formatAiContextBlock,
} from './aiContext';
