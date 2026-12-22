/**
 * Гид по Лаборатории N=1: как устроено исследование, какие бывают дизайны,
 * сколько ждать эффекта, что такое база и как честно читать выводы.
 * Работает без ИИ и без сети.
 */
import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FlaskConical,
  Info,
  Layers,
  Repeat2,
  Timer,
} from 'lucide-react';
import {
  LAB_DESIGN_GUIDE,
  LAB_DESIGN_NOTE,
  LAB_DURATION_TABLE_PROFILE_IDS,
  LAB_GUIDE_CHECKLIST,
  LAB_GUIDE_DISCLAIMER,
  LAB_GUIDE_MISTAKES,
  LAB_GUIDE_SECTIONS,
  LAB_GUIDE_STEPS,
  LAB_PROTOCOL_PROFILES,
  formatProfileBaseline,
  formatProfileDuration,
} from '../../lib/labGuide';
import { LabBadge } from './labUi';

export interface LabGuidePanelProps {
  onNewExperiment?: () => void;
  onGoTab?: (tab: 'overview' | 'experiments') => void;
}

const DESIGN_TONE: Record<string, string> = {
  continuous: 'border-cyan-500/30 bg-cyan-500/5',
  ab: 'border-violet-500/30 bg-violet-500/5',
  aba: 'border-emerald-500/30 bg-emerald-500/5',
};

function designLabel(design: string): string {
  return LAB_DESIGN_GUIDE.find((item) => item.design === design)?.title || design;
}

