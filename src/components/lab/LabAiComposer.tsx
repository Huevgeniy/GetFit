/**
 * ИИ-исследователь Лаборатории.
 *
 * Пользователь пишет обычным текстом, что хочет проверить или записать.
 * Модель возвращает строгий JSON с действиями, сервер их проверяет, а здесь
 * показывается предпросмотр: данные меняются только после подтверждения.
 * Никаких удалений и выдуманных цифр.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Info,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type { CustomMetric, Experiment, UserProfile } from '../../types';
import type { LabAppData } from '../../lib/labSources';
import { buildLabSourceSummary } from '../../lib/labSources';
import { apiFetch } from '../../lib/api';
import { newLabId } from '../../lib/labModel';
import {
  LAB_AI_DISCLAIMER,
  describeLabAiAction,
  sanitizeLabAiActions,
  type LabAiAction,
  type LabAiActionPreview,
} from '../../lib/labAi';
import { LabBadge } from './labUi';

export interface LabAiApplyResult {
  ok: boolean;
  message?: string;
  experimentId?: string;
}

export interface LabAiComposerProps {
  user: UserProfile;
  experiments: Experiment[];
  customMetrics: CustomMetric[];
  labData: LabAppData;
  today: string;
  aiAvailable?: boolean;
  /** Заполнить поле запросом из другого раздела (например, из «Что проверить?»). */
  seed?: { text: string; nonce: number } | null;
  onSeedConsumed?: () => void;
  onApplyAction: (action: LabAiAction) => Promise<LabAiApplyResult>;
  onOpenExperiment: (experimentId: string) => void;
  onNotify?: (text: string, tone?: 'ok' | 'error' | 'info') => void;
}

type ActionStatus = 'pending' | 'applying' | 'applied' | 'skipped' | 'error' | 'info';

interface ActionState {
  action: LabAiAction;
  preview: LabAiActionPreview;
  status: ActionStatus;
  message?: string;
  openExperimentId?: string;
}

interface ComposerReply {
  reply: string;
  provider: string;
  disclaimer: string;
}

const QUICK_PROMPTS = [
  'Помоги оформить исследование: влияет ли сон на силу в жиме лёжа',
  'Запусти пакет: проверю сон, кофеин и шаги',
  'Повтори исследование сна с изменённым протоколом',
  'Какие исказители отметить за сегодня?',
  'Что можно проверить по моим реальным данным?',
  'Добавь свой показатель «Боль в плече» по шкале 1–10',
];

const ACTION_LABELS: Record<LabAiAction['type'], string> = {
  create_experiment: 'Новое исследование',
  update_experiment: 'Изменение',
  log_checkin: 'Замер',
  create_metric: 'Показатель',
  analyze_experiment: 'Разбор',
  ask_clarification: 'Уточнение',
  advice: 'Совет',
};

const TONE_STYLES: Record<LabAiActionPreview['tone'], { border: string; badge: 'cyan' | 'emerald' | 'amber' | 'slate' | 'violet' }> = {
  create: { border: 'border-cyan-500/30', badge: 'cyan' },
  update: { border: 'border-amber-500/30', badge: 'amber' },
  log: { border: 'border-emerald-500/30', badge: 'emerald' },
  metric: { border: 'border-emerald-500/30', badge: 'emerald' },
  analyze: { border: 'border-violet-500/30', badge: 'violet' },
  info: { border: 'border-slate-700', badge: 'slate' },
};

