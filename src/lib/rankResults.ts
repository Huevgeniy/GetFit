/**
 * Автосбор результатов для разрядов.
 *
 * Источники: тренировки (1ПМ/лучший вес/повторы), кардио-записи (только
 * точная дистанция и стиль), личные рекорды, ручные 1ПМ из профиля, ручные
 * записи разрядов и шаги. Берётся лучший результат (для времени — минимальный).
 * Ручная запись может быть «только вручную» и имеет приоритет при равенстве.
 */
import type {
  PerformanceEntry,
  PersonalRecord,
  ProgressVariant,
  SportMovement,
  SportRankGoal,
  SportRankManualResult,
  SportRankState,
  UserProfile,
  WorkoutRecord,
} from '../types';
import {
  SPORT_MOVEMENTS,
  compareResultWithRanks,
  type RankComparisonResult,
  type RankLookupOptions,
} from '../data/ranksData';
import { movementBaseKey } from './rankWizard';
import {
  bodyweightInfoFor,
  buildManualWorkoutRecord,
  buildOneRepMaxWorkoutRecord,
  canonicalExerciseKey,
  isCompletedWorkout,
  localDateKey,
  normalizeExerciseName,
  parsePerformanceFromRecord,
  workoutTimestamp,
} from './progress';

export type RankResultSource =
  | 'workout'
  | 'performance'
  | 'personal_record'
  | 'manual_1rm'
  | 'manual'
  | 'steps';

export interface RankCandidate {
  movementId: string;
  value: number;
  date: string;
  source: RankResultSource;
  sourceLabel: string;
  workoutId?: string;
  entryId?: string;
  recordId?: string;
  exerciseName?: string;
  note?: string;
  groupOptions?: RankLookupOptions;
  manual?: SportRankManualResult;
}

export interface RankAutoContext {
  user?: UserProfile;
  workouts?: WorkoutRecord[];
  performanceEntries?: PerformanceEntry[];
  personalRecords?: PersonalRecord[];
  progressVariants?: ProgressVariant[];
  today?: string;
}

export interface MovementRankSummary {
  movement: SportMovement;
  best: RankCandidate | null;
  sources: RankCandidate[];
  manual?: SportRankManualResult;
  comparison: RankComparisonResult | null;
  /** Есть ручной результат лучше последнего в прогрессе — предложить внести. */
  needsProgressSync: boolean;
  progressBest?: RankCandidate;
}

