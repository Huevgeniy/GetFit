/**
 * Лаборатория N=1: контейнер раздела.
 *
 * Четыре подраздела — «Обзор», «Исследования», «Показатели», «Связи» —
 * и отдельный экран исследования. Данные хранятся в облаке (канонически),
 * localStorage служит кэшем. ИИ только предлагает действия, пользователь
 * подтверждает их в предпросмотре; удаление — только вручную.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Copy,
  FlaskConical,
  HelpCircle,
  Info,
  Layers,
  Link2,
  Plus,
  RefreshCw,
  Repeat2,
  Search,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  CustomMetric,
  DailyNutritionRecord,
  Experiment,
  ExperimentAiConclusion,
  ExperimentDailyLog,
  ExperimentStatus,
  PerformanceEntry,
  ProgressOpenTarget,
  ProgressVariant,
  SleepRecord,
  UserProfile,
  WorkoutRecord,
} from '../types';
import { localDayKey } from '../lib/date';
import { apiFetch } from '../lib/api';
import type { LabAppData } from '../lib/labSources';
import {
  EXPERIMENT_DESIGNS,
  EXPERIMENT_DESIGN_LABELS,
  EXPERIMENT_STATUSES,
  EXPERIMENT_STATUS_LABELS,
  EXPERIMENT_TEMPLATES,
  addDaysToKey,
  computeExperimentStats,
  createExperimentFromIdea,
  createExperimentFromTemplate,
  daysBetweenKeys,
  defaultBaselineDays,
  isExperimentDay,
  newLabId,
} from '../lib/labModel';
import type { LabResearchIdea } from '../lib/labCatalog';
import type { LabAiAction } from '../lib/labAi';
import { useResearchLab } from '../hooks/useResearchLab';
import { addBodyCustomMetric } from '../lib/bodyProgress';
import { normalizeBodyProfile } from '../lib/bodyModel';
import { LabBadge, formatLongDate, formatRuNumber, formatShortDate } from './lab/labUi';
import { LabOverview, type LabTabId } from './lab/LabOverview';
import { LabGuidePanel } from './lab/LabGuide';
import { LabIdeasPanel } from './lab/LabIdeasPanel';
import { LabAiComposer } from './lab/LabAiComposer';
import {
  LabExperimentWizard,
  type LabExperimentWizardMode,
  type LabLinkedCycle,
  type LabRepeatContext,
} from './lab/LabExperimentWizard';
import { LabCheckinModal, type LabCheckinSavePayload } from './lab/LabCheckinModal';
import { LabMetrics } from './lab/LabMetrics';
import { LabExperimentScreen } from './lab/LabExperimentScreen';
import { LabLinks } from './lab/LabLinks';

/** Запрос из «Циклов тренировок»: открыть в Лаборатории исследование цикла. */
export interface ResearchLabCycleRequest {
  cycle: {
    id: string;
    title: string;
    type?: string;
    startDate?: string;
    endDate?: string;
    goals?: string[];
    notes?: string;
  };
  nonce: number;
}

export interface ResearchLabViewProps {
  user: UserProfile;
  pastWorkouts?: WorkoutRecord[];
  trainingSessions?: WorkoutRecord[];
  performanceEntries?: PerformanceEntry[];
  progressVariants?: ProgressVariant[];
  sleepRecords?: SleepRecord[];
  dailyNutritionRecords?: DailyNutritionRecord[];
  aiAvailable?: boolean;
  onUpdateUser?: (updated: Partial<UserProfile>) => void;
  onOpenProgress?: (target?: Omit<ProgressOpenTarget, 'nonce'>) => void;
  /** Открыть мастер исследования выбранного цикла тренировок. */
  cycleRequest?: ResearchLabCycleRequest | null;
}

type ToastTone = 'ok' | 'error' | 'info';

interface ToastState {
  text: string;
  tone: ToastTone;
}

interface ApplyResult {
  ok: boolean;
  message?: string;
  experimentId?: string;
}

interface WizardState {
  initial: Experiment | null;
  templateId?: string;
  mode?: LabExperimentWizardMode;
  repeatFrom?: Experiment | null;
  repeatContext?: LabRepeatContext | null;
  linkedCycle?: LabLinkedCycle | null;
  prefill?: Experiment | null;
  protocolProfileId?: string;
}

/** Собирает все попытки одной серии (по seriesId и связям repeatOf). */
function collectSeriesAttempts(all: Experiment[], experiment: Experiment): Experiment[] {
  const byId = new Map<string, Experiment>();
  byId.set(experiment.id, experiment);
  const seriesId = experiment.seriesId;
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of all) {
      if (!item || !item.id || byId.has(item.id)) continue;
      const sameSeries = Boolean(seriesId && item.seriesId === seriesId);
      const childOfKnown = Boolean(item.repeatOf && byId.has(item.repeatOf));
      const parentOfKnown = Array.from(byId.values()).some((known) => known.repeatOf === item.id);
      if (sameSeries || childOfKnown || parentOfKnown) {
        byId.set(item.id, item);
        changed = true;
      }
    }
  }
  return Array.from(byId.values());
}

type StatusFilter = 'all' | ExperimentStatus;

const TABS: Array<{ id: LabTabId; domId: string; label: string; icon: React.ReactNode }> = [
  {
    id: 'overview',
    domId: 'tour-lab-tab-overview',
    label: 'Обзор',
    icon: <Sparkles className="w-3.5 h-3.5" />,
  },
  {
    id: 'experiments',
    domId: 'tour-lab-tab-experiments',
    label: 'Исследования',
    icon: <FlaskConical className="w-3.5 h-3.5" />,
  },
  {
    id: 'metrics',
    domId: 'tour-lab-tab-metrics',
    label: 'Показатели',
    icon: <Sliders className="w-3.5 h-3.5" />,
  },
  {
    id: 'links',
    domId: 'tour-lab-tab-links',
    label: 'Связи',
    icon: <Link2 className="w-3.5 h-3.5" />,
  },
  {
    id: 'guide',
    domId: 'tour-lab-tab-guide',
    label: 'Гид',
    icon: <BookOpen className="w-3.5 h-3.5" />,
  },
];

const STATUS_BADGE_TONES: Record<ExperimentStatus, 'cyan' | 'emerald' | 'amber' | 'slate' | 'violet'> = {
  draft: 'slate',
  active: 'emerald',
  paused: 'amber',
  completed: 'cyan',
  archived: 'slate',
};

const TOAST_STYLES: Record<ToastTone, string> = {
  ok: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/40',
  error: 'bg-rose-500/15 text-rose-200 border-rose-500/40',
  info: 'bg-slate-800/95 text-slate-200 border-slate-600',
};

