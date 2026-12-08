import React, { useMemo, useState } from 'react';
import { Check, GitMerge, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { ProgressVariant, ProgressVariantKind } from '../types';

interface ProgressVariantManagerProps {
  isOpen: boolean;
  onClose: () => void;
  variants: ProgressVariant[];
  onCreate: (name: string, kind: ProgressVariantKind) => ProgressVariant | undefined;
  onRename: (id: string, name: string) => void;
  onMerge: (targetId: string, sourceId: string) => void;
}

const KIND_LABELS: Record<ProgressVariantKind, string> = {
  strength: 'Силовое',
  bodyweight: 'Своё тело',
  cardio: 'Кардио',
  complex: 'Комплекс',
};

export const ProgressVariantManager: React.FC<ProgressVariantManagerProps> = ({
  isOpen,
  onClose,
  variants,
  onCreate,
  onRename,
  onMerge,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ProgressVariantKind | 'all'>('all');
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<ProgressVariantKind>('strength');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [mergeSourceId, setMergeSourceId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return variants
      .filter((variant) => filter === 'all' || variant.kind === filter)
      .filter(
        (variant) =>
          !query ||
          variant.name.toLowerCase().includes(query) ||
          (variant.aliases || []).some((alias) => alias.toLowerCase().includes(query)),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [variants, search, filter]);

  if (!isOpen) return null;

  return (
    <div
      id="progress-variant-manager"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#253342] bg-[#12181f] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-100">Реестр вариантов</h3>
            <p className="text-[11px] text-slate-400">
              Создавайте, переименовывайте и объединяйте упражнения. История остаётся на месте.
            </p>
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

        <div className="mb-2 flex items-center gap-2 rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2">
          <Search className="h-3.5 w-3.5 text-slate-500" />
          <input
            id="progress-variant-manager-search"
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Найти вариант"
            className="min-w-0 flex-1 bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
          />
        </div>

        <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-bold ${
              filter === 'all' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-[#141d26] text-slate-400'
            }`}
          >
            Все ({variants.length})
          </button>
          {(Object.keys(KIND_LABELS) as ProgressVariantKind[]).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => setFilter(kind)}
              className={`shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-bold ${
                filter === kind ? 'bg-emerald-500/20 text-emerald-300' : 'bg-[#141d26] text-slate-400'
              }`}
            >
              {KIND_LABELS[kind]}
            </button>
          ))}
        </div>

        <div className="mb-3 rounded-xl border border-[#223040] bg-[#0e151c] p-2.5">
          <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Новый вариант
          </div>
          <div className="flex gap-1.5">
            <input
              id="progress-variant-new-name"
              type="text"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="Название"
              className="min-w-0 flex-1 rounded-lg border border-[#263546] bg-[#18232f] px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500"
            />
            <select
              value={newKind}
              onChange={(event) => setNewKind(event.target.value as ProgressVariantKind)}
              className="rounded-lg border border-[#263546] bg-[#18232f] px-1.5 py-1.5 text-[10px] text-slate-200 outline-none"
            >
              {(Object.keys(KIND_LABELS) as ProgressVariantKind[]).map((kind) => (
                <option key={kind} value={kind}>
                  {KIND_LABELS[kind]}
                </option>
              ))}
            </select>
            <button
              type="button"
              id="progress-variant-add"
              onClick={() => {
                const name = newName.trim();
                if (!name) return;
                onCreate(name, newKind);
                setNewName('');
              }}
              className="rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[10px] font-bold text-slate-950"
            >
              <Plus className="mx-auto h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="max-h-[45vh] space-y-1.5 overflow-y-auto pr-1">
          {filtered.map((variant) => {
            const editing = editingId === variant.id;
            return (
              <div
                key={variant.id}
                className="rounded-xl border border-[#223040] bg-[#0e151c] p-2.5"
              >
                <div className="flex items-center gap-2">
                  <span className="rounded bg-[#18232f] px-1.5 py-0.5 text-[8px] font-bold uppercase text-slate-400">
                    {KIND_LABELS[variant.kind]}
                  </span>
                  {editing ? (
                    <>
                      <input
                        type="text"
                        value={editName}
                        onChange={(event) => setEditName(event.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-emerald-500/50 bg-[#18232f] px-2 py-1 text-xs font-semibold text-slate-100 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const name = editName.trim();
                          if (name) onRename(variant.id, name);
                          setEditingId(null);
                        }}
                        className="rounded-md bg-emerald-500 p-1 text-slate-950"
                        aria-label="Сохранить название"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-md p-1 text-slate-400"
                        aria-label="Отменить переименование"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-200">
                        {variant.name}
                      </span>
                      {variant.isCustom && (
                        <span className="rounded bg-violet-500/15 px-1 py-0.5 text-[8px] font-bold text-violet-300">
                          свой
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(variant.id);
                          setEditName(variant.name);
                        }}
                        className="rounded-md p-1 text-slate-500 hover:text-emerald-300"
                        aria-label="Переименовать"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMergeSourceId(mergeSourceId === variant.id ? null : variant.id)}
                        className={`rounded-md p-1 ${
                          mergeSourceId === variant.id ? 'text-amber-300' : 'text-slate-500 hover:text-amber-300'
                        }`}
                        aria-label="Объединить с другим"
                        title="Объединить с другим вариантом"
                      >
                        <GitMerge className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>

                {mergeSourceId === variant.id && (
                  <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/8 p-1.5">
                    <span className="text-[9px] font-semibold text-amber-200">Влить в:</span>
                    <select
                      defaultValue=""
                      onChange={(event) => {
                        if (!event.target.value) return;
                        onMerge(event.target.value, variant.id);
                        setMergeSourceId(null);
                      }}
                      className="min-w-0 flex-1 rounded-md border border-[#31404f] bg-[#18232f] px-1.5 py-1 text-[10px] text-slate-200 outline-none"
                    >
                      <option value="">Выберите вариант</option>
                      {variants
                        .filter(
                          (item) =>
                            item.id !== variant.id &&
                            (item.kind === variant.kind ||
                              (item.kind !== 'cardio' && variant.kind !== 'cardio')),
                        )
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="py-8 text-center text-[11px] text-slate-500">Ничего не найдено</div>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between text-[10px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Trash2 className="h-3 w-3" />
            Удаление не нужно: объединяйте варианты, история сохранится.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#1a2532] px-3 py-1.5 text-xs font-bold text-slate-300"
          >
            Готово
          </button>
        </div>
      </div>
    </div>
  );
};
