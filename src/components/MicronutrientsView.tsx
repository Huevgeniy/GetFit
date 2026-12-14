import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Fish,
  Info,
  Loader2,
  Pill,
  Plus,
  Sparkles,
  Trash2,
  Wheat,
} from 'lucide-react';
import {
  DailyNutritionRecord,
  FoodItem,
  MicronutrientKey,
  SupplementNutrientEntry,
  UserProfile,
} from '../types';
import { BASE_FOODS_DATABASE } from '../data/foodsData';
import { apiFetch } from '../lib/api';
import {
  analyzeMicronutrients,
  formatMicronutrientAmount,
  getMicronutrientDefinitions,
  MicronutrientAnalysis,
  MicronutrientGroup,
  MicronutrientIntakeSource,
  MicronutrientRow,
  MICRONUTRIENT_GROUP_LABELS,
  MICRONUTRIENT_STATUS_LABELS,
  micronutrientStatusTone,
} from '../lib/micronutrients';

interface MicronutrientsViewProps {
  user: UserProfile;
  dailyRecords: DailyNutritionRecord[];
  customFoods?: FoodItem[];
  onUpdateUser?: (updated: Partial<UserProfile>) => void;
  /** На сервере настроен хотя бы один провайдер ИИ. */
  aiAvailable?: boolean;
}

const PERIODS: Array<7 | 14 | 28> = [7, 14, 28];

const GROUP_ORDER: MicronutrientGroup[] = ['vitamin', 'mineral', 'fat'];

const GROUP_HINTS: Record<MicronutrientGroup, string> = {
  vitamin: 'Жиро- и водорастворимые витамины. Нормы RDA/AI, верхние пределы UL.',
  mineral:
    'Макро- и микроэлементы. Для железа и магния UL относится к добавкам. Калий — ориентир, натрий ограничиваем сверху: это пищевые минералы, а не ежедневный трекер регидратации.',
  fat: 'Омега-3: суммарно и отдельно EPA+DHA. Растительная ALA не равна рыбе.',
  fiber: 'Общая клетчатка из дневника и оценка растворимой/нерастворимой.',
};

function statusLabel(row: MicronutrientRow): string {
  if (row.kind === 'info') return 'Справочно';
  return MICRONUTRIENT_STATUS_LABELS[row.status];
}

function statusTone(row: MicronutrientRow): string {
  if (row.kind === 'info') return 'border-sky-500/30 bg-sky-500/10 text-sky-300';
  return micronutrientStatusTone(row.status);
}

