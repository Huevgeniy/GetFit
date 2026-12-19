import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bell,
  BellOff,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Dumbbell,
  Edit3,
  ExternalLink,
  History,
  Layers,
  Link2,
  Loader2,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  KnowledgeAiReview,
  KnowledgeCategory,
  KnowledgeClaimReview,
  KnowledgeNote,
  KnowledgeReminder,
  KnowledgeReminderKind,
  KnowledgeRevision,
} from '../types';
import { apiFetch } from '../lib/api';
import {
  EVIDENCE_LABELS,
  KNOWLEDGE_CATEGORIES,
  KNOWLEDGE_STARTERS,
  KNOWLEDGE_VERIFY_BATCH_LIMIT,
  REMINDER_KIND_LABELS,
  STATUS_LABELS,
  VERDICT_LABELS,
  WEEKDAY_LABELS,
  applyKnowledgeVerification,
  buildBatchVerificationPayload,
  buildVerificationPayload,
  changedKnowledgeNotes,
  chunkKnowledgeBatch,
  emptyKnowledgeNote,
  filterKnowledgeNotes,
  getDueKnowledgeReminders,
  knowledgeCounts,
  knowledgeId,
  knowledgeTags,
  localDayKey,
  makeRevision,
  needsKnowledgeVerification,
  normalizeAiReviewResponse,
  normalizeBatchVerificationResponse,
  normalizeKnowledgeReminder,
  normalizeTime,
  noteMatchesQuery,
  reviewHasConcerns,
  restoreKnowledgeRevision,
  sanitizeTags,
  updateKnowledgeNote,
} from '../lib/knowledgeBase';

interface LinkedExercise {
  id: string;
  name: string;
}

interface LinkedCycle {
  id: string;
  title: string;
}

interface KnowledgeBaseViewProps {
  notes: KnowledgeNote[];
  reminders: KnowledgeReminder[];
  onChangeNotes: React.Dispatch<React.SetStateAction<KnowledgeNote[]>>;
  onChangeReminders: React.Dispatch<React.SetStateAction<KnowledgeReminder[]>>;
  linkedExercises?: LinkedExercise[];
  linkedCycles?: LinkedCycle[];
  onAskAi?: (prompt: string) => void;
  /** На сервере настроен ключ ИИ. */
  aiAvailable?: boolean;
}

type EditorTab = 'content' | 'links' | 'check';

const CATEGORY_BY_ID = new Map(KNOWLEDGE_CATEGORIES.map((category) => [category.id, category]));

const dateLabel = (iso?: string): string => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
};

const timeLabel = (iso?: string): string => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
};

const revisionReasonLabel: Record<KnowledgeRevision['reason'], string> = {
  created: 'Создано',
  edited: 'Изменено вручную',
  ai_applied: 'Применена правка ИИ',
  restored: 'Восстановлена версия',
  imported: 'Импортировано',
};

const evidenceTone: Record<string, string> = {
  high: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  moderate: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  low: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  very_low: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  unverified: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
};

const verdictTone: Record<string, string> = {
  supported: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  mixed: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  unsupported: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  personal: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  unverified: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
};

const statusTone: Record<KnowledgeNote['status'], string> = {
  draft: 'bg-slate-500/10 text-slate-400 border-slate-500/20',
  ai_checked: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
  needs_review: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
};

const scheduleText = (reminder: KnowledgeReminder): string => {
  const kind = REMINDER_KIND_LABELS[reminder.kind];
  if (reminder.kind === 'weekdays') {
    const days = (reminder.weekdays || []).map((day) => WEEKDAY_LABELS[day - 1]).filter(Boolean).join(', ');
    return `${days || 'каждый день'}${reminder.time ? ` в ${reminder.time}` : ''}`;
  }
  if (reminder.kind === 'once') {
    return `${reminder.date || 'дата не выбрана'}${reminder.time ? ` в ${reminder.time}` : ''}`;
  }
  if (reminder.kind === 'daily') return reminder.time ? `Каждый день в ${reminder.time}` : 'Каждый день';
  return kind;
};

function defaultReminder(noteId: string): KnowledgeReminder {
  const now = new Date().toISOString();
  return {
    id: knowledgeId('rem'),
    noteId,
    kind: 'daily',
    enabled: true,
    time: '09:00',
    weekdays: [1, 2, 3, 4, 5, 6, 7],
    quietStart: '23:00',
    quietEnd: '08:00',
    createdAt: now,
    updatedAt: now,
  };
}

/* ------------------------------------------------------------------ */
/* Малые элементы                                                      */
/* ------------------------------------------------------------------ */

const Chip: React.FC<{
  active?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
  count?: number;
}> = ({ active, onClick, children, count }) => (
  <button
    type="button"
    onClick={onClick}
    className={`shrink-0 rounded-lg border px-2.5 py-1 text-[10px] font-semibold transition-colors ${
      active
        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
        : 'border-[#233142] bg-[#111a23] text-slate-400 hover:border-[#31465c] hover:text-slate-200'
    }`}
  >
    {children}
    {typeof count === 'number' && count > 0 ? (
      <span className={`ml-1.5 rounded px-1 ${active ? 'bg-emerald-500/20' : 'bg-[#1a2735]'}`}>{count}</span>
    ) : null}
  </button>
);

const FieldLabel: React.FC<{ children: React.ReactNode; hint?: string }> = ({ children, hint }) => (
  <div className="mb-1 flex items-baseline justify-between gap-2">
    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{children}</label>
    {hint ? <span className="text-[10px] text-slate-500">{hint}</span> : null}
  </div>
);

