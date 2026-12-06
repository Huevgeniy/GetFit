import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Plus, Scale, Trophy, X } from 'lucide-react';
import type { PersonalRecord, UserProfile, WorkoutRecord } from '../types';
import { calculateOneRepMax } from '../utils/oneRepMax';
import {
  bodyWeightAt,
  bodyweightInfoFor,
  buildManualWorkoutRecord,
  findMatchingPersonalRecord,
  formatFullDateLabel,
  formatProgressNumber,
  parseRecordNumericValue,
  todayKey,
  type PersonalRecordUpdate,
} from '../lib/progress';
import { ProgressNumberStepper } from './ProgressNumberStepper';

interface ManualResultModalProps {
  isOpen: boolean;
  onClose: () => void;
  user?: UserProfile;
  exerciseNames: string[];
  personalRecords?: PersonalRecord[];
  initialExerciseName?: string;
  onSave: (record: WorkoutRecord, update?: PersonalRecordUpdate) => void;
}

export const ManualResultModal: React.FC<ManualResultModalProps> = ({
  isOpen,
  onClose,
  user,
  exerciseNames,
  personalRecords,
  initialExerciseName,
  onSave,
}) => {
  const names = useMemo(
    () => Array.from(new Set(exerciseNames.map((name) => name.trim()).filter(Boolean))),
    [exerciseNames],
  );

  const [exerciseName, setExerciseName] = useState(initialExerciseName || names[0] || '');
  const [dateKey, setDateKey] = useState(todayKey());
  const [weight, setWeight] = useState(0);
  const [reps, setReps] = useState(5);
  const [note, setNote] = useState('');
  const [bodyWeightKg, setBodyWeightKg] = useState(() => bodyWeightAt(user, Date.now()));
  const [includeBodyweight, setIncludeBodyweight] = useState(false);
  const [factor, setFactor] = useState(1);
  const [updatePr, setUpdatePr] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const startName = initialExerciseName || names[0] || '';
    setExerciseName(startName);
    setDateKey(todayKey());
    setWeight(0);
    setReps(5);
    setNote('');
    setBodyWeightKg(bodyWeightAt(user, Date.now()));
    setUpdatePr(true);
    setError('');
    const info = bodyweightInfoFor(startName);
    setIncludeBodyweight(Boolean(info));
    setFactor(info?.defaultFactor ?? 1);
  }, [isOpen]); // форма сбрасывается только при открытии

  useEffect(() => {
    const info = bodyweightInfoFor(exerciseName);
    if (info) {
      setIncludeBodyweight(true);
      setFactor(info.defaultFactor);
    } else {
      setIncludeBodyweight(false);
    }
  }, [exerciseName]);

  const info = bodyweightInfoFor(exerciseName);
  const effectiveBodyWeight = bodyWeightKg > 0 ? bodyWeightKg : 75;
  const useBodyweight = Boolean(info) && includeBodyweight;
  const load = useBodyweight
    ? Math.round((effectiveBodyWeight * factor + weight) * 10) / 10
    : Math.round(weight * 10) / 10;
  const oneRepMax = load > 0 && reps > 0 ? calculateOneRepMax(load, reps).honestConsensus : 0;
  const matchingRecord = useMemo(
    () => findMatchingPersonalRecord(personalRecords, exerciseName),
    [personalRecords, exerciseName],
  );
  const existingRecordValue = parseRecordNumericValue(matchingRecord);
  const canUpdatePr = Boolean(matchingRecord) && oneRepMax > existingRecordValue + 0.05;

  const valid =
    Boolean(exerciseName.trim()) &&
    Boolean(dateKey) &&
    reps >= 1 &&
    (useBodyweight ? bodyWeightKg > 0 : weight > 0);

  const dateTimestamp = useMemo(() => {
    const parsed = new Date(`${dateKey}T12:00:00`).getTime();
    return Number.isFinite(parsed) ? parsed : Date.now();
  }, [dateKey]);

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

    const record = buildManualWorkoutRecord({
      exerciseName,
      dateKey,
      weight,
      reps,
      note,
      bodyWeightKg,
      bodyweightFactor: factor,
      includeBodyweight: useBodyweight,
    });

    const update: PersonalRecordUpdate | undefined =
      canUpdatePr && updatePr && matchingRecord
        ? {
            recordId: matchingRecord.id,
            value: `${formatProgressNumber(oneRepMax)} кг (1ПМ)`,
            numericValue: Math.round(oneRepMax * 10) / 10,
            note: `Ручной результат от ${formatFullDateLabel(dateTimestamp)}`,
          }
        : undefined;

    onSave(record, update);
    onClose();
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
              <h3 className="text-sm font-bold text-slate-100">Добавить результат</h3>
              <p className="text-[11px] text-slate-400">
                Запись попадёт в историю, прогресс и объём по мышцам.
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
          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Упражнение
            </span>
            <input
              id="manual-result-exercise"
              type="text"
              list="manual-result-exercises"
              value={exerciseName}
              onChange={(event) => setExerciseName(event.target.value)}
              placeholder="Например, жим лёжа или подтягивания"
              className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 text-sm font-semibold text-slate-100 outline-none focus:border-emerald-500"
            />
            <datalist id="manual-result-exercises">
              {names.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </label>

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
                max={100}
                suffix="повт"
                ariaLabel="Повторения результата"
              />
            </div>
          </div>

          {info && (
            <div className="rounded-xl border border-[#223442] bg-[#0d151c] p-3">
              <label className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-200">
                <span className="flex items-center gap-1.5">
                  <Scale className="h-3.5 w-3.5 text-cyan-400" />
                  Учитывать свой вес
                </span>
                <input
                  type="checkbox"
                  checked={includeBodyweight}
                  onChange={(event) => setIncludeBodyweight(event.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              {includeBodyweight && (
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <div>
                    <span className="mb-1 block text-[10px] text-slate-400">Вес тела</span>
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
                  </div>
                  <div>
                    <span className="mb-1 block text-[10px] text-slate-400">Доля веса тела</span>
                    <ProgressNumberStepper
                      id="manual-result-factor"
                      value={Math.round(factor * 100)}
                      onChange={(value) => setFactor(value / 100)}
                      step={5}
                      min={0}
                      max={100}
                      suffix="%"
                      ariaLabel="Доля веса тела"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/30 p-3">
            <div className="flex items-center justify-between text-[11px] text-slate-300">
              <span>Итоговая нагрузка</span>
              <strong className="font-mono text-emerald-300">{formatProgressNumber(load)} кг</strong>
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-300">
              <span>Расчётный 1ПМ</span>
              <strong className="font-mono text-sm text-emerald-300">
                {formatProgressNumber(oneRepMax)} кг
              </strong>
            </div>
            {useBodyweight && (
              <div className="mt-1 text-[10px] text-slate-400">
                {formatProgressNumber(effectiveBodyWeight)} кг × {Math.round(factor * 100)}% +{' '}
                {formatProgressNumber(weight)} кг
              </div>
            )}
          </div>

          {matchingRecord && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-200">
                <Trophy className="h-3.5 w-3.5" />
                Найден личный рекорд
              </div>
              <div className="mt-1 text-[11px] text-slate-300">
                «{matchingRecord.title}» — {matchingRecord.currentBest}
              </div>
              {canUpdatePr ? (
                <label className="mt-2 flex items-start gap-2 text-[11px] text-amber-100">
                  <input
                    id="manual-result-pr"
                    type="checkbox"
                    checked={updatePr}
                    onChange={(event) => setUpdatePr(event.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-amber-500"
                  />
                  <span>
                    Обновить рекорд до {formatProgressNumber(oneRepMax)} кг (1ПМ)
                  </span>
                </label>
              ) : (
                <p className="mt-1 text-[10px] text-slate-400">
                  Новый результат не выше текущего рекорда — запись в прогресс добавится, рекорд
                  останется прежним.
                </p>
              )}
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
              placeholder="Например, после разминки или с паузой"
              className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
            />
          </label>

          {error && <p className="text-[11px] font-semibold text-rose-300">{error}</p>}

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
