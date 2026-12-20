/**
 * Общие визуальные примитивы и форматирование для Лаборатории.
 * Никаких выдуманных чисел: все подписи строятся по реальным данным.
 */
import React from 'react';
import { X } from 'lucide-react';
import type {
  CustomMetric,
  ExperimentMetric,
  ExperimentMetricSource,
  ProgressOpenTarget,
  UserProfile,
} from '../../types';
import type { LabAppData } from '../../lib/labSources';
import { describeLabSource } from '../../lib/labSources';
import { normalizeBodyProfile } from '../../lib/bodyModel';
import { parseLocalDayKey, localDayKey } from '../../lib/date';
import { METRIC_VALUE_TYPE_LABELS, inferMetricValueType } from '../../lib/labModel';

export function formatRuNumber(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const rounded = Number(Number(value).toFixed(digits));
  try {
    return rounded.toLocaleString('ru-RU', { maximumFractionDigits: digits });
  } catch {
    return String(rounded).replace('.', ',');
  }
}

export function formatSignedNumber(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const text = formatRuNumber(value, digits);
  return Number(value) > 0 ? `+${text}` : text;
}

export function formatShortDate(key: string, withYear = false): string {
  const date = parseLocalDayKey(key);
  if (!date) return key || '—';
  try {
    return date.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
      ...(withYear ? { year: 'numeric' } : {}),
    });
  } catch {
    return key;
  }
}

export function formatLongDate(key: string): string {
  const date = parseLocalDayKey(key);
  if (!date) return key || '—';
  try {
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return key;
  }
}

export function weekdayShort(key: string): string {
  const date = parseLocalDayKey(key);
  if (!date) return '';
  try {
    return date.toLocaleDateString('ru-RU', { weekday: 'short' });
  } catch {
    return '';
  }
}

export function todayKey(): string {
  return localDayKey();
}

export function metricTypeLabel(metric: Pick<ExperimentMetric, 'valueType' | 'unit' | 'name' | 'type'> | null | undefined): string {
  const valueType = inferMetricValueType(metric);
  return METRIC_VALUE_TYPE_LABELS[valueType] || 'Число';
}

export function formatMetricValue(
  value: unknown,
  metric?: Pick<ExperimentMetric, 'unit'> | null,
  withUnit = true,
): string {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'да' : 'нет';
  if (typeof value === 'number') {
    const formatted = formatRuNumber(value, 2);
    return withUnit && metric?.unit ? `${formatted} ${metric.unit}` : formatted;
  }
  return String(value);
}

export function formatCustomValue(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'да' : 'нет';
  if (typeof value === 'number') return formatRuNumber(value, 2);
  return String(value ?? '—');
}

/** Короткая подпись источника метрики: «Вручную» или «Приложение · N дат». */
export function sourceSummary(labData: LabAppData, source?: ExperimentMetricSource | null): string {
  if (!source || source.kind !== 'app' || !source.sourceId) return 'Вручную';
  const info = describeLabSource(labData, source);
  if (info.count > 0) return `${info.label} · ${info.count} дат`;
  return `${info.label} · пока нет данных`;
}

/** Куда открыть «Прогресс» для источника метрики; null — если перехода нет. */
export function progressTargetForSource(
  source: ExperimentMetricSource | string | null | undefined,
  labData: LabAppData,
  user?: UserProfile,
): Omit<ProgressOpenTarget, 'nonce'> | null {
  if (!source) return null;
  if (typeof source === 'string') {
    return progressTargetForSource({ kind: 'app', sourceId: source }, labData, user);
  }
  if (source.kind !== 'app' || !source.sourceId) return null;
  const id = source.sourceId;
  if (id.startsWith('exercise.')) {
    const strengthMetric = id.replace('exercise.', '') as ProgressOpenTarget['strengthMetric'];
    if (source.variantId) return { variantId: source.variantId, strengthMetric };
    if (source.exercise) return { variantName: source.exercise, strengthMetric };
    return null;
  }
  if (id.startsWith('performance.')) {
    if (!source.variantId) return null;
    return {
      variantId: source.variantId,
      performanceMetric: source.performanceMetric || id.replace('performance.', ''),
    };
  }
  if (id === 'body.metric') {
    if (source.bodyKey) return { bodyMetricKey: source.bodyKey };
    if (source.customMetricId) return { bodyMetricKey: `custom.${source.customMetricId}` };
    return null;
  }
  if (id === 'custom.metric' && source.labMetricId) {
    const metric = (labData.customMetrics || []).find((item) => item.id === source.labMetricId);
    if (!metric || !metric.alsoInBodyProgress) return null;
    const profile = normalizeBodyProfile((user || labData.user)?.bodyProfile);
    const linked = (profile.customMetrics || []).find(
      (item) => item.name.toLowerCase() === metric.name.toLowerCase(),
    );
    return linked ? { bodyMetricKey: `custom.${linked.id}` } : null;
  }
  return null;
}

