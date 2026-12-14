import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Dumbbell, HeartPulse, Layers, Plus, Search, X } from 'lucide-react';
import type { ProgressVariant, ProgressVariantKind } from '../types';
import {
  bodyweightInfoFor,
  canonicalExerciseKey,
  progressVariantMatchesName,
} from '../lib/progress';

interface ProgressVariantPickerProps {
  variants: ProgressVariant[];
  /** Текст в поле поиска или выбранное название. */
  value: string;
  selectedVariantId?: string;
  onChange: (text: string) => void;
  onSelect: (variant: ProgressVariant) => void;
  onCreate?: (name: string, kind: ProgressVariantKind) => ProgressVariant | undefined;
  label?: string;
  placeholder?: string;
  inputId?: string;
  listId?: string;
  kindFilter?: ProgressVariantKind[];
  allowCreate?: boolean;
  compact?: boolean;
  /** Текст, если поиск ничего не нашёл. */
  emptyMessage?: string;
}

const KIND_LABELS: Record<ProgressVariantKind, string> = {
  strength: 'Силовые',
  bodyweight: 'Своё тело',
  cardio: 'Кардио',
  complex: 'Комплексы',
};

const KIND_ICONS: Record<ProgressVariantKind, React.ReactNode> = {
  strength: <Dumbbell className="h-3.5 w-3.5" />,
  bodyweight: <Layers className="h-3.5 w-3.5" />,
  cardio: <HeartPulse className="h-3.5 w-3.5" />,
  complex: <Layers className="h-3.5 w-3.5" />,
};