const SOURCE_LABELS: Record<RankResultSource, string> = {
  workout: 'Тренировка',
  performance: 'Кардио-запись',
  personal_record: 'Личный рекорд',
  manual_1rm: 'Ручной 1ПМ в профиле',
  manual: 'Ручная запись',
  steps: 'Шаги',
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function numeric(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(',', '.').replace(/[^\d.\-]/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function norm(text: string): string {
  return normalizeExerciseName(text);
}

function isLowerBetter(movement: SportMovement): boolean {
  return Boolean(movement.isLowerBetter || movement.valueKind === 'time');
}

export function isBetterResult(movement: SportMovement, value: number, than: number): boolean {
  if (!Number.isFinite(value) || value <= 0) return false;
  if (!Number.isFinite(than) || than <= 0) return true;
  if (isLowerBetter(movement)) return value < than;
  return value > than;
}

function movementAliases(movement: SportMovement): string[] {
  const nameBase = movement.name.replace(/\([^)]*\)/g, ' ').trim();
  return [nameBase, ...(movement.aliases || [])]
    .map((alias) => norm(alias))
    .filter((alias) => alias.length >= 3);
}

function movementExclusions(movement: SportMovement): string[] {
  return (movement.excludeAliases || []).map((alias) => norm(alias)).filter(Boolean);
}

/** Насколько точно название упражнения/записи совпадает с движением. */
function aliasMatchScore(text: string, movement: SportMovement): number {
  const normalized = norm(text);
  if (!normalized) return 0;
  if (movementExclusions(movement).some((alias) => normalized.includes(alias))) return 0;
  let best = 0;
  for (const alias of movementAliases(movement)) {
    if (normalized === alias) best = Math.max(best, alias.length + 50);
    else if (normalized.includes(alias)) best = Math.max(best, alias.length);
  }
  return best;
}

/** Все движения, подходящие к названию упражнения; берём только самые точные совпадения. */
export function matchMovementsForExerciseName(exerciseName: string): SportMovement[] {
  const scored = SPORT_MOVEMENTS.map((movement) => ({
    movement,
    score: aliasMatchScore(exerciseName, movement),
  })).filter((item) => item.score > 0);
  if (scored.length === 0) return [];
  const maxScore = Math.max(...scored.map((item) => item.score));
  return scored
    .filter((item) => item.score >= maxScore - 0.5)
    .map((item) => item.movement);
}

function workoutDay(workout: WorkoutRecord): string {
  const timestamp = workoutTimestamp(workout);
  if (timestamp > 0) return localDateKey(timestamp);
  const raw = String((workout as any).date || '');
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : '';
}

function estimateOneRepMax(weight: number, reps: number, explicit?: number): number {
  const given = numeric(explicit);
  if (given > 0) return round1(given);
  if (weight <= 0) return 0;
  if (reps <= 1) return round1(weight);
  // Та же оценка, что используется в прогрессе для одного подхода.
  return round1(weight * (1 + Math.min(reps, 15) / 30));
}

function fixedImplementWeights(movement: SportMovement): number[] {
  const values = new Set<number>();
  if (movement.addedWeightKg) values.add(movement.addedWeightKg);
  if (movement.implementWeightKg) values.add(movement.implementWeightKg);
  for (const group of movement.groups || []) {
    if (group.addedWeightKg) values.add(group.addedWeightKg);
    if (group.implementWeightKg) values.add(group.implementWeightKg);
  }
  return Array.from(values);
}

function nearestFixedWeight(weight: number, allowed: number[]): number | null {
  for (const value of allowed) {
    if (Math.abs(weight - value) <= 2.5) return value;
  }
  return null;
}

function collectWorkoutCandidates(
  movement: SportMovement,
  workouts: WorkoutRecord[],
): RankCandidate[] {
  const candidates: RankCandidate[] = [];
  const allowedFixed = fixedImplementWeights(movement);

  for (const workout of workouts) {
    if (!workout || !isCompletedWorkout(workout)) continue;
    const date = workoutDay(workout);
    for (const exercise of workout.exercises || []) {
      if (!exercise?.name) continue;
      if (aliasMatchScore(exercise.name, movement) <= 0) continue;
      // Проверяем, что именно это движение выиграло по точности совпадения.
      if (!matchMovementsForExerciseName(exercise.name).some((item) => item.id === movement.id)) continue;

      for (const set of exercise.sets || []) {
        const reps = numeric(set.reps);
        const weight = numeric(set.weight);
        const duration = numeric((set as any).durationSeconds) || numeric((set as any).timeSeconds);
        if (movement.valueKind === 'time') {
          if (duration > 0) {
            candidates.push({
              movementId: movement.id,
              value: round1(duration),
              date,
              source: 'workout',
              sourceLabel: `Тренировка: ${exercise.name}`,
              workoutId: workout.id,
              exerciseName: exercise.name,
            });
          }
          continue;
        }
        if (reps <= 0 && weight <= 0) continue;

        if (movement.valueKind === 'reps') {
          if (reps <= 0) continue;
          if (allowedFixed.length > 0) {
            const matchedWeight = nearestFixedWeight(weight, allowedFixed);
            if (matchedWeight === null) continue;
            // Для многоповторных с фиксированным весом берём только подходы
            // с этим весом, чтобы не подмешать произвольную тренировку.
            candidates.push({
              movementId: movement.id,
              value: Math.round(reps),
              date,
              source: 'workout',
              sourceLabel: `Тренировка: ${exercise.name} · ${matchedWeight} кг × ${reps}`,
              workoutId: workout.id,
              exerciseName: exercise.name,
              groupOptions: {
                addedWeightKg: movement.addedWeightKg ? matchedWeight : undefined,
                implementWeightKg: movement.implementWeightKg ? matchedWeight : undefined,
                groupId: undefined,
              },
            });
          } else if (movement.category === 'fitness' || movement.valueKind === 'reps') {
            // Свой вес: подходы без дополнительного отягощения (вес штанги/добавки 0).
            if (weight > 0.01) continue;
            candidates.push({
              movementId: movement.id,
              value: Math.round(reps),
              date,
              source: 'workout',
              sourceLabel: `Тренировка: ${exercise.name}`,
              workoutId: workout.id,
              exerciseName: exercise.name,
            });
          }
          continue;
        }

        // Силовые нормативы: 1ПМ или дополнительный вес.
        if (movement.valueKind === 'weight' || !movement.valueKind) {
          if (weight <= 0) continue;
          if (movement.resultLabel === 'доп. вес' && weight <= 0) continue;
          const estimated = estimateOneRepMax(
            weight,
            Math.max(1, reps),
            (set as any).calculated1RM ?? (set as any).calculated1rm,
          );
          if (estimated <= 0) continue;
          candidates.push({
            movementId: movement.id,
            value: estimated,
            date,
            source: 'workout',
            sourceLabel: `Тренировка: ${exercise.name}`,
            workoutId: workout.id,
            exerciseName: exercise.name,
            note: reps > 1 ? `${weight} кг × ${reps}` : undefined,
          });
        }
      }
    }
  }
  return candidates;
}

function performanceDistance(entry: PerformanceEntry): number {
  const explicit = numeric(entry.distanceM);
  if (explicit > 0) return explicit;
  const text = String(entry.variantName || '').replace(',', '.');
  const match = text.match(/(\d+(?:\.\d+)?)\s*(км|km|м|m)(?![а-яa-z])/i);
  if (!match) return 0;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return 0;
  return /км|km/i.test(match[2]) ? Math.round(value * 1000) : Math.round(value);
}

const STYLE_PATTERNS: Record<string, RegExp> = {
  freestyle: /вольн|крол|freestyle|crawl/i,
  backstroke: /на\s*спине|спина|backstroke|back/i,
  breaststroke: /брасс|breaststroke|breast/i,
  butterfly: /баттерфляй|flatterfly|butterfly|дельфин/i,
};

function countryActivityMatches(text: string, activity: string): boolean {
  const value = String(text || '').toLowerCase().replace(/ё/g, 'е');
  if (activity === 'swimming') return /плава|бассейн|swim|вольн|крол|брасс|баттерфляй|спина/.test(value);
  if (activity === 'running') return /бег|забег|run|кросс|спринт|800|1000|1500|5000|10\s*км/.test(value);
  return true;
}

function collectPerformanceCandidates(
  movement: SportMovement,
  entries: PerformanceEntry[],
): RankCandidate[] {
  const link = movement.performance;
  if (!link || !link.distanceM || movement.valueKind !== 'time') return [];
  const candidates: RankCandidate[] = [];
  for (const entry of entries) {
    if (!entry) continue;
    const time = numeric(entry.timeSeconds);
    if (time <= 0) continue;
    const distance = performanceDistance(entry);
    if (Math.round(distance) !== Math.round(link.distanceM)) continue;
    const text = `${entry.variantName || ''} ${entry.note || ''}`;
    if (link.activity && !countryActivityMatches(entry.variantName || '', link.activity)) continue;
    if (link.style) {
      const pattern = STYLE_PATTERNS[link.style];
      if (pattern && !pattern.test(text)) continue;
    }
    candidates.push({
      movementId: movement.id,
      value: round1(time),
      date: String(entry.date || '').slice(0, 10),
      source: 'performance',
      sourceLabel: `Кардио: ${entry.variantName}`,
      entryId: entry.id,
    });
  }
  return candidates;
}

function parseRecordWeightResult(record: PersonalRecord): number {
  const text = String(record.currentBest || '').replace(',', '.');
  const pair =
    text.match(/(\d+(?:\.\d+)?)\s*(?:кг|kg)?\s*(?:×|x|\*|на)\s*(\d+)/i) ||
    text.match(/(\d+)\s*(?:повт|раз)[^\d]*(\d+(?:\.\d+)?)\s*(?:кг|kg)/i);
  if (pair) {
    if (/(?:повт|раз)/i.test(pair[0]) && /^\d+$/.test(pair[1]) && pair[1].length <= 2) {
      return estimateOneRepMax(Number(pair[2]), Number(pair[1]));
    }
    const weight = Number(pair[1]);
    const reps = Number(pair[2]);
    if (weight > 0 && reps > 0) return estimateOneRepMax(weight, reps);
  }
  const numericValue = numeric(record.numericValue);
  if (numericValue > 0) return round1(numericValue);
  const single = text.match(/(\d+(?:\.\d+)?)\s*(?:кг|kg)/i);
  if (single) return round1(Number(single[1]));
  return 0;
}

function parseRecordReps(record: PersonalRecord): number {
  const text = String(record.currentBest || '').replace(',', '.');
  const explicit = text.match(/(\d+)\s*(?:повт|раз)/i);
  if (explicit) return Math.round(Number(explicit[1]));
  const numericValue = numeric(record.numericValue);
  return numericValue > 0 ? Math.round(numericValue) : 0;
}

function collectPersonalRecordCandidates(
  movement: SportMovement,
  records: PersonalRecord[],
): RankCandidate[] {
  const candidates: RankCandidate[] = [];
  for (const record of records) {
    if (!record) continue;
    const title = record.title || '';
    if (aliasMatchScore(title, movement) <= 0) continue;
    if (!matchMovementsForExerciseName(title).some((item) => item.id === movement.id)) continue;
    const date = String(record.recordDate || record.updatedAt || '').slice(0, 10);

    if (movement.performance && movement.valueKind === 'time') {
      const parsed = parsePerformanceFromRecord(record);
      if (!parsed.timeSeconds || parsed.timeSeconds <= 0) continue;
      const link = movement.performance;
      const distance = parsed.distanceM || performanceDistance({ ...record, variantName: record.currentBest } as any);
      if (link.distanceM && Math.round(distance) !== Math.round(link.distanceM)) continue;
      if (link.activity && !countryActivityMatches(title, link.activity)) continue;
      if (link.style) {
        const pattern = STYLE_PATTERNS[link.style];
        if (pattern && !pattern.test(title)) continue;
      }
      candidates.push({
        movementId: movement.id,
        value: round1(parsed.timeSeconds),
        date,
        source: 'personal_record',
        sourceLabel: `Рекорд: ${title}`,
        recordId: record.id,
      });
      continue;
    }

    if (movement.valueKind === 'reps') {
      if (record.category !== 'strength') continue;
      const reps = parseRecordReps(record);
      if (reps <= 0) continue;
      candidates.push({
        movementId: movement.id,
        value: reps,
        date,
        source: 'personal_record',
        sourceLabel: `Рекорд: ${title}`,
        recordId: record.id,
      });
      continue;
    }

    if (movement.valueKind === 'weight' || !movement.valueKind) {
      if (record.category !== 'strength') continue;
      const value = parseRecordWeightResult(record);
      if (value <= 0) continue;
      candidates.push({
        movementId: movement.id,
        value,
        date,
        source: 'personal_record',
        sourceLabel: `Рекорд: ${title}`,
        recordId: record.id,
      });
    }
  }
  return candidates;
}

const MANUAL_1RM_KEYS: Array<{ lift: string; movementPattern: RegExp; keys: string[]; canonical: string }> = [
  {
    lift: 'bench',
    movementPattern: /bench/,
    keys: ['bench', 'жим лежа', 'жим штанги лежа', 'жим лёжа'],
    canonical: canonicalExerciseKey('жим лежа'),
  },
  {
    lift: 'squat',
    movementPattern: /squat/,
    keys: ['squat', 'присед', 'приседания', 'приседания со штангой'],
    canonical: canonicalExerciseKey('присед'),
  },
  {
    lift: 'deadlift',
    movementPattern: /deadlift/,
    keys: ['deadlift', 'становая', 'становая тяга'],
    canonical: canonicalExerciseKey('становая тяга'),
  },
  {
    lift: 'ohp',
    movementPattern: /press_standing/,
    keys: ['ohp', 'overhead', 'жим стоя', 'жим штанги стоя', 'армейский жим'],
    canonical: canonicalExerciseKey('жим стоя'),
  },
];

function collectManualOneRepMaxCandidates(
  movement: SportMovement,
  user: UserProfile | undefined,
  today: string,
): RankCandidate[] {
  const manual = user?.bodyProfile?.oneRepMaxKg;
  if (!manual || typeof manual !== 'object') return [];
  if (movement.valueKind !== 'weight') return [];
  if (/pause|multirep|equipped/.test(movement.id)) return [];
  const candidates: RankCandidate[] = [];
  for (const rule of MANUAL_1RM_KEYS) {
    if (!rule.movementPattern.test(movement.id)) continue;
    let value = 0;
    for (const [key, raw] of Object.entries(manual)) {
      const amount = numeric(raw);
      if (amount <= 0) continue;
      const keyNorm = norm(key);
      const matchesKey = rule.keys.some((name) => norm(name) === keyNorm);
      const matchesCanonical = canonicalExerciseKey(key) === rule.canonical;
      if (matchesKey || matchesCanonical) {
        value = Math.max(value, amount);
      }
    }
    if (value > 0) {
      candidates.push({
        movementId: movement.id,
        value: round1(value),
        date: today,
        source: 'manual_1rm',
        sourceLabel: `${SOURCE_LABELS.manual_1rm} (${rule.keys[0]})`,
      });
    }
  }
  return candidates;
}

function stepsCandidate(movement: SportMovement, user: UserProfile | undefined, today: string): RankCandidate[] {
  if (movement.id !== 'daily_steps' || !user) return [];
  const steps = (user.dailySteps || {}) as Record<string, number>;
  const todaySteps = numeric(steps[today]);
  if (todaySteps <= 0) return [];
  return [
    {
      movementId: movement.id,
      value: Math.round(todaySteps),
      date: today,
      source: 'steps',
      sourceLabel: SOURCE_LABELS.steps,
    },
  ];
}

function manualCandidate(movementId: string, manual: SportRankManualResult): RankCandidate {
  return {
    movementId,
    value: round1(numeric(manual.value)),
    date: manual.date,
    source: 'manual',
    sourceLabel: SOURCE_LABELS.manual,
    note: manual.note,
    manual,
    groupOptions: manual.groupId ? { groupId: manual.groupId } : undefined,
  };
}

function sortCandidates(candidates: RankCandidate[], movement: SportMovement): RankCandidate[] {
  const lower = isLowerBetter(movement);
  const priority: Record<RankResultSource, number> = {
    manual: 0,
    workout: 1,
    performance: 2,
    personal_record: 3,
    manual_1rm: 4,
    steps: 5,
  };
  return candidates.slice().sort((a, b) => {
    if (a.value !== b.value) return lower ? a.value - b.value : b.value - a.value;
    return priority[a.source] - priority[b.source];
  });
}

function autoCandidatesForMovement(
  movement: SportMovement,
  context: RankAutoContext,
  today: string,
): RankCandidate[] {
  const auto: RankCandidate[] = [];
  auto.push(...collectWorkoutCandidates(movement, context.workouts || []));
  auto.push(...collectPerformanceCandidates(movement, context.performanceEntries || []));
  auto.push(...collectPersonalRecordCandidates(movement, context.personalRecords || []));
  auto.push(...collectManualOneRepMaxCandidates(movement, context.user, today));
  auto.push(...stepsCandidate(movement, context.user, today));
  return auto.filter((candidate) => Number.isFinite(candidate.value) && candidate.value > 0);
}

export function collectRankSummaries(context: RankAutoContext): MovementRankSummary[] {
  const today = context.today || localDateKey(Date.now());
  const user = context.user;
  const manualMap = (user?.rankState?.manualResults || {}) as Record<string, SportRankManualResult>;
  const lookupBase: RankLookupOptions = {
    gender: user?.gender,
    age: user?.age,
    weightKg: numeric(user?.currentWeight) || undefined,
  };

  return SPORT_MOVEMENTS.map((movement): MovementRankSummary | null => {
    const manualRaw = manualMap[movement.id];
    const validManual = manualRaw && numeric(manualRaw.value) > 0 ? manualRaw : undefined;
    if (validManual && numeric(validManual.value) <= 0) return null;
    const allAuto = autoCandidatesForMovement(movement, context, today);
    const progressSources = allAuto.filter((item) => item.source !== 'steps');
    const bestProgress = progressSources.length > 0 ? sortCandidates(progressSources, movement)[0] : undefined;

    const sources: RankCandidate[] = [];
    if (validManual) sources.push(manualCandidate(movement.id, validManual));
    sources.push(...allAuto);
    if (sources.length === 0) return null;

    const sorted = sortCandidates(sources, movement);
    const best = sorted[0];
    const groupOptions: RankLookupOptions = {
      ...lookupBase,
      ...(best.groupOptions || {}),
      ...(validManual?.groupId ? { groupId: validManual.groupId } : {}),
    };
    const comparison = compareResultWithRanks(movement.id, numeric(user?.currentWeight) || 0, best.value, groupOptions);

    let needsProgressSync = false;
    if (validManual && !validManual.progressLinked) {
      const manualValue = numeric(validManual.value);
      needsProgressSync =
        manualValue > 0 &&
        (!bestProgress || isBetterResult(movement, manualValue, numeric(bestProgress.value)));
    }

    return {
      movement,
      best,
      sources: sorted,
      manual: validManual,
      comparison,
      needsProgressSync,
      progressBest: bestProgress,
    };
  }).filter((item): item is MovementRankSummary => Boolean(item));
}

/** Только ручные записи, которые пора предложить внести в прогресс. */
export function pendingManualProgressSync(
  context: RankAutoContext,
): MovementRankSummary[] {
  return collectRankSummaries(context).filter((summary) => summary.needsProgressSync);
}

export function normalizeRankState(raw: unknown): SportRankState {
  const value = raw && typeof raw === 'object' ? (raw as any) : {};
  const manualResults: Record<string, SportRankManualResult> = {};
  if (value.manualResults && typeof value.manualResults === 'object') {
    for (const [key, item] of Object.entries(value.manualResults as Record<string, any>)) {
      if (!item || typeof item !== 'object') continue;
      const movementId = String(item.movementId || key || '').trim();
      const valueNumber = numeric(item.value);
      if (!movementId || valueNumber <= 0) continue;
      if (!SPORT_MOVEMENTS.some((movement) => movement.id === movementId)) continue;
      const date = /^\d{4}-\d{2}-\d{2}/.test(String(item.date || ''))
        ? String(item.date).slice(0, 10)
        : localDateKey(Date.now());
      manualResults[movementId] = {
        movementId,
        value: round1(valueNumber),
        date,
        note: typeof item.note === 'string' ? item.note.slice(0, 200) : undefined,
        createdAt: typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : new Date().toISOString(),
        updatedAt: typeof item.updatedAt === 'string' && item.updatedAt ? item.updatedAt : undefined,
        progressLinked: Boolean(item.progressLinked),
        progressRef: typeof item.progressRef === 'string' ? item.progressRef : undefined,
        groupId: typeof item.groupId === 'string' ? item.groupId : undefined,
      };
    }
  }
  const goals: SportRankGoal[] = [];
  const usedGoalIds = new Set<string>();
  if (Array.isArray(value.goals)) {
    value.goals.forEach((goal: any, index: number) => {
      if (!goal || typeof goal !== 'object') return;
      const movementId = String(goal.movementId || '').trim();
      const targetValue = round1(numeric(goal.targetValue));
      if (!movementId || targetValue <= 0) return;
      const baseId = `goal_${movementId}`;
      let id = typeof goal.id === 'string' && goal.id.trim() ? goal.id.trim().slice(0, 120) : '';
      if (!id) id = usedGoalIds.has(baseId) ? `${baseId}_${index + 1}` : baseId;
      while (usedGoalIds.has(id)) id = `${id}_${index + 1}`;
      usedGoalIds.add(id);
      const startValue = numeric(goal.startValue) > 0 ? round1(numeric(goal.startValue)) : undefined;
      const startLevel =
        typeof goal.startLevel === 'string' && goal.startLevel.trim()
          ? (goal.startLevel.trim() as SportRankGoal['level'])
          : undefined;
      const groupId =
        typeof goal.groupId === 'string' && goal.groupId.trim() ? goal.groupId.trim() : undefined;
      const baseKey =
        typeof goal.baseKey === 'string' && goal.baseKey.trim()
          ? goal.baseKey.trim()
          : movementBaseKey(movementId);
      const mergedWithRaw = Array.isArray(goal.mergedWith)
        ? goal.mergedWith.map((item: unknown) => String(item || '').trim()).filter(Boolean)
        : [];
      const mergedWith: string[] | undefined = mergedWithRaw.length > 0 ? Array.from(new Set(mergedWithRaw)) : undefined;
      const comboId =
        typeof goal.comboId === 'string' && goal.comboId.trim() ? goal.comboId.trim() : undefined;
      goals.push({
        id,
        movementId,
        level: String(goal.level || 'cms') as SportRankGoal['level'],
        targetValue,
        targetDate: /^\d{4}-\d{2}-\d{2}/.test(String(goal.targetDate || ''))
          ? String(goal.targetDate).slice(0, 10)
          : undefined,
        createdAt: typeof goal.createdAt === 'string' && goal.createdAt ? goal.createdAt : new Date().toISOString(),
        status: goal.status === 'deferred' ? 'deferred' : 'active',
        ...(groupId ? { groupId } : {}),
        ...(startValue ? { startValue } : {}),
        ...(startLevel ? { startLevel } : {}),
        ...(baseKey ? { baseKey } : {}),
        ...(comboId ? { comboId } : {}),
        ...(mergedWith && mergedWith.length > 0 ? { mergedWith } : {}),
        plan: goal.plan && typeof goal.plan === 'object' ? goal.plan : undefined,
      });
    });
  }
  return { manualResults, goals };
}

/**
 * Миграция старых полей targetRank* в rankState.
 * Возвращает undefined, если мигрировать нечего.
 */
export function migrateLegacyRankState(user: UserProfile): SportRankState | undefined {
  const existing = user.rankState ? normalizeRankState(user.rankState) : undefined;
  const hasLegacy =
    Boolean(user.targetRankMovement || user.targetRankTitle || numeric(user.targetRankGoalValue) > 0);
  if (!hasLegacy) return existing;
  if (existing?.goals && existing.goals.length > 0) return existing;

  const movementId = user.targetRankMovement || '';
  const movement = SPORT_MOVEMENTS.find((item) => item.id === movementId);
  const targetValue = numeric(user.targetRankGoalValue);
  if (!movement || targetValue <= 0) return existing;

  // Определяем уровень цели по тексту старого заголовка или по ближайшему нормативу.
  const title = norm(user.targetRankTitle || '');
  let level = 'cms';
  const comparison = compareResultWithRanks(movement.id, numeric(user.currentWeight) || 0, targetValue, {
    gender: user.gender,
    age: user.age,
  });
  const matched = comparison?.allRanks.find(({ criteria }) => {
    const candidate = norm(`${criteria.title} ${criteria.shortTitle}`);
    return title && (candidate.includes(title) || title.includes(norm(criteria.shortTitle)));
  });
  if (matched) level = matched.criteria.level;
  else if (comparison?.nextRank) level = comparison.nextRank.level;

  return {
    manualResults: existing?.manualResults || {},
    goals: [
      ...(existing?.goals || []),
      {
        id: `goal_${movement.id}`,
        movementId: movement.id,
        level: level as any,
        targetValue,
        createdAt: new Date().toISOString(),
        status: 'active',
        baseKey: movementBaseKey(movement.id),
      },
    ],
  };
}

export interface RankProgressRecordInput {
  movementId: string;
  value: number;
  dateKey?: string;
  exerciseName?: string;
  note?: string;
}

const RUN_NAMES: Record<string, string> = {
  run_60m: 'Бег 60 м',
  run_100m: 'Бег 100 м',
  run_400m: 'Бег 400 м',
  run_1000m: 'Бег 1000 м',
  run_1500m: 'Бег 1500 м',
};

const SWIM_NAMES: Record<string, string> = {
  swim_50m: 'Плавание 50 м вольный стиль',
  swim_100m_freestyle: 'Плавание 100 м вольный стиль',
  swim_200m_freestyle: 'Плавание 200 м вольный стиль',
  swim_50m_backstroke: 'Плавание 50 м на спине',
  swim_50m_breaststroke: 'Плавание 50 м брасс',
  swim_100m_breaststroke: 'Плавание 100 м брасс',
  swim_50m_butterfly: 'Плавание 50 м баттерфляй',
};

/** Название упражнения для внесения ручного результата разряда в прогресс. */
export function exerciseNameForMovement(movement: SportMovement): string {
  if (RUN_NAMES[movement.id]) return RUN_NAMES[movement.id];
  if (SWIM_NAMES[movement.id]) return SWIM_NAMES[movement.id];
  if (/^wsf_pullups_multirep_/.test(movement.id)) return 'Подтягивания с весом';
  if (/^wsf_dips_multirep_/.test(movement.id)) return 'Отжимания на брусьях';
  if (/^run_\d+m$/.test(movement.id)) {
    const dist = movement.id.replace(/^run_|m$/g, '');
    return `Бег ${dist} м`;
  }
  const names: Record<string, string> = {
    wrpf_bench_press: 'Жим лёжа',
    fpr_bench_press: 'Жим лёжа',
    strongman_bench: 'Жим лёжа',
    strongman_bench_pause: 'Жим лёжа с паузой',
    strongman_bench_multirep: 'Жим лёжа',
    wrpf_squat: 'Присед со штангой',
    fpr_squat: 'Присед со штангой',
    strongman_squat: 'Присед со штангой',
    wrpf_deadlift: 'Становая тяга',
    fpr_deadlift: 'Становая тяга',
    strongman_deadlift: 'Становая тяга',
    strongman_press_standing: 'Жим стоя',
    wsf_pullups: 'Подтягивания с весом',
    bodyweight_pullups: 'Подтягивания',
    wsf_dips: 'Отжимания на брусьях',
    bodyweight_dips: 'Отжимания на брусьях',
    strongman_biceps_curl_classic: 'Подъём штанги на бицепс',
    strongman_biceps_curl_extreme: 'Подъём штанги на бицепс (экстремальный)',
    strongman_biceps_curl_multirep: 'Подъём штанги на бицепс',
    gto_stage: 'ГТО',
  };
  if (names[movement.id]) return names[movement.id];
  if (/single_ply|_equipped/.test(movement.id)) {
    const base = names[movement.id.replace(/_(single_ply|equipped)$/, '')];
    if (base) return base;
  }
  const base = movement.name.replace(/\([^)]*\)/g, '').replace(/·.*$/g, '').trim();
  return base || movement.name;
}

export interface RankProgressBuildOptions {
  bodyWeightKg?: number;
  today?: string;
}

export interface RankProgressBuildResult {
  kind: 'workout' | 'performance';
  workout?: WorkoutRecord;
  performance?: PerformanceEntry;
  exerciseName: string;
}

/**
 * Строит запись прогресса из ручного результата разряда.
 * Никаких новых чисел не придумывает: переносит ровно value пользователя.
 */
export function buildRankProgressRecord(
  movement: SportMovement,
  input: RankProgressRecordInput,
  options: RankProgressBuildOptions = {},
): RankProgressBuildResult | null {
  const value = round1(numeric(input.value));
  if (value <= 0) return null;
  const dateKey = input.dateKey || options.today || localDateKey(Date.now());
  const note = (input.note || '').trim() || `Внесено из разрядов: ${movement.name}`;
  const name = input.exerciseName || exerciseNameForMovement(movement);

  if (movement.performance && movement.valueKind === 'time') {
    const entry: PerformanceEntry = {
      id: `rank_${movement.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      variantId: '',
      variantName: name,
      kind: 'cardio',
      date: dateKey,
      timeSeconds: value,
      distanceM: movement.performance.distanceM,
      note,
      source: 'manual',
      createdAt: new Date().toISOString(),
    };
    return { kind: 'performance', performance: entry, exerciseName: name };
  }

  if (movement.valueKind === 'steps' || movement.id === 'daily_steps') return null;

  if (movement.valueKind === 'reps') {
    const added = movement.addedWeightKg || movement.implementWeightKg || 0;
    const info = bodyweightInfoFor(name);
    const record = buildManualWorkoutRecord({
      exerciseName: name,
      dateKey,
      weight: added,
      reps: Math.max(1, Math.round(value)),
      note,
      bodyWeightKg: options.bodyWeightKg,
      includeBodyweight: Boolean(info),
      supportsOneRepMax: info?.supportsOneRepMax !== false,
    });
    record.source = 'manual';
    return { kind: 'workout', workout: record, exerciseName: name };
  }

  // Силовые: значение — 1ПМ либо дополнительный вес (подтягивания/брусья).
  const addedWeightMovement = /доп\.?\s*вес/i.test(movement.resultLabel || '');
  if (addedWeightMovement) {
    const record = buildManualWorkoutRecord({
      exerciseName: name,
      dateKey,
      weight: value,
      reps: 1,
      note,
      includeBodyweight: false,
      supportsOneRepMax: true,
    });
    record.source = 'manual';
    return { kind: 'workout', workout: record, exerciseName: name };
  }

  const record = buildOneRepMaxWorkoutRecord({
    exerciseName: name,
    oneRepMaxKg: value,
    dateKey,
    bodyWeightKg: options.bodyWeightKg,
    note,
  });
  record.source = 'manual';
  return { kind: 'workout', workout: record, exerciseName: name };
}

export { SPORT_MOVEMENTS };
