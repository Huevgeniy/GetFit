import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Plus,
  Upload,
  Calendar,
  TrendingUp,
  TrendingDown,
  Sparkles,
  Camera,
  Check,
  Info,
  Flame,
  Droplet,
  Dumbbell,
  ShieldCheck,
  ChevronDown,
  Loader2,
  Trash2,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import {
  DailyNutritionRecord,
  InBodyCoachReview,
  InBodyRecord,
  SleepRecord,
  UserProfile,
  WorkoutRecord,
} from '../types';
import { apiFetch } from '../lib/api';
import { localDayKey, localDayKeyFromValue, localDayKeyOffset } from '../lib/date';
import { calculateNutritionTargets } from '../lib/nutritionTargets';
import { formatFileSize, IMAGE_ACCEPT, prepareImageForAI } from '../lib/image';

interface InBodyTrackerProps {
  records: InBodyRecord[];
  user: UserProfile;
  onAddRecord: (record: InBodyRecord) => void;
  /** Дописывает разбор ИИ к уже сохранённому замеру. */
  onUpdateRecord?: (record: InBodyRecord) => void;
  dailyRecords?: DailyNutritionRecord[];
  sleepRecords?: SleepRecord[];
  pastWorkouts?: WorkoutRecord[];
  /** Открыть графики веса и состава тела в «Прогрессе». */
  onOpenProgress?: () => void;
}

