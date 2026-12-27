export type SportCategory = 
  | 'powerlifting' 
  | 'streetlifting' 
  | 'bodybuilding' 
  | 'fitness' 
  | 'weightlifting' 
  | 'crossfit' 
  | 'athletics' 
  | 'swimming' 
  | 'basketball' 
  | 'football' 
  | 'tennis' 
  | 'combat' 
  | 'steps'
  | 'strongman'
  | 'gto';

export type SportFederation =
  | 'WRPF'
  | 'WSF'
  | 'ФПР / ЕВСК'
  | 'Минспорт / ЕВСК'
  | 'Общая форма / Фитнес'
  | 'World Aquatics'
  | 'ФСМ';

export type RankLevel = 
  | '3_junior' 
  | '2_junior' 
  | '1_junior' 
  | '3_adult' 
  | '2_adult' 
  | '1_adult' 
  | 'cms'    // КМС
  | 'ms'     // МС
  | 'msmk'   // МСМК
  | 'elite'; // Элита (для WSF и WRPF)

export interface SportRankCriteria {
  level: RankLevel;
  title: string;
  shortTitle: string;
  requiredValue: number;
  unit: string;
  description?: string;
}

export type RankValueKind = 'weight' | 'reps' | 'time' | 'distance' | 'steps';
export type RankGender = 'male' | 'female' | 'any';

/**
 * Группа нормативов: пол, возраст, весовая категория, экипировка, бассейн.
 * Для простых видов спорта одна группа без ограничений.
 */
export interface SportRankGroup {
  id: string;
  label: string;
  gender?: RankGender;
  ageMin?: number;
  ageMax?: number;
  weightLimitKg?: number;
  equipment?: string;
  poolM?: 25 | 50;
  /** Доп. вес для стритлифтинга (например, +10 кг). */
  addedWeightKg?: number;
  /** Фиксированный вес снаряда для многоповторных дисциплин. */
  implementWeightKg?: number;
  note?: string;
  ranks: SportRankCriteria[];
}

export interface SportMovementSource {
  /** Откуда взяты нормативы: федерация, таблица, редакция. */
  title: string;
  edition?: string;
  note?: string;
  /** true — пользователь присылал скрин/таблицу и сверил значения. */
  verified?: boolean;
}

export interface SportMovementPerformanceLink {
  activity?: ProgressCardioActivity;
  distanceM?: number;
  style?: string;
  poolM?: 25 | 50;
}

export interface SportMovement {
  id: string;
  name: string;
  category: SportCategory;
  federation?: SportFederation;
  unit: string;
  isLowerBetter?: boolean;
  /** Что измеряет результат: вес, повторения, время, дистанция, шаги. */
  valueKind?: RankValueKind;
  /** Короткая подпись результата: 1ПМ, доп. вес, время, повторения. */
  resultLabel?: string;
  /** Доп. вес снаряда для многоповторных нормативов (например, жим 50 кг на повторения). */
  implementWeightKg?: number;
  /** Фиксированный дополнительный вес (стритлифтинг: +10, +15, +20 кг). */
  addedWeightKg?: number;
  /** Норматив считается от веса тела / с учётом своего веса. */
  usesBodyWeight?: boolean;
  /** Новый формат: группы нормативов по полу/возрасту/весу/экипировке. */
  groups?: SportRankGroup[];
  /** Старый формат — поддерживается для совместимости. */
  weightCategories?: {
    weightLimitKg: number;
    label: string;
    ranks: SportRankCriteria[];
  }[];
  standardRanks?: SportRankCriteria[];
  source?: SportMovementSource;
  /** Названия упражнений/вариантов из приложения для автосбора результата. */
  aliases?: string[];
  /** Исключения: «Смит», гантели, блок и т.п. не должны давать зачёт. */
  excludeAliases?: string[];
  /** Связь с кардио/плаванием для автосбора. */
  performance?: SportMovementPerformanceLink;
  /** Пояснение, почему вид не основной (например, справочный). */
  note?: string;
}

export interface AiMemoryEntry {
  key: string;
  value: string;
  label?: string;
  updatedAt: string;
  source?: 'user' | 'ai' | 'profile';
}

export interface SportRankManualResult {
  movementId: string;
  value: number;
  /** Локальная дата результата YYYY-MM-DD. */
  date: string;
  note?: string;
  createdAt: string;
  updatedAt?: string;
  /** Уже внесено в прогресс (чтобы не спрашивать повторно). */
  progressLinked?: boolean;
  progressRef?: string;
  groupId?: string;
}

export interface RankPlanExercise {
  name: string;
  sets?: number;
  reps?: string;
  percent?: number;
  note?: string;
}

export interface RankPlanDay {
  day: string;
  focus?: string;
  exercises: RankPlanExercise[];
}

export interface RankPlanWeek {
  week: number;
  label?: string;
  days: RankPlanDay[];
  note?: string;
}

export interface RankPlanTemplate {
  title: string;
  scheduledDay?: string;
  restBetweenExercisesMinutes?: number;
  exercises: Array<{
    name: string;
    sets: number;
    reps: number;
    targetWeight?: number;
    restMinutes?: number;
    notes?: string;
  }>;
}

export interface RankPlanRevision {
  at: string;
  comment: string;
  summary?: string;
  provider?: string;
}

export interface RankGoalPlan {
  id: string;
  createdAt: string;
  provider?: string;
  summary: string;
  feasibility?: string;
  weeklySchedule?: string[];
  weeks?: RankPlanWeek[];
  templates?: RankPlanTemplate[];
  nutrition?: string[];
  sleep?: string[];
  supplements?: string[];
  milestones?: Array<{ week?: number; target: string }>;
  warnings?: string[];
  answers?: Record<string, string>;
  /** Доступный шаг весов (кг), к которому округлены ориентиры и веса плана. */
  weightStepKg?: number;
  /** История правок плана по комментариям пользователя. */
  revisions?: RankPlanRevision[];
}

