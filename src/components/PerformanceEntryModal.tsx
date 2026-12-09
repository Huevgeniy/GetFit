import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, HeartPulse, Layers, Timer, X } from 'lucide-react';
import type {
  PerformanceEntry,
  ProgressVariant,
  ProgressVariantKind,
  UserProfile,
} from '../types';
import {
  createProgressVariant,
  formatDuration,
  formatPace,
  paceSecPerKm,
  resolveProgressVariantForKinds,
  todayKey,
} from '../lib/progress';
import { ProgressNumberStepper } from './ProgressNumberStepper';
import { ProgressVariantPicker } from './ProgressVariantPicker';

interface PerformanceEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  user?: UserProfile;
  variants: ProgressVariant[];
  initialVariantId?: string;
  onCreateVariant?: (name: string, kind: ProgressVariantKind) => ProgressVariant | undefined;
  onSave: (entry: PerformanceEntry, variant: ProgressVariant) => void;
}

const parseClock = (value: string): number => {
  const text = value.trim();
  if (!text) return 0;
  const parts = text.split(':').map((part) => Number(part.replace(',', '.')));
  if (parts.some((part) => !Number.isFinite(part))) return 0;
  if (parts.length === 3) return Math.max(0, Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]));
  if (parts.length === 2) return Math.max(0, Math.round(parts[0] * 60 + parts[1]));
  return Math.max(0, Math.round(Number(text.replace(',', '.')) * 60));
};

