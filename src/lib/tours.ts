import type { NavTab } from '../components/Navigation';
import { FeatureFlags } from './features';

/**
 * Онбординг-туры приложения.
 *
 * Основной тур объясняет базовые разделы и показывает, где живут
 * дополнительные. Для каждого включённого дополнительного раздела есть
 * короткий отдельный тур: он запускается при первом открытии вкладки после
 * завершения основного обучения. Зарубы сюда намеренно не входят.
 */

export type TourTarget = string | (() => Element | null);

export type SectionTourId =
  | 'marathons'
  | 'discipline'
  | 'ranks'
  | 'lab'
  | 'periodization'
  | 'body'
  | 'knowledge';
export type TourId = 'main' | SectionTourId;

export interface TourStep {
  id: string;
  /** На какую вкладку приложения перейти перед показом шага. */
  tab?: NavTab;
  target?: TourTarget;
  title: string;
  description: string;
  bullets?: string[];
  /**
   * Подготовка экрана перед поиском цели: открыть под-вкладку или нажать
   * нужную кнопку. Тур сам дождётся появления элемента.
   */
  prepare?: () => void | Promise<void>;
}

export const LEGACY_MAIN_TOUR_KEY = 'getfit_tour_completed';
const TOUR_KEY_PREFIX = 'getfit_tour_done';

export const SECTION_TOUR_IDS: SectionTourId[] = [
  'marathons',
  'discipline',
  'ranks',
  'lab',
  'periodization',
  'body',
  'knowledge',
];

const storage = (): Storage | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
};

export const tourDoneKey = (tourId: TourId, userId?: string | null): string =>
  `${TOUR_KEY_PREFIX}:${userId || 'local'}:${tourId}`;

/** Флаг прохождения тура. Для основного тура понимаем и старый ключ. */
export function isTourDone(tourId: TourId, userId?: string | null): boolean {
  const store = storage();
  if (!store) return false;
  try {
    if (tourId === 'main' && store.getItem(LEGACY_MAIN_TOUR_KEY) === 'true') return true;
    return store.getItem(tourDoneKey(tourId, userId)) === 'true';
  } catch {
    return false;
  }
}

export function markTourDone(tourId: TourId, userId?: string | null): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(tourDoneKey(tourId, userId), 'true');
    if (tourId === 'main') store.setItem(LEGACY_MAIN_TOUR_KEY, 'true');
  } catch {
    /* приватный режим */
  }
}

export function resetTour(tourId: TourId, userId?: string | null): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(tourDoneKey(tourId, userId));
    if (tourId === 'main') store.removeItem(LEGACY_MAIN_TOUR_KEY);
  } catch {
    /* ignore */
  }
}

export function resetAllTours(userId?: string | null): void {
  const store = storage();
  if (!store) return;
  try {
    (['main', ...SECTION_TOUR_IDS] as TourId[]).forEach((id) => {
      store.removeItem(tourDoneKey(id, userId));
    });
    store.removeItem(LEGACY_MAIN_TOUR_KEY);
  } catch {
    /* ignore */
  }
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Ждёт кнопку и нажимает её: так под-вкладка откроется даже после ленивой загрузки. */
async function clickWhenReady(selector: string, tries = 60): Promise<void> {
  if (typeof document === 'undefined') return;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const element = document.querySelector(selector);
    if (element instanceof HTMLElement) {
      element.click();
      return;
    }
    await sleep(60);
  }
}

/* ------------------------------------------------------------------ */
/* Основной тур                                                        */
/* ------------------------------------------------------------------ */

const FEATURE_PLACEMENT: Record<SectionTourId, string> = {
  marathons: '«Тренировки» → вкладка «Марафоны»',
  discipline: '«Ещё» → «Дисциплина»',
  ranks: '«Ещё» → «Разряды»',
  lab: '«Ещё» → «Лаборатория»',
  periodization: '«Ещё» → «Циклы»',
  body: '«Ещё» → «Тело»',
  knowledge: '«Ещё» → «База знаний»',
};

