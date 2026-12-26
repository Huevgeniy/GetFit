import React, { useState } from 'react';
import { 
  Sparkles, 
  X, 
  ShieldCheck, 
  BrainCircuit, 
  AlertCircle, 
  Pill, 
  Dumbbell, 
  Check, 
  Zap,
  Info
} from 'lucide-react';
import { AiMemoryEntry, UserProfile } from '../types';
import { AI_MEMORY_FIELDS, aiMemoryLabel, normalizeAiMemory } from '../lib/aiContext';

interface AiSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  onUpdateUser: (updated: Partial<UserProfile>) => void;
}

const QUICK_PROMPT_PRESETS = [
  'Фокус на жим лежа и гипертрофию верха тела',
  'Не предлагать становую тягу и осевую нагрузку (грыжа поясницы)',
  'Строго научный подход и нагрузка по самочувствию',
  'Подготовка к соревнованиям по пауэрлифтингу WRPF',
  'Тренируюсь дома: только гантели до 24 кг и турник',
  'Акцент на восстановление, суставы и снижение травматизма',
];

const QUICK_SUPPLEMENTS = [
  'Креатин моногидрат 5г',
  'Сывороточный протеин 30г',
  'Омега-3 2000мг',
  'Витамин D3 + K2',
  'Магний бисглицинат 400мг',
  'Кофеин 200мг перед тренировкой',
];

