/**
 * Состояние Лаборатории: облако — каноническое хранилище, localStorage — кэш.
 *
 * Старые данные (в том числе записи глобального ИИ-чата) живут в тех же
 * ключах `getfit_experiments` и `getfit_custom_metrics`. При старте они
 * сливаются с облаком по id/updatedAt, а более свежие локальные записи
 * дозаливаются на сервер.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CustomMetric, Experiment, ExperimentDailyLog } from '../types';
import { apiFetch } from '../lib/api';
import { localDayKey } from '../lib/date';
import {
  addDaysToKey,
  mergeLabCollections,
  newLabId,
  normalizeCustomMetric,
  normalizeDailyLog,
  normalizeExperiment,
} from '../lib/labModel';

export const EXPERIMENTS_STORAGE_KEY = 'getfit_experiments';
export const CUSTOM_METRICS_STORAGE_KEY = 'getfit_custom_metrics';

export interface ResearchLabSync {
  loading: boolean;
  cloud: boolean;
  error: string | null;
  lastSyncedAt: string | null;
}

function readLocalList(key: string): any[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalList(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* переполнение квоты не должно ломать экран */
  }
}

function replaceById<T extends { id: string }>(list: T[], item: T): T[] {
  const idx = list.findIndex((entry) => entry.id === item.id);
  if (idx < 0) return [item, ...list];
  const next = [...list];
  next[idx] = item;
  return next;
}

async function postJson(path: string, body: unknown): Promise<any | null> {
  const res = await apiFetch(path, { method: 'POST', body: JSON.stringify(body) });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.message || `HTTP ${res.status}`);
  }
  return res.json().catch(() => null);
}