const FEATURE_LABEL: Record<SectionTourId, string> = {
  marathons: 'Марафоны целей',
  discipline: 'Дисциплина',
  ranks: 'Спортивные разряды',
  lab: 'Лаборатория',
  periodization: 'Циклы тренировок',
  body: 'Тело и биомеханика',
  knowledge: 'База знаний',
};

const enabledSections = (features?: FeatureFlags): SectionTourId[] =>
  SECTION_TOUR_IDS.filter((key) => Boolean(features?.[key]));

/** «Ещё» появляется, если включено больше одного нижнего раздела или включено «Тело». */
const hasMoreMenu = (features?: FeatureFlags): boolean => {
  if (features?.body) return true;
  const bottomTabs = (['discipline', 'ranks', 'lab', 'periodization'] as const).filter(
    (key) => Boolean(features?.[key]),
  );
  // Зарубы тоже занимают место в нижнем меню, поэтому учитываем их в переполнении.
  return bottomTabs.length + (features?.battles ? 1 : 0) > 1;
};

export function buildMainTourSteps(features?: FeatureFlags): TourStep[] {
  const sections = enabledSections(features);
  const battlesEnabled = Boolean(features?.battles);
  const bodyEnabled = Boolean(features?.body);
  // Нижняя панель стабильна: «Ещё» есть всегда, поэтому все доп. разделы живут там.
  const moreMenu = true;
  const optionalNavCount = sections.length + (battlesEnabled ? 1 : 0);

  // Марафоны — под-вкладка «Тренировок», «Тело» — всегда внутри «Ещё».
  const bottomSections = sections.filter((key) => key !== 'marathons' && key !== 'body');
  const bottomNavCount = bottomSections.length + (battlesEnabled ? 1 : 0);
  const onlyMarathons = bottomNavCount === 0 && !bodyEnabled && sections.includes('marathons');
  const singleNavItem: NavTab | null =
    !moreMenu && bottomNavCount === 1
      ? (bottomSections[0] as NavTab | undefined) || (battlesEnabled ? 'battles' : null)
      : null;

  const placementStep: TourStep[] = [
    {
      id: 'optional-sections',
      target: '#tour-tab-more',
      title: 'Дополнительные разделы',
      description:
        'Профиль теперь в основной панели. Кнопка «Ещё» открывает включённые дополнительные разделы — нижняя панель не разрастается.',
      bullets: [
        ...sections.map((key) => `${FEATURE_LABEL[key]} — ${FEATURE_PLACEMENT[key]}`),
        ...(battlesEnabled ? ['Зарубы с друзьями — «Ещё» → «Зарубы»'] : []),
        optionalNavCount === 0
          ? 'Пока дополнительных разделов нет — включите их в «Профиль» → «Настройки»'
          : 'Включать и выключать разделы можно в «Профиль» → «Настройки»',
      ],
    },
  ];

  return [
    {
      id: 'today',
      tab: 'today',
      target: '#tour-today-overview',
      title: 'Экран «Сегодня»',
      description:
        'Один экран для ежедневного сценария: тренировка по плану, питание, вода, сон и шаги. С него начинается день.',
      bullets: [
        'Тренировку можно начать в один клик',
        'Видно остаток по калориям, белку и воде',
        'Каждая карточка ведёт в свой раздел',
      ],
    },
    {
      id: 'navigation',
      target: 'nav',
      title: 'Пять разделов внизу',
      description:
        'Внизу всегда «Сегодня», «Тренировки», «Режим», «Профиль» и «Ещё». Дополнительные функции не переставляют кнопки местами.',
      bullets: [
        '«Тренировки» — планы, шаблоны, история и прогресс',
        '«Режим» — еда, КБЖУ, вода, сон и нутриенты',
        '«Профиль» — данные, цели и настройки',
        '«Ещё» — включённые дополнительные разделы',
      ],
    },
    {
      id: 'workouts',
      tab: 'workouts',
      target: '#tour-templates-block',
      title: 'Тренировки и шаблоны',
      description:
        'Соберите тренировку один раз — и запускайте её в один клик. Если плана нет, начните свободную тренировку.',
      bullets: [
        'Упражнения, подходы, вес и отдых',
        'ИИ понимает записи вроде «жим 100 на 10»',
        'После финиша тренировку можно сохранить как шаблон',
      ],
    },
    {
      id: 'readiness',
      tab: 'workouts',
      target: '#tour-readiness-card',
      title: 'Готовность к тренировке',
      description:
        'Оцените сон, стресс и боль за 30 секунд — приложение подскажет, стоит ли снизить рабочие веса.',
      bullets: [
        'Подсказка по нагрузке с учётом самочувствия',
        'Помогает не уйти в перетренированность',
        'Работает и без ключей ИИ — по понятным правилам',
      ],
    },
    {
      id: 'nutrition',
      tab: 'nutrition',
      target: '#tour-nutrition-subtabs',
      title: 'Питание, сон и нутриенты',
      description:
        'Калории, белки, жиры, углеводы, вода, сон и микронутриенты — в одном разделе. Каждая тема открывается своей под-вкладкой.',
      bullets: [
        'Приёмы пищи можно повторять и вносить текстом',
        'Нутриенты показывают покрытие, источники и верхние границы',
        'Сон и утренний вес ведутся отдельно от еды',
      ],
    },
    {
      id: 'progress',
      tab: 'workouts',
      prepare: () => clickWhenReady('#tour-workout-progress-tab'),
      target: '#open-period-stats',
      title: 'Прогресс внутри «Тренировок»',
      description:
        'Под-вкладка «Прогресс» показывает динамику, а отчёт считает итоги прямо в приложении — без сообщений бота по расписанию.',
      bullets: [
        'Периоды: 7, 30, 90 дней или всё время',
        'Общий вес, подходы, сон, калории, шаги и вес тела',
        'Сравнение с предыдущим периодом',
      ],
    },
    {
      id: 'profile',
      tab: 'profile',
      target: '#tour-profile-card',
      title: 'Профиль и настройки',
      description:
        'В профиле — вес, цель, рекорды, спортивные дисциплины и состав тела InBody. Рядом «Настройки»: ИИ, напоминания, режим и резервная копия.',
      bullets: [
        'Заполните вес, рост и возраст — от них считаются нормы',
        'Состав тела InBody и графики — на вкладке «Состав тела»',
        'Резервная копия всегда под рукой',
      ],
    },
    ...placementStep,
    {
      id: 'ai',
      tab: 'profile',
      target: '#header-ai-brain-btn',
      title: 'ИИ-помощник',
      description:
        'Кнопка с мозгом в шапке открывает настройки ИИ: личную инструкцию, травмы, ограничения и спортивное питание.',
      bullets: [
        'Провайдер и резерв показываются честно',
        'Без ключей работает встроенный разбор',
        'Настройки применяются к тренировкам и питанию',
      ],
    },
    {
      id: 'finish',
      title: 'Всё готово',
      description:
        'Это основные разделы приложения. Начните с тренировки или внесите питание — данные сохранятся и попадут в отчёты.',
      bullets: [
        'Обучение всегда доступно по кнопке «?» в шапке',
        'Дополнительные разделы включаются в «Профиль» → «Настройки»',
        'Повторный запуск разделов — там же, блок «Обучение»',
      ],
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Туры по дополнительным разделам                                     */
/* ------------------------------------------------------------------ */

const SECTION_TOURS: Record<SectionTourId, TourStep[]> = {
  marathons: [
    {
      id: 'marathons-intro',
      tab: 'workouts',
      prepare: () => clickWhenReady('#tour-marathon-tab-btn'),
      target: '#tour-marathon-banner',
      title: 'Марафоны целей',
      description:
        'Марафон — это серия дней с одной понятной целью: шаги, жим, велосипед или снижение веса. Вкладка живёт внутри «Тренировок».',
      bullets: [
        'Длительность от 7 до 30 дней',
        'Каждый день отмечаете результат',
        'В конце — медаль и баллы рейтинга',
      ],
    },
    {
      id: 'marathons-bank',
      tab: 'workouts',
      prepare: () => clickWhenReady('#tour-marathon-tab-btn'),
      target: '#tour-marathon-bank',
      title: 'Копилка остатка шагов',
      description:
        'Если прошли больше дневной цели, излишек не пропадает. Он попадает в копилку и может закрыть день с меньшей активностью.',
      bullets: [
        'В копилку идёт только перевыполнение шагов',
        'Остаток можно потратить в любой день марафона',
        'Нажмите «Закрыть день из копилки» под прогрессом',
      ],
    },
    {
      id: 'marathons-create',
      tab: 'workouts',
      prepare: () => clickWhenReady('#tour-marathon-tab-btn'),
      target: '#tour-marathon-create',
      title: 'Создание марафона',
      description:
        'Выберите готовый шаблон или задайте свой норматив, длительность и периодичность. Прогресс сохраняется автоматически.',
      bullets: [
        'Шаблоны: шаги, жим, велосипед, снижение веса',
        'Можно выбрать фиксацию каждый день или по тренировкам',
        'Результат дня вносится одной кнопкой',
      ],
    },
  ],
  discipline: [
    {
      id: 'discipline-score',
      tab: 'discipline',
      target: '#tour-discipline-score',
      title: 'Индекс дисциплины',
      description:
        'Процент показывает, насколько стабильно вы выполняете план. Рядом — серия дней, лучшая серия и дневная норма шагов.',
      bullets: [
        'Выполненные тренировки повышают индекс',
        'Пропуски и срывы снижают его',
        'Норму шагов можно изменить прямо здесь',
      ],
    },
    {
      id: 'discipline-penalties',
      tab: 'discipline',
      target: '#tour-discipline-penalties',
      title: 'Штрафные задания',
      description:
        'За пропуск можно назначить себе понятное задание: кардио, дополнительную ходьбу или паузу без сладкого. После выполнения индекс возвращается.',
      bullets: [
        'Задание видно до закрытия',
        'Кнопка «Выполнил» возвращает очки',
        'История закрытых заданий хранится ниже',
      ],
    },
    {
      id: 'discipline-presets',
      tab: 'discipline',
      target: '#tour-discipline-presets',
      title: 'Быстрые задания',
      description:
        'Не нужно придумывать формулировку: выберите готовый вариант или соберите своё задание. Это помогает вернуться к режиму без чувства вины.',
      bullets: [
        'Готовые варианты на любой случай',
        'Своё задание с причиной и штрафом',
        'Перенос тренировки сохраняет очки',
      ],
    },
  ],
  ranks: [
    {
      id: 'ranks-intro',
      tab: 'ranks',
      target: '#tour-ranks-banner',
      title: 'Спортивные разряды',
      description:
        'Здесь собраны нормативы разных федераций: от юношеских разрядов до КМС и МС. Выберите движение и посмотрите, где вы сейчас.',
      bullets: [
        'Пауэрлифтинг, стритлифтинг, бег и шаги',
        'Нормативы зависят от весовой категории',
        'Можно поставить следующее звание целью',
      ],
    },
    {
      id: 'ranks-form',
      tab: 'ranks',
      target: '#tour-ranks-form',
      title: 'Ваш результат',
      description:
        'Укажите вес тела и результат в выбранном движении. Приложение подберёт подходящую категорию и сравнит с нормативами.',
      bullets: [
        'Для силовых упражнений важен вес тела',
        'Для бега и шагов — только результат',
        'Расчёт обновляется по кнопке сравнения',
      ],
    },
    {
      id: 'ranks-ladder',
      tab: 'ranks',
      target: '#tour-ranks-ladder',
      title: 'Лестница разрядов',
      description:
        'Ниже видно все ступени: достигнутые, текущую и следующую. Полоска показывает, сколько осталось до ближайшей цели.',
      bullets: [
        'Текущий разряд выделен цветом',
        'Видно точный остаток в кг, секундах или шагах',
        'Цель можно сохранить в профиль',
      ],
    },
  ],
  lab: [
    {
      id: 'lab-intro',
      tab: 'lab',
      prepare: () => clickWhenReady('#tour-lab-tab-experiments'),
      target: '#tour-lab-banner',
      title: 'Лаборатория личных экспериментов',
      description:
        'Раздел для проверки привычек на себе: сон, вода, добавки, восстановление. Гипотеза, ежедневные замеры и понятный вывод.',
      bullets: [
        'Не нужно быть учёным — всё по шагам',
        'Можно начать из готового шаблона',
        'ИИ помогает сформулировать вывод',
      ],
    },
    {
      id: 'lab-experiments',
      tab: 'lab',
      prepare: () => clickWhenReady('#tour-lab-tab-experiments'),
      target: '#tour-lab-experiments',
      title: 'Эксперименты',
      description:
        'У каждого эксперимента есть гипотеза, факторы влияния и один показатель, который вы измеряете. Результаты вносятся за день.',
      bullets: [
        'Факторы: вода, сон, добавки, стресс',
        'Показатель: максимум, общий вес, самочувствие',
        'Кнопка замера открывает короткую форму',
      ],
    },
    {
      id: 'lab-metrics',
      tab: 'lab',
      prepare: () => clickWhenReady('#tour-lab-tab-metrics'),
      target: '#tour-lab-metrics',
      title: 'Свои показатели',
      description:
        'Можно завести собственные показатели: боль в плече, стресс, приём креатина. Приложение показывает, с чем они связаны.',
      bullets: [
        'Название, категория и единица измерения',
        'Шкала 1–10 или ответ «да / нет»',
        'Связи описаны простыми словами',
      ],
    },
  ],
  periodization: [
    {
      id: 'periodization-header',
      tab: 'periodization',
      target: '#tour-periodization-header',
      title: 'Циклы тренировок',
      description:
        'Цикл — это отрезок времени с одной задачей: набрать объём, выйти на силу или разгрузиться. Так проще видеть общую картину.',
      bullets: [
        'Активный блок показан первым',
        'Запланированные и прошлые — ниже',
        'Новый блок создаётся одной кнопкой',
      ],
    },
    {
      id: 'periodization-library',
      tab: 'periodization',
      target: '#tour-cycle-library',
      title: 'Библиотека циклов',
      description:
        'Готовые популярные программы: Смолов-младший, Вендлер 5/3/1, Шейко, Верхошанский, GZCLP и PHUL. Можно изучить структуру, запустить цикл или создать свой.',
      bullets: [
        'Недели, дни, упражнения и проценты от 1ПМ',
        'Запуск и отметки выполнения внутри приложения',
        'Свой цикл — по строкам «Неделя | День | Упражнение»',
      ],
    },
    {
      id: 'periodization-stats',
      tab: 'periodization',
      target: '#tour-periodization-list',
      title: 'Статистика блока',
      description:
        'В карточке блока видно количество тренировок, общий поднятый вес и среднюю тяжесть подходов. Цели помогают не потерять фокус.',
      bullets: [
        'Общий вес считается по завершённым тренировкам',
        'Средняя тяжесть — по шкале 1–10',
        'Даты показывают, сколько осталось до конца',
      ],
    },
    {
      id: 'periodization-create',
      tab: 'periodization',
      target: '#tour-periodization-create',
      title: 'Создание цикла',
      description:
        'Задайте название, тип, даты и комфортный диапазон тяжести. Внутри можно добавить цели и заметки.',
      bullets: [
        'Типы: рост мышц, сила, разгрузка, выносливость',
        'Диапазон тяжести помогает не перегружаться',
        'Блок можно редактировать или удалить',
      ],
    },
  ],
  body: [
    {
      id: 'body-intro',
      tab: 'body',
      prepare: () => clickWhenReady('#body-tab-measurements'),
      target: '#tour-body-header',
      title: 'Тело и биомеханика',
      description:
        'Замеры, пропорции и разбор техники упражнений. Анатомическая модель показывает геометрию и ориентировочное распределение нагрузки, а не ставит диагноз.',
      bullets: [
        '«Тело» включается в профиле и всегда живёт под «Ещё»',
        'Замеры и длины сегментов строят вашу анатомическую модель',
        'Углы, рычаги, плечи моментов и «Карта работы» — ориентир, не измерение',
      ],
    },
    {
      id: 'body-measurements',
      tab: 'body',
      prepare: () => clickWhenReady('#body-tab-measurements'),
      target: '#tour-body-measurements',
      title: 'Замеры и динамика',
      description:
        'Первый замер задаёт вес, обхваты и длины. По ним строятся пропорции схемы, плечи моментов и персональные подсказки.',
      bullets: [
        'Добавляйте замер кнопкой «Новый»',
        'Длины корпуса, рук и ног меняют схему и углы',
        'Все данные хранятся в вашем профиле',
      ],
    },
    {
      id: 'body-exercises',
      tab: 'body',
      prepare: () => clickWhenReady('#body-tab-exercises'),
      target: '#tour-body-exercises',
      title: 'Библиотека упражнений',
      description:
        'Введите название или выберите фильтр: присед, тяга, жим, изоляция. В библиотеке есть румынская тяга, фронтальный присед, болгарский сплит-присед и другие варианты.',
      bullets: [
        'Поиск по названию, мышцам и инвентарю',
        'Полные разборы для базовых движений',
        'Нажмите на карточку — откроется схема техники',
      ],
    },
    {
      id: 'body-technique',
      tab: 'body',
      prepare: () => clickWhenReady('#body-tab-technique'),
      target: '#tour-body-technique',
      title: 'Техника, углы и нагрузка',
      description:
        'Анатомическая модель строится по вашим длинам. Стойки и ползунки меняют позицию, углы и «Карту работы». Ниже — риски, разбор пропорций, 1ПМ и вопросы.',
      bullets: [
        'Углы и плечи моментов показаны по 2D-геометрии',
        '«Карта работы» — ориентир, а не электромиография',
        'Зоны нагрузки считаются от вашего 1ПМ',
      ],
    },
    {
      id: 'body-analysis',
      tab: 'body',
      prepare: () => clickWhenReady('#body-tab-analysis'),
      target: '#tour-body-analysis',
      title: 'Анализ пропорций',
      description:
        'Вкладка сравнивает обхваты и показывает, где есть рост или отставание. Объём тренировок по группам мышц берётся из ваших завершённых тренировок.',
      bullets: [
        'Пропорции описаны простыми словами',
        'Видно объём по группам мышц',
        'Рекомендации подсказывают, что добавить в план',
      ],
    },
  ],
  knowledge: [
    {
      id: 'knowledge-intro',
      tab: 'knowledge',
      target: '#tour-knowledge-header',
      title: 'База знаний',
      description:
        'Личные заметки по тренировкам, питанию и восстановлению. Это не чат: вы решаете, что сохранить, а ИИ помогает проверить формулировки и найти источники.',
      bullets: [
        'Заметка хранит текст, теги и ссылки на упражнения или циклы',
        'Статус показывает, проверена ли заметка и чем',
        'Напоминания возвращают к теме в нужный день',
      ],
    },
    {
      id: 'knowledge-filters',
      tab: 'knowledge',
      target: '#tour-knowledge-filters',
      title: 'Поиск и статусы',
      description:
        'Ищите по тексту, тегам и источникам. Категории и статус помогают отделить проверенное от черновиков и вопросов.',
      bullets: [
        'Архив убирает заметку из основного списка, не удаляя её',
        'Статус «вопрос» — то, что стоит уточнить позже',
        'Теги связывают заметки между разделами',
      ],
    },
    {
      id: 'knowledge-notes',
      tab: 'knowledge',
      target: '#tour-knowledge-list',
      title: 'Заметки и напоминания',
      description:
        'В карточке заметки — источник, статус проверки и напоминания. ИИ разбирает утверждения по одному и не перезаписывает оригинал без подтверждения.',
      bullets: [
        'Проверка ИИ показывает вердикт по каждому утверждению',
        'История ревизий позволяет откатить правку',
        'Напоминание можно привязать к тренировке до или после',
      ],
    },
  ],
};

export function buildSectionTour(tourId: SectionTourId): TourStep[] {
  return SECTION_TOURS[tourId];
}

/** Раздел, который открывается отдельной вкладкой внизу. */
export function sectionForTab(tab: NavTab): SectionTourId | null {
  switch (tab) {
    case 'discipline':
      return 'discipline';
    case 'ranks':
      return 'ranks';
    case 'lab':
      return 'lab';
    case 'periodization':
      return 'periodization';
    case 'body':
      return 'body';
    case 'knowledge':
      return 'knowledge';
    default:
      return null;
  }
}