export type SportRankGoalStatus = 'active' | 'deferred';

export interface SportRankGoal {
  /** Уникальный идентификатор цели (один вариант упражнения — одна цель). */
  id?: string;
  movementId: string;
  /** Группа нормативов / весовая категория, выбранная для цели. */
  groupId?: string;
  /** Стартовая отметка в числовом эквиваленте. */
  startValue?: number;
  /** Разряд, выбранный как стартовая отметка. */
  startLevel?: RankLevel;
  level: RankLevel;
  targetValue: number;
  /** Ориентир по сроку YYYY-MM-DD. */
  targetDate?: string;
  createdAt: string;
  /** Активна ли цель или отложена. */
  status?: SportRankGoalStatus;
  /** База упражнения для поиска пересечений между вариантами. */
  baseKey?: string;
  /** Совмещённые цели: один план на несколько целей. */
  mergedWith?: string[];
  /** Общий идентификатор совмещённого плана. */
  comboId?: string;
  plan?: RankGoalPlan;
}

export interface SportRankState {
  manualResults?: Record<string, SportRankManualResult>;
  goals?: SportRankGoal[];
}

export type InBodyRecordSource = 'ai' | 'manual';

/** Структурированный разбор замера: сравнение, темп и план действий. */
export interface InBodyCoachReview {
  summary: string;
  comparison?: string;
  pace?: string;
  goalFit?: string;
  explanations: string[];
  actions: string[];
  generatedAt: string;
  provider?: string;
}

export interface InBodyRecord {
  id: string;
  date: string; // '2026-09-10'
  weightKg: number;
  skeletalMuscleMassKg: number; // SMM
  bodyFatMassKg: number;        // Масса жира
  bodyFatPercent: number;       // PBF (% жира)
  totalBodyWaterL?: number;     // TBW (вода)
  proteinKg?: number;           // Протеин / белок
  mineralsKg?: number;          // Минералы
  visceralFatLevel?: number;    // Уровень висцерального жира (1-20)
  bmrKcal?: number;             // Базальный метаболизм (ккал)
  inBodyScore?: number;         // Оценка InBody / 100
  scanImageUrl?: string;
  coachNotes?: string;
  /** Откуда замер: распознан ИИ или введён вручную. */
  source?: InBodyRecordSource;
  /** Разбор с историей, целью и режимом тренировок/питания. */
  coachReview?: InBodyCoachReview;
}

/** Своя метрика тела: название, единица и значения по датам. */
export interface BodyCustomMetricPoint {
  id: string;
  /** Локальная дата YYYY-MM-DD. */
  date: string;
  value: number;
  note?: string;
  createdAt: string;
}

export interface BodyCustomMetric {
  id: string;
  name: string;
  unit: string;
  /** Для показателей, где меньшее значение лучше (например, процент жира). */
  isLowerBetter?: boolean;
  values: BodyCustomMetricPoint[];
  createdAt: string;
}

/** Один замер тела. Все обхваты — в сантиметрах, вес — в килограммах. */export interface BodyMeasurementEntry {
  id: string;
  /** Локальная дата YYYY-MM-DD. */
  date: string;
  weightKg?: number;
  neckCm?: number;
  shouldersCm?: number;
  chestCm?: number;
  waistCm?: number;
  hipsCm?: number;
  /** Длина корпуса от плеча до таза — помогает не растягивать торс. */
  torsoLengthCm?: number;
  /** Длина руки от плеча до запястья. */
  armLengthLCm?: number;
  armLengthRCm?: number;
  /** Длина ноги от таза до лодыжки. */
  legLengthLCm?: number;
  legLengthRCm?: number;
  bicepLCm?: number;
  bicepRCm?: number;
  forearmLCm?: number;
  forearmRCm?: number;
  wristLCm?: number;
  wristRCm?: number;
  thighLCm?: number;
  thighRCm?: number;
  calfLCm?: number;
  calfRCm?: number;
  ankleLCm?: number;
  ankleRCm?: number;
  notes?: string;
  createdAt: string;
}

/**
 * Замеры и InBody хранятся внутри профиля: так они
 * синхронизируются вместе с остальными данными пользователя.
 */
export interface BodyProfile {
  heightCm?: number;
  sex?: 'male' | 'female';
  /** Фото лица: data URL после кадрирования или ссылка из Telegram. */
  avatarUrl?: string;
  measurements: BodyMeasurementEntry[];
  /** Пользовательские метрики: обхваты, анализы, любые свои показатели. */
  customMetrics?: BodyCustomMetric[];
  /** Ручная поправка 1ПМ по id упражнения, кг. */
  oneRepMaxKg?: Record<string, number>;
}

export type DisciplineHabitId = 'workout' | 'sleep' | 'nutrition' | 'steps' | 'marathon' | 'cycle' | 'lab';

export type DisciplinePenaltyCategory =
  | 'cardio'
  | 'steps'
  | 'financial'
  | 'diet'
  | 'sleep'
  | 'social'
  | 'skill';

export interface DisciplineSettings {
  enabled: Record<DisciplineHabitId, boolean>;
  weights: Record<DisciplineHabitId, number>;
  penaltyMode: 'confirm' | 'auto';
  confirmationHours: number;
  difficulty: 'soft' | 'normal' | 'hard';
  financialMin: number;
  financialMax: number;
  allowedCategories: Record<DisciplinePenaltyCategory, boolean>;
  notifyPenalties: boolean;
}

export interface DisciplineContract {
  text: string;
  friendName: string;
  acceptedAt: string;
  friendAcceptedAt?: string;
  status: 'draft' | 'active';
}

