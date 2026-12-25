/**
 * «Что проверить?» — подбор тем для личных N=1-исследований.
 *
 * Пользователь пишет интересы, каталог (и, если доступен, ИИ) подбирает
 * карточки. ИИ только переформулирует карточки каталога: без выдуманных
 * цифр, ссылок и обещаний эффекта. Выбранные темы можно запустить пакетом
 * (до 8 исследований) или открыть одну тему в мастере.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Info, RefreshCw, Search, Sparkles } from 'lucide-react';
import type { UserProfile } from '../../types';
import type { LabAppData } from '../../lib/labSources';
import { apiFetch } from '../../lib/api';
import {
  LAB_IDEAS_NOTE,
  LAB_IDEA_CATEGORY_LABELS,
  LAB_PREDICTABILITY_LABELS,
  findLabResearchIdea,
  suggestIdeasByInterests,
  type LabIdeaPredictability,
  type LabResearchIdea,
} from '../../lib/labCatalog';
import { EXPERIMENT_DESIGN_LABELS } from '../../lib/labModel';
import { LabBadge } from './labUi';

export const LAB_IDEAS_INTERESTS_KEY = 'getfit_lab_ideas_interests';
export const LAB_IDEAS_INTERESTS_LIMIT = 2000;
export const LAB_IDEAS_BATCH_LIMIT = 8;

const QUICK_INTERESTS = [
  'сон',
  'сила',
  'восстановление',
  'питание',
  'кофеин',
  'шаги',
  'стресс',
  'цикл тренировок',
];

const PREDICTABILITY_TONES: Record<LabIdeaPredictability, 'cyan' | 'violet' | 'amber'> = {
  well_studied: 'cyan',
  mixed: 'violet',
  individual: 'amber',
};

export interface LabIdeasPanelProps {
  user: UserProfile;
  labData: LabAppData;
  today: string;
  aiAvailable?: boolean;
  onLaunchSelected: (ideas: LabResearchIdea[], bundleTitle?: string) => Promise<void> | void;
  onConfigureIdea: (idea: LabResearchIdea) => void;
  /** Открыть ИИ-композитор с текстом интересов (кнопка «Собрать своё исследование с ИИ»). */
  onOpenAiComposer?: (text: string) => void;
  onNotify?: (text: string, tone?: 'ok' | 'error' | 'info') => void;
}

function readSavedInterests(): string {
  try {
    if (typeof localStorage === 'undefined') return '';
    const saved = localStorage.getItem(LAB_IDEAS_INTERESTS_KEY);
    return typeof saved === 'string' ? saved.slice(0, LAB_IDEAS_INTERESTS_LIMIT) : '';
  } catch {
    return '';
  }
}

function cleanText(value: unknown, fallback: string, max: number): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : fallback;
}

/** Ответ ИИ/сервера содержит только id и тексты — остальное берём из каталога. */
function mergeIdeasWithCatalog(rawList: unknown): LabResearchIdea[] {
  if (!Array.isArray(rawList)) return [];
  const out: LabResearchIdea[] = [];
  const seen = new Set<string>();
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const base = findLabResearchIdea(item.id);
    if (!base || seen.has(base.id)) continue;
    seen.add(base.id);
    out.push({
      ...base,
      title: cleanText(item.title, base.title, 120),
      summary: cleanText(item.summary, base.summary, 320),
      why: cleanText(item.why, base.why, 320),
      whatToMeasure: cleanText(item.whatToMeasure, base.whatToMeasure, 260),
      predictabilityLabel: LAB_PREDICTABILITY_LABELS[base.predictability] || base.predictabilityLabel,
    });
    if (out.length >= LAB_IDEAS_BATCH_LIMIT) break;
  }
  return out;
}

