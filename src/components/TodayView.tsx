import React, { useMemo } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronRight,
  Droplets,
  Dumbbell,
  Footprints,
  Moon,
  Play,
  ShieldCheck,
  Sparkles,
  Utensils,
} from 'lucide-react';
import type {
  DailyNutritionRecord,
  SleepRecord,
  UserProfile,
  WorkoutPlan,
  WorkoutRecord,
} from '../types';
import { localDayKey, localDayKeyFromValue, scheduledDayMatches } from '../lib/date';
import { calculateNutritionTargets } from '../lib/nutritionTargets';
import { analyzeMicronutrients } from '../lib/micronutrients';
import type { NavTab } from './Navigation';
import type { NutritionSubTab } from '../lib/nutritionTabs';

interface TodayViewProps {
  user: UserProfile;
  plans: WorkoutPlan[];
  pastWorkouts: WorkoutRecord[];
  dailyRecords: DailyNutritionRecord[];
  sleepRecords: SleepRecord[];
  onStartPlan: (plan: WorkoutPlan) => void;
  onStartFreeWorkout: () => void;
  onNavigate: (tab: NavTab) => void;
  /** Открывает «Режим» сразу на нужной под-вкладке. */
  onOpenNutrition?: (subTab: NutritionSubTab, options?: { addFood?: boolean }) => void;
  /** Открывает графики внутри «Тренировок». */
  onOpenProgress: () => void;
  /** Открывает раздел дисциплины (только если он включён). */
  onOpenDiscipline?: () => void;
  pendingPenaltiesCount?: number;
}

const percent = (value: number, target: number): number =>
  target > 0 ? Math.min(100, Math.max(0, Math.round((value / target) * 100))) : 0;

const ProgressBar: React.FC<{ value: number; tone?: string }> = ({ value, tone = 'emerald' }) => (
  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#18232f]">
    <div
      className={`h-full rounded-full bg-gradient-to-r ${
        tone === 'cyan'
          ? 'from-cyan-500 to-sky-400'
          : tone === 'amber'
            ? 'from-amber-500 to-orange-400'
            : 'from-emerald-500 to-teal-400'
      }`}
      style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
    />
  </div>
);