function progressPercent(experiment: Experiment, stats: { elapsedDays: number; durationDays: number }): number {
  if (!stats.durationDays) return 0;
  return Math.max(0, Math.min(100, Math.round((stats.elapsedDays / stats.durationDays) * 100)));
}

export const ResearchLabView: React.FC<ResearchLabViewProps> = ({
  user,
  pastWorkouts,
  trainingSessions,
  performanceEntries,
  progressVariants,
  sleepRecords,
  dailyNutritionRecords,
  aiAvailable,
  onUpdateUser,
  onOpenProgress,
  cycleRequest,
}) => {
  const {
    experiments,
    customMetrics,
    sync,
    refresh,
    createExperiment,
    createExperimentBatch,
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
  } = useResearchLab();

  // Нормализуем пропсы: рендер-тесты и старые вызовы могут не передать часть данных.
  const safeUser = (user && typeof user === 'object' ? user : {}) as UserProfile;
  const safePastWorkouts = Array.isArray(pastWorkouts) ? pastWorkouts : [];
  const safeTrainingSessions = Array.isArray(trainingSessions) ? trainingSessions : [];
  const safePerformanceEntries = Array.isArray(performanceEntries) ? performanceEntries : [];
  const safeProgressVariants = Array.isArray(progressVariants) ? progressVariants : [];
  const safeSleepRecords = Array.isArray(sleepRecords) ? sleepRecords : [];
  const safeNutritionRecords = Array.isArray(dailyNutritionRecords) ? dailyNutritionRecords : [];
  const safeCustomMetrics = Array.isArray(customMetrics) ? customMetrics : [];
  const safeExperiments = Array.isArray(experiments) ? experiments : [];
  const aiReady = aiAvailable !== false;
  const updateUser = typeof onUpdateUser === 'function' ? onUpdateUser : undefined;
  const progressOpener = typeof onOpenProgress === 'function' ? onOpenProgress : undefined;

  const today = useMemo(() => localDayKey(), []);

  const labData = useMemo<LabAppData>(
    () => ({
      today,
      user: safeUser,
      pastWorkouts: safePastWorkouts,
      trainingSessions: safeTrainingSessions,
      performanceEntries: safePerformanceEntries,
      progressVariants: safeProgressVariants,
      sleepRecords: safeSleepRecords,
      nutritionRecords: safeNutritionRecords,
      customMetrics: safeCustomMetrics,
    }),
    [
      today,
      safeUser,
      safePastWorkouts,
      safeTrainingSessions,
      safePerformanceEntries,
      safeProgressVariants,
      safeSleepRecords,
      safeNutritionRecords,
      safeCustomMetrics,
    ],
  );

  const experimentsRef = useRef(safeExperiments);
  experimentsRef.current = safeExperiments;
  const customMetricsRef = useRef(safeCustomMetrics);
  customMetricsRef.current = safeCustomMetrics;
  const userRef = useRef(safeUser);
  userRef.current = safeUser;
  const labDataRef = useRef(labData);
  labDataRef.current = labData;

  const [tab, setTab] = useState<LabTabId>('overview');
  const [activeExperimentId, setActiveExperimentId] = useState<string | null>(null);
  const [wizard, setWizard] = useState<WizardState | null>(null);
  const [checkin, setCheckin] = useState<{ ids: string[]; date: string } | null>(null);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  const notify = useCallback((text: string, tone: ToastTone = 'ok') => {
    if (!text) return;
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast({ text, tone });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4500);
  }, []);

  const closeWizard = () => setWizard(null);

  const switchTab = (next: LabTabId) => {
    setTab(next);
    setActiveExperimentId(null);
  };

  const focusAiInput = () => {
    setTab('overview');
    setActiveExperimentId(null);
    window.setTimeout(() => {
      const input = document.getElementById('lab-ai-input') as HTMLTextAreaElement | null;
      if (input) {
        try {
          input.scrollIntoView({ block: 'center', behavior: 'smooth' });
        } catch {
          /* старые браузеры */
        }
        input.focus();
      }
    }, 80);
  };

  const openExperiment = (experimentId: string) => {
    if (!experimentId) return;
    if (!experimentsRef.current.some((item) => item.id === experimentId)) {
      notify('Исследование не найдено — возможно, оно уже удалено.', 'error');
      return;
    }
    setTab('experiments');
    setActiveExperimentId(experimentId);
  };

  const openNewExperiment = (templateId?: string) => {
    setWizard({ initial: null, templateId, mode: 'new' });
  };

  const openEditExperiment = (experiment: Experiment) => {
    setWizard({ initial: experiment, mode: 'edit' });
  };

  const openRepeatWizard = (experiment: Experiment) => {
    if (!experiment || !experiment.id) return;
    const all = experimentsRef.current;
    const seriesId = experiment.seriesId || newLabId('ser');
    const probes = all.some((item) => item.id === experiment.id)
      ? all.map((item) => (item.id === experiment.id ? { ...item, seriesId } : item))
      : [...all, { ...experiment, seriesId }];
    const siblings = collectSeriesAttempts(probes, { ...experiment, seriesId });
    const maxAttempt = siblings.reduce((max, item) => {
      const value = Number(item.attemptNumber);
      return Number.isFinite(value) && value > max ? value : max;
    }, 1);
    const seriesTitle = experiment.seriesTitle || experiment.title;
    setWizard({
      initial: null,
      mode: 'repeat',
      repeatFrom: experiment,
      repeatContext: {
        seriesId,
        seriesTitle,
        attemptNumber: Math.max(maxAttempt + 1, 2),
        sourceTitle: experiment.title,
      },
    });
  };

  const openIdeaWizard = (idea: LabResearchIdea) => {
    const prefill = createExperimentFromIdea(idea, { today });
    if (!prefill) {
      notify('Не удалось подготовить исследование по выбранной теме.', 'error');
      return;
    }
    setWizard({
      initial: null,
      mode: 'idea',
      prefill,
      protocolProfileId: idea.protocolProfileId,
    });
  };

  const openCycleWizard = (cycleInput: LabLinkedCycle) => {
    if (!cycleInput || !cycleInput.id) return;
    const cycle: LabLinkedCycle = {
      id: cycleInput.id,
      title: cycleInput.title || 'Цикл тренировок',
      type: cycleInput.type,
      startDate: cycleInput.startDate,
      endDate: cycleInput.endDate,
      goals: Array.isArray(cycleInput.goals) ? cycleInput.goals : undefined,
      notes: cycleInput.notes,
    };
    const all = experimentsRef.current;
    const existing = all.find((item) => item && item.linkedCycleId === cycle.id);
    if (existing) {
      openExperiment(existing.id);
      notify(`Исследование цикла «${cycle.title}» уже создано — открыли его.`, 'info');
      return;
    }
    // Если в Лаборатории уже есть исследование прошлого цикла — предлагаем
    // новую попытку серии с привязкой к новому циклу, чтобы сравнить циклы.
    const isCycleResearch = (item: Experiment) =>
      item.seriesTitle === 'Цикл тренировок → сила и восстановление' ||
      (item.tags || []).includes('цикл') ||
      (item.title || '').startsWith('Цикл «');
    const prior = all
      .filter((item) => item && item.id && isCycleResearch(item))
      .sort(
        (a, b) =>
          String(b.startDate || '').localeCompare(String(a.startDate || '')) ||
          String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')),
      )[0];
    if (prior) {
      const seriesId = prior.seriesId || newLabId('ser');
      const siblings = collectSeriesAttempts(all, { ...prior, seriesId });
      const maxAttempt = siblings.reduce((max, item) => {
        const value = Number(item.attemptNumber);
        return Number.isFinite(value) && value > max ? value : max;
      }, 1);
      const seriesTitle =
        prior.seriesTitle || 'Цикл тренировок → сила и восстановление';
      setWizard({
        initial: null,
        mode: 'repeat',
        repeatFrom: prior,
        repeatContext: {
          seriesId,
          seriesTitle,
          attemptNumber: Math.max(maxAttempt + 1, 2),
          sourceTitle: prior.title,
        },
        linkedCycle: cycle,
      });
      notify(
        `Новый цикл «${cycle.title}»: открыли повтор исследования прошлого цикла — попытка ${Math.max(maxAttempt + 1, 2)}.`,
        'info',
      );
      return;
    }
    setWizard({
      initial: null,
      mode: 'cycle',
      templateId: 'tpl_training_cycle',
      linkedCycle: cycle,
    });
  };

  const lastCycleNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!cycleRequest || !cycleRequest.cycle || !cycleRequest.cycle.id) return;
    const nonce = Number(cycleRequest.nonce) || 0;
    if (lastCycleNonceRef.current === nonce) return;
    lastCycleNonceRef.current = nonce;
    openCycleWizard(cycleRequest.cycle);
    // openCycleWizard намеренно не в зависимостях: реагируем на новый nonce запроса.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cycleRequest]);

  const handleCreateBatch = async (ideas: LabResearchIdea[], bundleTitle?: string) => {
    const list = (Array.isArray(ideas) ? ideas : []).slice(0, 8);
    const drafts: Partial<Experiment>[] = [];
    for (const idea of list) {
      if (!idea || typeof idea !== 'object') continue;
      const created = createExperimentFromIdea(idea, { today });
      if (created) drafts.push({ ...created, status: 'active' });
    }
    if (!drafts.length) {
      notify('Не удалось подготовить исследования по выбранным темам.', 'error');
      throw new Error('Не удалось подготовить исследования по выбранным темам.');
    }
    const title =
      String(bundleTitle || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140) || `Пакет: ${drafts.length} исследований`;
    const saved = await createExperimentBatch(drafts, title);
    if (!saved.length) {
      notify('Не удалось запустить пакет исследований.', 'error');
      throw new Error('Не удалось запустить пакет исследований.');
    }
    setTab('experiments');
    setActiveExperimentId(saved[0].id);
    notify(
      saved.length < drafts.length
        ? `Запущено исследований: ${saved.length} из ${drafts.length} (пакет «${title}»).`
        : `Запущен пакет «${title}»: исследований — ${saved.length}.`,
      'ok',
    );
  };

  const openCheckin = (experimentIds: string[], date?: string) => {
    const targetDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : today;
    const existingIds = experimentIds.filter((id) =>
      experimentsRef.current.some((item) => item.id === id),
    );
    if (!existingIds.length) return;
    const inRange = existingIds.filter((id) => {
      const experiment = experimentsRef.current.find((item) => item.id === id);
      return experiment ? isExperimentDay(experiment, targetDate) : false;
    });
    if (!inRange.length) {
      notify(
        targetDate > today
          ? 'Будущие дни нельзя отметить — выберите прошедшую дату или сегодня.'
          : 'На выбранную дату исследования вне своего периода.',
        'info',
      );
      return;
    }
    setCheckin({ ids: inRange, date: targetDate });
  };

  const handleWizardSubmit = async (experiment: Experiment) => {
    const wizardState = wizard;
    const exists = experimentsRef.current.some((item) => item.id === experiment.id);
    const isRepeatCreation = !exists && wizardState?.mode === 'repeat' && Boolean(wizardState.repeatFrom);
    let target = experiment;

    if (isRepeatCreation && wizardState?.repeatFrom) {
      const source =
        experimentsRef.current.find((item) => item.id === wizardState.repeatFrom!.id) ||
        wizardState.repeatFrom;
      const seriesId =
        target.seriesId || wizardState.repeatContext?.seriesId || source.seriesId || newLabId('ser');
      const seriesTitle =
        target.seriesTitle ||
        wizardState.repeatContext?.seriesTitle ||
        source.seriesTitle ||
        source.title;
      target = {
        ...target,
        seriesId,
        seriesTitle,
        repeatOf: source.id,
        attemptNumber: target.attemptNumber || 2,
      };
      const sourceAttempt = Number(source.attemptNumber);
      const sourceTagged =
        source.seriesId === seriesId &&
        source.seriesTitle === seriesTitle &&
        Number.isFinite(sourceAttempt) &&
        sourceAttempt >= 1;
      if (!sourceTagged) {
        // Исходник становится первой попыткой серии — фиксируем это до создания повтора.
        await upsertExperiment({
          ...source,
          seriesId,
          seriesTitle,
          attemptNumber: Number.isFinite(sourceAttempt) && sourceAttempt >= 1 ? Math.floor(sourceAttempt) : 1,
        });
      }
    }

    let saved: Experiment | null = null;
    try {
      saved = exists ? await upsertExperiment(target) : await createExperiment(target);
    } catch (err: any) {
      notify(err?.message || 'Не удалось сохранить исследование.', 'error');
      throw err;
    }
    if (!saved) {
      const error = new Error('Не удалось сохранить исследование.');
      notify(error.message, 'error');
      throw error;
    }
    setWizard(null);
    setTab('experiments');
    setActiveExperimentId(saved.id);
    notify(
      exists
        ? 'Изменения сохранены.'
        : isRepeatCreation
          ? `Запущена попытка${saved.attemptNumber ? ` ${saved.attemptNumber}` : ''} серии «${saved.seriesTitle || saved.title}».`
          : saved.status === 'active'
            ? 'Исследование создано и запущено.'
            : 'Черновик исследования сохранён.',
      'ok',
    );
  };

  const handleCheckinSave = async (payload: LabCheckinSavePayload) => {
    const saved = await recordDailyLog(
      payload.experimentId,
      payload.date,
      {
        ...(payload.dependentValue !== undefined ? { dependentValue: payload.dependentValue } : {}),
        independentValues: payload.independentValues || {},
        ...(payload.notes ? { notes: payload.notes } : {}),
        ...(payload.sources ? { sources: payload.sources } : {}),
        confounders: Array.isArray(payload.confounders) ? payload.confounders : [],
      },
      { merge: false },
    );
    if (!saved) throw new Error('Не удалось сохранить замер.');
  };

  const handleCheckinDelete = async (experimentId: string, date: string) => {
    const saved = await deleteDailyLog(experimentId, date);
    if (!saved) throw new Error('Не удалось удалить замер.');
  };

  const handleSetStatus = async (experimentId: string, status: ExperimentStatus) => {
    const updated = await setExperimentStatus(experimentId, status);
    if (updated) {
      notify(`Статус: ${EXPERIMENT_STATUS_LABELS[updated.status] || updated.status}.`, 'ok');
    } else {
      notify('Не удалось изменить статус исследования.', 'error');
    }
  };

  const handleDuplicate = async (experimentId: string) => {
    const copy = await duplicateExperiment(experimentId);
    if (copy) {
      notify(`Создана копия-черновик «${copy.title}».`, 'ok');
    } else {
      notify('Не удалось дублировать исследование.', 'error');
    }
  };

  const handleDeleteExperiment = async (experiment: Experiment) => {
    const success = await deleteExperiment(experiment.id);
    if (success) {
      setActiveExperimentId((prev) => (prev === experiment.id ? null : prev));
      notify(`Исследование «${experiment.title}» удалено.`, 'info');
    } else {
      notify('Не удалось удалить исследование.', 'error');
    }
  };

  const handleDeleteFromList = (experiment: Experiment) => {
    const logsCount = Object.keys(experiment.dailyLogs || {}).length;
    const ok = window.confirm(
      `Удалить исследование «${experiment.title}»${logsCount ? ` и все его замеры (${logsCount})` : ''}? Это действие нельзя отменить.`,
    );
    if (ok) void handleDeleteExperiment(experiment);
  };

  const handleDeleteFinalLog = async (experimentId: string, date: string) => {
    const ok = window.confirm(
      `Удалить замер за ${formatLongDate(date)}? Это действие нельзя отменить.`,
    );
    if (!ok) return;
    try {
      await handleCheckinDelete(experimentId, date);
      notify(`Замер за ${formatLongDate(date)} удалён.`, 'info');
    } catch (err: any) {
      notify(err?.message || 'Не удалось удалить замер.', 'error');
    }
  };

  /**
   * Детерминированный разбор: сервер сам считает статистику, ИИ только
   * комментирует готовые числа. Сохраняем вывод с провайдером, датой и
   * версией данных; при изменении данных экран покажет, что разбор устарел.
   */
  const analyzeExperiment = async (
    experimentId: string,
    options: { kind?: 'experiment' | 'series' } = {},
  ): Promise<ApplyResult> => {
    const current = experimentsRef.current.find((item) => item.id === experimentId);
    if (!current) {
      return { ok: false, message: 'Исследование не найдено — возможно, оно уже удалено.' };
    }
    if (analyzingId) {
      return { ok: false, message: 'Дождитесь окончания текущего разбора.' };
    }
    const wantSeries = options.kind === 'series';
    const seriesAttempts = wantSeries
      ? collectSeriesAttempts(experimentsRef.current, current)
      : [];
    setAnalyzingId(experimentId);
    try {
      const res = await apiFetch('/api/ai/experiment-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          experiment: current,
          userProfile: userRef.current,
          ...(wantSeries
            ? {
                kind: 'series',
                seriesAttempts,
                ...(current.seriesId ? { seriesId: current.seriesId } : {}),
                today,
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          String(data?.message || data?.error || `Не удалось получить разбор (HTTP ${res.status}).`),
        );
      }
      const summary = String(data?.summary || '').trim().slice(0, 2000);
      const statsText = String(data?.statsText || '').trim().slice(0, 2000);
      if (!summary && !statsText) {
        throw new Error('Сервер не вернул разбор по данным.');
      }
      const allowedVerdicts = ['supports', 'against', 'unclear', 'insufficient'];
      const verdict = allowedVerdicts.includes(String(data?.verdict))
        ? (data.verdict as ExperimentAiConclusion['verdict'])
        : undefined;
      const warningsRaw = Array.isArray(data?.warnings)
        ? data.warnings
        : Array.isArray(data?.stats?.warnings)
          ? data.stats.warnings
          : [];
      const warnings = warningsRaw.map((item: unknown) => String(item)).filter(Boolean).slice(0, 20);
      const calculatedAt =
        typeof data?.calculatedAt === 'string' && data.calculatedAt
          ? data.calculatedAt
          : new Date().toISOString();
      const provider =
        typeof data?.aiProvider === 'string' && data.aiProvider ? data.aiProvider : 'heuristic';
      const conclusionKind: 'experiment' | 'series' =
        data?.kind === 'series' ? 'series' : 'experiment';
      const conclusion: ExperimentAiConclusion = {
        id: newLabId('ai'),
        summary: summary || statsText,
        statsText,
        recommendations: data?.recommendations
          ? String(data.recommendations).trim().slice(0, 2000)
          : undefined,
        provider,
        calculatedAt,
        dataVersion: typeof data?.dataVersion === 'string' ? data.dataVersion : undefined,
        kind: conclusionKind,
        ...(verdict ? { verdict } : {}),
        ...(Array.isArray(warnings) && warnings.length ? { warnings } : {}),
        ...(typeof data?.correlationDetected === 'boolean'
          ? { correlationDetected: data.correlationDetected }
          : {}),
        ...(typeof data?.effectPercent === 'number' && Number.isFinite(data.effectPercent)
          ? { effectPercent: data.effectPercent }
          : {}),
        ...(data?.stats && typeof data.stats === 'object' ? { stats: data.stats } : {}),
      };

      const latest = experimentsRef.current.find((item) => item.id === experimentId) || current;
      const history = Array.isArray(latest.aiConclusions) ? latest.aiConclusions : [];
      const next: Experiment = {
        ...latest,
        aiConclusions: [conclusion, ...history].slice(0, 20),
      };
      const saved = await upsertExperiment(next);
      if (!saved) throw new Error('Не удалось сохранить разбор в исследовании.');

      const isSeriesConclusion = conclusionKind === 'series';
      const message =
        provider !== 'heuristic'
          ? isSeriesConclusion
            ? 'ИИ-сравнение попыток сохранено в исследовании.'
            : 'ИИ-разбор сохранён в исследовании.'
          : isSeriesConclusion
            ? 'Сравнение попыток по реальным данным сохранено: ИИ-провайдер не ответил, показана детерминированная статистика.'
            : 'Разбор по реальным данным сохранён: ИИ-провайдер не ответил, показана детерминированная статистика.';
      notify(message, 'ok');
      return { ok: true, experimentId, message };
    } catch (err: any) {
      const message = err?.message || 'Не удалось выполнить разбор исследования.';
      notify(message, 'error');
      return { ok: false, message };
    } finally {
      setAnalyzingId(null);
    }
  };

  /**
   * Применение подтверждённого действия ИИ. Удаление здесь невозможно:
   * таких типов действий просто нет.
   */
  const applyAiAction = async (action: LabAiAction): Promise<ApplyResult> => {
    if (!action || typeof action !== 'object') {
      return { ok: false, message: 'Некорректное действие.' };
    }

    if (action.type === 'create_experiment') {
      const draft = action.experiment as unknown as Partial<Experiment>;
      const bundleId = draft.bundleId || (draft.bundleTitle ? newLabId('bnd') : undefined);
      const saved = await createExperiment({
        ...draft,
        ...(bundleId ? { bundleId } : {}),
        id: undefined,
        createdAt: undefined,
        updatedAt: undefined,
        completedAt: undefined,
        archivedAt: undefined,
        baselineValue: undefined,
        aiConclusion: null,
        aiConclusions: undefined,
        dailyLogs: {},
        reminders: { enabled: true, time: '20:00' },
        phases: undefined,
      });
      if (!saved) return { ok: false, message: 'Не удалось создать исследование.' };
      setTab('experiments');
      return {
        ok: true,
        experimentId: saved.id,
        message: `Создано исследование «${saved.title}»${saved.status === 'draft' ? ' (черновик)' : ''}${
          saved.bundleTitle ? ` в пакете «${saved.bundleTitle}»` : ''
        }.`,
      };
    }

    if (action.type === 'update_experiment') {
      const current = experimentsRef.current.find((item) => item.id === action.experimentId);
      if (!current) {
        return { ok: false, message: 'Исследование не найдено — возможно, оно уже удалено.' };
      }
      const patch = action.patch || {};
      const timingChanged =
        patch.design !== undefined ||
        patch.startDate !== undefined ||
        patch.endDate !== undefined ||
        patch.durationDays !== undefined ||
        patch.baselineDays !== undefined;

      let merged: Partial<Experiment> = { ...current, ...patch };
      if (timingChanged) {
        const design = patch.design || current.design || 'continuous';
        const startDate = patch.startDate || current.startDate;
        let durationDays = current.durationDays;
        let endDate = current.endDate;
        if (patch.endDate) {
          endDate = patch.endDate;
          durationDays = Math.max(1, daysBetweenKeys(startDate, endDate) + 1);
        } else if (patch.durationDays || patch.startDate || patch.design) {
          durationDays = Math.max(
            1,
            Math.min(365, Math.round(patch.durationDays ?? current.durationDays ?? 1)),
          );
          endDate = addDaysToKey(startDate, durationDays - 1);
        }
        let baselineDays: number;
        if (patch.baselineDays !== undefined) {
          baselineDays = Math.max(0, Math.min(durationDays, Math.round(patch.baselineDays)));
        } else if (patch.design && patch.design !== current.design) {
          baselineDays = design === 'continuous' ? 0 : defaultBaselineDays(design, durationDays);
        } else {
          baselineDays =
            current.baselineDays !== undefined
              ? Math.max(0, Math.min(durationDays, current.baselineDays))
              : design === 'continuous'
                ? 0
                : defaultBaselineDays(design, durationDays);
        }
        merged = {
          ...merged,
          design,
          startDate,
          endDate,
          durationDays,
          baselineDays,
          phases: undefined,
        };
      }
      if (patch.status === 'completed' && !merged.completedAt) {
        merged.completedAt = new Date().toISOString();
      }
      const saved = await upsertExperiment(merged);
      if (!saved) return { ok: false, message: 'Не удалось обновить исследование.' };
      return {
        ok: true,
        experimentId: saved.id,
        message: `Исследование «${saved.title}» обновлено.`,
      };
    }

    if (action.type === 'log_checkin') {
      const current = experimentsRef.current.find((item) => item.id === action.experimentId);
      if (!current) {
        return { ok: false, message: 'Исследование не найдено — возможно, оно уже удалено.' };
      }
      const date = action.date && /^\d{4}-\d{2}-\d{2}$/.test(action.date) ? action.date : today;
      if (!isExperimentDay(current, date)) {
        return {
          ok: false,
          message: `Дата ${formatLongDate(date)} вне периода исследования «${current.title}».`,
        };
      }
      const sources: Record<string, 'ai'> = {};
      if (action.dependentValue !== undefined) sources.outcome = 'ai';
      const independentValues = action.independentValues || {};
      for (const metric of current.independentMetrics || []) {
        const key = metric.id || metric.name;
        if (Object.prototype.hasOwnProperty.call(independentValues, key)) sources[key] = 'ai';
      }
      const confounders = Array.isArray(action.confounders) ? action.confounders : [];
      const log: Partial<ExperimentDailyLog> = {
        ...(action.dependentValue !== undefined ? { dependentValue: action.dependentValue } : {}),
        independentValues,
        ...(action.notes ? { notes: action.notes } : {}),
        ...(Object.keys(sources).length ? { sources } : {}),
        ...(confounders.length ? { confounders } : {}),
      };
      if (
        log.dependentValue === undefined &&
        !Object.keys(independentValues).length &&
        !log.notes &&
        !confounders.length
      ) {
        return { ok: false, message: 'В действии нет ни одного значения для замера.' };
      }
      const saved = await recordDailyLog(current.id, date, log, { merge: true });
      if (!saved) return { ok: false, message: 'Не удалось сохранить замер.' };
      return {
        ok: true,
        experimentId: saved.id,
        message: `Замер за ${formatLongDate(date)} сохранён в «${saved.title}».`,
      };
    }

    if (action.type === 'create_metric') {
      const metric = action.metric;
      if (!metric || !metric.name) {
        return { ok: false, message: 'Не указано название показателя.' };
      }
      if (
        customMetricsRef.current.some(
          (item) => item.name.trim().toLowerCase() === metric.name.trim().toLowerCase(),
        )
      ) {
        return { ok: false, message: `Показатель «${metric.name}» уже есть.` };
      }
      const created = await createMetric({
        name: metric.name,
        unit: metric.unit,
        category: metric.category,
        trackingType: metric.trackingType,
        description: metric.description,
        isLowerBetter: metric.isLowerBetter,
        alsoInBodyProgress: Boolean(metric.alsoInBodyProgress),
        values: {},
      });
      if (!created) return { ok: false, message: 'Не удалось создать показатель.' };
      let linkedToProgress = false;
      if (created.alsoInBodyProgress && created.trackingType !== 'boolean' && updateUser) {
        const profile = normalizeBodyProfile(userRef.current.bodyProfile);
        const added = addBodyCustomMetric(profile, {
          name: created.name,
          unit: created.unit,
          isLowerBetter: Boolean(created.isLowerBetter),
        });
        if (added.metric) {
          updateUser({ bodyProfile: added.profile });
          linkedToProgress = true;
        }
      }
      return {
        ok: true,
        message: linkedToProgress
          ? `Показатель «${created.name}» создан и добавлен в «Прогресс → Своё тело».`
          : `Показатель «${created.name}» создан.`,
      };
    }

    if (action.type === 'analyze_experiment') {
      return analyzeExperiment(action.experimentId);
    }

    return { ok: false, message: 'Это действие не изменяет данные.' };
  };

  const statsByExperiment = useMemo(() => {
    const map: Record<string, ReturnType<typeof computeExperimentStats>> = {};
    for (const experiment of safeExperiments) {
      map[experiment.id] = computeExperimentStats(experiment, { today });
    }
    return map;
  }, [safeExperiments, today]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const experiment of safeExperiments) {
      for (const tag of experiment.tags || []) {
        if (tag) set.add(tag);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ru'));
  }, [safeExperiments]);

  const filteredExperiments = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return safeExperiments.filter((experiment) => {
      if (statusFilter !== 'all' && experiment.status !== statusFilter) return false;
      if (tagFilter !== 'all' && !(experiment.tags || []).includes(tagFilter)) return false;
      if (!query) return true;
      const haystack = [
        experiment.title,
        experiment.hypothesis,
        experiment.notes || '',
        experiment.dependentMetric?.name || '',
        ...(experiment.independentMetrics || []).map((metric) => metric.name),
        ...(experiment.tags || []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [safeExperiments, statusFilter, tagFilter, searchQuery]);

  const filtersActive = statusFilter !== 'all' || tagFilter !== 'all' || searchQuery.trim() !== '';
  const resetFilters = () => {
    setStatusFilter('all');
    setTagFilter('all');
    setSearchQuery('');
  };

  const activeExperiment = activeExperimentId
    ? safeExperiments.find((item) => item.id === activeExperimentId) || null
    : null;

  useEffect(() => {
    if (activeExperimentId && !activeExperiment) {
      setActiveExperimentId(null);
    }
  }, [activeExperimentId, activeExperiment]);

  const activeSeriesAttempts = useMemo(
    () => (activeExperiment ? collectSeriesAttempts(safeExperiments, activeExperiment) : []),
    [activeExperiment, safeExperiments],
  );

  const checkinExperiments = useMemo(() => {
    if (!checkin) return [];
    return checkin.ids
      .map((id) => safeExperiments.find((item) => item.id === id))
      .filter((item): item is Experiment => Boolean(item));
  }, [checkin, safeExperiments]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: safeExperiments.length };
    for (const status of EXPERIMENT_STATUSES) counts[status] = 0;
    for (const experiment of safeExperiments) counts[experiment.status] += 1;
    return counts;
  }, [safeExperiments]);

  return (
    <div className="space-y-4 pb-20 animate-fade-in">
      {/* Шапка раздела */}
      <div
        id="tour-lab-banner"
        className="p-4 rounded-2xl bg-gradient-to-r from-cyan-950/50 via-slate-900 to-indigo-950/40 border border-cyan-500/30 shadow-lg"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400 shrink-0">
              <FlaskConical className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold text-white">Лаборатория N=1</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
                  Проверка на себе
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                Гибкие исследования, свои показатели и честная статистика — только по реальным замерам.
                ИИ помогает оформить и объяснить, но ничего не меняет без вашего подтверждения.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-lab-guide-button
              onClick={() => switchTab('guide')}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 text-slate-200 border border-slate-700 hover:border-cyan-500/50 hover:text-cyan-200 transition flex items-center gap-1.5"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Как это работает
            </button>
            <button
              type="button"
              onClick={focusAiInput}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 transition flex items-center gap-1.5 shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Спросить ИИ
            </button>
          </div>
        </div>
      </div>

      {/* Подразделы */}
      <div
        role="tablist"
        aria-label="Разделы лаборатории"
        className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 bg-slate-900/80 rounded-xl border border-slate-800"
      >
        {TABS.map((item) => {
          const active = tab === item.id;
          const count =
            item.id === 'experiments'
              ? safeExperiments.length
              : item.id === 'metrics'
                ? safeCustomMetrics.length
                : null;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              id={item.domId}
              onClick={() => switchTab(item.id)}
              className={`py-2 px-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                active
                  ? 'bg-gradient-to-r from-cyan-500/20 to-indigo-500/20 text-cyan-300 border border-cyan-500/30'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
              {count !== null && count > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Экран исследования вместо списка */}
      {tab === 'experiments' && activeExperiment ? (
        <LabExperimentScreen
          experiment={activeExperiment}
          labData={labData}
          today={today}
          aiAvailable={aiReady}
          analyzing={analyzingId === activeExperiment.id}
          onBack={() => setActiveExperimentId(null)}
          onCheckin={(experimentId, date) => openCheckin([experimentId], date || today)}
          onEdit={(experiment) => openEditExperiment(experiment)}
          onDuplicate={(experimentId) => void handleDuplicate(experimentId)}
          onSetStatus={(experimentId, status) => void handleSetStatus(experimentId, status)}
          onDelete={(experiment) => void handleDeleteExperiment(experiment)}
          onDeleteLog={(experimentId, date) => void handleDeleteFinalLog(experimentId, date)}
          onAnalyze={(experiment) => void analyzeExperiment(experiment.id)}
          seriesAttempts={activeSeriesAttempts}
          onRepeat={(experiment) => openRepeatWizard(experiment)}
          onOpenAttempt={(experimentId) => openExperiment(experimentId)}
          onAnalyzeSeries={(experiment) => void analyzeExperiment(experiment.id, { kind: 'series' })}
          onOpenProgress={progressOpener}
          onNotify={notify}
        />
      ) : tab === 'overview' ? (
        <div className="space-y-4">
          <LabOverview
            experiments={safeExperiments}
            customMetrics={safeCustomMetrics}
            labData={labData}
            today={today}
            sync={sync}
            onRefresh={() => void refresh()}
            onNewExperiment={() => openNewExperiment()}
            onCheckin={(ids, date) => openCheckin(ids, date || today)}
            onOpenExperiment={openExperiment}
            onGoTab={switchTab}
          />
          <LabIdeasPanel
            user={safeUser}
            labData={labData}
            today={today}
            aiAvailable={aiReady}
            onLaunchSelected={handleCreateBatch}
            onConfigureIdea={openIdeaWizard}
            onNotify={notify}
          />
          <LabAiComposer
            user={safeUser}
            experiments={safeExperiments}
            customMetrics={safeCustomMetrics}
            labData={labData}
            today={today}
            aiAvailable={aiReady}
            onApplyAction={applyAiAction}
            onOpenExperiment={openExperiment}
            onNotify={notify}
          />
        </div>
      ) : tab === 'metrics' ? (
        <LabMetrics
          user={safeUser}
          customMetrics={safeCustomMetrics}
          onUpdateUser={updateUser}
          onCreateMetric={createMetric}
          onUpsertMetric={upsertMetric}
          onDeleteMetric={deleteMetric}
          onRecordMetricValue={recordMetricValue}
          onDeleteMetricValue={deleteMetricValue}
          onOpenProgress={progressOpener}
          onNotify={notify}
        />
      ) : tab === 'links' ? (
        <LabLinks
          experiments={safeExperiments}
          customMetrics={safeCustomMetrics}
          today={today}
          labData={labData}
          onOpenExperiment={openExperiment}
          onGoMetrics={() => switchTab('metrics')}
        />
      ) : tab === 'guide' ? (
        <LabGuidePanel
          onNewExperiment={() => openNewExperiment()}
          onGoTab={(next) => switchTab(next)}
        />
      ) : (
        <div id="tour-lab-experiments" className="space-y-4">
          {/* Заголовок и создание */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                Исследования ({filteredExperiments.length}
                {filtersActive ? ` из ${safeExperiments.length}` : ''})
              </h3>
              <p className="text-[10px] text-slate-500 mt-0.5">
                Гипотеза → факторы → ежедневные замеры → честный вывод. Всё можно изменить или остановить.
              </p>
            </div>
            <button
              type="button"
              id="lab-new-experiment"
              onClick={() => openNewExperiment()}
              className="text-xs font-bold px-3 py-1.5 rounded-xl bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition flex items-center gap-1 shadow-md shadow-cyan-500/20"
            >
              <Plus className="w-3.5 h-3.5" />
              Новое исследование
            </button>
          </div>

          {/* Шаблоны быстрого старта */}
          <div className="p-3 rounded-2xl bg-[#0e141b] border border-slate-800 space-y-2">
            <div className="text-[10px] uppercase font-bold text-slate-500">
              Быстрый старт из шаблона — откроется в мастере, можно поправить под себя
            </div>
            <div className="flex flex-wrap gap-1.5">
              {EXPERIMENT_TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => openNewExperiment(template.id)}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-900 text-slate-300 border border-slate-700 hover:border-cyan-500/50 hover:text-cyan-200 transition text-left"
                >
                  {template.title}
                </button>
              ))}
            </div>
          </div>

          {/* Фильтры */}
          {safeExperiments.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 p-3 rounded-2xl bg-[#0e141b] border border-slate-800">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  aria-label="Поиск исследований"
                  placeholder="Поиск по названию, гипотезе, фактору, тегу"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
                aria-label="Фильтр по статусу"
                className="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
              >
                <option value="all">Все статусы ({statusCounts.all})</option>
                {EXPERIMENT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {EXPERIMENT_STATUS_LABELS[status]} ({statusCounts[status]})
                  </option>
                ))}
              </select>
              {allTags.length > 0 && (
                <select
                  value={tagFilter}
                  onChange={(event) => setTagFilter(event.target.value)}
                  aria-label="Фильтр по тегу"
                  className="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                >
                  <option value="all">Все теги</option>
                  {allTags.map((tag) => (
                    <option key={tag} value={tag}>
                      #{tag}
                    </option>
                  ))}
                </select>
              )}
              {filtersActive && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-slate-300 bg-slate-800 border border-slate-700 hover:bg-slate-700 transition"
                >
                  Сбросить
                </button>
              )}
            </div>
          )}

          {/* Пустые состояния */}
          {safeExperiments.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-700 bg-[#0e141b] p-6 text-center space-y-2.5">
              <FlaskConical className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-300">Пока нет ни одного исследования</p>
              <p className="text-[11px] text-slate-500 max-w-md mx-auto leading-relaxed">
                Выберите шаблон выше или создайте своё N=1-исследование: укажите гипотезу, результат и
                факторы. Приложение будет считать только по вашим реальным замерам и честно скажет, если
                данных пока мало.
              </p>
              <button
                type="button"
                onClick={() => openNewExperiment()}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Создать исследование
              </button>
            </div>
          )}

          {safeExperiments.length > 0 && filteredExperiments.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-700 bg-[#0e141b] p-5 text-center space-y-2">
              <p className="text-xs font-semibold text-slate-300">Ничего не найдено по фильтрам</p>
              <p className="text-[11px] text-slate-500">
                Измените запрос или сбросьте фильтры, чтобы увидеть все исследования.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 transition"
              >
                Сбросить фильтры
              </button>
            </div>
          )}

          {/* Список исследований */}
          {filteredExperiments.length > 0 && (
            <div className="space-y-3">
              {filteredExperiments.map((experiment) => {
                const stats = statsByExperiment[experiment.id] || computeExperimentStats(experiment, { today });
                const percent = progressPercent(experiment, stats);
                const canCheckinToday = isExperimentDay(experiment, today);
                const resultPreview =
                  stats.outcome.n > 0 && stats.outcome.overall
                    ? `среднее ${formatRuNumber(stats.outcome.overall.mean, 2)} ${stats.outcome.unit}`.trim()
                    : 'замеров пока нет';
                const factorNames = (experiment.independentMetrics || []).map((metric) => metric.name);
                return (
                  <div
                    key={experiment.id}
                    className="p-4 rounded-2xl bg-[#0e141b] border border-slate-800/90 hover:border-slate-700 transition space-y-3"
                    data-experiment-id={experiment.id}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <LabBadge tone={STATUS_BADGE_TONES[experiment.status]}>
                            {EXPERIMENT_STATUS_LABELS[experiment.status] || experiment.status}
                          </LabBadge>
                          <LabBadge tone="violet">
                            {EXPERIMENT_DESIGN_LABELS[experiment.design || 'continuous']}
                          </LabBadge>
                          {experiment.bundleTitle && (
                            <LabBadge tone="slate">
                              <Layers className="w-2.5 h-2.5" />
                              Пакет: {experiment.bundleTitle}
                            </LabBadge>
                          )}
                          {(experiment.seriesTitle || experiment.seriesId || experiment.repeatOf) && (
                            <LabBadge tone="violet">
                              <Repeat2 className="w-2.5 h-2.5" />
                              {experiment.seriesTitle || 'Серия'}
                              {experiment.attemptNumber ? ` · попытка ${experiment.attemptNumber}` : ''}
                            </LabBadge>
                          )}
                          {experiment.linkedCycleId && (
                            <LabBadge tone="emerald">
                              <Layers className="w-2.5 h-2.5" />
                              Цикл: {experiment.linkedCycleId}
                            </LabBadge>
                          )}
                          {stats.insufficientData && (
                            <LabBadge tone="amber">данных пока мало</LabBadge>
                          )}
                          {(experiment.tags || []).map((tag) => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded-full text-[10px] bg-slate-800 text-slate-300 border border-slate-700"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                        <h4 className="mt-1.5">
                          <button
                            type="button"
                            onClick={() => openExperiment(experiment.id)}
                            className="text-left text-sm font-bold text-white hover:text-cyan-300 transition leading-snug"
                          >
                            {experiment.title}
                          </button>
                        </h4>
                        {experiment.hypothesis && (
                          <p className="text-[11px] text-slate-400 mt-1 italic leading-relaxed line-clamp-2">
                            «{experiment.hypothesis}»
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[11px] font-bold text-cyan-300">
                          {formatShortDate(experiment.startDate)} — {formatShortDate(experiment.endDate, true)}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {stats.elapsedDays} из {stats.durationDays} дн · {stats.durationDays} дн период
                        </div>
                        <div className="h-1.5 w-28 ml-auto mt-1 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400"
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="px-2 py-0.5 rounded bg-cyan-950/70 text-cyan-200 border border-cyan-800/60 font-semibold">
                        🎯 {experiment.dependentMetric.name}
                        {experiment.dependentMetric.unit ? ` (${experiment.dependentMetric.unit})` : ''}
                      </span>
                      {factorNames.length > 0 ? (
                        factorNames.map((name) => (
                          <span
                            key={name}
                            className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700"
                          >
                            {name}
                          </span>
                        ))
                      ) : (
                        <span className="text-slate-500">факторы не заданы</span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px]">
                      <div className="p-2 rounded-lg bg-slate-950/60 border border-slate-800">
                        <div className="text-slate-500">Результат</div>
                        <div className="text-slate-200 font-bold truncate">{resultPreview}</div>
                      </div>
                      <div className="p-2 rounded-lg bg-slate-950/60 border border-slate-800">
                        <div className="text-slate-500">Замеров</div>
                        <div className="text-slate-200 font-bold">
                          {stats.outcome.n} / {stats.durationDays} дн
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-slate-950/60 border border-slate-800">
                        <div className="text-slate-500">Соблюдение</div>
                        <div className="text-slate-200 font-bold">
                          {stats.adherencePercent === null
                            ? '—'
                            : `${formatRuNumber(stats.adherencePercent, 0)}%`}
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-slate-950/60 border border-slate-800">
                        <div className="text-slate-500">Дизайн</div>
                        <div className="text-slate-200 font-bold truncate">
                          {EXPERIMENT_DESIGNS.includes(experiment.design || 'continuous')
                            ? EXPERIMENT_DESIGN_LABELS[experiment.design || 'continuous']
                            : experiment.design}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
                      <button
                        type="button"
                        onClick={() => openExperiment(experiment.id)}
                        className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25 transition flex items-center gap-1"
                      >
                        Открыть
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openCheckin([experiment.id], today)}
                        disabled={!canCheckinToday}
                        title={
                          canCheckinToday
                            ? 'Отметить замер за сегодня'
                            : 'Сегодня вне периода исследования — откройте календарь на экране исследования'
                        }
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 disabled:opacity-40 transition flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {experiment.dailyLogs?.[today] ? 'Изменить замер' : 'Чек-ин'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openRepeatWizard(experiment)}
                        aria-label={`Повторить исследование «${experiment.title}»`}
                        title="Повторить (новая попытка серии с изменяемым протоколом)"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-violet-300 hover:bg-slate-800 transition"
                      >
                        <Repeat2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDuplicate(experiment.id)}
                        aria-label={`Дублировать исследование «${experiment.title}»`}
                        title="Дублировать (копия откроется черновиком)"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-slate-800 transition"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <select
                        value={experiment.status}
                        onChange={(event) =>
                          void handleSetStatus(experiment.id, event.target.value as ExperimentStatus)
                        }
                        aria-label={`Статус исследования «${experiment.title}»`}
                        className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
                      >
                        {EXPERIMENT_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {EXPERIMENT_STATUS_LABELS[status]}
                          </option>
                        ))}
                      </select>
                      <span className="flex-1" />
                      <button
                        type="button"
                        onClick={() => handleDeleteFromList(experiment)}
                        aria-label={`Удалить исследование «${experiment.title}»`}
                        title="Удалить исследование (только вручную)"
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Мастер создания/редактирования/повтора/цикла/темы */}
      {wizard && (
        <LabExperimentWizard
          key={
            wizard.initial?.id ||
            (wizard.repeatFrom ? `repeat:${wizard.repeatFrom.id}` : '') ||
            (wizard.prefill ? `idea:${wizard.prefill.id}` : '') ||
            (wizard.linkedCycle ? `cycle:${wizard.linkedCycle.id}` : '') ||
            wizard.templateId ||
            'new'
          }
          initial={wizard.initial}
          initialTemplateId={wizard.templateId}
          repeatFrom={wizard.repeatFrom}
          repeatContext={wizard.repeatContext}
          linkedCycle={wizard.linkedCycle}
          prefill={wizard.prefill}
          protocolProfileId={wizard.protocolProfileId}
          mode={wizard.mode}
          today={today}
          labData={labData}
          onClose={closeWizard}
          onSubmit={handleWizardSubmit}
        />
      )}

      {/* Ежедневный чек-ин */}
      {checkin && checkinExperiments.length > 0 && (
        <LabCheckinModal
          key={`${checkin.ids.join(',')}|${checkin.date}`}
          experiments={checkinExperiments}
          initialDate={checkin.date}
          today={today}
          labData={labData}
          onClose={() => setCheckin(null)}
          onSave={handleCheckinSave}
          onDeleteLog={handleCheckinDelete}
          onSaved={(savedCount, removedCount) => {
            const parts: string[] = [];
            if (savedCount > 0) parts.push(`сохранено замеров: ${savedCount}`);
            if (removedCount > 0) parts.push(`удалено замеров: ${removedCount}`);
            if (parts.length) notify(parts.join(' · '), 'ok');
          }}
        />
      )}

      {/* Тост */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-24 left-1/2 -translate-x-1/2 z-[70] max-w-[92vw] px-4 py-2.5 rounded-xl border shadow-2xl text-xs font-semibold flex items-start gap-2 ${TOAST_STYLES[toast.tone]}`}
        >
          {toast.tone === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : toast.tone === 'info' ? (
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="leading-relaxed">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Закрыть уведомление"
            className="ml-1 opacity-70 hover:opacity-100"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
};
