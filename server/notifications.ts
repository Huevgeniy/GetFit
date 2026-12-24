/**
 * Напоминания от бота.
 *
 * На Render бесплатный сервис засыпает, поэтому фоновый таймер внутри процесса
 * ненадёжен. Вместо него — эндпоинт, который дёргает внешний планировщик
 * (cron-job.org и подобные) каждые 30 минут. Здесь только логика: кому и что
 * отправить, с защитой от повторной отправки.
 *
 * Отметки об отправке хранятся отдельной таблицей, чтобы не перетирать
 * состояние пользователя, которое сохраняет клиент.
 */
import { getLastNotification, listAllUserStates, listCollectionForUsers, recordNotification } from './storage.ts';

export type ReminderType =
  | 'workout'
  | 'morning_log'
  | 'experiment'
  | `experiment:${string}`
  | `knowledge:${string}`;

export interface ReminderDecision {
  userId: string;
  type: ReminderType;
  text: string;
}

export interface ReminderOptions {
  /** Публичный адрес Mini App — добавляем ссылку в напоминания знаний. */
  appUrl?: string;
  /**
   * Активные эксперименты из коллекции лаборатории. Если не переданы,
   * используется старый `state.experiments` (совместимость с тестами и
   * старыми слепками состояния).
   */
  experiments?: any[];
}

export interface NotificationRunResult {
  checkedUsers: number;
  due: ReminderDecision[];
  sent: ReminderDecision[];
  failed: ReminderDecision[];
  skippedByCooldown: number;
  dryRun: boolean;
  nowLocal: string;
}

const HOUR_MS = 60 * 60 * 1000;

/** Часовой пояс пользователя в часах от UTC. По умолчанию Москва. */
function tzOffsetHours(user?: any): number {
  const profileOffset = Number(user?.utcOffsetMinutes);
  if (Number.isFinite(profileOffset) && Math.abs(profileOffset) <= 14 * 60) {
    return profileOffset / 60;
  }
  const raw = Number(process.env.NOTIFY_TZ_OFFSET_HOURS);
  return Number.isFinite(raw) ? raw : 3;
}

const WORKOUT_WINDOW = { from: 17, to: 21 };
const MORNING_WINDOW = { from: 9, to: 12 };
const EXPERIMENT_WINDOW = { from: 19, to: 22 };
const COOLDOWN_HOURS = 20;

/** Окно доставки для напоминаний знаний: проход планировщика раз в 30 минут. */
const KNOWLEDGE_WINDOW_MINUTES = 60;
/** Если в плане нет времени тренировки, считаем её вечерней. */
const DEFAULT_WORKOUT_TIME = '18:00';

export function localNow(at: Date = new Date(), offsetHours = tzOffsetHours()): {
  hour: number;
  minute: number;
  minutes: number;
  weekday: number;
  dateKey: string;
} {
  const shifted = new Date(at.getTime() + offsetHours * HOUR_MS);
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const day = shifted.getUTCDay();
  return {
    hour,
    minute,
    minutes: hour * 60 + minute,
    weekday: day === 0 ? 7 : day,
    dateKey: shifted.toISOString().slice(0, 10),
  };
}