export const ProgressVariantPicker: React.FC<ProgressVariantPickerProps> = ({
  variants,
  value,
  selectedVariantId,
  onChange,
  onSelect,
  onCreate,
  label = 'Упражнение',
  placeholder = 'Начните вводить название',
  inputId = 'progress-variant-search',
  listId = 'progress-variant-list',
  kindFilter,
  allowCreate = true,
  compact = false,
  emptyMessage = 'Ничего не найдено',
}) => {
  const [open, setOpen] = useState(false);
  const [searchActive, setSearchActive] = useState(false);
  const [filter, setFilter] = useState<ProgressVariantKind | 'all'>('all');
  const [pendingCreate, setPendingCreate] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const kindFilterKey = (kindFilter || []).join('|');

  useEffect(() => {
    setFilter('all');
  }, [kindFilterKey]);

  useEffect(() => {
    if (!open) return;
    const handle = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setSearchActive(false);
        setPendingCreate(null);
      }
    };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, [open]);

  // Пока пользователь не начал печатать, показываем весь список графиков.
  const search = searchActive ? value.trim().toLowerCase() : '';
  const kinds = kindFilter && kindFilter.length > 0 ? kindFilter : undefined;

  const results = useMemo(() => {
    const list = variants.filter((variant) => {
      if (kinds && !kinds.includes(variant.kind)) return false;
      if (filter !== 'all' && variant.kind !== filter) return false;
      if (!search) return true;
      const haystack = [variant.name, ...(variant.aliases || [])].join(' ').toLowerCase();
      return haystack.includes(search);
    });
    return list
      .sort((a, b) => {
        const aExact = canonicalExerciseKey(a.name) === canonicalExerciseKey(value);
        const bExact = canonicalExerciseKey(b.name) === canonicalExerciseKey(value);
        if (aExact !== bExact) return aExact ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [variants, search, filter, kinds, value]);

  const exact = (kinds ? variants.filter((variant) => kinds.includes(variant.kind)) : variants).find(
    (variant) => progressVariantMatchesName(variant, value),
  );
  const selected = variants.find((variant) => variant.id === selectedVariantId) || exact;
  const canCreate =
    allowCreate &&
    Boolean(value.trim()) &&
    !exact;

  const createKind: ProgressVariantKind = kinds
    ? kinds.length === 1
      ? kinds[0]
      : bodyweightInfoFor(value) && kinds.includes('bodyweight')
        ? 'bodyweight'
        : kinds[0]
    : bodyweightInfoFor(value)
      ? 'bodyweight'
      : 'strength';

  const handleCreate = () => {
    if (!onCreate || !value.trim()) return;
    const created = onCreate(value.trim(), createKind);
    if (created) {
      onSelect(created);
      onChange(created.name);
    }
    setPendingCreate(null);
    setOpen(false);
  };

  const accent =
    selected?.kind === 'cardio'
      ? 'text-cyan-300 border-cyan-500/40 bg-cyan-500/10'
      : selected?.kind === 'complex'
        ? 'text-violet-300 border-violet-500/40 bg-violet-500/10'
        : 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10';

  return (
    <div ref={rootRef} className="relative">
      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
        {label}
      </span>
      <div
        className={`flex items-center gap-2 rounded-xl border bg-[#18232f] px-3 ${
          open ? 'border-emerald-500' : 'border-[#263546]'
        } ${compact ? 'py-1.5' : 'py-2'}`}
      >
        <Search className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          autoComplete="off"
          value={value}
          onFocus={() => {
            setOpen(true);
            setSearchActive(false);
          }}
          onClick={() => {
            setOpen(true);
            setSearchActive(false);
          }}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
            setSearchActive(true);
            setPendingCreate(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (results[0] && results[0].name.toLowerCase() !== value.trim().toLowerCase()) {
                onSelect(results[0]);
                onChange(results[0].name);
                setOpen(false);
                setSearchActive(false);
              } else if (canCreate) {
                setPendingCreate(value.trim());
              }
            }
            if (event.key === 'Escape') {
              setOpen(false);
              setSearchActive(false);
              setPendingCreate(null);
            }
          }}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-slate-100 outline-none placeholder:text-slate-500"
        />
        {value && (
          <button
            type="button"
            aria-label="Очистить"
            onClick={() => {
              onChange('');
              setOpen(true);
              setSearchActive(false);
              setPendingCreate(null);
            }}
            className="rounded p-0.5 text-slate-500 hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        {selected && (
          <span className={`hidden shrink-0 items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[10px] font-bold sm:inline-flex ${accent}`}>
            {KIND_ICONS[selected.kind]}
            {KIND_LABELS[selected.kind]}
          </span>
        )}
      </div>

      {open && (
        <div
          id={listId}
          className="absolute z-40 mt-1 w-full overflow-hidden rounded-xl border border-[#2a3b4d] bg-[#0f171f] shadow-2xl shadow-black/60"
        >
          {!compact && variants.length > 6 && (
            <div className="flex flex-wrap gap-1 border-b border-[#1c2836] p-1.5">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                  filter === 'all' ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Все
              </button>
              {(kinds || (Object.keys(KIND_LABELS) as ProgressVariantKind[])).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setFilter(kind)}
                  className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                    filter === kind ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {KIND_LABELS[kind]}
                </button>
              ))}
            </div>
          )}

          <div className="max-h-52 overflow-y-auto py-1">
            {results.map((variant) => {
              const active = variant.id === selectedVariantId || progressVariantMatchesName(variant, value);
              return (
                <button
                  key={variant.id}
                  type="button"
                  onClick={() => {
                    onSelect(variant);
                    onChange(variant.name);
                    setOpen(false);
                    setSearchActive(false);
                    setPendingCreate(null);
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs ${
                    active ? 'bg-emerald-500/12 text-emerald-200' : 'text-slate-300 hover:bg-[#16222d]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 text-slate-500">{KIND_ICONS[variant.kind]}</span>
                    <span className="truncate font-semibold">{variant.name}</span>
                    {variant.isCustom && (
                      <span className="rounded bg-violet-500/15 px-1 py-0.5 text-[10px] font-bold text-violet-300">
                        свой
                      </span>
                    )}
                  </span>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                </button>
              );
            })}
            {results.length === 0 && !canCreate && (
              <div className="px-3 py-3 text-center text-[11px] text-slate-500">
                {emptyMessage}
              </div>
            )}
          </div>

          {pendingCreate ? (
            <div className="border-t border-amber-500/25 bg-amber-500/8 p-2.5">
              <p className="text-[11px] font-semibold text-amber-100">
                Создать этот вариант в прогрессе?
              </p>
              <p className="mt-0.5 truncate text-[10px] text-amber-200/70">«{pendingCreate}»</p>
              <div className="mt-2 flex gap-1.5">
                <button
                  type="button"
                  id="progress-variant-create-confirm"
                  onClick={handleCreate}
                  className="flex-1 rounded-lg bg-amber-400 px-2 py-1.5 text-[10px] font-bold text-slate-950"
                >
                  Создать
                </button>
                <button
                  type="button"
                  onClick={() => setPendingCreate(null)}
                  className="flex-1 rounded-lg border border-[#31404f] px-2 py-1.5 text-[10px] font-bold text-slate-300"
                >
                  Отмена
                </button>
              </div>
            </div>
          ) : canCreate ? (
            <button
              type="button"
              id="progress-variant-create"
              onClick={() => setPendingCreate(value.trim())}
              className="flex w-full items-center gap-2 border-t border-[#1c2836] px-3 py-2 text-left text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/10"
            >
              <Plus className="h-3.5 w-3.5" />
              Создать «{value.trim()}»
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
};
