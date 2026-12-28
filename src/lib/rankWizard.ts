/**
 * Мастер цели и логика целей по разрядам:
 * базовые упражнения для поиска пересечений вариантов, выбор весовой
 * категории, перевод разряда в число и обратно, объединение целей в один план.
 * Модуль не зависит от React — его используют компоненты и unit-тесты.
 */
import type {
  RankLevel,
  SportMovement,
  SportRankCriteria,
  SportRankGoal,
  SportRankGoalStatus,
  SportRankGroup,
  SportRankManualResult,
  UserProfile,
} from '../types';
import {
  SPORT_MOVEMENTS,
  compareResultWithRanks,
  getMovementGroups,
  searchRankMovements,
  selectRankGroup,
  type RankComparisonResult,
  type RankLookupOptions,
} from '../data/ranksData';

const BASE_LABELS: Record<string, string> = {
  bench_press: 'Жим лёжа',
  squat: 'Приседания со штангой',
  deadlift: 'Становая тяга',
  press_standing: 'Жим стоя',
  pullups: 'Подтягивания',
  dips: 'Отжимания на брусьях',
  biceps_curl: 'Подъём штанги на бицепс',
  powerlifting_total: 'Сумма троеборья',
};

/**
 * База упражнения: разные варианты одного движения (1ПМ, многоповторный,
 * экипировка, федерация) получают один ключ, чтобы предложить совмещение.
 */
export function movementBaseKey(movementId: string): string {
  const id = String(movementId || '').trim();
  if (!id) return '';
  if (/bench/i.test(id)) return 'bench_press';
  if (/squat/i.test(id)) return 'squat';
  if (/deadlift/i.test(id)) return 'deadlift';
  if (/press_standing/i.test(id)) return 'press_standing';
  if (/pullups/i.test(id)) return 'pullups';
  if (/dips/i.test(id)) return 'dips';
  if (/biceps_curl/i.test(id)) return 'biceps_curl';
  if (/_total$/i.test(id)) return 'powerlifting_total';
  return id;
}

export function movementBaseLabel(baseKey: string): string {
  return BASE_LABELS[baseKey] || baseKey;
}

export function goalIdOf(goal: SportRankGoal, fallbackIndex = 0): string {
  const id = typeof goal.id === 'string' ? goal.id.trim() : '';
  if (id) return id;
  return `goal_${goal.movementId || 'item'}${fallbackIndex > 0 ? `_${fallbackIndex}` : ''}`;
}