export function downloadTextFile(filename: string, content: string, mime: string): void {
  try {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    console.warn('Не удалось скачать файл:', err);
  }
}

/** Модальное окно с ролью dialog и кнопкой закрытия. */
export const LabModal: React.FC<{
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
  footer?: React.ReactNode;
}> = ({ title, subtitle, icon, onClose, children, maxWidthClass = 'max-w-md', footer }) => (
  <div
    className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 overflow-y-auto"
    onClick={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}
  >
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className={`w-full ${maxWidthClass} bg-[#0f1720] border border-[#1e293b] rounded-2xl p-5 shadow-2xl animate-fade-in my-6 flex flex-col max-h-[92vh]`}
    >
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-800 shrink-0">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            {icon}
            <span className="truncate">{title}</span>
          </h3>
          {subtitle && <p className="text-[11px] text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть"
          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="mt-4 overflow-y-auto pr-0.5">{children}</div>
      {footer && <div className="pt-3 mt-3 border-t border-slate-800 shrink-0">{footer}</div>}
    </div>
  </div>
);

export const LabBadge: React.FC<{ children: React.ReactNode; tone?: 'cyan' | 'emerald' | 'amber' | 'slate' | 'rose' | 'violet' }> = ({
  children,
  tone = 'slate',
}) => {
  const tones: Record<string, string> = {
    cyan: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    slate: 'bg-slate-800 text-slate-300 border-slate-700',
    rose: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    violet: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${tones[tone] || tones.slate}`}>
      {children}
    </span>
  );
};

export const LabStatTile: React.FC<{ label: string; value: React.ReactNode; hint?: string }> = ({ label, value, hint }) => (
  <div className="p-3 rounded-xl bg-[#0e141b] border border-slate-800">
    <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wide">{label}</div>
    <div className="text-base font-extrabold text-white mt-0.5">{value}</div>
    {hint && <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">{hint}</div>}
  </div>
);

export interface LabChartPoint {
  date: string;
  value: number;
}

export interface LabChartBand {
  startDate: string;
  endDate: string;
  color: string;
  label?: string;
}

const dayMs = 24 * 60 * 60 * 1000;
function dateToUtc(key: string): number {
  const date = parseLocalDayKey(key);
  if (!date) return NaN;
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Простой SVG-график по реальным точкам. Поддерживает фоновые полосы фаз
 * и опорные линии. При отсутствии точек выводит честную заглушку.
 */
export const LabLineChart: React.FC<{
  points: LabChartPoint[];
  ariaLabel: string;
  unit?: string;
  rangeStart?: string;
  rangeEnd?: string;
  bands?: LabChartBand[];
  height?: number;
  valueFormatter?: (value: number) => string;
  emptyText?: string;
}> = ({ points, ariaLabel, unit, rangeStart, rangeEnd, bands = [], height = 140, valueFormatter, emptyText }) => {
  const clean = points.filter((point) => Number.isFinite(point.value) && Number.isFinite(dateToUtc(point.date))).sort((a, b) => a.date.localeCompare(b.date));
  if (!clean.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 p-4 text-center text-[11px] text-slate-400">
        {emptyText || 'Числовых точек пока нет — график появится после первых замеров.'}
      </div>
    );
  }
  const fmt = valueFormatter || ((value: number) => formatRuNumber(value, 1));
  const allDates = clean.map((point) => dateToUtc(point.date));
  const startMs = rangeStart && Number.isFinite(dateToUtc(rangeStart)) ? dateToUtc(rangeStart) : Math.min(...allDates);
  const endMs = rangeEnd && Number.isFinite(dateToUtc(rangeEnd)) ? dateToUtc(rangeEnd) : Math.max(...allDates);
  const span = Math.max(endMs - startMs, dayMs);
  const values = clean.map((point) => point.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const pad = rawMax === rawMin ? Math.max(Math.abs(rawMax) * 0.05, 1) : (rawMax - rawMin) * 0.12;
  const min = rawMin - pad;
  const max = rawMax + pad;
  const width = 320;
  const left = 40;
  const right = 8;
  const top = 10;
  const bottom = 20;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const xFor = (ms: number) => left + ((ms - startMs) / span) * plotW;
  const yFor = (value: number) => top + (1 - (value - min) / (max - min || 1)) * plotH;
  const coords = clean.map((point) => ({ x: xFor(dateToUtc(point.date)), y: yFor(point.value), point }));
  const path = coords.map((c, index) => `${index === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const gridValues = [max, (max + min) / 2, min];
  const unitText = unit || '';
  return (
    <div className="w-full">
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block"
      >
        {bands.map((band, index) => {
          const bStart = dateToUtc(band.startDate);
          const bEnd = dateToUtc(band.endDate);
          if (!Number.isFinite(bStart) || !Number.isFinite(bEnd)) return null;
          const x1 = Math.max(left, xFor(bStart));
          const x2 = Math.min(left + plotW, xFor(bEnd + dayMs));
          const w = Math.max(1, x2 - x1);
          return (
            <rect
              key={`band-${index}`}
              x={x1}
              y={top}
              width={w}
              height={plotH}
              fill={band.color}
              opacity={0.14}
            >
              {band.label && <title>{band.label}</title>}
            </rect>
          );
        })}
        {gridValues.map((value, index) => (
          <g key={`grid-${index}`}>
            <line x1={left} x2={left + plotW} y1={yFor(value)} y2={yFor(value)} stroke="#1e293b" strokeWidth={1} strokeDasharray={index === 1 ? '3 3' : undefined} />
            <text x={left - 5} y={yFor(value) + 3} textAnchor="end" fontSize={8} fill="#64748b">
              {fmt(value)}
            </text>
          </g>
        ))}
        {path && <path d={path} fill="none" stroke="#22d3ee" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
        {coords.map((c, index) => (
          <circle key={`dot-${index}`} cx={c.x} cy={c.y} r={coords.length > 45 ? 1.4 : 2.4} fill="#0f172a" stroke="#22d3ee" strokeWidth={1.4}>
            <title>{`${c.point.date}: ${fmt(c.point.value)} ${unitText}`}</title>
          </circle>
        ))}
        <text x={left} y={height - 5} fontSize={8} fill="#64748b">
          {formatShortDate(clean[0].date, true)}
        </text>
        <text x={left + plotW} y={height - 5} textAnchor="end" fontSize={8} fill="#64748b">
          {formatShortDate(clean[clean.length - 1].date, true)}
        </text>
      </svg>
    </div>
  );
};

/** Тип графика для boolean-серии: 1 = «да», 0 = «нет». */
export function booleanSeriesToPoints(series: Array<{ date: string; value: number | boolean }>): LabChartPoint[] {
  return series
    .filter((point) => typeof point.value === 'boolean' || (typeof point.value === 'number' && Number.isFinite(point.value)))
    .map((point) => ({ date: point.date, value: point.value === true || point.value === 1 ? 1 : 0 }));
}

/** Нормализует список своих показателей для контекста ИИ. */
export function compactMetricsForAi(metrics: CustomMetric[]) {
  return metrics.map((metric) => ({
    id: metric.id,
    name: metric.name,
    unit: metric.unit,
    category: metric.category,
    trackingType: metric.trackingType,
  }));
}
