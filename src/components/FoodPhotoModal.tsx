import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  ImagePlus,
  Info,
  Loader2,
  Package,
  Sparkles,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import type { DailyTextMealDraft, LoggedMealItem, UserProfile } from '../types';
import { apiFetch } from '../lib/api';
import { formatFileSize, IMAGE_ACCEPT, prepareImageForAI } from '../lib/image';

type FoodPhotoMode = 'dish' | 'label';
type FoodLabelBasis = 'per_100g' | 'per_serving' | 'per_package';
type Confidence = 'low' | 'medium' | 'high';

interface Per100g {
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
}

interface FoodPhotoLabelInfo {
  per100g: Per100g;
  basis: FoodLabelBasis;
  packageGrams?: number;
  servingGrams?: number;
}

interface FoodPhotoResult {
  meal: DailyTextMealDraft;
  label?: FoodPhotoLabelInfo;
  confidence: Confidence;
  notes: string;
}

interface ParseFoodPhotoResponse {
  success: boolean;
  provider?: string;
  mode?: FoodPhotoMode;
  meal?: DailyTextMealDraft;
  label?: FoodPhotoLabelInfo;
  confidence?: Confidence;
  notes?: string;
  error?: string;
}

interface FoodPhotoModalProps {
  isOpen: boolean;
  onClose: () => void;
  date: string;
  user: UserProfile;
  onApply: (draft: {
    date: string;
    meals: DailyTextMealDraft[];
  }) => void;
}

const MEAL_TYPE_LABELS: Record<LoggedMealItem['mealType'], string> = {
  breakfast: 'Завтрак',
  lunch: 'Обед',
  dinner: 'Ужин',
  snack: 'Перекус',
};

const BASIS_LABELS: Record<FoodLabelBasis, string> = {
  per_100g: 'на 100 г',
  per_serving: 'на порцию',
  per_package: 'на упаковку',
};

const CONFIDENCE_LABELS: Record<Confidence, string> = {
  low: 'низкая',
  medium: 'средняя',
  high: 'высокая',
};

const CONFIDENCE_STYLES: Record<Confidence, string> = {
  low: 'border-rose-500/40 bg-rose-950/30 text-rose-200',
  medium: 'border-amber-500/40 bg-amber-950/30 text-amber-200',
  high: 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200',
};

const num = (value: unknown, fallback = 0): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const round1 = (value: number): number => Math.round(value * 10 + 1e-9) / 10;

const defaultMealType = (): LoggedMealItem['mealType'] => {
  const hour = new Date().getHours();
  if (hour < 11) return 'breakfast';
  if (hour < 16) return 'lunch';
  if (hour < 21) return 'dinner';
  return 'snack';
};

const portionFromPer100 = (
  per100: Per100g,
  grams: number,
): Pick<DailyTextMealDraft, 'calories' | 'protein' | 'fat' | 'carbs' | 'fiber'> => {
  const factor = Math.max(1, Math.round(grams)) / 100;
  return {
    calories: Math.max(0, Math.round(per100.calories * factor)),
    protein: Math.max(0, round1(per100.protein * factor)),
    fat: Math.max(0, round1(per100.fat * factor)),
    carbs: Math.max(0, round1(per100.carbs * factor)),
    fiber: Math.max(0, round1(per100.fiber * factor)),
  };
};

