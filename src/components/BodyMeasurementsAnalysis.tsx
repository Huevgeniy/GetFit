import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Dumbbell,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { BodyProfile, WorkoutRecord } from '../types';
import {
  GrowthRow,
  MuscleVolume,
  ProportionInsight,
  buildGrowthRows,
  buildProportionInsights,
  formatDateShort,
  latestMeasurement,
  muscleVolumesFromWorkouts,
} from '../lib/bodyModel';
import { hapticSelect } from '../lib/telegram';

interface BodyMeasurementsAnalysisProps {
  profile: BodyProfile;
  pastWorkouts: WorkoutRecord[];
  bodyWeight: number;
}

const formatNumber = (value: number, digits = 1): string => {
  const rounded = Math.round(value * 10 ** digits) / 10 ** digits;
  return String(rounded).replace('.', ',');
};

const formatVolume = (kg: number): string => {
  if (kg >= 1000) return `${formatNumber(kg / 1000, 2)} т`;
  return `${Math.round(kg)} кг`;
};

const insightTone = (status: ProportionInsight['status']): string => {
  if (status === 'strong') return 'border-emerald-500/35 bg-emerald-500/8 text-emerald-300';
  if (status === 'balanced') return 'border-cyan-500/30 bg-cyan-500/8 text-cyan-300';
  return 'border-amber-500/35 bg-amber-500/8 text-amber-300';
};

const InsightCard: React.FC<{ insight: ProportionInsight }> = ({ insight }) => (
  <div className={`rounded-xl border p-2.5 ${insightTone(insight.status)}`}>
    <div className="flex items-start justify-between gap-2">
      <span className="text-[10px] font-bold text-slate-200">{insight.title}</span>
      <span className="shrink-0 text-[11px] font-black">{insight.value}</span>
    </div>
    <p className="mt-1 text-[10px] leading-snug opacity-80">{insight.hint}</p>
  </div>
);