const ModalShell: React.FC<{
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}> = ({ title, subtitle, icon, onClose, children, footer, wide }) => (
  <div className="fixed inset-0 z-[80] flex items-start justify-center bg-black/80 p-2 backdrop-blur-sm sm:p-4">
    <div
      className={`my-2 flex max-h-[calc(100dvh-16px)] w-full flex-col overflow-hidden rounded-2xl border border-[#263546] bg-[#0d141b] shadow-2xl ${
        wide ? 'max-w-2xl' : 'max-w-lg'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="flex items-start justify-between gap-3 border-b border-[#1e2a37] px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {icon ? <span className="text-emerald-400">{icon}</span> : null}
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-slate-100">{title}</div>
            {subtitle ? <div className="truncate text-[10px] text-slate-500">{subtitle}</div> : null}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#1a2636] text-slate-400 transition-colors hover:bg-[#25374d] hover:text-white"
          aria-label="Закрыть"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">{children}</div>
      {footer ? <div className="border-t border-[#1e2a37] px-3 py-2.5">{footer}</div> : null}
    </div>
  </div>
);

/* ------------------------------------------------------------------ */
/* Панель проверки ИИ                                                  */
/* ------------------------------------------------------------------ */

const AiReviewPanel: React.FC<{
  review: KnowledgeAiReview | null | undefined;
  verifying: boolean;
  error: string | null;
  onVerify: () => void;
  onApplyClaim: (claim: KnowledgeClaimReview) => void;
  appliedIds: Set<string>;
  onAskAi?: (prompt: string) => void;
  noteTitle: string;
  aiAvailable?: boolean;
}> = ({ review, verifying, error, onVerify, onApplyClaim, appliedIds, onAskAi, noteTitle, aiAvailable = true }) => {
  const concerns = reviewHasConcerns(review);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#22303f] bg-[#0b1016] p-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            Проверка утверждений
          </div>
          <div className="mt-0.5 text-[10px] leading-snug text-slate-500">
            ИИ разбирает текст на отдельные утверждения и не перезаписывает оригинал без вашего согласия.
          </div>
        </div>
        <button
          type="button"
          onClick={onVerify}
          disabled={verifying || !aiAvailable}
          className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[10px] font-bold text-slate-950 disabled:opacity-50"
        >
          {verifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
          {verifying ? 'Проверяю…' : !aiAvailable ? 'ИИ не настроен' : review ? 'Проверить снова' : 'Проверить с ИИ'}
        </button>
      </div>

      {error ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[10px] text-amber-200">
          {error}
        </div>
      ) : null}

      {review ? (
        <>
          <div className={`rounded-xl border p-2.5 text-[10px] leading-relaxed ${
            concerns
              ? 'border-amber-500/30 bg-amber-500/10 text-amber-100'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'
          }`}>
            <div className="mb-1 flex items-center gap-1.5 font-bold">
              {concerns ? <AlertTriangle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              {review.summary || (concerns ? 'Есть утверждения, которые стоит уточнить.' : 'Замечаний нет.')}
            </div>
            <div className="text-[10px] opacity-80">
              {review.mode === 'retrieval' ? 'Проверка с подтянутыми источниками' : 'Проверка по знаниям модели'}
              {review.provider ? ` · ${review.provider}` : ''} · {dateLabel(review.createdAt)} {timeLabel(review.createdAt)}
            </div>
            {review.disclaimer ? <div className="mt-1 text-[10px] opacity-80">{review.disclaimer}</div> : null}
          </div>

          <div className="space-y-2">
            {review.claims.map((claim) => {
              const applied = appliedIds.has(claim.id);
              return (
                <div key={claim.id} className="rounded-xl border border-[#22303f] bg-[#0b1016] p-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${verdictTone[claim.verdict]}`}>
                      {VERDICT_LABELS[claim.verdict]}
                    </span>
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${evidenceTone[claim.evidenceLevel]}`}>
                      Доказательства: {EVIDENCE_LABELS[claim.evidenceLevel].toLowerCase()}
                    </span>
                  </div>
                  <blockquote className="mt-1.5 border-l-2 border-slate-600 pl-2 text-[10px] italic leading-snug text-slate-300">
                    «{claim.quote}»
                  </blockquote>
                  {claim.explanation ? (
                    <p className="mt-1.5 text-[10px] leading-snug text-slate-400">{claim.explanation}</p>
                  ) : null}
                  {claim.suggestedRewrite ? (
                    <div className="mt-2 rounded-lg border border-cyan-500/25 bg-cyan-500/5 p-2">
                      <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                        Предлагаемая формулировка
                      </div>
                      <div className="text-[10px] leading-snug text-slate-200">{claim.suggestedRewrite}</div>
                      <button
                        type="button"
                        onClick={() => onApplyClaim(claim)}
                        disabled={applied}
                        className="mt-1.5 flex items-center gap-1 rounded-md bg-cyan-500/15 px-2 py-1 text-[10px] font-bold text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-50"
                      >
                        {applied ? <Check className="h-3 w-3" /> : <Undo2 className="h-3 w-3" />}
                        {applied ? 'Применено' : 'Применить в тексте'}
                      </button>
                    </div>
                  ) : null}
                  {claim.sources.length ? (
                    <div className="mt-2 space-y-1">
                      {claim.sources.map((source, index) => {
                        const verified = source.verified === true;
                        const rejected = source.verified === false;
                        return (
                          <div
                            key={`${source.id || source.title}-${index}`}
                            className="flex items-start gap-1.5 text-[10px] leading-snug text-slate-500"
                          >
                            <Link2 className="mt-0.5 h-3 w-3 shrink-0" />
                            <span className="min-w-0">
                              {verified && source.url ? (
                                <a
                                  href={source.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-cyan-400 underline-offset-2 hover:underline"
                                >
                                  {source.title || source.url}
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              ) : (
                                <span className="text-slate-400">{source.title}</span>
                              )}
                              {source.pmid ? ` · PMID ${source.pmid}` : ''}
                              {source.doi ? ` · DOI ${source.doi}` : ''}
                              {verified ? (
                                <span
                                  title={source.verificationNote || 'Ссылка подтверждена через PubMed / CrossRef'}
                                  className="ml-1 inline-flex items-center gap-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 px-1 py-0.5 align-middle text-[9px] font-bold text-emerald-300"
                                >
                                  <ShieldCheck className="h-2.5 w-2.5" />
                                  {source.verifiedBy === 'crossref' ? 'CrossRef' : 'PubMed'}
                                </span>
                              ) : rejected ? (
                                <span
                                  title={source.verificationNote || 'Источник не найден в PubMed и CrossRef'}
                                  className="ml-1 inline-flex items-center gap-0.5 rounded border border-amber-500/30 bg-amber-500/10 px-1 py-0.5 align-middle text-[9px] font-bold text-amber-300"
                                >
                                  <AlertTriangle className="h-2.5 w-2.5" /> не подтверждён
                                </span>
                              ) : (
                                <span
                                  title={source.verificationNote || 'Ссылка не проверялась через PubMed / CrossRef'}
                                  className="ml-1 inline-flex items-center gap-0.5 rounded border border-slate-500/30 bg-slate-500/10 px-1 py-0.5 align-middle text-[9px] font-bold text-slate-400"
                                >
                                  не проверен
                                </span>
                              )}
                              {source.note ? ` — ${source.note}` : ''}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-[#22303f] bg-[#0b1016] p-2 text-[10px] leading-relaxed text-slate-500">
            Это образовательная проверка, а не медицинская рекомендация. При проблемах со здоровьем
            ориентируйтесь на врача и не заменяйте назначенное лечение.
          </div>

          {onAskAi ? (
            <button
              type="button"
              onClick={() =>
                onAskAi(
                  `Проверь подробнее мою заметку «${noteTitle}» и объясни, какие утверждения самые спорные и почему.`,
                )
              }
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#22303f] px-2 py-1.5 text-[10px] font-semibold text-slate-400 hover:border-emerald-500/40 hover:text-emerald-300"
            >
              <BookOpen className="h-3.5 w-3.5" /> Обсудить с ИИ-помощником
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Редактор заметки                                                    */
/* ------------------------------------------------------------------ */

const NoteEditor: React.FC<{
  note: KnowledgeNote;
  original: KnowledgeNote | null;
  linkedExercises: LinkedExercise[];
  linkedCycles: LinkedCycle[];
  onSave: (note: KnowledgeNote) => void;
  onClose: () => void;
  onOpenHistory: () => void;
  onAskAi?: (prompt: string) => void;
  aiAvailable?: boolean;
}> = ({ note, original, linkedExercises, linkedCycles, onSave, onClose, onOpenHistory, onAskAi, aiAvailable = true }) => {
  const [draft, setDraft] = useState<KnowledgeNote>(() => ({
    ...note,
    tags: [...note.tags],
    sources: note.sources.map((source) => ({ ...source })),
    linkedExerciseIds: [...note.linkedExerciseIds],
    linkedCycleIds: [...note.linkedCycleIds],
  }));
  const [tab, setTab] = useState<EditorTab>('content');
  const [tagText, setTagText] = useState(note.tags.join(', '));
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [appliedIds, setAppliedIds] = useState<Set<string>>(new Set());
  const [saveError, setSaveError] = useState<string | null>(null);

  const updateDraft = (patch: Partial<KnowledgeNote>) => {
    // Любая правка содержания делает прошлую проверку ИИ неактуальной:
    // убираем зелёную отметку, чтобы она не относилась к другому тексту.
    const invalidatesReview = ['title', 'content', 'category', 'tags', 'sources'].some(
      (key) => key in patch,
    );
    setDraft((prev) => ({
      ...prev,
      ...patch,
      ...(invalidatesReview ? { status: 'draft' as const, lastVerifiedAt: undefined } : {}),
    }));
  };

  const handleVerify = async () => {
    if (!draft.title.trim() || !draft.content.trim()) {
      setVerifyError('Сначала заполните заголовок и текст заметки.');
      return;
    }
    setVerifying(true);
    setVerifyError(null);
    try {
      const res = await apiFetch('/api/knowledge/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildVerificationPayload(draft)),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setVerifyError(
          data?.message ||
            (res.status === 503
              ? 'Проверка ИИ недоступна: на сервере не настроен ключ ИИ.'
              : `Не удалось проверить заметку (HTTP ${res.status}).`),
        );
        return;
      }
      const review = normalizeAiReviewResponse(data, data?.aiProvider || data?.provider);
      if (!review) {
        setVerifyError('ИИ вернул ответ в неожиданном формате. Попробуйте ещё раз.');
        return;
      }
      setDraft((prev) => ({
        ...prev,
        aiReview: review,
        lastVerifiedAt: review.createdAt,
        status: reviewHasConcerns(review) ? 'needs_review' : 'ai_checked',
      }));
    } catch (error: any) {
      setVerifyError(error?.message || 'Сеть недоступна. Проверка не выполнена.');
    } finally {
      setVerifying(false);
    }
  };

  const applyClaim = (claim: KnowledgeClaimReview) => {
    if (!claim.suggestedRewrite) return;
    if (!draft.content.includes(claim.quote)) {
      setVerifyError('Цитата уже изменена — применить правку нельзя. Отредактируйте текст вручную.');
      return;
    }
    updateDraft({
      content: draft.content.replace(claim.quote, claim.suggestedRewrite),
      status: 'draft',
    });
    setAppliedIds((prev) => new Set(prev).add(claim.id));
  };

  const handleSave = () => {
    const title = draft.title.trim();
    const content = draft.content.trim();
    if (!title) {
      setSaveError('Добавьте заголовок — по нему заметку будет легко найти.');
      setTab('content');
      return;
    }
    if (!content) {
      setSaveError('Добавьте текст заметки.');
      setTab('content');
      return;
    }
    const tags = sanitizeTags(tagText.split(','));
    const sourceList = draft.sources.filter((source) => source.title.trim());
    const now = new Date().toISOString();
    const clean: KnowledgeNote = {
      ...draft,
      title,
      content,
      tags,
      sources: sourceList,
      updatedAt: now,
      // Проверка остаётся актуальной, если после неё текст не меняли:
      // иначе само сохранение делало бы заметку «изменённой после проверки».
      lastVerifiedAt: draft.aiReview && draft.lastVerifiedAt ? now : draft.lastVerifiedAt,
    };
    if (!original) {
      onSave({ ...clean, revisions: [makeRevision(clean, 'created')] });
      return;
    }
    onSave(updateKnowledgeNote(original, clean, 'edited'));
  };

  const toggleArrayValue = (key: 'linkedExerciseIds' | 'linkedCycleIds', id: string) => {
    setDraft((prev) => {
      const values = prev[key];
      return {
        ...prev,
        [key]: values.includes(id) ? values.filter((value) => value !== id) : [...values, id],
      };
    });
  };

  const category = CATEGORY_BY_ID.get(draft.category);

  return (
    <ModalShell
      title={original ? 'Редактировать заметку' : 'Новая заметка'}
      subtitle={category ? `${category.label} · ${STATUS_LABELS[draft.status]}` : STATUS_LABELS[draft.status]}
      icon={<BookOpen className="h-4 w-4" />}
      onClose={onClose}
      wide
      footer={
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenHistory}
            disabled={!original}
            className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold text-slate-400 hover:bg-[#18232f] hover:text-slate-200 disabled:opacity-40"
          >
            <History className="h-3.5 w-3.5" /> История
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#22303f] px-3 py-1.5 text-[10px] font-bold text-slate-400 hover:text-slate-200"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-[10px] font-bold text-slate-950 hover:bg-emerald-400"
            >
              <Check className="h-3.5 w-3.5" /> Сохранить
            </button>
          </div>
        </div>
      }
    >
      <div className="mb-3 flex gap-1 overflow-x-auto rounded-xl border border-[#1e2a37] bg-[#0b1016] p-1">
        {(
          [
            ['content', 'Текст'],
            ['links', 'Привязка'],
            ['check', 'Проверка ИИ'],
          ] as Array<[EditorTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-bold transition-colors ${
              tab === id ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-500 hover:text-slate-300'
            }`}
          >
            {label}
            {id === 'check' && draft.aiReview ? (
              <span className={`ml-1 inline-block h-1.5 w-1.5 rounded-full ${reviewHasConcerns(draft.aiReview) ? 'bg-amber-400' : 'bg-emerald-400'}`} />
            ) : null}
          </button>
        ))}
      </div>

      {saveError ? (
        <div className="mb-2 flex items-start gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-[10px] text-rose-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {saveError}
        </div>
      ) : null}

      {tab === 'content' ? (
        <div className="space-y-3">
          <div>
            <FieldLabel hint="Коротко, как в шпаргалке">Заголовок</FieldLabel>
            <input
              value={draft.title}
              onChange={(event) => updateDraft({ title: event.target.value })}
              placeholder="Например: сауна после лёгкой тренировки"
              className="w-full rounded-xl border border-[#22303f] bg-[#0b1016] px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500/60"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <FieldLabel>Раздел</FieldLabel>
              <select
                value={draft.category}
                onChange={(event) => updateDraft({ category: event.target.value as KnowledgeCategory })}
                className="w-full rounded-xl border border-[#22303f] bg-[#0b1016] px-2.5 py-2 text-[11px] text-slate-200 outline-none focus:border-emerald-500/60"
              >
                {KNOWLEDGE_CATEGORIES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel hint="через запятую">Теги</FieldLabel>
              <input
                value={tagText}
                onChange={(event) => {
                  setTagText(event.target.value);
                  updateDraft({ tags: sanitizeTags(event.target.value.split(',')) });
                }}
                placeholder="сауна, вода, сон"
                className="w-full rounded-xl border border-[#22303f] bg-[#0b1016] px-2.5 py-2 text-[11px] text-slate-200 outline-none focus:border-emerald-500/60"
              />
            </div>
          </div>

          <div>
            <FieldLabel hint="Факты, личный опыт, условия — всё в одном месте">Текст заметки</FieldLabel>
            <textarea
              value={draft.content}
              onChange={(event) => updateDraft({ content: event.target.value })}
              rows={12}
              placeholder="Что вы узнали? Когда это применимо? Какие есть противопоказания и условия отказа?"
              className="w-full resize-y rounded-xl border border-[#22303f] bg-[#0b1016] px-3 py-2 text-[11px] leading-relaxed text-slate-200 outline-none focus:border-emerald-500/60"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[10px] text-slate-400">
              <input
                type="checkbox"
                checked={draft.pinned}
                onChange={(event) => updateDraft({ pinned: event.target.checked })}
                className="h-3.5 w-3.5 accent-emerald-500"
              />
              Закрепить вверху
            </label>
            <span className="text-slate-700">·</span>
            <span className="text-[10px] text-slate-500">
              {draft.aiReview
                ? `Проверено ${dateLabel(draft.lastVerifiedAt)}`
                : 'Проверка ИИ ещё не выполнялась'}
            </span>
          </div>
        </div>
      ) : null}

      {tab === 'links' ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-[#22303f] bg-[#0b1016] p-2.5">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
              <Dumbbell className="h-3.5 w-3.5 text-emerald-400" /> Упражнения
            </div>
            {linkedExercises.length ? (
              <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                {linkedExercises.map((exercise) => (
                  <label
                    key={exercise.id}
                    className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-[10px] text-slate-300 hover:bg-[#141f2b]"
                  >
                    <input
                      type="checkbox"
                      checked={draft.linkedExerciseIds.includes(exercise.id)}
                      onChange={() => toggleArrayValue('linkedExerciseIds', exercise.id)}
                      className="h-3.5 w-3.5 accent-emerald-500"
                    />
                    <span className="min-w-0 truncate">{exercise.name}</span>
                  </label>
                ))}
              </div>
            ) : (
              <div className="text-[10px] text-slate-500">Список упражнений загрузится вместе с тренировками.</div>
            )}
          </div>

          <div className="rounded-xl border border-[#22303f] bg-[#0b1016] p-2.5">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
              <Layers className="h-3.5 w-3.5 text-emerald-400" /> Циклы
            </div>
            {linkedCycles.length ? (
              <div className="space-y-1">
                {linkedCycles.map((cycle) => (
                  <label
                    key={cycle.id}
                    className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-[10px] text-slate-300 hover:bg-[#141f2b]"
                  >
                    <input
                      type="checkbox"
                      checked={draft.linkedCycleIds.includes(cycle.id)}
                      onChange={() => toggleArrayValue('linkedCycleIds', cycle.id)}
                      className="h-3.5 w-3.5 accent-emerald-500"
                    />
                    <span className="min-w-0 truncate">{cycle.title}</span>
                  </label>
                ))}
              </div>
            ) : (
              <div className="text-[10px] text-slate-500">Пока нет созданных циклов.</div>
            )}
          </div>

          <p className="text-[10px] leading-relaxed text-slate-500">
            Привязка помогает найти заметку из тренировки и показать её в чек-листе перед подходом.
          </p>
        </div>
      ) : null}

      {tab === 'check' ? (
        <AiReviewPanel
          review={draft.aiReview}
          verifying={verifying}
          error={verifyError}
          onVerify={handleVerify}
          onApplyClaim={applyClaim}
          appliedIds={appliedIds}
          onAskAi={onAskAi}
          noteTitle={draft.title || 'без названия'}
          aiAvailable={aiAvailable}
        />
      ) : null}
    </ModalShell>
  );
};

/* ------------------------------------------------------------------ */
/* Напоминания заметки                                                 */
/* ------------------------------------------------------------------ */

const ReminderEditor: React.FC<{
  note: KnowledgeNote;
  reminders: KnowledgeReminder[];
  onSave: (reminders: KnowledgeReminder[]) => void;
  onClose: () => void;
}> = ({ note, reminders, onSave, onClose }) => {
  const [drafts, setDrafts] = useState<KnowledgeReminder[]>(() =>
    reminders.length ? reminders.map((reminder) => ({ ...reminder })) : [],
  );

  const update = (id: string, patch: Partial<KnowledgeReminder>) =>
    setDrafts((prev) => prev.map((reminder) => (reminder.id === id ? { ...reminder, ...patch } : reminder)));

  const save = () => {
    const now = new Date().toISOString();
    const cleaned = drafts.map((reminder) => ({
      ...reminder,
      time: normalizeTime(reminder.time),
      quietStart: normalizeTime(reminder.quietStart),
      quietEnd: normalizeTime(reminder.quietEnd),
      updatedAt: now,
    }));
    onSave(cleaned);
  };

  return (
    <ModalShell
      title="Напоминания"
      subtitle={note.title}
      icon={<Bell className="h-4 w-4" />}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setDrafts((prev) => [...prev, defaultReminder(note.id)])}
            className="flex items-center gap-1 rounded-lg border border-[#22303f] px-2 py-1.5 text-[10px] font-bold text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300"
          >
            <Plus className="h-3.5 w-3.5" /> Добавить
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-2 py-1.5 text-[10px] font-bold text-slate-500 hover:text-slate-300">
              Отмена
            </button>
            <button type="button" onClick={save} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-[10px] font-bold text-slate-950">
              Сохранить
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-2">
        {drafts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#2b3d51] p-4 text-center">
            <BellOff className="mx-auto mb-2 h-5 w-5 text-slate-600" />
            <div className="text-[11px] font-semibold text-slate-300">Напоминаний пока нет</div>
            <div className="mt-0.5 text-[10px] text-slate-500">Добавьте ежедневное, перед тренировкой или разовое.</div>
          </div>
        ) : null}

        {drafts.map((reminder) => (
          <div key={reminder.id} className="rounded-xl border border-[#22303f] bg-[#0b1016] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <select
                value={reminder.kind}
                onChange={(event) => update(reminder.id, { kind: event.target.value as KnowledgeReminderKind })}
                className="min-w-0 flex-1 rounded-lg border border-[#22303f] bg-[#101820] px-2 py-1.5 text-[10px] font-semibold text-slate-200 outline-none focus:border-emerald-500/60"
              >
                {Object.entries(REMINDER_KIND_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-[10px] text-slate-400">
                <input
                  type="checkbox"
                  checked={reminder.enabled}
                  onChange={(event) => update(reminder.id, { enabled: event.target.checked })}
                  className="h-3.5 w-3.5 accent-emerald-500"
                />
                вкл
              </label>
              <button
                type="button"
                onClick={() => setDrafts((prev) => prev.filter((item) => item.id !== reminder.id))}
                className="flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-rose-500/10 hover:text-rose-300"
                aria-label="Удалить напоминание"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {reminder.kind === 'weekdays' ? (
              <div className="mt-2 flex flex-wrap gap-1">
                {WEEKDAY_LABELS.map((label, index) => {
                  const day = index + 1;
                  const active = reminder.weekdays?.includes(day);
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() =>
                        update(reminder.id, {
                          weekdays: active
                            ? (reminder.weekdays || []).filter((value) => value !== day)
                            : [...(reminder.weekdays || []), day].sort(),
                        })
                      }
                      className={`h-6 w-7 rounded-md border text-[10px] font-bold ${
                        active
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : 'border-[#22303f] bg-[#101820] text-slate-500'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {reminder.kind === 'daily' || reminder.kind === 'weekdays' || reminder.kind === 'once' ? (
              <div className="mt-2 flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 text-slate-500" />
                <input
                  type="time"
                  value={reminder.time || '09:00'}
                  onChange={(event) => update(reminder.id, { time: event.target.value })}
                  className="rounded-lg border border-[#22303f] bg-[#101820] px-2 py-1 text-[10px] text-slate-200 outline-none focus:border-emerald-500/60"
                />
                {reminder.kind === 'once' ? (
                  <input
                    type="date"
                    value={reminder.date || localDayKey()}
                    onChange={(event) => update(reminder.id, { date: event.target.value })}
                    className="rounded-lg border border-[#22303f] bg-[#101820] px-2 py-1 text-[10px] text-slate-200 outline-none focus:border-emerald-500/60"
                  />
                ) : null}
              </div>
            ) : null}

            {reminder.kind === 'pre_workout' ? (
              <div className="mt-2 space-y-1.5">
                <div className="flex items-center gap-2 text-[10px] text-slate-400">
                  <Clock className="h-3.5 w-3.5 text-slate-500" />
                  За
                  <input
                    type="number"
                    min={0}
                    max={240}
                    step={5}
                    value={reminder.leadMinutes ?? 60}
                    onChange={(event) => update(reminder.id, { leadMinutes: Number(event.target.value) })}
                    className="w-14 rounded border border-[#22303f] bg-[#101820] px-1.5 py-0.5 text-[10px] text-slate-200 outline-none focus:border-emerald-500/60"
                  />
                  минут до тренировки
                </div>
                <div className="text-[10px] leading-snug text-slate-500">
                  В приложении заметка всегда есть в чек-листе перед тренировкой. В Telegram бот
                  использует время из плана; если его нет — ориентируется на 18:00.
                </div>
              </div>
            ) : null}

            {reminder.kind === 'post_workout' ? (
              <div className="mt-2 flex items-center gap-2 text-[10px] text-slate-400">
                <CheckCircle2 className="h-3.5 w-3.5 text-slate-500" />
                Показывать после завершения тренировки
              </div>
            ) : null}

            <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
              <span>Тихие часы:</span>
              <input
                type="time"
                value={reminder.quietStart || '23:00'}
                onChange={(event) => update(reminder.id, { quietStart: event.target.value })}
                className="rounded border border-[#22303f] bg-[#101820] px-1.5 py-0.5 text-[10px] text-slate-300 outline-none"
              />
              <span>—</span>
              <input
                type="time"
                value={reminder.quietEnd || '08:00'}
                onChange={(event) => update(reminder.id, { quietEnd: event.target.value })}
                className="rounded border border-[#22303f] bg-[#101820] px-1.5 py-0.5 text-[10px] text-slate-300 outline-none"
              />
            </div>
          </div>
        ))}

        <div className="rounded-xl border border-[#22303f] bg-[#0b1016] p-2 text-[10px] leading-relaxed text-slate-500">
          В приложении напоминания показываются в выбранное время. Если Telegram привязан, бот
          пришлёт то же напоминание в пределах часа после назначенного времени. Напоминания «перед
          тренировкой» и «после тренировки» бот привязывает к плану и факту завершения тренировки.
        </div>
      </div>
    </ModalShell>
  );
};

/* ------------------------------------------------------------------ */
/* История версий                                                      */
/* ------------------------------------------------------------------ */

const HistoryModal: React.FC<{
  note: KnowledgeNote;
  onRestore: (revisionId: string) => void;
  onClose: () => void;
}> = ({ note, onRestore, onClose }) => (
  <ModalShell
    title="История изменений"
    subtitle={note.title}
    icon={<History className="h-4 w-4" />}
    onClose={onClose}
  >
    <div className="space-y-2">
      {note.revisions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#2b3d51] p-4 text-center text-[10px] text-slate-500">
          История пуста. Она появится после первого изменения.
        </div>
      ) : null}
      {note.revisions.map((revision, index) => (
        <div key={revision.id} className="rounded-xl border border-[#22303f] bg-[#0b1016] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-bold text-slate-200">{revisionReasonLabel[revision.reason]}</div>
              <div className="text-[10px] text-slate-500">
                {dateLabel(revision.createdAt)} · {timeLabel(revision.createdAt)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onRestore(revision.id)}
              className="flex items-center gap-1 rounded-lg border border-[#22303f] px-2 py-1 text-[10px] font-bold text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300"
            >
              <RotateCcw className="h-3 w-3" /> Вернуть
            </button>
          </div>
          <div className="mt-1.5 line-clamp-3 text-[10px] leading-snug text-slate-400">
            {revision.snapshot.content || revision.snapshot.title}
          </div>
          <div className="mt-1 text-[10px] text-slate-600">
            {revision.snapshot.title} · {revision.snapshot.tags.join(', ')}
          </div>
        </div>
      ))}
    </div>
  </ModalShell>
);

/* ------------------------------------------------------------------ */
/* Основной экран                                                      */
/* ------------------------------------------------------------------ */

export const KnowledgeBaseView: React.FC<KnowledgeBaseViewProps> = ({
  notes,
  reminders,
  onChangeNotes,
  onChangeReminders,
  linkedExercises = [],
  linkedCycles = [],
  onAskAi,
  aiAvailable = true,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<KnowledgeCategory | 'all'>('all');
  const [tag, setTag] = useState<string | null>(null);
  const [archivedView, setArchivedView] = useState(false);
  const [status, setStatus] = useState<KnowledgeNote['status'] | 'all'>('all');
  const [editing, setEditing] = useState<KnowledgeNote | null>(null);
  const [editingOriginal, setEditingOriginal] = useState<KnowledgeNote | null>(null);
  const [historyNoteId, setHistoryNoteId] = useState<string | null>(null);
  const [reminderNoteId, setReminderNoteId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<KnowledgeNote | null>(null);
  const [undoState, setUndoState] = useState<{
    note: KnowledgeNote;
    reminders: KnowledgeReminder[];
  } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(new Set());
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [batchMessage, setBatchMessage] = useState<{
    tone: 'ok' | 'error' | 'muted';
    text: string;
  } | null>(null);
  const undoTimer = useRef<number | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);
  const batchRunningRef = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(
    () => () => {
      if (undoTimer.current) window.clearTimeout(undoTimer.current);
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
      batchAbortRef.current?.abort();
    },
    [],
  );

  const showNotice = (text: string) => {
    setNotice(text);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2600);
  };

  const counts = useMemo(() => knowledgeCounts(notes), [notes]);
  const tags = useMemo(() => knowledgeTags(notes), [notes]);
  const activeNotes = useMemo(() => notes.filter((note) => !note.archived), [notes]);
  const changedNotes = useMemo(() => changedKnowledgeNotes(notes), [notes]);
  const selectedNotes = useMemo(
    () => activeNotes.filter((note) => selectedNoteIds.has(note.id)),
    [activeNotes, selectedNoteIds],
  );
  const visible = useMemo(
    () => filterKnowledgeNotes(notes, { query, category, tag, archived: archivedView, status }),
    [notes, query, category, tag, archivedView, status],
  );
  const pinned = visible.filter((note) => note.pinned);
  const regular = visible.filter((note) => !note.pinned);

  useEffect(() => {
    setSelectedNoteIds((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(activeNotes.map((note) => note.id));
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [activeNotes]);

  const due = useMemo(() => {
    const dismissedRaw = (() => {
      try {
        return JSON.parse(localStorage.getItem('getfit_knowledge_reminder_ack') || '{}');
      } catch {
        return {};
      }
    })() as Record<string, string>;
    const today = localDayKey(now);
    return getDueKnowledgeReminders(notes, reminders, now).filter(
      (item) => dismissedRaw[item.key] !== today,
    );
  }, [notes, reminders, now]);

  const dismissDue = (key: string) => {
    try {
      const current = JSON.parse(localStorage.getItem('getfit_knowledge_reminder_ack') || '{}');
      current[key] = localDayKey(now);
      localStorage.setItem('getfit_knowledge_reminder_ack', JSON.stringify(current));
    } catch {
      /* ignore */
    }
    setNow(new Date(now.getTime() + 1));
  };

  const openNew = () => {
    const note = emptyKnowledgeNote();
    setEditing(note);
    setEditingOriginal(null);
  };

  const openNote = (note: KnowledgeNote) => {
    setEditing({ ...note });
    setEditingOriginal(note);
  };

  const saveNote = (note: KnowledgeNote) => {
    onChangeNotes((prev) => {
      const index = prev.findIndex((item) => item.id === note.id);
      if (index < 0) return [note, ...prev];
      const next = [...prev];
      next[index] = note;
      return next;
    });
    setEditing(null);
    setEditingOriginal(null);
    showNotice('Заметка сохранена');
  };

  const togglePinned = (note: KnowledgeNote) => {
    onChangeNotes((prev) =>
      prev.map((item) =>
        item.id === note.id ? { ...item, pinned: !item.pinned, updatedAt: new Date().toISOString() } : item,
      ),
    );
  };

  const toggleArchived = (note: KnowledgeNote) => {
    onChangeNotes((prev) =>
      prev.map((item) =>
        item.id === note.id ? { ...item, archived: !item.archived, updatedAt: new Date().toISOString() } : item,
      ),
    );
    showNotice(note.archived ? 'Заметка возвращена из архива' : 'Заметка в архиве');
  };

  const requestDelete = (note: KnowledgeNote) => setDeleteTarget(note);

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const related = reminders.filter((reminder) => reminder.noteId === deleteTarget.id);
    onChangeNotes((prev) => prev.filter((note) => note.id !== deleteTarget.id));
    onChangeReminders((prev) => prev.filter((reminder) => reminder.noteId !== deleteTarget.id));
    setUndoState({ note: deleteTarget, reminders: related });
    setDeleteTarget(null);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndoState(null), 10_000);
    showNotice('Заметка удалена');
  };

  const undoDelete = () => {
    if (!undoState) return;
    onChangeNotes((prev) => [undoState.note, ...prev]);
    if (undoState.reminders.length) {
      onChangeReminders((prev) => [...prev, ...undoState.reminders]);
    }
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    setUndoState(null);
    showNotice('Удаление отменено');
  };

  const saveReminders = (noteId: string, next: KnowledgeReminder[]) => {
    onChangeReminders((prev) => [...prev.filter((reminder) => reminder.noteId !== noteId), ...next]);
    setReminderNoteId(null);
    showNotice(next.length ? 'Напоминания сохранены' : 'Напоминания удалены');
  };

  const addStarter = (starter: (typeof KNOWLEDGE_STARTERS)[number]) => {
    const note = emptyKnowledgeNote({
      title: starter.title,
      content: starter.content,
      category: starter.category,
      tags: starter.tags,
    });
    setEditing(note);
    setEditingOriginal(null);
  };

  const historyNote = historyNoteId ? notes.find((note) => note.id === historyNoteId) : null;
  const reminderNote = reminderNoteId ? notes.find((note) => note.id === reminderNoteId) : null;
  const noteReminders = reminderNote ? reminders.filter((reminder) => reminder.noteId === reminderNote.id) : [];

  const restoreVersion = (note: KnowledgeNote, revisionId: string) => {
    const restored = restoreKnowledgeRevision(note, revisionId);
    onChangeNotes((prev) => prev.map((item) => (item.id === note.id ? restored : item)));
    setHistoryNoteId(null);
    setEditing(null);
    setEditingOriginal(null);
    showNotice('Версия восстановлена');
  };

  const toggleNoteSelection = (id: string) => {
    setSelectedNoteIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const cancelBatchVerify = () => {
    batchAbortRef.current?.abort();
  };

  const runBatchVerify = async (mode: 'changed' | 'all' | 'selected') => {
    if (batchRunningRef.current) return;
    const pool = mode === 'changed' ? changedNotes : mode === 'selected' ? selectedNotes : activeNotes;
    const target = pool.filter((note) => note.title.trim() && note.content.trim());
    if (!target.length) {
      const text =
        mode === 'changed'
          ? 'Изменённых заметок нет — всё проверено.'
          : mode === 'selected'
            ? 'Выберите заметки для проверки.'
            : 'Нет заметок для проверки.';
      setBatchMessage({ tone: 'muted', text });
      showNotice(text);
      return;
    }
    if (!aiAvailable) {
      setBatchMessage({
        tone: 'error',
        text: 'Проверка ИИ недоступна: на сервере не настроен ключ ИИ.',
      });
      return;
    }

    batchRunningRef.current = true;
    const controller = new AbortController();
    batchAbortRef.current = controller;
    const total = target.length;
    let done = 0;
    let verifiedCount = 0;
    let failedCount = 0;
    let firstError = '';
    let cancelled = false;
    const snapshotUpdatedAt = new Map(target.map((note) => [note.id, note.updatedAt]));

    setBatchMessage(null);
    setBatchProgress({ done: 0, total });

    try {
      for (const chunk of chunkKnowledgeBatch(target)) {
        if (controller.signal.aborted) {
          cancelled = true;
          break;
        }
        try {
          const res = await apiFetch('/api/knowledge/verify-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify(buildBatchVerificationPayload(chunk)),
          });
          const data = await res.json().catch(() => null);
          if (!res.ok) {
            failedCount += chunk.length;
            done += chunk.length;
            if (!firstError) {
              firstError =
                data?.message ||
                (res.status === 503
                  ? 'Проверка ИИ недоступна: на сервере не настроен ключ ИИ.'
                  : `Не удалось проверить заметки (HTTP ${res.status}).`);
            }
            setBatchProgress({ done, total });
            continue;
          }

          const results = normalizeBatchVerificationResponse(data);
          const byId = new Map(results.map((item) => [item.id, item]));
          for (const sent of chunk) {
            const result = byId.get(sent.id);
            if (result?.ok && result.review) {
              const review = result.review;
              const sentUpdatedAt = snapshotUpdatedAt.get(sent.id);
              onChangeNotes((prev) =>
                prev.map((note) => {
                  if (note.id !== sent.id) return note;
                  // Пока шла проверка, заметку могли отредактировать — не перетираем.
                  if (sentUpdatedAt !== undefined && note.updatedAt !== sentUpdatedAt) return note;
                  return applyKnowledgeVerification(note, review);
                }),
              );
              verifiedCount += 1;
            } else {
              failedCount += 1;
              if (!firstError) {
                firstError = result?.message || result?.error || 'Не удалось проверить заметку.';
              }
            }
            done += 1;
          }
          setBatchProgress({ done, total });
        } catch (error: any) {
          if (error?.name === 'AbortError' || controller.signal.aborted) {
            cancelled = true;
            break;
          }
          failedCount += chunk.length;
          done += chunk.length;
          if (!firstError) firstError = error?.message || 'Сеть недоступна. Проверка не выполнена.';
          setBatchProgress({ done, total });
        }
      }
    } finally {
      batchRunningRef.current = false;
      batchAbortRef.current = null;
      setBatchProgress(null);
      if (cancelled) {
        setBatchMessage({
          tone: 'muted',
          text: `Проверка отменена: обработано ${done} из ${total}.`,
        });
        showNotice('Проверка отменена');
      } else if (failedCount > 0) {
        setBatchMessage({
          tone: verifiedCount > 0 ? 'muted' : 'error',
          text: `Проверено ${verifiedCount} из ${total}, ошибок: ${failedCount}${firstError ? ` — ${firstError}` : ''}`,
        });
        showNotice(verifiedCount > 0 ? 'Часть заметок проверена' : 'Проверка не удалась');
      } else {
        setBatchMessage({ tone: 'ok', text: `Проверено ${verifiedCount} из ${total}.` });
        if (mode === 'selected') setSelectedNoteIds(new Set());
        showNotice('Проверка завершена');
      }
    }
  };

  return (
    <div className="space-y-3">
      {/* Шапка */}
      <div id="tour-knowledge-header" className="rounded-2xl border border-[#1f2c3a] bg-gradient-to-br from-[#101a23] to-[#0b1118] p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-300">
              <BookOpen className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold tracking-tight text-slate-100">Заметки</h2>
              <p className="text-[10px] leading-snug text-slate-500">
                Личные шпаргалки с источниками, проверкой ИИ и напоминаниями
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openNew}
            className="flex shrink-0 items-center gap-1 rounded-xl bg-emerald-500 px-2.5 py-2 text-[10px] font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" /> Заметка
          </button>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5">
          <div className="rounded-xl border border-[#22303f] bg-[#0b1016] px-2 py-1.5">
            <div className="text-[10px] text-slate-500">Всего</div>
            <div className="text-sm font-extrabold text-slate-100">{counts.total}</div>
          </div>
          <div className="rounded-xl border border-[#22303f] bg-[#0b1016] px-2 py-1.5">
            <div className="text-[10px] text-slate-500">Проверено</div>
            <div className="text-sm font-extrabold text-emerald-300">{counts.checked}</div>
          </div>
          <div className="rounded-xl border border-[#22303f] bg-[#0b1016] px-2 py-1.5">
            <div className="text-[10px] text-slate-500">Вопросы</div>
            <div className="text-sm font-extrabold text-amber-300">{counts.needsReview}</div>
          </div>
        </div>
      </div>

      {/* Батч-проверка ИИ */}
      <div id="knowledge-batch-panel" className="space-y-2 rounded-2xl border border-[#1f2c3a] bg-[#0f1720] p-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-100">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              Проверка заметок ИИ
            </div>
            <div className="mt-0.5 text-[10px] leading-snug text-slate-500">
              Пакетами до {KNOWLEDGE_VERIFY_BATCH_LIMIT} заметок · изменено после проверки:{' '}
              <span className="font-bold text-amber-300">{changedNotes.length}</span> · выбрано:{' '}
              <span className="font-bold text-cyan-300">{selectedNotes.length}</span>
            </div>
          </div>
          {batchProgress ? (
            <button
              type="button"
              id="knowledge-batch-cancel"
              onClick={cancelBatchVerify}
              className="shrink-0 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[10px] font-bold text-rose-200 hover:bg-rose-500/20"
            >
              Отменить
            </button>
          ) : null}
        </div>

        {!aiAvailable ? (
          <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2 py-1.5 text-[10px] leading-snug text-amber-200">
            Проверка ИИ недоступна: на сервере не настроен ключ ИИ.
          </div>
        ) : null}

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            id="knowledge-verify-changed"
            onClick={() => runBatchVerify('changed')}
            disabled={!aiAvailable || Boolean(batchProgress) || changedNotes.length === 0}
            title="Проверить заметки, которые менялись после последней проверки или ещё не проверялись"
            className="min-w-0 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[10px] font-bold text-amber-200 hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="block truncate">Изменённые ({changedNotes.length})</span>
          </button>
          <button
            type="button"
            id="knowledge-verify-all"
            onClick={() => runBatchVerify('all')}
            disabled={!aiAvailable || Boolean(batchProgress) || activeNotes.length === 0}
            title="Проверить все активные заметки"
            className="min-w-0 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="block truncate">Все ({activeNotes.length})</span>
          </button>
          <button
            type="button"
            id="knowledge-verify-selected"
            onClick={() => runBatchVerify('selected')}
            disabled={!aiAvailable || Boolean(batchProgress) || selectedNotes.length === 0}
            title="Проверить отмеченные галочкой заметки"
            className="min-w-0 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2 py-1.5 text-[10px] font-bold text-cyan-200 hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="block truncate">Выбранные ({selectedNotes.length})</span>
          </button>
        </div>

        {batchProgress ? (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
              <span className="flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin text-emerald-400" />
                Проверяем заметки…
              </span>
              <span className="font-mono font-bold text-emerald-300">
                {batchProgress.done} из {batchProgress.total}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#18232f]">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{
                  width: `${batchProgress.total ? Math.round((batchProgress.done / batchProgress.total) * 100) : 0}%`,
                }}
              />
            </div>
          </div>
        ) : null}

        {batchMessage ? (
          <div
            role="status"
            className={`rounded-lg border px-2 py-1.5 text-[10px] leading-snug ${
              batchMessage.tone === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : batchMessage.tone === 'error'
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                  : 'border-[#2a3a4a] bg-[#0b1016] text-slate-400'
            }`}
          >
            {batchMessage.text}
          </div>
        ) : null}
      </div>

      {/* Пора показать */}
      {due.length > 0 ? (
        <div className="space-y-1.5">
          {due.map((item) => (
            <div
              key={item.key}
              className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5"
            >
              <Bell className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold text-amber-200">Напоминание</div>
                <button
                  type="button"
                  onClick={() => openNote(item.note)}
                  className="mt-0.5 block w-full text-left text-[11px] font-semibold text-slate-100 hover:text-emerald-300"
                >
                  {item.note.title}
                </button>
                <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-slate-300">{item.note.content}</div>
              </div>
              <button
                type="button"
                onClick={() => dismissDue(item.key)}
                className="shrink-0 rounded-lg bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-500/25"
              >
                Понял
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {/* Поиск и фильтры */}
      <div id="tour-knowledge-filters" className="space-y-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск по заметкам, тегам и источникам…"
            className="w-full rounded-xl border border-[#22303f] bg-[#101820] py-2 pl-8 pr-8 text-[11px] text-slate-200 outline-none focus:border-emerald-500/60"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-500 hover:text-slate-300"
              aria-label="Очистить поиск"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <div className="flex gap-1 overflow-x-auto pb-0.5">
          <Chip active={category === 'all'} onClick={() => setCategory('all')} count={counts.total}>
            Все
          </Chip>
          {KNOWLEDGE_CATEGORIES.map((item) => {
            const count = notes.filter((note) => !note.archived && note.category === item.id).length;
            return (
              <Chip
                key={item.id}
                active={category === item.id}
                onClick={() => setCategory(item.id)}
                count={count}
              >
                {item.label}
              </Chip>
            );
          })}
        </div>

        {tags.length ? (
          <div className="flex gap-1 overflow-x-auto pb-0.5">
            <Chip active={!tag} onClick={() => setTag(null)}>
              #все теги
            </Chip>
            {tags.map((item) => (
              <Chip key={item} active={tag === item} onClick={() => setTag(tag === item ? null : item)}>
                #{item}
              </Chip>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1">
            <Chip active={!archivedView} onClick={() => setArchivedView(false)}>
              Активные
            </Chip>
            <Chip active={archivedView} onClick={() => setArchivedView(true)} count={counts.archived}>
              Архив
            </Chip>
          </div>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as KnowledgeNote['status'] | 'all')}
            className="ml-auto rounded-lg border border-[#22303f] bg-[#111a23] px-2 py-1 text-[10px] text-slate-400 outline-none focus:border-emerald-500/60"
          >
            <option value="all">Любой статус</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Список */}
      <div id="tour-knowledge-list">
      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#2b3d51] bg-[#0b1016] p-4">
          <div className="mx-auto max-w-sm text-center">
            <BookOpen className="mx-auto mb-2 h-7 w-7 text-slate-600" />
            <div className="text-xs font-bold text-slate-200">
              {archivedView ? 'В архиве пусто' : query || category !== 'all' || tag ? 'Ничего не найдено' : 'Пока нет заметок'}
            </div>
            <div className="mt-1 text-[10px] leading-relaxed text-slate-500">
              {archivedView
                ? 'Сюда попадают заметки, которые вы убрали из основного списка.'
                : 'Добавьте то, что узнали: технику, питание, восстановление или противопоказания. ИИ поможет проверить формулировки.'}
            </div>
          </div>

          {!archivedView && !query && category === 'all' && !tag ? (
            <div className="mt-3 space-y-1.5">
              <div className="text-center text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Начать с примера
              </div>
              {KNOWLEDGE_STARTERS.map((starter) => (
                <button
                  key={starter.id}
                  type="button"
                  onClick={() => addStarter(starter)}
                  className="flex w-full items-center gap-2 rounded-xl border border-[#22303f] bg-[#101820] p-2 text-left hover:border-emerald-500/40"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[10px] font-bold text-slate-200">{starter.label}</span>
                    <span className="block truncate text-[10px] text-slate-500">
                      {CATEGORY_BY_ID.get(starter.category)?.label} · черновик для проверки
                    </span>
                  </span>
                  <ChevronRight className="ml-auto h-3.5 w-3.5 shrink-0 text-slate-600" />
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          {pinned.length ? (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Pin className="h-3 w-3" /> Закреплённые
              </div>
              {pinned.map((note) => (
                <NoteCard
                  key={note.id}
                  note={note}
                  reminders={reminders.filter((reminder) => reminder.noteId === note.id)}
                  selectable={!note.archived}
                  selected={selectedNoteIds.has(note.id)}
                  onToggleSelect={() => toggleNoteSelection(note.id)}
                  onOpen={() => openNote(note)}
                  onPin={() => togglePinned(note)}
                  onArchive={() => toggleArchived(note)}
                  onDelete={() => requestDelete(note)}
                  onReminders={() => setReminderNoteId(note.id)}
                />
              ))}
            </div>
          ) : null}

          <div className="space-y-1.5">
            {pinned.length && regular.length ? (
              <div className="px-1 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">Все заметки</div>
            ) : null}
            {regular.map((note) => (
              <NoteCard
                key={note.id}
                note={note}
                reminders={reminders.filter((reminder) => reminder.noteId === note.id)}
                selectable={!note.archived}
                selected={selectedNoteIds.has(note.id)}
                onToggleSelect={() => toggleNoteSelection(note.id)}
                onOpen={() => openNote(note)}
                onPin={() => togglePinned(note)}
                onArchive={() => toggleArchived(note)}
                onDelete={() => requestDelete(note)}
                onReminders={() => setReminderNoteId(note.id)}
              />
            ))}
          </div>
        </div>
      )}
      </div>

      <div className="flex items-start gap-1.5 rounded-xl border border-[#22303f] bg-[#0b1016] p-2 text-[10px] leading-relaxed text-slate-500">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
        <span>
          Заметки — образовательный инструмент. ИИ может ошибаться; проверяйте важные утверждения
          по первоисточникам и не используйте заметки вместо консультации врача.
        </span>
      </div>

      {/* Модалки */}
      {editing ? (
        <NoteEditor
          key={editing.id + (editing.updatedAt || '')}
          note={editing}
          original={editingOriginal}
          linkedExercises={linkedExercises}
          linkedCycles={linkedCycles}
          onSave={saveNote}
          onClose={() => {
            setEditing(null);
            setEditingOriginal(null);
          }}
          onOpenHistory={() => {
            if (editingOriginal) setHistoryNoteId(editingOriginal.id);
          }}
          onAskAi={onAskAi}
          aiAvailable={aiAvailable}
        />
      ) : null}

      {historyNote ? (
        <HistoryModal
          note={historyNote}
          onRestore={(revisionId) => restoreVersion(historyNote, revisionId)}
          onClose={() => setHistoryNoteId(null)}
        />
      ) : null}

      {reminderNote ? (
        <ReminderEditor
          key={reminderNote.id}
          note={reminderNote}
          reminders={noteReminders}
          onSave={(next) => saveReminders(reminderNote.id, next)}
          onClose={() => setReminderNoteId(null)}
        />
      ) : null}

      {deleteTarget ? (
        <ModalShell
          title="Удалить заметку?"
          subtitle={deleteTarget.title}
          icon={<Trash2 className="h-4 w-4 text-rose-400" />}
          onClose={() => setDeleteTarget(null)}
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-[#22303f] px-3 py-1.5 text-[10px] font-bold text-slate-400"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="rounded-lg bg-rose-500 px-3 py-1.5 text-[10px] font-bold text-white"
              >
                Удалить
              </button>
            </div>
          }
        >
          <div className="text-[11px] leading-relaxed text-slate-300">
            Заметка исчезнет из поиска и напоминаний. В течение 10 секунд удаление можно будет отменить.
          </div>
          {reminders.some((reminder) => reminder.noteId === deleteTarget.id) ? (
            <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[10px] text-amber-200">
              У этой заметки есть напоминания — они тоже будут удалены.
            </div>
          ) : null}
        </ModalShell>
      ) : null}

      {/* Тост */}
      {notice ? (
        <div className="fixed bottom-[76px] left-1/2 z-[90] flex -translate-x-1/2 items-center gap-2 rounded-xl border border-[#2a3a4a] bg-[#101a23] px-3 py-2 text-[10px] font-semibold text-slate-200 shadow-2xl">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> {notice}
        </div>
      ) : null}

      {undoState ? (
        <div className="fixed bottom-[76px] left-1/2 z-[90] flex w-[92%] max-w-sm -translate-x-1/2 items-center gap-2 rounded-xl border border-[#2a3a4a] bg-[#101a23] px-3 py-2 shadow-2xl">
          <Trash2 className="h-3.5 w-3.5 shrink-0 text-rose-300" />
          <div className="min-w-0 flex-1 truncate text-[10px] text-slate-300">
            Удалено: {undoState.note.title}
          </div>
          <button
            type="button"
            onClick={undoDelete}
            className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-300"
          >
            <Undo2 className="h-3 w-3" /> Отменить
          </button>
        </div>
      ) : null}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Карточка заметки                                                    */
/* ------------------------------------------------------------------ */

const NoteCard: React.FC<{
  note: KnowledgeNote;
  reminders: KnowledgeReminder[];
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  onOpen: () => void;
  onPin: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onReminders: () => void;
}> = ({
  note,
  reminders,
  selectable = true,
  selected = false,
  onToggleSelect,
  onOpen,
  onPin,
  onArchive,
  onDelete,
  onReminders,
}) => {
  const category = CATEGORY_BY_ID.get(note.category);
  const concerns = reviewHasConcerns(note.aiReview);
  const activeReminders = reminders.filter((reminder) => reminder.enabled);
  const changedSinceCheck = Boolean(note.lastVerifiedAt) && needsKnowledgeVerification(note);

  return (
    <div
      className={`rounded-xl border bg-[#101820] p-2.5 transition-colors ${
        selected ? 'border-cyan-500/50 bg-[#0e1b25]' : 'border-[#22303f] hover:border-[#31465c]'
      }`}
    >
      <div className="flex items-start gap-2">
        {selectable ? (
          <label className="mt-0.5 flex h-5 w-4 shrink-0 cursor-pointer items-center justify-center">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect?.()}
              aria-label={selected ? `Снять выбор: ${note.title}` : `Выбрать заметку: ${note.title}`}
              className="h-3.5 w-3.5 accent-emerald-500"
            />
          </label>
        ) : null}
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded border border-[#2b3d51] bg-[#151f2b] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-400">
              {category?.short || 'Другое'}
            </span>
            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${statusTone[note.status]}`}>
              {STATUS_LABELS[note.status]}
            </span>
            {concerns ? (
              <span className="rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                есть вопросы
              </span>
            ) : null}
            {note.pinned ? <Pin className="h-3 w-3 text-emerald-400" /> : null}
          </div>
          <div className="mt-1 truncate text-[11px] font-bold text-slate-100">{note.title}</div>
          <div className="mt-0.5 line-clamp-2 whitespace-pre-line text-[10px] leading-snug text-slate-400">
            {note.content}
          </div>
          {note.tags.length ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {note.tags.slice(0, 4).map((tag) => (
                <span key={tag} className="rounded bg-[#151f2b] px-1.5 py-0.5 text-[10px] text-slate-500">
                  #{tag}
                </span>
              ))}
              {note.tags.length > 4 ? (
                <span className="text-[10px] text-slate-600">+{note.tags.length - 4}</span>
              ) : null}
            </div>
          ) : null}
        </button>
        <div className="flex shrink-0 flex-col items-center gap-0.5">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onPin}
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-[#1a2636] hover:text-emerald-300"
              aria-label={note.pinned ? 'Открепить' : 'Закрепить'}
            >
              {note.pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
            </button>
            <button
              type="button"
              onClick={onArchive}
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-[#1a2636] hover:text-amber-300"
              aria-label={note.archived ? 'Вернуть из архива' : 'В архив'}
            >
              <Archive className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-rose-500/10 hover:text-rose-300"
              aria-label="Удалить"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onReminders}
              className={`flex h-6 w-6 items-center justify-center rounded-md ${
                activeReminders.length
                  ? 'bg-amber-500/10 text-amber-300'
                  : 'text-slate-500 hover:bg-[#1a2636] hover:text-amber-300'
              }`}
              aria-label="Напоминания"
              title={activeReminders.length ? activeReminders.map(scheduleText).join(' · ') : 'Добавить напоминание'}
            >
              <Bell className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={onOpen}
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-[#1a2636] hover:text-slate-200"
              aria-label="Редактировать"
            >
              <Edit3 className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-2 border-t border-[#1b2533] pt-1.5 text-[10px] text-slate-500">
        <span className="flex items-center gap-1">
          <CalendarDays className="h-2.5 w-2.5" /> {dateLabel(note.updatedAt)}
        </span>
        {note.sources.length ? (
          <span className="flex items-center gap-1">
            <Link2 className="h-2.5 w-2.5" /> {note.sources.length} ист.
          </span>
        ) : null}
        {activeReminders.length ? (
          <span className="flex items-center gap-1 text-amber-400/80">
            <Bell className="h-2.5 w-2.5" /> {activeReminders.map(scheduleText).join(' · ')}
          </span>
        ) : null}
        {note.lastVerifiedAt ? (
          changedSinceCheck ? (
            <span
              title="Заметку меняли после последней проверки — запустите проверку ИИ"
              className="ml-auto flex items-center gap-1 text-amber-400"
            >
              <AlertTriangle className="h-2.5 w-2.5" /> изменено после проверки
            </span>
          ) : (
            <span className="ml-auto flex items-center gap-1 text-emerald-500/80">
              <ShieldCheck className="h-2.5 w-2.5" /> проверено
            </span>
          )
        ) : null}
      </div>
    </div>
  );
};
