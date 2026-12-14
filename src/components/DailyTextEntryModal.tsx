import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Droplets,
  Footprints,
  Loader2,
  Moon,
  Scale,
  Sparkles,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import type {
  DailyTextDraft,
  DailyTextMealDraft,
  FoodItem,
  LoggedMealItem,
  UserProfile,
} from '../types';
import { apiJson } from '../lib/api';

interface DailyTextEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  date: string;
  user: UserProfile;
  customFoods: FoodItem[];
  onApply: (draft: DailyTextDraft) => void;
}

interface ParseDailyResponse {
  success: boolean;
  found?: boolean;
  provider?: string;
  reply?: string;
  draft?: DailyTextDraft;
  error?: string;
}

const MEAL_TYPE_LABELS: Record<LoggedMealItem['mealType'], string> = {
  breakfast: 'Завтрак',
  lunch: 'Обед',
  dinner: 'Ужин',
  snack: 'Перекус',
};

const SOURCE_LABELS: Record<DailyTextMealDraft['source'], string> = {
  saved: 'из моих блюд',
  base: 'из базы',
  estimated: 'новый продукт · БЖУ оценены',
};

const num = (value: unknown, fallback = 0): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const round1 = (value: number): number => Math.round(value * 10 + 1e-9) / 10;

const normalizeMeal = (meal: DailyTextMealDraft): DailyTextMealDraft => ({
  ...meal,
  name: meal.name.trim(),
  grams: Math.max(1, Math.round(num(meal.grams, 100))),
  calories: Math.max(0, Math.round(num(meal.calories))),
  protein: Math.max(0, round1(num(meal.protein))),
  fat: Math.max(0, round1(num(meal.fat))),
  carbs: Math.max(0, round1(num(meal.carbs))),
  fiber: Math.max(0, round1(num(meal.fiber))),
});