export const TodayView: React.FC<TodayViewProps> = ({
  user,
  plans,
  pastWorkouts,
  dailyRecords,
  sleepRecords,
  onStartPlan,
  onStartFreeWorkout,
  onNavigate,
  onOpenNutrition,
  onOpenProgress,
  onOpenDiscipline,
  pendingPenaltiesCount = 0,
}) => {
  const today = localDayKey();
  const weekdayLabel = useMemo(
    () =>
      new Date().toLocaleDateString('ru-RU', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    [],
  );

  const todayPlan = useMemo(
    () =>
      plans.find(
        plan =>
          plan.status !== 'completed' &&
          plan.scheduledDay !== 'Пропуск' &&
          scheduledDayMatches(plan.scheduledDay),
      ) || null,
    [plans],
  );

  const todayWorkout = useMemo(
    () =>
      pastWorkouts.find(
        workout =>
          localDayKeyFromValue(workout.completedAt || workout.startedAt || workout.date) === today,
      ) || null,
    [pastWorkouts, today],
  );

  const todayNutrition = useMemo(
    () => dailyRecords.find(record => record.date === today) || null,
    [dailyRecords, today],
  );

  const latestSleep = useMemo(() => {
    const sorted = [...sleepRecords].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return sorted[0] || null;
  }, [sleepRecords]);

  const targets = useMemo(() => calculateNutritionTargets(user), [user]);
  const micros = useMemo(
    () => analyzeMicronutrients(dailyRecords, user, { periodDays: 7 }),
    [dailyRecords, user],
  );

  const steps = Number(user.dailySteps?.[today]) || 0;
  const stepGoal = user.dailyStepGoal || 10000;
  const calories = todayNutrition?.totalCalories || 0;
  const protein = todayNutrition?.totalProtein || 0;
  const water = todayNutrition?.waterMl || 0;
  const lowNutrients = micros.rows.filter(
    row => row.kind !== 'info' && (row.status === 'risk_low' || row.status === 'below_target'),
  ).length;
  const foodLogged = Boolean(todayNutrition && (calories > 0 || water > 0));
  const sleepLogged = Boolean(latestSleep && latestSleep.date === today);
  const stepsDone = stepGoal > 0 && steps >= stepGoal;

  const greeting = (() => {
    const hour = new Date().getHours();
    if (hour < 6) return 'Доброй ночи';
    if (hour < 12) return 'Доброе утро';
    if (hour < 18) return 'Добрый день';
    return 'Добрый вечер';
  })();

  return (
    <div className="space-y-4 pb-20">
      {/* Шапка */}
      <div
        id="tour-today-overview"
        className="rounded-2xl border border-[#233345] bg-gradient-to-br from-[#121c27] via-[#0d141d] to-[#12181f] p-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
              {weekdayLabel}
            </div>
            <h1 className="mt-0.5 text-lg font-bold text-slate-100">
              {greeting}, {user.name?.trim() || 'атлет'}!
            </h1>
            <p className="mt-1 text-[11px] text-slate-400">
              {user.streakDays > 0
                ? `Серия ${user.streakDays} дн. · дисциплина ${user.disciplineScore ?? 0}%`
                : 'Начните день с одного маленького шага — серия появится сама.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenProgress}
            className="flex shrink-0 items-center gap-1 rounded-xl border border-[#273748] bg-[#18232f] px-2.5 py-2 text-[10px] font-bold text-emerald-300 transition-colors hover:bg-[#233140]"
          >
            <Activity className="h-3.5 w-3.5" />
            Прогресс
          </button>
        </div>
      </div>

      {/* Быстрый чек-ин: что уже закрыто сегодня */}
      <div className="grid grid-cols-4 gap-1.5">
        {[
          {
            label: 'Тренировка',
            icon: Dumbbell,
            done: Boolean(todayWorkout),
            value: todayWorkout ? 'готово' : 'нет',
            onClick: () => onNavigate('workouts'),
          },
          {
            label: 'Еда',
            icon: Utensils,
            done: foodLogged,
            value: foodLogged ? 'есть' : 'нет',
            onClick: () =>
              onOpenNutrition ? onOpenNutrition('meals') : onNavigate('nutrition'),
          },
          {
            label: 'Сон',
            icon: Moon,
            done: sleepLogged,
            value: sleepLogged ? 'есть' : 'нет',
            onClick: () =>
              onOpenNutrition ? onOpenNutrition('sleep') : onNavigate('nutrition'),
          },
          {
            label: 'Шаги',
            icon: Footprints,
            done: stepsDone,
            value: `${percent(steps, stepGoal)}%`,
            onClick: () => onNavigate('profile'),
          },
        ].map(item => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className={`rounded-xl border px-1.5 py-2 text-center transition-colors ${
                item.done
                  ? 'border-emerald-500/30 bg-emerald-500/5'
                  : 'border-[#22303f] bg-[#101820] hover:border-emerald-500/25'
              }`}
            >
              <Icon className={`mx-auto h-3.5 w-3.5 ${item.done ? 'text-emerald-400' : 'text-slate-500'}`} />
              <div className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                {item.label}
              </div>
              <div className={`text-[10px] font-bold ${item.done ? 'text-emerald-300' : 'text-slate-400'}`}>
                {item.value}
              </div>
            </button>
          );
        })}
      </div>

      {/* Дисциплина: доступ в один тап из ежедневного экрана */}
      {onOpenDiscipline && (
        <button
          type="button"
          onClick={onOpenDiscipline}
          className="w-full rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-3 text-left transition-colors hover:border-indigo-400/50"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-indigo-300" />
              <div>
                <div className="text-xs font-bold text-slate-100">Дисциплина</div>
                <div className="text-[10px] text-slate-500">
                  {user.disciplineStartedAt
                    ? `Очки ${user.disciplineScore ?? 0}% · серия ${user.streakDays ?? 0} дн.`
                    : 'Правила и штрафы ещё не запущены'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {pendingPenaltiesCount > 0 && (
                <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                  {pendingPenaltiesCount} штраф
                </span>
              )}
              <ChevronRight className="h-4 w-4 text-slate-500" />
            </div>
          </div>
        </button>
      )}

      {/* План тренировки */}
      <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-[#111b24] via-[#0d151c] to-[#121f28] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
            <Dumbbell className="h-4 w-4 text-emerald-400" />
            Тренировка
          </div>
          {todayWorkout ? (
            <span className="flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-950/60 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              Выполнена
            </span>
          ) : (
            <span className="text-[10px] text-slate-500">{todayPlan ? 'По плану' : 'Свободный день'}</span>
          )}
        </div>

        {todayWorkout ? (
          <div className="rounded-xl border border-[#202d3d] bg-[#151f2b] p-3">
            <div className="text-sm font-semibold text-slate-100">{todayWorkout.title}</div>
            <div className="mt-1 text-[11px] text-slate-400">
              {todayWorkout.exercises?.length || 0} упражнений ·{' '}
              {todayWorkout.durationMinutes || 0} мин ·{' '}
              {Math.round(todayWorkout.totalTonnageKg || 0).toLocaleString('ru-RU')} кг
            </div>
          </div>
        ) : todayPlan ? (
          <>
            <div className="rounded-xl border border-[#202d3d] bg-[#151f2b] p-3">
              <div className="text-sm font-semibold text-slate-100">{todayPlan.title}</div>
              <div className="mt-1 text-[11px] text-slate-400">
                {todayPlan.exercises?.length || 0} упражнений · ~{todayPlan.estimatedDurationMinutes || 60} мин
              </div>
            </div>
            <button
              type="button"
              onClick={() => onStartPlan(todayPlan)}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 active:scale-[0.99]"
            >
              <Play className="h-4 w-4 fill-current" />
              Начать тренировку
            </button>
          </>
        ) : (
          <>
            <p className="text-[11px] leading-relaxed text-slate-400">
              На сегодня плана нет. Можно потренироваться свободно — упражнения и подходы
              запишутся в прогресс.
            </p>
            <button
              type="button"
              onClick={onStartFreeWorkout}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 py-2.5 text-xs font-bold text-emerald-300 transition-colors hover:bg-emerald-500/20"
            >
              <Sparkles className="h-4 w-4" />
              Свободная тренировка
            </button>
          </>
        )}
      </div>

      {/* Восстановление: сон и шаги */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() =>
            onOpenNutrition ? onOpenNutrition('sleep') : onNavigate('nutrition')
          }
          className="rounded-2xl border border-[#22303f] bg-[#101820] p-3 text-left transition-colors hover:border-indigo-500/40"
        >
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            <Moon className="h-3 w-3 text-indigo-400" />
            Сон
          </div>
          <div className="mt-1 text-lg font-bold text-slate-100">
            {latestSleep ? `${latestSleep.durationHours.toFixed(1)} ч` : '—'}
          </div>
          <div className="text-[10px] text-slate-500">
            {latestSleep
              ? `Качество ${latestSleep.qualityScore}/10 · ${latestSleep.date}`
              : 'Внесите сон за ночь'}
          </div>
        </button>

        <div className="rounded-2xl border border-[#22303f] bg-[#101820] p-3">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            <Footprints className="h-3 w-3 text-emerald-400" />
            Шаги
          </div>
          <div className="mt-1 text-lg font-bold text-slate-100">
            {steps > 0 ? steps.toLocaleString('ru-RU') : '—'}
          </div>
          <div className="text-[10px] text-slate-500">
            Цель {stepGoal.toLocaleString('ru-RU')} · {percent(steps, stepGoal)}%
          </div>
          <div className="mt-2">
            <ProgressBar value={percent(steps, stepGoal)} />
          </div>
        </div>
      </div>

      {/* Питание */}
      <div className="rounded-2xl border border-[#22303f] bg-[#101820] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
            <Utensils className="h-4 w-4 text-lime-400" />
            Питание сегодня
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenNutrition ? onOpenNutrition('meals') : onNavigate('nutrition')
            }
            className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400 hover:text-emerald-300"
          >
            Открыть дневник
            <ChevronRight className="h-3 w-3" />
          </button>
        </div>

        {!targets.isPersonalized && (
          <div className="mb-3 rounded-lg border border-amber-500/30 bg-amber-950/30 px-2.5 py-2 text-[10px] text-amber-200">
            Нормы пока черновые: заполните вес, рост и возраст в профиле.
          </div>
        )}

        <div className="space-y-3">
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Калории</span>
              <span className="font-mono text-slate-200">
                {calories} / {targets.calories} ккал
              </span>
            </div>
            <ProgressBar value={percent(calories, targets.calories)} tone="amber" />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Белок</span>
              <span className="font-mono text-slate-200">
                {Math.round(protein)} / {targets.protein} г
              </span>
            </div>
            <ProgressBar value={percent(protein, targets.protein)} />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1 text-slate-400">
                <Droplets className="h-3 w-3 text-cyan-400" />
                Вода
              </span>
              <span className="font-mono text-slate-200">
                {water} / {targets.waterMl} мл
              </span>
            </div>
            <ProgressBar value={percent(water, targets.waterMl)} tone="cyan" />
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              onOpenNutrition
                ? onOpenNutrition('meals', { addFood: true })
                : onNavigate('nutrition')
            }
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#263546] bg-[#151f2b] py-2 text-[11px] font-semibold text-slate-200 transition-colors hover:border-emerald-500/40"
          >
            <Utensils className="h-3.5 w-3.5 text-emerald-400" />
            Добавить еду
          </button>
          <button
            type="button"
            onClick={() => onNavigate('nutrition')}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#263546] bg-[#151f2b] py-2 text-[11px] font-semibold text-slate-200 transition-colors hover:border-cyan-500/40"
          >
            <Droplets className="h-3.5 w-3.5 text-cyan-400" />
            Внести воду
          </button>
        </div>
      </div>

      {/* Микронутриенты: короткая сводка, детали — в «Режиме» */}
      <button
        type="button"
        onClick={() =>
          onOpenNutrition ? onOpenNutrition('micros') : onNavigate('nutrition')
        }
        className="flex w-full items-center justify-between rounded-xl border border-[#22303f] bg-[#101820] px-3 py-2 text-left text-[10px] text-slate-500 transition-colors hover:border-emerald-500/40"
      >
        <span className="flex items-center gap-1.5">
          <Utensils className="h-3 w-3 text-emerald-400" />
          Нутриенты за 7 дней:{' '}
          <span className={lowNutrients > 0 ? 'text-amber-300' : 'text-emerald-300'}>
            {micros.dataInsufficient || micros.daysWithFood === 0
              ? 'пока мало данных'
              : lowNutrients > 0
                ? `${lowNutrients} ниже ориентира`
                : 'все в норме'}
          </span>
        </span>
        <ChevronRight className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