export const AiSettingsModal: React.FC<AiSettingsModalProps> = ({
  isOpen,
  onClose,
  user,
  onUpdateUser,
}) => {
  const [personalPrompt, setPersonalPrompt] = useState(user.aiPersonalPrompt || '');
  const [injuries, setInjuries] = useState(user.injuriesAndLimitations || '');
  const [supplements, setSupplements] = useState(user.activeSupplements || '');
  const [trainingStyle, setTrainingStyle] = useState<UserProfile['trainingStylePreference']>(
    user.trainingStylePreference || 'strength_powerlifting'
  );
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [memory, setMemory] = useState<AiMemoryEntry[]>(() => normalizeAiMemory(user.aiMemory));
  const [newMemoryKey, setNewMemoryKey] = useState('');
  const [newMemoryValue, setNewMemoryValue] = useState('');

  if (!isOpen) return null;

  const handleMemoryChange = (key: string, value: string) => {
    setMemory((prev) =>
      prev.map((entry) => (entry.key === key ? { ...entry, value, updatedAt: new Date().toISOString(), source: 'user' } : entry)),
    );
  };

  const handleMemoryDelete = (key: string) => {
    setMemory((prev) => prev.filter((entry) => entry.key !== key));
  };

  const handleMemoryAdd = () => {
    const key = newMemoryKey.trim();
    const value = newMemoryValue.trim();
    if (!key || !value) return;
    setMemory((prev) => {
      const filtered = prev.filter((entry) => entry.key !== key);
      return [
        ...filtered,
        {
          key,
          label: aiMemoryLabel(key),
          value,
          source: 'user' as const,
          updatedAt: new Date().toISOString(),
        },
      ].sort((a, b) => a.key.localeCompare(b.key));
    });
    setNewMemoryKey('');
    setNewMemoryValue('');
  };

  const handleSave = () => {
    const cleanedMemory = normalizeAiMemory(
      memory.filter((entry) => entry.value.trim().length > 0 && entry.key.trim().length > 0),
    ).map((entry) => ({ ...entry, value: entry.value.trim() }));
    onUpdateUser({
      aiPersonalPrompt: personalPrompt.trim(),
      injuriesAndLimitations: injuries.trim(),
      activeSupplements: supplements.trim(),
      trainingStylePreference: trainingStyle,
      aiMemory: cleanedMemory,
    });
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 900);
  };

  const handleAddPreset = (preset: string) => {
    if (personalPrompt.includes(preset)) return;
    setPersonalPrompt(prev => prev ? `${prev.trim()}\n• ${preset}` : `• ${preset}`);
  };

  const handleAddSupplement = (supp: string) => {
    if (supplements.includes(supp)) return;
    setSupplements(prev => prev ? `${prev.trim()}, ${supp}` : supp);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div 
        id="ai-settings-modal"
        className="w-full max-w-lg bg-[#0f1720] border border-[#1e293b] rounded-2xl p-5 shadow-2xl flex flex-col max-h-[90vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[#1e293b]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-cyan-500/20 to-emerald-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <BrainCircuit className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-1.5">
                Настройки ИИ-тренера
              </h2>
              <p className="text-xs text-slate-400">Подстройте подсказки под свои цели и особенности</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Section: Style of training */}
        <div className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
              <Dumbbell className="w-3.5 h-3.5 text-amber-400" />
              Приоритетная методика тренировок
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'strength_powerlifting', label: 'Пауэрлифтинг', desc: 'Нормативы WRPF, сила' },
                { id: 'hypertrophy_bodybuilding', label: 'Бодибилдинг и масса', desc: 'Рост мышц и объёма' },
                { id: 'streetlifting_calisthenics', label: 'Стритлифтинг', desc: 'Подтягивания и брусья с весом' },
                { id: 'functional_endurance', label: 'Общая форма и выносливость', desc: 'Функционал и дыхание' },
              ].map(style => (
                <button
                  key={style.id}
                  type="button"
                  onClick={() => setTrainingStyle(style.id as any)}
                  className={`p-2.5 rounded-xl text-left border transition text-xs ${
                    trainingStyle === style.id
                      ? 'bg-amber-500/10 border-amber-500/50 text-white shadow-sm'
                      : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="font-bold text-slate-200">{style.label}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{style.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Section: Personal Prompt for AI */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                Личные указания для ИИ
              </label>
              <span className="text-[10px] text-slate-400">Учитываются в каждом запросе</span>
            </div>
            <textarea
              value={personalPrompt}
              onChange={e => setPersonalPrompt(e.target.value)}
              placeholder="Например: Готовлюсь к нормативу КМС по жиму WRPF в категории до 82,5 кг. Предлагай прогрессию по самочувствию. Не предлагай становую тягу..."
              rows={4}
              className="w-full bg-[#0a0f14] border border-[#1e293b] rounded-xl p-3 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500/60 transition"
            />

            {/* Quick Presets */}
            <div className="mt-2">
              <div className="text-[11px] text-slate-400 mb-1.5 flex items-center gap-1">
                <Zap className="w-3 h-3 text-amber-400" />
                Быстро добавить в указания:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPT_PRESETS.map((preset, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleAddPreset(preset)}
                    className="text-[11px] px-2 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700/60 transition flex items-center gap-1 text-left"
                  >
                    <span>+</span> {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Section: Injuries and Limitations */}
          <div>
            <label className="text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
              Травмы и физические ограничения (Обязательно для безопасности)
            </label>
            <input
              type="text"
              value={injuries}
              onChange={e => setInjuries(e.target.value)}
              placeholder="Например: плечевой импинджмент справа, грыжа поясницы L5-S1"
              className="w-full bg-[#0a0f14] border border-[#1e293b] rounded-xl px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-rose-500/60 transition"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              ИИ будет автоматически фильтровать опасные упражнения и предупреждать о нагрузке на эти зоны.
            </p>
          </div>

          {/* Section: Active Supplements */}
          <div>
            <label className="text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
              <Pill className="w-3.5 h-3.5 text-emerald-400" />
              Спортивное питание и добавки (для разбора в лаборатории)
            </label>
            <input
              type="text"
              value={supplements}
              onChange={e => setSupplements(e.target.value)}
              placeholder="Креатин 5 г, Омега-3 2000 мг, Протеин 30 г"
              className="w-full bg-[#0a0f14] border border-[#1e293b] rounded-xl px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-500/60 transition"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {QUICK_SUPPLEMENTS.map((supp, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleAddSupplement(supp)}
                  className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-950/40 text-emerald-300 border border-emerald-800/40 hover:bg-emerald-900/50 transition"
                >
                  + {supp}
                </button>
              ))}
            </div>
          </div>

          {/* Section: What AI knows about me */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <BrainCircuit className="w-3.5 h-3.5 text-cyan-400" />
                Что ИИ знает обо мне
              </label>
              <span className="text-[10px] text-slate-400">Не переспрашивает эти факты</span>
            </div>
            <div className="space-y-2">
              {memory.length === 0 && (
                <p className="text-[11px] text-slate-500 bg-[#0a0f14] border border-[#1e293b] rounded-xl px-3 py-2">
                  Пока пусто. Факты появятся из ответов ИИ-наставнику и разборов — или добавьте вручную ниже.
                </p>
              )}
              {memory.map((entry) => (
                <div key={entry.key} className="flex items-center gap-2">
                  <span className="w-36 shrink-0 text-[11px] text-slate-400 truncate" title={entry.label || aiMemoryLabel(entry.key)}>
                    {entry.label || aiMemoryLabel(entry.key)}
                  </span>
                  <input
                    type="text"
                    value={entry.value}
                    onChange={(event) => handleMemoryChange(entry.key, event.target.value)}
                    className="flex-1 min-w-0 bg-[#0a0f14] border border-[#1e293b] rounded-lg px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
                  />
                  <button
                    type="button"
                    aria-label="Удалить факт"
                    onClick={() => handleMemoryDelete(entry.key)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <div className="flex items-center gap-2 pt-1">
                <select
                  value={newMemoryKey}
                  onChange={(event) => setNewMemoryKey(event.target.value)}
                  className="w-36 shrink-0 bg-[#0a0f14] border border-[#1e293b] rounded-lg px-2 py-1.5 text-[11px] text-slate-300 focus:outline-none focus:border-cyan-500/60"
                >
                  <option value="">Добавить факт…</option>
                  {AI_MEMORY_FIELDS.filter((field) => !memory.some((entry) => entry.key === field.key)).map((field) => (
                    <option key={field.key} value={field.key}>
                      {field.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newMemoryValue}
                  onChange={(event) => setNewMemoryValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') handleMemoryAdd();
                  }}
                  placeholder="Значение"
                  className="flex-1 min-w-0 bg-[#0a0f14] border border-[#1e293b] rounded-lg px-2 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500/60"
                />
                <button
                  type="button"
                  onClick={handleMemoryAdd}
                  disabled={!newMemoryKey || !newMemoryValue.trim()}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 disabled:opacity-40 hover:bg-cyan-500/25 transition"
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="mt-6 pt-4 border-t border-[#1e293b] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white bg-slate-900 border border-slate-800 transition"
          >
            Отмена
          </button>
          <button
            id="save-ai-settings-btn"
            type="button"
            onClick={handleSave}
            className="flex-1 py-2.5 px-4 rounded-xl text-xs font-bold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 transition shadow-lg shadow-cyan-900/30 flex items-center justify-center gap-1.5"
          >
            {savedSuccess ? (
              <>
                <Check className="w-4 h-4" />
                Сохранено в профиль и ИИ-память!
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Сохранить персональные настройки
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