export const DailyTextEntryModal: React.FC<DailyTextEntryModalProps> = ({
  isOpen,
  onClose,
  date,
  user,
  customFoods,
  onApply,
}) => {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  const [draft, setDraft] = useState<DailyTextDraft | null>(null);

  // Знакомые блюда подсказываем в пустом поле — так проще вспомнить формат.
  const savedNames = useMemo(
    () => customFoods.map((food) => food.name).filter(Boolean).slice(0, 4),
    [customFoods],
  );

  useEffect(() => {
    if (isOpen) return;
    setText('');
    setLoading(false);
    setError('');
    setReply('');
    setDraft(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const parseText = async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError('Напишите, что съели, сколько спали, выпили воды и прошли шагов.');
      return;
    }
    setLoading(true);
    setError('');
    setReply('');
    try {
      const data = await apiJson<ParseDailyResponse>('/api/ai/parse-daily', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed, userProfile: user }),
      });
      if (!data) {
        setError('Сервер не ответил. Проверьте соединение и попробуйте ещё раз.');
        return;
      }
      if (!data.success || !data.draft) {
        setError(data.error || 'Не удалось разобрать текст.');
        return;
      }
      setDraft(data.draft);
      setReply(data.reply || '');
    } catch {
      setError('Не удалось разобрать текст.');
    } finally {
      setLoading(false);
    }
  };

  const updateMeal = (index: number, patch: Partial<DailyTextMealDraft>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const meals = prev.meals.map((meal, idx) => (idx === index ? { ...meal, ...patch } : meal));
      return { ...prev, meals };
    });
  };

  const changeMealGrams = (index: number, grams: number) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const meals = prev.meals.map((meal, idx) => {
        if (idx !== index) return meal;
        const previous = Math.max(1, meal.grams || 1);
        const next = Math.max(1, Math.round(num(grams, previous)));
        const ratio = next / previous;
        return normalizeMeal({
          ...meal,
          grams: next,
          calories: meal.calories * ratio,
          protein: meal.protein * ratio,
          fat: meal.fat * ratio,
          carbs: meal.carbs * ratio,
          fiber: meal.fiber * ratio,
        });
      });
      return { ...prev, meals };
    });
  };

  const updateSleep = (patch: Partial<NonNullable<DailyTextDraft['sleep']>>) => {
    setDraft((prev) => (prev ? { ...prev, sleep: { ...prev.sleep, ...patch } } : prev));
  };

  const hasContent = Boolean(
    draft &&
      (draft.meals.length > 0 ||
        draft.sleep ||
        draft.waterLiters !== undefined ||
        draft.steps !== undefined ||
        draft.weightKg !== undefined),
  );

  const applyDraft = () => {
    if (!draft) return;
    onApply({
      date: draft.date || date,
      meals: draft.meals.map(normalizeMeal).filter((meal) => meal.name.length > 0),
      ...(draft.sleep
        ? {
            sleep: {
              hours: Math.max(0, Math.min(24, round1(num(draft.sleep.hours, 8)))),
              quality: Math.max(1, Math.min(10, Math.round(num(draft.sleep.quality, 8)))),
              bedtime: draft.sleep.bedtime || '23:30',
              wakeTime: draft.sleep.wakeTime || '07:30',
              ...(draft.sleep.notes ? { notes: draft.sleep.notes } : {}),
            },
          }
        : {}),
      ...(draft.waterLiters !== undefined
        ? { waterLiters: Math.max(0, Math.min(10, round1(num(draft.waterLiters)))) }
        : {}),
      ...(draft.steps !== undefined
        ? { steps: Math.max(0, Math.min(100000, Math.round(num(draft.steps)))) }
        : {}),
      ...(draft.weightKg !== undefined
        ? { weightKg: Math.max(0, Math.min(400, round1(num(draft.weightKg)))) }
        : {}),
      ...(draft.notes ? { notes: draft.notes } : {}),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#233345] bg-[#12181f] p-4 space-y-4">
        <div className="flex items-center justify-between border-b border-[#1d2938] pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            <div>
              <h3 className="text-xs font-bold text-slate-100">Внести текстом</h3>
              <p className="text-[10px] text-slate-500">
                Еда, сон, вода, шаги и вес — одним сообщением
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#18232f] p-1.5 text-slate-400 hover:text-slate-200"
            aria-label="Закрыть"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2">
          <textarea
            id="daily-text-entry-input"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={4}
            placeholder={
              'Например: съел овсянку 80 г с бананом, курицу 200 г и рис 150 г. ' +
              'Выпил 2 л воды, прошёл 9 500 шагов, спал 7,5 ч, вес 81,2 кг.'
            }
            className="w-full resize-none rounded-xl border border-[#263546] bg-[#0d151c] px-3 py-2.5 text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
          />
          {savedNames.length > 0 && (
            <p className="text-[10px] leading-snug text-slate-500">
              Уже в вашей базе: {savedNames.join(', ')}. Эти блюда подставятся с привычной порцией.
            </p>
          )}
          <button
            type="button"
            id="daily-text-entry-parse"
            onClick={parseText}
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {loading ? 'Разбираю…' : 'Разобрать'}
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-[11px] text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {reply && !error && (
          <div className="rounded-xl border border-[#223442] bg-[#0d151c] p-3 text-[11px] leading-relaxed text-slate-300 whitespace-pre-line">
            {reply}
          </div>
        )}

        {draft && (
          <div className="space-y-3">
            {draft.meals.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <Utensils className="h-3.5 w-3.5 text-emerald-400" />
                  Еда
                </div>
                {draft.meals.map((meal, index) => (
                  <div
                    key={`${meal.name}-${index}`}
                    className="space-y-2 rounded-xl border border-[#223442] bg-[#0b1218] p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        {meal.source === 'estimated' ? (
                          <input
                            type="text"
                            value={meal.name}
                            aria-label="Название нового продукта"
                            onChange={(event) => updateMeal(index, { name: event.target.value })}
                            className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1 text-[11px] font-bold text-slate-100 focus:border-emerald-500 focus:outline-none"
                          />
                        ) : (
                          <div className="truncate text-[11px] font-bold text-slate-100">{meal.name}</div>
                        )}
                        <div className="text-[10px] text-slate-500">
                          {MEAL_TYPE_LABELS[meal.mealType]} · {SOURCE_LABELS[meal.source]}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) =>
                            prev
                              ? { ...prev, meals: prev.meals.filter((_, idx) => idx !== index) }
                              : prev,
                          )
                        }
                        className="rounded-lg bg-[#18232f] p-1 text-slate-500 hover:text-rose-300"
                        aria-label={`Убрать ${meal.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-slate-500">Приём</span>
                        <select
                          value={meal.mealType}
                          onChange={(event) =>
                            updateMeal(index, {
                              mealType: event.target.value as LoggedMealItem['mealType'],
                            })
                          }
                          className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                        >
                          {Object.entries(MEAL_TYPE_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-slate-500">Порция, г</span>
                        <input
                          type="number"
                          min={1}
                          value={meal.grams}
                          onChange={(event) => changeMealGrams(index, Number(event.target.value))}
                          className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                        />
                      </label>
                    </div>
                    {meal.source === 'estimated' ? (
                      <>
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
                                value={meal[key]}
                                onChange={(event) =>
                                  updateMeal(index, {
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
                        <label className="flex items-center gap-2 text-[10px] text-slate-300">
                          <input
                            type="checkbox"
                            checked={meal.saveToBase === true}
                            onChange={(event) => updateMeal(index, { saveToBase: event.target.checked })}
                            className="h-3.5 w-3.5 accent-emerald-500"
                          />
                          Сохранить «{meal.name}» в мою базу продуктов
                        </label>
                      </>
                    ) : (
                      <div className="flex flex-wrap gap-2 text-[10px] font-mono text-slate-400">
                        <span>{meal.calories} ккал</span>
                        <span>Б {meal.protein}</span>
                        <span>Ж {meal.fat}</span>
                        <span>У {meal.carbs}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {draft.sleep && (
              <div className="space-y-2 rounded-xl border border-[#223442] bg-[#0b1218] p-2.5">
                <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <Moon className="h-3.5 w-3.5 text-indigo-400" />
                  Сон
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Часов</span>
                    <input
                      type="number"
                      min={0}
                      max={24}
                      step={0.1}
                      value={draft.sleep.hours}
                      onChange={(event) => updateSleep({ hours: Number(event.target.value) })}
                      className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Качество, 1–10</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={draft.sleep.quality}
                      onChange={(event) => updateSleep({ quality: Number(event.target.value) })}
                      className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Лёг</span>
                    <input
                      type="time"
                      value={draft.sleep.bedtime}
                      onChange={(event) => updateSleep({ bedtime: event.target.value })}
                      className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Встал</span>
                    <input
                      type="time"
                      value={draft.sleep.wakeTime}
                      onChange={(event) => updateSleep({ wakeTime: event.target.value })}
                      className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                    />
                  </label>
                </div>
              </div>
            )}

            {(draft.waterLiters !== undefined ||
              draft.steps !== undefined ||
              draft.weightKg !== undefined) && (
              <div className="grid gap-2 sm:grid-cols-3">
                {draft.waterLiters !== undefined && (
                  <label className="space-y-0.5 rounded-xl border border-[#223442] bg-[#0b1218] p-2.5">
                    <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
                      <Droplets className="h-3 w-3" /> Вода, л
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step={0.1}
                      value={draft.waterLiters}
                      onChange={(event) =>
                        setDraft((prev) =>
                          prev ? { ...prev, waterLiters: Number(event.target.value) } : prev,
                        )
                      }
                      className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                    />
                  </label>
                )}
                {draft.steps !== undefined && (
                  <label className="space-y-0.5 rounded-xl border border-[#223442] bg-[#0b1218] p-2.5">
                    <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                      <Footprints className="h-3 w-3" /> Шаги
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={draft.steps}
                      onChange={(event) =>
                        setDraft((prev) =>
                          prev ? { ...prev, steps: Number(event.target.value) } : prev,
                        )
                      }
                      className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                    />
                  </label>
                )}
                {draft.weightKg !== undefined && (
                  <label className="space-y-0.5 rounded-xl border border-[#223442] bg-[#0b1218] p-2.5">
                    <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                      <Scale className="h-3 w-3" /> Вес, кг
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={400}
                      step={0.1}
                      value={draft.weightKg}
                      onChange={(event) =>
                        setDraft((prev) =>
                          prev ? { ...prev, weightKg: Number(event.target.value) } : prev,
                        )
                      }
                      className="w-full rounded-lg border border-[#263546] bg-[#121c26] px-2 py-1 text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                    />
                  </label>
                )}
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
            id="daily-text-entry-apply"
            onClick={applyDraft}
            disabled={!hasContent}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-[11px] font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            Применить
          </button>
        </div>
      </div>
    </div>
  );
};
