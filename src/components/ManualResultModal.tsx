import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Plus, Scale, Trophy, X } from 'lucide-react';
import type {
  PersonalRecord,
  ProgressVariant,
  ProgressVariantKind,
  UserProfile,
  WorkoutRecord,
} from '../types';
import {
  bodyWeightAt,
  bodyweightInfoFor,
  bodyweightInfoForVariant,
  buildManualWorkoutRecord,
  createProgressVariant,
  findMatchingPersonalRecord,
  formatProgressNumber,
  progressVariantMatchesName,
  resolveProgressVariantForKinds,
  todayKey,
} from '../lib/progress';
import { ProgressNumberStepper } from './ProgressNumberStepper';
import { ProgressVariantPicker } from './ProgressVariantPicker';

interface ManualResultModalProps {
  isOpen: boolean;
  onClose: () => void;
  user?: UserProfile;
  exerciseNames: string[];
  variants?: ProgressVariant[];
  personalRecords?: PersonalRecord[];
  initialExerciseName?: string;
  onCreateVariant?: (name: string, kind: ProgressVariantKind) => ProgressVariant | undefined;
  onSave: (record: WorkoutRecord, variant: ProgressVariant) => void;
}

export const ManualResultModal: React.FC<ManualResultModalProps> = ({
  isOpen,
  onClose,
  user,
  exerciseNames,
  variants = [],
  personalRecords,
  initialExerciseName,
  onCreateVariant,
  onSave,
}) => {
  const fallbackNames = useMemo(
    () => Array.from(new Set(exerciseNames.map((name) => name.trim()).filter(Boolean))),
    [exerciseNames],
  );
  const [exerciseName, setExerciseName] = useState(initialExerciseName || fallbackNames[0] || '');
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(
    resolveProgressVariantForKinds(variants, initialExerciseName, ['strength', 'bodyweight'])?.id,
  );
  const [dateKey, setDateKey] = useState(todayKey());
  const [weight, setWeight] = useState(0);
  const [reps, setReps] = useState(5);
  const [note, setNote] = useState('');
  const [bodyWeightKg, setBodyWeightKg] = useState(() => bodyWeightAt(user, Date.now()));
  const [error, setError] = useState('');
  const [pendingCreateName, setPendingCreateName] = useState<string | null>(null);

  const selectedVariant =
    variants.find((variant) => variant.id === selectedVariantId) ||
    resolveProgressVariantForKinds(variants, exerciseName, ['strength', 'bodyweight']);
  const info = bodyweightInfoForVariant(selectedVariant) || bodyweightInfoFor(exerciseName);
  const useBodyweight = Boolean(info);
  const bodyweightShare = Math.max(0, info?.defaultFactor ?? 1);
  const effectiveBodyWeight = bodyWeightKg > 0 ? bodyWeightKg : bodyWeightAt(user, Date.now());
  const load = useBodyweight
    ? Math.round((effectiveBodyWeight * bodyweightShare + weight) * 10) / 10
    : Math.round(weight * 10) / 10;

  useEffect(() => {
    if (!isOpen) return;
    const startName = initialExerciseName || fallbackNames[0] || '';
    const variant = resolveProgressVariantForKinds(variants, startName, [
      'strength',
      'bodyweight',
    ]);
    setExerciseName(startName);
    setSelectedVariantId(variant?.id);
    setDateKey(todayKey());
    setWeight(0);
    setReps(5);
    setNote('');
    setBodyWeightKg(bodyWeightAt(user, Date.now()));
    setError('');
    setPendingCreateName(null);
  }, [isOpen]); // форма сбрасывается только при открытии

  useEffect(() => {
    if (!isOpen) return;
    if (!selectedVariantId) return;
    const variant = variants.find((item) => item.id === selectedVariantId);
    if (variant) setBodyWeightKg(bodyWeightAt(user, Date.now()));
  }, [selectedVariantId, isOpen, user, variants]);

  const matchedRecords = useMemo(() => {
    if (!exerciseName.trim()) return [];
    const direct = personalRecords || [];
    const matched = direct.filter(
      (record) =>
        (selectedVariantId && record.variantId === selectedVariantId) ||
        progressVariantMatchesName(
          {
            id: selectedVariantId || 'preview',
            name: exerciseName,
            kind: useBodyweight ? 'bodyweight' : 'strength',
            aliases: [],
            createdAt: '',
          },
          record.title,
        ) ||
        Boolean(findMatchingPersonalRecord([record], exerciseName)),
    );
    return matched;
  }, [personalRecords, exerciseName, selectedVariantId, useBodyweight]);

  const valid =
    Boolean(exerciseName.trim()) &&
    Boolean(dateKey) &&
    reps >= 1 &&
    (useBodyweight ? effectiveBodyWeight > 0 : weight > 0);

  const handleCreateVariant = (name: string, kind: ProgressVariantKind) => {
    if (onCreateVariant) return onCreateVariant(name, kind);
    return createProgressVariant(name, kind);
  };

  if (!isOpen) return null;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid) {
      setError(
        useBodyweight
          ? 'Укажите свой вес, упражнение и повторения.'
          : 'Укажите вес, упражнение и повторения.',
      );
      return;
    }

    const variant = resolveProgressVariantForKinds(variants, exerciseName, [
      'strength',
      'bodyweight',
    ]);
    if (!variant) {
      setError('');
      setPendingCreateName(exerciseName.trim());
      return;
    }
    saveWithVariant(variant);
  };

  const saveWithVariant = (variant: ProgressVariant) => {
    // Информацию о своём весе берём из варианта: после переименования
    // название уже не содержит «подтягивания» или «отжимания».
    const variantInfo = bodyweightInfoForVariant(variant) || bodyweightInfoFor(variant.name);
    const usesBodyweight = Boolean(variantInfo);
    const share = usesBodyweight ? Math.max(0, variantInfo?.defaultFactor ?? 1) : 0;
    const record = buildManualWorkoutRecord({
      exerciseName: variant.name,
      dateKey,
      weight,
      reps,
      note,
      bodyWeightKg: usesBodyweight ? effectiveBodyWeight : undefined,
      bodyweightFactor: share,
      includeBodyweight: usesBodyweight,
      supportsOneRepMax: variantInfo?.supportsOneRepMax !== false,
    });
    record.source = 'manual';
    record.exercises[0].variantId = variant.id;
    onSave(record, variant);
    onClose();
  };

  const confirmCreateVariant = () => {
    if (!pendingCreateName) return;
    const kind = bodyweightInfoFor(pendingCreateName) ? 'bodyweight' : 'strength';
    const created = handleCreateVariant(pendingCreateName, kind);
    if (!created) {
      setError('Не удалось создать вариант. Попробуйте другое название.');
      return;
    }
    setExerciseName(created.name);
    setSelectedVariantId(created.id);
    setPendingCreateName(null);
    saveWithVariant(created);
  };

  return (
    <div
      id="manual-result-modal"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center"
    >
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#253342] bg-[#12181f] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 p-2 text-emerald-300">
              <Plus className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">Добавить рекорд</h3>
              <p className="text-[11px] text-slate-400">
                Один рабочий подход. Рекорды профиля обновятся автоматически.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#1d2938] hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {variants.length > 0 ? (
            <ProgressVariantPicker
              variants={variants}
              value={exerciseName}
              selectedVariantId={selectedVariantId}
              onChange={(text) => {
                setExerciseName(text);
                setSelectedVariantId(undefined);
              }}
              onSelect={(variant) => {
                setExerciseName(variant.name);
                setSelectedVariantId(variant.id);
              }}
              onCreate={handleCreateVariant}
              kindFilter={['strength', 'bodyweight']}
              inputId="manual-result-exercise"
              listId="manual-result-exercise-list"
              label="Упражнение"
              placeholder="Жим лёжа, подтягивания…"
            />
          ) : (
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Упражнение
              </span>
              <input
                id="manual-result-exercise"
                type="text"
                value={exerciseName}
                onChange={(event) => setExerciseName(event.target.value)}
                placeholder="Например, жим лёжа или подтягивания"
                className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 text-sm font-semibold text-slate-100 outline-none focus:border-emerald-500"
              />
            </label>
          )}

          <label className="block">
            <span className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <Calendar className="h-3 w-3" />
              Дата
            </span>
            <input
              id="manual-result-date"
              type="date"
              max={todayKey()}
              value={dateKey}
              onChange={(event) => setDateKey(event.target.value)}
              className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 text-sm font-semibold text-slate-100 outline-none focus:border-emerald-500"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {useBodyweight ? 'Доп. вес' : 'Вес'}
              </span>
              <ProgressNumberStepper
                id="manual-result-weight"
                value={weight}
                onChange={setWeight}
                step={2.5}
                min={0}
                max={600}
                suffix="кг"
                ariaLabel="Вес результата"
              />
            </div>
            <div>
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Повторения
              </span>
              <ProgressNumberStepper
                id="manual-result-reps"
                value={reps}
                onChange={setReps}
                step={1}
                min={1}
                max={200}
                suffix="повт"
                ariaLabel="Повторения результата"
              />
            </div>
          </div>

          {useBodyweight && (
            <div className="rounded-xl border border-[#223442] bg-[#0d151c] p-3">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
                <Scale className="h-3.5 w-3.5 text-cyan-400" />
                Свой вес
              </div>
              <ProgressNumberStepper
                id="manual-result-bodyweight"
                value={bodyWeightKg}
                onChange={setBodyWeightKg}
                step={0.5}
                min={20}
                max={300}
                suffix="кг"
                ariaLabel="Собственный вес"
              />
              <p className="mt-1.5 text-[10px] leading-snug text-slate-500">
                Подставлен ближайший замер или вес из профиля. В поле «Доп. вес» укажите только
                отягощение сверху.
              </p>
            </div>
          )}

          <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-3 py-2">
            <div className="flex items-center justify-between text-[11px] text-slate-300">
              <span>{useBodyweight ? 'Полная нагрузка' : 'Рабочий вес'}</span>
              <strong className="font-mono text-emerald-300">
                {formatProgressNumber(load)} кг × {reps}
              </strong>
            </div>
          </div>

          {pendingCreateName && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-3">
              <p className="text-[11px] font-bold text-amber-100">
                Создать этот вариант в прогрессе?
              </p>
              <p className="mt-0.5 truncate text-[10px] text-amber-200/70">«{pendingCreateName}»</p>
              <div className="mt-2 flex gap-1.5">
                <button
                  id="manual-result-create-confirm"
                  type="button"
                  onClick={confirmCreateVariant}
                  className="flex-1 rounded-lg bg-amber-400 px-2 py-1.5 text-[10px] font-bold text-slate-950"
                >
                  Создать
                </button>
                <button
                  type="button"
                  onClick={() => setPendingCreateName(null)}
                  className="flex-1 rounded-lg border border-[#31404f] px-2 py-1.5 text-[10px] font-bold text-slate-300"
                >
                  Отмена
                </button>
              </div>
            </div>
          )}

          {matchedRecords.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-200">
                <Trophy className="h-3.5 w-3.5" />
                Рекорды профиля для этого варианта
              </div>
              <p className="mt-1 text-[10px] leading-snug text-amber-100/80">
                {matchedRecords.map((record) => record.title).join(', ')}. Обновятся только те, где
                включено автообновление, и только при улучшении.
              </p>
            </div>
          )}

          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Заметка
            </span>
            <input
              id="manual-result-note"
              type="text"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Например, с паузой или после лёгкой разминки"
              className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
            />
          </label>

          {error && <p className="text-[11px] font-semibold text-rose-300">{error}</p>}

          <p className="text-[10px] leading-relaxed text-slate-500">
            Это запись «Добавить результат вручную»: один подход без разминки. Все подходы считаются
            рабочими.
          </p>

          <div className="flex gap-2 pt-1">
            <button
              id="manual-result-cancel"
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-[#263546] px-3 py-2 text-xs font-bold text-slate-300 hover:bg-[#1a2532]"
            >
              Отмена
            </button>
            <button
              id="manual-result-save"
              type="submit"
              disabled={!valid}
              className="flex-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-40"
            >
              Сохранить
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