export const PerformanceEntryModal: React.FC<PerformanceEntryModalProps> = ({
  isOpen,
  onClose,
  variants,
  initialVariantId,
  onCreateVariant,
  onSave,
}) => {
  const cardioVariants = useMemo(
    () => variants.filter((variant) => variant.kind === 'cardio' || variant.kind === 'complex'),
    [variants],
  );
  const [kind, setKind] = useState<'cardio' | 'complex'>('cardio');
  const [variantId, setVariantId] = useState<string | undefined>();
  const [name, setName] = useState('');
  const [dateKey, setDateKey] = useState(todayKey());
  const [timeText, setTimeText] = useState('');
  const [distanceText, setDistanceText] = useState('');
  const [rounds, setRounds] = useState(1);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [pendingCreateName, setPendingCreateName] = useState<string | null>(null);

  const selectedVariant = resolveProgressVariantForKinds(variants, variantId || name, [
    'cardio',
    'complex',
  ]);
  const paceUnit = selectedVariant?.paceUnit || 'min_km';

  useEffect(() => {
    if (!isOpen) return;
    const initial = resolveProgressVariantForKinds(variants, initialVariantId, [
      'cardio',
      'complex',
    ]);
    const start = initial || cardioVariants[0];
    setKind(start?.kind === 'complex' ? 'complex' : 'cardio');
    setVariantId(start?.id);
    setName(start?.name || '');
    setDateKey(todayKey());
    setTimeText('');
    setDistanceText('');
    setRounds(1);
    setNote('');
    setError('');
    setPendingCreateName(null);
  }, [isOpen]); // форма сбрасывается только при открытии

  const timeSeconds = parseClock(timeText);
  const distanceM = Math.max(0, Number(distanceText.replace(',', '.')) || 0) * 1000;
  const pace = kind === 'cardio' ? paceSecPerKm(timeSeconds, distanceM) : undefined;
  const paceLabel = pace
    ? formatPace(
        paceUnit === 'min_100m'
          ? Math.round((pace / 10) * 10) / 10
          : pace,
        paceUnit,
      )
    : '—';

  const valid = Boolean(name.trim()) && Boolean(dateKey) && (kind === 'complex' ? timeSeconds > 0 : timeSeconds > 0 || distanceM > 0 || rounds > 1);

  if (!isOpen) return null;

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid) {
      setError('Укажите название и хотя бы одну метрику: время, дистанцию или раунды.');
      return;
    }
    const variant = resolveProgressVariantForKinds(variants, variantId || name, [
      'cardio',
      'complex',
    ]);
    if (!variant) {
      setError('');
      setPendingCreateName(name.trim());
      return;
    }
    saveWithVariant(variant);
  };

  const saveWithVariant = (variant: ProgressVariant) => {
    // Вид записи берём у варианта: пользователь мог ввести точное название
    // из другого вида, не выбирая его в списке.
    const entryKind: 'cardio' | 'complex' = variant.kind === 'complex' ? 'complex' : 'cardio';
    const entry: PerformanceEntry = {
      id: `perf_${Date.now()}_${variant.id}`,
      variantId: variant.id,
      variantName: variant.name,
      kind: entryKind,
      date: dateKey,
      timeSeconds: timeSeconds > 0 ? timeSeconds : undefined,
      distanceM: entryKind === 'cardio' && distanceM > 0 ? distanceM : undefined,
      paceSecPerKm: entryKind === 'cardio' ? paceSecPerKm(timeSeconds, distanceM) : undefined,
      rounds: rounds > 1 ? rounds : undefined,
      note: note.trim() || undefined,
      source: 'manual',
      createdAt: new Date().toISOString(),
    };
    onSave(entry, variant);
    onClose();
  };

  const confirmCreateVariant = () => {
    if (!pendingCreateName) return;
    const created = onCreateVariant
      ? onCreateVariant(pendingCreateName, kind)
      : createProgressVariant(pendingCreateName, kind);
    if (!created) {
      setError('Не удалось создать вариант. Попробуйте другое название.');
      return;
    }
    setVariantId(created.id);
    setName(created.name);
    setPendingCreateName(null);
    saveWithVariant(created);
  };

  return (
    <div
      id="performance-entry-modal"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center"
    >
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#253342] bg-[#12181f] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/15 p-2 text-cyan-300">
              <HeartPulse className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">Кардио и комплексы</h3>
              <p className="text-[11px] text-slate-400">
                Время, дистанция, темп, раунды — все метрики сразу.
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

        <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl border border-[#1e293b] bg-[#0d151c] p-1">
          <button
            type="button"
            onClick={() => {
              setKind('cardio');
              setVariantId(undefined);
              setName('');
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-bold ${
              kind === 'cardio' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <HeartPulse className="h-3.5 w-3.5" />
            Кардио
          </button>
          <button
            type="button"
            onClick={() => {
              setKind('complex');
              setVariantId(undefined);
              setName('');
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-bold ${
              kind === 'complex' ? 'bg-violet-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Комплекс
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-3">
          <ProgressVariantPicker
            variants={cardioVariants}
            value={name}
            selectedVariantId={variantId}
            onChange={(text) => {
              setName(text);
              setVariantId(undefined);
            }}
            onSelect={(variant) => {
              setName(variant.name);
              setVariantId(variant.id);
              setKind(variant.kind === 'complex' ? 'complex' : 'cardio');
            }}
            onCreate={(createdName, createdKind) => {
              const created = onCreateVariant
                ? onCreateVariant(createdName, createdKind)
                : createProgressVariant(createdName, createdKind);
              return created;
            }}
            kindFilter={['cardio', 'complex']}
            inputId="performance-variant-search"
            listId="performance-variant-list"
            label={kind === 'cardio' ? 'Вид кардио' : 'Название комплекса'}
            placeholder={kind === 'cardio' ? 'Бег, плавание, велосипед…' : 'Комплекс на время'}
          />

          <label className="block">
            <span className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <Calendar className="h-3 w-3" />
              Дата
            </span>
            <input
              id="performance-date"
              type="date"
              max={todayKey()}
              value={dateKey}
              onChange={(event) => setDateKey(event.target.value)}
              className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 text-sm font-semibold text-slate-100 outline-none focus:border-emerald-500"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {kind === 'complex' ? 'Время комплекса' : 'Время'}
              </span>
              <input
                id="performance-time"
                type="text"
                inputMode="numeric"
                value={timeText}
                onChange={(event) => setTimeText(event.target.value)}
                placeholder="24:10"
                className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 font-mono text-sm font-semibold text-slate-100 outline-none focus:border-emerald-500"
              />
              <span className="mt-0.5 block text-[9px] text-slate-500">мм:сс или ч:мм:сс</span>
            </label>
            <div>
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Раунды
              </span>
              <ProgressNumberStepper
                id="performance-rounds"
                value={rounds}
                onChange={setRounds}
                step={1}
                min={1}
                max={100}
                suffix="раунд"
                ariaLabel="Раунды"
              />
            </div>
          </div>

          {kind === 'cardio' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Дистанция
                  </span>
                  <input
                    id="performance-distance"
                    type="text"
                    inputMode="decimal"
                    value={distanceText}
                    onChange={(event) => setDistanceText(event.target.value)}
                    placeholder="5"
                    className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 font-mono text-sm font-semibold text-slate-100 outline-none focus:border-emerald-500"
                  />
                  <span className="mt-0.5 block text-[9px] text-slate-500">километры</span>
                </label>
                <div>
                  <span className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <Timer className="h-3 w-3" />
                    Темп
                  </span>
                  <div
                    id="performance-pace"
                    className="rounded-xl border border-cyan-500/25 bg-cyan-500/8 px-3 py-2 font-mono text-sm font-bold text-cyan-300"
                  >
                    {paceLabel}
                  </div>
                  <span className="mt-0.5 block text-[9px] text-slate-500">
                    Считается автоматически из времени и дистанции
                  </span>
                </div>
              </div>
              {timeSeconds > 0 && distanceM > 0 && (
                <div className="rounded-xl border border-[#223442] bg-[#0d151c] px-3 py-2 text-[10px] text-slate-400">
                  {formatDuration(timeSeconds)} на {Math.round((distanceM / 1000) * 100) / 100} км ·
                  темп {paceLabel}
                </div>
              )}
            </>
          )}

          {kind === 'complex' && (
            <div className="rounded-xl border border-violet-500/25 bg-violet-500/8 px-3 py-2 text-[10px] leading-snug text-violet-200">
              Комплекс пока без конструктора: название, общее время и заметка. Упражнения можно
              описать в заметке.
            </div>
          )}

          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Заметка
            </span>
            <input
              id="performance-note"
              type="text"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={kind === 'complex' ? 'Состав комплекса, условия' : 'Погода, пульс, самочувствие'}
              className="w-full rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
            />
          </label>

          {pendingCreateName && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-3">
              <p className="text-[11px] font-bold text-amber-100">
                Создать этот вариант в прогрессе?
              </p>
              <p className="mt-0.5 truncate text-[10px] text-amber-200/70">
                «{pendingCreateName}»
              </p>
              <div className="mt-2 flex gap-1.5">
                <button
                  id="performance-create-confirm"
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

          {error && <p className="text-[11px] font-semibold text-rose-300">{error}</p>}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-[#263546] px-3 py-2 text-xs font-bold text-slate-300 hover:bg-[#1a2532]"
            >
              Отмена
            </button>
            <button
              id="performance-save"
              type="submit"
              disabled={!valid}
              className="flex-1 rounded-xl bg-cyan-500 px-3 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-40"
            >
              Сохранить
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