/** Экранируем пользовательский текст: Telegram получает HTML. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 'HH:MM' → минуты от полуночи. Некорректное значение → null. */
function parseClock(value: unknown): number | null {
  const text = String(value || '').trim();
  if (!/^\d{1,2}:\d{2}$/.test(text)) return null;
  const [hours, minutes] = text.split(':').map(Number);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Тихие часы: интервал может переходить через полночь. */
function inQuietHours(reminder: any, nowMinutes: number): boolean {
  const start = parseClock(reminder?.quietStart);
  const end = parseClock(reminder?.quietEnd);
  if (start === null || end === null || start === end) return false;
  if (start < end) return nowMinutes >= start && nowMinutes < end;
  return nowMinutes >= start || nowMinutes < end;
}

function noteExcerpt(content: unknown, limit = 700): string {
  const text = String(content || '').replace(/\s+/g, ' ').trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit).trim()}…`;
}

function knowledgeText(note: any, reminder: any, appUrl?: string): string {
  const title = escapeHtml(note?.title || 'Заметка');
  const excerpt = escapeHtml(noteExcerpt(note?.content));
  const prefix =
    reminder?.kind === 'pre_workout'
      ? '🏋️ <b>Перед тренировкой</b>'
      : reminder?.kind === 'post_workout'
        ? '🧘 <b>После тренировки</b>'
        : '📌 <b>Напоминание из заметок</b>';
  const footer = appUrl
    ? `\n\n<a href="${escapeHtml(appUrl)}">Открыть GetFit → Профиль → Заметки</a>`
    : '\n\nОткрой GetFit → «Профиль» → «Заметки», чтобы прочитать полностью.';
  return `${prefix}\n<b>${title}</b>\n\n${excerpt}${footer}`;
}

const inWindow = (hour: number, window: { from: number; to: number }): boolean =>
  hour >= window.from && hour < window.to;

/** Ключ даты в локальном поясе пользователя — для «сегодня/вчера». */
function dateKeyShifted(offsetDays: number, at: Date = new Date(), offsetHours = tzOffsetHours()): string {
  const shifted = new Date(at.getTime() + offsetHours * HOUR_MS + offsetDays * 24 * HOUR_MS);
  return shifted.toISOString().slice(0, 10);
}

function sameDay(iso: string | undefined, dateKey: string, offsetHours = tzOffsetHours()): boolean {
  if (!iso) return false;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return String(iso).startsWith(dateKey);
  const shifted = new Date(parsed.getTime() + offsetHours * HOUR_MS).toISOString().slice(0, 10);
  return shifted === dateKey;
}

/** Проверяет, пора ли напоминать про конкретный активный эксперимент. */
function isExperimentReminderDue(
  experiment: any,
  clock: { hour: number; nowMinutes: number; weekday: number; dateKey: string },
): boolean {
  const e = experiment;
  if (!e || e.status !== 'active') return false;
  const reminders = e.reminders && typeof e.reminders === 'object' ? e.reminders : {};
  if (reminders.enabled === false) return false;
  // Старые эксперименты без дат остаются совместимыми.
  if (e.startDate && clock.dateKey < String(e.startDate)) return false;
  if (e.endDate && clock.dateKey > String(e.endDate)) return false;
  const logs = e.dailyLogs && typeof e.dailyLogs === 'object' ? e.dailyLogs : {};
  if (logs[clock.dateKey]) return false;

  const schedule =
    reminders.schedule === 'weekdays' || reminders.schedule === 'interval'
      ? reminders.schedule
      : 'daily';
  if (schedule === 'weekdays') {
    const days = Array.isArray(reminders.weekdays)
      ? reminders.weekdays
          .map((item: any) => Math.round(Number(item)))
          .filter((day: number) => Number.isFinite(day) && day >= 1 && day <= 7)
      : [];
    if (days.length > 0 && !days.includes(clock.weekday)) return false;
  } else if (schedule === 'interval') {
    const rawInterval = Math.round(Number(reminders.intervalDays) || 2);
    const interval = Math.max(1, Math.min(30, Number.isFinite(rawInterval) ? rawInterval : 2));
    const anchor = /^\d{4}-\d{2}-\d{2}$/.test(String(e.startDate || ''))
      ? String(e.startDate)
      : clock.dateKey;
    const anchorMs = Date.parse(`${anchor}T00:00:00Z`);
    const todayMs = Date.parse(`${clock.dateKey}T00:00:00Z`);
    if (Number.isFinite(anchorMs) && Number.isFinite(todayMs)) {
      const diffDays = Math.round((todayMs - anchorMs) / (24 * HOUR_MS));
      if (diffDays >= 0 && diffDays % interval !== 0) return false;
    }
  }

  const scheduled = parseClock(reminders.time);
  if (scheduled !== null) {
    return clock.nowMinutes >= scheduled && clock.nowMinutes < scheduled + KNOWLEDGE_WINDOW_MINUTES;
  }
  // Без своего времени — старое общее вечернее окно (совместимость).
  return inWindow(clock.hour, EXPERIMENT_WINDOW);
}

/** Что отправить этому пользователю прямо сейчас. */
export function decideReminders(
  userId: string,
  state: any,
  now: Date = new Date(),
  options: ReminderOptions = {},
): ReminderDecision[] {
  const decisions: ReminderDecision[] = [];
  if (!state || typeof state !== 'object') return decisions;
  // Пользователь может отключить напоминания в профиле
  if (state.user?.notificationsEnabled === false) return decisions;

  const offsetHours = tzOffsetHours(state.user);
  const { hour, minutes: nowMinutes, weekday, dateKey } = localNow(now, offsetHours);
  const yesterdayKey = dateKeyShifted(-1, now, offsetHours);

  const plans = Array.isArray(state.workoutPlans) ? state.workoutPlans : [];
  const workouts = Array.isArray(state.pastWorkouts) ? state.pastWorkouts : [];
  const sleep = Array.isArray(state.sleepRecords) ? state.sleepRecords : [];
  const nutrition = Array.isArray(state.dailyNutritionRecords) ? state.dailyNutritionRecords : [];

  const plannedToday = plans.filter((p: any) => p?.status !== 'completed' && p?.scheduledDay !== 'Пропуск');
  const trainedToday = workouts.some((w: any) => sameDay(w?.completedAt || w?.date || w?.startedAt, dateKey, offsetHours));

  // 1. Вечером напоминаем о тренировке, если план есть, а тренировки не было
  if (inWindow(hour, WORKOUT_WINDOW) && plannedToday.length > 0 && !trainedToday) {
    const plan = plannedToday[0];
    decisions.push({
      userId,
      type: 'workout',
      text: `⏰ <b>${plan?.title || 'Тренировка'}</b> по плану ещё не отмечена.\nОткрой приложение и запусти тренировку — или отметь перенос, если сегодня не выходит.`,
    });
  }

  // 2. Утром просим внести сон и питание за вчера
  const hasSleepYesterday = sleep.some((s: any) => sameDay(s?.date, yesterdayKey, offsetHours) || sameDay(s?.createdAt, yesterdayKey, offsetHours));
  const hasFoodYesterday = nutrition.some(
    (n: any) => sameDay(n?.date, yesterdayKey, offsetHours) || sameDay(n?.createdAt, yesterdayKey, offsetHours),
  );
  if (inWindow(hour, MORNING_WINDOW) && !hasSleepYesterday && !hasFoodYesterday) {
    decisions.push({
      userId,
      type: 'morning_log',
      text: '😴 Не вижу записей о сне и питании за вчера.\nВнеси данные в приложении — без них ИИ-тренер считает анализ восстановления вслепую.',
    });
  }

  // 3. Напоминания по активным экспериментам с учётом их времени и расписания
  const experiments = Array.isArray(options.experiments)
    ? options.experiments
    : Array.isArray(state.experiments)
      ? state.experiments
      : [];
  const dueExperiments = experiments
    .filter((e: any) => isExperimentReminderDue(e, { hour, nowMinutes, weekday, dateKey }))
    .slice(0, 20);
  // Если активных исследований с напоминаниями несколько, у каждого свой
  // тип — иначе «остывание» одного напоминания подавит другое в тот же день.
  // Для единственного исследования оставляем прежний тип 'experiment'.
  const multipleActive =
    experiments.filter(
      (e: any) => e && e.status === 'active' && !(e.reminders && e.reminders.enabled === false),
    ).length > 1;
  for (let index = 0; index < dueExperiments.length; index += 1) {
    const activeExperiment = dueExperiments[index];
    const reminderType: ReminderType = multipleActive
      ? (`experiment:${String(activeExperiment.id || index).slice(0, 80)}` as ReminderType)
      : 'experiment';
    decisions.push({
      userId,
      type: reminderType,
      text: `🔬 Эксперимент «${activeExperiment.title || 'N=1'}»: день ${dateKey} ещё не отмечен.\nОтметь факторы в Лаборатории, пока день не закончился.`,
    });
  }

  // 4. Личные напоминания из базы знаний
  const knowledgeNotes = Array.isArray(state.knowledgeNotes)
    ? state.knowledgeNotes.filter((note: any) => note?.id && !note.archived)
    : [];
  const knowledgeReminders = Array.isArray(state.knowledgeReminders)
    ? state.knowledgeReminders.filter((reminder: any) => reminder?.id && reminder?.noteId && reminder.enabled !== false)
    : [];

  if (knowledgeNotes.length && knowledgeReminders.length) {
    const noteById = new Map(knowledgeNotes.map((note: any) => [String(note.id), note]));
    const plan = plannedToday[0];
    const planMinutes = plan ? parseClock(plan.scheduledTime) ?? parseClock(DEFAULT_WORKOUT_TIME)! : null;

    const recentWorkout = workouts.some((workout: any) => {
      const iso = workout?.completedAt || workout?.date || workout?.startedAt;
      if (!iso) return false;
      const timestamp = new Date(iso).getTime();
      if (Number.isNaN(timestamp)) return false;
      const elapsed = now.getTime() - timestamp;
      return elapsed >= 0 && elapsed <= 4 * HOUR_MS;
    });

    for (const reminder of knowledgeReminders) {
      const note = noteById.get(String(reminder.noteId));
      if (!note) continue;
      if (inQuietHours(reminder, nowMinutes)) continue;

      const kind = String(reminder.kind || 'daily');
      let due = false;

      if (kind === 'pre_workout') {
        // "Перед тренировкой" имеет смысл только в день запланированной тренировки.
        if (planMinutes !== null && !trainedToday) {
          const lead = Math.min(240, Math.max(0, Number(reminder.leadMinutes) || 60));
          const target = Math.max(0, planMinutes - lead);
          due = nowMinutes >= target && nowMinutes < target + KNOWLEDGE_WINDOW_MINUTES;
        }
      } else if (kind === 'post_workout') {
        due = recentWorkout;
      } else if (kind === 'once') {
        due = reminder.date === dateKey;
        if (due) {
          const scheduled = parseClock(reminder.time) ?? parseClock(DEFAULT_WORKOUT_TIME)!;
          due = nowMinutes >= scheduled && nowMinutes < scheduled + KNOWLEDGE_WINDOW_MINUTES;
        }
      } else {
        // daily и weekdays: время обязательно, иначе не угадываем.
        const scheduled = parseClock(reminder.time);
        if (scheduled !== null) {
          const days = Array.isArray(reminder.weekdays) ? reminder.weekdays.map(Number) : [];
          const dayMatches = kind !== 'weekdays' || days.length === 0 || days.includes(weekday);
          due =
            dayMatches &&
            nowMinutes >= scheduled &&
            nowMinutes < scheduled + KNOWLEDGE_WINDOW_MINUTES;
        }
      }

      if (!due) continue;
      decisions.push({
        userId,
        type: `knowledge:${reminder.id}`,
        text: knowledgeText(note, reminder, options.appUrl),
      });
    }
  }

  return decisions;
}

/**
 * Полный проход: собрать решения, отфильтровать по «остыванию» и отправить.
 * @param send функция отправки: возвращает false, если доставить не удалось
 */
export async function runNotificationCycle(
  send: (userId: string, text: string) => Promise<boolean | void>,
  options: { dryRun?: boolean; now?: Date; appUrl?: string } = {},
): Promise<NotificationRunResult> {
  const now = options.now || new Date();
  const dryRun = Boolean(options.dryRun);
  const users = await listAllUserStates();

  // Лаборатория хранит эксперименты отдельной коллекцией. Подмешиваем её
  // к state.experiments: старые данные из слепка продолжают работать.
  const tgUsers = users.filter((user) => user.userId.startsWith('tg:'));
  let collectionByUser: Record<string, any[]> = {};
  if (tgUsers.length) {
    try {
      collectionByUser = await listCollectionForUsers(
        'experiments',
        tgUsers.map((user) => user.userId),
      );
    } catch (err: any) {
      console.warn('[notify] не удалось прочитать коллекцию экспериментов:', err?.message);
    }
  }

  const due: ReminderDecision[] = [];
  let skippedByCooldown = 0;

  for (const user of users) {
    // Напоминания отправляем только тем, кого бот может достать
    if (!user.userId.startsWith('tg:')) continue;
    const stateExperiments = Array.isArray(user.state?.experiments) ? user.state.experiments : [];
    const collectionExperiments = collectionByUser[user.userId] || [];
    const seen = new Set(collectionExperiments.map((item) => String(item?.id || '')));
    const experiments = [
      ...collectionExperiments,
      ...stateExperiments.filter((item: any) => !seen.has(String(item?.id || ''))),
    ];
    for (const decision of decideReminders(user.userId, user.state, now, {
      appUrl: options.appUrl,
      experiments,
    })) {
      const last = await getLastNotification(user.userId, decision.type);
      if (last && now.getTime() - new Date(last).getTime() < COOLDOWN_HOURS * HOUR_MS) {
        skippedByCooldown += 1;
        continue;
      }
      due.push(decision);
    }
  }

  const sent: ReminderDecision[] = [];
  const failed: ReminderDecision[] = [];
  if (!dryRun) {
    for (const decision of due) {
      try {
        const delivered = await send(decision.userId, decision.text);
        if (delivered === false) {
          // Не отмечаем как отправленное: следующая попытка — в ближайший проход
          failed.push(decision);
          continue;
        }
        await recordNotification(decision.userId, decision.type);
        sent.push(decision);
      } catch (err: any) {
        console.error(`[notify] не отправлено ${decision.userId}/${decision.type}:`, err?.message);
        failed.push(decision);
      }
    }
  }

  const { hour, dateKey } = localNow(now);
  return {
    checkedUsers: users.length,
    due,
    sent,
    failed,
    skippedByCooldown,
    dryRun,
    nowLocal: `${dateKey} ${String(hour).padStart(2, '0')}:00 (UTC+${tzOffsetHours()})`,
  };
}
