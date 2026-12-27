import {
  RankGender,
  RankLevel,
  SportMovement,
  SportRankCriteria,
  SportRankGroup,
} from '../types';

const BASE_MOVEMENTS: SportMovement[] = [
  // ==========================================
  // WRPF (Федерация пауэрлифтинга WRPF с допинг-контролем, Raw без экипировки)
  // ==========================================
  {
    id: 'wrpf_bench_press',
    name: 'Жим штанги лежа (WRPF с ДК, без экипировки)',
    category: 'powerlifting',
    federation: 'WRPF',
    unit: 'кг',
    isLowerBetter: false,
    weightCategories: [
      {
        weightLimitKg: 67.5,
        label: 'До 67.5 кг',
        ranks: [
          { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 52.5, unit: 'кг' },
          { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 62.5, unit: 'кг' },
          { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 72.5, unit: 'кг' },
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 82.5, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 92.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 105, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 117.5, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 135, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 152.5, unit: 'кг' },
          { level: 'elite', title: 'Элита России WRPF', shortTitle: 'Элита', requiredValue: 167.5, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 75,
        label: 'До 75 кг',
        ranks: [
          { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 57.5, unit: 'кг' },
          { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 67.5, unit: 'кг' },
          { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 77.5, unit: 'кг' },
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 90, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 100, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 112.5, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 127.5, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 145, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 165, unit: 'кг' },
          { level: 'elite', title: 'Элита России WRPF', shortTitle: 'Элита', requiredValue: 180, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 82.5,
        label: 'До 82.5 кг',
        ranks: [
          { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 62.5, unit: 'кг' },
          { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 72.5, unit: 'кг' },
          { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 85, unit: 'кг' },
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 97.5, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 110, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 122.5, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 137.5, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 157.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 177.5, unit: 'кг' },
          { level: 'elite', title: 'Элита России WRPF', shortTitle: 'Элита', requiredValue: 195, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 90,
        label: 'До 90 кг',
        ranks: [
          { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 67.5, unit: 'кг' },
          { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 80, unit: 'кг' },
          { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 92.5, unit: 'кг' },
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 105, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 117.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 135, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 150, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 170, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 192.5, unit: 'кг' },
          { level: 'elite', title: 'Элита России WRPF', shortTitle: 'Элита', requiredValue: 210, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 100,
        label: 'До 100 кг',
        ranks: [
          { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 72.5, unit: 'кг' },
          { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 85, unit: 'кг' },
          { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 97.5, unit: 'кг' },
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 112.5, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 125, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 142.5, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 160, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 182.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 205, unit: 'кг' },
          { level: 'elite', title: 'Элита России WRPF', shortTitle: 'Элита', requiredValue: 225, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 110,
        label: 'До 110 кг',
        ranks: [
          { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 77.5, unit: 'кг' },
          { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 90, unit: 'кг' },
          { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 105, unit: 'кг' },
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 117.5, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 132.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 150, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 170, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 192.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 215, unit: 'кг' },
          { level: 'elite', title: 'Элита России WRPF', shortTitle: 'Элита', requiredValue: 237.5, unit: 'кг' },
        ],
      },
    ],
  },
  {
    id: 'wrpf_squat',
    name: 'Приседания со штангой (WRPF с ДК, без бинтов)',
    category: 'powerlifting',
    federation: 'WRPF',
    unit: 'кг',
    isLowerBetter: false,
    weightCategories: [
      {
        weightLimitKg: 75,
        label: 'До 75 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 127.5, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 145, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 162.5, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 185, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 210, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 235, unit: 'кг' },
          { level: 'elite', title: 'Элита WRPF', shortTitle: 'Элита', requiredValue: 255, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 82.5,
        label: 'До 82.5 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 140, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 160, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 180, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 202.5, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 230, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 255, unit: 'кг' },
          { level: 'elite', title: 'Элита WRPF', shortTitle: 'Элита', requiredValue: 280, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 90,
        label: 'До 90 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 152.5, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 172.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 195, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 217.5, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 247.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 275, unit: 'кг' },
          { level: 'elite', title: 'Элита WRPF', shortTitle: 'Элита', requiredValue: 300, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 100,
        label: 'До 100 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 165, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 187.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 210, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 235, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 265, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 295, unit: 'кг' },
          { level: 'elite', title: 'Элита WRPF', shortTitle: 'Элита', requiredValue: 320, unit: 'кг' },
        ],
      },
    ],
  },
  {
    id: 'wrpf_deadlift',
    name: 'Становая тяга (WRPF с ДК, без экипировки)',
    category: 'powerlifting',
    federation: 'WRPF',
    unit: 'кг',
    isLowerBetter: false,
    weightCategories: [
      {
        weightLimitKg: 75,
        label: 'До 75 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 155, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 177.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 202.5, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 227.5, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 255, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 282.5, unit: 'кг' },
          { level: 'elite', title: 'Элита WRPF', shortTitle: 'Элита', requiredValue: 305, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 82.5,
        label: 'До 82.5 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 170, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 195, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 220, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 247.5, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 277.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 305, unit: 'кг' },
          { level: 'elite', title: 'Элита WRPF', shortTitle: 'Элита', requiredValue: 330, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 90,
        label: 'До 90 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 182.5, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 207.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 235, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 265, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 295, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 325, unit: 'кг' },
          { level: 'elite', title: 'Элита WRPF', shortTitle: 'Элита', requiredValue: 350, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 100,
        label: 'До 100 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 195, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 222.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 250, unit: 'кг' },
          { level: 'cms', title: 'КМС (Кандидат в мастера спорта)', shortTitle: 'КМС', requiredValue: 280, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WRPF)', shortTitle: 'МС', requiredValue: 312.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (Мастер спорта межд. класса)', shortTitle: 'МСМК', requiredValue: 342.5, unit: 'кг' },
          { level: 'elite', title: 'Элита WRPF', shortTitle: 'Элита', requiredValue: 370, unit: 'кг' },
        ],
      },
    ],
  },

  // ==========================================
  // WSF (World Streetlifting Federation, Classic с допинг-контролем)
  // ==========================================
  {
    id: 'wsf_pullups',
    name: 'Подтягивания с доп. весом (WSF Classic с ДК)',
    category: 'streetlifting',
    federation: 'WSF',
    unit: 'кг',
    isLowerBetter: false,
    weightCategories: [
      {
        weightLimitKg: 67.5,
        label: 'До 67.5 кг',
        ranks: [
          { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 10, unit: 'кг' },
          { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 17.5, unit: 'кг' },
          { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 25, unit: 'кг' },
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 32.5, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 42.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 50, unit: 'кг' },
          { level: 'cms', title: 'КМС (WSF)', shortTitle: 'КМС', requiredValue: 60, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WSF)', shortTitle: 'МС', requiredValue: 72.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (WSF International)', shortTitle: 'МСМК', requiredValue: 82.5, unit: 'кг' },
          { level: 'elite', title: 'Элита Стритлифтинга (WSF)', shortTitle: 'Элита', requiredValue: 92.5, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 75,
        label: 'До 75 кг',
        ranks: [
          { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 12.5, unit: 'кг' },
          { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 20, unit: 'кг' },
          { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 27.5, unit: 'кг' },
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 35, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 45, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 55, unit: 'кг' },
          { level: 'cms', title: 'КМС (WSF)', shortTitle: 'КМС', requiredValue: 65, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WSF)', shortTitle: 'МС', requiredValue: 77.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (WSF International)', shortTitle: 'МСМК', requiredValue: 90, unit: 'кг' },
          { level: 'elite', title: 'Элита Стритлифтинга (WSF)', shortTitle: 'Элита', requiredValue: 100, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 82.5,
        label: 'До 82.5 кг',
        ranks: [
          { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 15, unit: 'кг' },
          { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 22.5, unit: 'кг' },
          { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 30, unit: 'кг' },
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 37.5, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 47.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 57.5, unit: 'кг' },
          { level: 'cms', title: 'КМС (WSF)', shortTitle: 'КМС', requiredValue: 70, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WSF)', shortTitle: 'МС', requiredValue: 82.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (WSF International)', shortTitle: 'МСМК', requiredValue: 95, unit: 'кг' },
          { level: 'elite', title: 'Элита Стритлифтинга (WSF)', shortTitle: 'Элита', requiredValue: 105, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 90,
        label: 'До 90 кг',
        ranks: [
          { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 17.5, unit: 'кг' },
          { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 25, unit: 'кг' },
          { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 32.5, unit: 'кг' },
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 40, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 52.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 62.5, unit: 'кг' },
          { level: 'cms', title: 'КМС (WSF)', shortTitle: 'КМС', requiredValue: 75, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WSF)', shortTitle: 'МС', requiredValue: 87.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (WSF International)', shortTitle: 'МСМК', requiredValue: 100, unit: 'кг' },
          { level: 'elite', title: 'Элита Стритлифтинга (WSF)', shortTitle: 'Элита', requiredValue: 112.5, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 100,
        label: 'До 100 кг',
        ranks: [
          { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 20, unit: 'кг' },
          { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 27.5, unit: 'кг' },
          { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 35, unit: 'кг' },
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 45, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 55, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 67.5, unit: 'кг' },
          { level: 'cms', title: 'КМС (WSF)', shortTitle: 'КМС', requiredValue: 80, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WSF)', shortTitle: 'МС', requiredValue: 92.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (WSF International)', shortTitle: 'МСМК', requiredValue: 107.5, unit: 'кг' },
          { level: 'elite', title: 'Элита Стритлифтинга (WSF)', shortTitle: 'Элита', requiredValue: 120, unit: 'кг' },
        ],
      },
    ],
  },
  {
    id: 'wsf_dips',
    name: 'Отжимания на брусьях с весом (WSF Classic с ДК)',
    category: 'streetlifting',
    federation: 'WSF',
    unit: 'кг',
    isLowerBetter: false,
    weightCategories: [
      {
        weightLimitKg: 67.5,
        label: 'До 67.5 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 50, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 62.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 75, unit: 'кг' },
          { level: 'cms', title: 'КМС (WSF)', shortTitle: 'КМС', requiredValue: 90, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WSF)', shortTitle: 'МС', requiredValue: 105, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (WSF International)', shortTitle: 'МСМК', requiredValue: 120, unit: 'кг' },
          { level: 'elite', title: 'Элита (WSF)', shortTitle: 'Элита', requiredValue: 135, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 75,
        label: 'До 75 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 55, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 70, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 82.5, unit: 'кг' },
          { level: 'cms', title: 'КМС (WSF)', shortTitle: 'КМС', requiredValue: 97.5, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WSF)', shortTitle: 'МС', requiredValue: 115, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (WSF International)', shortTitle: 'МСМК', requiredValue: 130, unit: 'кг' },
          { level: 'elite', title: 'Элита (WSF)', shortTitle: 'Элита', requiredValue: 145, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 82.5,
        label: 'До 82.5 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 60, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 75, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 90, unit: 'кг' },
          { level: 'cms', title: 'КМС (WSF)', shortTitle: 'КМС', requiredValue: 105, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WSF)', shortTitle: 'МС', requiredValue: 122.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (WSF International)', shortTitle: 'МСМК', requiredValue: 140, unit: 'кг' },
          { level: 'elite', title: 'Элита (WSF)', shortTitle: 'Элита', requiredValue: 155, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 90,
        label: 'До 90 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 67.5, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 82.5, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 97.5, unit: 'кг' },
          { level: 'cms', title: 'КМС (WSF)', shortTitle: 'КМС', requiredValue: 115, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WSF)', shortTitle: 'МС', requiredValue: 132.5, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (WSF International)', shortTitle: 'МСМК', requiredValue: 150, unit: 'кг' },
          { level: 'elite', title: 'Элита (WSF)', shortTitle: 'Элита', requiredValue: 165, unit: 'кг' },
        ],
      },
      {
        weightLimitKg: 100,
        label: 'До 100 кг',
        ranks: [
          { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 72.5, unit: 'кг' },
          { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 90, unit: 'кг' },
          { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 105, unit: 'кг' },
          { level: 'cms', title: 'КМС (WSF)', shortTitle: 'КМС', requiredValue: 122.5, unit: 'кг' },
          { level: 'ms', title: 'МС (Мастер спорта WSF)', shortTitle: 'МС', requiredValue: 140, unit: 'кг' },
          { level: 'msmk', title: 'МСМК (WSF International)', shortTitle: 'МСМК', requiredValue: 160, unit: 'кг' },
          { level: 'elite', title: 'Элита (WSF)', shortTitle: 'Элита', requiredValue: 177.5, unit: 'кг' },
        ],
      },
    ],
  },

  // ==========================================
  // Общая форма / Street Workout / Фитнес
  // ==========================================
  {
    id: 'bodyweight_pullups',
    name: 'Подтягивания на максимум (общая форма)',
    category: 'fitness',
    federation: 'Общая форма / Фитнес',
    unit: 'раз',
    isLowerBetter: false,
    standardRanks: [
      { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 8, unit: 'раз' },
      { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 12, unit: 'раз' },
      { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 16, unit: 'раз' },
      { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 20, unit: 'раз' },
      { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 24, unit: 'раз' },
      { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 28, unit: 'раз' },
      { level: 'cms', title: 'КМС (стритворкаут, общая форма)', shortTitle: 'КМС', requiredValue: 33, unit: 'раз' },
      { level: 'ms', title: 'МС (общая форма)', shortTitle: 'МС', requiredValue: 38, unit: 'раз' },
      { level: 'msmk', title: 'МСМК (Легенда турника)', shortTitle: 'МСМК', requiredValue: 44, unit: 'раз' },
    ],
  },
  {
    id: 'bodyweight_dips',
    name: 'Отжимания на брусьях на максимум (общая форма)',
    category: 'fitness',
    federation: 'Общая форма / Фитнес',
    unit: 'раз',
    isLowerBetter: false,
    standardRanks: [
      { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 15, unit: 'раз' },
      { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 22, unit: 'раз' },
      { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 30, unit: 'раз' },
      { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 38, unit: 'раз' },
      { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 46, unit: 'раз' },
      { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 55, unit: 'раз' },
      { level: 'cms', title: 'КМС (брусья, общая форма)', shortTitle: 'КМС', requiredValue: 66, unit: 'раз' },
      { level: 'ms', title: 'МС (Мастер брусьев)', shortTitle: 'МС', requiredValue: 78, unit: 'раз' },
      { level: 'msmk', title: 'МСМК (Железный трицепс)', shortTitle: 'МСМК', requiredValue: 90, unit: 'раз' },
    ],
  },

  // ==========================================
  // Легкая атлетика (Минспорт / ЕВСК)
  // ==========================================
  {
    id: 'run_100m',
    name: 'Бег 100 метров (Минспорт / ЕВСК)',
    category: 'athletics',
    federation: 'Минспорт / ЕВСК',
    unit: 'сек',
    isLowerBetter: true,
    standardRanks: [
      { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 15.0, unit: 'сек' },
      { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 14.2, unit: 'сек' },
      { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 13.6, unit: 'сек' },
      { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 13.0, unit: 'сек' },
      { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 12.6, unit: 'сек' },
      { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 12.0, unit: 'сек' },
      { level: 'cms', title: 'КМС (Спринт)', shortTitle: 'КМС', requiredValue: 11.4, unit: 'сек' },
      { level: 'ms', title: 'МС (Мастер спорта РФ)', shortTitle: 'МС', requiredValue: 10.8, unit: 'сек' },
      { level: 'msmk', title: 'МСМК (Международный спринтер)', shortTitle: 'МСМК', requiredValue: 10.4, unit: 'сек' },
    ],
  },
  {
    id: 'run_1000m',
    name: 'Бег 1000 метров (Минспорт / ЕВСК)',
    category: 'athletics',
    federation: 'Минспорт / ЕВСК',
    unit: 'сек',
    isLowerBetter: true,
    standardRanks: [
      { level: '3_junior', title: '3 Юношеский (3:40)', shortTitle: '3 Юн', requiredValue: 220, unit: 'сек', description: '3 минуты 40 секунд' },
      { level: '2_junior', title: '2 Юношеский (3:25)', shortTitle: '2 Юн', requiredValue: 205, unit: 'сек', description: '3 минуты 25 секунд' },
      { level: '1_junior', title: '1 Юношеский (3:12)', shortTitle: '1 Юн', requiredValue: 192, unit: 'сек', description: '3 минуты 12 секунд' },
      { level: '3_adult', title: 'III Взрослый разряд (3:00)', shortTitle: 'III разряд', requiredValue: 180, unit: 'сек', description: '3 минуты 00 секунд' },
      { level: '2_adult', title: 'II Взрослый разряд (2:48)', shortTitle: 'II разряд', requiredValue: 168, unit: 'сек', description: '2 минуты 48 секунд' },
      { level: '1_adult', title: 'I Взрослый разряд (2:38)', shortTitle: 'I разряд', requiredValue: 158, unit: 'сек', description: '2 минуты 38 секунд' },
      { level: 'cms', title: 'КМС (2:27)', shortTitle: 'КМС', requiredValue: 147, unit: 'сек', description: '2 минуты 27 секунд' },
      { level: 'ms', title: 'МС (2:20)', shortTitle: 'МС', requiredValue: 140, unit: 'сек', description: '2 минуты 20 секунд' },
      { level: 'msmk', title: 'МСМК (2:15)', shortTitle: 'МСМК', requiredValue: 135, unit: 'сек', description: '2 минуты 15 секунд' },
    ],
  },

  // ==========================================
  // Плавание (World Aquatics / ЕВСК)
  // ==========================================
  {
    id: 'swim_50m',
    name: 'Плавание 50м вольный стиль (ЕВСК)',
    category: 'swimming',
    federation: 'World Aquatics',
    unit: 'сек',
    isLowerBetter: true,
    standardRanks: [
      { level: '3_junior', title: '3 Юношеский', shortTitle: '3 Юн', requiredValue: 40.0, unit: 'сек' },
      { level: '2_junior', title: '2 Юношеский', shortTitle: '2 Юн', requiredValue: 36.0, unit: 'сек' },
      { level: '1_junior', title: '1 Юношеский', shortTitle: '1 Юн', requiredValue: 33.0, unit: 'сек' },
      { level: '3_adult', title: 'III Взрослый разряд', shortTitle: 'III разряд', requiredValue: 30.0, unit: 'сек' },
      { level: '2_adult', title: 'II Взрослый разряд', shortTitle: 'II разряд', requiredValue: 27.8, unit: 'сек' },
      { level: '1_adult', title: 'I Взрослый разряд', shortTitle: 'I разряд', requiredValue: 25.8, unit: 'сек' },
      { level: 'cms', title: 'КМС (Плавание 50м)', shortTitle: 'КМС', requiredValue: 24.3, unit: 'сек' },
      { level: 'ms', title: 'МС (Мастер спорта)', shortTitle: 'МС', requiredValue: 23.4, unit: 'сек' },
      { level: 'msmk', title: 'МСМК (Спринт кролем)', shortTitle: 'МСМК', requiredValue: 22.4, unit: 'сек' },
    ],
  },

  // ==========================================
  // Шаги / Дневная активность
  // ==========================================
  {
    id: 'daily_steps',
    name: 'Норматив активности (Шаги)',
    category: 'steps',
    federation: 'Общая форма / Фитнес',
    unit: 'шагов',
    isLowerBetter: false,
    standardRanks: [
      { level: '3_junior', title: 'Бронзовый уровень', shortTitle: 'Бронза', requiredValue: 7000, unit: 'шагов', description: 'Базовая активность' },
      { level: '2_junior', title: 'Серебряный уровень', shortTitle: 'Серебро', requiredValue: 10000, unit: 'шагов', description: 'Здоровая норма ВОЗ' },
      { level: '1_junior', title: 'Золотой уровень', shortTitle: 'Золото', requiredValue: 12500, unit: 'шагов', description: 'Отличный активный день' },
      { level: '3_adult', title: 'Платиновый уровень', shortTitle: 'Платина', requiredValue: 15000, unit: 'шагов', description: 'Высокая подвижность' },
      { level: '2_adult', title: 'Алмазный уровень', shortTitle: 'Алмаз', requiredValue: 20000, unit: 'шагов', description: 'Марафонский уровень' },
      { level: 'cms', title: 'Чемпион ходьбы (25K)', shortTitle: '25K', requiredValue: 25000, unit: 'шагов', description: 'Сверхнагрузка' },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Метаданные источников и алиасы сопоставления упражнений             */
/* ------------------------------------------------------------------ */

const APP_EDITION = 'встроенная редакция GetFit; сверяйте с актуальной таблицей федерации';

const SOURCE_WRPF_RAW = {
  title: 'WRPF · нормативы с допинг-контролем, без экипировки',
  edition: APP_EDITION,
  note: 'Таблица без разбивки по полу и возрасту; женские и юношеские нормативы уточняйте по официальной таблице.',
  verified: false,
};

const SOURCE_WSF_CLASSIC = {
  title: 'WSF · Classic, с допинг-контролем',
  edition: APP_EDITION,
  note: 'Таблица Classic для базовых весовых категорий; точные значения для своего пола и возраста сверяйте с WSF.',
  verified: false,
};

const SOURCE_FITNESS = {
  title: 'Общая форма / фитнес · ориентиры GetFit',
  edition: APP_EDITION,
  note: 'Это ориентиры общей формы, а не официальные разрядные нормативы федерации.',
  verified: false,
};

const SOURCE_EVSK = {
  title: 'Минспорт / ЕВСК · ориентиры',
  edition: APP_EDITION,
  note: 'Встроенная таблица ориентиров; официальные нормативы ЕВСК зависят от вида, пола, возраста и требуют сверки.',
  verified: false,
};

function sourceFromLegacy(movement: SportMovement): SportMovement['source'] {
  if (movement.federation === 'WRPF') return SOURCE_WRPF_RAW;
  if (movement.federation === 'WSF') return SOURCE_WSF_CLASSIC;
  if (movement.federation === 'Минспорт / ЕВСК' || movement.federation === 'World Aquatics') {
    return movement.category === 'swimming'
      ? {
          title: 'World Aquatics / ЕВСК · плавание, ориентиры',
          edition: APP_EDITION,
          note: 'Встроенная таблица ориентиров для 50 м вольным стилем; отдельно уточняйте бассейн 25/50 м и свой пол/возраст.',
          verified: false,
        }
      : SOURCE_EVSK;
  }
  return SOURCE_FITNESS;
}

const LEGACY_META: Record<string, Partial<SportMovement>> = {
  wrpf_bench_press: {
    valueKind: 'weight',
    resultLabel: '1ПМ',
    aliases: ['жим лежа', 'жим штанги лежа', 'жим лёжа', 'bench press'],
    excludeAliases: ['смит', 'гантел', 'блок', 'тренажер', 'наклон', 'узкий хват', 'стоя'],
  },
  wrpf_squat: {
    valueKind: 'weight',
    resultLabel: '1ПМ',
    aliases: ['присед', 'приседания', 'приседания со штангой', 'приседания со штангой на плечах', 'squat'],
    excludeAliases: ['гантел', 'смит', 'болгарский', 'выпад', 'пистолетик', 'фронтальный'],
  },
  wrpf_deadlift: {
    valueKind: 'weight',
    resultLabel: '1ПМ',
    aliases: ['становая', 'становая тяга', 'румынская тяга', 'deadlift', 'сумо', 'классическая тяга'],
    excludeAliases: ['тяга верхнего блока', 'тяга блока', 'тяга гантели', 'тяга в наклоне', 'шраги'],
  },
  wsf_pullups: {
    valueKind: 'weight',
    resultLabel: 'доп. вес',
    aliases: ['подтягивания с весом', 'подтягивания с доп весом', 'подтягивания с дополнительным весом', 'подтягивания'],
    excludeAliases: ['австралийские', 'резина', 'тренажер', 'гравитрон', 'негативы'],
  },
  wsf_dips: {
    valueKind: 'weight',
    resultLabel: 'доп. вес',
    aliases: ['отжимания на брусьях', 'брусья с весом', 'брусья', 'дожимы на брусьях'],
    excludeAliases: ['гравитрон', 'резина', 'тренажер', 'обратные отжимания'],
  },
  bodyweight_pullups: {
    valueKind: 'reps',
    resultLabel: 'повторения',
    aliases: ['подтягивания', 'подтягивания на максимум', 'подтягивания без веса'],
    excludeAliases: ['с весом', 'с доп весом', 'гравитрон', 'австралийские', 'резина'],
  },
  bodyweight_dips: {
    valueKind: 'reps',
    resultLabel: 'повторения',
    aliases: ['отжимания на брусьях', 'отжимания на брусьях без веса', 'брусья'],
    excludeAliases: ['с весом', 'с доп весом', 'гравитрон', 'резина', 'обратные'],
  },
  run_100m: {
    valueKind: 'time',
    resultLabel: 'время',
    aliases: ['бег 100', 'бег 100м', 'бег 100 м', 'бег 100 метров', '100 м', '100м', 'стометровка', 'run 100'],
    performance: { activity: 'running', distanceM: 100 },
  },
  run_1000m: {
    valueKind: 'time',
    resultLabel: 'время',
    aliases: ['бег 1000', 'бег 1000м', 'бег 1000 м', 'бег 1000 метров', 'бег 1 км', '1000 м', '1000м', '1 км', 'километр', 'run 1000'],
    performance: { activity: 'running', distanceM: 1000 },
  },
  swim_50m: {
    valueKind: 'time',
    resultLabel: 'время',
    aliases: ['плавание 50', 'плавание 50м', 'плавание 50 м', '50 м вольн', '50м вольн', '50 вольн', 'swim 50'],
    performance: { activity: 'swimming', distanceM: 50, style: 'freestyle' },
  },
  daily_steps: {
    valueKind: 'steps',
    resultLabel: 'шагов',
  },
};

/* ------------------------------------------------------------------ */
/* Дополнительные версии дисциплин                                     */
/* ------------------------------------------------------------------ */

const MISSING_TABLE_NOTE =
  'Официальная таблица нормативов не загружена в приложение. Пришлите скриншот или ссылку на таблицу федерации — значения добавим без догадок.';

const WEIGHT_LIMITS = [67.5, 75, 82.5, 90, 100, 110, 125, 140];

function placeholderWeightGroups(equipment?: string, gender?: RankGender): SportRankGroup[] {
  return WEIGHT_LIMITS.map((limit) => ({
    id: `${equipment || 'raw'}_${String(limit).replace('.', '_')}`,
    label: `До ${limit} кг`,
    gender: gender || 'any',
    weightLimitKg: limit,
    equipment,
    note: MISSING_TABLE_NOTE,
    ranks: [],
  }));
}

function placeholderGroups(labels: Array<{ id: string; label: string; extra?: Partial<SportRankGroup> }>): SportRankGroup[] {
  return labels.map((item) => ({
    id: item.id,
    label: item.label,
    gender: 'any',
    ...item.extra,
    note: MISSING_TABLE_NOTE,
    ranks: [],
  }));
}

function missingMovement(
  base: Omit<SportMovement, 'groups' | 'source' | 'note'> & {
    groups: SportRankGroup[];
    source?: SportMovement['source'];
    note?: string;
  },
): SportMovement {
  return {
    ...base,
    source: {
      title: base.source?.title || `${base.federation || 'Федерация'} · таблица не загружена`,
      edition: base.source?.edition || APP_EDITION,
      note: base.source?.note || MISSING_TABLE_NOTE,
      verified: false,
    },
    note: base.note || MISSING_TABLE_NOTE,
    groups: base.groups.map((group) => ({ ...group, note: group.note || MISSING_TABLE_NOTE, ranks: group.ranks || [] })),
  };
}

function extraAliasesForMissing(id: string): string[] {
  const swimStyle: Record<string, string> = {
    freestyle: 'вольн',
    backstroke: 'на спине',
    breaststroke: 'брасс',
    butterfly: 'баттерфляй',
  };
  const swim = id.match(/^swim_(\d+)m_(\w+)$/);
  if (swim) {
    const dist = swim[1];
    const rawStyle = swim[2];
    const style = swimStyle[rawStyle] || rawStyle;
    const aliases = [`плавание ${dist}`, `${dist} м ${style}`, `${dist}м ${style}`, `${dist} ${style}`];
    if (rawStyle === 'butterfly') aliases.push('баттерфляй', 'дельфин');
    return aliases;
  }
  const run = id.match(/^run_(\d+)m$/);
  if (run) {
    const dist = run[1];
    const aliases = [`бег ${dist}`, `${dist} м`, `${dist}м`, `${dist} метров`];
    if (dist === '400') aliases.push('400 метров', 'круг стадиона');
    if (dist === '1500') aliases.push('1,5 км', 'полтора километра');
    return aliases;
  }
  return [];
}

const EXTRA_MOVEMENTS: SportMovement[] = [
  // WRPF: однослойная экипировка (с допинг-контролем) — таблицы ждём от пользователя.
  missingMovement({
    id: 'wrpf_bench_press_single_ply',
    name: 'Жим штанги лежа (WRPF с ДК, однослойная экипировка)',
    category: 'powerlifting',
    federation: 'WRPF',
    unit: 'кг',
    valueKind: 'weight',
    resultLabel: '1ПМ',
    groups: placeholderWeightGroups('single-ply'),
    aliases: ['жим лежа в экипировке', 'жим в однослойной экипировке', 'жим лежа single ply'],
    excludeAliases: ['смит', 'гантел', 'блок', 'тренажер', 'наклон'],
    source: { title: 'WRPF · однослойная экипировка, с допинг-контролем', edition: APP_EDITION, verified: false },
  }),
  missingMovement({
    id: 'wrpf_squat_single_ply',
    name: 'Приседания со штангой (WRPF с ДК, однослойная экипировка)',
    category: 'powerlifting',
    federation: 'WRPF',
    unit: 'кг',
    valueKind: 'weight',
    resultLabel: '1ПМ',
    groups: placeholderWeightGroups('single-ply'),
    aliases: ['присед в экипировке', 'приседания в однослойной экипировке'],
    excludeAliases: ['гантел', 'смит', 'болгарский', 'выпад', 'пистолетик'],
    source: { title: 'WRPF · однослойная экипировка, с допинг-контролем', edition: APP_EDITION, verified: false },
  }),
  missingMovement({
    id: 'wrpf_deadlift_single_ply',
    name: 'Становая тяга (WRPF с ДК, однослойная экипировка)',
    category: 'powerlifting',
    federation: 'WRPF',
    unit: 'кг',
    valueKind: 'weight',
    resultLabel: '1ПМ',
    groups: placeholderWeightGroups('single-ply'),
    aliases: ['становая в экипировке', 'тяга в однослойной экипировке'],
    excludeAliases: ['тяга верхнего блока', 'тяга блока', 'тяга гантели', 'тяга в наклоне', 'шраги'],
    source: { title: 'WRPF · однослойная экипировка, с допинг-контролем', edition: APP_EDITION, verified: false },
  }),

  // WSF: многоповторные версии с фиксированным дополнительным весом.
  ...[10, 15, 20, 25, 30].flatMap((added): SportMovement[] => [
    missingMovement({
      id: `wsf_pullups_multirep_${added}`,
      name: `Подтягивания с доп. весом +${added} кг на максимум повторений (WSF Multirep с ДК)`,
      category: 'streetlifting',
      federation: 'WSF',
      unit: 'раз',
      valueKind: 'reps',
      resultLabel: 'повторения',
      addedWeightKg: added,
      usesBodyWeight: true,
      groups: placeholderGroups([{ id: 'standard', label: 'Многоповторный зачёт' }]),
      aliases: ['подтягивания с весом', 'подтягивания с доп весом', 'подтягивания'],
      excludeAliases: ['австралийские', 'резина', 'тренажер', 'гравитрон', 'негативы'],
      source: {
        title: `WSF · Multirep, подтягивания +${added} кг, с допинг-контролем`,
        edition: APP_EDITION,
        verified: false,
      },
    }),
    missingMovement({
      id: `wsf_dips_multirep_${added}`,
      name: `Отжимания на брусьях с весом +${added} кг на максимум повторений (WSF Multirep с ДК)`,
      category: 'streetlifting',
      federation: 'WSF',
      unit: 'раз',
      valueKind: 'reps',
      resultLabel: 'повторения',
      addedWeightKg: added,
      usesBodyWeight: true,
      groups: placeholderGroups([{ id: 'standard', label: 'Многоповторный зачёт' }]),
      aliases: ['отжимания на брусьях', 'брусья с весом', 'брусья'],
      excludeAliases: ['гравитрон', 'резина', 'тренажер', 'обратные отжимания'],
      source: {
        title: `WSF · Multirep, брусья +${added} кг, с допинг-контролем`,
        edition: APP_EDITION,
        verified: false,
      },
    }),
  ]),

  // Силовое многоборье: несколько вариантов жимов, присед, тяга, жим стоя, подъём на бицепс.
  missingMovement({
    id: 'strongman_bench',
    name: 'Жим штанги лежа (силовое многоборье)',
    category: 'strongman',
    federation: 'ФСМ',
    unit: 'кг',
    valueKind: 'weight',
    resultLabel: '1ПМ',
    groups: placeholderWeightGroups(),
    aliases: ['жим лежа', 'жим штанги лежа', 'жим лёжа'],
    excludeAliases: ['смит', 'гантел', 'блок', 'тренажер', 'наклон', 'стоя'],
    source: { title: 'Силовое многоборье · жим лежа', edition: APP_EDITION, verified: false },
  }),
  missingMovement({
    id: 'strongman_bench_pause',
    name: 'Жим штанги лежа с паузой (силовое многоборье)',
    category: 'strongman',
    federation: 'ФСМ',
    unit: 'кг',
    valueKind: 'weight',
    resultLabel: '1ПМ',
    groups: placeholderWeightGroups(),
    aliases: ['жим лежа с паузой', 'жим с паузой', 'жим лежа пауза'],
    excludeAliases: ['смит', 'гантел', 'блок', 'тренажер', 'наклон'],
    source: { title: 'Силовое многоборье · жим лежа с паузой', edition: APP_EDITION, verified: false },
  }),
  missingMovement({
    id: 'strongman_bench_multirep',
    name: 'Жим штанги лежа многоповторный (силовое многоборье)',
    category: 'strongman',
    federation: 'ФСМ',
    unit: 'раз',
    valueKind: 'reps',
    resultLabel: 'повторения',
    groups: placeholderGroups([
      { id: 'w50', label: 'Штанга 50 кг', extra: { implementWeightKg: 50 } },
      { id: 'w75', label: 'Штанга 75 кг', extra: { implementWeightKg: 75 } },
      { id: 'w100', label: 'Штанга 100 кг', extra: { implementWeightKg: 100 } },
      { id: 'w35', label: 'Штанга 35 кг', extra: { implementWeightKg: 35 } },
      { id: 'w45', label: 'Штанга 45 кг', extra: { implementWeightKg: 45 } },
      { id: 'w55', label: 'Штанга 55 кг', extra: { implementWeightKg: 55 } },
    ]),
    aliases: ['жим лежа многоповторный', 'русский жим', 'жим на повторения', 'жим лежа'],
    excludeAliases: ['смит', 'гантел', 'блок', 'тренажер', 'стоя'],
    source: { title: 'Силовое многоборье · многоповторный жим лежа / русский жим', edition: APP_EDITION, verified: false },
  }),
  missingMovement({
    id: 'strongman_press_standing',
    name: 'Жим штанги стоя (силовое многоборье)',
    category: 'strongman',
    federation: 'ФСМ',
    unit: 'кг',
    valueKind: 'weight',
    resultLabel: '1ПМ',
    groups: placeholderWeightGroups(),
    aliases: ['жим стоя', 'жим штанги стоя', 'армейский жим', 'жим над головой'],
    excludeAliases: ['сидя', 'гантел', 'смит', 'блок', 'тренажер', 'толчок', 'швунг'],
    source: { title: 'Силовое многоборье · жим стоя', edition: APP_EDITION, verified: false },
  }),
  missingMovement({
    id: 'strongman_squat',
    name: 'Приседания со штангой (силовое многоборье)',
    category: 'strongman',
    federation: 'ФСМ',
    unit: 'кг',
    valueKind: 'weight',
    resultLabel: '1ПМ',
    groups: placeholderWeightGroups(),
    aliases: ['присед', 'приседания', 'приседания со штангой'],
    excludeAliases: ['гантел', 'смит', 'болгарский', 'выпад', 'пистолетик'],
    source: { title: 'Силовое многоборье · приседания', edition: APP_EDITION, verified: false },
  }),
  missingMovement({
    id: 'strongman_deadlift',
    name: 'Становая тяга (силовое многоборье)',
    category: 'strongman',
    federation: 'ФСМ',
    unit: 'кг',
    valueKind: 'weight',
    resultLabel: '1ПМ',
    groups: placeholderWeightGroups(),
    aliases: ['становая', 'становая тяга', 'тяга'],
    excludeAliases: ['тяга верхнего блока', 'тяга блока', 'тяга гантели', 'тяга в наклоне', 'шраги'],
    source: { title: 'Силовое многоборье · становая тяга', edition: APP_EDITION, verified: false },
  }),
  missingMovement({
    id: 'strongman_biceps_curl_classic',
    name: 'Подъём штанги на бицепс классический (силовое многоборье)',
    category: 'strongman',
    federation: 'ФСМ',
    unit: 'кг',
    valueKind: 'weight',
    resultLabel: '1ПМ',
    groups: placeholderWeightGroups(),
    aliases: ['подъем на бицепс', 'подъём штанги на бицепс', 'подъем штанги на бицепс стоя', 'строгий подъем на бицепс', 'классический подъем на бицепс'],
    excludeAliases: ['гантел', 'блок', 'тренажер', 'молоток', 'скамья Скотта', 'сидя', 'экстремальный'],
    source: { title: 'Силовое многоборье · классический подъём на бицепс', edition: APP_EDITION, verified: false },
  }),
  missingMovement({
    id: 'strongman_biceps_curl_extreme',
    name: 'Подъём штанги на бицепс экстремальный (силовое многоборье)',
    category: 'strongman',
    federation: 'ФСМ',
    unit: 'кг',
    valueKind: 'weight',
    resultLabel: '1ПМ',
    groups: placeholderWeightGroups(),
    aliases: ['экстремальный подъем на бицепс', 'экстремальный подъём на бицепс', 'подъем на бицепс экстремальный', 'extreme curl'],
    excludeAliases: ['гантел', 'блок', 'тренажер', 'молоток', 'классический'],
    source: { title: 'Силовое многоборье · экстремальный подъём на бицепс', edition: APP_EDITION, verified: false },
  }),
  missingMovement({
    id: 'strongman_biceps_curl_multirep',
    name: 'Подъём штанги на бицепс многоповторный (силовое многоборье)',
    category: 'strongman',
    federation: 'ФСМ',
    unit: 'раз',
    valueKind: 'reps',
    resultLabel: 'повторения',
    groups: placeholderGroups([
      { id: 'w20', label: 'Штанга 20 кг', extra: { implementWeightKg: 20 } },
      { id: 'w30', label: 'Штанга 30 кг', extra: { implementWeightKg: 30 } },
      { id: 'w40', label: 'Штанга 40 кг', extra: { implementWeightKg: 40 } },
    ]),
    aliases: ['подъем на бицепс многоповторный', 'подъём штанги на бицепс на повторения', 'подъем на бицепс'],
    excludeAliases: ['гантел', 'блок', 'тренажер', 'молоток', 'экстремальный'],
    source: { title: 'Силовое многоборье · многоповторный подъём на бицепс', edition: APP_EDITION, verified: false },
  }),

  // ФПР / ЕВСК: пауэрлифтинг (сырые и однослойная экипировка).
  ...(['fpr_bench_press', 'fpr_squat', 'fpr_deadlift'] as const).flatMap((id): SportMovement[] => {
    const kind: 'bench' | 'squat' | 'deadlift' =
      id === 'fpr_bench_press' ? 'bench' : id === 'fpr_squat' ? 'squat' : 'deadlift';
    const label = kind === 'bench' ? 'Жим штанги лежа' : kind === 'squat' ? 'Приседания со штангой' : 'Становая тяга';
    const aliases =
      kind === 'bench'
        ? ['жим лежа', 'жим штанги лежа', 'жим лёжа']
        : kind === 'squat'
          ? ['присед', 'приседания', 'приседания со штангой']
          : ['становая', 'становая тяга', 'тяга'];
    const excludeAliases =
      kind === 'bench'
        ? ['смит', 'гантел', 'блок', 'тренажер', 'наклон', 'стоя']
        : kind === 'squat'
          ? ['гантел', 'смит', 'болгарский', 'выпад', 'пистолетик']
          : ['тяга верхнего блока', 'тяга блока', 'тяга гантели', 'тяга в наклоне', 'шраги'];
    return [
      missingMovement({
        id,
        name: `${label} (ФПР / ЕВСК, без экипировки)`,
        category: 'powerlifting',
        federation: 'ФПР / ЕВСК',
        unit: 'кг',
        valueKind: 'weight',
        resultLabel: '1ПМ',
        groups: placeholderWeightGroups(),
        aliases,
        excludeAliases,
        source: { title: 'ФПР / ЕВСК · пауэрлифтинг, без экипировки', edition: APP_EDITION, verified: false },
      }),
      missingMovement({
        id: `${id}_equipped`,
        name: `${label} (ФПР / ЕВСК, однослойная экипировка)`,
        category: 'powerlifting',
        federation: 'ФПР / ЕВСК',
        unit: 'кг',
        valueKind: 'weight',
        resultLabel: '1ПМ',
        groups: placeholderWeightGroups('single-ply'),
        aliases,
        excludeAliases,
        source: { title: 'ФПР / ЕВСК · пауэрлифтинг, однослойная экипировка', edition: APP_EDITION, verified: false },
      }),
    ];
  }),
  missingMovement({
    id: 'fpr_total',
    name: 'Сумма троеборья (ФПР / ЕВСК, без экипировки)',
    category: 'powerlifting',
    federation: 'ФПР / ЕВСК',
    unit: 'кг',
    valueKind: 'weight',
    resultLabel: 'сумма',
    groups: placeholderWeightGroups(),
    aliases: ['сумма троеборья', 'троеборье'],
    source: { title: 'ФПР / ЕВСК · сумма троеборья', edition: APP_EDITION, verified: false },
  }),

  // Лёгкая атлетика: базовые дистанции (ориентиры + связь с кардио).
  ...([
    { id: 'run_60m', dist: 60, name: 'Бег 60 метров', label: 'время' },
    { id: 'run_400m', dist: 400, name: 'Бег 400 метров', label: 'время' },
    { id: 'run_1500m', dist: 1500, name: 'Бег 1500 метров', label: 'время' },
  ] as const).map((item) =>
    missingMovement({
      id: item.id,
      name: `${item.name} (Минспорт / ЕВСК)`,
      category: 'athletics',
      federation: 'Минспорт / ЕВСК',
      unit: 'сек',
      isLowerBetter: true,
      valueKind: 'time',
      resultLabel: item.label,
      groups: placeholderGroups([{ id: 'standard', label: 'Общие нормативы' }]),
      aliases: extraAliasesForMissing(item.id),
      performance: { activity: 'running', distanceM: item.dist },
      source: { title: `Минспорт / ЕВСК · ${item.name.toLowerCase()}`, edition: APP_EDITION, verified: false },
    }),
  ),

  // Плавание: бассейн 25/50 м, разные стили (таблицы ждём от пользователя).
  ...([
    { id: 'swim_100m_freestyle', dist: 100, style: 'freestyle', styleLabel: 'вольный стиль' },
    { id: 'swim_200m_freestyle', dist: 200, style: 'freestyle', styleLabel: 'вольный стиль' },
    { id: 'swim_50m_backstroke', dist: 50, style: 'backstroke', styleLabel: 'на спине' },
    { id: 'swim_50m_breaststroke', dist: 50, style: 'breaststroke', styleLabel: 'брасс' },
    { id: 'swim_50m_butterfly', dist: 50, style: 'butterfly', styleLabel: 'баттерфляй' },
    { id: 'swim_100m_breaststroke', dist: 100, style: 'breaststroke', styleLabel: 'брасс' },
  ] as const).map((item) =>
    missingMovement({
      id: item.id,
      name: `Плавание ${item.dist} м ${item.styleLabel} (ЕВСК / World Aquatics)`,
      category: 'swimming',
      federation: 'World Aquatics',
      unit: 'сек',
      isLowerBetter: true,
      valueKind: 'time',
      resultLabel: 'время',
      groups: placeholderGroups([
        { id: 'pool50', label: 'Бассейн 50 м', extra: { poolM: 50 } },
        { id: 'pool25', label: 'Бассейн 25 м', extra: { poolM: 25 } },
      ]),
      aliases: extraAliasesForMissing(item.id),
      performance: { activity: 'swimming', distanceM: item.dist, style: item.style },
      source: {
        title: `ЕВСК / World Aquatics · плавание ${item.dist} м ${item.styleLabel}`,
        edition: APP_EDITION,
        verified: false,
      },
    }),
  ),

  // ГТО: официальные ступени зависят от возраста и пола.
  missingMovement({
    id: 'gto_stage',
    name: 'ГТО · ступень комплекса',
    category: 'gto',
    federation: 'Общая форма / Фитнес',
    unit: 'баллов',
    valueKind: 'reps',
    resultLabel: 'норматив',
    groups: placeholderGroups([
      { id: 'stage_1', label: 'I ступень' },
      { id: 'stage_2', label: 'II ступень' },
      { id: 'stage_3', label: 'III ступень' },
      { id: 'stage_4', label: 'IV ступень' },
      { id: 'stage_5', label: 'V ступень' },
      { id: 'stage_6', label: 'VI ступень' },
    ]),
    source: { title: 'ГТО · официальные таблицы по ступеням', edition: APP_EDITION, verified: false },
  }),
];

function enrichBaseMovement(movement: SportMovement): SportMovement {
  const meta = LEGACY_META[movement.id] || {};
  const source = movement.source || sourceFromLegacy(movement);
  let groups = movement.groups;
  if (!groups && movement.weightCategories && movement.weightCategories.length > 0) {
    const equipment =
      movement.id === 'wrpf_bench_press' || movement.id === 'wrpf_squat' || movement.id === 'wrpf_deadlift'
        ? 'raw'
        : undefined;
    groups = movement.weightCategories.map((category) => ({
      id: `${movement.id}_${String(category.weightLimitKg).replace('.', '_')}`,
      label: category.label,
      gender: 'any' as RankGender,
      weightLimitKg: category.weightLimitKg,
      equipment,
      note: source?.note,
      ranks: category.ranks,
    }));
  } else if (!groups && movement.standardRanks && movement.standardRanks.length > 0) {
    groups = [
      {
        id: `${movement.id}_standard`,
        label: 'Общие нормативы',
        gender: 'any',
        note: source?.note,
        ranks: movement.standardRanks,
      },
    ];
  }
  return {
    ...movement,
    ...meta,
    source,
    groups,
  };
}

export const SPORT_MOVEMENTS: SportMovement[] = [
  ...BASE_MOVEMENTS.map(enrichBaseMovement),
  ...EXTRA_MOVEMENTS,
];

export interface RankLookupOptions {
  gender?: RankGender | string;
  age?: number;
  weightKg?: number;
  equipment?: string;
  poolM?: 25 | 50;
  addedWeightKg?: number;
  implementWeightKg?: number;
  groupId?: string;
}

function normalizeGender(value?: RankGender | string): RankGender | undefined {
  if (!value) return undefined;
  const normalized = String(value).toLowerCase();
  if (normalized === 'male' || normalized === 'm' || normalized === 'м' || normalized === 'мужской' || normalized === 'муж') {
    return 'male';
  }
  if (normalized === 'female' || normalized === 'f' || normalized === 'ж' || normalized === 'женский' || normalized === 'жен') {
    return 'female';
  }
  return undefined;
}

/** Все группы нормативов движения (включая совместимость со старым форматом). */
export function getMovementGroups(movement: SportMovement): SportRankGroup[] {
  if (movement.groups && movement.groups.length > 0) return movement.groups;
  if (movement.weightCategories && movement.weightCategories.length > 0) {
    return movement.weightCategories.map((category) => ({
      id: `${movement.id}_${String(category.weightLimitKg).replace('.', '_')}`,
      label: category.label,
      gender: 'any',
      weightLimitKg: category.weightLimitKg,
      ranks: category.ranks,
    }));
  }
  if (movement.standardRanks && movement.standardRanks.length > 0) {
    return [{ id: `${movement.id}_standard`, label: 'Общие нормативы', gender: 'any', ranks: movement.standardRanks }];
  }
  return movement.groups || [];
}

export function selectRankGroup(
  movement: SportMovement,
  options: RankLookupOptions = {},
): { group: SportRankGroup | null; groupLabel?: string; note?: string } {
  const allGroups = getMovementGroups(movement);
  if (allGroups.length === 0) {
    return { group: null, note: movement.note || movement.source?.note };
  }

  let candidates = allGroups;
  if (options.groupId) {
    const exact = candidates.find((group) => group.id === options.groupId);
    if (exact) return { group: exact, groupLabel: exact.label, note: exact.note };
  }

  if (options.addedWeightKg !== undefined) {
    const matching = candidates.filter((group) => group.addedWeightKg === options.addedWeightKg);
    if (matching.length > 0) candidates = matching;
  }
  if (options.implementWeightKg !== undefined) {
    const matching = candidates.filter((group) => group.implementWeightKg === options.implementWeightKg);
    if (matching.length > 0) candidates = matching;
  }

  if (options.poolM !== undefined) {
    const matching = candidates.filter((group) => group.poolM === undefined || group.poolM === options.poolM);
    const withPool = matching.filter((group) => group.poolM === options.poolM);
    candidates = withPool.length > 0 ? withPool : matching.length > 0 ? matching : candidates;
  }

  if (options.equipment) {
    const matching = candidates.filter((group) => !group.equipment || group.equipment === options.equipment);
    if (matching.length > 0) candidates = matching;
  }

  const userGender = normalizeGender(options.gender);
  if (userGender) {
    const matching = candidates.filter(
      (group) => !group.gender || group.gender === 'any' || group.gender === userGender,
    );
    if (matching.length > 0) candidates = matching;
  }

  if (typeof options.age === 'number' && options.age > 0) {
    const matching = candidates.filter(
      (group) =>
        (group.ageMin === undefined || options.age! >= group.ageMin) &&
        (group.ageMax === undefined || options.age! <= group.ageMax),
    );
    if (matching.length > 0) candidates = matching;
  }

  const weighted = candidates.filter((group) => typeof group.weightLimitKg === 'number');
  let selected: SportRankGroup | undefined;
  if (weighted.length > 0) {
    const sorted = weighted.slice().sort((a, b) => (a.weightLimitKg || 0) - (b.weightLimitKg || 0));
    const weight = Number(options.weightKg) || 0;
    if (weight > 0) {
      selected = sorted.find((group) => weight <= (group.weightLimitKg || Infinity)) || sorted[sorted.length - 1];
    } else {
      selected = sorted[0];
    }
  } else {
    selected = candidates[0];
  }

  if (!selected) {
    return { group: null, note: movement.note || movement.source?.note };
  }
  return {
    group: selected,
    groupLabel: selected.label,
    note: selected.note || movement.note || movement.source?.note,
  };
}

export interface RankComparisonResult {
  movement: SportMovement;
  userResult: number;
  weightCategoryLabel?: string;
  groupId?: string;
  groupLabel?: string;
  source?: SportMovement['source'];
  available: boolean;
  missingReason?: string;
  currentRank: SportRankCriteria | null;
  nextRank: SportRankCriteria | null;
  remainingToNext: number;
  percentToNext: number;
  allRanks: {
    criteria: SportRankCriteria;
    status: 'achieved' | 'current' | 'next' | 'locked';
  }[];
}

export function compareResultWithRanks(
  movementId: string,
  userWeightKg: number,
  userResult: number,
  options: RankLookupOptions = {},
): RankComparisonResult | null {
  const movement = SPORT_MOVEMENTS.find((item) => item.id === movementId);
  if (!movement) return null;

  const lookup = selectRankGroup(movement, {
    ...options,
    weightKg: options.weightKg ?? userWeightKg,
  });
  const group = lookup.group;
  const isLowerBetter = Boolean(movement.isLowerBetter || movement.valueKind === 'time');

  const ranksList = (group?.ranks || [])
    .slice()
    .sort((a, b) => (isLowerBetter ? b.requiredValue - a.requiredValue : a.requiredValue - b.requiredValue));

  if (ranksList.length === 0) {
    return {
      movement,
      userResult,
      weightCategoryLabel: group?.weightLimitKg ? lookup.groupLabel : undefined,
      groupId: group?.id,
      groupLabel: lookup.groupLabel,
      source: movement.source,
      available: false,
      missingReason: lookup.note || movement.note || movement.source?.note || MISSING_TABLE_NOTE,
      currentRank: null,
      nextRank: null,
      remainingToNext: 0,
      percentToNext: 0,
      allRanks: [],
    };
  }

  let currentRank: SportRankCriteria | null = null;
  let nextRank: SportRankCriteria | null = null;

  if (!isLowerBetter) {
    for (const rank of ranksList) {
      if (userResult >= rank.requiredValue) {
        currentRank = rank;
      } else {
        nextRank = rank;
        break;
      }
    }
  } else {
    for (const rank of ranksList) {
      if (userResult <= rank.requiredValue) {
        currentRank = rank;
      } else {
        nextRank = rank;
        break;
      }
    }
  }

  let remainingToNext = 0;
  let percentToNext = 100;

  if (nextRank) {
    if (!isLowerBetter) {
      remainingToNext = Math.round((nextRank.requiredValue - userResult) * 10) / 10;
      const prevVal = currentRank ? currentRank.requiredValue : 0;
      const range = nextRank.requiredValue - prevVal;
      const earned = userResult - prevVal;
      percentToNext = range > 0 ? Math.min(100, Math.max(0, Math.round((earned / range) * 100))) : 0;
    } else {
      remainingToNext = Math.round((userResult - nextRank.requiredValue) * 10) / 10;
      const prevVal = currentRank ? currentRank.requiredValue : ranksList[0].requiredValue * 1.25;
      const range = prevVal - nextRank.requiredValue;
      const earned = prevVal - userResult;
      percentToNext = range > 0 ? Math.min(100, Math.max(0, Math.round((earned / range) * 100))) : 0;
    }
  }

  const allRanksWithStatus = ranksList.map((rank) => {
    let status: 'achieved' | 'current' | 'next' | 'locked' = 'locked';
    if (currentRank && rank.level === currentRank.level) {
      status = 'current';
    } else if (nextRank && rank.level === nextRank.level) {
      status = 'next';
    } else if (
      (!isLowerBetter && userResult >= rank.requiredValue) ||
      (isLowerBetter && userResult <= rank.requiredValue)
    ) {
      status = 'achieved';
    }
    return { criteria: rank, status };
  });

  return {
    movement,
    userResult,
    weightCategoryLabel: group?.weightLimitKg ? lookup.groupLabel : undefined,
    groupId: group?.id,
    groupLabel: lookup.groupLabel,
    source: movement.source,
    available: true,
    currentRank,
    nextRank,
    remainingToNext: Math.max(0, remainingToNext),
    percentToNext,
    allRanks: allRanksWithStatus,
  };
}

/** Сводка каталога: какие версии дисциплин есть и где не хватает таблиц. */
export function rankCatalogSummary(): {
  movements: number;
  withStandards: number;
  missingTables: string[];
} {
  const missingTables = SPORT_MOVEMENTS.filter(
    (movement) => getMovementGroups(movement).every((group) => (group.ranks || []).length === 0),
  ).map((movement) => movement.id);
  return {
    movements: SPORT_MOVEMENTS.length,
    withStandards: SPORT_MOVEMENTS.length - missingTables.length,
    missingTables,
  };
}

/** Найти движение по id или названию (для парсера свободного текста). */
export function findMovementByText(text: string): SportMovement | null {
  const normalized = String(text || '').toLowerCase().replace(/ё/g, 'е');
  if (!normalized) return null;
  let best: { movement: SportMovement; score: number } | null = null;
  for (const movement of SPORT_MOVEMENTS) {
    const exclude = movement.excludeAliases || [];
    if (exclude.some((alias) => normalized.includes(alias.toLowerCase().replace(/ё/g, 'е')))) continue;
    const aliases = [movement.name, ...(movement.aliases || [])];
    for (const alias of aliases) {
      const needle = alias.toLowerCase().replace(/ё/g, 'е');
      if (!needle || !normalized.includes(needle)) continue;
      const score = needle.length + (movement.federation ? 1 : 0);
      if (!best || score > best.score) best = { movement, score };
    }
  }
  return best?.movement || null;
}

/** Человеческие названия вкладок дисциплин в «Нормативах». */
export const RANK_CATEGORY_LABELS: Record<string, string> = {
  powerlifting: 'Пауэрлифтинг',
  streetlifting: 'Стритлифтинг',
  athletics: 'Лёгкая атлетика',
  swimming: 'Плавание',
  fitness: 'Общая форма',
  steps: 'Шаги',
  strongman: 'Силовое многоборье',
  gto: 'ГТО',
  bodybuilding: 'Бодибилдинг',
  weightlifting: 'Тяжёлая атлетика',
  crossfit: 'Кроссфит',
  combat: 'Единоборства',
  basketball: 'Баскетбол',
  football: 'Футбол',
  tennis: 'Теннис',
};

export function rankCategoryLabel(category: string): string {
  return RANK_CATEGORY_LABELS[category] || category;
}

function normalizeRankSearchText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Поиск движений для «Нормативов» и ручного ввода: по названию, федерации,
 * алиасам и названию дисциплины. Все слова запроса должны встретиться.
 */
export function searchRankMovements(
  query: string,
  list: SportMovement[] = SPORT_MOVEMENTS,
): SportMovement[] {
  const normalized = normalizeRankSearchText(query);
  if (!normalized) return list.slice();
  const tokens = normalized.split(/[\s,;]+/).filter(Boolean);
  if (tokens.length === 0) return list.slice();
  const scored: Array<{ movement: SportMovement; score: number; index: number }> = [];
  list.forEach((movement, index) => {
    const name = normalizeRankSearchText(movement.name);
    const federation = normalizeRankSearchText(movement.federation || '');
    const aliases = (movement.aliases || []).map(normalizeRankSearchText).filter(Boolean);
    const haystack = [
      name,
      federation,
      movement.unit,
      rankCategoryLabel(movement.category),
      ...aliases,
    ]
      .map(normalizeRankSearchText)
      .join(' ');
    if (!tokens.every((token) => haystack.includes(token))) return;
    let score = 0;
    if (name === normalized) score += 100;
    else if (name.startsWith(normalized)) score += 70;
    else if (name.includes(normalized)) score += 50;
    if (aliases.some((alias) => alias === normalized)) score += 60;
    else if (aliases.some((alias) => alias.includes(normalized))) score += 35;
    if (tokens.every((token) => name.includes(token))) score += 20;
    if (federation && normalized.includes(federation)) score += 15;
    scored.push({ movement, score: score - index * 0.01, index });
  });
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((item) => item.movement);
}