export const LabAiComposer: React.FC<LabAiComposerProps> = ({
  user,
  experiments,
  customMetrics,
  labData,
  today,
  aiAvailable,
  seed,
  onSeedConsumed,
  onApplyAction,
  onOpenExperiment,
  onNotify,
}) => {
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reply, setReply] = useState<ComposerReply | null>(null);
  const [actions, setActions] = useState<ActionState[]>([]);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [applyingAll, setApplyingAll] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!seed) return;
    setMessage(String(seed.text || '').slice(0, 4000));
    setError('');
    const node = textareaRef.current;
    if (node) {
      try {
        node.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch {
        /* старые браузеры */
      }
      node.focus();
    }
    onSeedConsumed?.();
    // Реагируем только на новый seed из другого раздела.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  const unavailable = aiAvailable === false;
  const busy = loading || applyingAll || applyingId !== null;
  const pendingCount = useMemo(
    () => actions.filter((item) => item.status === 'pending' || item.status === 'error').length,
    [actions],
  );

  const setActionStatus = (
    index: number,
    patch: Partial<ActionState>,
  ) => {
    setActions((prev) => prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
  };

  const sendMessage = async (textOverride?: string) => {
    if (busy) return;
    const text = String(textOverride ?? message).trim();
    if (!text) {
      setError('Опишите, что хотите проверить или записать.');
      return;
    }
    if (text.length > 4000) {
      setError('Сообщение слишком длинное — сократите до 4000 символов.');
      return;
    }
    if (unavailable) {
      setError('ИИ-исследователь недоступен: на сервере не настроен ключ ИИ. Ручные формы работают.');
      return;
    }
    setLoading(true);
    setError('');
    setReply(null);
    setActions([]);
    setApplyingId(null);
    setApplyingAll(false);
    try {
      const res = await apiFetch('/api/ai/lab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          today,
          userProfile: user,
          experiments,
          customMetrics,
          sourcesSummary: buildLabSourceSummary(labData),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const fallback =
          res.status === 503
            ? 'ИИ-исследователь недоступен: на сервере не настроен ключ ИИ. Ручные формы Лаборатории работают.'
            : res.status === 502
              ? 'ИИ вернул ответ в неожиданном формате. Попробуйте ещё раз.'
              : 'Не удалось получить ответ ИИ-исследователя.';
        setError(String(data?.message || fallback));
        return;
      }
      const safeActions = sanitizeLabAiActions(Array.isArray(data?.actions) ? data.actions : [], {
        experiments,
        customMetrics,
        today,
      });
      // Если ИИ вернул несколько исследований одним ответом без общего пакета —
      // связываем их одним bundleId/bundleTitle, чтобы они были пакетом.
      const createActions = safeActions.filter(
        (action): action is Extract<LabAiAction, { type: 'create_experiment' }> =>
          action.type === 'create_experiment',
      );
      if (createActions.length > 1) {
        const sharedTitle =
          createActions.map((action) => action.experiment.bundleTitle || '').find(Boolean) ||
          'Пакет исследований';
        const sharedId =
          createActions.map((action) => action.experiment.bundleId || '').find(Boolean) ||
          newLabId('bnd');
        for (const action of createActions) {
          if (!action.experiment.bundleId) action.experiment.bundleId = sharedId;
          if (!action.experiment.bundleTitle) action.experiment.bundleTitle = sharedTitle;
        }
      }
      const context = { experiments, customMetrics, today };
      const nextActions: ActionState[] = safeActions.map((action) => ({
        action,
        preview: describeLabAiAction(action, context),
        status:
          action.type === 'ask_clarification' || action.type === 'advice' ? 'info' : 'pending',
      }));
      const nextReply: ComposerReply = {
        reply: String(data?.reply || '').trim().slice(0, 2000),
        provider: String(data?.aiProvider || '').slice(0, 32),
        disclaimer: String(data?.disclaimer || LAB_AI_DISCLAIMER).slice(0, 400),
      };
      setReply(nextReply);
      setActions(nextActions);
      setMessage('');
      if (!nextReply.reply && nextActions.length === 0) {
        setError('ИИ не вернул ни ответа, ни действий. Попробуйте переформулировать запрос.');
      }
    } catch (err: any) {
      setError(
        err?.message
          ? `Нет связи с ИИ-исследователем: ${err.message}`
          : 'Нет связи с сервером. Проверьте подключение и попробуйте ещё раз.',
      );
    } finally {
      setLoading(false);
    }
  };

  const runAt = async (index: number, item: ActionState): Promise<boolean> => {
    setApplyingId(item.action.id || `action_${index}`);
    setActionStatus(index, { status: 'applying', message: undefined });
    try {
      const result = await onApplyAction(item.action);
      if (result.ok) {
        setActionStatus(index, {
          status: 'applied',
          message: result.message,
          openExperimentId: result.experimentId,
        });
        // analyze_experiment сам показывает тост об успехе/ошибке — не дублируем.
        if (item.action.type !== 'analyze_experiment') {
          onNotify?.(result.message || 'Действие применено.', 'ok');
        }
        return true;
      }
      const text = result.message || 'Не удалось применить действие.';
      setActionStatus(index, { status: 'error', message: text });
      return false;
    } catch (err: any) {
      const text = err?.message || 'Не удалось применить действие.';
      setActionStatus(index, { status: 'error', message: text });
      return false;
    }
  };

  const handleApplyOne = async (index: number) => {
    if (busy) return;
    const item = actions[index];
    if (!item || (item.status !== 'pending' && item.status !== 'error')) return;
    setError('');
    await runAt(index, item);
    setApplyingId(null);
  };

  const handleSkip = (index: number) => {
    if (busy) return;
    const item = actions[index];
    if (!item || item.status !== 'pending') return;
    setActionStatus(index, { status: 'skipped' });
  };

  const handleRetry = async (index: number) => {
    if (busy) return;
    const item = actions[index];
    if (!item || item.status !== 'error') return;
    await handleApplyOne(index);
  };

  const handleApplyAll = async () => {
    if (busy) return;
    const targets = actions
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.status === 'pending' || item.status === 'error');
    if (!targets.length) return;
    setApplyingAll(true);
    setError('');
    for (const target of targets) {
      await runAt(target.index, target.item);
    }
    setApplyingId(null);
    setApplyingAll(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void sendMessage();
    }
  };

  return (
    <section
      id="lab-ai-composer"
      className="rounded-2xl bg-gradient-to-br from-cyan-950/40 via-[#0e141b] to-indigo-950/30 border border-cyan-500/30 p-3.5 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" />
            ИИ-исследователь
          </h3>
          <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
            Напишите, что хотите проверить или записать. ИИ предложит исследование, замер или
            показатель — вы проверите предпросмотр и подтвердите. Удалять данные ИИ не умеет.
          </p>
        </div>
        <LabBadge tone="cyan">N=1</LabBadge>
      </div>

      {unavailable && (
        <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            ИИ-исследователь недоступен: на сервере не настроен ключ Gemini, Groq или DeepSeek.
            Ручные формы Лаборатории работают как обычно.
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={unavailable || busy}
            onClick={() => void sendMessage(prompt)}
            className="px-2.5 py-1.5 rounded-lg text-[10px] font-semibold bg-slate-900/80 text-slate-300 border border-slate-700/80 hover:border-cyan-500/40 hover:text-cyan-200 transition disabled:opacity-40 text-left"
          >
            {prompt}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        <label htmlFor="lab-ai-input" className="sr-only">
          Запрос ИИ-исследователю
        </label>
        <textarea
          id="lab-ai-input"
          ref={textareaRef}
          value={message}
          onChange={(event) => {
            setMessage(event.target.value);
            if (error) setError('');
          }}
          onKeyDown={handleKeyDown}
          rows={2}
          maxLength={4000}
          disabled={loading || unavailable}
          placeholder="Например: «Хочу проверить, влияет ли вода на самочувствие на тренировке» или «Запиши, что сегодня выпил 5 г креатина»"
          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 resize-none disabled:opacity-60"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-slate-500">
            Ctrl+Enter — отправить · ИИ не выдумывает цифры и даёт только предпросмотр
          </span>
          <button
            type="button"
            onClick={() => void sendMessage()}
            disabled={busy || unavailable || !message.trim()}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 disabled:opacity-50 transition flex items-center gap-1.5 shrink-0"
          >
            {loading ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            {loading ? 'Думает…' : 'Спросить ИИ'}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-300 leading-relaxed flex items-start gap-2"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {reply && (
        <div className="space-y-2.5">
          <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase font-bold text-cyan-400">Ответ ИИ</span>
              <span className="text-[10px] text-slate-500">
                {reply.provider && reply.provider !== 'heuristic' ? `провайдер: ${reply.provider}` : 'предпросмотр'}
              </span>
            </div>
            {reply.reply ? (
              <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">{reply.reply}</p>
            ) : (
              <p className="text-[11px] text-slate-400">ИИ не добавил текстового пояснения.</p>
            )}
          </div>

          {actions.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] uppercase font-bold text-slate-400">
                  Предпросмотр действий ({actions.length})
                </span>
                {pendingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleApplyAll()}
                    disabled={busy}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition flex items-center gap-1.5"
                  >
                    {applyingAll ? (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    ) : (
                      <Check className="w-3 h-3" />
                    )}
                    {applyingAll ? 'Применяем…' : `Подтвердить все (${pendingCount})`}
                  </button>
                )}
              </div>

              {actions.map((item, index) => {
                const tone = TONE_STYLES[item.preview.tone] || TONE_STYLES.info;
                const actionable =
                  item.action.type !== 'ask_clarification' && item.action.type !== 'advice';
                const canApply = actionable && (item.status === 'pending' || item.status === 'error');
                const isApplying = item.status === 'applying';
                return (
                  <div
                    key={`${item.action.id || 'action'}-${index}`}
                    className={`p-3 rounded-xl bg-slate-950/60 border ${tone.border} space-y-2 ${
                      item.status === 'skipped' ? 'opacity-60' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <LabBadge tone={tone.badge}>{ACTION_LABELS[item.action.type]}</LabBadge>
                          <span className="text-xs font-bold text-white">{item.preview.title}</span>
                        </div>
                        {item.preview.lines.length > 0 && (
                          <ul className="mt-1.5 space-y-0.5">
                            {item.preview.lines.map((line, lineIndex) => (
                              <li
                                key={lineIndex}
                                className="text-[11px] text-slate-300 leading-relaxed break-words"
                              >
                                {line}
                              </li>
                            ))}
                          </ul>
                        )}
                        {'rationale' in item.action && item.action.rationale && (
                          <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                            Почему: {item.action.rationale}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0">
                        {item.status === 'applied' && (
                          <LabBadge tone="emerald">
                            <Check className="w-2.5 h-2.5" />
                            применено
                          </LabBadge>
                        )}
                        {item.status === 'skipped' && <LabBadge tone="slate">пропущено</LabBadge>}
                        {item.status === 'error' && <LabBadge tone="amber">ошибка</LabBadge>}
                        {isApplying && <LabBadge tone="cyan">применяем…</LabBadge>}
                        {item.status === 'pending' && <LabBadge tone="slate">ждёт подтверждения</LabBadge>}
                      </span>
                    </div>

                    {!actionable && (
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                        <Info className="w-3 h-3 shrink-0" />
                        {item.action.type === 'ask_clarification'
                          ? 'Ответьте ИИ в поле выше, чтобы продолжить.'
                          : 'Совет не меняет данные.'}
                      </div>
                    )}

                    {item.status === 'applied' && item.message && (
                      <p className="text-[11px] text-emerald-300 leading-relaxed">{item.message}</p>
                    )}
                    {item.status === 'error' && item.message && (
                      <p className="text-[11px] text-rose-300 leading-relaxed">{item.message}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5">
                      {canApply && item.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleApplyOne(index)}
                            disabled={busy}
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25 disabled:opacity-50 transition flex items-center gap-1"
                          >
                            {isApplying ? (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            ) : (
                              <Check className="w-3 h-3" />
                            )}
                            Подтвердить
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSkip(index)}
                            disabled={busy}
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-900 text-slate-400 border border-slate-700 hover:text-white disabled:opacity-50 transition flex items-center gap-1"
                          >
                            <X className="w-3 h-3" />
                            Пропустить
                          </button>
                        </>
                      )}
                      {item.status === 'error' && (
                        <button
                          type="button"
                          onClick={() => void handleRetry(index)}
                          disabled={busy}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/40 hover:bg-amber-500/25 disabled:opacity-50 transition flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Повторить
                        </button>
                      )}
                      {item.status === 'applied' && item.openExperimentId && (
                        <button
                          type="button"
                          onClick={() => onOpenExperiment(item.openExperimentId!)}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/25 transition flex items-center gap-1"
                        >
                          <ArrowUpRight className="w-3 h-3" />
                          Открыть исследование
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <p className="text-[10px] text-slate-500 leading-relaxed flex items-start gap-1.5">
            <Info className="w-3 h-3 shrink-0 mt-0.5" />
            {reply.disclaimer || LAB_AI_DISCLAIMER}
          </p>
        </div>
      )}
    </section>
  );
};