const SymmetryRow: React.FC<{
  label: string;
  left?: number;
  right?: number;
}> = ({ label, left, right }) => {
  if (left === undefined && right === undefined) return null;
  const max = Math.max(left || 0, right || 0) || 1;
  const percent =
    left !== undefined && right !== undefined
      ? Math.round((Math.abs(left - right) / Math.max(left, right, 0.1)) * 1000) / 10
      : undefined;
  return (
    <div className="rounded-xl border border-[#223442] bg-[#0b131a] p-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold text-slate-300">{label}</span>
        <span
          className={`text-[10px] font-black ${
            percent === undefined
              ? 'text-slate-600'
              : percent <= 3
                ? 'text-emerald-400'
                : percent <= 6
                  ? 'text-amber-400'
                  : 'text-rose-400'
          }`}
        >
          {percent === undefined ? '—' : `${formatNumber(percent)}%`}
        </span>
      </div>
      <div className="mt-1.5 space-y-1">
        {[
          { side: 'Л', value: left, color: 'bg-cyan-400' },
          { side: 'П', value: right, color: 'bg-emerald-400' },
        ].map((row) => (
          <div key={row.side} className="flex items-center gap-2">
            <span className="w-3 text-[10px] text-slate-500">{row.side}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#162530]">
              <div
                className={`h-full rounded-full ${row.color}`}
                style={{ width: `${Math.min(100, ((row.value || 0) / max) * 100)}%` }}
              />
            </div>
            <span className="w-10 text-right font-mono text-[10px] text-slate-400">
              {row.value !== undefined ? formatNumber(row.value) : '—'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

const VolumeRow: React.FC<{ volume: MuscleVolume; max: number }> = ({ volume, max }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: volume.color }} />
        <span className="text-[10px] font-semibold text-slate-300">{volume.label}</span>
        <span className="text-[10px] text-slate-600">{volume.sessions} тр.</span>
      </div>
      <span className="font-mono text-[10px] text-slate-400">{formatVolume(volume.volumeKg)}</span>
    </div>
    <div className="h-1.5 overflow-hidden rounded-full bg-[#162530]">
      <div
        className="h-full rounded-full"
        style={{ width: `${max > 0 ? (volume.volumeKg / max) * 100 : 0}%`, backgroundColor: volume.color }}
      />
    </div>
  </div>
);

const GrowthRowView: React.FC<{ row: GrowthRow }> = ({ row }) => (
  <div className="rounded-xl border border-[#223442] bg-[#0b131a] p-2.5">
    <div className="flex items-start justify-between gap-2">
      <div>
        <div className="text-[10px] font-bold text-slate-300">{row.label}</div>
        <div className="text-[10px] text-slate-600">
          {formatDateShort(row.baselineDate)} → {formatDateShort(row.currentDate)}
        </div>
      </div>
      <span
        className={`text-[11px] font-black ${
          row.status === 'grow' ? 'text-emerald-400' : row.status === 'down' ? 'text-rose-400' : 'text-slate-500'
        }`}
      >
        {row.deltaCm > 0 ? '+' : ''}
        {formatNumber(row.deltaCm)} см
      </span>
    </div>
    <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500">
      <span>{formatNumber(row.currentCm)} см сейчас</span>
      <span>{row.volumeKg > 0 ? `${formatVolume(row.volumeKg)} объёма` : 'нет объёма в периоде'}</span>
    </div>
    {row.volumeKg > 0 && (
      <div className="mt-0.5 text-[10px] text-slate-600">
        {formatNumber(row.ratioCmPerTon, 2)} см на тонну нагрузки
      </div>
    )}
  </div>
);

const buildRecommendations = (
  profile: BodyProfile,
  insights: ProportionInsight[],
  volumes: MuscleVolume[],
  hasMeasurements: boolean,
): string[] => {
  if (!hasMeasurements) {
    return [
      'Добавьте первый замер: вес, талия, грудь и плечи уже дадут базовую картину.',
      'Укажите рост в профиле — от него строятся все пропорции.',
    ];
  }
  const tips: string[] = [];
  const totalVolume = volumes.reduce((sum, item) => sum + item.volumeKg, 0);
  if (totalVolume <= 0) {
    tips.push('Ведите тренировки в приложении: тогда появится сравнение объёма по группам мышц с ростом замеров.');
  }
  const grow = insights.filter((insight) => insight.status === 'grow');
  if (grow.some((insight) => insight.id === 'symmetry')) {
    tips.push('Добавьте одностороннюю работу на слабую сторону: болгарский выпад, тягу одной рукой или жим гантели.');
  }
  if (grow.some((insight) => insight.id === 'v-taper' || insight.id === 'shoulder-hip')) {
    tips.push('Для верха: 2–3 подхода махов в стороны и тяги к лицу в неделю, без роста талии.');
  }
  if (grow.some((insight) => insight.id === 'thigh-calf')) {
    tips.push('Для голеней: 2–3 подхода подъёмов на носки с паузой в верхней точке.');
  }
  if (grow.some((insight) => insight.id === 'bicep-forearm')) {
    tips.push('Для рук: добавьте сгибания на бицепс и отдельную работу на хват/предплечье.');
  }
  if (insights.some((insight) => insight.status === 'strong') && tips.length < 3) {
    tips.push('Сильные пропорции уже есть — сохраняйте текущий объём и следите за восстановлением.');
  }
  if (profile.measurements.length < 3) {
    tips.push('Повторяйте замеры раз в 2–4 недели в одинаковых условиях, чтобы видеть тренд, а не шум.');
  }
  return tips.slice(0, 4);
};

export const BodyMeasurementsAnalysis: React.FC<BodyMeasurementsAnalysisProps> = ({
  profile,
  pastWorkouts,
  bodyWeight,
}) => {
  const [analysisDays, setAnalysisDays] = useState(90);
  const latest = latestMeasurement(profile);
  const volumes = useMemo(
    () => muscleVolumesFromWorkouts(pastWorkouts, analysisDays, bodyWeight),
    [pastWorkouts, analysisDays, bodyWeight],
  );
  const growthRows = useMemo(
    () => buildGrowthRows(profile, pastWorkouts, analysisDays, bodyWeight),
    [profile, pastWorkouts, analysisDays, bodyWeight],
  );
  const insights = useMemo(() => buildProportionInsights(profile), [profile]);
  const totalVolume = volumes.reduce((sum, item) => sum + item.volumeKg, 0);
  const maxVolume = volumes.reduce((max, item) => Math.max(max, item.volumeKg), 0);
  const recommendations = buildRecommendations(profile, insights, volumes, Boolean(latest));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1e293b] bg-[#12181f] p-2.5">
        <div className="text-[10px] font-semibold text-slate-400">Период анализа</div>
        <div className="flex gap-1 rounded-lg border border-[#263a4a] bg-[#081016] p-0.5">
          {[30, 90, 180].map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => {
                hapticSelect();
                setAnalysisDays(days);
              }}
              className={`rounded-md px-2 py-1 text-[10px] font-semibold ${
                analysisDays === days ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-500'
              }`}
            >
              {days} дн.
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Dumbbell className="h-4 w-4 text-emerald-400" />
            <span className="text-xs font-bold text-slate-200">Объём по группам</span>
          </div>
          <span className="text-[10px] text-slate-500">{formatVolume(totalVolume)}</span>
        </div>
        {totalVolume <= 0 ? (
          <div className="mt-2 rounded-xl border border-dashed border-[#263a4a] bg-[#091117] px-3 py-5 text-center text-[10px] leading-relaxed text-slate-500">
            За выбранный период нет тренировок с распознанными упражнениями.
            Добавьте силовые упражнения в дневник — объём появится здесь.
          </div>
        ) : (
          <div className="mt-2 space-y-2">
            {volumes
              .filter((volume) => volume.volumeKg > 0)
              .map((volume) => (
                <VolumeRow key={volume.group} volume={volume} max={maxVolume} />
              ))}
          </div>
        )}
        <p className="mt-2 text-[10px] leading-relaxed text-slate-600">
          Объём = вес × повторения; для упражнений с собственным весом используется
          доля массы тела. Упражнения сопоставляются с группой по названию.
        </p>
      </div>

      <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <TrendingUp className="h-4 w-4 text-cyan-400" />
            <span className="text-xs font-bold text-slate-200">Рост замеров и нагрузка</span>
          </div>
          <span className="text-[10px] text-slate-500">{analysisDays} дн.</span>
        </div>
        {growthRows.length === 0 ? (
          <div className="mt-2 rounded-xl border border-dashed border-[#263a4a] bg-[#091117] px-3 py-5 text-center text-[10px] leading-relaxed text-slate-500">
            Нужно минимум два замера с одинаковыми обхватами за период.
            Повторите замер через 2–4 недели.
          </div>
        ) : (
          <div className="mt-2 grid gap-1.5">
            {growthRows.map((row) => (
              <GrowthRowView key={row.key} row={row} />
            ))}
          </div>
        )}
        <p className="mt-2 text-[10px] leading-relaxed text-slate-600">
          Сравнение показывает совместную динамику, но не доказывает причинность:
          на замеры влияют питание, сон, вода и техника измерения.
        </p>
      </div>

      <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <span className="text-xs font-bold text-slate-200">Сильные стороны и пропорции</span>
        </div>
        {insights.length === 0 ? (
          <div className="mt-2 rounded-xl border border-dashed border-[#263a4a] bg-[#091117] px-3 py-5 text-center text-[10px] leading-relaxed text-slate-500">
            Добавьте плечи, грудь, талию и бёдра — появятся пропорции и зоны роста.
          </div>
        ) : (
          <div className="mt-2 grid gap-1.5">
            {insights.map((insight) => (
              <InsightCard key={insight.id} insight={insight} />
            ))}
          </div>
        )}
      </div>

      {latest && (
        <div className="rounded-xl border border-[#1e293b] bg-[#12181f] p-3">
          <div className="flex items-center gap-1.5">
            <Activity className="h-4 w-4 text-cyan-400" />
            <span className="text-xs font-bold text-slate-200">Симметрия сторон</span>
          </div>
          <div className="mt-2 grid gap-1.5">
            <SymmetryRow label="Бицепс" left={latest.bicepLCm} right={latest.bicepRCm} />
            <SymmetryRow label="Предплечье" left={latest.forearmLCm} right={latest.forearmRCm} />
            <SymmetryRow label="Бедро" left={latest.thighLCm} right={latest.thighRCm} />
            <SymmetryRow label="Голень" left={latest.calfLCm} right={latest.calfRCm} />
          </div>
          {!latest.bicepLCm && !latest.forearmLCm && !latest.thighLCm && !latest.calfLCm && (
            <div className="mt-2 text-[10px] text-slate-500">
              Добавьте обхваты левой и правой стороны, чтобы увидеть асимметрию.
            </div>
          )}
        </div>
      )}

      <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
        <div className="flex items-center gap-1.5">
          <Target className="h-4 w-4 text-emerald-400" />
          <span className="text-xs font-bold text-emerald-200">Что сделать дальше</span>
        </div>
        <ul className="mt-2 space-y-1.5">
          {recommendations.map((tip) => (
            <li key={tip} className="flex items-start gap-1.5 text-[10px] leading-snug text-slate-300">
              <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" />
              {tip}
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[10px] leading-relaxed text-amber-200/75">
        <ShieldCheck className="mr-1 inline h-3 w-3" />
        Анализ помогает замечать тренды. Он не заменяет очную оценку тренером и не ставит медицинских диагнозов.
      </div>
    </div>
  );
};
