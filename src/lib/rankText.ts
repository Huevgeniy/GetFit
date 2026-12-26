/**
 * Разбор свободного текста про спортивные результаты.
 *
 * Числа берутся только из текста пользователя или считаются детерминированно
 * (например, оценка 1ПМ по весу и повторам). Модуль общий для клиента и сервера.
 */
import type { RankLookupOptions } from '../data/ranksData';
import { SPORT_MOVEMENTS, findMovementByText } from '../data/ranksData';
import { localDayKeyFromValue } from './date';

export interface RankParsedFinding {
  movementId: string;
  movementName: string;
  value: number;
  unit: string;
  quote: string;
  date?: string;
  /** Число из текста (вес/повторы/время) до расчёта. */
  rawValue?: number;
  /** true, если value — детерминированный расчёт из чисел цитаты (например, 1ПМ). */
  calculated?: boolean;
  reps?: number;
  weightKg?: number;
  groupOptions?: RankLookupOptions;
  note?: string;
}

export interface RankTextAnalysis {
  findings: RankParsedFinding[];
  questions: string[];
  summary: string;
  provider: 'gemini' | 'groq' | 'deepseek' | 'heuristic' | 'local';
  fallback?: boolean;
  error?: string;
}

interface MovementPick {
  movementId: string;
  displayName: string;
  kind: 'weight' | 'reps' | 'time';
  unit: string;
  fixedWeight?: number;
  addedWeight?: number;
  groupOptions?: RankLookupOptions;
}

const FORMULA_REPS = (weight: number, reps: number) => {
  if (weight <= 0) return 0;
  if (reps <= 1) return Math.round(weight * 10) / 10;
  return Math.round(weight * (1 + Math.min(reps, 15) / 30) * 10) / 10;
};

