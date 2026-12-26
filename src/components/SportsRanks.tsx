import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Target,
  Dumbbell,
  Sparkles,
  Footprints,
  Timer,
  Zap,
  ArrowRight,
  Layers,
  Bot,
  ClipboardList,
  Send,
  Play,
  Trash2,
  Plus,
  Calendar,
  Info,
  AlertTriangle,
  FileText,
  RefreshCw,
  Pencil,
  ShieldCheck,
  Save,
  X,
} from 'lucide-react';
import type {
  PerformanceEntry,
  PersonalRecord,
  ProgressVariant,
  RankGoalPlan,
  RankLevel,
  SportMovement,
  SportRankGoal,
  SportRankManualResult,
  SportRankState,
  UserProfile,
  WorkoutPlan,
  WorkoutRecord,
} from '../types';
import {
  SPORT_MOVEMENTS,
  compareResultWithRanks,
  getMovementGroups,
  rankCatalogSummary,
  RankComparisonResult,
} from '../data/ranksData';
import {
  disciplineFullLabel,
  normalizeSelectedDisciplines,
  rankCategoriesForDisciplines,
} from '../lib/disciplines';
import {
  buildRankProgressRecord,
  collectRankSummaries,
  migrateLegacyRankState,
  normalizeRankState,
  type MovementRankSummary,
} from '../lib/rankResults';
import {
  analyzeRankTextLocal,
  type RankParsedFinding,
  type RankTextAnalysis,
} from '../lib/rankText';
import {
  applyMentorAnswers,
  buildFallbackRankPlan,
  buildMentorQuestions,
  rankLevelTitle,
  type MentorQuestion,
  type RankPlanRequest,
} from '../lib/rankMentor';
import {
  buildInitialCycleMaxes,
  movementShortName,
  planToWorkoutTemplates,
  savePlanTemplatesToStorage,
  startRankPlanCycle,
} from '../lib/rankPlan';
import { aiJson } from '../lib/aiClient';
import { localDayKey } from '../lib/date';

const FEDERATION_LABELS: Record<string, string> = {
  WRPF: 'WRPF (Пауэрлифтинг)',
  WSF: 'WSF (Стритлифтинг)',
  'ФПР / ЕВСК': 'ФПР / ЕВСК (Пауэрлифтинг)',
  'Минспорт / ЕВСК': 'ЕВСК (бег и спорт)',
  'World Aquatics': 'World Aquatics (плавание)',
  'Общая форма / Фитнес': 'Общая форма и шаги',
  ФСМ: 'ФСМ (силовое многоборье)',
};

type RanksTab = 'my' | 'check' | 'norms' | 'ai';

const TABS: Array<{ id: RanksTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'my', label: 'Мои разряды', icon: Award },
  { id: 'check', label: 'Проверить', icon: Sparkles },
  { id: 'norms', label: 'Нормативы', icon: Layers },
  { id: 'ai', label: 'ИИ-разбор', icon: Bot },
];

function firstRelevantMovementId(categories: string[]): string {
  return (
    SPORT_MOVEMENTS.find((movement) => categories.includes(movement.category))?.id ||
    SPORT_MOVEMENTS[0]?.id ||
    'wrpf_bench_press'
  );
}

