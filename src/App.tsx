import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { TelegramHeader } from './components/TelegramHeader';
import { Navigation, NavTab } from './components/Navigation';
import type { NutritionOpenRequest, NutritionSubTab } from './lib/nutritionTabs';
import { WorkoutsHub } from './components/WorkoutsHub';
import { WorkoutProgressPrompt } from './components/WorkoutProgressPrompt';
import { PerformanceEntryModal } from './components/PerformanceEntryModal';

/**
 * Экраны и тяжёлые модалки грузим по требованию: в стартовый бандл попадает
 * только то, что нужно для первого экрана («Тренировки»), остальное подтягивается
 * при переходе. Вместе с разделением вендоров это заметно ускоряет первый запуск.
 */
const AiWorkoutLive = lazy(() =>
  import('./components/AiWorkoutLive').then(m => ({ default: m.AiWorkoutLive })),
);
const StatsView = lazy(() => import('./components/StatsView').then(m => ({ default: m.StatsView })));
const SportsRanks = lazy(() => import('./components/SportsRanks').then(m => ({ default: m.SportsRanks })));
const FriendBattles = lazy(() => import('./components/FriendBattles').then(m => ({ default: m.FriendBattles })));
const DisciplineTracker = lazy(() =>
  import('./components/DisciplineTracker').then(m => ({ default: m.DisciplineTracker })),
);
const ProfileView = lazy(() => import('./components/ProfileView').then(m => ({ default: m.ProfileView })));
const FullWorkoutModal = lazy(() =>
  import('./components/FullWorkoutModal').then(m => ({ default: m.FullWorkoutModal })),
);
const NutritionSleepTracker = lazy(() =>
  import('./components/NutritionSleepTracker').then(m => ({ default: m.NutritionSleepTracker })),
);
const TodayView = lazy(() =>
  import('./components/TodayView').then(m => ({ default: m.TodayView })),
);
const GlobalAiChatModal = lazy(() =>
  import('./components/GlobalAiChatModal').then(m => ({ default: m.GlobalAiChatModal })),
);
const ResearchLabView = lazy(() =>
  import('./components/ResearchLabView').then(m => ({ default: m.ResearchLabView })),
);
const PeriodizationView = lazy(() =>
  import('./components/PeriodizationView').then(m => ({ default: m.PeriodizationView })),
);
const AiSettingsModal = lazy(() =>
  import('./components/AiSettingsModal').then(m => ({ default: m.AiSettingsModal })),
);
const InteractiveTour = lazy(() =>
  import('./components/InteractiveTour').then(m => ({ default: m.InteractiveTour })),
);

/** Заглушка на время подгрузки экрана. */
const ScreenLoader: React.FC = () => (
  <div className="flex-1 flex items-center justify-center py-16 text-slate-500 text-xs font-mono">
    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping mr-2" />
    загружаю экран…
  </div>
);

const suspense = (node: React.ReactNode) => <Suspense fallback={<ScreenLoader />}>{node}</Suspense>;

import { Bell, Bot, Mic } from 'lucide-react';
import { applyTelegramUi, copyToClipboard, getStartParam, hapticImpact, hapticNotify, setupBackButton, shareToTelegram } from './lib/telegram';
import {
  apiFetch,
  createBattle,
  ensureSession,
  fetchBattles,
  fetchMe,
  importSharedTemplate,
  joinBattle,
  loadCloudState,
  runTelegramBackupAuto,
  saveCloudState,
  updateBattleProgress,
} from './lib/api';
import { getFeatureFlags } from './lib/features';
import { buildUserAiContext, setAiContextProvider } from './lib/aiContext';
import { SPORT_MOVEMENTS, compareResultWithRanks } from './data/ranksData';
import { selectRankGroup } from './data/ranksData';
import { buildGoalRecord, upsertGoal } from './lib/rankWizard';
import {
  buildRankProgressRecord,
  migrateLegacyRankState,
  normalizeRankState,
} from './lib/rankResults';
import {
  applyAutoRecordUpdates,
  backfillProgressFromPersonalRecords,
  bodyWeightAt,
  buildOneRepMaxWorkoutRecord,
  buildPerformanceEntryFromRecord,
  buildRecordMatrix,
  buildWorkoutFromPersonalRecord,
  bodyweightInfoFor,
  canonicalExerciseKey,
  createProgressVariant,
  dateKeyToTimestamp,
  defaultRecordMetric,
  formatDateLabel,
  formatFullDateLabel,
  insertWorkoutByDate,
  mergeProgressVariantRegistry,
  mergeProgressVariants,
  performanceEntrySignature,
  performanceFormatNote,
  performanceStructureSignature,
  resolveProgressVariant,
  resolveProgressVariantForKinds,
  suggestProgressVariantName,
  todayKey,
  variantKindForExercise,
} from './lib/progress';
import { buildSeedProgressVariants } from './lib/progressCatalog';
import { mergeTrainingSessions } from './lib/trainingSessions';
import {
  buildMainTourSteps,
  buildSectionTour,
  isTourDone,
  markTourDone,
  resetAllTours,
  resetTour,
  sectionForTab,
  SECTION_TOUR_IDS,
  TourId,
} from './lib/tours';
import { readLegacyStepLog } from './lib/steps';
import {
  CYCLE_TEMPLATES,
  calculateCycleWeight,
  cycleTemplateById,
  loadActiveCycle,
  loadCustomCycles,
  normalizeCycleTemplate,
  saveActiveCycle,
  saveCustomCycles,
  type ActiveCycle,
} from './lib/cycleTemplates';
import {
  DEFAULT_DISCIPLINE_SETTINGS,
  DISCIPLINE_HABITS,
  buildPenaltyNotice,
  deductionForHabit,
  disciplineIsActive,
  disciplineLevel,
  enabledHabits,
  normalizeDisciplineSettings,
  penaltyDeadline,
  penaltyIsOverdue,
  suggestPenalties,
} from './lib/discipline';

import { 
  UserProfile, 
  WorkoutPlan, 
  WorkoutRecord, 
  FriendBattle, 
  DisciplinePenalty, 
  Achievement,
  DailyNutritionRecord,
  SleepRecord,
  FoodItem,
  PersonalRecord,
  GoalMarathon,
  AiProvidersInfo,
  DisciplineHabitId,
  DisciplineSettings,
  DisciplineEvent,
  KnowledgeNote,
  KnowledgeReminder,
  PerformanceEntry,
  ComplexComponent,
  ProgressVariant,
  ProgressVariantKind,
  ProgressVariantOptions,
  ProgressOpenTarget,
  RankLevel,
  SportMovement,
  SportRankGoal,
} from './types';
import { 
  INITIAL_USER_PROFILE, 
  INITIAL_WORKOUT_PLANS, 
  INITIAL_PAST_WORKOUTS, 
  INITIAL_FRIEND_BATTLES, 
  INITIAL_PENALTIES, 
  INITIAL_ACHIEVEMENTS,
  INITIAL_PERSONAL_RECORDS
} from './data/initialData';
import { sanitizeCustomFoods } from './lib/customFoods';
import { BASE_FOODS_DATABASE } from './data/foodsData';
import { EXERCISE_CATALOG } from './data/exerciseCatalog';
import {
  KNOWLEDGE_REMINDERS_STORAGE_KEY,
  KNOWLEDGE_STORAGE_KEY,
  getDueKnowledgeReminders,
  localDayKey,
  normalizeKnowledgeNote,
  normalizeKnowledgeReminder,
} from './lib/knowledgeBase';
import {
  deviceTimeZone,
  deviceUtcOffsetMinutes,
  localDayKeyOffset,
} from './lib/date';
import {
  newLabId,
  normalizeCustomMetric,
  normalizeExperiment,
} from './lib/labModel';