function percentText(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${Math.round(value)}%`;
}

function progressWidth(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '0%';
  return `${Math.max(0, Math.min(100, value))}%`;
}

function barTone(status: MicronutrientRow['status']): string {
  switch (status) {
    case 'ok':
      return 'bg-gradient-to-r from-emerald-500 to-teal-400';
    case 'below_target':
      return 'bg-amber-400';
    case 'risk_low':
      return 'bg-orange-500';
    case 'high':
      return 'bg-rose-500';
    default:
      return 'bg-slate-600';
  }
}

function foodSourceLabel(source: MicronutrientRow['sources'][number], unit: string): string {
  return `${source.name} · ${Math.round(source.grams)} г · ${formatMicronutrientAmount(source.amount, unit)}`;
}

/** Фактический вклад продуктов и блюд из дневника. */
const IntakeSourceList: React.FC<{
  sources: MicronutrientIntakeSource[];
  unit: string;
  periodDays: number;
}> = ({ sources, unit, periodDays }) => {
  const [expanded, setExpanded] = useState(false);

  if (sources.length === 0) {
    return (
      <div className="mt-2 rounded-lg border border-[#223142] bg-[#0b1118] p-2 text-[10px] leading-snug text-slate-500">
        В дневнике нет продуктов с профилем этого нутриента. Это не ноль — просто нечего разложить
        по источникам.
      </div>
    );
  }

  const visible = expanded ? sources : sources.slice(0, 5);

  return (
    <div className="mt-2 rounded-lg border border-sky-500/20 bg-sky-500/5 p-2">
      <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-bold text-sky-300">
        <span>Откуда засчитано за {periodDays} дн.</span>
        <span className="font-normal text-slate-500">{sources.length} поз.</span>
      </div>
      <div className="space-y-1">
        {visible.map((source) => (
          <div key={source.foodId} className="flex items-baseline justify-between gap-2 text-[10px]">
            <div className="min-w-0 flex-1">
              <div className="truncate text-slate-200">{source.name}</div>
              <div className="text-[10px] text-slate-500">
                {Math.round(source.grams)} г · {source.days} дн. · {Math.round(source.share * 100)}%
                поступления
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="font-mono text-[10px] text-slate-100">
                {formatMicronutrientAmount(source.amount, unit)}
              </div>
              {source.percentOfTarget !== undefined ? (
                <div className="text-[10px] text-slate-500">
                  {Math.round(source.percentOfTarget)}% нормы в день
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      {sources.length > 5 ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="mt-1.5 text-[10px] font-semibold text-sky-300 transition-colors hover:text-sky-200"
        >
          {expanded ? 'Скрыть лишнее' : `Показать все (${sources.length})`}
        </button>
      ) : null}
    </div>
  );
};

/** Компактный payload для ИИ: только готовые цифры, без сырых записей дневника. */
function buildAiPayload(analysis: MicronutrientAnalysis, user: UserProfile) {
  return {
    periodDays: analysis.periodDays,
    daysWithFood: analysis.daysWithFood,
    dayCoveragePercent: Math.round(analysis.dayCoverage * 100),
    massCoveragePercent: Math.round(analysis.massCoverage * 100),
    dataInsufficient: analysis.dataInsufficient,
    summary: analysis.summary,
    profile: {
      age: user.age ?? null,
      gender: user.gender ?? null,
      weightGoalType: user.weightGoalType,
      currentWeight: user.currentWeight,
    },
    rows: analysis.rows.map((row) => ({
      key: row.key,
      label: row.label,
      unit: row.unit,
      group: row.group,
      kind: row.kind,
      target: row.target ?? null,
      upperLimit: row.upperLimit ?? null,
      upperLimitScope: row.upperLimitScope ?? null,
      average: row.average,
      foodAverage: row.foodAverage,
      supplementDaily: row.supplementDaily,
      supplementPeak: row.supplementPeak,
      coveragePercent: Math.round(row.coverage * 100),
      status: row.kind === 'info' ? 'info' : row.status,
      sources: row.sources.map((source) => ({
        name: source.name,
        grams: Math.round(source.grams),
        amount: source.amount,
      })),
      intakeSources: row.intakeSources.slice(0, 5).map((source) => ({
        name: source.name,
        grams: Math.round(source.grams),
        amount: source.amount,
        sharePercent: Math.round(source.share * 100),
      })),
    })),
    fiber: {
      averageTotal: analysis.fiber.averageTotal,
      averageSoluble: analysis.fiber.averageSoluble,
      averageInsoluble: analysis.fiber.averageInsoluble,
      target: analysis.fiber.target,
      status: analysis.fiber.status,
      coveragePercent: Math.round(analysis.fiber.coverage * 100),
      sources: analysis.fiber.sources.map((source) => ({
        name: source.name,
        grams: Math.round(source.grams),
        amount: source.amount,
      })),
    },
    supplementWarnings: analysis.supplementWarnings,
  };
}

const StatusBadge: React.FC<{ row: MicronutrientRow }> = ({ row }) => (
  <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${statusTone(row)}`}>
    {statusLabel(row)}
  </span>
);

const rowHasIssue = (row: MicronutrientRow): boolean =>
  row.status === 'risk_low' || row.status === 'below_target' || row.status === 'high';