export const InBodyTracker: React.FC<InBodyTrackerProps> = ({
  records,
  user,
  onAddRecord,
  onUpdateRecord,
  dailyRecords = [],
  sleepRecords = [],
  pastWorkouts = [],
  onOpenProgress,
}) => {
  const [showManualModal, setShowManualModal] = useState(false);
  const [showScanModal, setShowScanModal] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  // Manual Form State — пустые значения, без демо-подстановок.
  const [recordDate, setRecordDate] = useState(localDayKey());
  const [weightKg, setWeightKg] = useState<number>(user?.currentWeight || 0);
  const [smmKg, setSmmKg] = useState<number>(0);
  const [bodyFatPercent, setBodyFatPercent] = useState<number>(0);
  const [totalWaterL, setTotalWaterL] = useState<number>(0);
  const [proteinKg, setProteinKg] = useState<number>(0);
  const [mineralsKg, setMineralsKg] = useState<number>(0);
  const [visceralFat, setVisceralFat] = useState<number>(0);
  const [bmrKcal, setBmrKcal] = useState<number>(0);
  const [formError, setFormError] = useState<string | null>(null);

  // AI Scan State
  const [scanImageBase64, setScanImageBase64] = useState<string | null>(null);
  const [scanImageMeta, setScanImageMeta] = useState<{
    name: string;
    size: number;
    mimeType: string;
  } | null>(null);
  const [scanText, setScanText] = useState<string>('');
  const scanInputRef = useRef<HTMLInputElement | null>(null);
  /** Черновик после распознавания: сохраняем заключение и не выдаём его за ручной ввод. */
  const [scanDraft, setScanDraft] = useState<{ coachNotes?: string } | null>(null);

  // Разбор ИИ: сравнение с прошлым замером и контекстом режима.
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const reviewRequestRef = useRef(0);

  const reviewContext = useMemo(() => {
    const keys = new Set<string>();
    for (let offset = 13; offset >= 0; offset -= 1) keys.add(localDayKeyOffset(-offset));
    const targets = calculateNutritionTargets(user);
    const average = (values: number[]): number | null =>
      values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    const round = (value: number | null, digits = 1): number | null =>
      value === null ? null : Math.round(value * 10 ** digits) / 10 ** digits;

    const nutritionDays = dailyRecords.filter((record) => keys.has(record.date));
    const sleepDays = sleepRecords.filter((record) => keys.has(record.date));
    const workouts = pastWorkouts.filter((workout) => {
      const date = localDayKeyFromValue(workout.startedAt);
      return Boolean(date && keys.has(date)) && workout.status !== 'abandoned';
    });
    const steps = Object.entries(user.dailySteps || {})
      .filter(([date]) => keys.has(date))
      .map(([, value]) => Number(value) || 0);

    return {
      periodDays: 14,
      goal: {
        type: user.weightGoalType,
        currentWeightKg: user.currentWeight || null,
        targetWeightKg: user.targetWeight || null,
      },
      nutrition:
        nutritionDays.length > 0
          ? {
              days: nutritionDays.length,
              avgCalories: round(average(nutritionDays.map((record) => record.totalCalories)), 0),
              avgProtein: round(average(nutritionDays.map((record) => record.totalProtein))),
              avgFat: round(average(nutritionDays.map((record) => record.totalFat))),
              avgCarbs: round(average(nutritionDays.map((record) => record.totalCarbs))),
              avgFiber: round(average(nutritionDays.map((record) => record.totalFiber))),
              targets: {
                calories: targets.calories,
                protein: targets.protein,
                fat: targets.fat,
                carbs: targets.carbs,
                fiber: targets.fiber,
              },
            }
          : null,
      sleep:
        sleepDays.length > 0
          ? {
              days: sleepDays.length,
              avgHours: round(average(sleepDays.map((record) => record.durationHours))),
              avgQuality: round(average(sleepDays.map((record) => record.qualityScore))),
            }
          : null,
      workouts: {
        count: workouts.length,
        avgDurationMin: round(
          average(workouts.map((workout) => Number(workout.durationMinutes) || 0)),
          0,
        ),
        totalTonnageKg: round(
          workouts.reduce((sum, workout) => sum + (Number(workout.totalTonnageKg) || 0), 0),
          0,
        ),
      },
      steps:
        steps.length > 0
          ? { days: steps.length, avgSteps: round(average(steps), 0) }
          : null,
    };
  }, [dailyRecords, sleepRecords, pastWorkouts, user]);

  const clearScanPhoto = () => {
    setScanImageBase64(null);
    setScanImageMeta(null);
    setScanError(null);
    if (scanInputRef.current) scanInputRef.current.value = '';
  };

  const closeScanModal = () => {
    setShowScanModal(false);
    setScanText('');
    clearScanPhoto();
  };

  const latestRecord = records[0] || null;
  const previousRecord = records[1] || null;

  // Calculate deltas if 2+ records exist
  const muscleDelta = latestRecord && previousRecord 
    ? Math.round((latestRecord.skeletalMuscleMassKg - previousRecord.skeletalMuscleMassKg) * 10) / 10
    : 0;

  const fatPercentDelta = latestRecord && previousRecord
    ? Math.round((latestRecord.bodyFatPercent - previousRecord.bodyFatPercent) * 10) / 10
    : 0;

  const weightDelta = latestRecord && previousRecord
    ? Math.round((latestRecord.weightKg - previousRecord.weightKg) * 10) / 10
    : 0;

  const generateReview = async (record: InBodyRecord, previous: InBodyRecord | null) => {
    if (!onUpdateRecord) return;
    const requestId = reviewRequestRef.current + 1;
    reviewRequestRef.current = requestId;
    setReviewLoading(true);
    setReviewError(null);
    try {
      const response = await apiFetch('/api/ai/inbody-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          record,
          previous,
          history: records.slice(0, 7),
          context: reviewContext,
          userProfile: user,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.review) {
        throw new Error(data?.error || 'Разбор сейчас недоступен. Попробуйте позже.');
      }
      if (reviewRequestRef.current !== requestId) return;
      const review = data.review as InBodyCoachReview;
      onUpdateRecord({
        ...record,
        coachReview: review,
        coachNotes: review.summary || record.coachNotes,
      });
    } catch (error: any) {
      if (reviewRequestRef.current !== requestId) return;
      setReviewError(error?.message || 'Не удалось получить разбор.');
    } finally {
      if (reviewRequestRef.current === requestId) setReviewLoading(false);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (weightKg <= 0 || smmKg <= 0 || bodyFatPercent <= 0) {
      setFormError('Заполните вес, мышечную массу и процент жира — без них замер бессмысленен.');
      return;
    }
    setFormError(null);
    const fatMass = Math.round((weightKg * (bodyFatPercent / 100)) * 10) / 10;
    const recognizedNotes = scanDraft?.coachNotes?.trim();
    const newRecord: InBodyRecord = {
      id: `inbody_${Date.now()}`,
      date: recordDate || localDayKey(),
      weightKg,
      skeletalMuscleMassKg: smmKg,
      bodyFatMassKg: fatMass,
      bodyFatPercent,
      ...(totalWaterL > 0 ? { totalBodyWaterL: totalWaterL } : {}),
      ...(proteinKg > 0 ? { proteinKg } : {}),
      ...(mineralsKg > 0 ? { mineralsKg } : {}),
      ...(visceralFat > 0 ? { visceralFatLevel: visceralFat } : {}),
      ...(bmrKcal > 0 ? { bmrKcal } : {}),
      inBodyScore: Math.min(100, Math.round(80 + (smmKg / weightKg) * 20 - (bodyFatPercent - 12))),
      source: scanDraft ? 'ai' : 'manual',
      coachNotes: recognizedNotes || 'Замер добавлен вручную.',
    };

    onAddRecord(newRecord);
    setShowManualModal(false);
    setScanDraft(null);
    confetti({ particleCount: 60, spread: 60 });
    // Разбор строим после сохранения, чтобы карточка появилась сразу.
    void generateReview(newRecord, previousRecord);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;

    setScanError(null);
    try {
      const prepared = await prepareImageForAI(file);
      setScanImageBase64(prepared.dataUrl);
      setScanImageMeta({
        name: file.name,
        size: file.size,
        mimeType: prepared.mimeType,
      });
    } catch (error: any) {
      setScanImageBase64(null);
      setScanImageMeta(null);
      setScanError(error?.message || 'Не удалось подготовить изображение.');
    } finally {
      // Позволяем выбрать тот же файл повторно после удаления или замены.
      input.value = '';
    }
  };

  const handleAiScanSubmit = async () => {
    if (!scanImageBase64 && !scanText.trim()) return;

    setIsScanning(true);
    setScanError(null);

    try {
      const response = await apiFetch('/api/ai/parse-inbody', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: scanImageBase64,
          mimeType: scanImageMeta?.mimeType || 'image/jpeg',
          text: scanText,
          userProfile: user,
        }),
      });

      const data = await response.json();
      if (data.success && data.record) {
        // ИИ только заполняет черновик: сохраняет пользователь после проверки.
        const parsed = data.record as InBodyRecord;
        setRecordDate(parsed.date || localDayKey());
        setWeightKg(Number(parsed.weightKg) || 0);
        setSmmKg(Number(parsed.skeletalMuscleMassKg) || 0);
        setBodyFatPercent(Number(parsed.bodyFatPercent) || 0);
        setTotalWaterL(Number(parsed.totalBodyWaterL) || 0);
        setProteinKg(Number(parsed.proteinKg) || 0);
        setMineralsKg(Number(parsed.mineralsKg) || 0);
        setVisceralFat(Number(parsed.visceralFatLevel) || 0);
        setBmrKcal(Number(parsed.bmrKcal) || 0);
        setFormError(null);
        setScanDraft({
          coachNotes: typeof parsed.coachNotes === 'string' ? parsed.coachNotes : undefined,
        });
        clearScanPhoto();
        setScanText('');
        setShowScanModal(false);
        setShowManualModal(true);
      } else {
        setScanError(data.error || 'Не удалось распознать скан. Попробуйте еще раз или введите вручную.');
      }
    } catch (err: any) {
      console.error(err);
      setScanError('Ошибка при связи с сервером ИИ.');
    } finally {
      setIsScanning(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Quick Action Buttons */}
      <div className="bg-gradient-to-r from-emerald-950/60 via-[#12181f] to-teal-950/60 border border-emerald-500/30 rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100">Биоимпеданс InBody</h2>
              <p className="text-[11px] text-slate-300">
                Мышцы, жир, вода, белок и минералы. Обхваты — ниже на этой вкладке, техника упражнений — в «Тренировках».
              </p>
            </div>
          </div>
        </div>

        {/* Buttons */}
        <div className="grid grid-cols-2 gap-2 mt-3.5 pt-3 border-t border-[#1e2a38]">
          <button
            onClick={() => setShowScanModal(true)}
            className="py-2.5 px-3 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-bold text-xs rounded-xl shadow-md shadow-emerald-500/20 transition-all flex items-center justify-center gap-1.5 active:scale-95"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Скан/Скриншот с ИИ</span>
          </button>

          <button
            onClick={() => {
              setRecordDate(localDayKey());
              setFormError(null);
              setScanDraft(null);
              setShowManualModal(true);
            }}
            className="py-2.5 px-3 bg-[#17222e] hover:bg-[#202e3d] text-emerald-300 border border-emerald-500/30 font-semibold text-xs rounded-xl transition-all flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ввести вручную</span>
          </button>
        </div>

        {onOpenProgress && (
          <button
            type="button"
            onClick={onOpenProgress}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#273748] bg-[#111a23] py-2 text-[10px] font-semibold text-slate-300 transition-colors hover:border-emerald-500/40 hover:text-emerald-300"
          >
            <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
            Показать динамику в «Прогрессе»
          </button>
        )}
      </div>

      {latestRecord ? (
        <div className="space-y-4">
          {/* Latest Test Overview Card */}
          <div className="bg-[#12181f] border border-[#1e293b] rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-emerald-400 bg-emerald-950/80 border border-emerald-500/30 px-2 py-0.5 rounded">
                  Замер от {new Date(latestRecord.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}
                </span>
              </div>
              {latestRecord.inBodyScore && (
                <span className="text-xs text-slate-300 font-mono">
                  Балл InBody: <strong className="text-emerald-400">{latestRecord.inBodyScore}/100</strong>
                </span>
              )}
            </div>

            {/* Muscle-Fat Analysis (Classic InBody D-Shape View) */}
            <div className="bg-[#0b1016] rounded-xl p-3 border border-[#1a2533] space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold uppercase">
                <span>Анализ «Мышцы — Жир»</span>
                <span className="text-emerald-400 font-mono">Атлетический D-тип</span>
              </div>

              {/* Weight bar */}
              <div>
                <div className="flex justify-between text-xs font-mono mb-1">
                  <span className="text-slate-400">Вес</span>
                  <span className="font-bold text-slate-100">{latestRecord.weightKg} кг</span>
                </div>
                <div className="w-full bg-[#18232f] h-2 rounded-full overflow-hidden">
                  <div className="bg-slate-400 h-full rounded-full" style={{ width: `${Math.min(100, (latestRecord.weightKg / 120) * 100)}%` }} />
                </div>
              </div>

              {/* Skeletal Muscle Mass (SMM) */}
              <div>
                <div className="flex justify-between text-xs font-mono mb-1">
                  <span className="text-emerald-400 font-semibold flex items-center gap-1">
                    <Dumbbell className="w-3 h-3" />
                    <span>Скелетные мышцы (SMM)</span>
                  </span>
                  <span className="font-bold text-emerald-400">{latestRecord.skeletalMuscleMassKg} кг</span>
                </div>
                <div className="w-full bg-[#18232f] h-2.5 rounded-full overflow-hidden">
                  <div className="bg-emerald-400 h-full rounded-full" style={{ width: `${Math.min(100, (latestRecord.skeletalMuscleMassKg / 60) * 100)}%` }} />
                </div>
              </div>

              {/* Body Fat Mass */}
              <div>
                <div className="flex justify-between text-xs font-mono mb-1">
                  <span className="text-slate-400">Масса жира</span>
                  <span className="font-bold text-slate-200">{latestRecord.bodyFatMassKg} кг ({latestRecord.bodyFatPercent}%)</span>
                </div>
                <div className="w-full bg-[#18232f] h-2 rounded-full overflow-hidden">
                  <div className="bg-teal-600 h-full rounded-full" style={{ width: `${Math.min(100, (latestRecord.bodyFatMassKg / 35) * 100)}%` }} />
                </div>
              </div>
            </div>

            {/* Compared with previous test (Deltas) */}
            {previousRecord && (
              <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-center">
                <div className="bg-[#151e29] p-2 rounded-xl border border-[#202e3f]">
                  <span className="text-[10px] text-slate-400 uppercase block">Вес</span>
                  <span className={`text-xs font-bold mt-0.5 block ${weightDelta <= 0 ? 'text-emerald-400' : 'text-slate-200'}`}>
                    {weightDelta > 0 ? `+${weightDelta}` : weightDelta} кг
                  </span>
                </div>

                <div className="bg-[#151e29] p-2 rounded-xl border border-[#202e3f]">
                  <span className="text-[10px] text-slate-400 uppercase block">Мышцы SMM</span>
                  <span className={`text-xs font-bold mt-0.5 block ${muscleDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {muscleDelta > 0 ? `+${muscleDelta}` : muscleDelta} кг
                  </span>
                </div>

                <div className="bg-[#151e29] p-2 rounded-xl border border-[#202e3f]">
                  <span className="text-[10px] text-slate-400 uppercase block">Жир PBF</span>
                  <span className={`text-xs font-bold mt-0.5 block ${fatPercentDelta <= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {fatPercentDelta > 0 ? `+${fatPercentDelta}` : fatPercentDelta}%
                  </span>
                </div>
              </div>
            )}

            {/* Detailed Body Composition Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono pt-1">
              {(latestRecord.totalBodyWaterL || 0) > 0 && (
                <div className="bg-[#151d26] p-2.5 rounded-xl">
                  <div className="text-[10px] text-slate-400 uppercase flex items-center gap-1">
                    <Droplet className="w-3 h-3 text-teal-400" />
                    <span>Общая вода (TBW)</span>
                  </div>
                  <div className="text-slate-100 font-bold text-sm mt-0.5">
                    {latestRecord.totalBodyWaterL} л
                  </div>
                </div>
              )}

              {(latestRecord.proteinKg || 0) > 0 && (
                <div className="bg-[#151d26] p-2.5 rounded-xl">
                  <div className="text-[10px] text-slate-400 uppercase">Протеин (белок)</div>
                  <div className="text-slate-100 font-bold text-sm mt-0.5">
                    {latestRecord.proteinKg} кг
                  </div>
                </div>
              )}

              {(latestRecord.mineralsKg || 0) > 0 && (
                <div className="bg-[#151d26] p-2.5 rounded-xl">
                  <div className="text-[10px] text-slate-400 uppercase">Минералы</div>
                  <div className="text-slate-100 font-bold text-sm mt-0.5">
                    {latestRecord.mineralsKg} кг
                  </div>
                </div>
              )}

              {(latestRecord.visceralFatLevel || 0) > 0 && (
                <div className="bg-[#151d26] p-2.5 rounded-xl">
                  <div className="text-[10px] text-slate-400 uppercase flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-emerald-400" />
                    <span>Висцеральный жир</span>
                  </div>
                  <div className="text-emerald-400 font-bold text-sm mt-0.5">
                    Уровень {latestRecord.visceralFatLevel} (норма 1-9)
                  </div>
                </div>
              )}

              {(latestRecord.bmrKcal || 0) > 0 && (
                <div className="bg-[#151d26] p-2.5 rounded-xl col-span-2 sm:col-span-1">
                  <div className="text-[10px] text-slate-400 uppercase flex items-center gap-1">
                    <Flame className="w-3 h-3 text-amber-400" />
                    <span>Базальный метаболизм</span>
                  </div>
                  <div className="text-amber-400 font-bold text-sm mt-0.5">
                    {latestRecord.bmrKcal} ккал/день
                  </div>
                </div>
              )}
            </div>

            {/* Разбор замера: сравнение с историей, цель и действия. */}
            {latestRecord.coachReview ? (
              <div className="mt-2 rounded-xl border border-emerald-500/20 bg-gradient-to-r from-emerald-950/40 to-[#12181f] p-3">
                <div className="mb-1.5 flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Разбор тренера</span>
                  </div>
                  <span className="text-[10px] text-slate-500">
                    {new Date(latestRecord.coachReview.generatedAt).toLocaleDateString('ru-RU', {
                      day: 'numeric',
                      month: 'short',
                    })}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-200">
                  {latestRecord.coachReview.summary}
                </p>

                {latestRecord.coachReview.comparison ||
                latestRecord.coachReview.pace ||
                latestRecord.coachReview.goalFit ? (
                  <div className="mt-2 space-y-1.5">
                    {latestRecord.coachReview.comparison ? (
                      <div className="rounded-lg border border-[#223142] bg-[#0b1118] p-2 text-[10px] leading-snug text-slate-300">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          Что изменилось
                        </div>
                        {latestRecord.coachReview.comparison}
                      </div>
                    ) : null}
                    {latestRecord.coachReview.pace ? (
                      <div className="rounded-lg border border-[#223142] bg-[#0b1118] p-2 text-[10px] leading-snug text-slate-300">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          Темп
                        </div>
                        {latestRecord.coachReview.pace}
                      </div>
                    ) : null}
                    {latestRecord.coachReview.goalFit ? (
                      <div className="rounded-lg border border-[#223142] bg-[#0b1118] p-2 text-[10px] leading-snug text-slate-300">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          Соответствие цели
                        </div>
                        {latestRecord.coachReview.goalFit}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {latestRecord.coachReview.explanations.length > 0 ? (
                  <div className="mt-2">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                      Почему так
                    </div>
                    <ul className="mt-1 space-y-1">
                      {latestRecord.coachReview.explanations.map((item, index) => (
                        <li
                          key={`explain_${index}`}
                          className="flex items-start gap-1.5 text-[10px] leading-snug text-slate-300"
                        >
                          <Info className="mt-0.5 h-3 w-3 shrink-0 text-sky-400" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {latestRecord.coachReview.actions.length > 0 ? (
                  <div className="mt-2">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-500">
                      Что делать дальше
                    </div>
                    <ul className="mt-1 space-y-1">
                      {latestRecord.coachReview.actions.map((item, index) => (
                        <li
                          key={`action_${index}`}
                          className="flex items-start gap-1.5 text-[10px] leading-snug text-slate-200"
                        >
                          <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {onUpdateRecord ? (
                  <button
                    type="button"
                    onClick={() => void generateReview(latestRecord, previousRecord)}
                    disabled={reviewLoading}
                    className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400 transition-colors hover:text-slate-200 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3 w-3 ${reviewLoading ? 'animate-spin' : ''}`} />
                    {reviewLoading ? 'Обновляю…' : 'Обновить разбор'}
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="mt-2 rounded-xl border border-[#223142] bg-[#0b1118] p-3">
                {reviewLoading ? (
                  <div className="flex items-center gap-2 text-[10px] text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                    Сравниваю с прошлым замером и режимом…
                  </div>
                ) : (
                  <>
                    {latestRecord.coachNotes &&
                    latestRecord.coachNotes !== 'Замер добавлен вручную.' ? (
                      <>
                        <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold text-slate-300">
                          <Info className="h-3.5 w-3.5 text-slate-400" />
                          Заключение по замеру
                        </div>
                        <p className="text-[10px] leading-relaxed text-slate-400">
                          {latestRecord.coachNotes}
                        </p>
                      </>
                    ) : (
                      <p className="text-[10px] leading-snug text-slate-500">
                        Пока нет разбора: сравним замер с прошлым, целью и режимом питания,
                        сна и тренировок.
                      </p>
                    )}
                    {reviewError ? (
                      <div className="mt-2 flex items-start gap-1.5 text-[10px] leading-snug text-rose-300">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                        {reviewError}
                      </div>
                    ) : null}
                    {onUpdateRecord ? (
                      <button
                        type="button"
                        onClick={() => void generateReview(latestRecord, previousRecord)}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-300 transition-colors hover:bg-emerald-500/20"
                      >
                        <Sparkles className="h-3 w-3" />
                        {reviewError ? 'Повторить разбор' : 'Получить разбор ИИ'}
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            )}
          </div>

          {/* History of InBody Records */}
          <div className="bg-[#12181f] border border-[#1e293b] rounded-xl p-3">
            <span className="text-[10px] uppercase font-bold text-slate-400 block mb-2.5">
              История замеров InBody ({records.length})
            </span>
            <div className="space-y-2">
              {records.map(rec => (
                <div
                  key={rec.id}
                  className="bg-[#151d27] p-2.5 rounded-xl border border-[#222e3d] flex items-center justify-between text-xs font-mono"
                >
                  <div>
                    <div className="font-bold text-slate-100">{rec.date}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Вес: {rec.weightKg} кг • Мышцы: {rec.skeletalMuscleMassKg} кг
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-emerald-400 font-bold">{rec.bodyFatPercent}% жира</div>
                    {(rec.totalBodyWaterL || 0) > 0 && (
                      <div className="text-[10px] text-slate-400">TBW: {rec.totalBodyWaterL} л</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-[#12181f] border border-[#1e293b] rounded-xl p-6 text-center text-xs text-slate-400 space-y-2">
          <Activity className="w-8 h-8 text-slate-600 mx-auto" />
          <p>Замеров InBody пока нет. Загрузи скан или введи показатели выше, чтобы отслеживать состав тела!</p>
        </div>
      )}

      {/* Manual Entry Modal */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#12181f] border border-[#253342] rounded-2xl p-4 max-w-sm w-full max-h-[90vh] overflow-y-auto space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Plus className="w-4 h-4 text-emerald-400" />
                <span>Ввод показателей InBody</span>
              </h3>
              <button
                onClick={() => {
                  setShowManualModal(false);
                  setScanDraft(null);
                }}
                className="text-slate-400 hover:text-slate-200 font-bold text-sm"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleManualSubmit} className="space-y-2.5 text-xs font-mono">
              {formError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-2 text-[10px] text-rose-300">
                  {formError}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 uppercase font-bold block mb-1">Дата:</label>
                  <input
                    type="date"
                    value={recordDate}
                    max={localDayKey()}
                    onChange={e => setRecordDate(e.target.value)}
                    className="w-full bg-[#18232f] border border-[#263546] rounded-xl px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 uppercase font-bold block mb-1">Вес (кг):</label>
                  <input
                    type="number"
                    step="0.1"
                    value={weightKg}
                    onChange={e => setWeightKg(parseFloat(e.target.value) || 0)}
                    required
                    className="w-full bg-[#18232f] border border-[#263546] rounded-xl px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] text-emerald-400 uppercase font-bold block mb-1">Мышцы SMM (кг):</label>
                <input
                  type="number"
                  step="0.1"
                  value={smmKg}
                  onChange={e => setSmmKg(parseFloat(e.target.value) || 0)}
                  required
                  className="w-full bg-[#18232f] border border-[#263546] rounded-xl px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 uppercase font-bold block mb-1">Процент жира (%):</label>
                  <input
                    type="number"
                    step="0.1"
                    value={bodyFatPercent}
                    onChange={e => setBodyFatPercent(parseFloat(e.target.value) || 0)}
                    required
                    className="w-full bg-[#18232f] border border-[#263546] rounded-xl px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 uppercase font-bold block mb-1">Общая вода TBW (л):</label>
                  <input
                    type="number"
                    step="0.1"
                    value={totalWaterL}
                    onChange={e => setTotalWaterL(parseFloat(e.target.value) || 0)}
                    className="w-full bg-[#18232f] border border-[#263546] rounded-xl px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 uppercase font-bold block mb-1">Белок / Протеин (кг):</label>
                  <input
                    type="number"
                    step="0.1"
                    value={proteinKg}
                    onChange={e => setProteinKg(parseFloat(e.target.value) || 0)}
                    className="w-full bg-[#18232f] border border-[#263546] rounded-xl px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 uppercase font-bold block mb-1">Минералы (кг):</label>
                  <input
                    type="number"
                    step="0.1"
                    value={mineralsKg}
                    onChange={e => setMineralsKg(parseFloat(e.target.value) || 0)}
                    className="w-full bg-[#18232f] border border-[#263546] rounded-xl px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 uppercase font-bold block mb-1">Висцеральный жир (1-20):</label>
                  <input
                    type="number"
                    value={visceralFat}
                    onChange={e => setVisceralFat(parseInt(e.target.value, 10) || 0)}
                    className="w-full bg-[#18232f] border border-[#263546] rounded-xl px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 uppercase font-bold block mb-1">Метаболизм (ккал):</label>
                  <input
                    type="number"
                    value={bmrKcal}
                    onChange={e => setBmrKcal(parseInt(e.target.value, 10) || 1800)}
                    className="w-full bg-[#18232f] border border-[#263546] rounded-xl px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                  setShowManualModal(false);
                  setScanDraft(null);
                }}
                  className="flex-1 py-2.5 rounded-xl bg-[#1a2430] text-slate-300 font-semibold"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold shadow-md shadow-emerald-500/20"
                >
                  Сохранить
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AI Scanner / Screenshot Modal */}
      {showScanModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#12181f] border border-[#253342] rounded-2xl p-4 max-w-sm w-full space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>ИИ-распознавание InBody</span>
              </h3>
              <button
                onClick={closeScanModal}
                className="text-slate-400 hover:text-slate-200 font-bold text-sm"
                aria-label="Закрыть распознавание InBody"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Загрузи фото распечатки теста InBody или вставь скриншот/текст из приложения зала. ИИ
              разберёт параметры и заполнит форму — проверьте значения перед сохранением.
            </p>

            {/* File upload input */}
            <div className="space-y-2">
              <label className="block border-2 border-dashed border-[#293a4d] hover:border-emerald-500/50 rounded-xl p-4 text-center cursor-pointer transition-colors bg-[#0e141a]">
                <Camera className="w-6 h-6 text-emerald-400 mx-auto mb-1.5" />
                <span className="text-xs text-slate-200 font-semibold block">
                  {scanImageBase64 ? 'Фото выбрано (нажми для смены)' : 'Выбрать фото или скриншот'}
                </span>
                <span className="text-[10px] text-slate-500 block mt-0.5">
                  JPG, PNG, WebP, HEIC
                </span>
                <input
                  ref={scanInputRef}
                  type="file"
                  accept={IMAGE_ACCEPT}
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              {scanImageBase64 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-center rounded-lg border border-emerald-500/40 bg-black/40 p-2">
                    <img
                      src={scanImageBase64}
                      alt="InBody Preview"
                      className="max-h-52 w-auto max-w-full object-contain"
                    />
                  </div>
                  {scanImageMeta && (
                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                      <span className="min-w-0 truncate" title={scanImageMeta.name}>
                        {scanImageMeta.name}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono">
                          {formatFileSize(scanImageMeta.size)} ·{' '}
                          {scanImageMeta.mimeType.replace('image/', '').toUpperCase()}
                        </span>
                        <button
                          type="button"
                          onClick={clearScanPhoto}
                          aria-label="Удалить фото"
                          className="flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-950/30 px-1.5 py-0.5 text-rose-300 transition-colors hover:bg-rose-900/40"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Удалить</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="text-[10px] text-slate-400 uppercase font-bold block mb-1">
                  Или вставьте текст/параметры из отчета:
                </label>
                <textarea
                  value={scanText}
                  onChange={e => setScanText(e.target.value)}
                  placeholder="Вес 84.5 кг, скелетные мышцы 41.2 кг, процент жира 14.8%..."
                  rows={2}
                  className="w-full bg-[#18232f] border border-[#263546] rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>
            </div>

            {scanError && (
              <div className="p-2 rounded-lg bg-rose-950/60 border border-rose-500/30 text-rose-300 text-xs">
                {scanError}
              </div>
            )}

            <div className="pt-2 flex gap-2">
              <button
                type="button"
                onClick={closeScanModal}
                className="flex-1 py-2.5 rounded-xl bg-[#1a2430] text-slate-300 font-semibold text-xs"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleAiScanSubmit}
                disabled={isScanning || (!scanImageBase64 && !scanText.trim())}
                className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold text-xs shadow-md flex items-center justify-center gap-1.5"
              >
                {isScanning ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Анализирую...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Распознать с ИИ</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
