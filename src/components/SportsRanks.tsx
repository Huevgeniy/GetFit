import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  ChevronDown,
  CheckCircle2,
  Target,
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
  Calendar,
  AlertTriangle,
  RefreshCw,
  Pencil,
  ShieldCheck,
  X,
  Search,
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
  getMovementGroups,
  rankCategoryLabel,
  searchRankMovements,
} from '../data/ranksData';
import {
  disciplineFullLabel,
  normalizeSelectedDisciplines,
  rankCategoriesForDisciplines,
} from '../lib/disciplines';
import {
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
  inferKnownFacts,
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

type RanksTab = 'my' | 'norms';
type InputMode = 'text' | 'manual';

const TABS: Array<{ id: RanksTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'my', label: 'Мои разряды', icon: Award },
  { id: 'norms', label: 'Нормативы', icon: Layers },
];

function firstRelevantMovementId(categories: string[]): string {
  return (
    SPORT_MOVEMENTS.find((movement) => categories.includes(movement.category))?.id ||
    SPORT_MOVEMENTS[0]?.id ||
    'wrpf_bench_press'
  );
}

function firstRelevantCategory(categories: string[]): string {
  return (
    categories.find((category) => SPORT_MOVEMENTS.some((movement) => movement.category === category)) ||
    SPORT_MOVEMENTS[0]?.category ||
    'powerlifting'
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

function normalizeName(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}

interface ManualDraft {
  movementId: string;
  movementQuery: string;
  value: string;
  date: string;
  note: string;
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
  const [activeTab, setActiveTab] = useState<RanksTab>('my');
  const formRef = useRef<HTMLDivElement | null>(null);

  // --- Направления и показ всех видов спорта ---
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
  const scopeMovements = useMemo(
    () => (showAllMovements ? SPORT_MOVEMENTS : relevantMovements),
    [showAllMovements, relevantMovements],
  );
  const allCategories = useMemo(() => {
    const list: string[] = [];
    for (const movement of SPORT_MOVEMENTS) {
      if (!list.includes(movement.category)) list.push(movement.category);
    }
    return list;
  }, []);
  const tabCategories = useMemo(() => {
    const base = allowedCategories.filter((category) => allCategories.includes(category));
    const first = base.length > 0 ? base : allCategories.slice(0, 1);
    if (!showAllMovements) return first;
    return [...first, ...allCategories.filter((category) => !first.includes(category))];
  }, [allowedCategories, allCategories, showAllMovements]);

  // --- Объединённый блок ввода результата ---
  const [inputMode, setInputMode] = useState<InputMode>('text');
  const [manualSuggestOpen, setManualSuggestOpen] = useState(false);
  const [editingManualId, setEditingManualId] = useState<string | null>(null);
  const [manualDraft, setManualDraft] = useState<ManualDraft>(() => {
    const firstId = firstRelevantMovementId(rankCategoriesForDisciplines(user?.selectedDisciplines));
    return {
      movementId: firstId,
      movementQuery: movementById(firstId)?.name || '',
      value: '',
      date: today,
      note: '',
    };
  });

  // --- ИИ-разбор текста ---
  const [analysisText, setAnalysisText] = useState('');
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysis, setAnalysis] = useState<RankTextAnalysis | null>(null);
  const [analysisError, setAnalysisError] = useState('');
  const [savedFindingKeys, setSavedFindingKeys] = useState<Record<string, boolean>>({});

  // --- Нормативы: вкладки дисциплин, поиск и аккордеон движений ---
  const [normsCategory, setNormsCategory] = useState<string>(() =>
    firstRelevantCategory(rankCategoriesForDisciplines(user?.selectedDisciplines)),
  );
  const [normsQuery, setNormsQuery] = useState('');
  const [expandedMovementId, setExpandedMovementId] = useState<string | null>(null);
  const [normsGroupId, setNormsGroupId] = useState('');

  // --- Статусы ---
  const [statusMessage, setStatusMessage] = useState('');
  const [statusError, setStatusError] = useState('');

  // --- Наставник и план ---
  const [ephemeralPlans, setEphemeralPlans] = useState<Record<string, RankGoalPlan>>({});
  const [mentorGoalId, setMentorGoalId] = useState<string | null>(null);
  const [mentorQuestions, setMentorQuestions] = useState<MentorQuestion[]>([]);
  const [mentorAnswers, setMentorAnswers] = useState<Record<string, string>>({});
  const [planBusyFor, setPlanBusyFor] = useState<string | null>(null);
  const [planError, setPlanError] = useState('');
  const [planComments, setPlanComments] = useState<Record<string, string>>({});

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

  // При смене направлений в профиле сбрасываем вкладку/поиск нормативов.
  useEffect(() => {
    setNormsCategory(firstRelevantCategory(allowedCategories));
    setExpandedMovementId(null);
    setNormsGroupId('');
    setNormsQuery('');
  }, [disciplineKey]);

  // Ручной ввод: при выключенном чекбоксе движение должно быть из выбранных направлений.
  useEffect(() => {
    if (showAllMovements) return;
    setEditingManualId((prev) => {
      if (!prev) return prev;
      const movement = movementById(prev);
      return movement && allowedCategories.includes(movement.category) ? prev : null;
    });
    setManualDraft((prev) => {
      const current = movementById(prev.movementId);
      if (current && allowedCategories.includes(current.category)) return prev;
      if (!prev.movementId && prev.movementQuery.trim()) return prev;
      const firstId = firstRelevantMovementId(allowedCategories);
      return {
        movementId: firstId,
        movementQuery: movementById(firstId)?.name || '',
        value: '',
        date: today,
        note: '',
      };
    });
  }, [showAllMovements, allowedCategories, disciplineKey, today]);

  // Поиск в нормативах: автопереключение вкладки и раскрытие подходящего движения.
  useEffect(() => {
    const query = normsQuery.trim();
    if (!query) return;
    const results = searchRankMovements(query, scopeMovements);
    if (results.length === 0) return;
    const top = results[0];
    setNormsCategory(top.category);
    setExpandedMovementId(top.id);
    setNormsGroupId('');
  }, [normsQuery, showAllMovements, disciplineKey]);

  const normsSearchResults = useMemo(() => {
    const query = normsQuery.trim();
    if (!query) return [];
    return searchRankMovements(query, scopeMovements);
  }, [normsQuery, scopeMovements]);

  const normsSearchEverywhere = useMemo(() => {
    const query = normsQuery.trim();
    if (!query || showAllMovements) return [];
    return searchRankMovements(query, SPORT_MOVEMENTS);
  }, [normsQuery, showAllMovements]);

  const normsHiddenMatches = useMemo(
    () => normsSearchEverywhere.filter((movement) => !allowedCategories.includes(movement.category)),
    [normsSearchEverywhere, allowedCategories],
  );

  const expandedMovement = expandedMovementId ? movementById(expandedMovementId) || null : null;

  const normsVisibleMovements = useMemo(() => {
    const query = normsQuery.trim();
    if (query) return normsSearchResults.filter((movement) => movement.category === normsCategory);
    return scopeMovements.filter((movement) => movement.category === normsCategory);
  }, [normsQuery, normsSearchResults, normsCategory, scopeMovements]);

  // --- Ручной ввод: поиск движения ---
  const manualSuggestions = useMemo(() => {
    const query = manualDraft.movementQuery.trim();
    if (!query) return scopeMovements.slice(0, 8);
    return searchRankMovements(query, scopeMovements).slice(0, 8);
  }, [manualDraft.movementQuery, scopeMovements]);

  const manualResolvedMovement = useMemo<SportMovement | null>(() => {
    const query = manualDraft.movementQuery.trim();
    const selected = movementById(manualDraft.movementId);
    if (selected) {
      if (!query || normalizeName(selected.name) === normalizeName(query)) return selected;
    }
    if (!query) return null;
    return searchRankMovements(query, scopeMovements)[0] || null;
  }, [manualDraft.movementId, manualDraft.movementQuery, scopeMovements]);

  const manualHiddenMatches = useMemo(() => {
    const query = manualDraft.movementQuery.trim();
    if (!query || showAllMovements || manualSuggestions.length > 0) return false;
    return searchRankMovements(query, SPORT_MOVEMENTS).length > 0;
  }, [manualDraft.movementQuery, manualSuggestions.length, showAllMovements]);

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
    if (!next) {
      if (!(allowedCategories as string[]).includes(normsCategory)) {
        setNormsCategory(firstRelevantCategory(allowedCategories));
      }
      if (expandedMovement && !allowedCategories.includes(expandedMovement.category)) {
        setExpandedMovementId(null);
        setNormsGroupId('');
      }
    }
  };

  const getCategoryIcon = (category: string) => {
    switch (category) {
      case 'powerlifting':
      case 'strongman':
        return <Zap className="w-4 h-4 text-emerald-400" />;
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

  const scrollToForm = () => {
    formRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const applyManualMovement = (movementId: string) => {
    const movement = movementById(movementId);
    if (!movement) return;
    const existing = normalizeRankState(user?.rankState).manualResults?.[movementId];
    setManualDraft({
      movementId: movement.id,
      movementQuery: movement.name,
      value: existing ? String(existing.value) : '',
      date: existing?.date || today,
      note: existing?.note || '',
    });
    setEditingManualId(existing ? movement.id : null);
    setManualSuggestOpen(false);
  };

  const startManualEditFromCard = (movementId: string) => {
    const movement = movementById(movementId);
    if (!movement) return;
    const existing = normalizeRankState(user?.rankState).manualResults?.[movementId];
    setActiveTab('my');
    setInputMode('manual');
    setManualSuggestOpen(false);
    setManualDraft({
      movementId: movement.id,
      movementQuery: movement.name,
      value: existing ? String(existing.value) : '',
      date: existing?.date || today,
      note: existing?.note || '',
    });
    setEditingManualId(existing ? movement.id : null);
    setNotice('');
    scrollToForm();
  };

  const handleManualQueryChange = (value: string) => {
    setManualDraft((prev) => ({ ...prev, movementQuery: value, movementId: '' }));
    setEditingManualId(null);
    setManualSuggestOpen(true);
  };

  const handleSelectManualSuggestion = (movementId: string) => {
    applyManualMovement(movementId);
  };

  const handleSaveManualDraft = () => {
    const movement = manualResolvedMovement;
    if (!movement) {
      setNotice('Выберите движение из подсказок поиска.', true);
      return;
    }
    const parsed = Number(String(manualDraft.value).replace(',', '.'));
    const ok = persistManualResult({
      movementId: movement.id,
      value: parsed,
      date: manualDraft.date,
      note: manualDraft.note,
    });
    if (!ok) return;
    setManualDraft({
      movementId: movement.id,
      movementQuery: movement.name,
      value: '',
      date: today,
      note: '',
    });
    setEditingManualId(movement.id);
  };

  const handleDeleteManual = (movementId: string) => {
    const base = normalizeRankState(user?.rankState);
    if (!base.manualResults?.[movementId]) return;
    const nextManual = { ...(base.manualResults || {}) };
    delete nextManual[movementId];
    persistRankState({ ...base, manualResults: nextManual });
    setEditingManualId(null);
    setManualDraft((prev) => ({ ...prev, value: '', date: today, note: '' }));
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

  const handleOpenFindingInNorms = (finding: RankParsedFinding) => {
    const movement = movementById(finding.movementId);
    if (!movement) return;
    if (!relevantMovements.some((item) => item.id === movement.id)) {
      setShowAllMovements(true);
    }
    setNormsQuery('');
    setNormsCategory(movement.category);
    setExpandedMovementId(movement.id);
    setNormsGroupId(finding.groupOptions?.groupId || '');
    setActiveTab('norms');
    setNotice('');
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

  // ---------- Наставник и план ----------

  const persistGoals = (nextGoals: SportRankGoal[]) => {
    const base = normalizeRankState(user?.rankState);
    persistRankState({ ...base, goals: nextGoals });
  };

  const findSummary = (movementId: string) =>
    summaries.find((item) => item.movement.id === movementId);

  const openMentor = (
    goal: SportRankGoal,
    movement: SportMovement,
    options: { editExisting?: boolean } = {},
  ) => {
    const existingPlan = ephemeralPlans[goal.movementId] || goal.plan;
    const contextInput = {
      user,
      workouts,
      movement,
      goal: { targetDate: goal.targetDate },
    };
    const editExisting = Boolean(options.editExisting && existingPlan);
    const questions = buildMentorQuestions(contextInput, { includeKnown: editExisting });
    const prefilled: Record<string, string> = {};
    if (editExisting) {
      const facts = inferKnownFacts(contextInput);
      for (const question of questions) {
        const value = existingPlan?.answers?.[question.key] || facts[question.key] || '';
        if (value) prefilled[question.key] = value;
      }
    }
    setMentorGoalId(goal.movementId);
    setMentorQuestions(questions);
    setMentorAnswers(prefilled);
    setPlanError('');
  };

  const closeMentor = () => {
    setMentorGoalId(null);
    setMentorQuestions([]);
    setMentorAnswers({});
    setPlanError('');
  };

  const savePlanForGoal = (goal: SportRankGoal, movement: SportMovement, plan: RankGoalPlan) => {
    setEphemeralPlans((prev) => ({ ...prev, [movement.id]: plan }));
    if (!onUpdateUser) return;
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
    persistGoals(nextGoals);
  };

  const handleGeneratePlan = async (
    goal: SportRankGoal,
    options: { comment?: string; previousPlan?: RankGoalPlan } = {},
  ) => {
    const movement = movementById(goal.movementId);
    if (!movement) {
      setPlanError('Движение не найдено в справочнике.');
      return;
    }
    if (planBusyFor === movement.id) return;
    const comment = String(options.comment || '').trim().slice(0, 600);
    const isRevision = Boolean(comment && options.previousPlan);
    const previousPlan = options.previousPlan;
    const baseAnswers = isRevision ? previousPlan?.answers || {} : mentorAnswers;
    const answers: Record<string, string> = {};
    for (const [key, value] of Object.entries(baseAnswers)) {
      const cleaned = String(value || '').trim().slice(0, 300);
      if (cleaned) answers[key] = cleaned;
    }
    if (!isRevision && onUpdateUser && Object.keys(answers).length > 0) {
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
      ...(comment ? { comment } : {}),
      ...(previousPlan ? { previousPlan } : {}),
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
    if (!isRevision) {
      const priorRevisions =
        goal.plan?.revisions?.length ? goal.plan.revisions : ephemeralPlans[movement.id]?.revisions || [];
      if (priorRevisions.length > 0) {
        const existing = plan.revisions || [];
        const merged = [
          ...priorRevisions,
          ...existing.filter(
            (item) => !priorRevisions.some((prev) => prev.at === item.at && prev.comment === item.comment),
          ),
        ].slice(-12);
        plan = { ...plan, revisions: merged };
      }
    }
    savePlanForGoal(goal, movement, plan);
    if (isRevision) {
      setPlanComments((prev) => ({ ...prev, [movement.id]: '' }));
      setNotice(`План исправлен по комментарию: ${plan.summary}`);
    } else {
      closeMentor();
      setNotice(`План для «${movementShortName(movement)}» готов: ${plan.summary}`);
    }
    setPlanBusyFor(null);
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

  // ---------- Общие блоки ----------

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

  const renderPlan = (plan: RankGoalPlan, movement: SportMovement, goal: SportRankGoal) => {
    const busy = planBusyFor === movement.id;
    const comment = planComments[movement.id] || '';
    const revisions = Array.isArray(plan.revisions) ? plan.revisions : [];
    return (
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
            {plan.weightStepKg ? ` · шаг ${plan.weightStepKg} кг` : ''}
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

        <div className="rounded-lg bg-[#0f161e] border border-[#1e2a38] p-2.5 space-y-2">
          <label
            htmlFor={`ranks-plan-comment-${movement.id}`}
            className="text-[10px] uppercase font-bold text-slate-400 block"
          >
            Исправить план по комментарию
          </label>
          <textarea
            id={`ranks-plan-comment-${movement.id}`}
            rows={2}
            value={comment}
            onChange={(event) =>
              setPlanComments((prev) => ({ ...prev, [movement.id]: event.target.value }))
            }
            placeholder="Например: шаг блинов 2.5 кг — округли веса; убери становую; тренируйся 3 дня"
            className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 resize-y"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] text-slate-500">
              ИИ исправит план с учётом комментария и сохранит историю правок.
            </span>
            <button
              type="button"
              id={`ranks-plan-revise-${movement.id}`}
              onClick={() =>
                void handleGeneratePlan(goal, { comment, previousPlan: plan })
              }
              disabled={busy || !comment.trim()}
              className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
            >
              {busy ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  Исправляю…
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  Исправить план
                </>
              )}
            </button>
          </div>
          {revisions.length > 0 && (
            <ul
              id={`ranks-plan-revisions-${movement.id}`}
              className="space-y-1 pt-1.5 border-t border-[#1e2a38]"
            >
              {revisions.map((revision, index) => (
                <li key={`${revision.at}_${index}`} className="text-[10px] text-slate-400 leading-snug">
                  <span className="text-slate-300 font-semibold">Правка {index + 1}:</span>{' '}
                  «{revision.comment}»
                  {revision.provider
                    ? ` · ${revision.provider === 'fallback' ? 'базовый расчёт' : revision.provider}`
                    : ''}
                </li>
              ))}
            </ul>
          )}
        </div>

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
            id={`ranks-plan-edit-answers-${movement.id}`}
            onClick={() => openMentor(goal, movement, { editExisting: true })}
            disabled={busy}
            className="px-3 py-2 rounded-xl bg-[#18232f] hover:bg-[#223040] border border-[#2b3d51] text-xs font-semibold text-slate-300 flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Изменить ответы
          </button>
        </div>
      </div>
    );
  };

  const renderMentorForm = (goal: SportRankGoal, movement: SportMovement) => {
    const busy = planBusyFor === movement.id;
    return (
      <div className="mt-3 rounded-xl border border-emerald-500/30 bg-[#0e1720] p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
            <Bot className="w-4 h-4" />
            Вопросы ИИ-наставника
          </div>
          <button
            type="button"
            onClick={closeMentor}
            className="text-slate-400 hover:text-slate-200"
            aria-label="Закрыть вопросы наставника"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-[10px] text-slate-400 leading-relaxed">
          Наставник спрашивает только то, чего ещё нет в профиле и памяти ИИ: предпочтения по упражнениям,
          оборудование и доступный шаг весов, удобное время и длительность тренировок, сон и режим. Ответы
          сохранятся в памяти и не будут запрошены снова.
        </p>
        {mentorQuestions.length === 0 ? (
          <p className="text-[11px] text-slate-300">
            Все ключевые факты уже известны — можно собирать план.
          </p>
        ) : (
          <div className="space-y-2.5">
            {mentorQuestions.map((question) => (
              <div key={question.key}>
                <label
                  htmlFor={`mentor-answer-${question.key}`}
                  className="text-[11px] font-semibold text-slate-200 block mb-1"
                >
                  {question.question}
                </label>
                <input
                  id={`mentor-answer-${question.key}`}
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
          id={`ranks-mentor-generate-${movement.id}`}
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
              Составить план с ИИ
            </>
          )}
        </button>
      </div>
    );
  };

  const renderAnalysisResult = () => {
    if (!analysis) return null;
    return (
      <div id="ranks-analysis-result" className="space-y-3 pt-1">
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
                  onClick={() => handleOpenFindingInNorms(finding)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#18232f] border border-[#2b3d51] text-[11px] font-semibold text-slate-300 hover:text-slate-100 flex items-center gap-1.5"
                >
                  <ArrowRight className="w-3 h-3" />
                  Открыть в нормативах
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveFinding(finding)}
                  disabled={saved}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 flex items-center gap-1.5"
                >
                  {saved && <CheckCircle2 className="w-3 h-3" />}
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
    );
  };

  const renderManualCount = normalizeRankState(user?.rankState).manualResults?.[
    editingManualId || manualResolvedMovement?.id || ''
  ];
  const manualUnit = manualResolvedMovement?.unit;

  const renderInputBlock = () => (
    <div
      id="tour-ranks-form"
      ref={formRef}
      className="bg-[#12181f] border border-[#1e293b] rounded-xl p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-100">Добавить результат</h3>
          <p className="text-[10px] text-slate-400 mt-0.5">
            Опишите результаты текстом для ИИ-разбора или внесите один результат вручную.
          </p>
        </div>
        <div
          className="inline-flex rounded-xl border border-[#253342] bg-[#0f161e] p-0.5"
          role="group"
          aria-label="Способ ввода результата"
        >
          <button
            type="button"
            id="ranks-mode-text"
            onClick={() => setInputMode('text')}
            aria-pressed={inputMode === 'text'}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
              inputMode === 'text'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:text-emerald-200'
            }`}
          >
            Текстом
          </button>
          <button
            type="button"
            id="ranks-mode-manual"
            onClick={() => setInputMode('manual')}
            aria-pressed={inputMode === 'manual'}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
              inputMode === 'manual'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:text-emerald-200'
            }`}
          >
            Вручную
          </button>
        </div>
      </div>

      {inputMode === 'text' ? (
        <div id="ranks-ai-input" className="space-y-3">
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Числа берутся только из вашего текста или считаются детерминированно (например, оценка 1ПМ по
            весу и повторам), а сервер проверяет ответ ИИ. Если ИИ недоступен — разбор всё равно работает
            локально.
          </p>
          <textarea
            id="ranks-ai-text"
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
              id="ranks-ai-analyze"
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
                  <Sparkles className="w-3.5 h-3.5" />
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
          {renderAnalysisResult()}
        </div>
      ) : (
        <div id="ranks-manual-form" className="space-y-3">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label
                htmlFor="ranks-movement-search"
                className="text-[10px] uppercase font-bold text-slate-400"
              >
                Движение
              </label>
              <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                <input
                  id="ranks-show-all"
                  type="checkbox"
                  checked={showAllMovements}
                  onChange={handleToggleShowAll}
                  className="accent-emerald-500"
                />
                Показать все виды спорта
              </label>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="ranks-movement-search"
                type="text"
                role="combobox"
                aria-expanded={manualSuggestOpen}
                aria-controls="ranks-movement-suggestions"
                aria-autocomplete="list"
                autoComplete="off"
                value={manualDraft.movementQuery}
                onChange={(event) => handleManualQueryChange(event.target.value)}
                onFocus={() => setManualSuggestOpen(true)}
                onBlur={() => {
                  if (typeof window !== 'undefined') {
                    window.setTimeout(() => setManualSuggestOpen(false), 150);
                  }
                }}
                placeholder="Начните вводить название движения…"
                className="w-full bg-[#18232f] border border-[#253342] rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <p className="text-[10px] text-slate-500 mt-1">
              {showAllMovements
                ? 'Поиск идёт по всем видам спорта справочника.'
                : `Поиск идёт только по вашим направлениям: ${normalizeSelectedDisciplines(user?.selectedDisciplines)
                    .map(disciplineFullLabel)
                    .join(', ')}.`}
            </p>
            {manualSuggestOpen && (
              <div
                id="ranks-movement-suggestions"
                role="listbox"
                className="mt-1.5 rounded-xl border border-[#253342] bg-[#0f161e] overflow-hidden divide-y divide-[#1b2532]"
              >
                {manualSuggestions.length > 0 ? (
                  manualSuggestions.map((movement) => (
                    <button
                      key={movement.id}
                      type="button"
                      role="option"
                      data-movement-id={movement.id}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => handleSelectManualSuggestion(movement.id)}
                      className="w-full text-left px-3 py-2 hover:bg-[#18232f] transition-colors flex items-center justify-between gap-2"
                    >
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-slate-100">{movement.name}</span>
                        <span className="block text-[10px] text-slate-400">
                          {rankCategoryLabel(movement.category)}
                          {movement.federation ? ` · ${movement.federation}` : ''} · {movement.unit}
                        </span>
                      </span>
                      <span className="text-[10px] font-mono text-emerald-400 shrink-0">
                        {movement.federation || ''}
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="px-3 py-2.5 text-[11px] text-slate-400 leading-relaxed">
                    {manualDraft.movementQuery.trim()
                      ? 'Среди доступных направлений ничего не найдено.'
                      : 'Начните вводить название движения.'}
                    {manualHiddenMatches && (
                      <span className="block text-amber-300/90 mt-1">
                        Есть совпадения в скрытых направлениях — включите «Показать все виды спорта».
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="ranks-manual-value"
                className="text-[10px] uppercase font-bold text-slate-400 block mb-1"
              >
                Результат{manualUnit ? ` (${manualUnit})` : ''}
              </label>
              <input
                id="ranks-manual-value"
                type="number"
                step="any"
                value={manualDraft.value}
                onChange={(event) =>
                  setManualDraft((prev) => ({ ...prev, value: event.target.value }))
                }
                className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label
                htmlFor="ranks-manual-date"
                className="text-[10px] uppercase font-bold text-slate-400 block mb-1"
              >
                Дата
              </label>
              <input
                id="ranks-manual-date"
                type="date"
                value={manualDraft.date}
                onChange={(event) =>
                  setManualDraft((prev) => ({ ...prev, date: event.target.value }))
                }
                className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
          <div>
            <label
              htmlFor="ranks-manual-note"
              className="text-[10px] uppercase font-bold text-slate-400 block mb-1"
            >
              Заметка (необязательно)
            </label>
            <input
              id="ranks-manual-note"
              type="text"
              value={manualDraft.note}
              onChange={(event) =>
                setManualDraft((prev) => ({ ...prev, note: event.target.value }))
              }
              placeholder="Например: соревнования, судьи, видео"
              className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>
          {renderManualCount && (
            <p className="text-[10px] text-slate-400">
              Сохранённый ручной результат: {formatValue(renderManualCount.value, manualUnit || '')} от{' '}
              {renderManualCount.date}. Лучший результат по-прежнему выбирается из всех источников.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              id="ranks-manual-save"
              onClick={handleSaveManualDraft}
              className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
            >
              Сохранить
            </button>
            {editingManualId && renderManualCount && (
              <button
                type="button"
                id="ranks-manual-delete"
                onClick={() => handleDeleteManual(editingManualId)}
                className="px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-red-500/20"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Удалить ручной
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );

  const renderGoals = () => (
    <div id="ranks-goals" className="space-y-3 pt-2">
      <div className="flex items-center gap-2">
        <Bot className="w-4 h-4 text-emerald-400" />
        <h3 className="text-sm font-bold text-slate-100">Цели и план наставника</h3>
      </div>
      {goals.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[#253342] bg-[#101820] p-4 text-[11px] text-slate-400">
          Цель ещё не выбрана. Нажмите «Цель» на карточке результата или «Установить целью» в нормативах —
          план запускается только по кнопке «Составить план с ИИ»: наставник сначала задаст подробные
          вопросы, затем соберёт план. Копия плана сохранится здесь, а кнопки «В шаблоны» и «Запустить
          цикл» перенесут его в тренировки.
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
                    Текущий результат:{' '}
                    {summary?.best ? formatValue(summary.best.value, movement.unit) : 'нет данных'}
                  </span>
                </div>
              </div>
              <span className="rounded-md border border-[#2b3d51] bg-[#0e1720] px-2 py-1 text-[10px] font-semibold text-slate-300">
                {movement.federation || 'Цель'}
              </span>
            </div>

            {plan && renderPlan(plan, movement, goal)}

            {!plan && !isMentorOpen && (
              <button
                type="button"
                id={`ranks-mentor-open-${movement.id}`}
                onClick={() => openMentor(goal, movement)}
                className="w-full py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-xs font-bold flex items-center justify-center gap-2 hover:bg-emerald-500/25"
              >
                <Sparkles className="w-4 h-4" />
                Составить план с ИИ
              </button>
            )}

            {isMentorOpen && renderMentorForm(goal, movement)}
          </div>
        );
      })}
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-100">Мои разряды</h3>
          <p className="text-[10px] text-slate-400 mt-0.5">
            Лучший зафиксированный результат из всех источников: тренировки, кардио, рекорды, ручные 1ПМ и
            правки. Ручную правку можно изменить в любой момент.
          </p>
        </div>
      </div>

      {firstPendingSync && firstPendingSync.manual && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-950/20 p-4 space-y-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-bold text-amber-200">
                Ручной результат лучше последнего в «Прогрессе»
              </p>
              <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                {firstPendingSync.movement.name}:{' '}
                {formatValue(firstPendingSync.manual.value, firstPendingSync.movement.unit)} от{' '}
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

      {renderInputBlock()}

      {summaries.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[#253342] bg-[#101820] p-5 text-center">
          <Award className="w-7 h-7 text-slate-600 mx-auto mb-2" />
          <p className="text-xs font-semibold text-slate-300">Пока нет зафиксированных результатов</p>
          <p className="text-[10px] text-slate-500 mt-1">
            Запиши тренировку или результат в «Прогрессе», опиши результаты текстом или добавь ручной
            результат в блоке выше.
          </p>
        </div>
      )}

      <div id="tour-ranks-ladder" className="space-y-3">
        {summaries.map((summary) => {
          const movement = summary.movement;
          const best = summary.best;
          const comp = summary.comparison;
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
                  onClick={() => startManualEditFromCard(movement.id)}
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
            </div>
          );
        })}
      </div>

      {renderGoals()}
    </div>
  );

  const handleSelectNormsCategory = (category: string) => {
    setNormsCategory(category);
    setNormsGroupId('');
    const query = normsQuery.trim();
    if (!query) {
      setExpandedMovementId(null);
      return;
    }
    const firstInCategory = normsSearchResults.find((movement) => movement.category === category);
    setExpandedMovementId(firstInCategory?.id || null);
  };

  const handleToggleNormsMovement = (movementId: string) => {
    setExpandedMovementId((prev) => (prev === movementId ? null : movementId));
    setNormsGroupId('');
  };

  const renderNormsTab = () => {
    const query = normsQuery.trim();
    const panelMovement = expandedMovementId ? movementById(expandedMovementId) : null;
    const panelGroups = panelMovement ? getMovementGroups(panelMovement) : [];
    const panelGroup =
      panelGroups.find((group) => group.id === normsGroupId) || panelGroups[0] || null;
    const otherCategoriesWithMatches = query
      ? Array.from(new Set(normsSearchResults.map((movement) => movement.category))).filter(
          (category) => category !== normsCategory,
        )
      : [];
    return (
      <div id="ranks-norms" className="space-y-3">
        <div className="bg-[#12181f] border border-[#1e293b] rounded-xl p-3 space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="text-[10px] leading-snug text-slate-400 min-w-0 flex-1">
              {showAllMovements
                ? 'Показаны все виды спорта и дисциплины справочника.'
                : `Сейчас доступны ваши направления: ${normalizeSelectedDisciplines(user?.selectedDisciplines)
                    .map(disciplineFullLabel)
                    .join(', ')}. Остальные дисциплины откроются по галочке справа.`}
            </p>
            <label className="flex shrink-0 items-center gap-2 text-[11px] font-semibold text-slate-300 cursor-pointer">
              <input
                id="ranks-show-all"
                type="checkbox"
                checked={showAllMovements}
                onChange={handleToggleShowAll}
                className="accent-emerald-500"
              />
              Показать все виды спорта
            </label>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="ranks-norms-search"
              type="search"
              value={normsQuery}
              onChange={(event) => setNormsQuery(event.target.value)}
              placeholder="Поиск по движениям, федерации, алиасам…"
              className="w-full bg-[#18232f] border border-[#253342] rounded-xl pl-9 pr-9 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
            />
            {normsQuery && (
              <button
                type="button"
                id="ranks-norms-search-clear"
                onClick={() => setNormsQuery('')}
                aria-label="Очистить поиск"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {query && normsSearchResults.length > 0 && (
            <p className="text-[10px] text-emerald-300/90">
              Найдено движений: {normsSearchResults.length}. Вкладка переключена на подходящую дисциплину,
              движение раскрыто.
            </p>
          )}
          {query && !showAllMovements && normsSearchResults.length === 0 && normsHiddenMatches.length > 0 && (
            <div
              id="ranks-hidden-hint"
              className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-2.5 text-[11px] text-amber-100/90 leading-relaxed"
            >
              Среди выбранных направлений совпадений нет, но они есть в скрытых:{' '}
              <span className="font-semibold">
                {normsHiddenMatches
                  .slice(0, 3)
                  .map((movement) => movement.name)
                  .join(', ')}
                {normsHiddenMatches.length > 3 ? ` и ещё ${normsHiddenMatches.length - 3}` : ''}
              </span>
              .{' '}
              <button
                type="button"
                id="ranks-hidden-hint-enable"
                onClick={handleToggleShowAll}
                className="font-bold text-emerald-300 hover:text-emerald-200 underline underline-offset-2"
              >
                Включить «Показать все виды спорта»
              </button>
            </div>
          )}
        </div>

        <div
          id="ranks-norm-tabs"
          role="tablist"
          aria-label="Дисциплины нормативов"
          className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1"
        >
          {tabCategories.map((category) => {
            const active = normsCategory === category;
            const matchCount = query
              ? normsSearchResults.filter((movement) => movement.category === category).length
              : 0;
            return (
              <button
                key={category}
                type="button"
                role="tab"
                data-category={category}
                aria-selected={active}
                onClick={() => handleSelectNormsCategory(category)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap border transition-all ${
                  active
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                    : 'bg-[#12181f] text-slate-300 border-[#1e293b] hover:text-emerald-200 hover:border-emerald-500/30'
                }`}
              >
                {rankCategoryLabel(category)}
                {query && matchCount > 0 && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[9px] font-mono ${
                      active ? 'bg-slate-950/20 text-slate-950' : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {matchCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {normsVisibleMovements.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#253342] bg-[#101820] p-4 text-[11px] text-slate-400 space-y-2">
            {query ? (
              <>
                <p>
                  По запросу «{normsQuery.trim()}» в этой дисциплине ничего не найдено
                  {otherCategoriesWithMatches.length === 0 ? '.' : '. Совпадения есть в других дисциплинах:'}
                </p>
                {otherCategoriesWithMatches.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {otherCategoriesWithMatches.map((category) => (
                      <button
                        key={category}
                        type="button"
                        onClick={() => handleSelectNormsCategory(category)}
                        className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/20"
                      >
                        {rankCategoryLabel(category)}
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p>В этой дисциплине пока нет движений.</p>
            )}
          </div>
        ) : (
          <div id="ranks-norms-list" className="space-y-2">
            {normsVisibleMovements.map((movement) => {
              const expanded = expandedMovementId === movement.id;
              return (
                <div
                  key={movement.id}
                  id={`rank-movement-${movement.id}`}
                  className={`rounded-xl border overflow-hidden transition-colors ${
                    expanded ? 'border-emerald-500/40 bg-[#111922]' : 'border-[#1e2b38] bg-[#12181f]'
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => handleToggleNormsMovement(movement.id)}
                    className="w-full px-3 py-2.5 flex items-center gap-2.5 text-left hover:bg-[#151f2b] transition-colors"
                  >
                    <span className="p-1.5 rounded-lg bg-[#0b0f12] shrink-0">
                      {getCategoryIcon(movement.category)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold text-slate-100">{movement.name}</span>
                      <span className="block text-[10px] text-slate-400 mt-0.5">
                        {movement.federation ? `${movement.federation} · ` : ''}
                        {movement.unit}
                        {movement.source?.verified === false ? ' · таблица требует сверки' : ''}
                      </span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${
                        expanded ? 'rotate-180 text-emerald-400' : ''
                      }`}
                    />
                  </button>

                  {expanded && (
                    <div className="border-t border-[#1e2b38] p-3 space-y-2.5">
                      {renderSourceNote(movement)}
                      {panelGroups.length > 1 && panelMovement?.id === movement.id && (
                        <div>
                          <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                            Группа нормативов
                          </label>
                          <select
                            value={panelGroup?.id || ''}
                            onChange={(event) => setNormsGroupId(event.target.value)}
                            className="w-full bg-[#18232f] border border-[#253342] rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                          >
                            {panelGroups.map((group) => (
                              <option key={group.id} value={group.id}>
                                {group.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      {!panelMovement || panelMovement.id !== movement.id || !panelGroup || (panelGroup.ranks || []).length === 0 ? (
                        <div className="rounded-xl border border-dashed border-amber-500/30 bg-amber-950/10 p-3 text-[11px] text-amber-100/80 leading-relaxed">
                          Таблица нормативов для этой версии ещё не загружена. Мы не подставляем выдуманные
                          числа. Пришлите скрин официальной таблицы федерации — добавим значения с пометкой
                          редакции и источника.
                        </div>
                      ) : (
                        <div className="rounded-xl border border-[#1e2b38] overflow-hidden">
                          <div className="px-3 py-2 bg-[#111922] text-[10px] font-semibold text-slate-300 flex items-center justify-between gap-2 flex-wrap">
                            <span>{panelGroup.label}</span>
                            <span className="text-slate-500">Значения из встроенной редакции</span>
                          </div>
                          <div className="divide-y divide-[#1b2532]">
                            {(panelGroup.ranks || [])
                              .slice()
                              .sort((a, b) =>
                                isLowerBetter(movement)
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
                                      <div className="text-[10px] text-slate-400">
                                        {criteria.description}
                                      </div>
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
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 pb-20">
      <div id="tour-ranks-header" className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Award className="w-4 h-4 text-emerald-400" />
          <h2 className="text-sm font-bold text-slate-100">Спортивные разряды и нормативы</h2>
        </div>
        <span className="text-[10px] text-slate-500">
          Лучший результат из всех источников · цели и планы — по кнопке
        </span>
      </div>

      <div id="ranks-tabs" className="flex gap-1.5 overflow-x-auto no-scrollbar">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              id={tab.id === 'my' ? 'ranks-tab-my' : 'ranks-tab-norms'}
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

      {activeTab === 'my' && renderMyTab()}
      {activeTab === 'norms' && renderNormsTab()}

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