function norm(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function movementById(id: string) {
  return SPORT_MOVEMENTS.find((movement) => movement.id === id) || null;
}

function pickFixedWeight(clause: string): number | null {
  const plus = clause.match(
    /(?:\+|доп\.?\s*вес(?:ом)?\s*\+?\s*|с\s+(?:доп\.?\s*)?вес(?:ом)?\s*\+?\s*|с\s+\+?\s*)(\d+(?:[.,]\d+)?)\s*(?:кг|kg)/i,
  );
  const raw = plus?.[1];
  if (!raw) return null;
  const value = Number(raw.replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? value : null;
}

function pickWeightKg(clause: string): number | null {
  const match =
    clause.match(/(\d+(?:[.,]\d+)?)\s*(?:кг|kg)/i) ||
    clause.match(/(\d+(?:[.,]\d+)?)\s*(?:кг|kg)?\s*(?:×|x|\*|на)\s*\d+/i);
  if (!match) return null;
  const value = Number(match[1].replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? value : null;
}

function pickReps(clause: string): number | null {
  const patterns = [
    /(?:на|по|x|х|×|\*)\s*(\d{1,3})\s*(?:раз|повт|повтор|повторений|повторения)?/i,
    /(\d{1,3})\s*(?:раз|повт|повтор|повторений|повторения)/i,
    /(\d+(?:[.,]\d+)?)\s*(?:кг|kg)\s*(?:×|x|х|\*)\s*(\d{1,3})/i,
    /(\d{1,3})\s*(?:×|x|х|\*)\s*\d+(?:[.,]\d+)?\s*(?:кг|kg)/i,
  ];
  for (const pattern of patterns) {
    const match = clause.match(pattern);
    if (!match) continue;
    const candidate = Number(match[match.length - 1] ?? match[1]);
    if (Number.isFinite(candidate) && candidate > 0) return Math.round(candidate);
  }
  return null;
}

function parseTimeValue(clause: string): { value: number; quote: string } | null {
  const clock = clause.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (clock) {
    const seconds = clock[3]
      ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3])
      : Number(clock[1]) * 60 + Number(clock[2]);
    if (seconds > 0) return { value: Math.round(seconds * 10) / 10, quote: clock[0] };
  }
  const numericTime = clause.match(
    /(\d+(?:[.,]\d+)?)\s*(?:секунд(?:а|ы)?|сек\.?|с(?![а-яa-z])|минут(?:а|ы)?|мин\.?)/i,
  );
  if (numericTime) {
    const raw = Number(numericTime[1].replace(',', '.'));
    if (!Number.isFinite(raw) || raw <= 0) return null;
    const isMinutes = /мин/i.test(numericTime[0]);
    return { value: Math.round(raw * (isMinutes ? 60 : 1) * 10) / 10, quote: numericTime[0] };
  }
  return null;
}

function pickMovement(clause: string): MovementPick | null {
  const text = norm(clause);
  const hasPullups = /подтяг|pull.?up/.test(text);
  const hasDips = /брус|dips|отжим.*брус|дожим/.test(text);
  const fixedWeight = pickFixedWeight(clause);
  const hasRepsWord = /(?:раз|повт|повтор|на\s+\d+|×|x|\*)/i.test(text);

  const isMultirep = /мультиреп|многоповтор|на максимум|максимум повтор|на повтор|макс\.? повтор/i.test(text);
  if (hasPullups && isMultirep && fixedWeight !== null) {
    const movement = movementById(`wsf_pullups_multirep_${fixedWeight}`);
    if (movement) {
      return {
        movementId: movement.id,
        displayName: movement.name,
        kind: 'reps',
        unit: movement.unit,
        fixedWeight,
        addedWeight: fixedWeight,
        groupOptions: { addedWeightKg: fixedWeight },
      };
    }
  }
  if (hasDips && isMultirep && fixedWeight !== null) {
    const weight = fixedWeight;
    const movement = movementById(`wsf_dips_multirep_${weight}`);
    if (movement) {
      return {
        movementId: movement.id,
        displayName: movement.name,
        kind: 'reps',
        unit: movement.unit,
        fixedWeight: weight,
        addedWeight: weight,
        groupOptions: { addedWeightKg: weight },
      };
    }
  }

  if (/бицепс|curl/.test(text) && /подъем|подъём|сгибан/.test(text)) {
    if (/экстрем/.test(text)) {
      const movement = movementById('strongman_biceps_curl_extreme');
      if (movement) return { movementId: movement.id, displayName: movement.name, kind: 'weight', unit: movement.unit };
    }
    if (/многоповтор|на повтор|на максимум/i.test(text) && /штанга|штанг|гриф|вес/i.test(text)) {
      const implement = pickWeightKg(clause);
      const allowed = [20, 30, 40];
      const matched = implement && allowed.find((item) => Math.abs(item - implement) <= 2.5);
      const movement = movementById('strongman_biceps_curl_multirep');
      if (movement) {
        return {
          movementId: movement.id,
          displayName: movement.name,
          kind: 'reps',
          unit: movement.unit,
          fixedWeight: matched || implement || undefined,
          groupOptions: matched ? { implementWeightKg: matched } : implement ? { implementWeightKg: implement } : undefined,
        };
      }
    }
    const movement = movementById('strongman_biceps_curl_classic');
    if (movement) return { movementId: movement.id, displayName: movement.name, kind: 'weight', unit: movement.unit };
  }

  if (/русск.*(?<![а-яa-z])жим|(?<![а-яa-z])жим.*многоповтор|(?<![а-яa-z])жим.*на\s*повтор|(?<![а-яa-z])жим.*на\s*раз/i.test(text)) {
    const weight = pickWeightKg(clause);
    const movement = movementById('strongman_bench_multirep');
    if (movement) {
      return {
        movementId: movement.id,
        displayName: movement.name,
        kind: 'reps',
        unit: movement.unit,
        fixedWeight: weight || undefined,
        groupOptions: weight ? { implementWeightKg: weight } : undefined,
      };
    }
  }
  if (/(?<![а-яa-z])жим/.test(text) && /пауз/.test(text)) {
    const movement = movementById('strongman_bench_pause');
    if (movement) return { movementId: movement.id, displayName: movement.name, kind: 'weight', unit: movement.unit };
  }

  // Плавание: стиль и дистанция важнее общего «плавание».
  if (/плава|бассейн|заплыв|swim|крол|вольн|брасс|баттерфляй|спина/.test(text)) {
    const distMatch = text.match(/(\d{2,4})\s*(?:м|метр)/);
    const distance = distMatch ? Number(distMatch[1]) : null;
    let style: string | null = null;
    if (/брасс|breast/.test(text)) style = 'breaststroke';
    else if (/баттерфляй|butterfly|дельфин/.test(text)) style = 'butterfly';
    else if (/спин|backstroke/.test(text)) style = 'backstroke';
    else if (/вольн|крол|freestyle/.test(text)) style = 'freestyle';
    if (distance) {
      const swimMap: Record<string, string> = {
        '50:freestyle': 'swim_50m',
        '100:freestyle': 'swim_100m_freestyle',
        '200:freestyle': 'swim_200m_freestyle',
        '50:backstroke': 'swim_50m_backstroke',
        '50:breaststroke': 'swim_50m_breaststroke',
        '100:breaststroke': 'swim_100m_breaststroke',
        '50:butterfly': 'swim_50m_butterfly',
      };
      const key = `${distance}:${style || 'freestyle'}`;
      const movement = movementById(swimMap[key]);
      if (movement) {
        const pool = /25\s*м|25-метров|25 метров/.test(text) ? 25 : /50\s*м|50-метров|50 метров/.test(text) ? 50 : undefined;
        return {
          movementId: movement.id,
          displayName: movement.name,
          kind: 'time',
          unit: movement.unit,
          groupOptions: pool ? { poolM: pool } : undefined,
        };
      }
    }
    return null;
  }

  if (/бег|пробеж|пробежал|пробежала|run|спринт|кросс|стадион/.test(text)) {
    const distMatch = text.match(/(\d{2,4})\s*(?:м|метр)/);
    const kmMatch = text.match(/(\d+(?:[.,]\d+)?)\s*км/);
    let distance = distMatch ? Number(distMatch[1]) : null;
    if (!distance && kmMatch) distance = Math.round(Number(kmMatch[1].replace(',', '.')) * 1000);
    if (distance) {
      const map: Record<number, string> = {
        60: 'run_60m',
        100: 'run_100m',
        400: 'run_400m',
        1000: 'run_1000m',
        1500: 'run_1500m',
      };
      const movement = movementById(map[distance] || '');
      if (movement) {
        return {
          movementId: movement.id,
          displayName: movement.name,
          kind: 'time',
          unit: movement.unit,
        };
      }
    }
    return null;
  }

  if (hasPullups) {
    const weighted = pickWeightKg(clause);
    const movement = movementById(weighted ? 'wsf_pullups' : 'bodyweight_pullups');
    if (movement) {
      return {
        movementId: movement.id,
        displayName: movement.name,
        kind: weighted ? 'weight' : 'reps',
        unit: movement.unit,
      };
    }
  }
  if (hasDips) {
    const weighted = pickWeightKg(clause);
    const movement = movementById(weighted ? 'wsf_dips' : 'bodyweight_dips');
    if (movement) {
      return {
        movementId: movement.id,
        displayName: movement.name,
        kind: weighted ? 'weight' : 'reps',
        unit: movement.unit,
      };
    }
  }

  const found = findMovementByText(clause);
  if (found) {
    return {
      movementId: found.id,
      displayName: found.name,
      kind: found.valueKind === 'time' ? 'time' : found.valueKind === 'reps' ? 'reps' : 'weight',
      unit: found.unit,
      addedWeight: found.addedWeightKg,
      fixedWeight: found.addedWeightKg || found.implementWeightKg,
    };
  }
  void hasRepsWord;
  return null;
}

function resolveDate(clause: string, now: Date): string | undefined {
  const text = norm(clause);
  const today = localDayKeyFromValue(now.toISOString()) || '';
  if (text.includes('позавчера')) {
    const date = new Date(now);
    date.setDate(date.getDate() - 2);
    return localDayKeyFromValue(date.toISOString()) || undefined;
  }
  if (text.includes('вчера')) {
    const date = new Date(now);
    date.setDate(date.getDate() - 1);
    return localDayKeyFromValue(date.toISOString()) || undefined;
  }
  if (text.includes('сегодня')) return today || undefined;
  const explicit = clause.match(/(\d{1,2})[.\/](\d{1,2})(?:[.\/](\d{2,4}))?/);
  if (explicit) {
    const day = Number(explicit[1]);
    const month = Number(explicit[2]);
    const yearRaw = explicit[3] ? Number(explicit[3]) : now.getFullYear();
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return undefined;
}

function splitClauses(text: string): string[] {
  return String(text || '')
    .split(/\n+|(?<=[.!?])\s+|;\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function analyzeRankTextLocal(text: string, now: Date = new Date()): RankTextAnalysis {
  const original = String(text || '').trim();
  const findings: RankParsedFinding[] = [];
  const questions: string[] = [];
  const clauses = splitClauses(original);

  for (const clause of clauses) {
    const pick = pickMovement(clause);
    if (!pick) continue;
    const date = resolveDate(clause, now);

    if (pick.kind === 'time') {
      const parsedTime = parseTimeValue(clause);
      if (!parsedTime) {
        questions.push(`Укажите время результата для «${pick.displayName}».`);
        continue;
      }
      findings.push({
        movementId: pick.movementId,
        movementName: pick.displayName,
        value: parsedTime.value,
        unit: pick.unit,
        quote: clause,
        date,
        rawValue: parsedTime.value,
        groupOptions: pick.groupOptions,
      });
      continue;
    }

    if (pick.kind === 'reps') {
      const fixed = pick.fixedWeight;
      let reps = pickReps(clause);
      if (!reps) {
        // Одно число без явного «раз»: для многоповторок это число повторений.
        const numbers = clause.match(/\d+(?:[.,]\d+)?/g) || [];
        const values = numbers.map((item) => Number(item.replace(',', '.'))).filter((value) => value > 0);
        if (fixed !== undefined && values.length >= 2) {
          const nonWeight = values.find((value) => Math.abs(value - fixed) > 0.01);
          if (nonWeight) reps = Math.round(nonWeight);
        } else if (fixed === undefined && values.length === 1) {
          reps = Math.round(values[0]);
        }
      }
      if (!reps) {
        questions.push(`Сколько повторений в «${pick.displayName}»?`);
        continue;
      }
      findings.push({
        movementId: pick.movementId,
        movementName: pick.displayName,
        value: reps,
        unit: pick.unit,
        quote: clause,
        date,
        rawValue: reps,
        reps,
        weightKg: fixed,
        groupOptions: pick.groupOptions,
      });
      continue;
    }

    // Силовое движение: вес и, возможно, повторы.
    const weight = pickWeightKg(clause);
    if (!weight) {
      questions.push(`Какой вес в «${pick.displayName}»? Укажите число из записи.`);
      continue;
    }
    const reps = pickReps(clause) || 1;
    const value = FORMULA_REPS(weight, reps);
    findings.push({
      movementId: pick.movementId,
      movementName: pick.displayName,
      value,
      unit: pick.unit,
      quote: clause,
      date,
      rawValue: weight,
      reps,
      weightKg: weight,
      calculated: reps > 1,
      note: reps > 1 ? `${weight} кг × ${reps} → расчётный 1ПМ ${value} кг` : undefined,
      groupOptions: pick.groupOptions,
    });
  }

  if (findings.length === 0 && questions.length === 0) {
    questions.push('Не нашёл в тексте упражнение и результат. Напишите, например: «жим лёжа 100 кг на 5» или «пробежал 100 м за 13,2 с».');
  }

  const summary = findings.length
    ? `Найдено результатов: ${findings.length}. Проверьте значения и выберите, что сохранить или открыть в проверке.`
    : 'Результаты не найдены — уточните запись.';

  return {
    findings,
    questions,
    summary,
    provider: 'local',
    fallback: true,
  };
}

function quoteFromText(original: string, quote: string): string {
  const cleanQuote = String(quote || '').trim();
  if (!cleanQuote) return '';
  if (original.includes(cleanQuote)) return cleanQuote;
  const normalizedOriginal = norm(original);
  const normalizedQuote = norm(cleanQuote);
  if (normalizedQuote && normalizedOriginal.includes(normalizedQuote)) return cleanQuote;
  return '';
}

function numbersIn(text: string): number[] {
  return (String(text).match(/\d+(?:[.,]\d+)?/g) || [])
    .map((item) => Number(item.replace(',', '.')))
    .filter((value) => Number.isFinite(value));
}

/**
 * Серверная проверка ответа ИИ: движение существует, число есть в цитате
 * (или это детерминированный расчёт из чисел цитаты), цитата есть в тексте.
 */
export function validateRankAnalysis(
  raw: any,
  originalText: string,
  provider: string,
): RankTextAnalysis {
  const fallback = analyzeRankTextLocal(originalText);
  const findings: RankParsedFinding[] = [];
  const inputFindings = Array.isArray(raw?.findings) ? raw.findings : [];
  const original = String(originalText || '');

  for (const item of inputFindings) {
    if (!item || typeof item !== 'object') continue;
    const movementId = String(item.movementId || '').trim();
    const movement = movementById(movementId);
    if (!movement) continue;
    const value = Number(item.value);
    if (!Number.isFinite(value) || value <= 0) continue;
    const quote = quoteFromText(original, String(item.quote || ''));
    if (!quote && String(item.quote || '').trim()) continue;
    const quoteNumbers = numbersIn(quote || original);
    const valueInQuote = quoteNumbers.some((number) => Math.abs(number - value) < 0.051);
    const computedOk = quoteNumbers.some((weight) =>
      quoteNumbers.some((reps) => Math.abs(FORMULA_REPS(weight, Math.round(reps)) - value) < 0.51),
    );
    const explicitValueInText = numbersIn(original).some((number) => Math.abs(number - value) < 0.051);
    if (!valueInQuote && !computedOk && !(quote && explicitValueInText)) continue;

    // Повторяем локальную проверку, чтобы не принять значение не той природы
    // (например, вес вместо повторений).
    const localMatch = fallback.findings.find((local) => local.movementId === movementId);
    if (localMatch && Math.abs(localMatch.value - value) > Math.max(0.6, Math.abs(localMatch.value) * 0.15)) {
      continue;
    }
    const groupOptions: RankLookupOptions = {};
    if (item.groupOptions && typeof item.groupOptions === 'object') {
      if (typeof item.groupOptions.poolM === 'number') groupOptions.poolM = item.groupOptions.poolM;
      if (typeof item.groupOptions.implementWeightKg === 'number') {
        groupOptions.implementWeightKg = item.groupOptions.implementWeightKg;
      }
      if (typeof item.groupOptions.addedWeightKg === 'number') {
        groupOptions.addedWeightKg = item.groupOptions.addedWeightKg;
      }
      if (typeof item.groupOptions.groupId === 'string') groupOptions.groupId = item.groupOptions.groupId;
    }
    findings.push({
      movementId,
      movementName: movement.name,
      value: Math.round(value * 10) / 10,
      unit: movement.unit,
      quote: quote || original.slice(0, 160),
      date: typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(item.date)
        ? item.date.slice(0, 10)
        : localMatch?.date,
      rawValue: typeof item.rawValue === 'number' && Number.isFinite(item.rawValue) ? item.rawValue : undefined,
      calculated: Boolean(item.calculated || (localMatch?.calculated && !valueInQuote)),
      reps: typeof item.reps === 'number' ? Math.round(item.reps) : localMatch?.reps,
      weightKg: typeof item.weightKg === 'number' ? item.weightKg : localMatch?.weightKg,
      groupOptions: Object.keys(groupOptions).length ? groupOptions : localMatch?.groupOptions,
      note: typeof item.note === 'string' ? item.note.slice(0, 160) : localMatch?.note,
    });
  }

  if (findings.length === 0) return fallback;

  const questions = Array.isArray(raw?.questions)
    ? raw.questions.map((item: any) => String(item || '').trim().slice(0, 220)).filter(Boolean).slice(0, 4)
    : fallback.questions;
  const summary =
    typeof raw?.summary === 'string' && raw.summary.trim()
      ? raw.summary.trim().slice(0, 400)
      : `Найдено результатов: ${findings.length}.`;

  return {
    findings,
    questions: questions.filter((item: string) => !/\d+\s*(?:кг|%|сек|раз)/i.test(item) || numbersIn(item).every((n) => numbersIn(original).includes(n))),
    summary,
    provider: provider === 'gemini' || provider === 'groq' || provider === 'deepseek' ? provider : 'local',
    fallback: false,
  };
}

export function estimateRankOneRepMax(weightKg: number, reps: number): number {
  return FORMULA_REPS(weightKg, reps);
}