export function useResearchLab() {
  const [experiments, setExperiments] = useState<Experiment[]>(() =>
    readLocalList(EXPERIMENTS_STORAGE_KEY)
      .map((item) => normalizeExperiment(item))
      .filter((item): item is Experiment => Boolean(item)),
  );
  const [customMetrics, setCustomMetrics] = useState<CustomMetric[]>(() =>
    readLocalList(CUSTOM_METRICS_STORAGE_KEY)
      .map((item) => normalizeCustomMetric(item))
      .filter((item): item is CustomMetric => Boolean(item)),
  );
  const [sync, setSync] = useState<ResearchLabSync>({
    loading: true,
    cloud: false,
    error: null,
    lastSyncedAt: null,
  });

  const mountedRef = useRef(true);
  const pushQueueRef = useRef<Set<string>>(new Set());
  // Свежие списки для последовательных действий (ИИ-предпросмотр,
  // массовый чек-ин): состояние React обновляется асинхронно.
  const experimentsRef = useRef<Experiment[]>(experiments);
  const customMetricsRef = useRef<CustomMetric[]>(customMetrics);
  experimentsRef.current = experiments;
  customMetricsRef.current = customMetrics;

  const updateExperiments = useCallback((updater: (prev: Experiment[]) => Experiment[]) => {
    const next = updater(experimentsRef.current);
    experimentsRef.current = next;
    if (mountedRef.current) setExperiments(next);
  }, []);

  const updateCustomMetrics = useCallback((updater: (prev: CustomMetric[]) => CustomMetric[]) => {
    const next = updater(customMetricsRef.current);
    customMetricsRef.current = next;
    if (mountedRef.current) setCustomMetrics(next);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Кэш всегда повторяет состояние экрана.
  useEffect(() => {
    writeLocalList(EXPERIMENTS_STORAGE_KEY, experiments);
  }, [experiments]);

  useEffect(() => {
    writeLocalList(CUSTOM_METRICS_STORAGE_KEY, customMetrics);
  }, [customMetrics]);

  const saveExperimentToCloud = useCallback(async (experiment: Experiment): Promise<Experiment | null> => {
    try {
      const data = await postJson('/api/experiments', { experiment });
      return normalizeExperiment(data?.experiment) || experiment;
    } catch (err: any) {
      if (mountedRef.current) {
        setSync((prev) => ({ ...prev, error: err?.message || 'Не удалось сохранить исследование' }));
      }
      return null;
    }
  }, []);

  const saveMetricToCloud = useCallback(async (metric: CustomMetric): Promise<CustomMetric | null> => {
    try {
      const data = await postJson('/api/custom-metrics', { metric });
      return normalizeCustomMetric(data?.metric) || metric;
    } catch (err: any) {
      if (mountedRef.current) {
        setSync((prev) => ({ ...prev, error: err?.message || 'Не удалось сохранить показатель' }));
      }
      return null;
    }
  }, []);

  const pushExperiment = useCallback(
    (experiment: Experiment) => {
      if (pushQueueRef.current.has(experiment.id)) return;
      pushQueueRef.current.add(experiment.id);
      saveExperimentToCloud(experiment)
        .then((saved) => {
          if (saved && mountedRef.current) {
            updateExperiments((prev) => replaceById(prev, saved));
          }
        })
        .finally(() => pushQueueRef.current.delete(experiment.id));
    },
    [saveExperimentToCloud, updateExperiments],
  );

  const pushMetric = useCallback(
    (metric: CustomMetric) => {
      if (pushQueueRef.current.has(metric.id)) return;
      pushQueueRef.current.add(metric.id);
      saveMetricToCloud(metric)
        .then((saved) => {
          if (saved && mountedRef.current) {
            updateCustomMetrics((prev) => replaceById(prev, saved));
          }
        })
        .finally(() => pushQueueRef.current.delete(metric.id));
    },
    [saveMetricToCloud, updateCustomMetrics],
  );

  const refresh = useCallback(async () => {
    setSync((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const [expRes, metricRes] = await Promise.all([
        apiFetch('/api/experiments'),
        apiFetch('/api/custom-metrics'),
      ]);
      if (!expRes.ok || !metricRes.ok) throw new Error(`HTTP ${expRes.status}/${metricRes.status}`);
      const expData = await expRes.json().catch(() => ({}));
      const metricData = await metricRes.json().catch(() => ({}));
      if (!mountedRef.current) return;

      const cloudExperiments = Array.isArray(expData?.experiments) ? expData.experiments : [];
      const cloudMetrics = Array.isArray(metricData?.customMetrics) ? metricData.customMetrics : [];
      const localExperiments = readLocalList(EXPERIMENTS_STORAGE_KEY);
      const localMetrics = readLocalList(CUSTOM_METRICS_STORAGE_KEY);

      const mergedExperiments = mergeLabCollections(localExperiments, cloudExperiments, normalizeExperiment);
      const mergedMetrics = mergeLabCollections(localMetrics, cloudMetrics, normalizeCustomMetric);

      updateExperiments(() => mergedExperiments.items);
      updateCustomMetrics(() => mergedMetrics.items);
      setSync({ loading: false, cloud: true, error: null, lastSyncedAt: new Date().toISOString() });

      // Дозаливаем локальные записи, которых нет в облаке или которые новее.
      for (const experiment of mergedExperiments.toPush) pushExperiment(experiment);
      for (const metric of mergedMetrics.toPush) pushMetric(metric);
    } catch (err: any) {
      if (!mountedRef.current) return;
      setSync((prev) => ({
        ...prev,
        loading: false,
        cloud: false,
        error: 'Нет связи с облаком — данные сохраняются на устройстве.',
      }));
    }
  }, [pushExperiment, pushMetric, updateCustomMetrics, updateExperiments]);

  useEffect(() => {
    void refresh();
    // refresh стабилен: зависимости — useCallback без изменяющихся значений
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Старый глобальный ИИ-чат пишет в те же ключи и шлёт storage-событие.
  useEffect(() => {
    const onStorage = () => {
      const localExperiments = readLocalList(EXPERIMENTS_STORAGE_KEY);
      const localMetrics = readLocalList(CUSTOM_METRICS_STORAGE_KEY);
      const mergedExperiments = mergeLabCollections(localExperiments, experimentsRef.current, normalizeExperiment);
      updateExperiments(() => mergedExperiments.items);
      for (const item of mergedExperiments.toPush) pushExperiment(item);
      const mergedMetrics = mergeLabCollections(localMetrics, customMetricsRef.current, normalizeCustomMetric);
      updateCustomMetrics(() => mergedMetrics.items);
      for (const item of mergedMetrics.toPush) pushMetric(item);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [pushExperiment, pushMetric, updateCustomMetrics, updateExperiments]);

  const upsertExperiment = useCallback(
    async (raw: Partial<Experiment> | Experiment): Promise<Experiment | null> => {
      const normalized = normalizeExperiment(raw);
      if (!normalized) return null;
      normalized.updatedAt = new Date().toISOString();
      updateExperiments((prev) => replaceById(prev, normalized));
      const saved = await saveExperimentToCloud(normalized);
      if (saved) {
        updateExperiments((prev) => replaceById(prev, saved));
        return saved;
      }
      return normalized;
    },
    [saveExperimentToCloud, updateExperiments],
  );

  const createExperiment = useCallback(
    async (raw: Partial<Experiment>): Promise<Experiment | null> => {
      const normalized = normalizeExperiment({
        ...raw,
        id: raw.id || newLabId('exp'),
        createdAt: raw.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      if (!normalized) return null;
      updateExperiments((prev) => replaceById(prev, normalized));
      const saved = await saveExperimentToCloud(normalized);
      if (saved) {
        updateExperiments((prev) => replaceById(prev, saved));
        return saved;
      }
      return normalized;
    },
    [saveExperimentToCloud, updateExperiments],
  );

  const deleteExperiment = useCallback(
    async (id: string): Promise<boolean> => {
      updateExperiments((prev) => prev.filter((item) => item.id !== id));
      try {
        const res = await apiFetch(`/api/experiments/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
        return true;
      } catch (err: any) {
        setSync((prev) => ({ ...prev, error: err?.message || 'Не удалось удалить исследование' }));
        return false;
      }
    },
    [updateExperiments],
  );

  const setExperimentStatus = useCallback(
    async (id: string, status: Experiment['status']): Promise<Experiment | null> => {
      const current = experimentsRef.current.find((item) => item.id === id);
      if (!current) return null;
      const patch: Partial<Experiment> = { status };
      if (status === 'completed') patch.completedAt = new Date().toISOString();
      if (status === 'archived') patch.archivedAt = new Date().toISOString();
      return upsertExperiment({ ...current, ...patch });
    },
    [upsertExperiment],
  );

  const duplicateExperiment = useCallback(
    async (id: string): Promise<Experiment | null> => {
      const source = experimentsRef.current.find((item) => item.id === id);
      if (!source) return null;
      const now = new Date().toISOString();
      return createExperiment({
        ...source,
        id: newLabId('exp'),
        title: `${source.title} · копия`,
        status: 'draft',
        dailyLogs: {},
        aiConclusion: null,
        aiConclusions: [],
        completedAt: undefined,
        archivedAt: undefined,
        bundleId: undefined,
        bundleTitle: undefined,
        seriesId: undefined,
        seriesTitle: undefined,
        repeatOf: undefined,
        attemptNumber: undefined,
        changeNote: undefined,
        linkedCycleId: undefined,
        createdAt: now,
        updatedAt: now,
      });
    },
    [createExperiment],
  );

  const repeatExperiment = useCallback(
    async (
      sourceId: string,
      options: {
        changeNote?: string;
        startDate?: string;
        seriesTitle?: string;
        linkedCycleId?: string;
        durationDays?: number;
        /** Изменённые в мастере повтора поля протокола (название, факторы, дизайн…). */
        overrides?: Partial<Experiment>;
      } = {},
    ): Promise<Experiment | null> => {
      const all = experimentsRef.current;
      const source = all.find((item) => item.id === sourceId);
      if (!source) return null;
      const now = new Date().toISOString();
      const overrides =
        options.overrides && typeof options.overrides === 'object' ? options.overrides : {};
      const rawStart = overrides.startDate ?? options.startDate;
      const startDate = rawStart && /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : localDayKey();
      const seriesId = source.seriesId || newLabId('ser');
      const seriesTitle =
        String(options.seriesTitle ?? overrides.seriesTitle ?? source.seriesTitle ?? source.title ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 140) || source.title;
      const siblings = all.filter(
        (item) =>
          item.id === sourceId ||
          item.repeatOf === sourceId ||
          (item.seriesId && item.seriesId === seriesId) ||
          (item.repeatOf && item.repeatOf === source.repeatOf && source.repeatOf),
      );
      const maxAttempt = siblings.reduce((max, item) => {
        const value = Number(item.attemptNumber);
        return Number.isFinite(value) && value > max ? value : max;
      }, 1);
      const nextAttempt = Math.max(2, Math.floor(maxAttempt) + 1);
      // Исходник становится первой попыткой серии — сохраняем это в облаке.
      if (!source.seriesId || !source.seriesTitle || !source.attemptNumber) {
        const sourceAttempt = Number(source.attemptNumber);
        await upsertExperiment({
          ...source,
          seriesId,
          seriesTitle,
          attemptNumber: Number.isFinite(sourceAttempt) && sourceAttempt >= 1 ? Math.floor(sourceAttempt) : 1,
        });
      }
      const durationDays = Math.max(
        1,
        Math.min(
          365,
          Math.round(Number(overrides.durationDays ?? options.durationDays ?? source.durationDays) || 1),
        ),
      );
      const baselineDays = Math.min(
        durationDays,
        Math.max(0, Number(overrides.baselineDays ?? source.baselineDays) || 0),
      );
      const overrideTitle = String(overrides.title ?? '').replace(/\s+/g, ' ').trim();
      const changeNote = String(
        options.changeNote ?? overrides.changeNote ?? '',
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 400);
      return createExperiment({
        ...source,
        ...overrides,
        id: newLabId('exp'),
        title: (overrideTitle || `${source.title} · попытка ${nextAttempt}`).slice(0, 140),
        status: 'active',
        startDate,
        endDate: addDaysToKey(startDate, durationDays - 1),
        durationDays,
        baselineDays,
        phases: undefined,
        dailyLogs: {},
        aiConclusion: null,
        aiConclusions: [],
        completedAt: undefined,
        archivedAt: undefined,
        baselineValue: undefined,
        bundleId: undefined,
        bundleTitle: undefined,
        repeatOf: source.id,
        seriesId,
        seriesTitle,
        attemptNumber: nextAttempt,
        changeNote: changeNote || undefined,
        linkedCycleId: options.linkedCycleId ?? overrides.linkedCycleId ?? source.linkedCycleId,
        createdAt: now,
        updatedAt: now,
      });
    },
    [createExperiment, upsertExperiment],
  );

  const createExperimentBatch = useCallback(
    async (items: Array<Partial<Experiment>>, bundleTitle?: string): Promise<Experiment[]> => {
      const bundleId = newLabId('bnd');
      const cleanTitle = String(bundleTitle ?? '').replace(/\s+/g, ' ').trim().slice(0, 140);
      const created: Experiment[] = [];
      for (const raw of (Array.isArray(items) ? items : []).slice(0, 8)) {
        if (!raw || typeof raw !== 'object') continue;
        const saved = await createExperiment({
          ...raw,
          bundleId: raw.bundleId || bundleId,
          bundleTitle: raw.bundleTitle || cleanTitle || undefined,
        });
        if (saved) created.push(saved);
      }
      return created;
    },
    [createExperiment],
  );

  const recordDailyLog = useCallback(
    async (
      experimentId: string,
      date: string,
      log: Partial<ExperimentDailyLog>,
      options: { merge?: boolean } = {},
    ): Promise<Experiment | null> => {
      const current = experimentsRef.current.find((item) => item.id === experimentId);
      if (!current) return null;
      const existing = current.dailyLogs?.[date];
      const base: Partial<ExperimentDailyLog> = options.merge && existing
        ? {
            ...existing,
            independentValues: { ...(existing.independentValues || {}) },
            outcomeValues: { ...(existing.outcomeValues || {}) },
            sources: { ...(existing.sources || {}) },
          }
        : {};
      const merged: Partial<ExperimentDailyLog> = {
        ...base,
        ...log,
        date,
        independentValues: {
          ...(base.independentValues || {}),
          ...(log.independentValues || {}),
        },
        ...(base.outcomeValues || log.outcomeValues
          ? {
              outcomeValues: {
                ...(base.outcomeValues || {}),
                ...(log.outcomeValues || {}),
              },
            }
          : {}),
        sources: {
          ...(base.sources || {}),
          ...(log.sources || {}),
        },
        loggedAt: new Date().toISOString(),
      };
      if (log.dependentValue === undefined && base.dependentValue !== undefined) {
        merged.dependentValue = base.dependentValue;
      }
      if (log.notes === undefined && base.notes !== undefined) merged.notes = base.notes;
      // При merge:true отсутствие confounders в патче означает «не менять»,
      // а явный массив (в т.ч. пустой) — заменить или очистить.
      if (log.confounders === undefined) {
        if (base.confounders !== undefined) merged.confounders = base.confounders;
      }
      const normalizedLog = normalizeDailyLog(merged, date);
      if (!normalizedLog) return null;
      const dailyLogs = { ...(current.dailyLogs || {}), [date]: normalizedLog };
      return upsertExperiment({ ...current, dailyLogs });
    },
    [upsertExperiment],
  );

  const deleteDailyLog = useCallback(
    async (experimentId: string, date: string): Promise<Experiment | null> => {
      const current = experimentsRef.current.find((item) => item.id === experimentId);
      if (!current) return null;
      const dailyLogs = { ...(current.dailyLogs || {}) };
      delete dailyLogs[date];
      return upsertExperiment({ ...current, dailyLogs });
    },
    [upsertExperiment],
  );

  const upsertMetric = useCallback(
    async (raw: Partial<CustomMetric> | CustomMetric): Promise<CustomMetric | null> => {
      const normalized = normalizeCustomMetric(raw);
      if (!normalized) return null;
      normalized.updatedAt = new Date().toISOString();
      updateCustomMetrics((prev) => replaceById(prev, normalized));
      const saved = await saveMetricToCloud(normalized);
      if (saved) {
        updateCustomMetrics((prev) => replaceById(prev, saved));
        return saved;
      }
      return normalized;
    },
    [saveMetricToCloud, updateCustomMetrics],
  );

  const createMetric = useCallback(
    async (raw: Partial<CustomMetric>): Promise<CustomMetric | null> => {
      const now = new Date().toISOString();
      return upsertMetric({
        ...raw,
        id: raw.id || newLabId('cm'),
        createdAt: raw.createdAt || now,
        updatedAt: now,
      });
    },
    [upsertMetric],
  );

  const deleteMetric = useCallback(
    async (id: string): Promise<boolean> => {
      updateCustomMetrics((prev) => prev.filter((item) => item.id !== id));
      try {
        const res = await apiFetch(`/api/custom-metrics/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
        return true;
      } catch (err: any) {
        setSync((prev) => ({ ...prev, error: err?.message || 'Не удалось удалить показатель' }));
        return false;
      }
    },
    [updateCustomMetrics],
  );

  const recordMetricValue = useCallback(
    async (
      metricId: string,
      date: string,
      value: number | boolean | string,
      notes?: string,
    ): Promise<CustomMetric | null> => {
      const current = customMetricsRef.current.find((item) => item.id === metricId);
      if (!current) return null;
      const values = { ...(current.values || {}) };
      values[date] = { date, value, ...(notes ? { notes } : {}) };
      return upsertMetric({ ...current, values });
    },
    [upsertMetric],
  );

  const deleteMetricValue = useCallback(
    async (metricId: string, date: string): Promise<CustomMetric | null> => {
      const current = customMetricsRef.current.find((item) => item.id === metricId);
      if (!current) return null;
      const values = { ...(current.values || {}) };
      delete values[date];
      return upsertMetric({ ...current, values });
    },
    [upsertMetric],
  );

  return {
    experiments,
    customMetrics,
    sync,
    refresh,
    createExperiment,
    createExperimentBatch,
    repeatExperiment,
    upsertExperiment,
    deleteExperiment,
    duplicateExperiment,
    setExperimentStatus,
    recordDailyLog,
    deleteDailyLog,
    createMetric,
    upsertMetric,
    deleteMetric,
    recordMetricValue,
    deleteMetricValue,
  };
}
