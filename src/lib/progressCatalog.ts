/**
 * Стартовый каталог вариантов прогресса. Он не заменяет историю:
 * пользовательские варианты и переименования живут в облаке отдельно.
 */
import type { ProgressVariant } from '../types';
import { EXERCISE_CATALOG as TECHNIQUE_CATALOG } from './exerciseTechnique';
import { EXERCISE_CATALOG as TEMPLATE_CATALOG } from '../data/exerciseCatalog';
import {
  bodyweightInfoFor,
  createProgressVariant,
  mergeProgressVariantRegistry,
  progressVariantId,
  progressVariantMatchesName,
} from './progress';

const CARDIO_VARIANTS: Array<Pick<ProgressVariant, 'name' | 'activity' | 'paceUnit' | 'aliases'>> = [
  { name: 'Бег', activity: 'running', paceUnit: 'min_km', aliases: ['бег на улице', 'run', 'running'] },
  { name: 'Ходьба', activity: 'walking', paceUnit: 'min_km', aliases: ['walk', 'walking'] },
  { name: 'Велосипед', activity: 'cycling', paceUnit: 'min_km', aliases: ['велотренажер', 'cycling', 'bike'] },
  { name: 'Плавание', activity: 'swimming', paceUnit: 'min_100m', aliases: ['плавание в бассейне', 'swimming', 'swim'] },
  { name: 'Гребля', activity: 'rowing', paceUnit: 'min_km', aliases: ['гребной тренажер', 'rowing'] },
];

export function buildSeedProgressVariants(): ProgressVariant[] {
  const createdAt = new Date('2026-01-01T00:00:00.000Z').toISOString();
  const seed: ProgressVariant[] = [];

  for (const exercise of TECHNIQUE_CATALOG) {
    const info = bodyweightInfoFor(exercise.name);
    seed.push({
      id: progressVariantId(exercise.name, info ? 'bodyweight' : 'strength'),
      name: exercise.name,
      kind: info ? 'bodyweight' : 'strength',
      aliases: exercise.aliases || [],
      isCustom: false,
      createdAt,
    });
  }

  for (const exercise of TEMPLATE_CATALOG) {
    if (exercise.muscleGroup === 'cardio') continue;
    if (seed.some((variant) => progressVariantMatchesName(variant, exercise.name))) continue;
    const info = bodyweightInfoFor(exercise.name);
    seed.push({
      id: progressVariantId(exercise.name, info ? 'bodyweight' : 'strength'),
      name: exercise.name,
      kind: info ? 'bodyweight' : 'strength',
      aliases: [],
      isCustom: false,
      createdAt,
    });
  }

  for (const cardio of CARDIO_VARIANTS) {
    seed.push({
      id: progressVariantId(cardio.name, 'cardio'),
      name: cardio.name,
      kind: 'cardio',
      aliases: cardio.aliases || [],
      activity: cardio.activity,
      paceUnit: cardio.paceUnit,
      isLowerBetter: true,
      isCustom: false,
      createdAt,
    });
  }

  return mergeProgressVariantRegistry([], seed);
}