function movementById(id: string): SportMovement | undefined {
  return SPORT_MOVEMENTS.find((movement) => movement.id === id);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatValue(value: number, unit: string): string {
  if (!Number.isFinite(value)) return '—';
  return `${round1(value)} ${unit}`;
}

function isLowerBetter(movement: SportMovement): boolean {
  return Boolean(movement.isLowerBetter || movement.valueKind === 'time');
}

function statusLine(summary: MovementRankSummary): string {
  const comparison = summary.comparison;
  if (!comparison) return 'Норматив не найден в справочнике.';
  if (!comparison.available) return comparison.missingReason || 'Таблица нормативов не загружена.';
  if (comparison.currentRank) return comparison.currentRank.title;
  return 'Пока ниже первого разряда';
}

interface ManualDraft {
  movementId: string;
  value: string;
  date: string;
  note: string;
  manualOnly: boolean;
}

interface SportsRanksProps {
  user: UserProfile;
  onSetTargetRank: (
    title: string,
    movementId: string,
    goalValue: number,
    extra?: { level?: RankLevel; targetDate?: string; movementName?: string },
  ) => void;
  workouts?: WorkoutRecord[];
  performanceEntries?: PerformanceEntry[];
  personalRecords?: PersonalRecord[];
  progressVariants?: ProgressVariant[];
  onUpdateUser?: (updated: Partial<UserProfile>) => void;
  /** Внести ручной результат в «Прогресс» сегодняшней датой. Возвращает ссылку на запись. */
  onSyncToProgress?: (movement: SportMovement, value: number, note?: string) => string | null;
  onSaveTemplates?: (templates: WorkoutPlan[]) => void;
}

export const SportsRanks: React.FC<SportsRanksProps> = ({
  user,
  onSetTargetRank,
  workouts = [],
  performanceEntries = [],
  personalRecords = [],
  progressVariants = [],
  onUpdateUser,
  onSyncToProgress,
  onSaveTemplates,
}) => {
  const today = localDayKey();
  const [activeTab, setActiveTab] = useState<RanksTab>('check');

  // --- Каталог и проверка ---
  const [federationFilter, setFederationFilter] = useState<string>('all');
  const [showAllMovements, setShowAllMovements] = useState(false);
  const disciplineKey = normalizeSelectedDisciplines(user?.selectedDisciplines).join(',');
  const allowedCategories = useMemo(
    () => rankCategoriesForDisciplines(disciplineKey.split(',')),
    [disciplineKey],
  );
  const relevantMovements = useMemo(
    () => SPORT_MOVEMENTS.filter((movement) => allowedCategories.includes(movement.category)),
    [allowedCategories],
  );
  const [selectedMovementId, setSelectedMovementId] = useState<string>(() =>
    firstRelevantMovementId(rankCategoriesForDisciplines(user?.selectedDisciplines)),
  );
  const [inputWeight, setInputWeight] = useState<number>(user?.currentWeight || 0);
  const [inputResult, setInputResult] = useState<number>(0);
  const [comparison, setComparison] = useState<RankComparisonResult | null>(null);
  const [goalTargetDate, setGoalTargetDate] = useState('');
  const [normsGroupId, setNormsGroupId] = useState('');

  // --- Мои разряды / ручные правки ---
  const [editingMovementId, setEditingMovementId] = useState<string | null>(null);
  const [manualDraft, setManualDraft] = useState<ManualDraft | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [statusError, setStatusError] = useState('');

  // --- Наставник и план ---
  const [ephemeralPlans, setEphemeralPlans] = useState<Record<string, RankGoalPlan>>({});
  const [mentorGoalId, setMentorGoalId] = useState<string | null>(null);
  const [mentorQuestions, setMentorQuestions] = useState<MentorQuestion[]>([]);
  const [mentorAnswers, setMentorAnswers] = useState<Record<string, string>>({});
  const [planBusyFor, setPlanBusyFor] = useState<string | null>(null);
  const [planError, setPlanError] = useState('');

  // --- ИИ-разбор ---
  const [analysisText, setAnalysisText] = useState('');
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysis, setAnalysis] = useState<RankTextAnalysis | null>(null);
  const [analysisError, setAnalysisError] = useState('');
  const [savedFindingKeys, setSavedFindingKeys] = useState<Record<string, boolean>>({});

  const rankState = useMemo(() => normalizeRankState(user?.rankState), [user?.rankState]);
  const goals = useMemo<SportRankGoal[]>(() => {
    if (rankState.goals && rankState.goals.length > 0) return rankState.goals;
    return migrateLegacyRankState(user)?.goals || [];
  }, [rankState.goals, user]);

  const summaries = useMemo(
    () =>
      collectRankSummaries({
        user,
        workouts,
        performanceEntries,
        personalRecords,
        progressVariants,
        today,
      }),
    [user, workouts, performanceEntries, personalRecords, progressVariants, today],
  );
  const pendingSyncs = useMemo(
    () => summaries.filter((summary) => summary.needsProgressSync && summary.manual),
    [summaries],
  );
  const firstPendingSync = pendingSyncs[0] || null;

  // При смене направлений в профиле оставляем только релевантные движения
  // и выбираем первое подходящее, чтобы не показывать чужие нормативы.
  useEffect(() => {
    const firstId = firstRelevantMovementId(allowedCategories);
    setSelectedMovementId((prev) => {
      if (relevantMovements.some((movement) => movement.id === prev)) return prev;
      return firstId;
    });
    setInputResult(0);
    setComparison(null);
    setFederationFilter('all');
  }, [disciplineKey, allowedCategories, relevantMovements]);

  // Если выбранная федерация исчезла из доступных движений — возвращаем «Все».
  useEffect(() => {
    if (federationFilter === 'all') return;
    const base = showAllMovements ? SPORT_MOVEMENTS : relevantMovements;
    if (!base.some((movement) => movement.federation === federationFilter)) {
      setFederationFilter('all');
    }
  }, [federationFilter, showAllMovements, relevantMovements]);

  const availableFederations = useMemo(() => {
    const base = showAllMovements ? SPORT_MOVEMENTS : relevantMovements;
    const list: string[] = [];
    for (const movement of base) {
      if (movement.federation && !list.includes(movement.federation)) list.push(movement.federation);
    }
    return list;
  }, [showAllMovements, relevantMovements]);

  const selectedMovement = movementById(selectedMovementId) || SPORT_MOVEMENTS[0];
  const selectedGroups = useMemo(() => getMovementGroups(selectedMovement), [selectedMovement]);
  const selectedNeedsWeight =
    selectedGroups.some((group) => typeof group.weightLimitKg === 'number') ||
    Boolean(selectedMovement.usesBodyWeight);
  const selectedNormsGroup = useMemo(() => {
    if (normsGroupId) {
      const exact = selectedGroups.find((group) => group.id === normsGroupId);
      if (exact) return exact;
    }
    return selectedGroups[0] || null;
  }, [normsGroupId, selectedGroups]);

  const filteredMovements = useMemo(() => {
    const base = showAllMovements ? SPORT_MOVEMENTS : relevantMovements;
    if (federationFilter === 'all') return base;
    return base.filter((movement) => movement.federation === federationFilter);
  }, [federationFilter, showAllMovements, relevantMovements]);

  useEffect(() => {
    setNormsGroupId('');
  }, [selectedMovementId]);

  const catalog = useMemo(() => rankCatalogSummary(), []);

  const setNotice = (message: string, error = false) => {
    if (error) {
      setStatusError(message);
      setStatusMessage('');
    } else {
      setStatusMessage(message);
      setStatusError('');
    }
  };

  const handleToggleShowAll = () => {
    const next = !showAllMovements;
    setShowAllMovements(next);
    if (!next && !relevantMovements.some((movement) => movement.id === selectedMovementId)) {
      setSelectedMovementId(firstRelevantMovementId(allowedCategories));
      setInputResult(0);
      setComparison(null);
    }
    if (!next) setFederationFilter('all');
  };

  const handleCompare = () => {
    if (!selectedMovement || inputResult <= 0) {
      setComparison(null);
      return;
    }
    const result = compareResultWithRanks(
      selectedMovement.id,
      inputWeight,
      inputResult,
      {
        gender: user?.gender,
        age: user?.age,
        weightKg: inputWeight,
      },
    );
    setComparison(result);
  };

  const handleSelectMovement = (id: string) => {
    setSelectedMovementId(id);
    // Не подставляем вымышленный результат: пусть пользователь введёт свой.
    setInputResult(0);
    setComparison(null);
    setGoalTargetDate('');
  };

  const getCategoryIcon = (category: string) => {
    switch (category) {
      case 'powerlifting':
      case 'strongman':
        return <Dumbbell className="w-4 h-4 text-emerald-400" />;
      case 'streetlifting':
      case 'fitness':
        return <Zap className="w-4 h-4 text-teal-400" />;
      case 'athletics':
      case 'swimming':
        return <Timer className="w-4 h-4 text-emerald-300" />;
      case 'steps':
        return <Footprints className="w-4 h-4 text-emerald-400" />;
      default:
        return <Award className="w-4 h-4 text-emerald-400" />;
    }
  };

  // ---------- Ручные результаты ----------

  const persistRankState = (nextState: SportRankState) => {
    if (onUpdateUser) onUpdateUser({ rankState: nextState });
  };

  const persistManualResult = (input: {
    movementId: string;
    value: number;
    date?: string;
    note?: string;
    manualOnly?: boolean;
  }): boolean => {
    const movement = movementById(input.movementId);
    const value = round1(Number(input.value));
    if (!movement || !Number.isFinite(value) || value <= 0) {
      setNotice('Укажите положительный результат из записи.', true);
      return false;
    }
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date || ''))
      ? String(input.date)
      : today;
    const base = normalizeRankState(user?.rankState);
    const prev = base.manualResults?.[movement.id];
    const sameValue =
      Boolean(prev) &&
      Math.abs(Number(prev?.value) - value) < 0.001 &&
      prev?.date === date;
    const entry: SportRankManualResult = {
      movementId: movement.id,
      value,
      date,
      note: String(input.note || '').trim().slice(0, 200) || undefined,
      createdAt: prev?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      manualOnly: Boolean(input.manualOnly) || undefined,
      progressLinked: sameValue ? Boolean(prev?.progressLinked) : false,
      progressRef: sameValue ? prev?.progressRef : undefined,
    };
    persistRankState({
      ...base,
      manualResults: { ...(base.manualResults || {}), [movement.id]: entry },
    });
    setNotice(`Сохранено: ${movement.name} — ${formatValue(value, movement.unit)}`);
    return true;
  };

  const openManualEditor = (movementId: string) => {
    const movement = movementById(movementId) || selectedMovement;
    if (!movement) return;
    const summary = summaries.find((item) => item.movement.id === movement.id);
    const manual = normalizeRankState(user?.rankState).manualResults?.[movement.id] || summary?.manual;
    setEditingMovementId(movement.id);
    setManualDraft({
      movementId: movement.id,
      value: manual ? String(manual.value) : '',
      date: manual?.date || today,
      note: manual?.note || '',
      manualOnly: Boolean(manual?.manualOnly),
    });
    setNotice('');
  };

  const cancelManualEditor = () => {
    setEditingMovementId(null);
    setManualDraft(null);
  };

  const handleSaveManualDraft = () => {
    if (!manualDraft) return;
    const parsed = Number(String(manualDraft.value).replace(',', '.'));
    const ok = persistManualResult({
      movementId: manualDraft.movementId,
      value: parsed,
      date: manualDraft.date,
      note: manualDraft.note,
      manualOnly: manualDraft.manualOnly,
    });
    if (ok) cancelManualEditor();
  };

  const handleDeleteManual = (movementId: string) => {
    const base = normalizeRankState(user?.rankState);
    if (!base.manualResults?.[movementId]) return;
    const nextManual = { ...(base.manualResults || {}) };
    delete nextManual[movementId];
    persistRankState({ ...base, manualResults: nextManual });
    cancelManualEditor();
    const movement = movementById(movementId);
    setNotice(`Ручная правка удалена${movement ? `: ${movement.name}` : ''}.`);
  };

  const markManualSynced = (movementId: string, progressRef: string) => {
    const base = normalizeRankState(user?.rankState);
    const existing = base.manualResults?.[movementId];
    if (!existing) return;
    persistRankState({
      ...base,
      manualResults: {
        ...(base.manualResults || {}),
        [movementId]: { ...existing, progressLinked: true, progressRef },
      },
    });
  };

  const handleConfirmProgressSync = (summary: MovementRankSummary) => {
    const manual = summary.manual;
    if (!manual) return;
    if (!onSyncToProgress) {
      setNotice('Синхронизация с «Прогрессом» недоступна.', true);
      return;
    }
    const ref = onSyncToProgress(summary.movement, manual.value, manual.note);
    if (!ref) {
      setNotice('Не удалось внести результат в «Прогресс». Попробуйте ещё раз.', true);
      return;
    }
    markManualSynced(summary.movement.id, ref);
    setNotice(
      `Внесено в «Прогресс» сегодняшней датой: ${formatValue(manual.value, summary.movement.unit)}`,
    );
  };

  const handleDeclineProgressSync = (summary: MovementRankSummary) => {
    markManualSynced(summary.movement.id, 'declined');
    setNotice('Хорошо, в «Прогресс» не вносим.');
  };

  // ---------- Цели и план наставника ----------

  const persistGoals = (nextGoals: SportRankGoal[]) => {
    const base = normalizeRankState(user?.rankState);
    persistRankState({ ...base, goals: nextGoals });
  };

  const findSummary = (movementId: string) =>
    summaries.find((item) => item.movement.id === movementId);

  const openMentor = (goal: SportRankGoal, movement: SportMovement) => {
    const questions = buildMentorQuestions({
      user,
      workouts,
      movement,
      goal: { targetDate: goal.targetDate },
    });
    setMentorGoalId(goal.movementId);
    setMentorQuestions(questions);
    setMentorAnswers({});
    setPlanError('');
  };

  const handleGeneratePlan = async (goal: SportRankGoal) => {
    const movement = movementById(goal.movementId);
    if (!movement) {
      setPlanError('Движение не найдено в справочнике.');
      return;
    }
    const answers: Record<string, string> = {};
    for (const [key, value] of Object.entries(mentorAnswers)) {
      const cleaned = String(value || '').trim().slice(0, 300);
      if (cleaned) answers[key] = cleaned;
    }
    if (onUpdateUser && Object.keys(answers).length > 0) {
      const nextMemory = applyMentorAnswers(user?.aiMemory, answers);
      onUpdateUser({ aiMemory: nextMemory });
    }
    const summary = findSummary(movement.id);
    const request: RankPlanRequest = {
      movementId: movement.id,
      level: goal.level,
      targetValue: goal.targetValue,
      targetDate: goal.targetDate,
      currentValue: summary?.best?.value,
      currentTitle: summary?.comparison?.currentRank?.title,
      unit: movement.unit,
      answers,
      today,
    };
    setPlanBusyFor(movement.id);
    setPlanError('');
    let plan: RankGoalPlan | null = null;
    try {
      const response = await aiJson<{ plan?: RankGoalPlan }>('/api/ai/rank-plan', {
        ...request,
        userProfile: user,
      });
      if (response?.plan && typeof response.plan === 'object' && response.plan.summary) {
        plan = response.plan;
      }
    } catch {
      // Ниже используем детерминированный план — приложение работает без ИИ.
    }
    if (!plan) plan = buildFallbackRankPlan(request, movement);
    plan = { ...plan, answers: { ...(plan.answers || {}), ...answers } };

    const baseGoals = goals.slice();
    const index = baseGoals.findIndex((item) => item.movementId === movement.id);
    const nextGoal: SportRankGoal = {
      movementId: movement.id,
      level: goal.level,
      targetValue: goal.targetValue,
      targetDate: goal.targetDate,
      createdAt: goal.createdAt || new Date().toISOString(),
      plan,
    };
    const nextGoals =
      index >= 0
        ? baseGoals.map((item, i) => (i === index ? { ...item, ...nextGoal } : item))
        : [...baseGoals, nextGoal];
    setEphemeralPlans((prev) => ({ ...prev, [movement.id]: plan as RankGoalPlan }));
    if (onUpdateUser) persistGoals(nextGoals);
    setMentorGoalId(null);
    setMentorQuestions([]);
    setPlanBusyFor(null);
    setNotice(`План для «${movementShortName(movement)}» готов: ${plan.summary}`);
  };

  const handlePlanToTemplates = (plan: RankGoalPlan, movement: SportMovement) => {
    const templates = planToWorkoutTemplates(plan, movement);
    if (templates.length === 0) {
      setPlanError('В плане нет тренировок, которые можно сохранить в шаблоны.');
      return;
    }
    if (onSaveTemplates) onSaveTemplates(templates);
    else savePlanTemplatesToStorage(templates);
    setNotice(`В «Шаблоны тренировок» добавлено: ${templates.length}.`);
  };

  const handleStartCycle = (plan: RankGoalPlan, movement: SportMovement) => {
    const summary = findSummary(movement.id);
    const isWeight = !movement.valueKind || movement.valueKind === 'weight';
    const maxes = buildInitialCycleMaxes(movement, {
      currentValue: isWeight ? summary?.best?.value : undefined,
      oneRepMaxKg: (user?.bodyProfile?.oneRepMaxKg || {}) as Record<string, unknown>,
    });
    const started = startRankPlanCycle(plan, movement, { startDate: today, maxes });
    if (!started) {
      setPlanError('Не удалось собрать цикл из плана — попробуйте пересобрать план.');
      return;
    }
    setNotice(`Цикл «${started.cycle.name}» запущен в разделе «Периодизация».`);
  };

  // ---------- ИИ-разбор свободного текста ----------

  const handleAnalyzeText = async () => {
    const text = analysisText.trim();
    if (!text) {
      setAnalysisError('Опишите результаты текстом — например, упражнение, вес и повторы.');
      return;
    }
    setAnalysisLoading(true);
    setAnalysisError('');
    setSavedFindingKeys({});
    const local = analyzeRankTextLocal(text);
    try {
      const response = await aiJson<{ analysis?: RankTextAnalysis }>('/api/ai/rank-analyze', {
        text,
        today,
        userProfile: user,
      });
      if (response?.analysis && Array.isArray(response.analysis.findings)) {
        setAnalysis(response.analysis);
      } else {
        setAnalysis(local);
      }
    } catch {
      setAnalysis(local);
    } finally {
      setAnalysisLoading(false);
    }
  };

  const findingKey = (finding: RankParsedFinding) =>
    `${finding.movementId}_${finding.value}_${finding.quote.slice(0, 40)}`;

  const handleOpenFindingInCheck = (finding: RankParsedFinding) => {
    const movement = movementById(finding.movementId);
    if (!movement) return;
    const weight = inputWeight || user?.currentWeight || 0;
    setSelectedMovementId(movement.id);
    setInputWeight(weight);
    setInputResult(finding.value);
    setComparison(
      compareResultWithRanks(movement.id, weight, finding.value, {
        gender: user?.gender,
        age: user?.age,
        weightKg: weight,
        ...(finding.groupOptions || {}),
      }),
    );
    setGoalTargetDate('');
    setActiveTab('check');
  };

  const handleSaveFinding = (finding: RankParsedFinding) => {
    const ok = persistManualResult({
      movementId: finding.movementId,
      value: finding.value,
      date: finding.date || today,
      note: finding.calculated
        ? finding.note || `Расчёт по цитате: ${finding.quote}`
        : `Из ИИ-разбора: ${finding.quote}`,
    });
    if (ok) {
      setSavedFindingKeys((prev) => ({ ...prev, [findingKey(finding)]: true }));
    }
  };

  // ---------- Общие блоки ----------

  const renderCatalog = () => (
    <div className="bg-[#12181f] border border-[#1e293b] rounded-xl p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">
          Нормативы и федерации
        </span>
        <span className="text-[10px] text-emerald-400 font-mono">
          {filteredMovements.length} движений
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 text-[10px] leading-snug text-slate-500">
          {showAllMovements
            ? 'Показаны все виды спорта и дисциплины справочника.'
            : `Под ваши направления: ${normalizeSelectedDisciplines(user?.selectedDisciplines)
                .map(disciplineFullLabel)
                .join(', ')}. Изменить можно в Профиле → Параметры.`}
        </p>
        <button
          type="button"
          id="ranks-show-all"
          onClick={handleToggleShowAll}
          aria-pressed={showAllMovements}
          className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors ${
            showAllMovements
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
              : 'border-[#2b3d51] bg-[#151f2b] text-slate-300 hover:border-emerald-500/40 hover:text-emerald-200'
          }`}
        >
          <Layers className="h-3 w-3" />
          {showAllMovements ? 'Только мои направления' : 'Показать все виды спорта'}
        </button>
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        <button
          key="all"
          type="button"
          onClick={() => setFederationFilter('all')}
          className={`py-1 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
            federationFilter === 'all'
              ? 'bg-emerald-500 text-slate-950 shadow-sm'
              : 'bg-[#18232f] text-slate-400 hover:text-slate-200'
          }`}
        >
          Все
        </button>
        {availableFederations.map((federation) => (
          <button
            key={federation}
            type="button"
            onClick={() => setFederationFilter(federation)}
            className={`py-1 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
              federationFilter === federation
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'bg-[#18232f] text-slate-400 hover:text-slate-200'
            }`}
          >
            {FEDERATION_LABELS[federation] || federation}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {filteredMovements.length === 0 ? (
          <div className="sm:col-span-2 rounded-xl border border-dashed border-[#2b3d51] bg-[#0f151c] p-3 text-center text-[11px] text-slate-400">
            Для этого фильтра нет нормативов.{' '}
            <button
              type="button"
              onClick={() => setFederationFilter('all')}
              className="font-bold text-emerald-300 hover:text-emerald-200"
            >
              Показать все федерации
            </button>
          </div>
        ) : (
          filteredMovements.map((movement) => {
            const isSelected = movement.id === selectedMovementId;
            return (
              <button
                key={movement.id}
                type="button"
                onClick={() => handleSelectMovement(movement.id)}
                className={`p-2.5 rounded-xl text-left flex items-center gap-2.5 transition-all ${
                  isSelected
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 shadow-sm'
                    : 'bg-[#151c24] text-slate-400 border border-transparent hover:text-slate-200'
                }`}
              >
                <div className="p-1.5 rounded-lg bg-[#0b0f12]">
                  {getCategoryIcon(movement.category)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-100">{movement.name}</div>
                  <div className="text-[10px] text-slate-400 flex items-center gap-1.5 mt-0.5 flex-wrap">
                    {movement.federation && (
                      <span className="text-emerald-400 font-mono font-semibold">{movement.federation}</span>
                    )}
                    <span>• {movement.unit}</span>
                    {movement.source?.verified === false && (
                      <span className="text-amber-400/80">• таблица требует сверки</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  const renderSourceNote = (movement: SportMovement) => {
    const source = movement.source;
    const verified = source?.verified === true;
    return (
      <div className="rounded-xl border border-[#223040] bg-[#0f161e] p-3 space-y-1">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-200">
          <ShieldCheck className={`w-3.5 h-3.5 ${verified ? 'text-emerald-400' : 'text-amber-400'}`} />
          <span>{source?.title || movement.federation || 'Источник нормативов не указан'}</span>
        </div>
        {source?.edition && (
          <p className="text-[10px] text-slate-400">Редакция: {source.edition}</p>
        )}
        {source?.note && <p className="text-[10px] text-slate-400">{source.note}</p>}
        {movement.note && <p className="text-[10px] text-slate-400">{movement.note}</p>}
        {!verified && (
          <p className="text-[10px] leading-relaxed text-amber-300/90">
            Встроенная редакция приложения требует сверки с официальной таблицей. Пришлите скрин или ссылку
            на официальные нормативы — обновим значения без догадок.
          </p>
        )}
      </div>
    );
  };

  const renderComparison = () => {
    if (!comparison) {
      return (
        <div className="rounded-2xl border border-dashed border-[#253342] bg-[#101820] p-5 text-center">
          <Award className="w-7 h-7 text-slate-600 mx-auto mb-2" />
          <p className="text-xs font-semibold text-slate-300">Сравнение ещё не рассчитано</p>
          <p className="text-[10px] text-slate-500 mt-1">
            Выберите движение, укажите свой результат и нажмите кнопку выше.
          </p>
        </div>
      );
    }

    if (!comparison.available) {
      return (
        <div id="tour-ranks-ladder" className="rounded-2xl border border-amber-500/30 bg-amber-950/20 p-4">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-bold text-amber-200">
                Таблица нормативов для «{comparison.movement.name}» не загружена
              </p>
              <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                {comparison.missingReason ||
                  'Не выдумываем цифры: пришлите скрин официальной таблицы, и мы добавим нормативы с пометкой источника.'}
              </p>
              <p className="text-[10px] text-slate-400 mt-2">
                Выбранная группа: {comparison.groupLabel || '—'}
              </p>
            </div>
          </div>
        </div>
      );
    }

    const lower = isLowerBetter(comparison.movement);
    const canSetGoal = Boolean(comparison.nextRank);
    return (
      <div id="tour-ranks-ladder" className="space-y-4">
        <div className="bg-gradient-to-br from-[#131c26] to-[#0e141c] border border-[#243344] rounded-2xl p-4 relative overflow-hidden">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Твой текущий уровень ({comparison.weightCategoryLabel || comparison.movement.name})
              </span>
              <h3 className="text-xl font-extrabold text-emerald-400 mt-0.5">
                {comparison.currentRank ? comparison.currentRank.title : 'Пока ниже первого разряда'}
              </h3>
              {comparison.groupLabel && (
                <p className="text-[10px] text-slate-400 mt-1">
                  Группа нормативов: {comparison.groupLabel}
                </p>
              )}
            </div>
            {comparison.currentRank && (
              <div className="px-2.5 py-1 rounded-lg bg-emerald-950 border border-emerald-500/40 text-emerald-300 font-mono text-xs font-bold shrink-0">
                {comparison.currentRank.shortTitle}
              </div>
            )}
          </div>

          {comparison.nextRank ? (
            <div className="mt-3 pt-3 border-t border-[#1e2a38]">
              <div className="flex items-center justify-between gap-2 text-xs mb-1.5 flex-wrap">
                <span className="text-slate-300">
                  Следующая цель: <strong>{comparison.nextRank.title}</strong>
                </span>
                <span className="text-emerald-400 font-mono font-bold">
                  {lower ? 'Быстрее на ' : 'Осталось: +'}
                  {round1(comparison.remainingToNext)} {comparison.movement.unit}
                </span>
              </div>
              <div className="w-full bg-[#18232f] h-2 rounded-full overflow-hidden">
                <div
                  className="bg-gradient-to-r from-emerald-500 to-teal-400 h-full rounded-full transition-all duration-500"
                  style={{ width: `${Math.max(0, Math.min(100, comparison.percentToNext))}%` }}
                />
              </div>
              <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-1">
                <span>{comparison.percentToNext}% пути пройдено</span>
                <span>
                  Цель: {comparison.nextRank.requiredValue} {comparison.movement.unit}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                    Срок цели (необязательно)
                  </label>
                  <input
                    type="date"
                    value={goalTargetDate}
                    onChange={(event) => setGoalTargetDate(event.target.value)}
                    className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!comparison.nextRank) return;
                    onSetTargetRank(
                      `${comparison.nextRank.title} (${comparison.nextRank.requiredValue} ${comparison.movement.unit})`,
                      comparison.movement.id,
                      comparison.nextRank.requiredValue,
                      {
                        level: comparison.nextRank.level,
                        targetDate: goalTargetDate || undefined,
                        movementName: comparison.movement.name,
                      },
                    );
                    setNotice(
                      `Цель сохранена: ${comparison.nextRank.title}. План можно собрать во вкладке «Мои разряды».`,
                    );
                  }}
                  className="w-full sm:w-auto px-3 py-2 rounded-xl bg-[#192430] hover:bg-[#223040] text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5 border border-emerald-500/20 transition-colors"
                >
                  <Target className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Установить «{comparison.nextRank.shortTitle}» целью</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 text-xs text-emerald-400 font-semibold flex items-center gap-1">
              <CheckCircle2 className="w-4 h-4" />
              <span>Высшая ступень норматива достигнута!</span>
            </div>
          )}
        </div>

        {renderSourceNote(comparison.movement)}

        <div className="bg-[#12181f] border border-[#1e293b] rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-[#161f28] border-b border-[#1f2937] flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-200">
              Сетка разрядов ({comparison.movement.name})
            </span>
            <span className="text-[10px] text-slate-400 font-mono">
              {comparison.weightCategoryLabel || comparison.groupLabel || 'Общие нормы'}
            </span>
          </div>
          <div className="divide-y divide-[#1b2532]">
            {comparison.allRanks.map(({ criteria, status }) => {
              const isAchieved = status === 'achieved' || status === 'current';
              const isCurrent = status === 'current';
              const isNext = status === 'next';
              return (
                <div
                  key={criteria.level}
                  className={`px-4 py-2.5 flex items-center justify-between text-xs transition-colors ${
                    isCurrent
                      ? 'bg-emerald-950/40 border-l-4 border-emerald-500'
                      : isNext
                        ? 'bg-[#151e29]'
                        : 'bg-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                        isAchieved
                          ? 'bg-emerald-500 text-slate-950'
                          : isNext
                            ? 'bg-teal-900 text-teal-300 border border-teal-500/40'
                            : 'bg-[#18232f] text-slate-400'
                      }`}
                    >
                      {isAchieved ? '✓' : '•'}
                    </div>
                    <div>
                      <div className={`font-semibold ${isAchieved ? 'text-slate-100' : 'text-slate-400'}`}>
                        {criteria.title}
                      </div>
                      {criteria.description && (
                        <div className="text-[10px] text-slate-400">{criteria.description}</div>
                      )}
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div className={`font-bold ${isCurrent ? 'text-emerald-400' : 'text-slate-300'}`}>
                      {criteria.requiredValue} {criteria.unit}
                    </div>
                    {isCurrent && (
                      <div className="text-[10px] text-emerald-400 font-sans font-semibold">Твой разряд</div>
                    )}
                    {isNext && (
                      <div className="text-[10px] text-teal-400 font-sans font-semibold">Следующая ступень</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const renderManualEditor = (draft: ManualDraft, isNew: boolean) => {
    const movement = movementById(draft.movementId);
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-[#0f1720] p-3 space-y-2.5">
        <div className="text-xs font-bold text-slate-100">
          {isNew ? 'Новый ручной результат' : `Ручная правка: ${movement?.name || draft.movementId}`}
        </div>
        {isNew && (
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Движение</label>
            <select
              value={draft.movementId}
              onChange={(event) => {
                const id = event.target.value;
                const next = movementById(id);
                setManualDraft({
                  ...draft,
                  movementId: id,
                  value: draft.value,
                });
                if (next) setNormsGroupId('');
              }}
              className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              {SPORT_MOVEMENTS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.federation ? ` · ${item.federation}` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
              Результат {movement ? `(${movement.unit})` : ''}
            </label>
            <input
              type="number"
              step="any"
              value={draft.value}
              onChange={(event) => setManualDraft({ ...draft, value: event.target.value })}
              className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Дата</label>
            <input
              type="date"
              value={draft.date}
              onChange={(event) => setManualDraft({ ...draft, date: event.target.value })}
              className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
            Заметка (необязательно)
          </label>
          <input
            type="text"
            value={draft.note}
            onChange={(event) => setManualDraft({ ...draft, note: event.target.value })}
            placeholder="Например: соревнования, судьи, видео"
            className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
          />
        </div>
        <label className="flex items-start gap-2 text-[11px] text-slate-300">
          <input
            type="checkbox"
            checked={draft.manualOnly}
            onChange={(event) => setManualDraft({ ...draft, manualOnly: event.target.checked })}
            className="mt-0.5 accent-emerald-500"
          />
          <span>Считать только ручной результат и не смешивать с автосбором из тренировок/рекордов.</span>
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleSaveManualDraft}
            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            Сохранить
          </button>
          {!isNew && (
            <button
              type="button"
              onClick={() => handleDeleteManual(draft.movementId)}
              className="px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-red-500/20"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Удалить ручной
            </button>
          )}
          <button
            type="button"
            onClick={cancelManualEditor}
            className="px-3 py-1.5 rounded-lg bg-[#18232f] text-slate-300 text-xs font-semibold hover:text-slate-100 flex items-center gap-1.5"
          >
            <X className="w-3.5 h-3.5" />
            Отмена
          </button>
        </div>
      </div>
    );
  };

  const renderPlan = (plan: RankGoalPlan, movement: SportMovement, goal: SportRankGoal) => (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
            plan.provider && plan.provider !== 'fallback'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-slate-600/50 bg-slate-800/60 text-slate-300'
          }`}
        >
          {plan.provider && plan.provider !== 'fallback' ? 'ИИ-план + проверка' : 'Базовый расчёт без ИИ'}
        </span>
        <span className="text-[10px] text-slate-400 font-mono">
          {plan.weeks?.length || 0} нед. · {plan.templates?.length || 0} шаблонов
        </span>
      </div>
      <p className="text-xs font-semibold text-slate-100 leading-relaxed">{plan.summary}</p>
      {plan.feasibility && (
        <p className="text-[11px] text-slate-300 leading-relaxed">{plan.feasibility}</p>
      )}
      {Array.isArray(plan.weeklySchedule) && plan.weeklySchedule.length > 0 && (
        <div className="rounded-lg bg-[#0f161e] border border-[#1e2a38] p-2.5">
          <div className="text-[10px] uppercase font-bold text-slate-400 mb-1">Недельный график</div>
          <ul className="space-y-1">
            {plan.weeklySchedule.map((line, index) => (
              <li key={index} className="text-[11px] text-slate-300 leading-snug">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}
      {Array.isArray(plan.weeks) && plan.weeks.length > 0 && (
        <details className="rounded-lg bg-[#0f161e] border border-[#1e2a38] p-2.5">
          <summary className="cursor-pointer text-[11px] font-bold text-emerald-300">
            Подробно по неделям ({plan.weeks.length})
          </summary>
          <div className="mt-2 space-y-2">
            {plan.weeks.map((week, weekIndex) => (
              <div key={`${week.week}_${weekIndex}`} className="rounded-md border border-[#1c2835] p-2">
                <div className="text-[11px] font-bold text-slate-100">
                  {week.label || `Неделя ${week.week}`}
                </div>
                {week.note && <p className="text-[10px] text-slate-400 mt-0.5">{week.note}</p>}
                <div className="mt-1.5 space-y-1.5">
                  {(week.days || []).map((day, dayIndex) => (
                    <div key={`${day.day}_${dayIndex}`}>
                      <div className="text-[10px] font-semibold text-slate-300">
                        {day.day}
                        {day.focus ? ` · ${day.focus}` : ''}
                      </div>
                      <ul className="mt-0.5 space-y-0.5">
                        {(day.exercises || []).map((exercise, exerciseIndex) => (
                          <li key={exerciseIndex} className="text-[10px] text-slate-400 leading-snug">
                            {exercise.name}
                            {exercise.sets ? ` — ${exercise.sets}×${exercise.reps || '—'}` : ''}
                            {exercise.percent ? ` @ ${exercise.percent}%` : ''}
                            {exercise.note ? ` · ${exercise.note}` : ''}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
      {Array.isArray(plan.milestones) && plan.milestones.length > 0 && (
        <div className="rounded-lg bg-[#0f161e] border border-[#1e2a38] p-2.5">
          <div className="text-[10px] uppercase font-bold text-slate-400 mb-1">Контрольные точки</div>
          <ul className="space-y-1">
            {plan.milestones.map((milestone, index) => (
              <li key={index} className="text-[11px] text-slate-300">
                {milestone.week ? `Неделя ${milestone.week}: ` : ''}
                {milestone.target}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {Array.isArray(plan.nutrition) && plan.nutrition.length > 0 && (
          <div className="rounded-lg bg-[#0f161e] border border-[#1e2a38] p-2.5">
            <div className="text-[10px] uppercase font-bold text-slate-400 mb-1">Питание</div>
            <ul className="space-y-1">
              {plan.nutrition.map((line, index) => (
                <li key={index} className="text-[10px] text-slate-300 leading-snug">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        )}
        {Array.isArray(plan.sleep) && plan.sleep.length > 0 && (
          <div className="rounded-lg bg-[#0f161e] border border-[#1e2a38] p-2.5">
            <div className="text-[10px] uppercase font-bold text-slate-400 mb-1">Сон и восстановление</div>
            <ul className="space-y-1">
              {plan.sleep.map((line, index) => (
                <li key={index} className="text-[10px] text-slate-300 leading-snug">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        )}
        {Array.isArray(plan.supplements) && plan.supplements.length > 0 && (
          <div className="rounded-lg bg-[#0f161e] border border-[#1e2a38] p-2.5">
            <div className="text-[10px] uppercase font-bold text-slate-400 mb-1">Добавки</div>
            <ul className="space-y-1">
              {plan.supplements.map((line, index) => (
                <li key={index} className="text-[10px] text-slate-300 leading-snug">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {Array.isArray(plan.warnings) && plan.warnings.length > 0 && (
        <div className="rounded-lg border border-amber-500/25 bg-amber-950/15 p-2.5">
          <div className="text-[10px] uppercase font-bold text-amber-300 mb-1">Важно</div>
          <ul className="space-y-1">
            {plan.warnings.map((line, index) => (
              <li key={index} className="text-[10px] text-amber-100/80 leading-snug">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => handlePlanToTemplates(plan, movement)}
          className="px-3 py-2 rounded-xl bg-[#18232f] hover:bg-[#223040] border border-[#2b3d51] text-xs font-semibold text-slate-100 flex items-center gap-1.5"
        >
          <ClipboardList className="w-3.5 h-3.5 text-emerald-400" />
          В шаблоны
        </button>
        <button
          type="button"
          onClick={() => handleStartCycle(plan, movement)}
          className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
        >
          <Play className="w-3.5 h-3.5" />
          Запустить цикл
        </button>
        <button
          type="button"
          onClick={() => openMentor(goal, movement)}
          disabled={planBusyFor === movement.id}
          className="px-3 py-2 rounded-xl bg-[#18232f] hover:bg-[#223040] border border-[#2b3d51] text-xs font-semibold text-slate-300 flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Пересобрать план
        </button>
      </div>
    </div>
  );

  const renderMentorForm = (goal: SportRankGoal, movement: SportMovement) => {
    const busy = planBusyFor === movement.id;
    return (
      <div className="mt-3 rounded-xl border border-emerald-500/30 bg-[#0e1720] p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
            <Bot className="w-4 h-4" />
            Вопросы наставника
          </div>
          <button
            type="button"
            onClick={() => {
              setMentorGoalId(null);
              setMentorQuestions([]);
              setMentorAnswers({});
              setPlanError('');
            }}
            className="text-slate-400 hover:text-slate-200"
            aria-label="Закрыть вопросы наставника"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-[10px] text-slate-400 leading-relaxed">
          Наставник спрашивает только то, чего ещё нет в профиле и памяти ИИ. Ответы сохранятся в памяти и не
          будут запрошены снова.
        </p>
        {mentorQuestions.length === 0 ? (
          <p className="text-[11px] text-slate-300">
            Все ключевые факты уже известны — можно собирать план.
          </p>
        ) : (
          <div className="space-y-2.5">
            {mentorQuestions.map((question) => (
              <div key={question.key}>
                <label className="text-[11px] font-semibold text-slate-200 block mb-1">
                  {question.question}
                </label>
                <input
                  type="text"
                  list={`mentor-options-${question.key}`}
                  value={mentorAnswers[question.key] || ''}
                  onChange={(event) =>
                    setMentorAnswers((prev) => ({ ...prev, [question.key]: event.target.value }))
                  }
                  placeholder={question.placeholder || 'Напишите свой ответ'}
                  className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                />
                {question.options && question.options.length > 0 && (
                  <>
                    <datalist id={`mentor-options-${question.key}`}>
                      {question.options.map((option) => (
                        <option key={option} value={option} />
                      ))}
                    </datalist>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {question.options.map((option) => (
                        <button
                          key={option}
                          type="button"
                          onClick={() =>
                            setMentorAnswers((prev) => ({ ...prev, [question.key]: option }))
                          }
                          className="rounded-md border border-[#2b3d51] bg-[#151f2b] px-2 py-0.5 text-[10px] text-slate-300 hover:text-emerald-200 hover:border-emerald-500/40"
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
        {planError && (
          <div className="text-[11px] text-red-300 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>{planError}</span>
          </div>
        )}
        <button
          type="button"
          onClick={() => void handleGeneratePlan(goal)}
          disabled={busy}
          className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {busy ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin" />
              Собираю план…
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              Собрать план
            </>
          )}
        </button>
      </div>
    );
  };

  // ---------- Вкладки ----------

  const renderCheckTab = () => (
    <div className="space-y-4">
      {renderCatalog()}

      <div id="tour-ranks-form" className="bg-[#12181f] border border-[#1e293b] rounded-xl p-4">
        <div className="mb-2 flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-100">{selectedMovement.name}</span>
          {selectedMovement.federation && (
            <span className="text-[10px] font-mono font-semibold text-emerald-400">
              {selectedMovement.federation}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 mb-3">
          {selectedNeedsWeight && (
            <div>
              <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                Твой вес (кг)
              </label>
              <input
                type="number"
                step="any"
                value={inputWeight}
                onChange={(event) => setInputWeight(parseFloat(event.target.value) || 0)}
                className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}
          <div className={selectedNeedsWeight ? '' : 'col-span-2'}>
            <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
              Твой результат ({selectedMovement.unit})
            </label>
            <input
              type="number"
              step="any"
              value={inputResult || ''}
              onChange={(event) => setInputResult(parseFloat(event.target.value) || 0)}
              className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={handleCompare}
          disabled={inputResult <= 0}
          className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl shadow-md shadow-emerald-500/20 transition-all flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Sparkles className="w-4 h-4" />
          <span>Сравнить мой результат с разрядами</span>
        </button>
        {inputResult <= 0 && (
          <p className="text-[10px] text-slate-500 mt-2 text-center">
            Введите реальный результат — без него сравнение будет выдумкой.
          </p>
        )}
        <p className="text-[10px] text-slate-500 mt-2 text-center">
          Пол и возраст для подбора группы берутся из профиля.
        </p>
      </div>

      {renderComparison()}
    </div>
  );

  const renderMyTab = () => (
    <div id="ranks-my" className="space-y-4">
      {statusError && (
        <div className="rounded-xl border border-red-500/30 bg-red-950/20 p-3 text-[11px] text-red-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{statusError}</span>
        </div>
      )}
      {statusMessage && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-[11px] text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {firstPendingSync && firstPendingSync.manual && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-950/20 p-4 space-y-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-bold text-amber-200">
                Ручной результат лучше последнего в «Прогрессе»
              </p>
              <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                {firstPendingSync.movement.name}: {formatValue(firstPendingSync.manual.value, firstPendingSync.movement.unit)} от{' '}
                {firstPendingSync.manual.date}. Внести этот результат в «Прогресс» сегодняшней датой?
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleConfirmProgressSync(firstPendingSync)}
              className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
            >
              Внести сегодняшней датой
            </button>
            <button
              type="button"
              onClick={() => handleDeclineProgressSync(firstPendingSync)}
              className="px-3 py-2 rounded-xl bg-[#18232f] border border-[#2b3d51] text-xs font-semibold text-slate-300 hover:text-slate-100"
            >
              Не вносить
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-100">Мои разряды</h3>
          <p className="text-[10px] text-slate-400 mt-0.5">
            Лучший зафиксированный результат из всех источников: тренировки, кардио, рекорды, ручные 1ПМ и
            правки. Ручную правку можно изменить в любой момент.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingMovementId('__new__');
            setManualDraft({
              movementId: selectedMovementId,
              value: '',
              date: today,
              note: '',
              manualOnly: false,
            });
            setNotice('');
          }}
          className="px-3 py-2 rounded-xl bg-[#18232f] hover:bg-[#223040] border border-[#2b3d51] text-xs font-semibold text-emerald-300 flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          Добавить результат вручную
        </button>
      </div>

      {editingMovementId === '__new__' && manualDraft && renderManualEditor(manualDraft, true)}

      {summaries.length === 0 && editingMovementId !== '__new__' && (
        <div className="rounded-2xl border border-dashed border-[#253342] bg-[#101820] p-5 text-center">
          <Award className="w-7 h-7 text-slate-600 mx-auto mb-2" />
          <p className="text-xs font-semibold text-slate-300">Пока нет зафиксированных результатов</p>
          <p className="text-[10px] text-slate-500 mt-1">
            Запиши тренировку или результат в «Прогрессе», либо добавь ручной результат кнопкой выше.
          </p>
        </div>
      )}

      <div className="space-y-3">
        {summaries.map((summary) => {
          const movement = summary.movement;
          const best = summary.best;
          const comp = summary.comparison;
          const isEditing = editingMovementId === movement.id;
          const manual = summary.manual;
          return (
            <div
              key={movement.id}
              className="rounded-2xl border border-[#1e2b38] bg-[#111922] p-3.5 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <div className="p-1.5 rounded-lg bg-[#0b0f12] shrink-0">
                    {getCategoryIcon(movement.category)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-100">{movement.name}</div>
                    <div className="text-[10px] text-slate-400 flex items-center gap-1.5 flex-wrap mt-0.5">
                      {movement.federation && (
                        <span className="font-mono font-semibold text-emerald-400">{movement.federation}</span>
                      )}
                      <span>• {movement.unit}</span>
                      {manual && (
                        <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                          ручная правка
                        </span>
                      )}
                      {manual?.manualOnly && (
                        <span className="rounded-md border border-slate-500/40 bg-slate-800/60 px-1.5 py-0.5 text-[9px] font-bold text-slate-300">
                          только вручную
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {comp?.available && comp.currentRank && (
                  <span className="shrink-0 rounded-lg border border-emerald-500/40 bg-emerald-950 px-2 py-1 text-[10px] font-bold text-emerald-300 font-mono">
                    {comp.currentRank.shortTitle}
                  </span>
                )}
              </div>

              {best && (
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="text-lg font-extrabold text-emerald-400 font-mono">
                    {formatValue(best.value, movement.unit)}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {best.sourceLabel} · {best.date || 'дата не указана'}
                  </span>
                  {best.note && <span className="text-[10px] text-slate-500">· {best.note}</span>}
                </div>
              )}

              <div className="text-[11px] text-slate-300">
                <span className="font-semibold">{statusLine(summary)}</span>
                {comp?.available && comp.nextRank && (
                  <span className="text-slate-400">
                    {' '}
                    · следующая: {comp.nextRank.title} ({isLowerBetter(movement) ? 'быстрее на ' : '+'}
                    {round1(comp.remainingToNext)} {movement.unit})
                  </span>
                )}
              </div>

              {manual && (
                <div className="text-[10px] text-slate-400">
                  Ручной результат: {formatValue(manual.value, movement.unit)} от {manual.date}
                  {manual.note ? ` · ${manual.note}` : ''}
                  {manual.progressLinked && manual.progressRef !== 'declined' ? ' · внесён в Прогресс' : ''}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openManualEditor(movement.id)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#18232f] border border-[#2b3d51] text-[11px] font-semibold text-slate-300 hover:text-slate-100 flex items-center gap-1.5"
                >
                  <Pencil className="w-3 h-3" />
                  Править вручную
                </button>
                {comp?.available && comp.nextRank && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!comp.nextRank) return;
                      onSetTargetRank(
                        `${comp.nextRank.title} (${comp.nextRank.requiredValue} ${movement.unit})`,
                        movement.id,
                        comp.nextRank.requiredValue,
                        {
                          level: comp.nextRank.level,
                          movementName: movement.name,
                        },
                      );
                      setNotice(`Цель сохранена: ${comp.nextRank.title}.`);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#18232f] border border-emerald-500/25 text-[11px] font-semibold text-emerald-300 hover:text-emerald-200 flex items-center gap-1.5"
                  >
                    <Target className="w-3 h-3" />
                    Цель: {comp.nextRank.shortTitle}
                  </button>
                )}
                {summary.needsProgressSync && manual && (
                  <button
                    type="button"
                    onClick={() => handleConfirmProgressSync(summary)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-bold flex items-center gap-1.5"
                  >
                    <ArrowRight className="w-3 h-3" />
                    Внести в Прогресс
                  </button>
                )}
              </div>

              {isEditing && manualDraft && renderManualEditor(manualDraft, false)}
            </div>
          );
        })}
      </div>

      <div id="ranks-goals" className="space-y-3 pt-2">
        <div className="flex items-center gap-2">
          <Bot className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-bold text-slate-100">Цели и план наставника</h3>
        </div>
        {goals.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#253342] bg-[#101820] p-4 text-[11px] text-slate-400">
            Цель ещё не выбрана. Нажмите «Установить целью» во вкладке «Проверить» или «Цель» на карточке
            результата — наставник задаст только неизвестные вопросы и соберёт план. Копия плана сохранится
            здесь, а кнопки «В шаблоны» и «Запустить цикл» перенесут его в тренировки.
          </div>
        )}
        {goals.map((goal) => {
          const movement = movementById(goal.movementId);
          if (!movement) return null;
          const summary = findSummary(movement.id);
          const plan = ephemeralPlans[movement.id] || goal.plan;
          const isMentorOpen = mentorGoalId === movement.id;
          return (
            <div
              key={movement.id}
              className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-[#121c26] to-[#0e151d] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div>
                  <div className="text-xs font-bold text-slate-100">{movement.name}</div>
                  <div className="text-[11px] text-emerald-300 mt-0.5">
                    Цель: {rankLevelTitle(goal.level)} · {formatValue(goal.targetValue, movement.unit)}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                    {goal.targetDate && (
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3" /> к {goal.targetDate}
                      </span>
                    )}
                    <span>
                      Текущий результат: {summary?.best ? formatValue(summary.best.value, movement.unit) : 'нет данных'}
                    </span>
                  </div>
                </div>
                <span className="rounded-md border border-[#2b3d51] bg-[#0e1720] px-2 py-1 text-[10px] font-semibold text-slate-300">
                  {movement.federation || 'Цель'}
                </span>
              </div>

              {plan ? (
                renderPlan(plan, movement, goal)
              ) : (
                !isMentorOpen && (
                  <button
                    type="button"
                    onClick={() => openMentor(goal, movement)}
                    className="w-full py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-xs font-bold flex items-center justify-center gap-2 hover:bg-emerald-500/25"
                  >
                    <Sparkles className="w-4 h-4" />
                    Подобрать план с наставником
                  </button>
                )
              )}

              {isMentorOpen && renderMentorForm(goal, movement)}
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderNormsTab = () => (
    <div id="ranks-norms" className="space-y-4">
      {renderCatalog()}

      <div className="bg-[#12181f] border border-[#1e293b] rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-[#161f28] border-b border-[#1f2937] space-y-1">
          <div className="text-xs font-bold text-slate-100">{selectedMovement.name}</div>
          <div className="text-[10px] text-slate-400">
            {selectedMovement.federation || 'Федерация не указана'} · единица: {selectedMovement.unit}
          </div>
          <div className="text-[10px] text-slate-500">
            В каталоге {catalog.movements} движений, таблицы есть для {catalog.withStandards};{' '}
            {catalog.missingTables.length > 0
              ? `для ${catalog.missingTables.length} нужны официальные данные.`
              : 'все версии обеспечены таблицами.'}
          </div>
        </div>

        <div className="p-3 space-y-3">
          {renderSourceNote(selectedMovement)}

          {selectedGroups.length > 1 && (
            <div>
              <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                Группа нормативов
              </label>
              <select
                value={selectedNormsGroup?.id || ''}
                onChange={(event) => setNormsGroupId(event.target.value)}
                className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
              >
                {selectedGroups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!selectedNormsGroup || (selectedNormsGroup.ranks || []).length === 0 ? (
            <div className="rounded-xl border border-dashed border-amber-500/30 bg-amber-950/10 p-4 text-[11px] text-amber-100/80 leading-relaxed">
              Таблица нормативов для этой версии ещё не загружена. Мы не подставляем выдуманные числа.
              Пришлите скрин официальной таблицы федерации — добавим значения с пометкой редакции и источника.
            </div>
          ) : (
            <div className="rounded-xl border border-[#1e2b38] overflow-hidden">
              <div className="px-3 py-2 bg-[#111922] text-[10px] font-semibold text-slate-300 flex items-center justify-between gap-2 flex-wrap">
                <span>{selectedNormsGroup.label}</span>
                <span className="text-slate-500">Значения из встроенной редакции</span>
              </div>
              <div className="divide-y divide-[#1b2532]">
                {(selectedNormsGroup.ranks || [])
                  .slice()
                  .sort((a, b) =>
                    isLowerBetter(selectedMovement)
                      ? b.requiredValue - a.requiredValue
                      : a.requiredValue - b.requiredValue,
                  )
                  .map((criteria) => (
                    <div
                      key={criteria.level}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-200">{criteria.title}</div>
                        {criteria.description && (
                          <div className="text-[10px] text-slate-400">{criteria.description}</div>
                        )}
                      </div>
                      <div className="font-mono font-bold text-emerald-300 shrink-0">
                        {criteria.requiredValue} {criteria.unit}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const renderAiTab = () => (
    <div id="ranks-ai" className="space-y-4">
      <div className="bg-[#12181f] border border-[#1e293b] rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Bot className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-bold text-slate-100">ИИ-разбор результатов</h3>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          Опишите результаты обычным текстом. Числа берутся только из вашего текста или считаются
          детерминированно (например, оценка 1ПМ по весу и повторам), а сервер проверяет ответ ИИ. Если ИИ
          недоступен — разбор всё равно работает локально.
        </p>
        <textarea
          value={analysisText}
          onChange={(event) => setAnalysisText(event.target.value)}
          rows={4}
          maxLength={4000}
          placeholder="Например: жим лёжа 100 кг на 5, пробежал 100 м за 13,2 с, подтягивания +10 кг на 8 повторений"
          className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 resize-y"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10px] text-slate-500">
            {analysisText.trim().length}/4000 символов
          </span>
          <button
            type="button"
            onClick={() => void handleAnalyzeText()}
            disabled={analysisLoading || !analysisText.trim()}
            className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
          >
            {analysisLoading ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Разбираю…
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                Разобрать текст
              </>
            )}
          </button>
        </div>
        {analysisError && (
          <div className="text-[11px] text-red-300 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>{analysisError}</span>
          </div>
        )}
      </div>

      {analysis && (
        <div className="space-y-3">
          <div className="rounded-xl border border-[#1e2b38] bg-[#111922] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-100">{analysis.summary}</span>
              <span
                className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                  analysis.fallback || analysis.provider === 'local'
                    ? 'border-slate-600/50 bg-slate-800/60 text-slate-300'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                }`}
              >
                {analysis.fallback || analysis.provider === 'local'
                  ? 'Локальный разбор без ИИ'
                  : 'ИИ + серверная проверка'}
              </span>
            </div>
          </div>

          {analysis.findings.length === 0 && (
            <div className="rounded-xl border border-dashed border-[#253342] bg-[#101820] p-4 text-[11px] text-slate-400">
              Числовых результатов не найдено. Уточните запись по вопросам ниже.
            </div>
          )}

          {analysis.findings.map((finding, index) => {
            const movement = movementById(finding.movementId);
            const key = findingKey(finding);
            const saved = Boolean(savedFindingKeys[key]);
            return (
              <div
                key={`${key}_${index}`}
                className="rounded-2xl border border-[#1e2b38] bg-[#111922] p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-100">
                      {movement?.name || finding.movementName}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                      {movement?.federation && (
                        <span className="font-mono font-semibold text-emerald-400">{movement.federation}</span>
                      )}
                      {finding.date && (
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3" /> {finding.date}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-base font-extrabold font-mono text-emerald-400">
                      {formatValue(finding.value, finding.unit)}
                    </div>
                    {finding.calculated && (
                      <div className="text-[9px] text-amber-300">расчётный 1ПМ</div>
                    )}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0d141c] border border-[#1c2835] px-2.5 py-2 text-[11px] text-slate-300">
                  «{finding.quote}»
                </div>
                {finding.note && <div className="text-[10px] text-slate-400">{finding.note}</div>}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenFindingInCheck(finding)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#18232f] border border-[#2b3d51] text-[11px] font-semibold text-slate-300 hover:text-slate-100 flex items-center gap-1.5"
                  >
                    <ArrowRight className="w-3 h-3" />
                    Открыть в проверке
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveFinding(finding)}
                    disabled={saved}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {saved ? <CheckCircle2 className="w-3 h-3" /> : <Save className="w-3 h-3" />}
                    {saved ? 'Сохранено' : 'Сохранить в «Мои разряды»'}
                  </button>
                </div>
              </div>
            );
          })}

          {analysis.questions.length > 0 && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-950/15 p-3">
              <div className="text-[11px] font-bold text-amber-200 mb-1">Что уточнить</div>
              <ul className="space-y-1">
                {analysis.questions.map((question, index) => (
                  <li key={index} className="text-[11px] text-slate-300 leading-snug">
                    • {question}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4 pb-20">
      <div
        id="tour-ranks-banner"
        className="bg-gradient-to-r from-emerald-950/70 via-[#12181f] to-teal-950/70 border border-emerald-500/30 rounded-2xl p-4"
      >
        <div className="flex items-center gap-2.5 mb-1.5">
          <Award className="w-5 h-5 text-emerald-400" />
          <h2 className="text-sm font-bold text-slate-100">Спортивные разряды и нормативы</h2>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          Проверь свой уровень по официальным нормативам, веди лучшие результаты из всех источников, ставь
          цель и получай понятный план от ИИ-наставника — шаблонами или готовым циклом.
        </p>
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              id={`ranks-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              aria-pressed={active}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
                active
                  ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                  : 'bg-[#12181f] text-slate-300 border-[#1e293b] hover:text-emerald-200 hover:border-emerald-500/30'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'check' && renderCheckTab()}
      {activeTab === 'my' && renderMyTab()}
      {activeTab === 'norms' && renderNormsTab()}
      {activeTab === 'ai' && renderAiTab()}

      {activeTab !== 'my' && statusMessage && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-[11px] text-emerald-200 flex items-center justify-between gap-2">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage('')}
            className="text-emerald-300/70 hover:text-emerald-200"
            aria-label="Скрыть сообщение"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {activeTab !== 'my' && statusError && (
        <div className="rounded-xl border border-red-500/30 bg-red-950/20 p-3 text-[11px] text-red-200 flex items-center justify-between gap-2">
          <span>{statusError}</span>
          <button
            type="button"
            onClick={() => setStatusError('')}
            className="text-red-300/70 hover:text-red-200"
            aria-label="Скрыть ошибку"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