/** Договор дисциплины, подтверждённый другом через сервер. */
export interface DisciplineContractInfo {
  id: string;
  inviteCode: string;
  inviteLink: string;
  status: 'pending' | 'active' | 'declined' | 'cancelled';
  mySide: 'owner' | 'friend';
  isOwner: boolean;
  canAccept: boolean;
  canDecline: boolean;
  ownerName: string;
  friendName: string;
  text: string;
  ownerAcceptedAt?: string;
  friendAcceptedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DisciplineCustomPenalty {
  id: string;
  label: string;
  task: string;
  category: DisciplinePenaltyCategory;
  points: number;
}

export interface DisciplineEvent {  id: string;
  date: string;
  habit?: DisciplineHabitId;
  type: 'start' | 'complete' | 'miss' | 'penalty-restored' | 'penalty-missed' | 'closed-day';
  points: number;
  note: string;
}

export interface UserProfile {
  id: string;
  name: string;
  telegramUsername: string;
  currentWeight: number;
  targetWeight: number;
  weightGoalType: 'lose' | 'gain' | 'maintain' | 'recomp';
  stepGoalEnabled?: boolean;
  dailyStepGoal: number;
  /** Шаги по дням: локальная дата YYYY-MM-DD -> количество. Синхронизируется. */
  dailySteps?: Record<string, number>;
  /** Часовой пояс устройства: IANA-имя и смещение от UTC в минутах. */
  timeZone?: string;
  utcOffsetMinutes?: number;
  /** Напоминания в Telegram. По умолчанию включены; false — бот не пишет первым. */
  notificationsEnabled?: boolean;
  disciplineScore: number; // 0 to 100
  streakDays: number;
  longestStreak: number;
  disciplineSettings?: DisciplineSettings;
  disciplineEvents?: DisciplineEvent[];
  /** Первое выполненное задание по плану — с этого момента дисциплина активна. */
  disciplineStartedAt?: string;
  /** Последний день, который пользователь закрыл в чек-ине. */
  disciplineLastClosedDate?: string;
  /** До этой даты (включительно) дисциплина не поднимается до 100 — удержание после долгов. */
  disciplineHoldUntil?: string;
  /** Двусторонний договор дисциплины: текст и подписи обеих сторон. */
  disciplineContract?: DisciplineContract;
  /** Личная библиотека штрафов пользователя. */
  disciplineCustomPenalties?: DisciplineCustomPenalty[];
  /** Дата последнего внесения данных через бота — защита от накрутки серии. */
  lastBotLogDate?: string;
  selectedDisciplines: string[];
  inBodyRecords?: InBodyRecord[];
  targetRankTitle?: string;
  targetRankMovement?: string;
  targetRankGoalValue?: number;
  /** Разряды: ручные результаты, цели и планы ИИ. */
  rankState?: SportRankState;
  /** Факты, которые пользователь уже сообщил ИИ: не спрашивать повторно. */
  aiMemory?: AiMemoryEntry[];
  avatarUrl?: string;
  /** Замеры, пропорции и фото профиля. */
  bodyProfile?: BodyProfile;
  heightCm?: number;
  age?: number;
  gender?: 'male' | 'female';
  activityLevel?: 'sedentary' | 'moderate' | 'active' | 'very_active';
  customCalorieTarget?: number;
  customProteinTarget?: number;
  customFatTarget?: number;
  customCarbsTarget?: number;
  customFiberTarget?: number;
  customWaterTarget?: number;
  /** Структурированные добавки для расчёта микронутриентов и проверки UL. */
  micronutrientSupplements?: SupplementNutrientEntry[];
  stepBank?: number;
  ratingScore?: number;
  respectPoints?: number;
  athleteRankTitle?: string;
  // Personal AI Coach Instructions & Physical Constraints
  aiPersonalPrompt?: string;
  injuriesAndLimitations?: string;
  activeSupplements?: string;
  trainingStylePreference?: string;
  dailyReadiness?: DailyReadiness;
  /** 'basic' — только четыре базовые вкладки, 'advanced' — плюс включённые разделы. */
  uiMode?: 'basic' | 'advanced';
  /** Какие дополнительные разделы включены в расширенном режиме. */
  enabledFeatures?: Partial<Record<'marathons' | 'battles' | 'discipline' | 'ranks' | 'lab' | 'periodization', boolean>>;
}

/** Какие провайдеры ИИ реально настроены на сервере. */
export interface AiProvidersInfo {
  groq: boolean;
  gemini: boolean;
  deepseek?: boolean;
  groqModel?: string;
  geminiModel?: string;
  deepseekModel?: string;
}

export interface DailyReadiness {
  date: string; // YYYY-MM-DD
  sleepHours: number;
  sleepQuality: number; // 1-10
  sorenessScore?: number; // 1-10 (1 = fresh, 10 = extreme DOMS/pain)
  muscleSoreness?: number;
  sorenessLocation?: string;
  stressScore?: number; // 1-10
  stressLevel?: number;
  energyLevel?: number;
  painAreas?: string[];
  readinessScore?: number; // 0-100%
  overallReadinessScore?: number;
  autoAdjustRecommendation?: string; // e.g. "Снизь рабочий вес на 5-10%"
  rpeAdjustmentRecommendation?: string;
  notes?: string;
}

export interface CompletedSet {
  id: string;
  setNumber: number;
  weight: number;
  reps: number;
  rpe?: number;
  timestamp: string;
  actualRestSeconds?: number;
  calculated1RM: number;
  normalizedRepsAt100kg: number;
  /** Ключевой подход: по умолчанию первый рабочий. В матрицу попадают все. */
  isKey?: boolean;
}

export interface ExerciseLog {
  exerciseId: string;
  name: string;
  sets: CompletedSet[];
  notes?: string;
  best1RM?: number;
  /** Ссылка на реестр вариантов прогресса. */
  variantId?: string;
  /** Зафиксированный в записи вес тела для упражнений со своим весом. */
  bodyWeightKg?: number;
}

export interface ExerciseComparison {
  exerciseName: string;
  previousWeight: number;
  previousSetsReps: number[];
  currentWeight: number;
  currentSetsReps: number[];
  summaryVerdict: string;
}

export interface WorkoutRecord {
  id: string;
  planId?: string;
  title: string;
  date?: string;
  startedAt: string; // ISO string
  completedAt?: string; // ISO string
  durationMinutes: number;
  exercises: ExerciseLog[];
  totalTonnageKg: number;
  status: 'in_progress' | 'completed' | 'abandoned';
  comparisons?: ExerciseComparison[];
  /** Откуда запись: живая тренировка, ручной ввод, рекорд профиля или ИИ. */
  source?: 'live' | 'manual' | 'record' | 'profile_record' | 'full_manual' | 'ai' | 'plan' | 'performance';
  notes?: string;
  templateId?: string;
  /** Проекция записи комплекса/кардио в общую историю тренировок. */
  performanceEntryId?: string;
  performanceKind?: 'cardio' | 'complex';
  /** Тренировка, для которой создана запись «вся тренировка» в прогрессе. */
  linkedPerformanceEntryId?: string;
}

/** Виды вариантов в реестре прогресса. */
export type ProgressVariantKind = 'strength' | 'bodyweight' | 'cardio' | 'complex';

export type ProgressCardioActivity =
  | 'running'
  | 'walking'
  | 'cycling'
  | 'swimming'
  | 'rowing'
  | 'other';

/**
 * Вариант прогресса — стабильная сущность вместо свободного текста.
 * Переименование меняет только имя, история остаётся привязанной к id.
 */
export interface ProgressVariant {
  id: string;
  name: string;
  kind: ProgressVariantKind;
  aliases: string[];
  activity?: ProgressCardioActivity;
  /** Для бега — мин/км, для плавания — мин/100 м. */
  paceUnit?: 'min_km' | 'min_100m';
  /** Для кардио/комплексов, где меньшее значение лучше (время, темп). */
  isLowerBetter?: boolean;
  isCustom?: boolean;
  /** Структура комплекса: состав и формат без значений повторов/веса/времени. */
  signature?: string;
  /** Человекочитаемый формат для суффикса названия. */
  formatNote?: string;
  createdAt: string;
  updatedAt?: string;
}

/** Дополнительные данные при создании варианта прогресса. */
export interface ProgressVariantOptions {
  signature?: string;
  formatNote?: string;
}

/** Вид упражнения внутри комплекса. */
export type ComplexComponentKind = 'strength' | 'bodyweight' | 'cardio';

/**
 * Один блок комплекса. Силовое и своё тело можно задать подходами и
 * повторами или общим количеством; кардио — дистанцией и временем.
 */
export interface ComplexComponent {
  id: string;
  kind: ComplexComponentKind;
  name: string;
  sets?: number;
  reps?: number;
  /** Общее количество повторений, если подходы не указаны. */
  totalReps?: number;
  /** Вес снаряда для силового блока. */
  weightKg?: number;
  /** Доп. отягощение для упражнения со своим весом. */
  addedWeightKg?: number;
  distanceM?: number;
  timeSeconds?: number;
  note?: string;
}

/**
 * Отдельная запись кардио или комплекса. Силовые живут в WorkoutRecord,
 * чтобы не дублировать подходы и тоннаж.
 */
export interface PerformanceEntry {
  id: string;
  variantId: string;
  variantName: string;
  kind: 'cardio' | 'complex';
  /** Локальная дата YYYY-MM-DD. */
  date: string;
  timeSeconds?: number;
  distanceM?: number;
  paceSecPerKm?: number;
  rounds?: number;
  /** Состав комплекса: силовые, свои вес и кардио-блоки. */
  components?: ComplexComponent[];
  note?: string;
  source: 'manual' | 'record';
  linkedRecordId?: string;
  /** Тренировка, из которой создана запись «вся тренировка». */
  linkedWorkoutId?: string;
  createdAt: string;
}

/** Куда открыть «Динамику» из профиля или «Лучших результатов». */
export interface ProgressOpenTarget {
  nonce: number;
  variantId?: string;
  variantName?: string;
  kind?: ProgressVariantKind;
  /** Ключ метрики тела: body.weight, measure.waistCm, custom.<id>. */
  bodyMetricKey?: string;
  recordId?: string;
  /** Что открыть после сохранения объёмной тренировки. */
  strengthMetric?: 'one_rep_max' | 'max_weight' | 'reps' | 'tonnage';
  repsMode?: 'total' | 'best_set';
  performanceMetric?: string;
}

export interface PlannedExercise {
  id: string;
  name: string;
  targetSets: number;
  targetReps: number;
  targetWeight: number;
  restMinutes: number; // отдых между подходами в минутах
  restBetweenExercisesMinutes?: number; // отдых перед следующим упражнением в минутах
  category?: SportCategory;
  muscleGroup?: string;
  notes?: string;
}

export interface WorkoutPlan {
  id: string;
  title: string;
  scheduledDay: string;
  scheduledTime?: string;
  estimatedDurationMinutes?: number;
  exercises: PlannedExercise[];
  status?: 'scheduled' | 'in_progress' | 'completed' | 'missed' | 'rescheduled';
  rescheduleDate?: string;
  penaltyApplied?: boolean;
  restBetweenExercisesMinutes?: number;
  isCustomTemplate?: boolean;
  createdAt?: string;
  /** Откуда шаблон попал в библиотеку: код общего шаблона и автор. */
  sourceCode?: string;
  sourceAuthor?: string;
}

export interface DisciplinePenalty {
  id: string;
  date: string;
  workoutDate?: string;
  reason: string;
  penaltyTask: string;
  pointsDeducted: number;
  /** Сколько очков вернётся после выполнения. */
  restorePoints?: number;
  /** За какую привычку назначен штраф. */
  habit?: DisciplineHabitId;
  category?: DisciplinePenaltyCategory;
  severity?: number;
  /** Срок подтверждения/выполнения. */
  expiresAt?: string;
  status: 'pending' | 'completed' | 'rescheduled' | 'expired';
  completedAt?: string;
}

export interface DisciplineMarathon {
  id: string;
  type: 'steps' | 'workout_streak' | 'exercise_focus' | 'custom';
  title: string;
  targetDays: number;
  currentDay: number;
  dailyGoalValue: number;
  unit: string;
  penaltyTask: string;
  startDate: string;
  endDate: string;
  completedDates: string[];
  missedDates: string[];
  status: 'active' | 'completed' | 'failed';
}

export interface FriendBattle {
  id: string;
  friendName: string;
  friendTelegram: string;
  avatarBg: string;
  challengeType: 'steps' | 'bench_press' | 'pullups' | 'discipline_streak' | 'custom_wager' | 'exercise_progress_percent' | 'workout_frequency';
  title: string;
  duration: string;
  startDate: string;
  endDate: string;
  userProgress: number;
  friendProgress: number;
  targetGoal: number;
  unit: string;
  wagerTerms: {
    condition: string;
    penaltyLoser: string;
    rewardWinner: string;
  };
  status: 'active' | 'user_won' | 'friend_won' | 'pending_friend';
  /** Поля, которые добавляет сервер: заруба общая для двух участников. */
  inviteCode?: string;
  inviteLink?: string;
  mySide?: 'creator' | 'opponent';
  createdAt?: string;
  updatedAt?: string;
}

export interface FriendBet {
  id: string;
  friendId: string;
  friendName: string;
  friendTelegram: string;
  betType: 'self_challenge' | 'friend_challenge';
  title: string;
  condition: string;
  durationDays: number;
  startDate: string;
  endDate: string;
  penaltyType: 'friend_money' | 'charity' | 'physical' | 'habit';
  penaltyText: string;
  rewardRespectPoints: number;
  status: 'active' | 'won' | 'lost' | 'pending_friend';
  progressPercent: number;
  createdAt: string;
}

export interface FriendUser {
  id: string;
  name: string;
  username: string;
  avatarBg: string;
  ratingScore: number;
  respectPoints: number;
  rankTitle: string;
  status: 'online' | 'offline';
  bestRecord?: string;
}

export interface MarathonDayLog {
  dayNumber: number;
  date: string;
  value: number;
  target: number;
  isHit: boolean;
  bankedAmount?: number;
  note?: string;
}

export interface GoalMarathon {
  id: string;
  category: 'steps' | 'strength' | 'cardio' | 'weight_loss' | 'custom';
  title: string;
  targetMetricName: string;
  targetGoalValue: number;
  unit: string;
  frequency: 'daily' | 'every_workout' | '3_times_week' | '4_times_week';
  durationDays: number;
  currentDay: number;
  startDate: string;
  endDate: string;
  status: 'active' | 'completed' | 'abandoned';
  bankedSurplus: number;
  rewardRating: number;
  rewardRespect: number;
  rewardBadgeTitle: string;
  rewardRankBonus?: string;
  dailyLogs: MarathonDayLog[];
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  timestamp: string;
  parsedSet?: {
    exercise: string;
    weight: number;
    reps: number;
    rpe?: number;
  };
  inBodyRecord?: InBodyRecord;
  imageUrl?: string;
  advice?: string;
  recommendedRestSeconds?: number;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  category: 'discipline' | 'strength' | 'steps' | 'battles' | 'nutrition';
  unlocked: boolean;
  unlockedDate?: string;
  progress: number;
  maxProgress: number;
}

// Nutrition & Calorie Tracking Models
export interface FoodItem {
  id: string;
  name: string;
  category: 'meat' | 'fish' | 'dairy' | 'grains' | 'fruits' | 'vegetables' | 'oils_nuts' | 'custom';
  caloriesPer100g: number;
  proteinPer100g: number;
  fatPer100g: number;
  carbsPer100g: number;
  fiberPer100g: number; // Клетчатка (г)
  userAdded?: boolean;
  timesLogged?: number;
  /** Привычная порция сохранённого блюда — подставляется в дневник и в чат. */
  defaultGrams?: number;
}

/** Ключи микронутриентов, которые считает детерминированный движок. */
export type MicronutrientKey =
  | 'vitaminA'
  | 'vitaminC'
  | 'vitaminD'
  | 'vitaminE'
  | 'vitaminK'
  | 'thiamin'
  | 'riboflavin'
  | 'niacin'
  | 'vitaminB6'
  | 'folate'
  | 'vitaminB12'
  | 'calcium'
  | 'iron'
  | 'magnesium'
  | 'zinc'
  | 'potassium'
  | 'sodium'
  | 'copper'
  | 'manganese'
  | 'selenium'
  | 'omega3'
  | 'omega3EpaDha';

/**
 * Добавка в структурированном виде: один нутриент и суточная доза.
 * Так её можно сложить с едой и проверить верхний предел (UL),
 * не пытаясь угадать состав по свободному тексту.
 */
export interface SupplementNutrientEntry {
  id: string;
  nutrient: MicronutrientKey;
  /** Доза за день приёма в единицах нутриента из справочника (мг, мкг). */
  amount: number;
  label?: string;
  /** Сколько дней в неделю принимается добавка. По умолчанию 7. */
  daysPerWeek?: number;
}

/** Один ингредиент составного приёма пищи. */
export interface MealComponent {
  name: string;
  grams: number;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
  foodId?: string;
}

export interface LoggedMealItem {
  id: string;
  foodId?: string;
  name: string;
  grams: number;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  timestamp: string;
  /**
   * Состав приёма пищи, если он собран из нескольких продуктов.
   * В дневнике это одна строка с общим КБЖУ, а здесь — расшифровка.
   */
  components?: MealComponent[];
}

export interface DailyNutritionRecord {
  date: string; // 'YYYY-MM-DD'
  meals: LoggedMealItem[];
  morningWeightKg?: number;
  totalCalories: number;
  totalProtein: number;
  totalFat: number;
  totalCarbs: number;
  totalFiber: number;
  /** Выпито напитков за день, мл. Считаются все безалкогольные напитки. */
  waterMl?: number;
  targetCalories: number;
  targetProtein: number;
  targetFat: number;
  targetCarbs: number;
  targetFiber: number;
  /** Цель по напиткам на день, мл. */
  targetWaterMl?: number;
  status: 'open' | 'closed';
  coachVerdict?: string;
  closedAt?: string;
}

// Sleep and Recovery Tracking Models
export interface SleepRecord {
  id: string;
  date: string; // 'YYYY-MM-DD' (день подъема)
  bedtime: string; // '23:30'
  wakeTime: string; // '07:30'
  durationHours: number;
  qualityScore: number; // 1 to 10
  feeling: 'exhausted' | 'normal' | 'rested' | 'peak';
  notes?: string;
}

/** Откуда взялись БЖУ блюда в текстовом вводе «Режима». */
export type DailyTextMealSource = 'saved' | 'base' | 'estimated';

/** Одно блюдо/продукт, распознанное из текста в «Режиме». */
export interface DailyTextMealDraft {
  name: string;
  grams: number;
  mealType: LoggedMealItem['mealType'];
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
  foodId?: string;
  source: DailyTextMealSource;
  /** Новый продукт: после применения сохранить в личную базу. */
  saveToBase?: boolean;
}

export interface DailyTextSleepDraft {
  hours: number;
  quality: number;
  bedtime: string;
  wakeTime: string;
  notes?: string;
}

/** Черновик текстового ввода: еда, сон, вода, шаги и вес за день. */
export interface DailyTextDraft {
  date: string;
  meals: DailyTextMealDraft[];
  sleep?: DailyTextSleepDraft;
  waterLiters?: number;
  steps?: number;
  weightKg?: number;
  notes?: string;
}

// Personal Records (личные рекорды и комплексы)
export interface RecordHistoryItem {
  id: string;
  date: string;
  value: string; // e.g. "115 кг × 3", "24:10 мин", "100 отжиманий"
  numericValue?: number;
  notes?: string;
}

export type PersonalRecordMetric =
  | 'weight_for_reps'
  | 'reps_at_weight'
  | 'one_rep_max'
  | 'tonnage'
  | 'time'
  | 'distance'
  | 'pace'
  | 'rounds'
  | 'complex_time'
  | 'best_value';

export interface PersonalRecord {
  id: string;
  title: string; // "Жим штанги лежа", "Забег 5 км", "Комплекс: 100 отжиманий + 50 подтягиваний"
  category: 'strength' | 'cardio' | 'complex' | 'other';
  currentBest: string; // "120 кг × 3"
  unit?: string;
  /** Числовая оценка лучшего результата (расчётный максимум или повторы). */
  numericValue?: number;
  history: RecordHistoryItem[];
  /** Что именно измеряет рекорд: вес на N, повторы на X, 1ПМ, тоннаж, время и т.д. */
  metric?: PersonalRecordMetric;
  /** Связь с реестром вариантов прогресса. */
  variantId?: string;
  /** Целевые повторения для веса на N и целевой вес для повторов на X. */
  targetReps?: number;
  targetWeightKg?: number;
  /** Дата установления текущего рекорда: YYYY-MM-DD. */
  recordDate?: string;
  /** Автоматически обновлять из новых тренировок. */
  autoUpdate?: boolean;
  /** Меньше — лучше (время, темп). */
  isLowerBetter?: boolean;
  /** Записи прогресса, из которых собран рекорд: защита от дублей. */
  linkedEntryIds?: string[];
  isPublic?: boolean;
  authorName?: string;
  authorUsername?: string;
  likesCount?: number;
  clonedCount?: number;
  createdAt: string;
  updatedAt: string;
}

// Public Community Posts (Лента атлетов / Публикация рекордов и тренировок)
export interface CommunityPost {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar?: string;
  type: 'record' | 'workout_plan' | 'complex';
  title: string;
  description: string;
  details: {
    recordValue?: string;
    workoutPlan?: WorkoutPlan;
    exercisesSummary?: string[];
  };
  likes: number;
  hasLiked?: boolean;
  clones: number;
  createdAt: string;
}

// 🔬 ЛАБОРАТОРИЯ ЭКСПЕРИМЕНТОВ (Research Lab & N=1 Self-Studies)
export type ExperimentStatus = 'draft' | 'active' | 'paused' | 'completed' | 'archived';
export type ExperimentDesign = 'continuous' | 'ab' | 'aba';
export type ExperimentMetricValueType = 'number' | 'scale' | 'boolean';

/**
 * Откуда берётся значение метрики.
 * `manual` — пользователь вводит вручную; `app` — из реальных данных
 * приложения (сон, питание, тренировки, тело, кардио/комплексы).
 */
export interface ExperimentMetricSource {
  kind: 'manual' | 'app';
  /** id источника из каталога лаборатории, например `sleep.duration`. */
  sourceId?: string;
  /** Упражнение для источников `exercise.*`. */
  exercise?: string;
  /** Вариант прогресса для `performance.*`. */
  variantId?: string;
  performanceMetric?: string;
  /** Ключ метрики тела для `body.metric`, например `body.weight`. */
  bodyKey?: string;
  /** Своя метрика тела (id) — для `body.custom`. */
  customMetricId?: string;
  /** Своя метрика лаборатории (id) — для `custom.metric`. */
  labMetricId?: string;
}

export interface ExperimentMetric {
  id?: string;
  name: string;
  unit: string;
  /** Категория показателя (supplement, sleep, recovery, performance…). */
  type: string;
  valueType?: ExperimentMetricValueType;
  targetValue?: number | string;
  /** Цель на кг веса тела (например, белок 1,6 г/кг). Пересчитывается в граммы по последнему весу. */
  targetPerKg?: number;
  baselineValue?: number | string;
  source?: ExperimentMetricSource;
  /** Обязателен ли фактор для ежедневного замера. */
  required?: boolean;
  /** Для показателя, где меньше — лучше (время, темп, боль). */
  lowerBetter?: boolean;
}

export type ExperimentReminderSchedule = 'daily' | 'weekdays' | 'interval';

export interface ExperimentReminderSettings {
  enabled: boolean;
  time?: string;
  /** Расписание напоминаний: каждый день, по дням недели или раз в N дней. */
  schedule?: ExperimentReminderSchedule;
  /** Дни недели 1–7 (пн–вс) для schedule=weekdays. */
  weekdays?: number[];
  /** Интервал в днях для schedule=interval. */
  intervalDays?: number;
}

export interface ExperimentProtocolChange {
  date: string;
  note: string;
  /** Существенное изменение протокола (дизайн, результат, сроки, факторы). */
  significant?: boolean;
}

export interface ExperimentDailyLog {
  date: string; // 'YYYY-MM-DD'
  independentValues: Record<string, number | boolean | string>; // metric id/name -> value
  dependentValue?: number | boolean | string;
  /** Дополнительные результаты исследования: id/название метрики -> значение. */
  outcomeValues?: Record<string, number | boolean | string>;
  notes?: string;
  loggedAt?: string;
  /** Происхождение значений по ключу метрики (id метрики). */
  sources?: Record<string, 'app' | 'manual' | 'ai'>;
  /** Исказители дня (id из справочника): помечают день, но не исключают его из статистики. */
  confounders?: string[];
}

export interface ExperimentPhase {
  id: string;
  label: string;
  role: 'baseline' | 'intervention' | 'withdrawal';
  startDate: string;
  endDate: string;
}

export interface ExperimentAiConclusion {
  id?: string;
  summary: string;
  verdict?: 'supports' | 'against' | 'unclear' | 'insufficient';
  correlationDetected?: boolean;
  effectPercent?: number | null;
  statsText: string;
  recommendations?: string;
  provider: string;
  calculatedAt: string;
  dataVersion?: string;
  /** Снимок детерминированной статистики на момент разбора. */
  stats?: any;
  warnings?: string[];
  /** Разбор одной попытки или сравнительный разбор серии попыток. */
  kind?: 'experiment' | 'series';
}

/** Решение пользователя по пересечению исследований (сохраняется, чтобы не спрашивать снова). */
export interface ExperimentConflictDecision {
  option: 'proceed' | 'alternate';
  date: string; // 'YYYY-MM-DD'
  /** Слепок сроков и состава пересечения: при их изменении предупреждение возвращается. */
  fingerprint: string;
}

export interface Experiment {
  id: string;
  title: string;
  hypothesis: string; // e.g. "Если спать 8+ часов и пить 3л воды, жим вырастет на 5% за 2 недели"
  startDate: string; // 'YYYY-MM-DD'
  endDate: string; // 'YYYY-MM-DD'
  durationDays: number;
  /** Дизайн: непрерывное наблюдение, A-B или A-B-A. */
  design?: ExperimentDesign;
  /** Длина базового периода (дней) для сравнения. */
  baselineDays?: number;
  /** Явные фазы (если не заданы — считаются из дизайна и дат). */
  phases?: ExperimentPhase[];
  expectedEffect?: string;
  tags?: string[];
  notes?: string;
  reminders?: ExperimentReminderSettings;
  dependentMetric: ExperimentMetric; // e.g. "Жим лежа (1ПМ)", "Подтягивания"
  /** Дополнительные результаты (например, другие упражнения и показатели InBody). */
  additionalMetrics?: ExperimentMetric[];
  independentMetrics: ExperimentMetric[]; // e.g. Сон, Вода, Креатин, Кофеин
  /** Сколько дней до старта сравнивать с текущим периодом (0 — не сравнивать). */
  comparisonDays?: number;
  baselineValue?: number | string;
  dailyLogs: Record<string, ExperimentDailyLog>; // date -> log
  status: ExperimentStatus;
  /** Последний сохранённый ИИ-разбор (историю см. в aiConclusions). */
  aiConclusion?: {
    summary: string;
    correlationDetected?: boolean;
    effectPercent?: number | null;
    statsText: string;
    pValueApprox?: number;
    recommendations: string;
    calculatedAt: string;
    provider?: string;
    verdict?: string;
  } | null;
  /** История ИИ-разборов: дата, провайдер, версия данных. */
  aiConclusions?: ExperimentAiConclusion[];
  completedAt?: string;
  archivedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  /** Пакет исследований, запущенных одним действием (например, из тем «Что проверить?»). */
  bundleId?: string;
  bundleTitle?: string;
  /** Серия повторных попыток одного исследования. */
  seriesId?: string;
  seriesTitle?: string;
  /** id исследования, которое повторяет эта попытка. */
  repeatOf?: string;
  /** Номер попытки в серии (1, 2, 3…). */
  attemptNumber?: number;
  /** Что изменилось в протоколе по сравнению с прошлой попыткой. */
  changeNote?: string;
  /** Связь исследования с циклом тренировок (TrainingBlock.id). */
  linkedCycleId?: string;
  /** История изменений протокола (существенные правки и перезапуски). */
  protocolChanges?: ExperimentProtocolChange[];
  /** Сохранённые решения по пересечениям (ключ — id конфликта). */
  conflictDecisions?: Record<string, ExperimentConflictDecision>;
}

// ГРУППИРОВКА ТРЕНИРОВОК В ЦИКЛЫ (Periodization Blocks)
export interface TrainingBlock {
  id: string;
  title: string; // e.g. "Набор массы #3", "Силовой пик WRPF", "Делод"
  type: 'hypertrophy' | 'strength' | 'deload' | 'recomp' | 'endurance' | 'custom' | string;
  startDate: string; // 'YYYY-MM-DD'
  endDate: string; // 'YYYY-MM-DD'
  goals?: string[]; // e.g. ["+5 кг к жиму", "+2 кг к весу тела"]
  targetTonnageKg?: number;
  workoutIds?: string[]; // references to completed workout records
  status?: 'active' | 'completed' | 'planned' | string;
  notes?: string;
  targetRpeRange?: [number, number];
  createdAt?: string;
  completedWorkoutsCount?: number;
  totalTonnage?: number;
  averageRpe?: number;
  isCurrent?: boolean;
  aiVerdict?: {
    summary: string;
    totalTonnage: number;
    avgWeeklyTonnage: number;
    strengthProgress: Record<string, number>; // exerciseName -> delta kg 1RM
    fatigueTrend: 'low' | 'moderate' | 'high';
    nextBlockRecommendation: string;
  };
}

// КОНСТРУКТОР КАСТОМНЫХ МЕТРИК (Custom Metrics Builder & Correlation Explorer)
export interface CustomMetricValue {
  date: string; // 'YYYY-MM-DD'
  value: number | boolean | string;
  notes?: string;
}

export interface CustomMetric {
  id: string;
  name: string; // e.g. "Боль в колене", "Кофеин", "Креатин", "Время реакции", "Настроение"
  category: 'physical' | 'nutrition_supps' | 'mental' | 'lifestyle' | string;
  type?: 'numeric' | 'scale' | 'boolean' | 'categorical' | string;
  trackingType?: string;
  unit: string; // e.g. "мг", "1-10", "мс", "да/нет", "баллы"
  description?: string;
  values?: Record<string, CustomMetricValue>; // date -> value
  /** Меньше — лучше (боль, пульс покоя, время). */
  isLowerBetter?: boolean;
  /** Показывать ли этой метрикой также «Тело → Прогресс». */
  alsoInBodyProgress?: boolean;
  createdAt: string;
  updatedAt?: string;
}

/* ------------------------------------------------------------------ */
/* БАЗА ЗНАНИЙ: личные шпаргалки, проверка ИИ и напоминания            */
/* ------------------------------------------------------------------ */

export type KnowledgeCategory =
  | 'recovery'
  | 'nutrition'
  | 'training'
  | 'supplements'
  | 'sleep'
  | 'health'
  | 'other';

export type KnowledgeEvidenceLevel = 'high' | 'moderate' | 'low' | 'very_low' | 'unverified';

export type KnowledgeClaimVerdict = 'supported' | 'mixed' | 'unsupported' | 'personal' | 'unverified';

export interface KnowledgeSource {
  id?: string;
  title: string;
  url?: string;
  pmid?: string;
  doi?: string;
  year?: string;
  evidenceLevel?: KnowledgeEvidenceLevel;
  /** Короткое пояснение, что именно подтверждает источник. */
  note?: string;
  /** Подтверждён ли источник через PubMed / CrossRef. */
  verified?: boolean;
  verifiedBy?: 'pubmed' | 'crossref';
  verifiedAt?: string;
  /** Что проверено или почему ссылка не подтверждена. */
  verificationNote?: string;
}

export interface KnowledgeClaimReview {
  id: string;
  quote: string;
  verdict: KnowledgeClaimVerdict;
  evidenceLevel: KnowledgeEvidenceLevel;
  explanation: string;
  suggestedRewrite?: string;
  sources: KnowledgeSource[];
}

export interface KnowledgeAiReview {
  id: string;
  createdAt: string;
  /** model — проверка по знаниям модели; retrieval — с подтянутыми статьями. */
  mode: 'model' | 'retrieval';
  provider?: string;
  summary: string;
  claims: KnowledgeClaimReview[];
  /** Общее предупреждение: что проверить у специалиста или в первоисточнике. */
  disclaimer?: string;
}

export interface KnowledgeRevisionSnapshot {
  title: string;
  content: string;
  category: KnowledgeCategory;
  tags: string[];
  sources: KnowledgeSource[];
}

export interface KnowledgeRevision {
  id: string;
  createdAt: string;
  reason: 'created' | 'edited' | 'ai_applied' | 'restored' | 'imported';
  snapshot: KnowledgeRevisionSnapshot;
}

export interface KnowledgeNote {
  id: string;
  title: string;
  content: string;
  category: KnowledgeCategory;
  tags: string[];
  status: 'draft' | 'ai_checked' | 'needs_review';
  archived: boolean;
  pinned: boolean;
  linkedExerciseIds: string[];
  linkedCycleIds: string[];
  sources: KnowledgeSource[];
  aiReview?: KnowledgeAiReview | null;
  lastVerifiedAt?: string;
  createdAt: string;
  updatedAt: string;
  revisions: KnowledgeRevision[];
}

export type KnowledgeReminderKind = 'daily' | 'weekdays' | 'pre_workout' | 'post_workout' | 'once';

export interface KnowledgeReminder {
  id: string;
  noteId: string;
  kind: KnowledgeReminderKind;
  enabled: boolean;
  /** Время в формате HH:MM для daily / weekdays / once. */
  time?: string;
  /** Дни недели: 1 — понедельник, 7 — воскресенье. */
  weekdays?: number[];
  /** Дата для разового напоминания: YYYY-MM-DD. */
  date?: string;
  /** За сколько минут до тренировки (для pre_workout). */
  leadMinutes?: number;
  /** Тихие часы: в этом интервале напоминание не показывается. */
  quietStart?: string;
  quietEnd?: string;
  createdAt: string;
  updatedAt: string;
}