export const FoodPhotoModal: React.FC<FoodPhotoModalProps> = ({
  isOpen,
  onClose,
  date,
  user,
  onApply,
}) => {
  const [mode, setMode] = useState<FoodPhotoMode>('dish');
  const [hint, setHint] = useState('');
  const [mealType, setMealType] = useState<LoggedMealItem['mealType']>(defaultMealType);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageMeta, setImageMeta] = useState<{ name: string; size: number; mimeType: string } | null>(
    null,
  );
  const [preparing, setPreparing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<FoodPhotoResult | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      // При открытии подставляем приём пищи по текущему времени.
      setMealType(defaultMealType());
      return;
    }
    setMode('dish');
    setHint('');
    setMealType(defaultMealType());
    setImageDataUrl(null);
    setImageMeta(null);
    setPreparing(false);
    setLoading(false);
    setError('');
    setResult(null);
    if (cameraInputRef.current) cameraInputRef.current.value = '';
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  }, [isOpen]);

  if (!isOpen) return null;

  const clearPhoto = () => {
    setImageDataUrl(null);
    setImageMeta(null);
    setError('');
    setResult(null);
    if (cameraInputRef.current) cameraInputRef.current.value = '';
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  };

  const switchMode = (next: FoodPhotoMode) => {
    if (next === mode) return;
    setMode(next);
    setResult(null);
    setError('');
  };

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;

    setPreparing(true);
    setError('');
    setResult(null);
    try {
      const prepared = await prepareImageForAI(file, {
        maxSide: mode === 'label' ? 2600 : 1800,
        quality: mode === 'label' ? 0.92 : 0.86,
      });
      setImageDataUrl(prepared.dataUrl);
      setImageMeta({ name: file.name, size: file.size, mimeType: prepared.mimeType });
    } catch (prepareError: any) {
      setImageDataUrl(null);
      setImageMeta(null);
      setError(prepareError?.message || 'Не удалось подготовить фото.');
    } finally {
      // Позволяем выбрать тот же файл повторно после удаления.
      input.value = '';
      setPreparing(false);
    }
  };

  const parsePhoto = async () => {
    if (!imageDataUrl) {
      setError(
        mode === 'label'
          ? 'Сфотографируйте упаковку так, чтобы таблица КБЖУ была читаемой.'
          : 'Добавьте фото блюда.',
      );
      return;
    }

    setLoading(true);
    setError('');
    setResult(null);
    try {
      const response = await apiFetch('/api/ai/parse-food-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: imageDataUrl,
          mimeType: imageMeta?.mimeType || 'image/jpeg',
          mode,
          mealType,
          hint: hint.trim(),
          userProfile: user,
        }),
      });

      let data: ParseFoodPhotoResponse | null = null;
      try {
        data = (await response.json()) as ParseFoodPhotoResponse;
      } catch {
        data = null;
      }

      if (!response.ok || !data?.success || !data.meal) {
        setError(
          data?.error ||
            (response.status === 503
              ? 'Распознавание фото не настроено: добавьте GEMINI_API_KEY или DEEPSEEK_API_KEY на сервере.'
              : 'Не удалось распознать фото. Попробуйте снять крупнее и ровнее.'),
        );
        return;
      }

      setResult({
        meal: {
          ...data.meal,
          mealType: data.meal.mealType || mealType,
          source: 'estimated',
          saveToBase: false,
        },
        ...(data.label ? { label: data.label } : {}),
        confidence: data.confidence || (mode === 'label' ? 'high' : 'medium'),
        notes: data.notes || '',
      });
      if (data.meal.mealType) setMealType(data.meal.mealType);
    } catch {
      setError('Сервер не ответил. Проверьте соединение и попробуйте ещё раз.');
    } finally {
      setLoading(false);
    }
  };

  const updateMeal = (patch: Partial<DailyTextMealDraft>) => {
    setResult((prev) => (prev ? { ...prev, meal: { ...prev.meal, ...patch } } : prev));
  };

  const changeGrams = (grams: number) => {
    setResult((prev) => {
      if (!prev) return prev;
      const next = Math.max(1, Math.round(num(grams, prev.meal.grams || 100)));
      if (prev.label) {
        return {
          ...prev,
          meal: { ...prev.meal, grams: next, ...portionFromPer100(prev.label.per100g, next) },
        };
      }
      const previous = Math.max(1, prev.meal.grams || 1);
      const ratio = next / previous;
      return {
        ...prev,
        meal: {
          ...prev.meal,
          grams: next,
          calories: Math.max(0, Math.round(prev.meal.calories * ratio)),
          protein: Math.max(0, round1(prev.meal.protein * ratio)),
          fat: Math.max(0, round1(prev.meal.fat * ratio)),
          carbs: Math.max(0, round1(prev.meal.carbs * ratio)),
          fiber: Math.max(0, round1(prev.meal.fiber * ratio)),
        },
      };
    });
  };

  const updatePer100 = (patch: Partial<Per100g>) => {
    setResult((prev) => {
      if (!prev?.label) return prev;
      const per100g = { ...prev.label.per100g, ...patch };
      return {
        ...prev,
        label: { ...prev.label, per100g },
        meal: {
          ...prev.meal,
          ...portionFromPer100(per100g, prev.meal.grams),
        },
      };
    });
  };

  const applyResult = () => {
    if (!result) return;
    const name = result.meal.name.trim();
    if (!name) {
      setError('Впишите название блюда или продукта.');
      return;
    }
    onApply({
      date,
      meals: [
        {
          ...result.meal,
          name,
          mealType,
          grams: Math.max(1, Math.round(result.meal.grams)),
          source: 'estimated',
        },
      ],
    });
    onClose();
  };

  const modeTabClass = (active: boolean) =>
    `flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-semibold transition-colors ${
      active
        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
        : 'border-[#263546] bg-[#0d151c] text-slate-400 hover:text-slate-200'
    }`;

  return (
    <div
      id="food-photo-modal"
      className="fixed inset-0 z-[96] flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center"
    >
      <div className="max-h-[94vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#233345] bg-[#12181f] p-4 space-y-4">
        <div className="flex items-center justify-between border-b border-[#1d2938] pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            <div>
              <h3 className="text-xs font-bold text-slate-100">Фото еды</h3>
              <p className="text-[10px] text-slate-500">
                Блюдо целиком или таблица КБЖУ с упаковки
              </p>
            </div>
          </div>
          <button
            type="button"
            id="food-photo-close"
            onClick={onClose}
            className="rounded-lg bg-[#18232f] p-1.5 text-slate-400 hover:text-slate-200"
            aria-label="Закрыть"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            id="food-photo-mode-dish"
            onClick={() => switchMode('dish')}
            className={modeTabClass(mode === 'dish')}
          >
            <Utensils className="h-3.5 w-3.5" />
            Блюдо
          </button>
          <button
            type="button"
            id="food-photo-mode-label"
            onClick={() => switchMode('label')}
            className={modeTabClass(mode === 'label')}
          >
            <Package className="h-3.5 w-3.5" />
            Упаковка
          </button>
        </div>

        <div className="rounded-xl border border-[#223442] bg-[#0b1218] p-3 text-[10px] leading-relaxed text-slate-400">
          {mode === 'dish' ? (
            <>
              <b className="text-slate-200">Блюдо целиком.</b> ИИ оценит состав, вес порции и БЖУ
              приблизительно: сложные соусы и скрытое масло могут дать ошибку 20–40%. Проверьте
              цифры перед сохранением.
            </>
          ) : (
            <>
              <b className="text-slate-200">Таблица состава.</b> Снимите упаковку крупно и ровно,
              чтобы были видны «на 100 г», «на порцию», ккал/кДж, белки, жиры и углеводы. Сервер сам
              пересчитает значения на 100 г.
            </>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            id="food-photo-camera"
            onClick={() => cameraInputRef.current?.click()}
            disabled={preparing}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#263546] bg-[#0d151c] px-2 py-2 text-[11px] font-semibold text-slate-300 hover:border-emerald-500/40 hover:text-emerald-200 disabled:opacity-60"
          >
            {preparing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Camera className="h-4 w-4" />
            )}
            Сделать фото
          </button>
          <button
            type="button"
            id="food-photo-upload"
            onClick={() => galleryInputRef.current?.click()}
            disabled={preparing}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#263546] bg-[#0d151c] px-2 py-2 text-[11px] font-semibold text-slate-300 hover:border-emerald-500/40 hover:text-emerald-200 disabled:opacity-60"
          >
            <ImagePlus className="h-4 w-4" />
            Из галереи
          </button>
          <input
            ref={cameraInputRef}
            type="file"
            accept={IMAGE_ACCEPT}
            capture="environment"
            onChange={handleFile}
            className="hidden"
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept={IMAGE_ACCEPT}
            onChange={handleFile}
            className="hidden"
          />
        </div>

        {imageDataUrl && (
          <div className="space-y-2">
            <div className="relative overflow-hidden rounded-xl border border-[#263546] bg-black/40">
              <img
                src={imageDataUrl}
                alt="Фото для распознавания"
                className="mx-auto max-h-64 w-full object-contain"
              />
            </div>
            {imageMeta && (
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                <span className="min-w-0 truncate" title={imageMeta.name}>
                  {imageMeta.name}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono">
                    {formatFileSize(imageMeta.size)} ·{' '}
                    {imageMeta.mimeType.replace('image/', '').toUpperCase()}
                  </span>
                  <button
                    type="button"
                    id="food-photo-clear"
                    onClick={clearPhoto}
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

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-0.5">
            <span className="text-[10px] text-slate-500">Приём пищи</span>
            <select
              value={mealType}
              onChange={(event) => setMealType(event.target.value as LoggedMealItem['mealType'])}
              className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1.5 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              {Object.entries(MEAL_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-0.5">
            <span className="text-[10px] text-slate-500">Уточнение (необязательно)</span>
            <input
              type="text"
              id="food-photo-hint"
              value={hint}
              onChange={(event) => setHint(event.target.value)}
              placeholder={mode === 'label' ? 'Например, батончик Bombbar' : 'Например, без соуса'}
              className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1.5 text-[11px] text-slate-200 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
            />
          </label>
        </div>

        <button
          type="button"
          id="food-photo-parse"
          onClick={parsePhoto}
          disabled={loading || preparing || !imageDataUrl}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {loading
            ? 'Распознаю…'
            : mode === 'label'
              ? 'Прочитать состав'
              : 'Оценить блюдо'}
        </button>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-[11px] text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {result && (
          <div className="space-y-3 rounded-xl border border-[#223442] bg-[#0b1218] p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {result.label ? (
                  <Package className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Utensils className="h-3.5 w-3.5 text-emerald-400" />
                )}
                {result.label ? 'Состав с упаковки' : 'Оценка блюда'}
              </div>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${CONFIDENCE_STYLES[result.confidence]}`}
              >
                уверенность: {CONFIDENCE_LABELS[result.confidence]}
              </span>
            </div>

            {!result.label && (
              <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-950/20 p-2 text-[10px] leading-snug text-amber-200">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Примерная оценка по фото. Сверьте вес порции и БЖУ — особенно если блюдо с соусом
                  или маслом.
                </span>
              </div>
            )}

            <label className="block space-y-0.5">
              <span className="text-[10px] text-slate-500">
                {result.label ? 'Название продукта' : 'Название блюда'}
              </span>
              <input
                type="text"
                id="food-photo-name"
                value={result.meal.name}
                onChange={(event) => updateMeal({ name: event.target.value })}
                className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1.5 text-[11px] font-bold text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </label>

            {result.label && (
              <div className="space-y-1.5">
                <div className="text-[10px] text-slate-500">
                  На упаковке: {BASIS_LABELS[result.label.basis]}
                  {result.label.servingGrams ? ` · порция ${result.label.servingGrams} г` : ''}
                  {result.label.packageGrams ? ` · упаковка ${result.label.packageGrams} г` : ''}
                  {' · '}пересчитано на 100 г
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {(
                    [
                      ['calories', 'Ккал'],
                      ['protein', 'Б'],
                      ['fat', 'Ж'],
                      ['carbs', 'У'],
                      ['fiber', 'Кл.'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="space-y-0.5">
                      <span className="text-[10px] text-slate-500">{label} / 100 г</span>
                      <input
                        type="number"
                        min={0}
                        step={key === 'calories' ? 1 : 0.1}
                        value={result.label!.per100g[key]}
                        onChange={(event) =>
                          updatePer100({
                            [key]:
                              key === 'calories'
                                ? Math.max(0, Math.round(Number(event.target.value) || 0))
                                : Math.max(0, round1(Number(event.target.value) || 0)),
                          })
                        }
                        className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-1 py-1 text-[10px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500">Порция в дневник, г</span>
                <input
                  type="number"
                  id="food-photo-grams"
                  min={1}
                  value={result.meal.grams}
                  onChange={(event) => changeGrams(Number(event.target.value))}
                  className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                />
              </label>
              <div className="space-y-0.5">
                <span className="text-[10px] text-slate-500">Итого в порции</span>
                <div className="rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1 text-[11px] font-mono text-slate-300">
                  {result.meal.calories} ккал · Б {result.meal.protein} · Ж {result.meal.fat} · У{' '}
                  {result.meal.carbs}
                </div>
              </div>
            </div>

            {!result.label && (
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ['calories', 'Ккал'],
                    ['protein', 'Б'],
                    ['fat', 'Ж'],
                    ['carbs', 'У'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">{label}</span>
                    <input
                      type="number"
                      min={0}
                      step={key === 'calories' ? 1 : 0.1}
                      value={result.meal[key]}
                      onChange={(event) =>
                        updateMeal({
                          [key]:
                            key === 'calories'
                              ? Math.max(0, Math.round(Number(event.target.value) || 0))
                              : Math.max(0, round1(Number(event.target.value) || 0)),
                        })
                      }
                      className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-1.5 py-1 text-[10px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                    />
                  </label>
                ))}
              </div>
            )}

            <label className="flex items-center gap-2 text-[10px] text-slate-300">
              <input
                type="checkbox"
                id="food-photo-save-base"
                checked={result.meal.saveToBase === true}
                onChange={(event) => updateMeal({ saveToBase: event.target.checked })}
                className="h-3.5 w-3.5 accent-emerald-500"
              />
              Сохранить «{result.meal.name}» в мою базу продуктов
            </label>

            {result.notes && (
              <div className="rounded-lg border border-[#223442] bg-[#0d151c] p-2 text-[10px] leading-relaxed text-slate-400">
                {result.notes}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-[#1d2938] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#18232f] px-3 py-2 text-[11px] font-semibold text-slate-300 hover:text-slate-100"
          >
            Отмена
          </button>
          <button
            type="button"
            id="food-photo-apply"
            onClick={applyResult}
            disabled={!result || !result.meal.name.trim()}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-[11px] font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            В дневник за {date}
          </button>
        </div>
      </div>
    </div>
  );
};