const NutrientRow: React.FC<{ row: MicronutrientRow; periodDays: number }> = ({ row, periodDays }) => {
  const isLimit = row.kind === 'limit';
  const isInfo = row.kind === 'info';
  const denominator = isLimit ? row.upperLimit : row.target;
  const percent =
    row.average !== null && denominator ? (row.average / denominator) * 100 : row.percentOfTarget;
  const showSources = row.kind === 'target' && (row.status === 'risk_low' || row.status === 'below_target');
  const showNote = Boolean(row.note) && (row.status !== 'ok' || row.upperLimitScope === 'supplement');
  const hasIssue = rowHasIssue(row);

  const details = (
    <>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
        <span>Данные: {Math.round(row.coverage * 100)}% массы продуктов</span>
        {row.supplementDaily > 0 ? (
          <span className="text-cyan-300">
            В среднем добавка {formatMicronutrientAmount(row.supplementDaily, row.unit)}
            {row.supplementPeak > row.supplementDaily + 0.0001
              ? `, в день приёма ${formatMicronutrientAmount(row.supplementPeak, row.unit)}`
              : ''}
          </span>
        ) : null}
        {row.upperLimit ? (
          <span className={row.status === 'high' ? 'text-rose-300' : undefined}>
            UL {formatMicronutrientAmount(row.upperLimit, row.unit)}
            {row.upperLimitScope === 'supplement' ? ' для добавок' : ''}
          </span>
        ) : null}
      </div>

      {showNote ? (
        <div className="mt-1.5 rounded-lg border border-[#223142] bg-[#0b1118] px-2 py-1.5 text-[10px] leading-snug text-slate-400">
          {row.note}
        </div>
      ) : null}

      <IntakeSourceList sources={row.intakeSources} unit={row.unit} periodDays={periodDays} />

      {showSources && row.sources.length > 0 ? (
        <div className="mt-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-2">
          <div className="mb-1 flex items-center gap-1 text-[10px] font-bold text-amber-300">
            <Fish className="h-3 w-3" />
            Чем добрать до ориентира
          </div>
          <div className="flex flex-wrap gap-1">
            {row.sources.map((source) => (
              <span
                key={source.foodId}
                className="rounded-md border border-[#2b3d51] bg-[#111a23] px-1.5 py-0.5 text-[10px] text-slate-300"
                title={foodSourceLabel(source, row.unit)}
              >
                {source.name} · {Math.round(source.grams)} г
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );

  return (
    <div className="rounded-xl border border-[#1e293b] bg-[#0f161e] p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-100">{row.label}</span>
            <StatusBadge row={row} />
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500">
            {isInfo
              ? 'Суммарная омега-3 без отдельного ориентира'
              : isLimit
                ? `Ориентир ${formatMicronutrientAmount(row.target ?? null, row.unit)}, предел ${formatMicronutrientAmount(
                    row.upperLimit ?? null,
                    row.unit,
                  )}`
                : `Ориентир ${formatMicronutrientAmount(row.target ?? null, row.unit)}`}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="font-mono text-sm font-bold text-slate-100">
            {formatMicronutrientAmount(row.average, row.unit)}
          </div>
          <div className="text-[10px] text-slate-500">
            {isInfo ? 'справочно' : `${percentText(percent)} от ориентира`}
          </div>
        </div>
      </div>

      {!isInfo ? (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1b2634]">
          <div
            className={`h-full rounded-full transition-all ${barTone(row.status)}`}
            style={{ width: progressWidth(percent) }}
          />
        </div>
      ) : null}

      {hasIssue ? (
        details
      ) : (
        <details className="mt-1.5">
          <summary className="cursor-pointer text-[10px] text-slate-500 transition-colors hover:text-slate-300">
            Подробнее
          </summary>
          {details}
        </details>
      )}
    </div>
  );
};

export const MicronutrientsView: React.FC<MicronutrientsViewProps> = ({
  user,
  dailyRecords,
  customFoods = [],
  onUpdateUser,
  aiAvailable = true,
}) => {
  const [period, setPeriod] = useState<7 | 14 | 28>(7);
  const [supplementNutrient, setSupplementNutrient] = useState<MicronutrientKey>('vitaminD');
  const [supplementAmount, setSupplementAmount] = useState('');
  const [supplementDays, setSupplementDays] = useState('7');
  const [supplementLabel, setSupplementLabel] = useState('');
  const [supplementError, setSupplementError] = useState<string | null>(null);
  /** Ручные переопределения: undefined — группа открыта только при отклонении. */
  const [groupOverrides, setGroupOverrides] = useState<Record<string, boolean>>({});

  const [aiText, setAiText] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const allFoods = useMemo(
    () => [...BASE_FOODS_DATABASE, ...customFoods.filter((food) => !BASE_FOODS_DATABASE.some((base) => base.id === food.id))],
    [customFoods],
  );

  const analysis = useMemo(
    () => analyzeMicronutrients(dailyRecords, user, { periodDays: period, foods: allFoods }),
    [dailyRecords, user, period, allFoods],
  );

  const definitions = useMemo(() => getMicronutrientDefinitions(user), [user]);
  // «Омега-3 суммарно» — справочная строка без цели и UL. Для добавок просим
  // отдельно EPA+DHA, иначе пользователь введёт общую омега-3 и она не попадёт
  // в целевой показатель.
  const supplementOptions = useMemo(
    () => definitions.filter((definition) => definition.key !== 'omega3'),
    [definitions],
  );
  const currentDefinition = supplementOptions.find((definition) => definition.key === supplementNutrient);
  const supplements = (Array.isArray(user.micronutrientSupplements)
    ? user.micronutrientSupplements
    : []
  ).filter((entry): entry is SupplementNutrientEntry => Boolean(entry?.id && entry?.nutrient));

  const groupedRows = useMemo(
    () =>
      GROUP_ORDER.map((group) => ({
        group,
        rows: analysis.rows.filter((row) => row.group === group),
      })).filter((entry) => entry.rows.length > 0),
    [analysis.rows],
  );

  // При смене периода возвращаем авто-режим: отклонения снова раскрыты,
  // остальные группы свёрнуты.
  useEffect(() => {
    setGroupOverrides({});
  }, [period]);

  const methodologyNotes = useMemo(() => {
    const notes = new Set<string>();
    for (const row of analysis.rows) {
      if (row.note) notes.add(`${row.label}: ${row.note}`);
    }
    return Array.from(notes).slice(0, 12);
  }, [analysis.rows]);

  const handleAddSupplement = () => {
    setSupplementError(null);
    if (!currentDefinition) {
      setSupplementError('Выберите нутриент.');
      return;
    }
    const amount = Number(String(supplementAmount).replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) {
      setSupplementError('Укажите дозу больше нуля.');
      return;
    }
    if (amount > 1_000_000) {
      setSupplementError('Слишком большая доза. Проверьте единицы измерения.');
      return;
    }
    const days = Math.max(1, Math.min(7, Number(supplementDays) || 7));
    const entry: SupplementNutrientEntry = {
      id: `supp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      nutrient: supplementNutrient,
      amount,
      daysPerWeek: days,
      ...(supplementLabel.trim() ? { label: supplementLabel.trim() } : {}),
    };
    onUpdateUser?.({ micronutrientSupplements: [...supplements, entry] });
    setSupplementAmount('');
    setSupplementLabel('');
    setAiText('');
    setAiError(null);
  };

  const handleRemoveSupplement = (id: string) => {
    onUpdateUser?.({ micronutrientSupplements: supplements.filter((entry) => entry.id !== id) });
    setAiText('');
    setAiError(null);
  };

  const handleExplain = async () => {
    if (!aiAvailable) {
      setAiError('ИИ не настроен на сервере. Цифры рассчитаны без него — это не влияет на анализ.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const response = await apiFetch('/api/nutrition/micronutrients/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildAiPayload(analysis, user)),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.message || 'ИИ сейчас недоступен. Попробуйте позже.');
      }
      const text = String(data?.explanation || '').trim();
      if (!text) throw new Error('ИИ вернул пустой ответ. Попробуйте ещё раз.');
      setAiText(text);
    } catch (error: any) {
      setAiError(error?.message || 'Не удалось получить объяснение.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Шапка и период */}
      <div className="rounded-2xl border border-[#233345] bg-gradient-to-br from-[#121c27] via-[#0d141d] to-[#12181f] p-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
              <Sparkles className="h-3.5 w-3.5" />
              Микронутриенты
            </div>
            <h3 className="mt-1 text-sm font-bold text-slate-100">Витамины, минералы и клетчатка</h3>
            <p className="mt-1 max-w-xl text-[10px] leading-snug text-slate-400">
              Расчёт по дневнику за последние {period} дней. Нормы RDA/AI и верхние пределы UL с поправкой
              на пол и возраст. Отсутствие данных не считается нулём.
            </p>
          </div>
          <div className="flex rounded-lg border border-[#22303f] bg-[#0b1118] p-0.5">
            {PERIODS.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setPeriod(value);
                  // Старое объяснение относилось к другому периоду — убираем,
                  // чтобы цифры и текст не расходились.
                  setAiText('');
                  setAiError(null);
                }}
                className={`rounded-md px-2 py-1 text-[10px] font-bold transition-colors ${
                  period === value ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {value} дн
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-[#223142] bg-[#101820] p-2">
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Дней с едой</div>
            <div className="font-mono text-sm font-bold text-slate-100">
              {analysis.daysWithFood} / {analysis.periodDays}
            </div>
          </div>
          <div className="rounded-xl border border-[#223142] bg-[#101820] p-2">
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Покрытие по дням</div>
            <div className="font-mono text-sm font-bold text-slate-100">
              {Math.round(analysis.dayCoverage * 100)}%
            </div>
          </div>
          <div className="rounded-xl border border-[#223142] bg-[#101820] p-2">
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Покрытие по массе</div>
            <div className="font-mono text-sm font-bold text-slate-100">
              {Math.round(analysis.massCoverage * 100)}%
            </div>
          </div>
          <div className="rounded-xl border border-[#223142] bg-[#101820] p-2">
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Взвешено</div>
            <div className="font-mono text-sm font-bold text-slate-100">
              {Math.round(analysis.weighedGrams / 1000 * 10) / 10} кг
            </div>
          </div>
        </div>

        <div
          className={`mt-2.5 flex items-start gap-1.5 rounded-xl border p-2 text-[10px] leading-snug ${
            analysis.dataInsufficient
              ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
              : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {analysis.dataInsufficient ? (
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span>{analysis.summary}</span>
        </div>

        {analysis.unweighedMeals > 0 ? (
          <p className="mt-1.5 text-[10px] text-slate-500">
            Приёмов без веса: {analysis.unweighedMeals}. Они не попали в расчёт — отсутствие граммовки
            не считается нулём.
          </p>
        ) : null}

        {!user.age || !user.gender ? (
          <p className="mt-1.5 flex items-start gap-1.5 text-[10px] leading-snug text-amber-300/90">
            <Info className="mt-0.5 h-3 w-3 shrink-0" />
            Пол или возраст не указаны — ориентиры взяты для взрослого мужчины 30 лет. Уточните
            профиль, чтобы нормы были точнее.
          </p>
        ) : null}

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExplain}
            disabled={aiLoading || !aiAvailable}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] font-bold text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:opacity-60"
          >
            {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {aiLoading ? 'ИИ объясняет…' : aiAvailable ? 'Объяснить цифры' : 'ИИ не настроен'}
          </button>
          <span className="text-[10px] text-slate-500">
            ИИ не пересчитывает нутриенты, а объясняет готовый расчёт.
            {!aiAvailable && ' Ключ ИИ на сервере не задан — объяснение недоступно, но анализ работает.'}
          </span>
        </div>

        {aiError ? (
          <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-[10px] text-rose-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {aiError}
          </div>
        ) : null}

        {aiText ? (
          <div className="mt-2 rounded-xl border border-[#2b3d51] bg-[#0b1118] p-2.5 text-[10px] leading-relaxed text-slate-300">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-emerald-400">
                <Sparkles className="h-3 w-3" /> Разбор ИИ
              </span>
              <button
                type="button"
                onClick={() => setAiText('')}
                className="text-[10px] text-slate-500 hover:text-slate-300"
              >
                Скрыть
              </button>
            </div>
            <p className="whitespace-pre-line">{aiText}</p>
          </div>
        ) : null}
      </div>

      {/* Клетчатка */}
      <div className="rounded-2xl border border-emerald-500/25 bg-[#0e161b] p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
              <Wheat className="h-4 w-4" />
            </div>
            <div>
              <div className="text-[11px] font-bold text-slate-100">Клетчатка</div>
              <div className="text-[10px] text-slate-500">Общая, растворимая и нерастворимая</div>
            </div>
          </div>
          <span
            className={`rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${micronutrientStatusTone(
              analysis.fiber.status,
            )}`}
          >
            {MICRONUTRIENT_STATUS_LABELS[analysis.fiber.status]}
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap items-end gap-x-4 gap-y-1">
          <div>
            <span className="font-mono text-xl font-black text-slate-100">
              {analysis.fiber.averageTotal === null ? '—' : Math.round(analysis.fiber.averageTotal * 10) / 10}
            </span>
            <span className="ml-1 text-[10px] text-slate-400">
              / {analysis.fiber.target} г в день
            </span>
          </div>
          <div className="text-[10px] text-slate-400">
            {percentText(analysis.fiber.percentOfTarget)} от цели
          </div>
        </div>

        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1b2634]">
          <div
            className={`h-full rounded-full ${barTone(analysis.fiber.status)}`}
            style={{ width: progressWidth(analysis.fiber.percentOfTarget) }}
          />
        </div>

        <div className="mt-2 grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-[#223142] bg-[#101820] p-2 text-[10px]">
            <div className="text-slate-500">Растворимая (оценка)</div>
            <div className="font-mono text-xs font-bold text-slate-200">
              {analysis.fiber.averageSoluble === null
                ? '—'
                : `${Math.round(analysis.fiber.averageSoluble * 10) / 10} г`}
            </div>
          </div>
          <div className="rounded-lg border border-[#223142] bg-[#101820] p-2 text-[10px]">
            <div className="text-slate-500">Нерастворимая (оценка)</div>
            <div className="font-mono text-xs font-bold text-slate-200">
              {analysis.fiber.averageInsoluble === null
                ? '—'
                : `${Math.round(analysis.fiber.averageInsoluble * 10) / 10} г`}
            </div>
          </div>
        </div>

        <p className="mt-2 text-[10px] leading-snug text-slate-500">{analysis.fiber.note}</p>

        <IntakeSourceList sources={analysis.fiber.intakeSources} unit="г" periodDays={period} />
      </div>

      {/* Группы нутриентов: по умолчанию раскрыты только отклонения */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#22303f] bg-[#101820] px-2.5 py-2">
        <span className="text-[10px] leading-snug text-slate-400">
          Группы с отклонениями раскрыты. Остальные — по нажатию.
        </span>
        <div className="flex items-center gap-2 text-[10px] font-semibold">
          <button
            type="button"
            onClick={() =>
              setGroupOverrides(Object.fromEntries(groupedRows.map(({ group }) => [group, true])))
            }
            className="text-emerald-300 transition-colors hover:text-emerald-200"
          >
            Развернуть все
          </button>
          <span className="text-slate-600">·</span>
          <button
            type="button"
            onClick={() =>
              setGroupOverrides(Object.fromEntries(groupedRows.map(({ group }) => [group, false])))
            }
            className="text-slate-400 transition-colors hover:text-slate-200"
          >
            Свернуть все
          </button>
        </div>
      </div>

      {groupedRows.map(({ group, rows }) => {
        const issues = rows.filter(rowHasIssue).length;
        const open = groupOverrides[group] ?? issues > 0;
        return (
          <div key={group} className="rounded-2xl border border-[#1f2c3a] bg-[#0b1118] p-3">
            <button
              type="button"
              onClick={() =>
                setGroupOverrides((prev) => ({ ...prev, [group]: !open }))
              }
              aria-expanded={open}
              className="flex w-full items-start justify-between gap-2 text-left"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-100">
                    {MICRONUTRIENT_GROUP_LABELS[group]}
                  </span>
                  {issues > 0 && (
                    <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                      {issues} откл.
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-slate-500">{GROUP_HINTS[group]}</div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="rounded-full border border-[#22303f] bg-[#101820] px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                  {rows.length}
                </span>
                {open ? (
                  <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                )}
              </div>
            </button>
            {open && (
              <div className="mt-2 space-y-2">
                {rows.map((row) => (
                  <NutrientRow key={row.key} row={row} periodDays={period} />
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* Добавки */}
      <div className="rounded-2xl border border-[#1f2c3a] bg-[#0b1118] p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
              <Pill className="h-4 w-4" />
            </div>
            <div>
              <div className="text-[11px] font-bold text-slate-100">Добавки</div>
              <div className="text-[10px] text-slate-500">
                Структурированная доза включается в расчёт и проверяется по UL
              </div>
            </div>
          </div>
        </div>

        {analysis.supplementWarnings.length > 0 ? (
          <div className="mt-2 space-y-1 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2 text-[10px] text-rose-200">
            {analysis.supplementWarnings.map((warning) => (
              <div key={warning} className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{warning}</span>
              </div>
            ))}
          </div>
        ) : null}

        {supplements.length === 0 ? (
          <div className="mt-2 rounded-xl border border-dashed border-[#263546] bg-[#0f161e] p-2.5 text-[10px] text-slate-500">
            Пока нет добавок. Если принимаете витамин D, магний или омега-3, добавьте дозу — она
            попадёт в общий расчёт.
          </div>
        ) : (
          <div className="mt-2 space-y-1.5">
            {supplements.map((entry) => {
              const definition = definitions.find((item) => item.key === entry.nutrient);
              return (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#223142] bg-[#101820] px-2 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[10px] font-semibold text-slate-200">
                      {entry.label || definition?.label || entry.nutrient}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {formatMicronutrientAmount(entry.amount, definition?.unit || '')} ·{' '}
                      {entry.daysPerWeek ?? 7} дн/нед
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveSupplement(entry.id)}
                    className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-300"
                    aria-label="Удалить добавку"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <select
            value={supplementNutrient}
            onChange={(event) => setSupplementNutrient(event.target.value as MicronutrientKey)}
            className="col-span-2 rounded-lg border border-[#22303f] bg-[#0b1016] px-2 py-1.5 text-[10px] text-slate-200 outline-none focus:border-emerald-500/60"
          >
            {supplementOptions.map((definition) => (
              <option key={definition.key} value={definition.key}>
                {definition.label} ({definition.unit})
              </option>
            ))}
          </select>
          <input
            value={supplementLabel}
            onChange={(event) => setSupplementLabel(event.target.value)}
            placeholder="Название, необязательно"
            className="col-span-2 rounded-lg border border-[#22303f] bg-[#0b1016] px-2 py-1.5 text-[10px] text-slate-200 outline-none focus:border-emerald-500/60"
          />
          <input
            value={supplementAmount}
            onChange={(event) => setSupplementAmount(event.target.value)}
            inputMode="decimal"
            placeholder={currentDefinition ? `Доза, ${currentDefinition.unit}` : 'Доза'}
            className="rounded-lg border border-[#22303f] bg-[#0b1016] px-2 py-1.5 text-[10px] text-slate-200 outline-none focus:border-emerald-500/60"
          />
          <select
            value={supplementDays}
            onChange={(event) => setSupplementDays(event.target.value)}
            className="rounded-lg border border-[#22303f] bg-[#0b1016] px-2 py-1.5 text-[10px] text-slate-200 outline-none focus:border-emerald-500/60"
          >
            {[7, 6, 5, 4, 3, 2, 1].map((days) => (
              <option key={days} value={days}>
                {days} дн/нед
              </option>
            ))}
          </select>
        </div>

        {currentDefinition?.key === 'vitaminD' ? (
          <p className="mt-1 text-[10px] text-slate-500">
            Витамин D удобно переводить так: 1 мкг = 40 МЕ. Например, 1000 МЕ = 25 мкг.
          </p>
        ) : null}

        {supplementError ? (
          <div className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-[10px] text-rose-200">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
            {supplementError}
          </div>
        ) : null}

        <button
          type="button"
          onClick={handleAddSupplement}
          disabled={!onUpdateUser}
          className="mt-2 inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[10px] font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          Добавить добавку
        </button>
      </div>

      {/* Методика */}
      <details className="rounded-2xl border border-[#1f2c3a] bg-[#0b1118] p-3">
        <summary className="flex cursor-pointer items-center gap-1.5 text-[10px] font-bold text-slate-300">
          <Info className="h-3.5 w-3.5 text-slate-500" />
          Методика и ограничения
        </summary>
        <div className="mt-2 space-y-1.5 text-[10px] leading-snug text-slate-400">
          <p>
            Нормы: RDA/AI и UL для взрослых по USDA Dietary Reference Intakes, EFSA и WHO. Для железа,
            магния, ниацина и фолата UL относится к добавкам, а не к продуктам.
          </p>
          <p>
            Содержание нутриентов в продуктах — ориентировочные значения по USDA FoodData Central и
            аналогичным справочникам. Оно зависит от сорта, сезона, хранения и способа приготовления,
            поэтому это не лабораторный анализ вашей порции.
          </p>
          <p>
            Покрытие — доля массы продуктов, для которых в справочнике есть значение нутриента. Если
            покрытие ниже 70% по массе или по дням, статус «мало данных»: отсутствие записи не
            трактуется как ноль и не превращается в вывод о дефиците.
          </p>
          <p>
            Пороги статусов: меньше 50% от ориентира — низкое поступление, 50–80% — ниже ориентира,
            80% и больше — в пределах ориентира. Это скрининг по дневнику, а не диагноз.
          </p>
          <p>
            Клетчатка считается по дневнику. Деление на растворимую и нерастворимую — оценка по типу
            продукта, а не лабораторное значение.
          </p>
          {methodologyNotes.map((note) => (
            <p key={note}>• {note}</p>
          ))}
          <p className="text-amber-300/90">
            Это ориентир по данным дневника, а не медицинское заключение. При беременности, болезнях
            почек или печени, приёме лекарств и тревожных симптомах обсудите питание и добавки с
            врачом. Добавки не заменяют разнообразное питание.
          </p>
        </div>
      </details>
    </div>
  );
};