export function nextGoalId(goals: SportRankGoal[], movementId: string): string {
  const base = `goal_${movementId}`;
  const used = new Set(goals.map((goal, index) => goalIdOf(goal, index)));
  if (!used.has(base)) return base;
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${base}_${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${base}_${Date.now()}`;
}

export function goalStatusOf(goal: SportRankGoal): SportRankGoalStatus {
  return goal.status === 'deferred' ? 'deferred' : 'active';
}

export function goalKeyOf(goal: SportRankGoal, index = 0): string {
  return goalIdOf(goal, index);
}

/** Одна цель на вариант упражнения: ищем существующую запись по movementId. */
export function findVariantGoal(goals: SportRankGoal[], movementId: string): SportRankGoal | undefined {
  if (!movementId) return undefined;
  return goals.find((goal) => goal.movementId === movementId);
}

export function findGoalById(goals: SportRankGoal[], goalId: string): SportRankGoal | undefined {
  if (!goalId) return undefined;
  return goals.find((goal, index) => goalIdOf(goal, index) === goalId);
}

export interface ActiveGoalOverlapOptions {
  excludeGoalId?: string;
  comboId?: string;
}

/**
 * Активные цели по той же базе упражнения. Совмещённые цели одного comboId
 * не считаются пересечением между собой.
 */
export function findOverlappingActiveGoals(
  goals: SportRankGoal[],
  baseKey: string,
  options: ActiveGoalOverlapOptions = {},
): SportRankGoal[] {
  if (!baseKey) return [];
  return goals.filter((goal, index) => {
    if (!goal || !goal.movementId) return false;
    if (goalStatusOf(goal) !== 'active') return false;
    if (movementBaseKey(goal.movementId) !== baseKey) return false;
    const id = goalIdOf(goal, index);
    if (options.excludeGoalId && id === options.excludeGoalId) return false;
    if (options.comboId && goal.comboId === options.comboId) return false;
    return true;
  });
}

export interface ResolvedGoalGroup {
  groups: SportRankGroup[];
  autoGroup: SportRankGroup | null;
  group: SportRankGroup | null;
  groupId?: string;
  groupLabel?: string;
  isManual: boolean;
  note?: string;
}

function fixedLookupOptions(movement: SportMovement): RankLookupOptions {
  return {
    ...(movement.addedWeightKg ? { addedWeightKg: movement.addedWeightKg } : {}),
    ...(movement.implementWeightKg ? { implementWeightKg: movement.implementWeightKg } : {}),
  };
}

export function lookupOptionsForUser(
  user: Partial<UserProfile> | null | undefined,
  movement?: SportMovement | null,
): RankLookupOptions {
  const weight = Number(user?.currentWeight) || 0;
  return {
    ...(user?.gender ? { gender: user.gender } : {}),
    ...(Number(user?.age) > 0 ? { age: Number(user.age) } : {}),
    ...(weight > 0 ? { weightKg: weight } : {}),
    ...(movement ? fixedLookupOptions(movement) : {}),
  };
}

/** Автоматическая группа по полу, возрасту и весу + ручной выбор пользователя. */
export function resolveGoalGroup(
  movement: SportMovement,
  user: Partial<UserProfile> | null | undefined,
  groupId?: string,
): ResolvedGoalGroup {
  const groups = getMovementGroups(movement);
  const base = lookupOptionsForUser(user, movement);
  const autoLookup = selectRankGroup(movement, base);
  const autoGroup = autoLookup.group || null;
  const requested = groupId ? groups.find((group) => group.id === groupId) : undefined;
  if (requested) {
    const lookup = selectRankGroup(movement, { ...base, groupId: requested.id });
    const group = lookup.group || requested;
    return {
      groups,
      autoGroup,
      group,
      groupId: group.id,
      groupLabel: lookup.groupLabel || group.label,
      isManual: Boolean(autoGroup && autoGroup.id !== group.id),
      note: lookup.note,
    };
  }
  return {
    groups,
    autoGroup: autoGroup || null,
    group: autoGroup || null,
    groupId: autoGroup?.id,
    groupLabel: autoLookup.groupLabel || autoGroup?.label,
    isManual: false,
    note: autoLookup.note,
  };
}

export function isLowerBetterMovement(movement: SportMovement): boolean {
  return Boolean(movement.isLowerBetter || movement.valueKind === 'time');
}

/** Нормативы выбранной группы от простого к сложному. */
export function rankOptionsForGroup(
  movement: SportMovement,
  group: SportRankGroup | null | undefined,
): SportRankCriteria[] {
  if (!group) return [];
  const lower = isLowerBetterMovement(movement);
  return (group.ranks || [])
    .slice()
    .sort((a, b) => (lower ? b.requiredValue - a.requiredValue : a.requiredValue - b.requiredValue));
}

/** Перевод любого разряда в число по таблице выбранной категории. */
export function rankValueForLevel(
  movement: SportMovement,
  group: SportRankGroup | null | undefined,
  level?: string | null,
): number | null {
  if (!group || !level) return null;
  const found = (group.ranks || []).find((criteria) => criteria.level === level);
  return found ? found.requiredValue : null;
}

export function comparisonForGroup(
  movement: SportMovement,
  user: Partial<UserProfile> | null | undefined,
  value: number,
  groupId?: string,
): RankComparisonResult | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const options = lookupOptionsForUser(user, movement);
  return compareResultWithRanks(movement.id, Number(user?.currentWeight) || 0, value, {
    ...options,
    ...(groupId ? { groupId } : {}),
  });
}

export interface ValueLevelMatch {
  criteria: SportRankCriteria | null;
  exact: boolean;
  level?: RankLevel;
  title?: string;
}

/** Какой разряд соответствует числу в выбранной категории. */
export function levelForValue(
  movement: SportMovement,
  user: Partial<UserProfile> | null | undefined,
  value: number,
  groupId?: string,
): ValueLevelMatch {
  const comparison = comparisonForGroup(movement, user, value, groupId);
  if (!comparison || !comparison.available) {
    return { criteria: null, exact: false };
  }
  const exactMatch = comparison.allRanks.find(
    ({ criteria }) => Math.abs(criteria.requiredValue - value) < 0.05,
  );
  if (exactMatch) {
    return {
      criteria: exactMatch.criteria,
      exact: true,
      level: exactMatch.criteria.level,
      title: exactMatch.criteria.title,
    };
  }
  if (comparison.currentRank) {
    return {
      criteria: comparison.currentRank,
      exact: false,
      level: comparison.currentRank.level,
      title: comparison.currentRank.title,
    };
  }
  return { criteria: null, exact: false };
}

export function groupLabelForGoal(
  movement: SportMovement | undefined | null,
  goal: Pick<SportRankGoal, 'groupId'> | null | undefined,
): string {
  if (!movement || !goal?.groupId) return '';
  const group = getMovementGroups(movement).find((item) => item.id === goal.groupId);
  return group?.label || '';
}

export interface BuildGoalRecordInput {
  goals: SportRankGoal[];
  existing?: SportRankGoal | null;
  movement: SportMovement;
  groupId?: string;
  startValue: number;
  startLevel?: string;
  level: string;
  targetValue: number;
  targetDate?: string;
  /** Явный статус новой/сохраняемой цели (например, мастер создаёт активную цель). */
  status?: SportRankGoalStatus;
  now?: string;
}

/**
 * Собирает запись цели. Если цель варианта уже была, сохраняет её id и
 * совмещение; при изменении цели/категории/старта старый план сбрасывается,
 * чтобы его нельзя было принять за план под новую цель.
 */
export function buildGoalRecord(input: BuildGoalRecordInput): {
  goal: SportRankGoal;
  planReset: boolean;
} {
  const existing = input.existing || findVariantGoal(input.goals, input.movement.id) || null;
  const existingId = existing ? goalIdOf(existing, input.goals.indexOf(existing)) : '';
  const targetDate = /^\d{4}-\d{2}-\d{2}/.test(String(input.targetDate || ''))
    ? String(input.targetDate).slice(0, 10)
    : undefined;
  const startValue = Math.round(Number(input.startValue) * 10) / 10;
  const targetValue = Math.round(Number(input.targetValue) * 10) / 10;
  const planReset = Boolean(
    existing?.plan &&
      (Math.abs((existing.targetValue || 0) - targetValue) > 0.001 ||
        existing.level !== input.level ||
        (existing.groupId || '') !== (input.groupId || '') ||
        (existing.targetDate || '') !== (targetDate || '') ||
        Math.abs(Number(existing.startValue || 0) - startValue) > 0.001),
  );
  const baseGoal: SportRankGoal = {
    id: existingId || nextGoalId(input.goals, input.movement.id),
    movementId: input.movement.id,
    level: input.level as RankLevel,
    targetValue,
    createdAt: existing?.createdAt || input.now || new Date().toISOString(),
    status: input.status || existing?.status || 'active',
    baseKey: movementBaseKey(input.movement.id),
    ...(input.groupId ? { groupId: input.groupId } : {}),
    ...(Number.isFinite(startValue) && startValue > 0 ? { startValue } : {}),
    ...(input.startLevel ? { startLevel: input.startLevel as RankLevel } : {}),
    ...(targetDate ? { targetDate } : {}),
    ...(existing?.comboId ? { comboId: existing.comboId } : {}),
    ...(existing?.mergedWith && existing.mergedWith.length > 0
      ? { mergedWith: existing.mergedWith.slice() }
      : {}),
    ...(existing?.plan && !planReset ? { plan: existing.plan } : {}),
  };
  return { goal: baseGoal, planReset };
}

/** Вставка/обновление цели с сохранением правила «одна цель на вариант». */
export function upsertGoal(goals: SportRankGoal[], goal: SportRankGoal): SportRankGoal[] {
  const targetId = goal.id || '';
  const index = goals.findIndex((item, idx) => {
    const itemId = goalIdOf(item, idx);
    if (targetId && itemId === targetId) return true;
    return item.movementId === goal.movementId;
  });
  if (index < 0) return [...goals, goal];
  return goals.map((item, idx) => {
    if (idx !== index) return item;
    // Не перетираем id и служебные связи, если они не заданы в новой записи.
    const keptId = goal.id || goalIdOf(item, idx);
    return {
      ...item,
      ...goal,
      id: keptId,
    };
  });
}

/** Сброс плана у всех участников совмещения (план общий и станет неактуальным). */
export function clearPlansForCombo(goals: SportRankGoal[], comboId?: string): SportRankGoal[] {
  if (!comboId) return goals;
  return goals.map((goal) => {
    if (goal.comboId !== comboId) return goal;
    const next = { ...goal };
    delete next.plan;
    return next;
  });
}

/**
 * «Совместить»: один общий план на новую цель и пересекающуюся активную.
 * Обе цели остаются активными, но общий план строится медленнее.
 */
export function mergeGoalsForCombo(
  goals: SportRankGoal[],
  newGoal: SportRankGoal,
  overlapGoal: SportRankGoal,
): { goals: SportRankGoal[]; comboId: string; memberIds: string[] } {
  const withNew = upsertGoal(goals, newGoal);
  const indexOfGoal = (list: SportRankGoal[], needle: SportRankGoal): number =>
    list.findIndex((goal, idx) => {
      const gid = goalIdOf(goal, idx);
      if (needle.id && gid === needle.id) return true;
      return goal.movementId === needle.movementId;
    });
  const newIndex = Math.max(0, indexOfGoal(withNew, newGoal));
  const newEntry = withNew[newIndex] || newGoal;
  const newId = goalIdOf(newEntry, newIndex);
  const overlapIndex = Math.max(0, indexOfGoal(withNew, overlapGoal));
  const overlapEntry = withNew[overlapIndex] || overlapGoal;
  const overlapId = goalIdOf(overlapEntry, overlapIndex);
  const comboId =
    overlapEntry.comboId ||
    newEntry.comboId ||
    `combo_${overlapId}_${newId}`;
  const memberIds = Array.from(
    new Set([
      overlapId,
      newId,
      ...withNew
        .filter((goal) => goal.comboId && goal.comboId === overlapEntry.comboId)
        .map((goal, idx) => goalIdOf(goal, idx)),
      ...(newEntry.mergedWith || []),
      ...(overlapEntry.mergedWith || []),
    ]),
  );
  const updated = withNew.map((goal, idx) => {
    const id = goalIdOf(goal, idx);
    if (!memberIds.includes(id)) return goal;
    const next: SportRankGoal = {
      ...goal,
      id,
      status: 'active',
      comboId,
      mergedWith: memberIds.filter((memberId) => memberId !== id),
    };
    delete next.plan;
    return next;
  });
  return { goals: updated, comboId, memberIds };
}

/** Разъединяет совмещённые цели (например, при переводе одной в отложенные). */
export function breakGoalCombo(goals: SportRankGoal[], goalId: string): SportRankGoal[] {
  const target = goals.find((goal, idx) => goalIdOf(goal, idx) === goalId);
  if (!target) return goals;
  const comboId = target.comboId;
  return goals.map((goal, idx) => {
    const id = goalIdOf(goal, idx);
    if (id !== goalId && !(comboId && goal.comboId === comboId)) return goal;
    const next = { ...goal, id };
    delete next.comboId;
    delete next.mergedWith;
    return next;
  });
}

export function setGoalStatusInList(
  goals: SportRankGoal[],
  goalId: string,
  status: SportRankGoalStatus,
): SportRankGoal[] {
  return goals.map((goal, idx) => {
    if (goalIdOf(goal, idx) !== goalId) return goal;
    return { ...goal, id: goalIdOf(goal, idx), status };
  });
}

/**
 * Перевод цели в отложенные: если цель была частью совмещённого плана,
 * совмещение распадается, а старый общий план сбрасывается у всех участников.
 */
export function deferGoalSafely(goals: SportRankGoal[], goalId: string): SportRankGoal[] {
  const target = findGoalById(goals, goalId);
  if (!target) return goals;
  let next = goals;
  if (target.comboId) {
    const comboId = target.comboId;
    next = clearPlansForCombo(next, comboId);
    next = breakGoalCombo(next, goalId);
  }
  return setGoalStatusInList(next, goalId, 'deferred');
}

export interface ManualResultEntryInput {
  movementId: string;
  value: number;
  date: string;
  note?: string;
  groupId?: string;
  existing?: SportRankManualResult | null;
  now?: string;
  progressLinked?: boolean;
  progressRef?: string;
}

/** Собирает ручную запись результата с сохранением категории и статуса прогресса. */
export function buildManualResultEntry(input: ManualResultEntryInput): SportRankManualResult {
  const value = Math.round(Number(input.value) * 10) / 10;
  const existing = input.existing || null;
  const sameValue =
    Boolean(existing) &&
    Math.abs(Number(existing?.value) - value) < 0.001 &&
    existing?.date === input.date;
  const progressLinked =
    input.progressLinked !== undefined
      ? input.progressLinked
      : sameValue
        ? Boolean(existing?.progressLinked)
        : false;
  const progressRef =
    input.progressRef !== undefined
      ? input.progressRef
      : sameValue
        ? existing?.progressRef
        : undefined;
  const groupId = input.groupId || (sameValue ? existing?.groupId : undefined);
  return {
    movementId: input.movementId,
    value,
    date: input.date,
    note: String(input.note || '').trim().slice(0, 200) || undefined,
    createdAt: existing?.createdAt || input.now || new Date().toISOString(),
    updatedAt: input.now || new Date().toISOString(),
    progressLinked,
    progressRef,
    groupId,
  };
}

/** Поиск любого упражнения справочника для мастера цели. */
export function searchWizardMovements(query: string, limit = 24): SportMovement[] {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];
  return searchRankMovements(trimmed, SPORT_MOVEMENTS).slice(0, limit);
}

export function movementByIdFromCatalog(id: string): SportMovement | undefined {
  return SPORT_MOVEMENTS.find((movement) => movement.id === id);
}

export function comboGoals(goals: SportRankGoal[], goal: SportRankGoal, index = 0): SportRankGoal[] {
  if (!goal.comboId) return [goal];
  return goals.filter((item) => item.comboId === goal.comboId);
}
