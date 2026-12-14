import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Dumbbell,
  HeartPulse,
  Layers,
  Plus,
  Sparkles,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ComplexComponent,
  ComplexComponentKind,
  PerformanceEntry,
  ProgressVariant,
  ProgressVariantKind,
  ProgressVariantOptions,
  UserProfile,
} from '../types';
import {
  createProgressVariant,
  formatDuration,
  formatPace,
  paceSecPerKm,
  performanceFormatNote,
  performanceStructureSignature,
  resolveProgressVariantForKinds,
  suggestProgressVariantName,
  todayKey,
} from '../lib/progress';
import type { ParsedEntryDraft } from '../lib/entryParser';
import { AiEntryModal } from './AiEntryModal';
import { ProgressNumberStepper } from './ProgressNumberStepper';
import { ProgressVariantPicker } from './ProgressVariantPicker';

interface PerformanceEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  user?: UserProfile;
  variants: ProgressVariant[];
  initialVariantId?: string;
  initialDraft?: ParsedEntryDraft;
  onCreateVariant?: (
    name: string,
    kind: ProgressVariantKind,
    options?: ProgressVariantOptions,
  ) => ProgressVariant | undefined;
  onSave: (entry: PerformanceEntry, variant: ProgressVariant) => void;
}

interface ComponentDraft {
  id: string;
  kind: ComplexComponentKind;
  name: string;
  volumeMode: 'sets' | 'total';
  sets: string;
  reps: string;
  totalReps: string;
  weight: string;
  addedWeight: string;
  distance: string;
  time: string;
  note: string;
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

const makeComponentDraft = (kind: ComplexComponentKind = 'strength'): ComponentDraft => ({
  id: `cmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  kind,
  name: '',
  volumeMode: 'sets',
  sets: '3',
  reps: '10',
  totalReps: '50',
  weight: '',
  addedWeight: '',
  distance: '',
  time: '',
  note: '',
});

const componentSummary = (component: ComplexComponent): string => {
  if (component.kind === 'cardio') {
    const distance = component.distanceM ? `${component.distanceM} м` : '';
    const time = component.timeSeconds ? formatDuration(component.timeSeconds) : '';
    return [distance, time].filter(Boolean).join(' · ') || 'кардио';
  }
  const volume = component.sets
    ? `${component.sets} × ${component.reps || 1}`
    : `${component.totalReps || component.reps || 1} повт.`;
  const weight =
    component.kind === 'bodyweight'
      ? component.addedWeightKg
        ? ` + ${component.addedWeightKg} кг`
        : ''
      : component.weightKg
        ? ` · ${component.weightKg} кг`
        : '';
  return `${volume}${weight}`;
};

const COMPONENT_LABELS: Record<ComplexComponentKind, string> = {
  strength: 'Силовое',
  bodyweight: 'Своё тело',
  cardio: 'Кардио',
};

export const PerformanceEntryModal: React.FC<PerformanceEntryModalProps> = ({
  isOpen,
  onClose,
  user,
  variants,
  initialVariantId,
  initialDraft,
  onCreateVariant,
  onSave,
}) => {
  const [kind, setKind] = useState<'cardio' | 'complex'>('cardio');
  const [variantId, setVariantId] = useState<string | undefined>();
  const [name, setName] = useState('');
  const [dateKey, setDateKey] = useState(todayKey());
  const [timeText, setTimeText] = useState('');
  const [distanceText, setDistanceText] = useState('');
  const [rounds, setRounds] = useState(1);
  const [note, setNote] = useState('');
  const [components, setComponents] = useState<ComplexComponent[]>([]);
  const [componentDraft, setComponentDraft] = useState<ComponentDraft>(() =>
    makeComponentDraft('strength'),
  );
  const [error, setError] = useState('');
  const [pendingCreateName, setPendingCreateName] = useState<string | null>(null);
  const [pendingSignature, setPendingSignature] = useState<string | undefined>();
  const [pendingFormatNote, setPendingFormatNote] = useState<string | undefined>();
  const [manualVariantId, setManualVariantId] = useState<string | undefined>();
  const [aiOpen, setAiOpen] = useState(false);

  const kindVariants = useMemo(
    () => variants.filter((variant) => variant.kind === kind),
    [variants, kind],
  );

  const selectedVariant = resolveProgressVariantForKinds(variants, variantId || name, [
    kind,
  ]);
  const paceUnit = selectedVariant?.paceUnit || 'min_km';

  useEffect(() => {
    if (!isOpen) return;
    const initial = resolveProgressVariantForKinds(variants, initialVariantId, [
      'cardio',
      'complex',
    ]);
    const startKind: 'cardio' | 'complex' = initial?.kind === 'complex' ? 'complex' : 'cardio';
    const first = variants.find((variant) => variant.kind === startKind);
    const start = initial || first;
    setKind(startKind);
    setVariantId(start?.id);
    setName(start?.name || '');
    setDateKey(todayKey());
    setTimeText('');
    setDistanceText('');
    setRounds(1);
    setNote('');
    setComponents([]);
    setComponentDraft(makeComponentDraft('strength'));
    setError('');
    setPendingCreateName(null);
    setPendingSignature(undefined);
    setPendingFormatNote(undefined);
    setManualVariantId(undefined);
    setAiOpen(false);
  }, [isOpen]); // форма сбрасывается только при открытии

  // Черновик из ИИ применяем после сброса формы, чтобы поля не перетёрлись.
  useEffect(() => {
    if (!isOpen || !initialDraft) return;
    applyAiDraft(initialDraft);
  }, [isOpen, initialDraft]);

  const timeSeconds = parseClock(timeText);
  const distanceM = Math.max(0, Number(distanceText.replace(',', '.')) || 0) * 1000;
  const pace = kind === 'cardio' && timeSeconds > 0 && distanceM > 0
    ? paceSecPerKm(timeSeconds, distanceM)
    : undefined;
  const paceLabel = pace
    ? formatPace(
        paceUnit === 'min_100m' ? Math.round((pace / 10) * 10) / 10 : pace,
        paceUnit,
      )
    : '—';

  // Структура текущего черновика: нужна, чтобы не смешивать разные форматы
  // комплекса с одинаковым названием и не терять улучшение повторов.
  const currentDraft: PerformanceEntry = {
    id: 'draft',
    variantId: '',
    variantName: name.trim(),
    kind: kind === 'complex' ? 'complex' : 'cardio',
    date: dateKey,
    timeSeconds: timeSeconds > 0 ? timeSeconds : undefined,
    distanceM: kind === 'cardio' && distanceM > 0 ? distanceM : undefined,
    rounds: rounds > 1 ? rounds : undefined,
    components: kind === 'complex' && components.length > 0 ? components : undefined,
    source: 'manual',
    createdAt: '',
  };
  const currentSignature = performanceStructureSignature(currentDraft);
  const currentFormatNote = performanceFormatNote(currentDraft);

  const valid =
    Boolean(name.trim()) &&
    Boolean(dateKey) &&
    (kind === 'complex'
      ? timeSeconds > 0 || components.length > 0 || rounds > 1
      : timeSeconds > 0 || distanceM > 0 || rounds > 1);

  if (!isOpen) return null;

  const switchKind = (next: 'cardio' | 'complex') => {
    setKind(next);
    setError('');
    setPendingCreateName(null);
    setPendingSignature(undefined);
    setPendingFormatNote(undefined);
    setManualVariantId(undefined);
    const first = variants.find((variant) => variant.kind === next);
    setVariantId(first?.id);
    setName(first?.name || '');
    if (next === 'cardio') setComponents([]);
    setComponentDraft(makeComponentDraft(next === 'complex' ? 'strength' : 'cardio'));
  };

  const addComponent = () => {
    const draftName = componentDraft.name.trim();
    if (!draftName) {
      setError('Укажите название упражнения в блоке комплекса.');
      return;
    }
    const sets = Math.max(0, Math.round(Number(componentDraft.sets) || 0));
    const reps = Math.max(0, Math.round(Number(componentDraft.reps) || 0));
    const totalReps = Math.max(0, Math.round(Number(componentDraft.totalReps) || 0));
    const weight = Math.max(0, Number(componentDraft.weight.replace(',', '.')) || 0);
    const addedWeight = Math.max(0, Number(componentDraft.addedWeight.replace(',', '.')) || 0);
    const distance = Math.max(0, Number(componentDraft.distance.replace(',', '.')) || 0);
    const componentTime = parseClock(componentDraft.time);

    if (
      componentDraft.kind !== 'cardio' &&
      componentDraft.volumeMode === 'sets' &&
      (sets <= 0 || reps <= 0)
    ) {
      setError('Для силового блока укажите подходы и повторения.');
      return;
    }
    if (
      componentDraft.kind !== 'cardio' &&
      componentDraft.volumeMode === 'total' &&
      totalReps <= 0
    ) {
      setError('Укажите общее количество повторений.');
      return;
    }
    if (componentDraft.kind === 'cardio' && distance <= 0 && componentTime <= 0) {
      setError('Для кардио-блока укажите дистанцию или время.');
      return;
    }

    const component: ComplexComponent = {
      id: componentDraft.id,
      kind: componentDraft.kind,
      name: draftName,
      note: componentDraft.note.trim() || undefined,
    };
    if (componentDraft.kind === 'cardio') {
      if (distance > 0) component.distanceM = Math.round(distance * (distance < 100 ? 1000 : 1));
      if (componentTime > 0) component.timeSeconds = componentTime;
    } else {
      if (componentDraft.volumeMode === 'sets') {
        component.sets = sets;
        component.reps = reps;
      } else {
        component.totalReps = totalReps;
      }
      if (componentDraft.kind === 'bodyweight') {
        if (addedWeight > 0) component.addedWeightKg = addedWeight;
      } else if (weight > 0) {
        component.weightKg = weight;
      }
    }
    setComponents((prev) => [...prev, component]);
    setComponentDraft(makeComponentDraft(componentDraft.kind));
    setError('');
  };

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid) {
      setError(
        kind === 'complex'
          ? 'Укажите название и добавьте хотя бы один блок или общее время.'
          : 'Укажите название и хотя бы одну метрику: время, дистанцию или раунды.',
      );
      return;
    }
    const manual = manualVariantId
      ? variants.find((variant) => variant.id === manualVariantId)
      : undefined;
    if (manual) {
      saveWithVariant(manual);
      return;
    }
    const variant = resolveProgressVariantForKinds(variants, name, [kind]);
    if (!variant) {
      setError('');
      setPendingCreateName(name.trim());
      setPendingSignature(currentSignature);
      setPendingFormatNote(currentFormatNote);
      return;
    }
    if (
      kind === 'complex' &&
      variant.signature &&
      currentSignature &&
      variant.signature !== currentSignature
    ) {
      // Базовое имя занято другим форматом — предлагаем отдельный вариант.
      setError('');
      setPendingCreateName(
        suggestProgressVariantName(name.trim(), currentFormatNote, variants, kind),
      );
      setPendingSignature(currentSignature);
      setPendingFormatNote(currentFormatNote);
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
      components: entryKind === 'complex' && components.length > 0 ? components : undefined,
      note: note.trim() || undefined,
      source: 'manual',
      createdAt: new Date().toISOString(),
    };
    onSave(entry, variant);
    onClose();
  };

  const confirmCreateVariant = () => {
    if (!pendingCreateName) return;
    const options: ProgressVariantOptions = {
      signature: pendingSignature,
      formatNote: pendingFormatNote,
    };
    const created = onCreateVariant
      ? onCreateVariant(pendingCreateName, kind, options)
      : createProgressVariant(pendingCreateName, kind, options);
    if (!created) {
      setError('Не удалось создать вариант. Попробуйте другое название.');
      return;
    }
    setVariantId(created.id);
    setName(created.name);
    setPendingCreateName(null);
    setPendingSignature(undefined);
    setPendingFormatNote(undefined);
    saveWithVariant(created);
  };

  const applyAiDraft = (draft: ParsedEntryDraft) => {
    const nextKind: 'cardio' | 'complex' =
      draft.kind === 'complex' || (draft.components || []).length > 0 ? 'complex' : 'cardio';
    setKind(nextKind);
    const suggestedName =
      draft.variantName ||
      draft.title ||
      (draft.components || [])
        .map((component) => component.name)
        .filter(Boolean)
        .slice(0, 3)
        .join(' + ') ||
      (nextKind === 'complex' ? 'Комплекс' : 'Кардио');
    setName(suggestedName);
    setVariantId(undefined);
    setManualVariantId(undefined);
    setPendingCreateName(null);
    setPendingSignature(undefined);
    setPendingFormatNote(undefined);
    if (draft.date) setDateKey(draft.date);
    setTimeText(draft.timeSeconds ? formatDuration(draft.timeSeconds) : '');
    setDistanceText(draft.distanceM ? String(Math.round((draft.distanceM / 1000) * 100) / 100) : '');
    setRounds(draft.rounds && draft.rounds > 0 ? draft.rounds : 1);
    setComponents(
      (draft.components || []).map((component, index) => ({
        id: `cmp_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
        kind: component.kind,
        name: component.name,
        sets: component.sets,
        reps: component.reps,
        totalReps: component.totalReps,
        weightKg: component.weightKg,
        addedWeightKg: component.addedWeightKg,
        distanceM: component.distanceM,
        timeSeconds: component.timeSeconds,
        note: component.note,
      })),
    );
    setNote(draft.note || '');
    setError('');
  };

  const componentFields = componentDraft.kind === 'cardio';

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

        {initialDraft && (
          <div className="mb-3 rounded-xl border border-violet-500/30 bg-violet-500/10 p-2.5 text-[11px] leading-relaxed text-violet-100">
            Данные распознаны ИИ. Проверьте состав, время и круги, затем нажмите
            «Сохранить».
          </div>
        )}

        <button
          type="button"
          id="performance-ai-open"
          onClick={() => setAiOpen(true)}
          className="mb-3 flex w-full items-center justify-between gap-2 rounded-xl border border-violet-500/30 bg-violet-500/8 px-3 py-2 text-left text-[11px] font-bold text-violet-200 hover:bg-violet-500/12"
        >
          <span className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" />
            Записать текстом
          </span>
          <span className="text-[10px] font-normal text-violet-300/70">
            «50 подтягиваний, 3 круга, 12:30»
          </span>
        </button>

        <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl border border-[#1e293b] bg-[#0d151c] p-1">
          <button
            type="button"
            onClick={() => switchKind('cardio')}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-bold ${
              kind === 'cardio' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <HeartPulse className="h-3.5 w-3.5" />
            Кардио
          </button>
          <button
            type="button"
            id="performance-kind-complex"
            onClick={() => switchKind('complex')}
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
            key={kind}
            variants={kindVariants}
            value={name}
            selectedVariantId={variantId}
            onChange={(text) => {
              setName(text);
              setVariantId(undefined);
              setManualVariantId(undefined);
              setPendingCreateName(null);
              setPendingSignature(undefined);
              setPendingFormatNote(undefined);
            }}
            onSelect={(variant) => {
              setName(variant.name);
              setVariantId(variant.id);
              setManualVariantId(variant.id);
              setPendingCreateName(null);
              setKind(variant.kind === 'complex' ? 'complex' : 'cardio');
            }}
            onCreate={(createdName, createdKind) => {
              const created = onCreateVariant
                ? onCreateVariant(createdName, createdKind)
                : createProgressVariant(createdName, createdKind);
              return created;
            }}
            kindFilter={[kind]}
            inputId="performance-variant-search"
            listId="performance-variant-list"
            label={kind === 'cardio' ? 'Вид кардио' : 'Название комплекса'}
            placeholder={
              kind === 'cardio'
                ? 'Бег, плавание, велосипед…'
                : 'Начните вводить название комплекса'
            }
          />

          {kindVariants.length === 0 && (
            <div className="rounded-xl border border-dashed border-violet-500/30 bg-violet-500/5 px-3 py-2 text-[10px] leading-relaxed text-violet-200">
              {kind === 'complex'
                ? 'Комплексов пока нет. Введите название выше — оно создастся после сохранения. Ниже можно собрать состав из силовых, своего веса и кардио.'
                : 'Своих видов кардио пока нет. Введите название выше, чтобы добавить первый.'}
            </div>
          )}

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
                {kind === 'complex' ? 'Общее время' : 'Время'}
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
              <span className="mt-0.5 block text-[10px] text-slate-500">мм:сс или ч:мм:сс</span>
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
                  <span className="mt-0.5 block text-[10px] text-slate-500">километры</span>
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
                  <span className="mt-0.5 block text-[10px] text-slate-500">
                    Считается автоматически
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
            <div className="space-y-2 rounded-xl border border-violet-500/25 bg-violet-500/5 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-violet-300">
                  <Layers className="h-3.5 w-3.5" />
                  Состав комплекса
                </span>
                <span className="text-[10px] text-violet-300/70">{components.length} бл.</span>
              </div>

              {components.length > 0 && (
                <div className="space-y-1.5">
                  {components.map((component) => (
                    <div
                      key={component.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-[#2a2a45] bg-[#111827] px-2 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-violet-500/15 px-1 py-0.5 text-[10px] font-bold text-violet-300">
                            {COMPONENT_LABELS[component.kind]}
                          </span>
                          <span className="truncate text-[11px] font-semibold text-slate-200">
                            {component.name}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                          {componentSummary(component)}
                          {component.note ? ` · ${component.note}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Удалить ${component.name}`}
                        onClick={() =>
                          setComponents((prev) =>
                            prev.filter((item) => item.id !== component.id),
                          )
                        }
                        className="rounded p-1 text-slate-500 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-lg border border-[#263546] bg-[#0d151c] p-2">
                <div className="mb-1.5 flex items-center gap-1">
                  {(['strength', 'bodyweight', 'cardio'] as ComplexComponentKind[]).map(
                    (componentKind) => (
                      <button
                        key={componentKind}
                        type="button"
                        onClick={() =>
                          setComponentDraft(makeComponentDraft(componentKind))
                        }
                        className={`rounded px-1.5 py-1 text-[10px] font-bold ${
                          componentDraft.kind === componentKind
                            ? 'bg-violet-500/20 text-violet-300'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {COMPONENT_LABELS[componentKind]}
                      </button>
                    ),
                  )}
                </div>

                <input
                  id="complex-component-name"
                  type="text"
                  list="complex-component-suggestions"
                  value={componentDraft.name}
                  onChange={(event) =>
                    setComponentDraft((prev) => ({ ...prev, name: event.target.value }))
                  }
                  placeholder={
                    componentDraft.kind === 'cardio'
                      ? 'Бег 400 м'
                      : componentDraft.kind === 'bodyweight'
                        ? 'Подтягивания'
                        : 'Жим штанги лёжа'
                  }
                  className="w-full rounded-lg border border-[#263546] bg-[#18232f] px-2 py-1.5 text-[11px] text-slate-100 outline-none focus:border-violet-500"
                />
                <datalist id="complex-component-suggestions">
                  {variants
                    .filter((variant) => variant.kind !== 'complex')
                    .slice(0, 100)
                    .map((variant) => (
                      <option key={variant.id} value={variant.name} />
                    ))}
                </datalist>

                {!componentFields && (
                  <div className="mt-1.5 flex gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setComponentDraft((prev) => ({ ...prev, volumeMode: 'sets' }))
                      }
                      className={`flex-1 rounded px-1.5 py-1 text-[10px] font-bold ${
                        componentDraft.volumeMode === 'sets'
                          ? 'bg-[#223040] text-slate-100'
                          : 'text-slate-500'
                      }`}
                    >
                      Подходы × повторы
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setComponentDraft((prev) => ({ ...prev, volumeMode: 'total' }))
                      }
                      className={`flex-1 rounded px-1.5 py-1 text-[10px] font-bold ${
                        componentDraft.volumeMode === 'total'
                          ? 'bg-[#223040] text-slate-100'
                          : 'text-slate-500'
                      }`}
                    >
                      Всего повторений
                    </button>
                  </div>
                )}

                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  {componentFields ? (
                    <>
                      <label className="block">
                        <span className="text-[10px] uppercase text-slate-500">Дистанция, м</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={componentDraft.distance}
                          onChange={(event) =>
                            setComponentDraft((prev) => ({
                              ...prev,
                              distance: event.target.value,
                            }))
                          }
                          placeholder="400"
                          className="w-full rounded border border-[#263546] bg-[#18232f] px-1.5 py-1 font-mono text-[11px] text-slate-100 outline-none focus:border-violet-500"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] uppercase text-slate-500">Время</span>
                        <input
                          type="text"
                          value={componentDraft.time}
                          onChange={(event) =>
                            setComponentDraft((prev) => ({ ...prev, time: event.target.value }))
                          }
                          placeholder="1:30"
                          className="w-full rounded border border-[#263546] bg-[#18232f] px-1.5 py-1 font-mono text-[11px] text-slate-100 outline-none focus:border-violet-500"
                        />
                      </label>
                    </>
                  ) : componentDraft.volumeMode === 'sets' ? (
                    <>
                      <label className="block">
                        <span className="text-[10px] uppercase text-slate-500">Подходы</span>
                        <input
                          type="number"
                          min={1}
                          value={componentDraft.sets}
                          onChange={(event) =>
                            setComponentDraft((prev) => ({ ...prev, sets: event.target.value }))
                          }
                          className="w-full rounded border border-[#263546] bg-[#18232f] px-1.5 py-1 font-mono text-[11px] text-slate-100 outline-none focus:border-violet-500"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] uppercase text-slate-500">Повторы</span>
                        <input
                          type="number"
                          min={1}
                          value={componentDraft.reps}
                          onChange={(event) =>
                            setComponentDraft((prev) => ({ ...prev, reps: event.target.value }))
                          }
                          className="w-full rounded border border-[#263546] bg-[#18232f] px-1.5 py-1 font-mono text-[11px] text-slate-100 outline-none focus:border-violet-500"
                        />
                      </label>
                    </>
                  ) : (
                    <label className="col-span-2 block">
                      <span className="text-[10px] uppercase text-slate-500">
                        Всего повторений
                      </span>
                      <input
                        type="number"
                        min={1}
                        value={componentDraft.totalReps}
                        onChange={(event) =>
                          setComponentDraft((prev) => ({
                            ...prev,
                            totalReps: event.target.value,
                          }))
                        }
                        className="w-full rounded border border-[#263546] bg-[#18232f] px-1.5 py-1 font-mono text-[11px] text-slate-100 outline-none focus:border-violet-500"
                      />
                    </label>
                  )}

                  {componentDraft.kind === 'strength' && (
                    <label className="block">
                      <span className="text-[10px] uppercase text-slate-500">Вес, кг</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={componentDraft.weight}
                        onChange={(event) =>
                          setComponentDraft((prev) => ({ ...prev, weight: event.target.value }))
                        }
                        placeholder="80"
                        className="w-full rounded border border-[#263546] bg-[#18232f] px-1.5 py-1 font-mono text-[11px] text-slate-100 outline-none focus:border-violet-500"
                      />
                    </label>
                  )}
                  {componentDraft.kind === 'bodyweight' && (
                    <label className="block">
                      <span className="text-[10px] uppercase text-slate-500">Доп. вес, кг</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={componentDraft.addedWeight}
                        onChange={(event) =>
                          setComponentDraft((prev) => ({
                            ...prev,
                            addedWeight: event.target.value,
                          }))
                        }
                        placeholder="0"
                        className="w-full rounded border border-[#263546] bg-[#18232f] px-1.5 py-1 font-mono text-[11px] text-slate-100 outline-none focus:border-violet-500"
                      />
                    </label>
                  )}
                </div>

                <button
                  type="button"
                  id="complex-component-add"
                  onClick={addComponent}
                  className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-lg border border-violet-500/30 bg-violet-500/10 py-2 text-[10px] font-bold text-violet-300 hover:bg-violet-500/15"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Добавить блок
                </button>
              </div>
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
              placeholder={kind === 'complex' ? 'Условия, отдых между кругами' : 'Погода, пульс, самочувствие'}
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

      <AiEntryModal
        isOpen={aiOpen}
        onClose={() => setAiOpen(false)}
        context="performance"
        user={user}
        title="Кардио или комплекс текстом"
        placeholder="Комплекс: 50 подтягиваний, 100 брусьев, 3 круга, общее время 12:30"
        applyLabel="Заполнить форму"
        onApply={applyAiDraft}
      />
    </div>
  );
};