function scrollToGuideSection(id: string) {
  if (typeof document === 'undefined') return;
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export const LabGuidePanel: React.FC<LabGuidePanelProps> = ({ onNewExperiment, onGoTab }) => {
  const durationProfiles = LAB_DURATION_TABLE_PROFILE_IDS.map((id) => LAB_PROTOCOL_PROFILES[id]).filter(
    Boolean,
  );

  return (
    <div id="lab-guide" data-lab-guide className="space-y-4">
      {/* Шапка гайда */}
      <section className="p-4 rounded-2xl bg-gradient-to-r from-indigo-950/40 via-slate-900 to-cyan-950/30 border border-indigo-500/30 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <BookOpen className="w-4 h-4 text-cyan-300" />
              <h3 className="text-sm font-extrabold text-white">Как работает исследование N=1</h3>
              <LabBadge tone="cyan">обучение</LabBadge>
            </div>
            <p className="text-xs text-slate-300 mt-1.5 leading-relaxed max-w-2xl">
              Короткий гайд без лишней теории: что указывать в мастере, какие бывают дизайны, зачем нужна
              база дней и сколько ждать эффекта от разных вмешательств. Подсказки «?» в мастере дают то же
              самое прямо у поля.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onGoTab && (
              <button
                type="button"
                onClick={() => onGoTab('overview')}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 transition flex items-center gap-1.5"
              >
                К темам
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {onNewExperiment && (
              <button
                type="button"
                data-guide-new-experiment
                onClick={onNewExperiment}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 transition flex items-center gap-1.5"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                Создать исследование
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5" data-guide-nav>
          {[
            ['guide-steps', 'Шаги'],
            ['guide-designs', 'Дизайны'],
            ['guide-durations', 'Сроки'],
            ['guide-what-affects', 'Что на что влияет'],
            ['guide-baseline', 'База дней'],
            ['guide-confounders', 'Исказители'],
            ['guide-repeats', 'Повторы'],
            ['guide-cycles', 'Циклы'],
            ['guide-mistakes', 'Ошибки'],
            ['guide-checklist', 'Чек-лист'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => scrollToGuideSection(id)}
              className="px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-slate-950/60 text-slate-300 border border-slate-700 hover:border-cyan-500/50 hover:text-cyan-200 transition"
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* 6 шагов */}
      <section id="guide-steps" data-guide-section="steps" className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-cyan-400" />
          Путь исследования за 6 шагов
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {LAB_GUIDE_STEPS.map((step) => (
            <div key={step.id} className="p-3 rounded-xl bg-[#0e141b] border border-slate-800">
              <div className="text-xs font-bold text-white">{step.title}</div>
              <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">{step.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Дизайны */}
      <section id="guide-designs" data-guide-section="designs" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Timer className="w-3.5 h-3.5 text-cyan-400" />
            Какой дизайн для чего
          </h4>
          <span className="text-[10px] text-slate-500">выбор дизайна меняет способ сравнения</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {LAB_DESIGN_GUIDE.map((item) => (
            <article
              key={item.design}
              data-guide-design={item.design}
              className={`p-3.5 rounded-2xl border space-y-2 ${DESIGN_TONE[item.design] || 'border-slate-800 bg-[#0e141b]'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-white">{item.title}</div>
                <LabBadge tone="slate">{item.typical}</LabBadge>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                <strong className="text-slate-200">Когда:</strong> {item.when}
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                <strong className="text-slate-300">Пример:</strong> {item.example}
              </p>
              <div className="text-[10px] text-slate-400 leading-relaxed space-y-1">
                <p>
                  <span className="text-emerald-300 font-bold">+</span> {item.plus}
                </p>
                <p>
                  <span className="text-amber-300 font-bold">−</span> {item.minus}
                </p>
              </div>
            </article>
          ))}
        </div>
        <p className="flex items-start gap-1.5 text-[10px] text-slate-400 leading-relaxed p-3 rounded-xl bg-slate-900/60 border border-slate-800">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-500" />
          {LAB_DESIGN_NOTE}
        </p>
      </section>

      {/* Таблица сроков */}
      <section id="guide-durations" data-guide-section="durations" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Timer className="w-3.5 h-3.5 text-cyan-400" />
            Сколько ждать эффекта
          </h4>
          <span className="text-[10px] text-slate-500">ориентиры, а не гарантия</span>
        </div>
        <div className="rounded-2xl bg-[#0e141b] border border-slate-800 overflow-x-auto">
          <table className="w-full text-left text-[11px] min-w-[720px]">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-500">
                <th className="px-3 py-2 font-bold">Что проверяем</th>
                <th className="px-3 py-2 font-bold">Дизайн</th>
                <th className="px-3 py-2 font-bold">База</th>
                <th className="px-3 py-2 font-bold">Всего</th>
                <th className="px-3 py-2 font-bold">Почему так</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {durationProfiles.map((profile) => (
                <tr
                  key={profile.id}
                  data-guide-duration-row={profile.id}
                  className={profile.id === 'creatine' ? 'bg-amber-500/[0.04]' : ''}
                >
                  <td className="px-3 py-2.5 align-top font-bold text-slate-100">
                    {profile.label}
                    {profile.id === 'creatine' && (
                      <span className="ml-1.5 align-middle">
                        <LabBadge tone="amber">загрузка + насыщение</LabBadge>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-top text-slate-300 whitespace-nowrap">
                    {designLabel(profile.design)}
                  </td>
                  <td className="px-3 py-2.5 align-top text-slate-300 whitespace-nowrap">
                    {formatProfileBaseline(profile)}
                  </td>
                  <td className="px-3 py-2.5 align-top text-cyan-200 font-semibold">
                    {formatProfileDuration(profile)}
                  </td>
                  <td className="px-3 py-2.5 align-top text-slate-400 leading-relaxed">{profile.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="flex items-start gap-1.5 text-[10px] text-slate-400 leading-relaxed p-3 rounded-xl bg-amber-500/5 border border-amber-500/25">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-300" />
          Например, креатин не проверяют за 5 дней базы и 21 день эффекта: сначала 5–7 дней загрузки и
          3–4 недели насыщения. В мастере при выборе шаблона или темы рекомендация появляется сама, а слишком
          короткий срок подсвечивается предупреждением.
        </p>
      </section>

      {/* Тематические разделы */}
      <div className="space-y-2.5">
        {LAB_GUIDE_SECTIONS.map((section) => (
          <section
            key={section.id}
            id={`guide-${section.id}`}
            data-guide-section={section.id}
            className="p-3.5 rounded-2xl bg-[#0e141b] border border-slate-800 space-y-2"
          >
            <h4 className="text-xs font-bold text-white">{section.title}</h4>
            <p className="text-[11px] text-slate-300 leading-relaxed">{section.summary}</p>
            {section.paragraphs?.map((paragraph, index) => (
              <p key={index} className="text-[11px] text-slate-400 leading-relaxed">
                {paragraph}
              </p>
            ))}
            {section.bullets && section.bullets.length > 0 && (
              <ul className="space-y-1 pl-4 list-disc text-[11px] text-slate-400 leading-relaxed">
                {section.bullets.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {/* Частые ошибки */}
      <section id="guide-mistakes" data-guide-section="mistakes" className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
          Частые ошибки
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {LAB_GUIDE_MISTAKES.map((mistake, index) => (
            <div key={index} className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20">
              <div className="text-[11px] font-bold text-amber-200">{mistake.title}</div>
              <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">{mistake.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Чек-лист */}
      <section id="guide-checklist" data-guide-section="checklist" className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          Чек-лист перед стартом
        </h4>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {LAB_GUIDE_CHECKLIST.map((item, index) => (
            <li
              key={index}
              className="flex items-start gap-2 p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 text-[11px] text-slate-300 leading-relaxed"
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Оговорка и кнопки */}
      <section className="p-3.5 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-3">
        <p className="flex items-start gap-1.5 text-[10px] text-slate-400 leading-relaxed">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-500" />
          {LAB_GUIDE_DISCLAIMER}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {onGoTab && (
            <button
              type="button"
              onClick={() => onGoTab('overview')}
              className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 transition flex items-center gap-1.5"
            >
              <Repeat2 className="w-3.5 h-3.5" />
              Выбрать тему на Обзоре
            </button>
          )}
          {onNewExperiment && (
            <button
              type="button"
              onClick={onNewExperiment}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 transition flex items-center gap-1.5"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              Создать исследование
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
