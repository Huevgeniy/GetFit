import React, { useEffect, useState } from 'react';
import { Sparkles, Wand2, X } from 'lucide-react';
import type { UserProfile } from '../types';
import { parseEntryWithAi, describeParsedDraft } from '../lib/aiEntry';
import type { EntryParseContext, ParsedEntryDraft } from '../lib/entryParser';
import { hapticImpact, hapticNotify } from '../lib/telegram';

interface AiEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  context: EntryParseContext;
  user?: UserProfile;
  title?: string;
  hint?: string;
  placeholder?: string;
  applyLabel?: string;
  /** Черновик передаётся в форму; сохранение подтверждает человек. */
  onApply: (draft: ParsedEntryDraft, rawText: string) => void;
}

const EXAMPLES: Record<EntryParseContext, string> = {
  progress: 'Жим 80 на 8, три подхода, отдых 2 минуты',
  workout: 'Жим лёжа 80 кг на 8, 3 подхода; присед 100 на 5, 4 подхода',
  record: 'Рекорд: жим 110 кг на 1, 15 марта',
  performance: 'Комплекс: 50 подтягиваний, 100 брусьев, 3 круга, общее время 12:30',
  measurement: 'Вес 82,5, талия 80, грудь 104, бицепс 39',
  inbody: 'Вес 80.5, мышцы 37.2, жир 15.1%, вода 42, белок 12.5, минералы 3.8',
};

export const AiEntryModal: React.FC<AiEntryModalProps> = ({
  isOpen,
  onClose,
  context,
  user,
  title = 'Записать текстом',
  hint = 'Опишите результат обычными словами. ИИ разберёт текст и заполнит форму — проверите перед сохранением.',
  placeholder,
  applyLabel = 'Заполнить форму',
  onApply,
}) => {
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<ParsedEntryDraft | null>(null);
  const [provider, setProvider] = useState<string>('');
  const [fallback, setFallback] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setText('');
    setDraft(null);
    setProvider('');
    setFallback(false);
    setError('');
    setLoading(false);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleParse = async () => {
    if (!text.trim()) {
      setError('Напишите, что нужно записать.');
      return;
    }
    setLoading(true);
    setError('');
    hapticImpact('light');
    const result = await parseEntryWithAi(text, context, user);
    setDraft(result.draft);
    setProvider(result.provider);
    setFallback(result.fallback);
    setLoading(false);
    hapticNotify('success');
    if (!result.draft || result.draft.confidence === 0) {
      setError('Не удалось найти данные. Добавьте числа, упражнения или время.');
    }
  };

  const preview = draft ? describeParsedDraft(draft) : [];

  return (
    <div
      id="ai-entry-modal"
      onClick={(event) => event.stopPropagation()}
      className="fixed inset-0 z-[85] flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center"
    >
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#253342] bg-[#12181f] p-4">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="rounded-xl border border-violet-500/30 bg-violet-500/15 p-2 text-violet-300">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">{title}</h3>
              <p className="text-[10px] leading-snug text-slate-400">{hint}</p>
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

        <textarea
          id="ai-entry-text"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setDraft(null);
          }}
          rows={4}
          placeholder={placeholder || EXAMPLES[context]}
          className="w-full resize-none rounded-xl border border-[#263546] bg-[#18232f] px-3 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-violet-500"
        />

        <div className="mt-1 flex items-center justify-between gap-2">
          <span className="text-[10px] text-slate-500">
            Без подтверждения ничего не сохраняется
          </span>
          <button
            id="ai-entry-analyze"
            type="button"
            onClick={handleParse}
            disabled={loading || !text.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 disabled:opacity-40"
          >
            <Wand2 className="h-3.5 w-3.5" />
            {loading ? 'Разбираю…' : 'Разобрать'}
          </button>
        </div>

        {error && <p className="mt-2 text-[11px] font-semibold text-rose-300">{error}</p>}

        {draft && (
          <div className="mt-3 rounded-xl border border-violet-500/25 bg-violet-500/5 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-violet-300">
                Предпросмотр
              </span>
              <span className="text-[10px] text-slate-500">
                {fallback ? 'локальный разбор' : `ИИ: ${provider}`}
              </span>
            </div>
            {preview.length > 0 ? (
              <ul className="mt-1.5 space-y-1 text-[11px] text-slate-300">
                {preview.map((row, index) => (
                  <li key={`${row}_${index}`} className="flex gap-1.5">
                    <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-violet-400" />
                    <span>{row}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 text-[11px] text-slate-400">
                Данные не распознаны. Попробуйте добавить числа и названия.
              </p>
            )}
            <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
              Это черновик. После нажатия откроется форма с заполненными полями — проверьте
              значения и сохраните вручную.
            </p>
          </div>
        )}

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-[#263546] px-3 py-2 text-xs font-bold text-slate-300 hover:bg-[#1a2532]"
          >
            Отмена
          </button>
          <button
            id="ai-entry-apply"
            type="button"
            disabled={!draft || preview.length === 0}
            onClick={() => {
              if (!draft) return;
              hapticNotify('success');
              onApply(draft, text);
              onClose();
            }}
            className="flex-1 rounded-xl bg-violet-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-violet-400 disabled:opacity-40"
          >
            {applyLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
