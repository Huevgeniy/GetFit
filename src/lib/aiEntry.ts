/**
 * Клиент ИИ-разбора свободного текста. Сервер пробует Gemini/Groq,
 * при недоступности возвращает локальный разбор. Клиент тоже умеет
 * разобрать текст сам, если запрос не удался.
 */
import type { UserProfile } from '../types';
import { apiFetch } from './api';
import {
  normalizeParsedDraft,
  parseEntryText,
  type EntryParseContext,
  type ParsedEntryDraft,
} from './entryParser';
import { bodyweightInfoFor } from './progress';

export interface ParseEntryResult {
  draft: ParsedEntryDraft;
  provider: 'gemini' | 'groq' | 'heuristic' | 'local';
  fallback: boolean;
  error?: string;
}

export async function parseEntryWithAi(
  text: string,
  context: EntryParseContext,
  user?: UserProfile,
): Promise<ParseEntryResult> {
  const trimmed = text.trim();
  if (!trimmed) {
    return { draft: { kind: 'workout', confidence: 0 }, provider: 'local', fallback: true };
  }
  try {
    const response = await apiFetch('/api/ai/parse-entry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: trimmed, context, userProfile: user }),
    });
    const data = await response.json().catch(() => null);
    if (response.ok && data?.draft) {
      return {
        draft: normalizeParsedDraft(data.draft, parseEntryText(trimmed, context)),
        provider: data.provider || 'local',
        fallback: Boolean(data.fallback),
      };
    }
    return {
      draft: parseEntryText(trimmed, context),
      provider: 'local',
      fallback: true,
      error: data?.error,
    };
  } catch (error: any) {
    return {
      draft: parseEntryText(trimmed, context),
      provider: 'local',
      fallback: true,
      error: error?.message || 'network error',
    };
  }
}

/** Краткое человекочитаемое описание черновика для предпросмотра. */
export function describeParsedDraft(draft: ParsedEntryDraft): string[] {
  const rows: string[] = [];
  if (draft.kind === 'workout') {
    for (const exercise of draft.exercises || []) {
      const first = exercise.sets[0];
      const bodyweight = Boolean(bodyweightInfoFor(exercise.name));
      const weight =
        first?.weightKg !== undefined
          ? `${bodyweight ? '+' : ''}${first.weightKg} кг`
          : '';
      const reps = exercise.sets.map((set) => set.reps).join('/') || '1';
      rows.push(
        `${exercise.name}: ${reps} повт. × ${exercise.sets.length} подх.${
          weight ? ` · ${weight}` : ''
        }`,
      );
      const rest = first?.restSeconds;
      if (rest) {
        rows.push(
          `Отдых: ${rest >= 60 ? `${Math.round((rest / 60) * 10) / 10} мин` : `${rest} сек`}`,
        );
      }
    }
    if (draft.durationMinutes) rows.push(`Длительность: ${draft.durationMinutes} мин`);
    if (draft.restSeconds && !(draft.exercises || []).some((exercise) => exercise.sets.some((set) => set.restSeconds))) {
      rows.push(
        `Отдых: ${
          draft.restSeconds >= 60
            ? `${Math.round((draft.restSeconds / 60) * 10) / 10} мин`
            : `${draft.restSeconds} сек`
        }`,
      );
    }
  } else if (draft.kind === 'complex' || draft.kind === 'cardio') {
    if (draft.variantName) rows.push(`Название: ${draft.variantName}`);
    for (const component of draft.components || []) {
      if (component.kind === 'cardio') {
        rows.push(
          `${component.name}: ${component.distanceM ? `${component.distanceM} м` : ''}${
            component.timeSeconds ? ` за ${Math.round(component.timeSeconds / 60)} мин` : ''
          }`,
        );
      } else {
        const volume = component.sets
          ? `${component.sets} × ${component.reps || 1}`
          : `${component.totalReps || component.reps || 1} повт.`;
        const weight =
          component.kind === 'bodyweight'
            ? component.addedWeightKg
              ? ` · +${component.addedWeightKg} кг`
              : ''
            : component.weightKg
              ? ` · ${component.weightKg} кг`
              : '';
        rows.push(`${component.name}: ${volume}${weight}${component.sets ? ' (подходы)' : ''}`);
      }
    }
    if (draft.timeSeconds) rows.push(`Общее время: ${Math.floor(draft.timeSeconds / 60)}:${String(draft.timeSeconds % 60).padStart(2, '0')}`);
    if (draft.restSeconds) {
      rows.push(
        `Отдых: ${
          draft.restSeconds >= 60
            ? `${Math.round((draft.restSeconds / 60) * 10) / 10} мин`
            : `${draft.restSeconds} сек`
        }`,
      );
    }
    if (draft.distanceM) rows.push(`Дистанция: ${draft.distanceM} м`);
    if (draft.rounds) rows.push(`Раунды: ${draft.rounds}`);
  } else if (draft.kind === 'record') {
    if (draft.title) rows.push(`Название: ${draft.title}`);
    if (draft.category) rows.push(`Категория: ${draft.category}`);
    if (draft.valueText) rows.push(`Результат: ${draft.valueText}`);
  } else if (draft.kind === 'measurement') {
    for (const [key, value] of Object.entries(draft.measurements || {})) {
      rows.push(`${key}: ${value}`);
    }
  } else if (draft.kind === 'inbody') {
    for (const [key, value] of Object.entries(draft.inbody || {})) {
      rows.push(`${key}: ${value}`);
    }
  }
  if (draft.date) rows.push(`Дата: ${draft.date}`);
  return rows;
}