export default function App() {
  // Navigation
  const [currentTab, setCurrentTab] = useState<NavTab>('today');

  // User Profile (Clean slate initialization check)
  const [user, setUser] = useState<UserProfile>(() => {
    try {
      const saved = localStorage.getItem('getfit_user');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.name === 'Александр' || parsed.telegramUsername === '@alex_fit') {
          localStorage.removeItem('getfit_user');
          localStorage.removeItem('getfit_history');
          localStorage.removeItem('getfit_plans');
          return INITIAL_USER_PROFILE;
        }
        return { ...INITIAL_USER_PROFILE, ...parsed };
      }
      return INITIAL_USER_PROFILE;
    } catch {
      return INITIAL_USER_PROFILE;
    }
  });

  // Workout Plans
  const [workoutPlans, setWorkoutPlans] = useState<WorkoutPlan[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_plans');
      return saved ? JSON.parse(saved) : INITIAL_WORKOUT_PLANS;
    } catch {
      return INITIAL_WORKOUT_PLANS;
    }
  });

  // Workout History
  const [pastWorkouts, setPastWorkouts] = useState<WorkoutRecord[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_history');
      return saved ? JSON.parse(saved) : INITIAL_PAST_WORKOUTS;
    } catch {
      return INITIAL_PAST_WORKOUTS;
    }
  });

  // Friend Battles
  const [battles, setBattles] = useState<FriendBattle[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_battles');
      return saved ? JSON.parse(saved) : INITIAL_FRIEND_BATTLES;
    } catch {
      return INITIAL_FRIEND_BATTLES;
    }
  });

  // Discipline Penalties
  const [penalties, setPenalties] = useState<DisciplinePenalty[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_penalties');
      return saved ? JSON.parse(saved) : INITIAL_PENALTIES;
    } catch {
      return INITIAL_PENALTIES;
    }
  });
  const expiredPenaltiesRef = useRef<Set<string>>(new Set());

  // Achievements
  const [achievements, setAchievements] = useState<Achievement[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_achievements');
      return saved ? JSON.parse(saved) : INITIAL_ACHIEVEMENTS;
    } catch {
      return INITIAL_ACHIEVEMENTS;
    }
  });

  // Nutrition Records
  const [dailyNutritionRecords, setDailyNutritionRecords] = useState<DailyNutritionRecord[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_nutrition');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Sleep Records
  const [sleepRecords, setSleepRecords] = useState<SleepRecord[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_sleep');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Custom Foods
  const [customFoods, setCustomFoods] = useState<FoodItem[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_custom_foods');
      // В старых версиях сюда попадала вся база продуктов. Теперь здесь только
      // свои блюда, а база всегда подмешивается отдельно на экране питания.
      return saved
        ? sanitizeCustomFoods(JSON.parse(saved), BASE_FOODS_DATABASE)
        : [];
    } catch {
      return [];
    }
  });

  // Personal Records
  const [personalRecords, setPersonalRecords] = useState<PersonalRecord[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_records');
      return saved ? JSON.parse(saved) : INITIAL_PERSONAL_RECORDS;
    } catch {
      return INITIAL_PERSONAL_RECORDS;
    }
  });

  // Реестр вариантов прогресса: стабильные id для переименований и объединений.
  const [progressVariants, setProgressVariants] = useState<ProgressVariant[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_progress_variants');
      const parsed = saved ? JSON.parse(saved) : [];
      const local = Array.isArray(parsed) ? parsed : [];
      return mergeProgressVariantRegistry(local, buildSeedProgressVariants());
    } catch {
      return buildSeedProgressVariants();
    }
  });

  // Кардио и комплексы хранятся отдельно от силовых тренировок.
  const [performanceEntries, setPerformanceEntries] = useState<PerformanceEntry[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_performance');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  // Единая история для дисциплины, статистики, циклов и объёма мышц:
  // реальные тренировки + проекции комплексов и кардио.
  const trainingSessions = useMemo(
    () => mergeTrainingSessions(pastWorkouts, performanceEntries, progressVariants, user),
    [pastWorkouts, performanceEntries, progressVariants, user],
  );

  // Saved Custom Workout Templates
  const [customTemplates, setCustomTemplates] = useState<WorkoutPlan[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_custom_templates');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Марафоны целей: теперь в облаке, чтобы бот мог отмечать прогресс
  // по шагам и тренировкам, пока приложение закрыто.
  const [marathons, setMarathons] = useState<GoalMarathon[]>(() => {
    try {
      const saved = localStorage.getItem('getfit_goal_marathons');
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (m: any) =>
          m?.id !== 'marathon_steps_14d' &&
          m?.id !== 'marathon_bench_30d' &&
          !m?.title?.includes('10 000 шагов каждый день') &&
          !m?.title?.includes('Силовой рывок: Жим 120 кг'),
      );
    } catch {
      return [];
    }
  });

  // Заметки и напоминания. Заметки хранятся отдельно от профиля, чтобы
  // облачный слепок не разрастался внутри user и их можно было выгружать.
  const [knowledgeNotes, setKnowledgeNotes] = useState<KnowledgeNote[]>(() => {
    try {
      const saved = localStorage.getItem(KNOWLEDGE_STORAGE_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed)
        ? parsed.map(normalizeKnowledgeNote).filter((note): note is KnowledgeNote => Boolean(note))
        : [];
    } catch {
      return [];
    }
  });

  const [knowledgeReminders, setKnowledgeReminders] = useState<KnowledgeReminder[]>(() => {
    try {
      const saved = localStorage.getItem(KNOWLEDGE_REMINDERS_STORAGE_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed)
        ? parsed
            .map(normalizeKnowledgeReminder)
            .filter((reminder): reminder is KnowledgeReminder => Boolean(reminder))
        : [];
    } catch {
      return [];
    }
  });

  /** Заметки «после тренировки»: показываем сразу после фиксации тренировки. */
  const [postWorkoutNotes, setPostWorkoutNotes] = useState<KnowledgeNote[]>([]);

  const handleSaveCustomTemplate = (template: WorkoutPlan) => {
    setCustomTemplates(prev => {
      const idx = prev.findIndex(t => t.id === template.id);
      let updated: WorkoutPlan[];
      if (idx >= 0) {
        updated = [...prev];
        updated[idx] = template;
      } else {
        updated = [template, ...prev];
      }
      try {
        localStorage.setItem('getfit_custom_templates', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  // Interactive Onboarding Tour state.
  // Автостарт включаем только после гидратации данных: иначе тур успевает
  // открыться на пустом экране и показывает не те разделы.
  const [activeTour, setActiveTour] = useState<TourId | null>(null);
  /** Прохождение туров хранится по пользователю: в облаке один аккаунт — один набор. */
  const [userId, setUserId] = useState<string | null>(null);
  /** Перерисовывает статусы в профиле после сброса или повторного прохождения. */
  const [tourStateVersion, setTourStateVersion] = useState(0);
  /** Пользователь открыл марафоны: для них тур запускается не по вкладке, а по под-вкладке. */
  const [marathonsOpened, setMarathonsOpened] = useState(false);
  const autoTourStartedRef = useRef(false);
  const autoSectionTourRef = useRef<string | null>(null);

  // Отчёт по периодам — модальное окно внутри «Прогресса», не отдельная вкладка
  const [isStatsOpen, setIsStatsOpen] = useState(false);
  /** Сигнал для WorkoutsHub: открыть библиотеку шаблонов после импорта по ссылке. */
  const [templateOpenSignal, setTemplateOpenSignal] = useState(0);
  /** Сигнал для WorkoutsHub: открыть под-вкладку «Прогресс». */
  const [progressOpenSignal, setProgressOpenSignal] = useState(0);
  /** Запрос из «Циклов»: открыть в Лаборатории исследование выбранного цикла. */
  const [labCycleRequest, setLabCycleRequest] = useState<{
    cycle: import('./types').TrainingBlock;
    nonce: number;
  } | null>(null);
  /** Полный ручной ввод тренировки доступен из «Прогресса» и «Тренировок». */
  const [isFullWorkoutOpen, setIsFullWorkoutOpen] = useState(false);
  /** Черновик ИИ для полной тренировки: форма открывается заполненной. */
  const [fullWorkoutDraft, setFullWorkoutDraft] = useState<
    import('./lib/entryParser').ParsedEntryDraft | undefined
  >();
  /** После объёмной тренировки предлагаем, что открыть в «Прогрессе». */
  const [workoutProgressPrompt, setWorkoutProgressPrompt] = useState<WorkoutRecord | null>(null);
  /** Черновик ИИ, если в форме тренировки распознан комплекс/кардио. */
  const [globalPerformanceDraft, setGlobalPerformanceDraft] = useState<
    import('./lib/entryParser').ParsedEntryDraft | undefined
  >();
  const [isGlobalPerformanceOpen, setIsGlobalPerformanceOpen] = useState(false);
  /** Куда открыть «Динамику»: вариант или метрика тела. */
  const [progressTarget, setProgressTarget] = useState<ProgressOpenTarget | undefined>();
  /** Прямой переход в «Режим» на нужную под-вкладку (еда, нутриенты, сон). */
  const [nutritionRequest, setNutritionRequest] = useState<NutritionOpenRequest | null>(null);
  /** Прямой переход в профиль: например, к форме InBody из «Прогресса». */
  const [profileInitialTab, setProfileInitialTab] = useState<
    'general' | 'records' | 'inbody' | 'notes' | 'settings'
  >('general');
  const [profileScrollTarget, setProfileScrollTarget] = useState<string | null>(null);
  const [profileFocusNonce, setProfileFocusNonce] = useState(0);

  // Сигнал одноразовый: уходя с «Тренировок», сбрасываем его, чтобы при
  // возврате открывался основной список, а не графики.
  useEffect(() => {
    if (currentTab !== 'workouts') setProgressOpenSignal(0);
  }, [currentTab]);

  // Активные разделы: в базовом режиме остаются только ежедневные вкладки и профиль
  const features = useMemo(
    () => getFeatureFlags(user),
    [user.uiMode, user.enabledFeatures],
  );

  useEffect(() => {
    const base: NavTab[] = ['today', 'workouts', 'nutrition', 'profile'];
    if (features.battles) base.push('battles');
    if (features.discipline) base.push('discipline');
    if (features.ranks) base.push('ranks');
    if (features.lab) base.push('lab');
    if (features.periodization) base.push('periodization');
    if (!base.includes(currentTab)) {
      setCurrentTab('today');
    }
  }, [features, currentTab]);

  // Active workout state
  const [activeWorkoutPlan, setActiveWorkoutPlan] = useState<WorkoutPlan | null>(null);
  const [isLiveWorkoutOpen, setIsLiveWorkoutOpen] = useState(false);
  const [isGlobalAiChatOpen, setIsGlobalAiChatOpen] = useState(false);
  const [globalAiPrompt, setGlobalAiPrompt] = useState<string | null>(null);
  const [isAiSettingsOpen, setIsAiSettingsOpen] = useState(false);

  // Sync to local storage
  useEffect(() => {
    localStorage.setItem('getfit_user', JSON.stringify(user));
  }, [user]);

  // Часовой пояс нужен серверу для напоминаний и клиенту — для дневника.
  // Определяем его из устройства и храним в профиле.
  useEffect(() => {
    const timeZone = deviceTimeZone();
    const utcOffsetMinutes = deviceUtcOffsetMinutes();
    setUser(prev =>
      prev.timeZone === timeZone && prev.utcOffsetMinutes === utcOffsetMinutes
        ? prev
        : { ...prev, timeZone, utcOffsetMinutes },
    );
  }, []);

  useEffect(() => {
    localStorage.setItem('getfit_plans', JSON.stringify(workoutPlans));
  }, [workoutPlans]);

  useEffect(() => {
    localStorage.setItem('getfit_history', JSON.stringify(pastWorkouts));
  }, [pastWorkouts]);

  useEffect(() => {
    localStorage.setItem('getfit_battles', JSON.stringify(battles));
  }, [battles]);

  useEffect(() => {
    localStorage.setItem('getfit_penalties', JSON.stringify(penalties));
  }, [penalties]);

  useEffect(() => {
    localStorage.setItem('getfit_achievements', JSON.stringify(achievements));
  }, [achievements]);

  useEffect(() => {
    localStorage.setItem('getfit_nutrition', JSON.stringify(dailyNutritionRecords));
  }, [dailyNutritionRecords]);

  useEffect(() => {
    localStorage.setItem('getfit_sleep', JSON.stringify(sleepRecords));
  }, [sleepRecords]);

  useEffect(() => {
    localStorage.setItem('getfit_custom_foods', JSON.stringify(customFoods));
  }, [customFoods]);

  useEffect(() => {
    localStorage.setItem('getfit_records', JSON.stringify(personalRecords));
  }, [personalRecords]);

  useEffect(() => {
    localStorage.setItem('getfit_progress_variants', JSON.stringify(progressVariants));
  }, [progressVariants]);

  useEffect(() => {
    localStorage.setItem('getfit_performance', JSON.stringify(performanceEntries));
  }, [performanceEntries]);

  useEffect(() => {
    localStorage.setItem('getfit_goal_marathons', JSON.stringify(marathons));
  }, [marathons]);

  useEffect(() => {
    localStorage.setItem(KNOWLEDGE_STORAGE_KEY, JSON.stringify(knowledgeNotes));
  }, [knowledgeNotes]);

  useEffect(() => {
    localStorage.setItem(KNOWLEDGE_REMINDERS_STORAGE_KEY, JSON.stringify(knowledgeReminders));
  }, [knowledgeReminders]);

  /** Тик для напоминаний заметок: проверяем раз в минуту, без фоновых таймеров. */
  const [knowledgeClock, setKnowledgeClock] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setKnowledgeClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  /* ---------------- Синхронизация с облаком ---------------- */
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'offline' | 'local'>('idle');
  const [storageMode, setStorageMode] = useState<'postgres' | 'file' | 'unavailable' | null>(null);
  /** Гидратация завершена (включая локальный режим без авторизации). */
  const [isHydrated, setIsHydrated] = useState(false);
  const [aiProviders, setAiProviders] = useState<AiProvidersInfo | null>(null);
  const [battleNotice, setBattleNotice] = useState<{ text: string; link?: string } | null>(null);
  const hydratedRef = useRef(false);
  const skipSaveRef = useRef(false);
  /** Старые шаги из localStorage нашли в облаке впервые — их нужно сразу сохранить. */
  const stepsMigrationRef = useRef(false);
  /** Марафоны раньше жили только в localStorage — переносим их в облако. */
  const marathonsMigrationRef = useRef(false);
  /** В старом облаке в customFoods лежала база продуктов — чистим и сохраняем. */
  const customFoodsMigrationRef = useRef(false);
  /** Циклы раньше жили только в localStorage — переносим их в облако. */
  const cyclesMigrationRef = useRef(false);
  /** Реестр вариантов и кардио появились позже: переносим локальные данные. */
  const progressMigrationRef = useRef(false);
  /** Старые рекорды профиля один раз получают связанные точки в прогрессе. */
  const profileRecordsBackfillRef = useRef(false);
  const syncTimerRef = useRef<number | null>(null);
  /** true, если по deep-link только что приняли зарубу (защита от устаревшего списка) */
  const joinedBattleRef = useRef(false);
  /** Код договора дисциплины из deep-link: показываем приглашение в разделе. */
  const [disciplineInviteCode, setDisciplineInviteCode] = useState<string | null>(null);
  /** Перерисовка синхронизации, когда циклы изменились вне React-состояния. */
  const [cycleSyncVersion, setCycleSyncVersion] = useState(0);
  /** Свежий снимок состояния для единого ИИ-контекста. */
  const aiContextSnapshotRef = useRef<Record<string, any>>({});

  const buildSyncBlob = () => ({
    user,
    workoutPlans,
    pastWorkouts,
    penalties,
    achievements,
    dailyNutritionRecords,
    sleepRecords,
    customFoods,
    personalRecords,
    progressVariants,
    performanceEntries,
    customTemplates,
    marathons,
    knowledgeNotes,
    knowledgeReminders,
    customCycles: loadCustomCycles(),
    activeCycle: loadActiveCycle(),
  });

  aiContextSnapshotRef.current = buildSyncBlob();

  // Единый ИИ-контекст доступен из любого раздела, глобального чата и запросов к /api/ai/*.
  useEffect(() => {
    setAiContextProvider(() => {
      let experiments: any[] = [];
      let customMetrics: any[] = [];
      try {
        const rawExperiments = localStorage.getItem('getfit_experiments');
        if (rawExperiments) {
          const parsed = JSON.parse(rawExperiments);
          if (Array.isArray(parsed)) experiments = parsed;
        }
        const rawMetrics = localStorage.getItem('getfit_custom_metrics');
        if (rawMetrics) {
          const parsed = JSON.parse(rawMetrics);
          if (Array.isArray(parsed)) customMetrics = parsed;
        }
      } catch {
        // Контекст всё равно соберётся из основного состояния.
      }
      return buildUserAiContext({ state: aiContextSnapshotRef.current, experiments, customMetrics });
    });
    return () => setAiContextProvider(null);
  }, []);

  // Старые поля цели по разряду (targetRank*) переносим в rankState.goals один раз.
  useEffect(() => {
    if (!isHydrated) return;
    if (user.rankState?.goals && user.rankState.goals.length > 0) return;
    const hasLegacy = Boolean(
      user.targetRankMovement ||
        user.targetRankTitle ||
        Number(user.targetRankGoalValue) > 0,
    );
    if (!hasLegacy) return;
    const migrated = migrateLegacyRankState(user);
    if (migrated?.goals && migrated.goals.length > 0) {
      setUser(prev => ({ ...prev, rankState: migrated }));
    }
  }, [
    isHydrated,
    user.rankState?.goals,
    user.targetRankMovement,
    user.targetRankTitle,
    user.targetRankGoalValue,
  ]);

  // Старт: сессия -> данные из облака; если облако пустое — заливаем локальные
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const session = await ensureSession();
      if (cancelled) return;
      // Ключи обучения привязаны к пользователю: у нового аккаунта тур снова первый.
      if (session.userId) setUserId(session.userId);
      if (!session.authorized) {
        setSyncStatus('local');
        hydratedRef.current = true;
        if (!cancelled) setIsHydrated(true);
        return;
      }

      setSyncStatus('syncing');
      // Нового пользователя заполняем данными из Telegram: иначе в шапке «Атлет @username»
      const telegramPatch: Partial<UserProfile> = {};
      if (session.name && !user.name.trim()) telegramPatch.name = session.name;
      if (session.username && !user.telegramUsername.trim()) {
        telegramPatch.telegramUsername = `@${session.username.replace(/^@/, '')}`;
      }
      if (Object.keys(telegramPatch).length > 0) {
        setUser(prev => ({ ...prev, ...telegramPatch }));
      }

      // Узнаём, куда сервер пишет данные: без Postgres они не переживут деплой
      const me = await fetchMe();
      if (!cancelled && me?.storage) setStorageMode(me.storage);
      if (!cancelled && me?.ai) setAiProviders(me.ai);

      const cloud = await loadCloudState();
      if (cancelled) return;
      const data = cloud?.found ? cloud.data : null;

      if (data) {
        skipSaveRef.current = true;
        if (data.user) {
          const legacySteps = readLegacyStepLog(120);
          const cloudSteps = (data.user.dailySteps || {}) as Record<string, number>;
          stepsMigrationRef.current = Object.keys(legacySteps).some(
            (key) => legacySteps[key] > 0 && !(key in cloudSteps),
          );
          setUser(prev => {
            const cloudUser = data.user as Partial<UserProfile>;
            // Старые шаги жили только в localStorage — переносим их в профиль.
            const mergedSteps = { ...legacySteps, ...(cloudUser.dailySteps || {}) };
            return { ...prev, ...cloudUser, dailySteps: mergedSteps };
          });
        }
        if (Array.isArray(data.workoutPlans)) setWorkoutPlans(data.workoutPlans);
        if (Array.isArray(data.pastWorkouts)) setPastWorkouts(data.pastWorkouts);
        if (Array.isArray(data.penalties)) setPenalties(data.penalties);
        if (Array.isArray(data.achievements)) setAchievements(data.achievements);
        if (Array.isArray(data.dailyNutritionRecords)) setDailyNutritionRecords(data.dailyNutritionRecords);
        if (Array.isArray(data.sleepRecords)) setSleepRecords(data.sleepRecords);
        if (Array.isArray(data.customFoods)) {
          const cleanedCustomFoods = sanitizeCustomFoods(
            data.customFoods,
            BASE_FOODS_DATABASE,
          );
          if (cleanedCustomFoods.length !== data.customFoods.length) {
            customFoodsMigrationRef.current = true;
          }
          setCustomFoods(cleanedCustomFoods);
        }
        if (Array.isArray(data.personalRecords)) setPersonalRecords(data.personalRecords);
        if (Array.isArray(data.progressVariants)) {
          setProgressVariants(prev =>
            mergeProgressVariantRegistry(
              mergeProgressVariantRegistry(data.progressVariants, prev),
              buildSeedProgressVariants(),
            ),
          );
        } else if (localStorage.getItem('getfit_progress_variants')) {
          progressMigrationRef.current = true;
        }
        if (Array.isArray(data.performanceEntries)) {
          setPerformanceEntries(data.performanceEntries);
        } else if (localStorage.getItem('getfit_performance')) {
          progressMigrationRef.current = true;
        }
        if (Array.isArray(data.customTemplates)) setCustomTemplates(data.customTemplates);
        if (Array.isArray(data.marathons)) setMarathons(data.marathons);
        else if (marathons.length > 0) marathonsMigrationRef.current = true;
        if (Array.isArray(data.knowledgeNotes)) {
          setKnowledgeNotes(
            data.knowledgeNotes
              .map(normalizeKnowledgeNote)
              .filter((note): note is KnowledgeNote => Boolean(note)),
          );
        }
        if (Array.isArray(data.knowledgeReminders)) {
          setKnowledgeReminders(
            data.knowledgeReminders
              .map(normalizeKnowledgeReminder)
              .filter((reminder): reminder is KnowledgeReminder => Boolean(reminder)),
          );
        }
        // Циклы: облако — источник правды, но пустое облако не должно
        // затирать локальные циклы, созданные до появления синхронизации.
        const localCycles = loadCustomCycles();
        if (Array.isArray(data.customCycles)) {
          const cloudCycles = data.customCycles
            .map(normalizeCycleTemplate)
            .filter((cycle): cycle is NonNullable<ReturnType<typeof normalizeCycleTemplate>> => Boolean(cycle));
          if (cloudCycles.length > 0 || localCycles.length === 0) {
            saveCustomCycles(cloudCycles);
          } else {
            cyclesMigrationRef.current = true;
          }
        } else if (localCycles.length > 0) {
          cyclesMigrationRef.current = true;
        }
        const cloudActiveCycle = data.activeCycle as ActiveCycle | undefined;
        if (
          cloudActiveCycle &&
          typeof cloudActiveCycle.templateId === 'string' &&
          typeof cloudActiveCycle.startDate === 'string'
        ) {
          saveActiveCycle(cloudActiveCycle);
        } else if (loadActiveCycle()) {
          cyclesMigrationRef.current = true;
        }
        setSyncStatus('synced');
      } else {
        const legacySteps = readLegacyStepLog(120);
        const mergedUser = {
          ...user,
          ...telegramPatch,
          dailySteps: { ...legacySteps, ...(user.dailySteps || {}) },
        };
        const ok = await saveCloudState({ ...buildSyncBlob(), user: mergedUser });
        if (!cancelled) {
          setUser(mergedUser);
          setSyncStatus(ok ? 'synced' : 'offline');
        }
      }
      hydratedRef.current = true;
      if (!cancelled) setIsHydrated(true);

      // Зарубы живут на сервере: их видят оба участника.
      // Если приглашение уже принято, не перетираем результат устаревшим списком.
      const serverBattles = await fetchBattles();
      if (!cancelled && serverBattles && !joinedBattleRef.current) setBattles(serverBattles as FriendBattle[]);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Автобэкап JSON в Telegram: проверяем после гидратации и при возврате в приложение.
  // На бесплатном Render сервер засыпает, поэтому клиент напоминает ему о проверке;
  // решение (включён ли, изменились ли данные, интервал) принимает сервер.
  const backupAutoCheckedRef = useRef(false);
  useEffect(() => {
    if (!isHydrated || syncStatus === 'local') return;
    const runAuto = () => {
      runTelegramBackupAuto()
        .then(() => {
          window.dispatchEvent(new Event('getfit-backup-updated'));
        })
        .catch(() => undefined);
    };
    if (!backupAutoCheckedRef.current) {
      backupAutoCheckedRef.current = true;
      runAuto();
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') runAuto();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [isHydrated, syncStatus]);

  // Автосохранение с задержкой, чтобы не дёргать сервер на каждое нажатие
  useEffect(() => {
    if (!hydratedRef.current) return;
    if (skipSaveRef.current) {
      skipSaveRef.current = false;
      // Обычная гидратация уже актуальна в облаке. Исключение — перенос
      // старых шагов и марафонов: его надо один раз записать, иначе он останется только здесь.
      if (
        !stepsMigrationRef.current &&
        !marathonsMigrationRef.current &&
        !customFoodsMigrationRef.current &&
        !cyclesMigrationRef.current &&
        !progressMigrationRef.current
      ) {
        return;
      }
      stepsMigrationRef.current = false;
      marathonsMigrationRef.current = false;
      customFoodsMigrationRef.current = false;
      cyclesMigrationRef.current = false;
      progressMigrationRef.current = false;
    }
    setSyncStatus('syncing');
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(async () => {
      const ok = await saveCloudState(buildSyncBlob());
      setSyncStatus(ok ? 'synced' : 'offline');
    }, 1500);
    return () => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, [
    user,
    workoutPlans,
    pastWorkouts,
    penalties,
    achievements,
    dailyNutritionRecords,
    sleepRecords,
    customFoods,
    personalRecords,
    progressVariants,
    performanceEntries,
    customTemplates,
    marathons,
    knowledgeNotes,
    knowledgeReminders,
    cycleSyncVersion,
  ]);

  // Циклы меняются в CycleLibrary и сохраняются в localStorage напрямую.
  // Событие поднимает debounced-синхронизацию и перерисовывает зависимые экраны.
  useEffect(() => {
    const bump = () => setCycleSyncVersion(version => version + 1);
    window.addEventListener('getfit-cycle-updated', bump);
    return () => window.removeEventListener('getfit-cycle-updated', bump);
  }, []);

  // Одноразовый backfill: старые рекорды профиля получают точку в прогрессе.
  // linkedEntryIds не даёт создать дубль при повторном запуске.
  useEffect(() => {
    if (!isHydrated || profileRecordsBackfillRef.current) return;
    profileRecordsBackfillRef.current = true;
    const result = backfillProgressFromPersonalRecords(
      personalRecords,
      progressVariants,
      user,
    );
    if (!result.changed) return;
    progressMigrationRef.current = true;
    setPersonalRecords(result.records);
    setProgressVariants(prev => mergeProgressVariantRegistry(prev, result.variants));
    setPastWorkouts(prev =>
      result.workouts.reduce(
        (workouts, workout) =>
          workouts.some(item => item.id === workout.id)
            ? workouts
            : insertWorkoutByDate(workouts, workout),
        prev,
      ),
    );
    setPerformanceEntries(prev => [
      ...result.entries.filter(entry => !prev.some(item => item.id === entry.id)),
      ...prev,
    ]);
  }, [isHydrated, personalRecords, progressVariants, user]);

  // Deep-link: ?startapp=<код зарубы> либо ?startapp=tpl_<код шаблона>
  useEffect(() => {
    const startParam = getStartParam();
    if (!startParam || !/^[A-Za-z0-9_-]{6,32}$/.test(startParam)) return;
    // Telegram открывает приложение с тем же параметром при каждом заходе —
    // обрабатываем код один раз, чтобы не повторять уведомление и запрос
    const processedKey = 'getfit_processed_start_param';
    try {
      if (localStorage.getItem(processedKey) === startParam) return;
    } catch { /* ignore */ }
    const markProcessed = () => {
      try {
        localStorage.setItem(processedKey, startParam);
      } catch { /* ignore */ }
    };

    (async () => {
      const session = await ensureSession();
      if (!session.authorized) return;

      // Шаблон тренировки: tpl_<код>
      if (startParam.toLowerCase().startsWith('tpl_')) {
        const result = await importSharedTemplate(startParam);
        if (result.ok && result.template) {
          const imported: WorkoutPlan = {
            ...result.template,
            id: `tpl_import_${result.template.sourceCode || startParam.slice(4)}`,
            isCustomTemplate: true,
            createdAt: result.template.createdAt || new Date().toISOString(),
          };
          handleSaveCustomTemplate(imported);
          markProcessed();
          hapticNotify('success');
          setCurrentTab('workouts');
          setTemplateOpenSignal(prev => prev + 1);
          setBattleNotice({
            text: result.alreadyOwned
              ? `Твой шаблон «${imported.title}» уже доступен в библиотеке.`
              : `Шаблон «${imported.title}» добавлен в «Мои шаблоны».`,
          });
        } else {
          hapticNotify('error');
          setBattleNotice({ text: result.error || 'Не удалось добавить шаблон — ссылка устарела.' });
        }
        return;
      }

      // Договор дисциплины: dc_<код>. Не принимаем автоматически:
      // показываем условия, друг сам нажимает «Подтвердить» или «Отклонить».
      if (startParam.toLowerCase().startsWith('dc_')) {
        markProcessed();
        setUser(prev => ({
          ...prev,
          uiMode: 'advanced',
          enabledFeatures: { ...(prev.enabledFeatures || {}), discipline: true },
        }));
        setDisciplineInviteCode(startParam.slice(3));
        setCurrentTab('discipline');
        setBattleNotice({ text: 'Тебе отправили договор дисциплины — проверь условия.' });
        hapticNotify('success');
        return;
      }

      const res = await joinBattle(startParam);
      markProcessed();
      if (res?.battle && !res.alreadyMember) {
        joinedBattleRef.current = true;
        setBattles(prev => [res.battle, ...prev.filter(b => b.id !== res.battle.id)]);
        // Приглашение само включает раздел заруб, иначе вкладка останется скрытой
        setUser(prev => ({
          ...prev,
          uiMode: 'advanced',
          enabledFeatures: { ...(prev.enabledFeatures || {}), battles: true },
        }));
        // Список мог быть запрошен до присоединения — берём свежий с сервера
        const fresh = await fetchBattles();
        if (fresh) setBattles(fresh as FriendBattle[]);
        hapticNotify('success');
        setCurrentTab('battles');
        setBattleNotice({ text: `Ты принял зарубу «${res.battle.title || 'Заруба'}»!` });
      }
    })();
  }, []);

  // Внешний вид Mini App (тема, высота вьюпорта, отключение свайпа-закрытия)
  useEffect(() => {
    applyTelegramUi();
  }, []);

  // Закрытие/завершение тура фиксируем для текущего пользователя: иначе
  // автостарт откроет его снова.
  const handleCloseTour = () => {
    if (activeTour) {
      markTourDone(activeTour, userId);
      setTourStateVersion(version => version + 1);
    }
    setActiveTour(null);
  };

  /** Повторный показ тура из профиля: сбрасываем только его флаг. */
  const handleReplayTour = (tourId: TourId) => {
    resetTour(tourId, userId);
    setTourStateVersion(version => version + 1);
    hapticImpact('light');
    setActiveTour(tourId);
  };

  /** Полный сброс обучения: сразу показываем основной тур заново. */
  const handleResetTours = () => {
    resetAllTours(userId);
    setTourStateVersion(version => version + 1);
    autoTourStartedRef.current = true;
    autoSectionTourRef.current = null;
    setMarathonsOpened(false);
    hapticNotify('success');
    setActiveTour('main');
  };

  const tourStatus = useMemo(() => {
    const status = {} as Record<TourId, boolean>;
    status.main = isTourDone('main', userId);
    SECTION_TOUR_IDS.forEach(tourId => {
      status[tourId] = isTourDone(tourId, userId);
    });
    return status;
  }, [userId, tourStateVersion]);

  const activeTourSteps = useMemo(() => {
    if (!activeTour) return undefined;
    return activeTour === 'main'
      ? buildMainTourSteps(features)
      : buildSectionTour(activeTour);
  }, [activeTour, features]);

  // Кнопка «Назад» в шапке Telegram закрывает верхний модальный экран
  const anyModalOpen =
    Boolean(activeTour) || isGlobalAiChatOpen || isAiSettingsOpen || isLiveWorkoutOpen || isStatsOpen;
  useEffect(() => {
    if (!anyModalOpen) return;
    const cleanup = setupBackButton(true, () => {
      if (isLiveWorkoutOpen) setIsLiveWorkoutOpen(false);
      else if (isStatsOpen) setIsStatsOpen(false);
      else if (isGlobalAiChatOpen) setIsGlobalAiChatOpen(false);
      else if (isAiSettingsOpen) setIsAiSettingsOpen(false);
      else if (activeTour) handleCloseTour();
    });
    return () => {
      cleanup();
      setupBackButton(false, () => undefined);
    };
  }, [anyModalOpen, isLiveWorkoutOpen, isStatsOpen, isGlobalAiChatOpen, isAiSettingsOpen, activeTour]);

  // Автостарт основного обучения: ждём гидратацию и свободный экран.
  // Набор шагов фиксируется в момент открытия, поэтому тумблеры не «прыгают».
  useEffect(() => {
    if (!isHydrated || anyModalOpen || autoTourStartedRef.current) return;
    if (isTourDone('main', userId)) return;
    const timer = window.setTimeout(() => {
      autoTourStartedRef.current = true;
      setActiveTour('main');
    }, 800);
    return () => window.clearTimeout(timer);
  }, [isHydrated, anyModalOpen, userId]);

  // Первый заход в дополнительный раздел после основного тура — короткое обучение.
  useEffect(() => {
    if (!isHydrated || anyModalOpen) return;
    const section = sectionForTab(currentTab);
    if (!section) return;
    if (!isTourDone('main', userId)) return;
    if (isTourDone(section, userId)) return;
    if (autoSectionTourRef.current === section) return;
    const timer = window.setTimeout(() => {
      autoSectionTourRef.current = section;
      setActiveTour(section);
    }, 550);
    return () => window.clearTimeout(timer);
  }, [isHydrated, currentTab, userId, anyModalOpen]);

  // Прямые переходы одноразовые: при уходе с раздела сбрасываем запрос,
  // иначе следующее открытие вкладки повторит чужой сценарий.
  useEffect(() => {
    if (currentTab !== 'nutrition' && nutritionRequest) setNutritionRequest(null);
  }, [currentTab, nutritionRequest]);

  useEffect(() => {
    if (currentTab !== 'profile' && (profileInitialTab !== 'general' || profileScrollTarget)) {
      setProfileInitialTab('general');
      setProfileScrollTarget(null);
    }
  }, [currentTab, profileInitialTab, profileScrollTarget]);

  // Если пользователь ушёл с «Тренировок», марафоны больше не считаются открытыми:
  // обучение запустится при следующем осознанном заходе в под-вкладку.
  useEffect(() => {
    if (currentTab !== 'workouts') setMarathonsOpened(false);
  }, [currentTab]);

  // Марафоны живут под-вкладкой внутри «Тренировок», поэтому сигнал приходит
  // из WorkoutsHub, а не из смены нижней вкладки.
  useEffect(() => {
    if (!isHydrated || anyModalOpen || !marathonsOpened || !features.marathons) return;
    // Марафоны живут внутри «Тренировок»: не запускаем тур, если пользователь
    // уже ушёл с этой вкладки.
    if (currentTab !== 'workouts') return;
    if (!isTourDone('main', userId)) return;
    if (isTourDone('marathons', userId)) return;
    if (autoSectionTourRef.current === 'marathons') return;
    const timer = window.setTimeout(() => {
      autoSectionTourRef.current = 'marathons';
      setActiveTour('marathons');
    }, 550);
    return () => window.clearTimeout(timer);
  }, [isHydrated, marathonsOpened, features.marathons, userId, anyModalOpen, currentTab]);

  // Уведомление о зарубе само скрывается (со ссылкой держим дольше — её копируют)
  useEffect(() => {
    if (!battleNotice) return;
    const timer = window.setTimeout(() => setBattleNotice(null), battleNotice.link ? 20000 : 6000);
    return () => window.clearTimeout(timer);
  }, [battleNotice]);

  // Handlers
  const handleStartPlan = (plan: WorkoutPlan) => {
    setActiveWorkoutPlan(plan);
    setIsLiveWorkoutOpen(true);
  };

  const handleStartFreeWorkout = () => {
    const freePlan: WorkoutPlan = {
      id: `free_plan_${Date.now()}`,
      title: 'Свободная тренировка',
      scheduledDay: 'Сегодня',
      estimatedDurationMinutes: 60,
      exercises: [],
    };
    setActiveWorkoutPlan(freePlan);
    setIsLiveWorkoutOpen(true);
  };

  const handleFinishLiveWorkout = (record: WorkoutRecord) => {
    const wasPlanned = Boolean(activeWorkoutPlan && !activeWorkoutPlan.id.startsWith('free_plan'));
    const wasCycle = Boolean(activeWorkoutPlan?.id.startsWith('cycle_'));
    setPastWorkouts(prev => [record, ...prev]);
    if ((record.exercises?.length || 0) >= 2) setWorkoutProgressPrompt(record);
    setActiveWorkoutPlan(null);
    setIsLiveWorkoutOpen(false);

    // «После тренировки»: показываем заметки, которые пользователь отметил
    // как пост-тренировочные. В Telegram они уходят отдельным напоминанием.
    const postWorkout = knowledgeNotes.filter(
      note =>
        !note.archived &&
        knowledgeReminders.some(
          reminder => reminder.enabled && reminder.kind === 'post_workout' && reminder.noteId === note.id,
        ),
    );
    setPostWorkoutNotes(postWorkout);

    // Завершённая тренировка из цикла закрывает соответствующий день.
    if (wasCycle) {
      try {
        const raw = localStorage.getItem('getfit_pending_cycle_day');
        if (raw) {
          const pending = JSON.parse(raw) as {
            templateId?: string;
            weekIndex?: number;
            dayId?: string;
          };
          const active = loadActiveCycle();
          if (
            active &&
            pending.templateId === active.templateId &&
            typeof pending.weekIndex === 'number' &&
            pending.dayId
          ) {
            const key = `${pending.weekIndex}-${pending.dayId}`;
            const next = {
              ...active,
              completed: { ...active.completed, [key]: true },
              completedAt: { ...(active.completedAt || {}), [key]: new Date().toISOString() },
            };
            saveActiveCycle(next);
            window.dispatchEvent(new Event('getfit-cycle-updated'));
          }
          localStorage.removeItem('getfit_pending_cycle_day');
        }
      } catch {
        // ignore
      }
    }

    // Дисциплина активируется только после первого задания по плану.
    if (wasPlanned) {
      setUser(prev => {
        const settings = normalizeDisciplineSettings(prev.disciplineSettings);
        if (!disciplineIsActive(settings, workoutPlans) && !(settings.enabled.workout && activeWorkoutPlan)) {
          return prev;
        }
        const now = new Date().toISOString();
        const first = !prev.disciplineStartedAt;
        const nextStreak = prev.streakDays + 1;
        const event: DisciplineEvent = {
          id: `dev_${Date.now()}`,
          date: now.slice(0, 10),
          habit: wasCycle ? 'cycle' : 'workout',
          type: first ? 'start' : 'complete',
          points: 0,
          note: first ? 'Первое задание по плану — дисциплина активирована' : 'Тренировка по плану выполнена',
        };
        return {
          ...prev,
          disciplineStartedAt: prev.disciplineStartedAt || now,
          disciplineScore: first ? 100 : prev.disciplineScore,
          streakDays: nextStreak,
          longestStreak: Math.max(prev.longestStreak, nextStreak),
          disciplineEvents: [event, ...(prev.disciplineEvents || [])].slice(0, 300),
        };
      });
    }

    // Показываем свежую точку в графиках внутри «Тренировок»
    setCurrentTab('workouts');
    setProgressOpenSignal(signal => signal + 1);
  };

  const pushDisciplineEvent = (event: DisciplineEvent) => {
    setUser(prev => ({
      ...prev,
      disciplineEvents: [event, ...(prev.disciplineEvents || [])].slice(0, 300),
    }));
  };

  const sendPenaltyNotification = (penalty: DisciplinePenalty) => {
    if (!disciplineSettings.notifyPenalties || !/^\d{3,}$/.test(user.id)) return;
    apiFetch('/api/telegram/send', {
      method: 'POST',
      body: JSON.stringify({
        chatId: user.id,
        message: buildPenaltyNotice(penalty, disciplineSettings),
        parseMode: 'HTML',
      }),
    }).catch(() => undefined);
  };

  const createPenalty = (
    reason: string,
    task: string,
    points: number,
    meta: {
      restorePoints?: number;
      habit?: DisciplineHabitId;
      category?: DisciplinePenalty['category'];
      severity?: number;
      expiresAt?: string;
      deductScore?: boolean;
    } = {},
  ): DisciplinePenalty => {
    const safePoints = Math.max(1, Math.round(points));
    const penalty: DisciplinePenalty = {
      id: `pen_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      workoutDate: localDayKey(),
      reason,
      penaltyTask: task,
      pointsDeducted: safePoints,
      restorePoints: meta.restorePoints ?? safePoints,
      habit: meta.habit,
      category: meta.category,
      severity: meta.severity,
      expiresAt: meta.expiresAt ?? penaltyDeadline(disciplineSettings),
      status: 'pending',
      date: 'Сегодня',
    };
    setPenalties(prev => [penalty, ...prev]);
    if (meta.deductScore !== false) {
      setUser(prev => ({
        ...prev,
        disciplineScore: Math.max(0, prev.disciplineScore - safePoints),
        disciplineEvents: [
          {
            id: `dev_${Date.now()}`,
            date: localDayKey(),
            habit: meta.habit,
            type: 'miss' as const,
            points: -safePoints,
            note: reason,
          },
          ...(prev.disciplineEvents || []),
        ].slice(0, 300),
      }));
    }
    sendPenaltyNotification(penalty);
    return penalty;
  };

  const handleResolvePenalty = (penaltyId: string) => {
    const penalty = penalties.find(p => p.id === penaltyId);
    if (!penalty || penalty.status !== 'pending') return;
    const restore = Math.max(0, penalty.restorePoints ?? penalty.pointsDeducted);
    const remainingPending = penalties.filter(
      item => item.id !== penaltyId && item.status === 'pending',
    );
    const hasExpiredDebt = penalties.some(item => item.status === 'expired');
    const holdUntil = !remainingPending.length && hasExpiredDebt
      ? localDayKeyOffset(3)
      : undefined;
    setPenalties(prev =>
      prev.map(p => (p.id === penaltyId ? { ...p, status: 'completed', completedAt: new Date().toISOString() } : p))
    );
    setUser(prev => {
      const holdActive = Boolean(
        prev.disciplineHoldUntil && Date.parse(prev.disciplineHoldUntil) >= Date.now(),
      );
      const ceiling = hasExpiredDebt || holdActive ? 99 : 100;
      return {
        ...prev,
        disciplineHoldUntil: holdUntil || prev.disciplineHoldUntil,
        disciplineScore: Math.min(ceiling, prev.disciplineScore + restore),
        disciplineEvents: [
          {
            id: `dev_${Date.now()}`,
            date: localDayKey(),
            habit: penalty.habit,
            type: 'penalty-restored' as const,
            points: restore,
            note: holdUntil
              ? `Штраф выполнен: ${penalty.penaltyTask}. До 100 — удерживать серию до ${holdUntil}`
              : `Штраф выполнен: ${penalty.penaltyTask}`,
          },
          ...(prev.disciplineEvents || []),
        ].slice(0, 300),
      };
    });
  };

  const handleApplyPenalty = (reason: string, task: string, points: number) => {
    createPenalty(reason, task, points, { restorePoints: points });
  };

  const handleAssignPenalty = (
    penaltyId: string,
    task: string,
    category: string,
    severity: number,
  ) => {
    const target = penalties.find(item => item.id === penaltyId);
    if (!target) return;
    const updated: DisciplinePenalty = {
      ...target,
      penaltyTask: task,
      category: category as DisciplinePenalty['category'],
      severity,
      expiresAt: penaltyDeadline(disciplineSettings),
      status: 'pending',
    };
    setPenalties(prev => prev.map(item => (item.id === penaltyId ? updated : item)));
    sendPenaltyNotification(updated);
  };

  const handleCloseDisciplineDay = (completed: DisciplineHabitId[]) => {
    const settings = normalizeDisciplineSettings(user.disciplineSettings);
    if (!disciplineIsActive(settings, workoutPlans) && !user.disciplineStartedAt) return;
    const today = localDayKey();
    if (user.disciplineLastClosedDate === today) return;

    const habits = enabledHabits(settings);
    const misses = habits.filter(habit => !completed.includes(habit));
    const totalDeduction = misses.reduce((sum, habit) => sum + deductionForHabit(settings, habit), 0);
    const started = Boolean(user.disciplineStartedAt) || completed.length > 0;
    const baseScore = user.disciplineStartedAt ? user.disciplineScore : completed.length > 0 ? 100 : 0;
    const holdActive = Boolean(
      user.disciplineHoldUntil && Date.parse(user.disciplineHoldUntil) >= Date.now(),
    );
    const ceiling = holdActive ? 99 : 100;
    const nextScore = misses.length === 0 && started
      ? Math.min(ceiling, baseScore + 5)
      : Math.max(0, Math.min(ceiling, baseScore - totalDeduction));
    const nextStreak = misses.length === 0 ? user.streakDays + 1 : 0;
    const labels = misses
      .map(habit => DISCIPLINE_HABITS.find(item => item.id === habit)?.short || habit)
      .join(', ');

    setUser(prev => ({
      ...prev,
      disciplineStartedAt: prev.disciplineStartedAt || (started ? new Date().toISOString() : undefined),
      disciplineScore: started ? nextScore : 0,
      streakDays: started ? nextStreak : 0,
      longestStreak: Math.max(prev.longestStreak, started ? nextStreak : 0),
      disciplineLastClosedDate: today,
      disciplineEvents: [
        {
          id: `dev_${Date.now()}`,
          date: today,
          type: 'closed-day' as const,
          points: misses.length === 0 && started ? Math.max(0, nextScore - baseScore) : -totalDeduction,
          note: misses.length > 0 ? `Пропуски: ${labels}` : 'День закрыт без пропусков',
        },
        ...(prev.disciplineEvents || []),
      ].slice(0, 300),
    }));

    if (totalDeduction > 0) {
      const suggestions = suggestPenalties(
        settings,
        totalDeduction,
        Boolean(user.stepGoalEnabled),
        user.dailyStepGoal,
      );
      const first = suggestions[0];
      const needsChoice = settings.penaltyMode === 'confirm';
      createPenalty(
        `Пропуски: ${labels}`,
        needsChoice
          ? 'Выбери штраф в арбитре и подтверди его выполнение'
          : first?.task || 'Выбери наказание в разделе дисциплины',
        totalDeduction,
        {
          restorePoints: totalDeduction,
          category: needsChoice ? undefined : first?.category,
          severity: needsChoice ? undefined : first?.severity,
          deductScore: false,
        },
      );
    }
  };

  useEffect(() => {
    const overdue = penalties.filter(
      penalty =>
        penalty.status === 'pending' &&
        penaltyIsOverdue(penalty) &&
        !expiredPenaltiesRef.current.has(penalty.id),
    );
    if (overdue.length === 0) return;
    for (const penalty of overdue) expiredPenaltiesRef.current.add(penalty.id);
    const extraPenalty = Math.max(25, ...overdue.map(penalty => (penalty.pointsDeducted || 0) + 5));
    setPenalties(prev =>
      prev.map(penalty =>
        overdue.some(item => item.id === penalty.id)
          ? { ...penalty, status: 'expired' as const }
          : penalty,
      ),
    );
    setUser(prev => ({
      ...prev,
      disciplineScore: Math.max(0, prev.disciplineScore - extraPenalty),
      streakDays: 0,
      disciplineEvents: [
        {
          id: `dev_${Date.now()}`,
          date: localDayKey(),
          type: 'penalty-missed' as const,
          points: -extraPenalty,
          note: 'Штраф не выполнен вовремя — дополнительное снижение',
        },
        ...(prev.disciplineEvents || []),
      ].slice(0, 300),
    }));
    const overdueTasks = overdue.map(penalty => penalty.penaltyTask).join('; ');
    createPenalty(
      'Пропущен срок штрафа',
      `Восстановительный штраф за невыполненное: ${overdueTasks}`,
      extraPenalty,
      { restorePoints: extraPenalty, deductScore: false },
    );
    // createPenalty is stable enough for this one-shot effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [penalties]);

  const handleRescheduleWorkout = (planId: string, newDate: string, reason: string) => {
    setWorkoutPlans(prev =>
      prev.map(p => (p.id === planId ? { ...p, scheduledDay: newDate } : p))
    );
  };

  // Зарубы: источник истины — сервер, поэтому обе стороны видят один прогресс
  const handleAddBattle = async (battle: FriendBattle): Promise<FriendBattle | null> => {
    const res = await createBattle(battle as any);
    if (res?.battle) {
      setBattles(prev => [res.battle, ...prev.filter(b => b.id !== res.battle.id)]);
      hapticNotify('success');
      // Ссылку показываем сразу: друг принимает зарубу по этой ссылке
      if (res.battle.inviteLink) {
        setBattleNotice({
          text: `Заруба «${res.battle.title || 'Заруба'}» создана. Отправь другу ссылку-приглашение:`,
          link: res.battle.inviteLink,
        });
      }
      return res.battle as FriendBattle;
    }
    hapticNotify('error');
    setBattleNotice({ text: 'Не удалось создать зарубу — проверь связь' });
    return null;
  };

  const handleUpdateBattleProgress = async (battleId: string, amount: number) => {
    hapticImpact('medium');
    // Оптимистично двигаем прогресс, затем подтверждаем ответом сервера
    setBattles(prev =>
      prev.map(b =>
        b.id === battleId
          ? { ...b, userProgress: Math.min(b.targetGoal > 0 ? b.targetGoal : Infinity, b.userProgress + amount) }
          : b,
      ),
    );
    const res = await updateBattleProgress(battleId, amount);
    if (res?.battle) {
      setBattles(prev => prev.map(b => (b.id === battleId ? (res.battle as FriendBattle) : b)));
      if (res.battle.status === 'user_won') {
        hapticNotify('success');
        setBattleNotice({ text: `🏆 Заруба «${res.battle.title || 'Заруба'}» выиграна!` });
      }
    } else {
      hapticNotify('error');
      setBattleNotice({ text: 'Прогресс не сохранился — нет связи с сервером' });
    }
  };

  /* ---------------- Резервная копия данных ---------------- */
  const BACKUP_KEYS = [
    'user',
    'workoutPlans',
    'pastWorkouts',
    'penalties',
    'achievements',
    'dailyNutritionRecords',
    'sleepRecords',
    'customFoods',
    'personalRecords',
    'progressVariants',
    'performanceEntries',
    'customTemplates',
    'marathons',
    'knowledgeNotes',
    'knowledgeReminders',
    'customCycles',
    'activeCycle',
  ] as const;

  /** Копирует полный слепок данных в буфер обмена (в WebView скачивание файла ненадёжно). */
  const handleExportData = async (): Promise<{
    ok: boolean;
    size?: number;
    text?: string;
    error?: string;
  }> => {
    try {
      const payload = {
        app: 'GetFit',
        version: 1,
        exportedAt: new Date().toISOString(),
        data: buildSyncBlob(),
      };
      const text = JSON.stringify(payload, null, 2);
      const copied = await copyToClipboard(text);
      if (!copied) return { ok: false, text, error: 'Не удалось скопировать — скачайте файл' };
      return { ok: true, size: text.length, text };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Ошибка экспорта' };
    }
  };

  /** Восстанавливает состояние из текста резервной копии. */
  const handleImportData = (jsonStr: string): { success: boolean; error?: string } => {
    try {
      const parsed = JSON.parse(jsonStr);
      const data = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return { success: false, error: 'Это не резервная копия GetFit' };
      }
      if (!BACKUP_KEYS.some(key => key in data)) {
        return { success: false, error: 'В данных нет ни одного раздела GetFit' };
      }
      if (data.user) setUser(prev => ({ ...prev, ...data.user }));
      if (Array.isArray(data.workoutPlans)) setWorkoutPlans(data.workoutPlans);
      if (Array.isArray(data.pastWorkouts)) setPastWorkouts(data.pastWorkouts);
      if (Array.isArray(data.penalties)) setPenalties(data.penalties);
      if (Array.isArray(data.achievements)) setAchievements(data.achievements);
      if (Array.isArray(data.dailyNutritionRecords)) setDailyNutritionRecords(data.dailyNutritionRecords);
      if (Array.isArray(data.sleepRecords)) setSleepRecords(data.sleepRecords);
      if (Array.isArray(data.customFoods)) {
        setCustomFoods(sanitizeCustomFoods(data.customFoods, BASE_FOODS_DATABASE));
      }
      if (Array.isArray(data.personalRecords)) setPersonalRecords(data.personalRecords);
      if (Array.isArray(data.progressVariants)) {
        setProgressVariants(
          mergeProgressVariantRegistry(data.progressVariants, buildSeedProgressVariants()),
        );
      }
      if (Array.isArray(data.performanceEntries)) setPerformanceEntries(data.performanceEntries);
      if (Array.isArray(data.customTemplates)) setCustomTemplates(data.customTemplates);
      if (Array.isArray(data.marathons)) setMarathons(data.marathons);
      if (Array.isArray(data.knowledgeNotes)) {
        setKnowledgeNotes(
          data.knowledgeNotes
            .map(normalizeKnowledgeNote)
            .filter((note): note is KnowledgeNote => Boolean(note)),
        );
      }
      if (Array.isArray(data.knowledgeReminders)) {
        setKnowledgeReminders(
          data.knowledgeReminders
            .map(normalizeKnowledgeReminder)
            .filter((reminder): reminder is KnowledgeReminder => Boolean(reminder)),
        );
      }
      if (Array.isArray(data.customCycles)) {
        saveCustomCycles(
          data.customCycles
            .map(normalizeCycleTemplate)
            .filter((cycle): cycle is NonNullable<ReturnType<typeof normalizeCycleTemplate>> => Boolean(cycle)),
        );
      }
      if (
        data.activeCycle &&
        typeof data.activeCycle === 'object' &&
        typeof (data.activeCycle as ActiveCycle).templateId === 'string' &&
        typeof (data.activeCycle as ActiveCycle).startDate === 'string'
      ) {
        saveActiveCycle(data.activeCycle as ActiveCycle);
      }
      hapticNotify('success');
      return { success: true };
    } catch (err: any) {
      return { success: false, error: `Некорректный JSON: ${err?.message || ''}` };
    }
  };

  const handleSetTargetRank = (
    title: string,
    movementId: string,
    goalValue: number,
    extra?: {
      level?: RankLevel;
      targetDate?: string;
      movementName?: string;
      groupId?: string;
      startValue?: number;
      startLevel?: RankLevel;
    },
  ) => {
    const movement = SPORT_MOVEMENTS.find(item => item.id === movementId);
    if (!movement || !Number.isFinite(goalValue) || goalValue <= 0) return;
    setUser(prev => {
      const base = normalizeRankState(prev.rankState);
      const existingGoals = base.goals || [];
      const existing = existingGoals.find(goal => goal.movementId === movementId) || null;
      let groupId = extra?.groupId || existing?.groupId;
      if (!groupId) {
        const lookup = selectRankGroup(movement, {
          gender: prev.gender,
          age: prev.age,
          weightKg: Number(prev.currentWeight) || undefined,
        });
        groupId = lookup.group?.id;
      }
      let level = extra?.level;
      if (!level) {
        const comparison = compareResultWithRanks(
          movementId,
          Number(prev.currentWeight) || 0,
          goalValue,
          {
            gender: prev.gender,
            age: prev.age,
            weightKg: Number(prev.currentWeight) || undefined,
            ...(groupId ? { groupId } : {}),
          },
        );
        const matched = comparison?.allRanks.find(
          item => Math.abs(item.criteria.requiredValue - goalValue) < 0.05,
        );
        level = matched?.criteria.level || comparison?.nextRank?.level;
      }
      const built = buildGoalRecord({
        goals: existingGoals,
        existing,
        movement,
        groupId,
        startValue: Number(extra?.startValue ?? existing?.startValue) || 0,
        startLevel: extra?.startLevel || existing?.startLevel,
        level: (level || 'cms') as RankLevel,
        targetValue: goalValue,
        targetDate: extra?.targetDate || existing?.targetDate,
      });
      const nextGoals = upsertGoal(existingGoals, built.goal);
      return {
        ...prev,
        targetRankTitle: title,
        targetRankMovement: movementId,
        targetRankGoalValue: goalValue,
        rankState: { ...base, goals: nextGoals },
      };
    });
  };

  /** Находит вариант по названию/id или создаёт новый в реестре. */
  const ensureProgressVariant = (
    name: string,
    kind: ProgressVariantKind,
    options: ProgressVariantOptions = {},
  ): ProgressVariant | undefined => {
    const clean = name.trim();
    if (!clean) return undefined;
    const signature = options.signature;
    const sameName = progressVariants.filter(
      variant =>
        variant.kind === kind &&
        canonicalExerciseKey(variant.name) === canonicalExerciseKey(clean),
    );
    const resolved = resolveProgressVariantForKinds(progressVariants, clean, [kind]);
    const existing =
      sameName.find(
        variant =>
          !signature || !variant.signature || variant.signature === signature,
      ) ||
      (resolved &&
      (!signature || !resolved.signature || resolved.signature === signature)
        ? resolved
        : undefined);
    if (existing) {
      if (signature && !existing.signature) {
        const updated = {
          ...existing,
          signature,
          formatNote: options.formatNote || existing.formatNote,
          updatedAt: new Date().toISOString(),
        };
        setProgressVariants(prev =>
          prev.map(variant => (variant.id === existing.id ? updated : variant)),
        );
        return updated;
      }
      return existing;
    }
    const baseTaken = Boolean(resolved) || sameName.length > 0;
    const finalName = baseTaken
      ? suggestProgressVariantName(clean, options.formatNote, progressVariants, kind)
      : clean;
    const created = createProgressVariant(finalName, kind, {
      signature,
      formatNote: options.formatNote,
    });
    setProgressVariants(prev => mergeProgressVariantRegistry(prev, [created]));
    return created;
  };

  const handleCreateProgressVariant = (
    name: string,
    kind: ProgressVariantKind,
    options?: ProgressVariantOptions,
  ) => ensureProgressVariant(name, kind, options);

  /** Переименование не теряет старые записи: прежнее имя остаётся алиасом. */
  const handleRenameProgressVariant = (id: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setProgressVariants(prev =>
      prev.map(variant => {
        if (variant.id !== id) return variant;
        if (canonicalExerciseKey(variant.name) === canonicalExerciseKey(clean)) return variant;
        const aliases = Array.from(
          new Set([...(variant.aliases || []), variant.name]),
        ).filter(alias => canonicalExerciseKey(alias) !== canonicalExerciseKey(clean));
        return { ...variant, name: clean, aliases, updatedAt: new Date().toISOString() };
      }),
    );
  };

  /** Объединение вариантов: история остаётся, ссылки перепривязываются. */
  const handleMergeProgressVariants = (targetId: string, sourceId: string) => {
    if (!targetId || !sourceId || targetId === sourceId) return;
    const target = progressVariants.find(variant => variant.id === targetId);
    const source = progressVariants.find(variant => variant.id === sourceId);
    // Нельзя смешивать силовое со своим весом, кардио или комплексом.
    if (!target || !source || target.kind !== source.kind) return;
    setProgressVariants(prev => mergeProgressVariants(prev, targetId, sourceId));
    setPastWorkouts(prev =>
      prev.map(workout => ({
        ...workout,
        exercises: (workout.exercises || []).map(exercise =>
          exercise.variantId === sourceId ? { ...exercise, variantId: targetId } : exercise,
        ),
      })),
    );
    setPerformanceEntries(prev =>
      prev.map(entry =>
        entry.variantId === sourceId
          ? { ...entry, variantId: targetId, variantName: target.name }
          : entry,
      ),
    );
    setPersonalRecords(prev =>
      prev.map(record =>
        record.variantId === sourceId ? { ...record, variantId: targetId } : record,
      ),
    );
  };

  /**
   * Автообновление рекордов профиля из тренировки. Новые рекорды не создаются:
   * applyAutoRecordUpdates трогает только существующие и включённые.
   */
  const syncRecordsFromWorkout = (workouts: WorkoutRecord[], record: WorkoutRecord) => {
    if (!record.exercises?.length) return;
    const dateKey = localDayKey(new Date(record.startedAt || Date.now()));
    let nextRecords = personalRecords;
    const created: ProgressVariant[] = [];

    for (const exercise of record.exercises) {
      const registry = [...progressVariants, ...created];
      const kind = variantKindForExercise(exercise.name);
      const byId = resolveProgressVariant(registry, exercise.variantId);
      const known =
        byId ||
        resolveProgressVariantForKinds(registry, exercise.name, [kind, 'bodyweight']);
      const variant =
        known || createProgressVariant(exercise.name, kind);
      if (!known && !created.some(item => item.id === variant.id)) created.push(variant);
      exercise.variantId = variant.id;

      const matrix = buildRecordMatrix(workouts, variant.name, {
        user,
        aliases: variant.aliases,
        variantId: variant.id,
        variant,
      });
      nextRecords = applyAutoRecordUpdates(nextRecords, {
        variantId: variant.id,
        variantName: variant.name,
        dateKey,
        matrix,
        note: record.notes,
      }).records;
    }

    if (created.length > 0) {
      setProgressVariants(prev => mergeProgressVariantRegistry(prev, created));
    }
    if (nextRecords !== personalRecords) setPersonalRecords(nextRecords);
  };

  const handleAddPersonalRecord = (record: PersonalRecord) => {
    const kind: ProgressVariantKind =
      record.category === 'cardio'
        ? 'cardio'
        : record.category === 'complex'
          ? 'complex'
          : variantKindForExercise(record.title);
    const byId = resolveProgressVariant(progressVariants, record.variantId);
    const variant =
      byId ||
      resolveProgressVariantForKinds(progressVariants, record.title, [kind, 'bodyweight']) ||
      createProgressVariant(record.title, kind);
    if (!resolveProgressVariant(progressVariants, variant.id)) {
      setProgressVariants(prev => mergeProgressVariantRegistry(prev, [variant]));
    }

    const normalized: PersonalRecord = {
      ...record,
      variantId: variant.id,
      metric: record.metric || defaultRecordMetric(record),
      recordDate: record.recordDate || todayKey(),
      autoUpdate: record.autoUpdate ?? true,
      updatedAt: new Date().toISOString(),
    };

    // Создание рекорда в профиле сразу даёт точку в прогрессе с датой внесения.
    let linkedId: string | undefined;
    if (normalized.category === 'strength') {
      const workout = buildWorkoutFromPersonalRecord(normalized, variant, user);
      if (workout) {
        workout.exercises.forEach(exercise => {
          exercise.variantId = variant.id;
        });
        linkedId = workout.id;
        setPastWorkouts(prev => insertWorkoutByDate(prev, workout));
      }
    } else if (normalized.category === 'cardio' || normalized.category === 'complex') {
      const entry = buildPerformanceEntryFromRecord(normalized, variant);
      if (entry) {
        linkedId = entry.id;
        setPerformanceEntries(prev => [entry, ...prev]);
      }
    }
    setPersonalRecords(prev => [
      linkedId
        ? {
            ...normalized,
            linkedEntryIds: Array.from(
              new Set([...(normalized.linkedEntryIds || []), linkedId]),
            ),
          }
        : normalized,
      ...prev,
    ]);
  };

  /**
   * Правка рекорда профиля: строковое значение для старых вызовов или патч
   * с метрикой, датой и переключателем автообновления.
   */
  const handleUpdatePersonalRecord = (
    recordId: string,
    update: string | Partial<PersonalRecord>,
    notes?: string,
  ) => {
    const target = personalRecords.find(record => record.id === recordId);
    if (!target) return;

    const patch: Partial<PersonalRecord> =
      typeof update === 'string' ? { currentBest: update } : update;
    const value = patch.currentBest ?? target.currentBest;
    const dateKey = patch.recordDate || target.recordDate || todayKey();
    const metric = patch.metric || target.metric || defaultRecordMetric(target);
    const valueChanged = value !== target.currentBest;

    const nextRecord: PersonalRecord = {
      ...target,
      ...patch,
      currentBest: value,
      recordDate: dateKey,
      metric,
      autoUpdate: patch.autoUpdate ?? target.autoUpdate ?? true,
      history: valueChanged
        ? [
            {
              id: `hist_${Date.now()}`,
              date: formatFullDateLabel(dateKeyToTimestamp(dateKey)),
              value,
              numericValue: patch.numericValue ?? target.numericValue,
              notes,
            },
            ...(target.history || []),
          ]
        : target.history,
      updatedAt: new Date().toISOString(),
    };

    // Новое значение рекорда — новая точка на графике. Старые точки остаются
    // на своих датах, поэтому история рекорда не переписывается.
    let linkedId: string | undefined;
    if (valueChanged) {
      const kind: ProgressVariantKind =
        nextRecord.category === 'cardio'
          ? 'cardio'
          : nextRecord.category === 'complex'
            ? 'complex'
            : variantKindForExercise(nextRecord.title);
      const variant =
        resolveProgressVariant(progressVariants, nextRecord.variantId) ||
        resolveProgressVariantForKinds(progressVariants, nextRecord.title, [kind, 'bodyweight']) ||
        createProgressVariant(nextRecord.title, kind);
      if (!resolveProgressVariant(progressVariants, variant.id)) {
        setProgressVariants(prev => mergeProgressVariantRegistry(prev, [variant]));
      }
      nextRecord.variantId = variant.id;

      if (nextRecord.category === 'strength') {
        const workout = buildWorkoutFromPersonalRecord(nextRecord, variant, user);
        if (workout) {
          linkedId = workout.id;
          setPastWorkouts(prev => insertWorkoutByDate(prev, workout));
        }
      } else if (nextRecord.category === 'cardio' || nextRecord.category === 'complex') {
        const entry = buildPerformanceEntryFromRecord(nextRecord, variant);
        if (entry) {
          linkedId = entry.id;
          setPerformanceEntries(prev => [entry, ...prev]);
        }
      }
    }

    if (linkedId) {
      nextRecord.linkedEntryIds = Array.from(
        new Set([...(target.linkedEntryIds || []), linkedId]),
      );
    }

    setPersonalRecords(prev =>
      prev.map(record => (record.id === recordId ? nextRecord : record)),
    );

    // Меняется только дата — двигаем последнюю синтетическую точку, а не всю
    // историю. Реальные тренировки, обновившие рекорд, не трогаем.
    const nextDate = patch.recordDate;
    if (!valueChanged && nextDate && nextDate !== target.recordDate && (target.linkedEntryIds || []).length) {
      const linkedIds = new Set(target.linkedEntryIds || []);
      const timestamp = dateKeyToTimestamp(nextDate);
      const iso = new Date(timestamp).toISOString();
      const workoutTimestamp = (item: WorkoutRecord) => {
        const parsed = Date.parse(item.startedAt || '');
        return Number.isFinite(parsed) ? parsed : dateKeyToTimestamp(item.date);
      };
      const workoutCandidates = pastWorkouts.filter(workout => {
        if (!linkedIds.has(workout.id)) return false;
        return (
          workout.source === 'profile_record' ||
          (workout.source === 'record' && /^Рекорд профиля:/i.test(workout.title || ''))
        );
      });
      if (workoutCandidates.length > 0) {
        const sameDate = workoutCandidates.filter(
          workout => localDayKey(new Date(workoutTimestamp(workout))) === target.recordDate,
        );
        const pool = sameDate.length > 0 ? sameDate : workoutCandidates;
        const latest = pool.reduce((best, item) =>
          workoutTimestamp(item) >= workoutTimestamp(best) ? item : best,
        );
        setPastWorkouts(prev =>
          prev.map(workout =>
            workout.id === latest.id
              ? {
                  ...workout,
                  date: formatDateLabel(timestamp),
                  startedAt: iso,
                  completedAt: iso,
                  exercises: (workout.exercises || []).map(exercise => ({
                    ...exercise,
                    sets: (exercise.sets || []).map(set => ({ ...set, timestamp: iso })),
                  })),
                }
              : workout,
          ),
        );
      } else {
        const entryCandidates = performanceEntries.filter(
          entry =>
            linkedIds.has(entry.id) &&
            entry.source === 'record' &&
            entry.linkedRecordId === target.id,
        );
        if (entryCandidates.length > 0) {
          const sameDate = entryCandidates.filter(entry => entry.date === target.recordDate);
          const pool = sameDate.length > 0 ? sameDate : entryCandidates;
          const latest = pool.reduce((best, item) => (item.date >= best.date ? item : best));
          setPerformanceEntries(prev =>
            prev.map(entry =>
              entry.id === latest.id ? { ...entry, date: nextDate } : entry,
            ),
          );
        }
      }
    }
  };

  /** Ручной рекорд из «Прогресса»: запись истории + автообновление рекордов профиля. */
  const handleAddManualWorkout = (record: WorkoutRecord, variant?: ProgressVariant) => {
    const prepared: WorkoutRecord = {
      ...record,
      exercises: (record.exercises || []).map(exercise => ({ ...exercise })),
    };
    if (variant) {
      setProgressVariants(prev => mergeProgressVariantRegistry(prev, [variant]));
      prepared.exercises.forEach(exercise => {
        exercise.variantId = variant.id;
      });
    }
    const nextWorkouts = insertWorkoutByDate(pastWorkouts, prepared);
    setPastWorkouts(nextWorkouts);
    syncRecordsFromWorkout(nextWorkouts, prepared);
  };

  /** Полная ручная тренировка: несколько упражнений, подходы и шаблон. */
  const handleAddFullWorkout = (record: WorkoutRecord, template?: WorkoutPlan) => {
    const prepared: WorkoutRecord = {
      ...record,
      exercises: (record.exercises || []).map(exercise => ({ ...exercise })),
    };
    const nextWorkouts = insertWorkoutByDate(pastWorkouts, prepared);
    setPastWorkouts(nextWorkouts);
    if ((prepared.exercises?.length || 0) >= 2) setWorkoutProgressPrompt(prepared);
    if (template) handleSaveCustomTemplate(template);
    syncRecordsFromWorkout(nextWorkouts, prepared);
  };

  /** Открывает полный ввод тренировки, при необходимости с черновиком ИИ. */
  const handleOpenFullWorkout = (
    draft?: import('./lib/entryParser').ParsedEntryDraft,
  ) => {
    setFullWorkoutDraft(draft);
    setIsFullWorkoutOpen(true);
  };

  /** ИИ распознал комплекс в форме тренировки — открываем форму комплекса. */
  const handleOpenPerformanceDraft = (
    draft?: import('./lib/entryParser').ParsedEntryDraft,
  ) => {
    setIsFullWorkoutOpen(false);
    setFullWorkoutDraft(undefined);
    setGlobalPerformanceDraft(draft);
    setIsGlobalPerformanceOpen(true);
  };

  /** Переход из пост-тренировочного вопроса в нужный график. */
  const handlePromptOpenProgress = (target: {
    variantId?: string;
    variantName?: string;
    strengthMetric?: 'one_rep_max' | 'max_weight' | 'reps' | 'tonnage';
    repsMode?: 'total' | 'best_set';
  }) => {
    setWorkoutProgressPrompt(null);
    openProgressAt(target);
  };

  /** «Вся тренировка»: одна запись комплекса по общему времени. */
  const handleSaveWholeWorkoutAsPerformance = (record: WorkoutRecord) => {
    const timestamp = Date.parse(record.startedAt || '') || Date.now();
    const components: ComplexComponent[] = [];
    (record.exercises || []).forEach((exercise, index) => {
      const reps = (exercise.sets || []).reduce(
        (sum, set) => sum + Math.max(0, set.reps || 0),
        0,
      );
      if (reps <= 0) return;
      const weight = (exercise.sets || []).reduce(
        (max, set) => Math.max(max, Math.max(0, set.weight || 0)),
        0,
      );
      const info = bodyweightInfoFor(exercise.name);
      components.push({
        id: `cmp_prompt_${timestamp}_${index}`,
        kind: info ? 'bodyweight' : 'strength',
        name: exercise.name,
        totalReps: reps,
        ...(info
          ? weight > 0
            ? { addedWeightKg: weight }
            : {}
          : weight > 0
            ? { weightKg: weight }
            : {}),
      });
    });
    const exerciseNames = (record.exercises || [])
      .map((exercise) => exercise.name)
      .filter(Boolean)
      .slice(0, 3)
      .join(' + ');
    const genericTitle = /^(?:тренировка|ручная тренировка|свободная тренировка)$/i.test(
      (record.title || '').trim(),
    );
    const variantName =
      genericTitle && exerciseNames
        ? `Тренировка: ${exerciseNames}`
        : record.title || 'Вся тренировка';
    const entry: PerformanceEntry = {
      id: `perf_full_${timestamp}`,
      variantId: '',
      variantName,
      kind: components.length > 0 ? 'complex' : 'cardio',
      date: localDayKey(new Date(timestamp)),
      timeSeconds: record.durationMinutes > 0 ? record.durationMinutes * 60 : undefined,
      components: components.length > 0 ? components : undefined,
      note: `Из тренировки «${record.title}»`,
      source: 'manual',
      linkedWorkoutId: record.id,
      createdAt: new Date().toISOString(),
    };
    const signature = performanceStructureSignature(entry);
    const formatNote = performanceFormatNote(entry);
    const variant = ensureProgressVariant(entry.variantName, entry.kind, {
      signature,
      formatNote,
    });
    if (!variant) return;
    const prepared: PerformanceEntry = {
      ...entry,
      variantId: variant.id,
      variantName: variant.name,
    };
    setWorkoutProgressPrompt(null);
    handleAddPerformanceEntry(prepared, variant);
    setPastWorkouts(prev =>
      prev.map(workout =>
        workout.id === record.id
          ? { ...workout, linkedPerformanceEntryId: prepared.id }
          : workout,
      ),
    );
    openProgressAt({ variantId: variant.id, performanceMetric: 'time' });
  };

  /** Переход в «Прогресс» сразу к нужному графику. */
  const openProgressAt = (target?: Omit<ProgressOpenTarget, 'nonce'>) => {
    setProgressTarget(target ? { ...target, nonce: Date.now() } : undefined);
    setCurrentTab('workouts');
    setProgressOpenSignal(signal => signal + 1);
  };

  /** Переход в «Режим» на нужную под-вкладку: еда, нутриенты или сон. */
  const openNutritionAt = (subTab: NutritionSubTab, options?: { addFood?: boolean }) => {
    setNutritionRequest({ subTab, addFood: options?.addFood, nonce: Date.now() });
    setCurrentTab('nutrition');
  };

  /** Переход в профиль на конкретную вкладку (например, «Заметки» или «Настройки»). */
  const openProfileAt = (
    tab: 'general' | 'records' | 'inbody' | 'notes' | 'settings',
    options?: { scrollTo?: string },
  ) => {
    setProfileInitialTab(tab);
    setProfileScrollTarget(options?.scrollTo ?? null);
    setProfileFocusNonce((nonce) => nonce + 1);
    setCurrentTab('profile');
  };

  /** Кардио и комплексы: отдельная запись + автообновление существующих рекордов. */
  const handleAddPerformanceEntry = (entry: PerformanceEntry, variant?: ProgressVariant) => {
    const byId = resolveProgressVariant(progressVariants, entry.variantId);
    let resolved =
      variant ||
      (byId && (byId.kind === 'cardio' || byId.kind === 'complex') ? byId : undefined) ||
      resolveProgressVariantForKinds(progressVariants, entry.variantName, [
        entry.kind,
        'cardio',
        'complex',
      ]);
    const entrySignature = performanceStructureSignature(entry);
    if (resolved && entrySignature && !resolved.signature) {
      resolved = {
        ...resolved,
        signature: entrySignature,
        formatNote: resolved.formatNote || performanceFormatNote(entry),
        updatedAt: new Date().toISOString(),
      };
    }
    const prepared: PerformanceEntry = { ...entry };
    if (resolved) {
      prepared.variantId = resolved.id;
      prepared.variantName = resolved.name;
      setProgressVariants(prev => mergeProgressVariantRegistry(prev, [resolved]));
    }
    setPerformanceEntries(prev => {
      const signature = performanceEntrySignature(prepared);
      const exists = prev.some(item => performanceEntrySignature(item) === signature);
      return exists ? prev : [prepared, ...prev];
    });
    setPersonalRecords(prev =>
      applyAutoRecordUpdates(prev, {
        variantId: prepared.variantId,
        variantName: prepared.variantName,
        dateKey: prepared.date,
        performance: prepared,
        paceUnit: resolved?.paceUnit,
        entryId: prepared.id,
        note: prepared.note,
      }).records,
    );
  };

  /**
   * Ручной результат из «Разрядов» → запись в «Прогресс» сегодняшней датой.
   * Возвращает id созданной записи, чтобы отметить ручную правку как внесённую.
   */
  const handleRankSyncToProgress = (
    movement: SportMovement,
    value: number,
    note?: string,
  ): string | null => {
    const dateKey = localDayKey();
    const built = buildRankProgressRecord(
      movement,
      { movementId: movement.id, value, dateKey, note },
      {
        today: dateKey,
        bodyWeightKg: bodyWeightAt(user, Date.now()),
      },
    );
    if (!built) return null;
    if (built.kind === 'performance' && built.performance) {
      handleAddPerformanceEntry(built.performance);
      return built.performance.id;
    }
    if (built.kind === 'workout' && built.workout) {
      handleAddManualWorkout(built.workout);
      return built.workout.id;
    }
    return null;
  };

  /** Подтверждённый ручной 1ПМ из библиотеки упражнений становится записью с одним повторением. */
  const handleAddOneRepMaxToProgress = (exerciseName: string, oneRepMaxKg: number) => {
    if (!exerciseName.trim() || !Number.isFinite(oneRepMaxKg) || oneRepMaxKg <= 0) return;
    const record = buildOneRepMaxWorkoutRecord({
      exerciseName,
      oneRepMaxKg,
      bodyWeightKg: bodyWeightAt(user, Date.now()),
      note: 'Внесено из библиотеки упражнений',
    });
    setPastWorkouts(prev => insertWorkoutByDate(prev, record));
  };

  const handleShareRecordToCommunity = (_record: PersonalRecord) => {
    // Shared record placeholder
  };

  // Natural Language Interface / Voice AI Handlers
  const handleLogWorkoutFromAi = (exercise: string, weight: number, reps: number, sets = 1, rpe = 8) => {
    const oneRM = Math.round(weight * (1 + reps / 30));
    const nowIso = new Date().toISOString();
    const newRecord: WorkoutRecord = {
      id: `rec_nli_${Date.now()}`,
      title: 'Запись через ИИ (голос или текст)',
      date: 'Сегодня',
      startedAt: nowIso,
      completedAt: nowIso,
      durationMinutes: 45,
      totalTonnageKg: weight * reps * sets,
      status: 'completed',
      exercises: [{
        exerciseId: `ex_nli_${Date.now()}`,
        name: exercise,
        best1RM: oneRM,
        sets: Array.from({ length: sets }).map((_, i) => ({
          id: `set_nli_${Date.now()}_${i}`,
          setNumber: i + 1,
          weight,
          reps,
          rpe,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          calculated1RM: oneRM,
          normalizedRepsAt100kg: Math.max(0, Math.round(reps * (weight / 100))),
        })),
      }],
    };
    setPastWorkouts(prev => [newRecord, ...prev]);
    setUser(prev => ({
      ...prev,
      streakDays: prev.streakDays + 1,
      disciplineScore: Math.min(100, prev.disciplineScore + 2),
      longestStreak: Math.max(prev.longestStreak, prev.streakDays + 1),
    }));
  };

  /** Добавляет завершённую тренировку цикла в историю и двигает дисциплину. */
  const handleLogCycleWorkout = (record: WorkoutRecord) => {
    const nowIso = record.completedAt || new Date().toISOString();
    setPastWorkouts(prev => [record, ...prev]);
    setUser(prev => {
      const first = !prev.disciplineStartedAt;
      const nextStreak = prev.streakDays + 1;
      return {
        ...prev,
        disciplineStartedAt: prev.disciplineStartedAt || nowIso,
        disciplineScore: first ? 100 : Math.min(100, prev.disciplineScore + 2),
        streakDays: nextStreak,
        longestStreak: Math.max(prev.longestStreak, nextStreak),
        disciplineEvents: [
          {
            id: `dev_${Date.now()}`,
            date: nowIso.slice(0, 10),
            habit: 'cycle' as const,
            type: first ? ('start' as const) : ('complete' as const),
            points: first ? 0 : 2,
            note: record.title,
          },
          ...(prev.disciplineEvents || []),
        ].slice(0, 300),
      };
    });
  };

  /** Чат-фиксация тренировки по активному циклу: отмечает следующий невыполненный день. */
  const handleFixCycleWorkoutFromChat = (note: string) => {
    const active = loadActiveCycle();
    if (!active) return null;
    const template = cycleTemplateById(active.templateId, loadCustomCycles());
    if (!template) return null;
    const week = template.weeks[active.weekIndex];
    if (!week || week.days.length === 0) return null;

    const day =
      week.days.find(item => !active.completed[`${active.weekIndex}-${item.id}`]) || week.days[0];
    const key = `${active.weekIndex}-${day.id}`;
    const nowIso = new Date().toISOString();
    const nextActive = {
      ...active,
      completed: { ...active.completed, [key]: true },
      completedAt: { ...(active.completedAt || {}), [key]: nowIso },
      notes: { ...(active.notes || {}), [key]: note.slice(0, 160) },
    };
    saveActiveCycle(nextActive);
    window.dispatchEvent(new Event('getfit-cycle-updated'));

    let tonnage = 0;
    const exercises = day.exercises.map((exercise, index) => {
      const weight = calculateCycleWeight(exercise.percent, exercise.lift, active.maxes, active.mainLift);
      const reps = Number.parseInt(exercise.reps, 10) || 1;
      tonnage += weight * reps * exercise.sets;
      const oneRM = weight > 0 ? Math.round(weight * (1 + reps / 30) * 10) / 10 : 0;
      return {
        exerciseId: `cycle_${template.id}_${index}`,
        name: exercise.name,
        notes: exercise.note,
        best1RM: oneRM || undefined,
        sets: Array.from({ length: exercise.sets }).map((_, setIndex) => ({
          id: `cycle_set_${Date.now()}_${index}_${setIndex}`,
          setNumber: setIndex + 1,
          weight,
          reps,
          rpe: 8,
          timestamp: nowIso,
          calculated1RM: oneRM,
          normalizedRepsAt100kg: Math.max(0, Math.round(reps * (weight / 100))),
        })),
      };
    });

    const record: WorkoutRecord = {
      id: `cycle_record_${Date.now()}`,
      planId: `cycle_${template.id}`,
      title: `${template.name} · Неделя ${active.weekIndex + 1} · ${day.label}`,
      date: nowIso.slice(0, 10),
      startedAt: nowIso,
      completedAt: nowIso,
      durationMinutes: Math.max(30, day.exercises.length * 10),
      exercises,
      totalTonnageKg: Math.round(tonnage),
      status: 'completed',
    };
    handleLogCycleWorkout(record);

    return {
      label: `${template.name}: ${day.label}`,
      details: `Неделя ${active.weekIndex + 1} · ${day.exercises.length} упражнений · ${Math.round(tonnage)} кг общего объёма`,
    };
  };

  /**
   * Старый глобальный ИИ-чат пишет свои показатели в тот же ключ, что и
   * Лаборатория. Храним в актуальном формате (values по датам) и дублируем
   * в облако, чтобы замер не потерялся после синхронизации.
   */
  const handleLogMetricFromAi = (name: string, value: number, unit: string, category?: string) => {
    const cleanName = String(name || '').trim();
    if (!cleanName || !Number.isFinite(Number(value))) return;
    if (cleanName.toLowerCase().includes('вес')) {
      setUser(prev => ({ ...prev, currentWeight: Number(value) }));
    }
    const date = localDayKey();
    const nowIso = new Date().toISOString();
    let nextMetric: ReturnType<typeof normalizeCustomMetric> = null;
    try {
      const raw = localStorage.getItem('getfit_custom_metrics');
      const parsed = raw ? JSON.parse(raw) : [];
      const list: any[] = Array.isArray(parsed) ? parsed : [];
      const existingRaw = list.find(
        (item: any) =>
          item && typeof item === 'object' &&
          String(item.name || '').trim().toLowerCase() === cleanName.toLowerCase(),
      );
      const existing = existingRaw ? normalizeCustomMetric(existingRaw) : null;
      const base: any = existing || {
        id: newLabId('cm'),
        name: cleanName,
        unit: unit || 'ед.',
        category: category || 'physical',
        trackingType: 'number',
        values: {},
      };
      nextMetric = normalizeCustomMetric({
        ...base,
        name: base.name || cleanName,
        values: {
          ...(base.values || {}),
          [date]: { date, value: Number(value) },
        },
        createdAt: base.createdAt || nowIso,
        updatedAt: nowIso,
      });
      if (!nextMetric) return;
      const nextList = [
        nextMetric,
        ...list.filter((item: any) => {
          if (!item || typeof item !== 'object') return false;
          if (item.id && item.id === nextMetric!.id) return false;
          return String(item.name || '').trim().toLowerCase() !== nextMetric!.name.toLowerCase();
        }),
      ];
      localStorage.setItem('getfit_custom_metrics', JSON.stringify(nextList));
      window.dispatchEvent(new Event('storage'));
    } catch {
      return;
    }
    apiFetch('/api/custom-metrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ metric: nextMetric }),
    }).catch(() => {});
  };

  const handleLogDailyStateFromAi = (sleepHours: number, notes?: string, quality?: number) => {
    const sleepQuality = quality || (sleepHours < 6.5 ? 5 : 8);
    const feelingVal = sleepHours < 6 ? 'exhausted' : sleepHours < 7.5 ? 'normal' : sleepHours < 9 ? 'rested' : 'peak';
    const newSleep: SleepRecord = {
      id: `slp_${Date.now()}`,
      date: localDayKey(),
      bedtime: '23:30',
      wakeTime: '07:30',
      durationHours: sleepHours,
      qualityScore: sleepQuality,
      feeling: feelingVal,
      notes: notes || 'Записано через Natural Language Interface',
    };
    setSleepRecords(prev => [newSleep, ...prev]);

    const readinessScore = Math.min(100, Math.round((sleepHours / 8) * 85 + (sleepQuality / 10) * 15));
    setUser(prev => ({
      ...prev,
      dailyReadiness: {
        date: localDayKey(),
        sleepHours,
        sleepQuality,
        readinessScore,
        overallReadinessScore: readinessScore,
        autoAdjustRecommendation: sleepHours < 6.5
          ? 'Недосып: снизьте рабочий вес или оставьте один подход в запасе.'
          : 'Нервная система восстановлена: хороший день для силовых подходов!',
      },
    }));
  };

  const handleCreateExperimentFromAi = (title: string, hypothesis: string, dependentMetric?: string, independentMetrics?: string[], durationDays?: number) => {
    const days = Math.max(1, Math.min(365, Math.round(Number(durationDays) || 21)));
    const factorNames = (Array.isArray(independentMetrics) && independentMetrics.length
      ? independentMetrics
      : ['Креатин 5 г в день'])
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .slice(0, 10);
    const nowIso = new Date().toISOString();
    const experiment = normalizeExperiment({
      id: newLabId('exp'),
      title: String(title || '').trim() || 'Новый эксперимент',
      hypothesis: hypothesis || '',
      design: 'continuous',
      startDate: localDayKey(),
      durationDays: days,
      status: 'active',
      dependentMetric: {
        name: String(dependentMetric || '').trim() || 'Лучший вес в жиме лёжа',
        unit: 'кг',
        type: 'performance',
      },
      independentMetrics: factorNames.map((name) => ({
        name,
        unit: 'ед',
        type: 'supplement',
      })),
      dailyLogs: {},
      reminders: { enabled: true, time: '20:00' },
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    if (!experiment) return;
    try {
      const raw = localStorage.getItem('getfit_experiments');
      const parsed = raw ? JSON.parse(raw) : [];
      const list: any[] = Array.isArray(parsed) ? parsed : [];
      const nextList = [
        experiment,
        ...list.filter((item: any) => !item || typeof item !== 'object' || item.id !== experiment.id),
      ];
      localStorage.setItem('getfit_experiments', JSON.stringify(nextList));
      window.dispatchEvent(new Event('storage'));
    } catch {
      /* localStorage может быть недоступен — облако всё равно попробуем */
    }
    apiFetch('/api/experiments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ experiment }),
    }).catch(() => {});
  };

  const handleResetAllData = () => {
    localStorage.clear();
    setUser(INITIAL_USER_PROFILE);
    setWorkoutPlans(INITIAL_WORKOUT_PLANS);
    setPastWorkouts(INITIAL_PAST_WORKOUTS);
    setBattles(INITIAL_FRIEND_BATTLES);
    setPenalties(INITIAL_PENALTIES);
    setAchievements(INITIAL_ACHIEVEMENTS);
    setDailyNutritionRecords([]);
    setSleepRecords([]);
    setCustomFoods([]);
    setPersonalRecords(INITIAL_PERSONAL_RECORDS);
    setProgressVariants(buildSeedProgressVariants());
    setPerformanceEntries([]);
    setMarathons([]);
    setKnowledgeNotes([]);
    setKnowledgeReminders([]);
  };

  const pendingPenaltiesCount = penalties.filter(p => p.status === 'pending').length;
  const disciplineSettings = useMemo(
    () => normalizeDisciplineSettings(user.disciplineSettings),
    [user.disciplineSettings],
  );
  const disciplineActive = useMemo(
    () => disciplineIsActive(disciplineSettings, workoutPlans),
    [disciplineSettings, workoutPlans],
  );
  const disciplineLevelMeta = disciplineLevel(user.disciplineScore, disciplineActive);

  const knowledgeLinkedExercises = useMemo(
    () => EXERCISE_CATALOG.map(exercise => ({ id: exercise.id, name: exercise.name })),
    [],
  );
  const knowledgeLinkedCycles = useMemo(() => {
    const custom = loadCustomCycles();
    const seen = new Set<string>();
    return [...CYCLE_TEMPLATES, ...custom]
      .filter(template => {
        if (seen.has(template.id)) return false;
        seen.add(template.id);
        return true;
      })
      .map(template => ({ id: template.id, title: template.name }));
  }, []);

  const globalKnowledgeDue = useMemo(() => {
    let ack: Record<string, string> = {};
    try {
      ack = JSON.parse(localStorage.getItem('getfit_knowledge_reminder_ack') || '{}') || {};
    } catch {
      ack = {};
    }
    const today = localDayKey(knowledgeClock);
    return getDueKnowledgeReminders(knowledgeNotes, knowledgeReminders, knowledgeClock).filter(
      item => ack[item.key] !== today,
    );
  }, [knowledgeNotes, knowledgeReminders, knowledgeClock]);

  const dismissGlobalKnowledgeDue = (key: string) => {
    try {
      const ack = JSON.parse(localStorage.getItem('getfit_knowledge_reminder_ack') || '{}') || {};
      ack[key] = localDayKey(knowledgeClock);
      localStorage.setItem('getfit_knowledge_reminder_ack', JSON.stringify(ack));
    } catch {
      /* ignore */
    }
    setKnowledgeClock(new Date(knowledgeClock.getTime() + 1));
  };

  const storageWarning =
    storageMode === 'unavailable'
      ? '⛔ база недоступна — данные не сохраняются'
      : storageMode === 'file'
        ? '⚠ без базы данных — данные не переживут перезапуск сервера'
        : syncStatus === 'offline'
          ? '⚠ нет связи с облаком — изменения пока на устройстве'
          : syncStatus === 'local'
            ? '⚠ локальный режим — открой приложение через Telegram'
            : null;
  const storageWarningClass =
    storageMode === 'unavailable'
      ? 'border-rose-500/40 bg-rose-950/70 text-rose-300'
      : 'border-amber-500/40 bg-amber-950/70 text-amber-300';

  return (
    <div className="min-h-screen bg-[#070a0d] text-slate-100 flex justify-center selection:bg-emerald-500 selection:text-slate-950 font-sans antialiased">
      {/* Mobile container constrained to 480px width (Telegram Mini App viewport standard) */}
      <div className="w-full max-w-lg min-h-screen flex flex-col bg-[#0b0f12] shadow-2xl relative border-x border-[#161f28]/60">
        
        {/* Fixed Telegram Mini App Header */}
        <TelegramHeader
          user={user}
          title="GetFit"
          subtitle="AI Fitness & Discipline"
          disciplineScore={user?.disciplineStartedAt ? user.disciplineScore : 0}
          streakDays={user?.streakDays}
          isWorkoutActive={Boolean(activeWorkoutPlan)}
          showDiscipline={features.discipline}
          onOpenLiveWorkout={() => setIsLiveWorkoutOpen(true)}
          onProfileClick={() => setCurrentTab('profile')}
          onOpenAiSettings={() => setIsAiSettingsOpen(true)}
          onOpenTutorial={() => setActiveTour('main')}
        />

        {/* Постоянное предупреждение о хранилище: в потоке, а не поверх контента */}
        {storageWarning && (
          <div
            className={`relative z-10 border-b px-3 py-1.5 text-[10px] font-mono ${storageWarningClass}`}
            title={
              storageMode === 'unavailable'
                ? 'Сервер не может подключиться к базе. Если это бесплатный Supabase — проект мог уйти в паузу: открой дашборд Supabase и нажми Resume project'
                : storageMode === 'file'
                  ? 'Сервер работает без Postgres: данные исчезнут при перезапуске. Подключи DATABASE_URL (Supabase)'
                  : 'Состояние синхронизации с облаком'
            }
          >
            {storageWarning}
          </div>
        )}

        {/* Floating banner if active workout is currently minimized */}
        {activeWorkoutPlan && !isLiveWorkoutOpen && (
          <div className="relative z-10 bg-emerald-500 text-slate-950 px-4 py-2 flex items-center justify-between shadow-md">
            <div className="flex items-center gap-2 text-xs font-bold">
              <span className="w-2 h-2 rounded-full bg-slate-950 animate-ping" />
              <span>Идет тренировка: {activeWorkoutPlan.title}</span>
            </div>
            <button
              onClick={() => setIsLiveWorkoutOpen(true)}
              className="bg-slate-950 text-emerald-400 text-[11px] font-bold px-2.5 py-1 rounded-lg"
            >
              Открыть чат с ИИ
            </button>
          </div>
        )}

        {/* Main Tab Content */}
        <main className="flex-1 px-3 pt-3 pb-12 overflow-y-auto">
          {currentTab !== 'profile' && globalKnowledgeDue.length > 0 ? (
            <div className="mb-3 space-y-1.5">
              {globalKnowledgeDue.slice(0, 2).map(item => (
                <div
                  key={item.key}
                  className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5"
                >
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-amber-500/15 text-amber-300">
                    <Bell className="h-3 w-3" />
                  </span>
                  <button
                    type="button"
                    onClick={() => openProfileAt('notes')}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                      Напоминание из заметок
                    </div>
                    <div className="truncate text-[11px] font-semibold text-slate-100">{item.note.title}</div>
                    <div className="line-clamp-1 text-[10px] text-slate-400">{item.note.content}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => dismissGlobalKnowledgeDue(item.key)}
                    className="shrink-0 rounded-lg bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-500/25"
                  >
                    Понял
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {postWorkoutNotes.length > 0 && !isLiveWorkoutOpen ? (
            <div className="mb-3 rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                  После тренировки
                </div>
                <button
                  type="button"
                  onClick={() => setPostWorkoutNotes([])}
                  className="rounded px-1 text-[10px] font-semibold text-slate-400 hover:text-slate-200"
                >
                  Скрыть
                </button>
              </div>
              <div className="space-y-1">
                {postWorkoutNotes.slice(0, 3).map(note => (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => {
                      openProfileAt('notes');
                      setPostWorkoutNotes([]);
                    }}
                    className="block w-full rounded-lg px-1 py-0.5 text-left hover:bg-cyan-500/10"
                  >
                    <span className="block truncate text-[11px] font-semibold text-slate-100">{note.title}</span>
                    <span className="line-clamp-1 text-[10px] text-slate-400">{note.content}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  openProfileAt('notes');
                  setPostWorkoutNotes([]);
                }}
                className="mt-1.5 text-[10px] font-bold text-cyan-300 hover:text-cyan-200"
              >
                Открыть заметки →
              </button>
            </div>
          ) : null}

          {isLiveWorkoutOpen && activeWorkoutPlan ? (
            suspense(
            <AiWorkoutLive
              plan={activeWorkoutPlan}
              user={user}
              pastWorkouts={trainingSessions}
              onFinishWorkout={handleFinishLiveWorkout}
              onClose={() => setIsLiveWorkoutOpen(false)}
              onSaveAsTemplate={handleSaveCustomTemplate}
            />
            )
          ) : (
            <Suspense fallback={<ScreenLoader />}>
            <>
              {currentTab === 'today' && (
                <TodayView
                  user={user}
                  plans={workoutPlans}
                  pastWorkouts={trainingSessions}
                  dailyRecords={dailyNutritionRecords}
                  sleepRecords={sleepRecords}
                  onStartPlan={handleStartPlan}
                  onStartFreeWorkout={handleStartFreeWorkout}
                  onNavigate={tab => setCurrentTab(tab)}
                  onOpenNutrition={openNutritionAt}
                  onOpenProgress={() => openProgressAt()}
                  onOpenDiscipline={features.discipline ? () => setCurrentTab('discipline') : undefined}
                  pendingPenaltiesCount={pendingPenaltiesCount}
                />
              )}

              {currentTab === 'workouts' && (
                <WorkoutsHub
                  plans={workoutPlans}
                  pastWorkouts={pastWorkouts}
                  onStartPlan={handleStartPlan}
                  onAddPlan={newPlan => setWorkoutPlans(prev => [...prev, newPlan])}
                  onStartFreeWorkout={handleStartFreeWorkout}
                  activeWorkoutPlan={activeWorkoutPlan}
                  onResumeActiveWorkout={() => setIsLiveWorkoutOpen(true)}
                  user={user}
                  onUpdateUser={updated => setUser(prev => ({ ...prev, ...updated }))}
                  customTemplates={customTemplates}
                  onSaveTemplate={handleSaveCustomTemplate}
                  features={features}
                  openTemplatesSignal={templateOpenSignal}
                  onMarathonOpened={() => setMarathonsOpened(true)}
                  marathons={marathons}
                  onUpdateMarathons={setMarathons}
                  knowledgeNotes={knowledgeNotes}
                  knowledgeReminders={knowledgeReminders}
                  onOpenKnowledge={() => openProfileAt('notes')}
                  openProgressSignal={progressOpenSignal}
                  personalRecords={personalRecords}
                  onAddManualWorkout={handleAddManualWorkout}
                  progressVariants={progressVariants}
                  performanceEntries={performanceEntries}
                  onAddPerformanceEntry={handleAddPerformanceEntry}
                  onCreateProgressVariant={handleCreateProgressVariant}
                  onRenameProgressVariant={handleRenameProgressVariant}
                  onMergeProgressVariants={handleMergeProgressVariants}
                  onUpdatePersonalRecord={handleUpdatePersonalRecord}
                  onOpenFullWorkout={handleOpenFullWorkout}
                  progressTarget={progressTarget}
                  onOpenBody={() => openProfileAt('inbody')}
                  onOpenInBody={() => openProfileAt('inbody')}
                  onOpenProfileRecords={() => setCurrentTab('profile')}
                  onAddOneRepMaxToProgress={handleAddOneRepMaxToProgress}
                  onOpenStats={() => {
                    hapticImpact('light');
                    setIsStatsOpen(true);
                  }}
                />
              )}

              {currentTab === 'nutrition' && (
                <NutritionSleepTracker
                  user={user}
                  dailyRecords={dailyNutritionRecords}
                  onUpdateDailyRecords={setDailyNutritionRecords}
                  sleepRecords={sleepRecords}
                  onUpdateSleepRecords={setSleepRecords}
                  pastWorkouts={trainingSessions}
                  onUpdateUser={updated => setUser(prev => ({ ...prev, ...updated }))}
                  customFoods={customFoods}
                  initialSubTab={nutritionRequest?.subTab}
                  initialAddFood={Boolean(nutritionRequest?.addFood)}
                  onSaveCustomFood={newFood => {
                    setCustomFoods(prev => {
                      const idx = prev.findIndex(f => f.id === newFood.id || f.name.toLowerCase() === newFood.name.toLowerCase());
                      if (idx >= 0) {
                        const cp = [...prev];
                        cp[idx] = newFood;
                        return cp;
                      }
                      return [newFood, ...prev];
                    });
                  }}
                />
              )}

              {currentTab === 'ranks' && features.ranks && (
                <SportsRanks
                  user={user}
                  onSetTargetRank={handleSetTargetRank}
                  workouts={pastWorkouts}
                  performanceEntries={performanceEntries}
                  personalRecords={personalRecords}
                  progressVariants={progressVariants}
                  onUpdateUser={updated => setUser(prev => ({ ...prev, ...updated }))}
                  onSyncToProgress={handleRankSyncToProgress}
                  onSaveTemplates={templates => templates.forEach(handleSaveCustomTemplate)}
                />
              )}

              {currentTab === 'battles' && features.battles && (
                <FriendBattles
                  battles={battles}
                  onAddBattle={handleAddBattle}
                  onUpdateProgress={handleUpdateBattleProgress}
                  user={user}
                  workoutPlans={workoutPlans}
                  onUpdateUser={updated => setUser(prev => ({ ...prev, ...updated }))}
                />
              )}

              {currentTab === 'discipline' && features.discipline && (
                <DisciplineTracker
                  user={user}
                  penalties={penalties}
                  workoutPlans={workoutPlans}
                  pastWorkouts={trainingSessions}
                  dailyNutritionRecords={dailyNutritionRecords}
                  sleepRecords={sleepRecords}
                  marathons={marathons}
                  onResolvePenalty={handleResolvePenalty}
                  onRescheduleWorkout={handleRescheduleWorkout}
                  onApplyPenalty={handleApplyPenalty}
                  onAssignPenalty={handleAssignPenalty}
                  onCloseDisciplineDay={handleCloseDisciplineDay}
                  onUpdateUser={updated => setUser(prev => ({ ...prev, ...updated }))}
                  inviteCode={disciplineInviteCode}
                  onInviteHandled={() => setDisciplineInviteCode(null)}
                />
              )}

              {currentTab === 'lab' && features.lab && (
                <ResearchLabView
                  user={user}
                  pastWorkouts={pastWorkouts}
                  trainingSessions={trainingSessions}
                  performanceEntries={performanceEntries}
                  progressVariants={progressVariants}
                  sleepRecords={sleepRecords}
                  dailyNutritionRecords={dailyNutritionRecords}
                  aiAvailable={
                    !aiProviders ||
                    Boolean(aiProviders.groq || aiProviders.gemini || aiProviders.deepseek)
                  }
                  onUpdateUser={updated => setUser(prev => ({ ...prev, ...updated }))}
                  onOpenProgress={openProgressAt}
                  cycleRequest={labCycleRequest}
                />
              )}

              {currentTab === 'periodization' && features.periodization && (
                <PeriodizationView
                  user={user}
                  pastWorkouts={trainingSessions}
                  onUpdateUser={updated => setUser(prev => ({ ...prev, ...updated }))}
                  onLogWorkout={handleLogCycleWorkout}
                  onResearchCycle={
                    features.lab
                      ? (block) => {
                          setLabCycleRequest({ cycle: block, nonce: Date.now() });
                          setCurrentTab('lab');
                        }
                      : undefined
                  }
                />
              )}

              {currentTab === 'profile' && (
                <ProfileView
                  user={user}
                  personalRecords={personalRecords}
                  progressVariants={progressVariants}
                  onUpdateUser={updated =>
                    setUser(prev => ({
                      ...prev,
                      ...(typeof updated === 'function' ? updated(prev) : updated),
                    }))
                  }
                  onAddPersonalRecord={handleAddPersonalRecord}
                  onUpdatePersonalRecord={handleUpdatePersonalRecord}
                  onShareRecordToCommunity={handleShareRecordToCommunity}
                  onOpenProgressRecord={(recordId, variantId) =>
                    openProgressAt({ recordId, variantId })
                  }
                  onResetAllData={handleResetAllData}
                  onExportData={handleExportData}
                  onImportData={handleImportData}
                  onOpenAiSettings={() => setIsAiSettingsOpen(true)}
                  activeTour={activeTour}
                  tourStatus={tourStatus}
                  onReplayTour={handleReplayTour}
                  onResetTours={handleResetTours}
                  syncStatus={syncStatus}
                  storageMode={storageMode}
                  aiProviders={aiProviders}
                  dailyRecords={dailyNutritionRecords}
                  sleepRecords={sleepRecords}
                  pastWorkouts={pastWorkouts}
                  onOpenBodyProgress={() => openProgressAt({ bodyMetricKey: 'body.weight' })}
                  initialTab={profileInitialTab}
                  scrollTarget={profileScrollTarget}
                  focusNonce={profileFocusNonce}
                  knowledgeNotes={knowledgeNotes}
                  knowledgeReminders={knowledgeReminders}
                  onChangeKnowledgeNotes={setKnowledgeNotes}
                  onChangeKnowledgeReminders={setKnowledgeReminders}
                  linkedExercises={knowledgeLinkedExercises}
                  linkedCycles={knowledgeLinkedCycles}
                  onAskAi={(prompt) => {
                    setGlobalAiPrompt(prompt);
                    setIsGlobalAiChatOpen(true);
                  }}
                  aiAvailable={
                    !aiProviders ||
                    Boolean(aiProviders.groq || aiProviders.gemini || aiProviders.deepseek)
                  }
                />
              )}
            </>
            </Suspense>
          )}
        </main>

        <WorkoutProgressPrompt
          record={workoutProgressPrompt}
          onClose={() => setWorkoutProgressPrompt(null)}
          onOpenProgress={handlePromptOpenProgress}
          onSaveWholeWorkout={handleSaveWholeWorkoutAsPerformance}
        />

        {/* Global AI assistant button (compact, does not cover content) */}
        {!isLiveWorkoutOpen && (
          <button
            onClick={() => setIsGlobalAiChatOpen(true)}
            className="fixed bottom-[calc(68px_+_var(--tg-safe-bottom))] right-2 z-30 flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-tr from-emerald-600 to-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/25 hover:scale-105 active:scale-95 transition-all border border-emerald-300/40"
            title="ИИ-помощник"
            aria-label="ИИ-помощник"
          >
            <Bot className="h-4 w-4" />
            <Mic className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 text-slate-950" />
            <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-slate-950 animate-pulse" />
          </button>
        )}

        {/* Global AI Chat / Natural Language Interface Modal */}
        {suspense(
        <GlobalAiChatModal
          isOpen={isGlobalAiChatOpen}
          seedPrompt={globalAiPrompt}
          onClose={() => {
            setIsGlobalAiChatOpen(false);
            setGlobalAiPrompt(null);
          }}
          user={user}
          onUpdateUser={updated => setUser(prev => ({ ...prev, ...updated }))}
          onAddPenalty={handleApplyPenalty}
          onLogWorkout={handleLogWorkoutFromAi}
          onLogMetric={handleLogMetricFromAi}
          onLogDailyState={handleLogDailyStateFromAi}
          onCreateExperiment={handleCreateExperimentFromAi}
          onFixCycleWorkout={handleFixCycleWorkoutFromChat}
          knowledgeNotes={knowledgeNotes}
          onCreateKnowledgeNote={note => setKnowledgeNotes(prev => [note, ...prev])}
        />
        )}

        {/* AI Brain & Personal Prompt Settings Modal */}
        {suspense(
        <AiSettingsModal
          isOpen={isAiSettingsOpen}
          onClose={() => setIsAiSettingsOpen(false)}
          user={user}
          onUpdateUser={updated => setUser(prev => ({ ...prev, ...updated }))}
        />
        )}

        {/* Interactive Onboarding First-Time User Guide & Help Tour */}
        {suspense(
        <InteractiveTour
          key={activeTour ?? 'idle'}
          isOpen={Boolean(activeTour)}
          steps={activeTourSteps}
          tourId={activeTour ?? 'main'}
          onClose={handleCloseTour}
          onNavigateTab={(tab) => {
            setIsLiveWorkoutOpen(false);
            setCurrentTab(tab);
          }}
        />
        )}

        {/* Отчёт за период: открывается кнопкой из «Прогресса» */}
        {isStatsOpen && suspense(
          <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-start justify-center p-3 overflow-y-auto">
            <div className="w-full max-w-lg my-4">
              <StatsView
                user={user}
                pastWorkouts={trainingSessions}
                dailyNutritionRecords={dailyNutritionRecords}
                sleepRecords={sleepRecords}
                battles={battles}
                showBattles={features.battles}
                onClose={() => setIsStatsOpen(false)}
              />
            </div>
          </div>
        )}

        {/* Полный ручной ввод тренировки: открывается из «Прогресса» и «Тренировок» */}
        {isFullWorkoutOpen && suspense(
          <FullWorkoutModal
            isOpen={isFullWorkoutOpen}
            onClose={() => {
              setIsFullWorkoutOpen(false);
              setFullWorkoutDraft(undefined);
            }}
            user={user}
            variants={progressVariants}
            initialDraft={fullWorkoutDraft}
            onCreateVariant={handleCreateProgressVariant}
            onOpenPerformanceDraft={handleOpenPerformanceDraft}
            onSave={handleAddFullWorkout}
          />
        )}

        {/* Комплекс/кардио, распознанные в форме тренировки, ведутся в своей форме */}
        <PerformanceEntryModal
          isOpen={isGlobalPerformanceOpen}
          onClose={() => {
            setIsGlobalPerformanceOpen(false);
            setGlobalPerformanceDraft(undefined);
          }}
          user={user}
          variants={progressVariants}
          initialDraft={globalPerformanceDraft}
          onCreateVariant={handleCreateProgressVariant}
          onSave={handleAddPerformanceEntry}
        />

        {/* Всплывающее уведомление о зарубе (со ссылкой-приглашением, если есть) */}
        {battleNotice && (
          <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold shadow-xl space-y-1.5">
            <div>{battleNotice.text}</div>
            {battleNotice.link && (
              <div className="flex items-center gap-2">
                <span className="flex-1 truncate font-mono text-[10px] bg-emerald-950/20 rounded px-1.5 py-1">
                  {battleNotice.link}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    hapticImpact('medium');
                    shareToTelegram(battleNotice.link as string, '⚔️ Принимай вызов — заруба в GetFit!');
                  }}
                  className="px-2 py-1 rounded-lg bg-slate-950 text-emerald-300 text-[10px] font-bold"
                >
                  Отправить
                </button>
                <button
                  type="button"
                  onClick={() => copyToClipboard(battleNotice.link as string)}
                  className="px-2 py-1 rounded-lg bg-slate-950 text-emerald-300 text-[10px] font-bold"
                >
                  Копировать
                </button>
                <button
                  type="button"
                  onClick={() => setBattleNotice(null)}
                  className="px-2 py-1 rounded-lg bg-slate-950/20 text-slate-900 text-[10px] font-bold"
                >
                  ОК
                </button>
              </div>
            )}
          </div>
        )}

        {/* Fixed Bottom Navigation */}
        <Navigation
          currentTab={currentTab}
          onChangeTab={tab => {
            setIsLiveWorkoutOpen(false);
            setCurrentTab(tab);
          }}
          pendingPenaltiesCount={pendingPenaltiesCount}
          features={features}
          onOpenSectionSettings={() => openProfileAt('settings', { scrollTo: 'feature-settings' })}
        />
      </div>
    </div>
  );
}
