import React, { useId, useMemo, useState } from 'react';
import {
  Minus,
  Pencil,
  Plus,
  Ruler,
  TrendingDown,
  TrendingUp,
  Trash2,
} from 'lucide-react';
import type { BodyMeasurementEntry, BodyProfile, UserProfile } from '../types';
import {
  BODY_METRIC_FIELDS,
  BODY_TREND_OPTIONS,
  TrendKey,
  effectiveBodyProfile,
  formatDateLong,
  formatDateShort,
  latestMeasurement,
  measurementSeries,
  measurementValue,
  normalizeBodyProfile,
  previousMeasurement,
} from '../lib/bodyModel';
import { hapticImpact, hapticNotify } from '../lib/telegram';
import { BodyMeasurementForm } from './BodyMeasurementForm';

interface BodyMeasurementsSectionProps {
  user: UserProfile;
  onUpdateUser: (updated: Partial<UserProfile>) => void;
}

const formatNumber = (value: number, digits = 1): string => {
  const rounded = Math.round(value * 10 ** digits) / 10 ** digits;
  return String(rounded).replace('.', ',');
};

const deltaLabel = (delta: number | undefined, unit: string): string => {
  if (delta === undefined) return '—';
  if (Math.abs(delta) < 0.05) return `0 ${unit}`;
  return `${delta > 0 ? '+' : ''}${formatNumber(delta)} ${unit}`;
};

const DeltaBadge: React.FC<{ delta?: number; unit: string }> = ({ delta, unit }) => {
  if (delta === undefined) {
    return <span className="text-[10px] text-slate-600">нет прошлого замера</span>;
  }
  const Icon = delta > 0.05 ? TrendingUp : delta < -0.05 ? TrendingDown : Minus;
  const tone =
    delta > 0.05 ? 'text-emerald-400' : delta < -0.05 ? 'text-rose-400' : 'text-slate-500';
  return (
    <span className={`inline-flex items-center gap-0.5 text-[10px] font-semibold ${tone}`}>
      <Icon className="h-3 w-3" />
      {deltaLabel(delta, unit)}
    </span>
  );
};

const MiniStat: React.FC<{
  label: string;
  value: string;
  unit?: string;
  delta?: number;
  deltaUnit?: string;
}> = ({ label, value, unit, delta, deltaUnit = 'см' }) => (
  <div className="rounded-xl border border-[#223442] bg-[#0b131a] px-3 py-2.5">
    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
    <div className="mt-0.5 flex items-baseline gap-1">
      <span className="text-lg font-black text-slate-100">{value}</span>
      {unit && <span className="text-[10px] text-slate-500">{unit}</span>}
    </div>
    <div className="mt-0.5">
      <DeltaBadge delta={delta} unit={deltaUnit} />
    </div>
  </div>
);

const TrendChart: React.FC<{ points: Array<{ date: string; value: number }>; unit: string }> = ({
  points,
  unit,
}) => {
  const gradientId = `trend-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  if (points.length < 2) {
    return (
      <div className="flex h-28 items-center justify-center rounded-xl border border-dashed border-[#263a4a] bg-[#091117] px-4 text-center text-[11px] text-slate-500">
        Нужно минимум два замера, чтобы увидеть динамику.
      </div>
    );
  }
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.1, max - min);
  const width = 300;
  const height = 96;
  const x = (index: number): number => 8 + (index / (points.length - 1)) * (width - 16);
  const y = (value: number): number => 8 + (1 - (value - min) / span) * (height - 20);
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${x(index)} ${y(point.value)}`).join(' ');
  const area = `${line} L ${x(points.length - 1)} ${height - 4} L ${x(0)} ${height - 4} Z`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label={`Динамика замеров в ${unit}`}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#34d399" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#34d399" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 1, 2, 3].map((row) => (
        <line
          key={row}
          x1={8}
          y1={8 + (row / 3) * (height - 20)}
          x2={width - 8}
          y2={8 + (row / 3) * (height - 20)}
          stroke="#1b2c38"
          strokeDasharray="2 6"
        />
      ))}
      <path d={area} fill={`url(#${gradientId})`} />
      <path d={line} fill="none" stroke="#34d399" strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
      {points.map((point, index) => (
        <circle key={`${point.date}-${index}`} cx={x(index)} cy={y(point.value)} r={2.6} fill="#081016" stroke="#6ee7b7" strokeWidth={1.5}>
          <title>{`${formatDateLong(point.date)}: ${formatNumber(point.value)} ${unit}`}</title>
        </circle>
      ))}
      <text x={8} y={height - 1} fill="#446070" fontSize={7}>
        {formatDateShort(points[0].date)}
      </text>
      <text x={width - 8} y={height - 1} fill="#446070" fontSize={7} textAnchor="end">
        {formatDateShort(points[points.length - 1].date)}
      </text>
    </svg>
  );
};