export const LabIdeasPanel: React.FC<LabIdeasPanelProps> = ({
  user,
  labData,
  today,
  aiAvailable,
  onLaunchSelected,
  onConfigureIdea,
  onOpenAiComposer,
  onNotify,
}) => {
  const unavailable = aiAvailable === false;
  const [interests, setInterests] = useState<string>(() => readSavedInterests());
  const [ideas, setIdeas] = useState<LabResearchIdea[] | null>(null);
  const [provider, setProvider] = useState<string>('catalog');
  const [aiUsed, setAiUsed] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const popularIdeas = useMemo(() => suggestIdeasByInterests('', 4), []);

  useEffect(() => {
    try {
      if (typeof localStorage === 'undefined') return;
      if (interests) localStorage.setItem(LAB_IDEAS_INTERESTS_KEY, interests);
      else localStorage.removeItem(LAB_IDEAS_INTERESTS_KEY);
    } catch {
      /* хранилище недоступно — не ломаем экран */
    }
  }, [interests]);

  const shownIdeas = ideas ?? popularIdeas;
  const selectedIdeas = useMemo(
    () => shownIdeas.filter((idea) => selectedIds.includes(idea.id)).slice(0, LAB_IDEAS_BATCH_LIMIT),
    [shownIdeas, selectedIds],
  );

  const applyCatalog = (text: string, reason: string) => {
    const list = suggestIdeasByInterests(text, LAB_IDEAS_BATCH_LIMIT);
    setIdeas(list);
    setProvider('catalog');
    setAiUsed(false);
    setNote(reason);
    setSelectedIds((prev) => prev.filter((id) => list.some((idea) => idea.id === id)));
  };

  const handleFind = async () => {
    if (loading) return;
    const text = interests.replace(/\s+/g, ' ').trim();
    if (!text) {
      setError('Напишите, что вам интересно проверить: сон, сила, питание, восстановление…');
      return;
    }
    if (text.length > LAB_IDEAS_INTERESTS_LIMIT) {
      setError(`Сократите список интересов до ${LAB_IDEAS_INTERESTS_LIMIT} символов.`);
      return;
    }
    setError('');
    if (unavailable) {
      applyCatalog(text, 'ИИ недоступен — темы подобраны из каталога.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/api/ai/lab/ideas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interests: text, limit: LAB_IDEAS_BATCH_LIMIT, userProfile: user }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 400 || res.status === 413) {
        setError(String(data?.message || data?.error || 'Проверьте список интересов.'));
        return;
      }
      if (!res.ok) throw new Error(String(data?.message || `HTTP ${res.status}`));
      const merged = mergeIdeasWithCatalog(data?.ideas);
      const aiFlag = Boolean(data?.aiAvailable) && merged.length > 0;
      if (merged.length > 0) {
        setIdeas(merged);
        setProvider(aiFlag ? String(data?.aiProvider || 'ai') : 'catalog');
        setAiUsed(aiFlag);
        setNote(
          aiFlag
            ? 'ИИ переформулировал карточки из каталога — факты, источники и дизайн остались из каталога.'
            : 'ИИ недоступен — темы подобраны из каталога.',
        );
        setSelectedIds((prev) => prev.filter((id) => merged.some((idea) => idea.id === id)));
      } else {
        applyCatalog(text, 'Сервер не вернул темы — подобрали из каталога.');
      }
    } catch {
      applyCatalog(text, 'Не удалось связаться с ИИ — темы подобраны из каталога.');
    } finally {
      setLoading(false);
    }
  };

  const toggleIdea = (idea: LabResearchIdea) => {
    setError('');
    setSelectedIds((prev) => {
      if (prev.includes(idea.id)) return prev.filter((id) => id !== idea.id);
      if (prev.length >= LAB_IDEAS_BATCH_LIMIT) {
        onNotify?.(`За один раз можно запустить не больше ${LAB_IDEAS_BATCH_LIMIT} тем.`, 'info');
        return prev;
      }
      return [...prev, idea.id];
    });
  };

  const handleLaunch = async () => {
    if (launching || selectedIdeas.length === 0) return;
    const interestLine = interests.replace(/\s+/g, ' ').trim();
    const bundleTitle = (interestLine ? `Пакет: ${interestLine}` : 'Пакет: выбранные темы').slice(0, 140);
    setLaunching(true);
    setError('');
    try {
      await onLaunchSelected(selectedIdeas, bundleTitle);
      setSelectedIds([]);
    } catch (err: any) {
      setError(err?.message || 'Не удалось запустить выбранные темы.');
    } finally {
      setLaunching(false);
    }
  };

  const appendInterest = (word: string) => {
    setInterests((prev) => {
      const clean = prev.trim();
      if (!clean) return word;
      if (clean.toLowerCase().includes(word.toLowerCase())) return prev;
      const next = `${clean.replace(/[,;\s]+$/, '')}, ${word}`;
      return next.slice(0, LAB_IDEAS_INTERESTS_LIMIT);
    });
    setError('');
  };

  const noteText = ideas
    ? note || (provider === 'catalog' ? 'Темы подобраны из каталога.' : 'ИИ переформулировал карточки из каталога.')
    : 'Популярные темы из каталога — можно выбрать сразу или подобрать по своим интересам.';

  return (
    <section
      id="lab-ideas-panel"
      data-lab-ideas-panel
      data-ideas-provider={provider}
      data-ideas-ai={aiUsed ? 'true' : 'false'}
      className="rounded-2xl bg-[#0e141b] border border-slate-800 p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            Что проверить?
          </h2>
          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed max-w-2xl">
            Напишите, что вам интересно, — подберём темы для личного исследования. Каталог работает и без ИИ;
            ИИ лишь помогает точнее сформулировать карточки и не добавляет научных обещаний.
          </p>
        </div>
        <LabBadge tone={aiUsed ? 'violet' : 'slate'}>
          {aiUsed ? `ИИ · ${provider}` : 'каталог без ИИ'}
        </LabBadge>
      </div>

      <div className="space-y-2">
        <label className="text-[10px] uppercase font-bold text-slate-400 block" htmlFor="lab-ideas-interests">
          Ваши интересы
        </label>
        <textarea
          id="lab-ideas-interests"
          value={interests}
          onChange={(event) => {
            setInterests(event.target.value.slice(0, LAB_IDEAS_INTERESTS_LIMIT));
            setError('');
          }}
          rows={2}
          maxLength={LAB_IDEAS_INTERESTS_LIMIT}
          placeholder="Например: плохо сплю, хочу проверить кофеин, восстановление после тренировок…"
          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 resize-none"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {QUICK_INTERESTS.map((word) => (
            <button
              key={word}
              type="button"
              onClick={() => appendInterest(word)}
              className="px-2 py-1 rounded-lg text-[10px] font-semibold bg-slate-900 text-slate-300 border border-slate-700 hover:border-cyan-500/50 hover:text-cyan-200 transition"
            >
              + {word}
            </button>
          ))}
          <span className="flex-1" />
          <span className="text-[10px] text-slate-500 font-mono">
            {interests.length}/{LAB_IDEAS_INTERESTS_LIMIT}
          </span>
          <button
            type="button"
            id="lab-ideas-find"
            onClick={() => void handleFind()}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-60 transition flex items-center gap-1.5"
          >
            {loading ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            {loading ? 'Подбираем…' : 'Подобрать темы'}
          </button>
          {onOpenAiComposer && (
            <button
              type="button"
              data-ideas-ai-composer
              onClick={() => onOpenAiComposer(interests.trim() || 'Хочу собрать своё исследование: ')}
              title="Открыть ИИ-исследователя с вашими интересами"
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-violet-500/15 text-violet-200 border border-violet-500/40 hover:bg-violet-500/25 transition flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Собрать своё исследование с ИИ
            </button>
          )}
        </div>
        {error && (
          <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
            {error}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] text-slate-400 leading-relaxed flex items-start gap-1.5">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-500" />
          {noteText}
        </p>
        <span className="text-[10px] text-slate-500">
          Тем: {shownIdeas.length} · можно выбрать до {LAB_IDEAS_BATCH_LIMIT}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {shownIdeas.map((idea) => {
          const selected = selectedIds.includes(idea.id);
          const categoryLabel = LAB_IDEA_CATEGORY_LABELS[idea.category] || idea.category;
          return (
            <div
              key={idea.id}
              data-idea-id={idea.id}
              data-idea-selected={selected ? 'true' : 'false'}
              className={`p-3 rounded-xl border transition space-y-2 ${
                selected
                  ? 'bg-cyan-500/10 border-cyan-500/50'
                  : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={selected}
                  onChange={() => toggleIdea(idea)}
                  aria-label={`Выбрать тему «${idea.title}»`}
                  id={`lab-idea-check-${idea.id}`}
                  className="mt-0.5 accent-cyan-500 shrink-0"
                />
                <label htmlFor={`lab-idea-check-${idea.id}`} className="min-w-0 flex-1 cursor-pointer">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <LabBadge tone="slate">{categoryLabel}</LabBadge>
                    <LabBadge tone={PREDICTABILITY_TONES[idea.predictability] || 'slate'}>
                      {idea.predictabilityLabel}
                    </LabBadge>
                    <span className="text-[10px] text-slate-500">
                      {EXPERIMENT_DESIGN_LABELS[idea.suggestedDesign]} · {idea.durationDays} дн
                      {idea.baselineDays ? ` · база ${idea.baselineDays} дн` : ''}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-white leading-snug">{idea.title}</div>
                </label>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">{idea.summary}</p>
              <p className="text-[10px] text-slate-400 leading-relaxed">
                <strong className="text-slate-300">Зачем проверять:</strong> {idea.why}
              </p>
              <p className="text-[10px] text-slate-400 leading-relaxed">
                <strong className="text-slate-300">Что мерить:</strong> {idea.whatToMeasure}
              </p>
              {idea.durationWhy && (
                <details data-idea-duration-why={idea.id} className="text-[10px] text-slate-400">
                  <summary className="cursor-pointer text-cyan-300/90 hover:text-cyan-200 select-none">
                    Почему такой срок и дизайн?
                  </summary>
                  <p className="mt-1 leading-relaxed">{idea.durationWhy}</p>
                </details>
              )}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => toggleIdea(idea)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition ${
                    selected
                      ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200'
                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-cyan-500/40'
                  }`}
                >
                  {selected ? 'Выбрано' : 'Выбрать'}
                </button>
                <button
                  type="button"
                  onClick={() => onConfigureIdea(idea)}
                  data-idea-configure={idea.id}
                  className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-slate-900 border border-slate-700 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 transition flex items-center gap-1"
                >
                  Настроить в мастере
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-900/60 border border-slate-800">
        <div className="text-[10px] text-slate-400 leading-relaxed max-w-xl">
          <p>{LAB_IDEAS_NOTE}</p>
          <p className="text-slate-500 mt-0.5">
            Выбранные темы (до {LAB_IDEAS_BATCH_LIMIT}) запустятся одним пакетом: исследования свяжутся общим
            названием пакета, и ИИ сможет учитывать их вместе.
          </p>
        </div>
        <button
          type="button"
          data-batch-launch
          onClick={() => void handleLaunch()}
          disabled={launching || selectedIdeas.length === 0}
          title={
            selectedIdeas.length === 0
              ? 'Отметьте одну или несколько тем'
              : 'Создать исследования по выбранным темам одним пакетом'
          }
          className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-400 to-emerald-400 text-slate-950 hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1.5 shrink-0"
        >
          {launching ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          {launching
            ? 'Запускаем пакет…'
            : `Запустить выбранные (${selectedIdeas.length})`}
        </button>
      </div>
    </section>
  );
};