export const BodyMeasurementsSection: React.FC<BodyMeasurementsSectionProps> = ({
  user,
  onUpdateUser,
}) => {
  const profile = useMemo(
    () => effectiveBodyProfile(normalizeBodyProfile(user.bodyProfile), user),
    [user.bodyProfile, user.heightCm, user.gender],
  );
  const [formOpen, setFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<BodyMeasurementEntry | null>(null);
  const [trendKey, setTrendKey] = useState<TrendKey>('waistCm');

  const latest = latestMeasurement(profile);
  const previous = previousMeasurement(profile);
  const trendOption = BODY_TREND_OPTIONS.find((option) => option.key === trendKey) || BODY_TREND_OPTIONS[0];
  const trendPoints = measurementSeries(profile, trendKey);
  const latestMetricRows = BODY_METRIC_FIELDS.filter(
    (field) => measurementValue(latest, field.key) !== undefined,
  );

  const updateBody = (next: BodyProfile, extra: Partial<UserProfile> = {}) => {
    onUpdateUser({ bodyProfile: next, ...extra });
  };

  const openNewMeasurement = () => {
    hapticImpact('light');
    setEditingEntry(null);
    setFormOpen(true);
  };

  const openEditMeasurement = (entry: BodyMeasurementEntry) => {
    hapticImpact('light');
    setEditingEntry(entry);
    setFormOpen(true);
  };

  const handleSaveMeasurement = (entry: BodyMeasurementEntry) => {
    const measurements = [entry, ...profile.measurements.filter((item) => item.id !== entry.id)];
    const next = normalizeBodyProfile({ ...profile, measurements });
    updateBody(next, entry.weightKg !== undefined ? { currentWeight: entry.weightKg } : {});
    setFormOpen(false);
    setEditingEntry(null);
    hapticNotify('success');
  };

  const handleDeleteMeasurement = (entry: BodyMeasurementEntry) => {
    const confirmed =
      typeof window === 'undefined' || typeof window.confirm !== 'function'
        ? true
        : window.confirm(`Удалить замер от ${formatDateLong(entry.date)}?`);
    if (!confirmed) return;
    hapticImpact('medium');
    updateBody({
      ...profile,
      measurements: profile.measurements.filter((item) => item.id !== entry.id),
    });
  };

  return (
    <div id="profile-body-measurements" className="space-y-3">
      {formOpen && (
        <BodyMeasurementForm
          key={editingEntry?.id || 'new'}
          initial={editingEntry}
          heightCm={profile.heightCm || user.heightCm}
          user={user}
          onSave={handleSaveMeasurement}
          onClose={() => {
            setFormOpen(false);
            setEditingEntry(null);
          }}
        />
      )}

      <div className="rounded-2xl border border-[#223442] bg-[#0d151c] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Ruler className="h-4 w-4 text-cyan-400" />
            <span className="text-xs font-bold text-slate-200">Замеры тела</span>
          </div>
          <button
            id="body-add-measurement"
            type="button"
            onClick={openNewMeasurement}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[10px] font-bold text-slate-950"
          >
            <Plus className="h-3 w-3" />
            Новый замер
          </button>
        </div>
        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
          Вес, талия, грудь и плечи. Обхваты снимайте утром, без напряжения — так динамика будет честнее.
        </p>

        {!latest ? (
          <div className="mt-3 rounded-xl border border-dashed border-emerald-500/30 bg-emerald-500/5 px-3 py-5 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
              <Ruler className="h-5 w-5" />
            </div>
            <div className="mt-2 text-xs font-bold text-slate-100">Начните с первого замера</div>
            <p className="mx-auto mt-1 max-w-xs text-[10px] leading-relaxed text-slate-400">
              Вес и талия уже дадут базовую картину. Обхваты рук и ног можно добавить позже.
            </p>
          </div>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <MiniStat
                label="Вес"
                value={latest.weightKg ? formatNumber(latest.weightKg) : '—'}
                unit="кг"
                delta={
                  latest.weightKg !== undefined && previous?.weightKg !== undefined
                    ? Math.round((latest.weightKg - previous.weightKg) * 10) / 10
                    : undefined
                }
                deltaUnit="кг"
              />
              <MiniStat
                label="Талия"
                value={latest.waistCm ? formatNumber(latest.waistCm) : '—'}
                unit="см"
                delta={
                  latest.waistCm !== undefined && previous?.waistCm !== undefined
                    ? Math.round((latest.waistCm - previous.waistCm) * 10) / 10
                    : undefined
                }
              />
              <MiniStat
                label="Грудь"
                value={latest.chestCm ? formatNumber(latest.chestCm) : '—'}
                unit="см"
                delta={
                  latest.chestCm !== undefined && previous?.chestCm !== undefined
                    ? Math.round((latest.chestCm - previous.chestCm) * 10) / 10
                    : undefined
                }
              />
              <MiniStat
                label="Плечи"
                value={latest.shouldersCm ? formatNumber(latest.shouldersCm) : '—'}
                unit="см"
                delta={
                  latest.shouldersCm !== undefined && previous?.shouldersCm !== undefined
                    ? Math.round((latest.shouldersCm - previous.shouldersCm) * 10) / 10
                    : undefined
                }
              />
            </div>
            <div className="mt-2 text-[10px] text-slate-500">
              Последний замер:{' '}
              <span className="font-semibold text-slate-300">{formatDateLong(latest.date)}</span>
            </div>
          </>
        )}
      </div>

      {latest && (
        <div className="rounded-2xl border border-[#223442] bg-[#0d151c] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-emerald-400" />
              <span className="text-xs font-bold text-slate-200">Динамика</span>
            </div>
            <select
              id="body-trend-select"
              value={trendKey}
              onChange={(event) => setTrendKey(event.target.value as TrendKey)}
              className="rounded-lg border border-[#263a4a] bg-[#081016] px-2 py-1 text-[10px] font-semibold text-slate-300 outline-none"
            >
              {BODY_TREND_OPTIONS.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="mt-2">
            <TrendChart points={trendPoints} unit={trendOption.unit} />
          </div>
          {trendPoints.length >= 2 && (
            <div className="mt-1 grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-[10px] text-slate-600">начало</div>
                <div className="text-[11px] font-bold text-slate-300">
                  {formatNumber(trendPoints[0].value)} {trendOption.unit}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-600">сейчас</div>
                <div className="text-[11px] font-bold text-slate-200">
                  {formatNumber(trendPoints[trendPoints.length - 1].value)} {trendOption.unit}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-600">дельта</div>
                <div
                  className={`text-[11px] font-black ${
                    trendPoints[trendPoints.length - 1].value - trendPoints[0].value >= 0
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  {deltaLabel(
                    Math.round(
                      (trendPoints[trendPoints.length - 1].value - trendPoints[0].value) * 10,
                    ) / 10,
                    trendOption.unit,
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {latest && latestMetricRows.length > 0 && (
        <div className="rounded-2xl border border-[#223442] bg-[#0d151c] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-200">Все замеры</div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => openEditMeasurement(latest)}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#263a4a] text-slate-400 hover:text-cyan-300"
                aria-label="Изменить последний замер"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => handleDeleteMeasurement(latest)}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#263a4a] text-slate-400 hover:text-rose-300"
                aria-label="Удалить последний замер"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {latestMetricRows.map((field) => {
              const current = latest[field.key] as number;
              const before = previous?.[field.key] as number | undefined;
              const delta =
                before !== undefined ? Math.round((current - before) * 10) / 10 : undefined;
              return (
                <div
                  key={field.key}
                  className="flex items-center justify-between rounded-lg border border-[#1f303d] bg-[#091117] px-2 py-1.5"
                >
                  <span className="text-[10px] text-slate-500">{field.short}</span>
                  <span className="text-[10px] font-bold text-slate-300">
                    {formatNumber(current)}
                    {delta !== undefined && (
                      <span
                        className={`ml-1 text-[10px] font-semibold ${
                          delta > 0 ? 'text-emerald-400' : delta < 0 ? 'text-rose-400' : 'text-slate-600'
                        }`}
                      >
                        {delta > 0 ? '+' : ''}
                        {formatNumber(delta)}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
          {latest.notes && (
            <div className="mt-2 rounded-lg border border-[#1f303d] bg-[#091117] px-2 py-1.5 text-[10px] leading-snug text-slate-400">
              {latest.notes}
            </div>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-[#223442] bg-[#0d151c] p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Ruler className="h-4 w-4 text-cyan-400" />
            <span className="text-xs font-bold text-slate-200">История замеров</span>
          </div>
          <span className="text-[10px] text-slate-600">{profile.measurements.length}</span>
        </div>
        <div className="mt-2 space-y-1.5">
          {profile.measurements.length === 0 && (
            <div className="py-6 text-center text-[10px] text-slate-500">
              Замеров пока нет. Добавьте первый — история появится здесь.
            </div>
          )}
          {[...profile.measurements]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((entry) => {
              const summary = BODY_METRIC_FIELDS.filter(
                (field) => measurementValue(entry, field.key) !== undefined,
              )
                .slice(0, 3)
                .map((field) => `${field.short} ${formatNumber(measurementValue(entry, field.key) as number)}`)
                .join(' · ');
              return (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#1f303d] bg-[#091117] px-2.5 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold text-slate-300">{formatDateLong(entry.date)}</span>
                      {entry.weightKg !== undefined && (
                        <span className="rounded bg-emerald-500/10 px-1 py-0.5 text-[10px] font-semibold text-emerald-300">
                          {formatNumber(entry.weightKg)} кг
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[10px] text-slate-600">{summary || 'без обхватов'}</div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      onClick={() => openEditMeasurement(entry)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#263a4a] text-slate-500 hover:text-cyan-300"
                      aria-label={`Изменить замер ${entry.date}`}
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMeasurement(entry)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#263a4a] text-slate-500 hover:text-rose-300"
                      aria-label={`Удалить замер ${entry.date}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
};
