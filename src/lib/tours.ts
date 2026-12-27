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
  | 'periodization';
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
};

const FEATURE_LABEL: Record<SectionTourId, string> = {
  marathons: 'Марафоны целей',
  discipline: 'Дисциплина',
  ranks: 'Спортивные разряды',
  lab: 'Лаборатория',
  periodization: 'Циклы тренировок',
};

const enabledSections = (features?: FeatureFlags): SectionTourId[] =>
  SECTION_TOUR_IDS.filter((key) => Boolean(features?.[key]));

/** «Ещё» появляется, если включено больше одного нижнего раздела. */
const hasMoreMenu = (features?: FeatureFlags): boolean => {
  const bottomTabs = (['discipline', 'ranks', 'lab', 'periodization'] as const).filter(
    (key) => Boolean(features?.[key]),
  );
  // Зарубы тоже занимают место в нижнем меню, поэтому учитываем их в переполнении.
  return bottomTabs.length + (features?.battles ? 1 : 0) > 1;
};

export function buildMainTourSteps(features?: FeatureFlags): TourStep[] {
  const sections = enabledSections(features);
  const battlesEnabled = Boolean(features?.battles);
  // Нижняя панель стабильна: «Ещё» есть всегда, поэтому все доп. разделы живут там.
  const moreMenu = true;
  const optionalNavCount = sections.length + (battlesEnabled ? 1 : 0);

  // Марафоны — под-вкладка «Тренировок».
  const bottomSections = sections.filter((key) => key !== 'marathons');
  const bottomNavCount = bottomSections.length + (battlesEnabled ? 1 : 0);
  const onlyMarathons = bottomNavCount === 0 && sections.includes('marathons');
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
        'В профиле — параметры и выбранные направления тренировок, рекорды, состав тела InBody и заметки. Рядом «Настройки»: ИИ, напоминания, режим и резервная копия.',
      bullets: [
        'Параметры: вес, цель, шаги и направления тренировок — от них зависят разряды и советы ИИ',
        '«Тело» — InBody, замеры и графики',
        '«Заметки» — личные шпаргалки с проверкой ИИ и напоминаниями',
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
      target: '#tour-ranks-header',
      title: 'Спортивные разряды и нормативы',
      description:
        'Здесь собраны нормативы разных федераций: от юношеских разрядов до КМС и МС. Лучший результат собирается из всех источников — тренировок, кардио, рекордов и ручных правок, а цели и план живут во вкладке «ИИ План» и запускаются только по кнопке «Составить план с ИИ».',
      bullets: [
        'Пауэрлифтинг, стритлифтинг, бег, плавание и шаги',
        'Нормативы зависят от весовой категории и дисциплины',
        'Ручную правку можно изменить или удалить в любой момент',
      ],
    },
    {
      id: 'ranks-form',
      tab: 'ranks',
      target: '#tour-ranks-form',
      title: 'Добавить результат',
      description:
        'Опишите результаты свободным текстом — ИИ разберёт числа и проверит их, или переключитесь на «Вручную» и найдите движение через поиск. Ручной результат сохранится в «Моих разрядах».',
      bullets: [
        'Переключатель «Текстом / Вручную»',
        'Поиск движения с автоподсказками',
        'Галочка «Показать все виды спорта» расширяет поиск',
      ],
    },
    {
      id: 'ranks-norms',
      tab: 'ranks',
      target: '#ranks-tab-norms',
      title: 'Нормативы',
      description:
        'Во вкладке «Нормативы» сначала открыты вкладки ваших направлений, а галочка «Показать все виды спорта» добавляет остальные дисциплины. Движения раскрываются по нажатию, а поиск сам переключает нужную вкладку и раскрывает подходящее движение.',
      bullets: [
        'Вкладки дисциплин из профиля, без вкладки «Все»',
        'Поиск по движению, федерации и алиасам',
        'Таблицы и источники — внутри раскрытого движения',
      ],
    },
    {
      id: 'ranks-ai',
      tab: 'ranks',
      prepare: () => clickWhenReady('#ranks-tab-ai'),
      target: '#ranks-tab-ai',
      title: 'ИИ План: мастер цели и наставник',
      description:
        'Во вкладке «ИИ План» мастер цели проводит через выбор упражнения из своих результатов или справочника, весовой категории, стартового уровня и цели. Если новая цель пересекается с активной по той же базе упражнения, приложение предложит совместить общий план или отложить отдельную цель. План собирается только после подробной анкеты наставника.',
      bullets: [
        'Активные и отложенные цели со статусами и переключением',
        'Совмещённый план на две цели или отдельный отложенный план',
        'Правка плана комментарием с историей версий',
      ],
    },
    {
      id: 'ranks-ladder',
      tab: 'ranks',
      prepare: () => clickWhenReady('#ranks-tab-my'),
      target: '#tour-ranks-ladder',
      title: 'Лестница результатов и цели',
      description:
        'Карточки показывают текущий разряд и следующую ступень по лучшему результату из всех источников. Кнопка «Цель» открывает мастер во вкладке «ИИ План» с уже подставленным движением и результатом; план наставник собирает только после нажатия «Составить план с ИИ»: сначала подробные вопросы, затем план.',
      bullets: [
        'Текущий разряд и остаток до следующей ступени',
        'Кнопка «Цель» на карточке результата открывает мастер',
        'Цели и планы собраны во вкладке «ИИ План»',
      ],
    },
  ],
  lab: [
    {
      id: 'lab-intro',
      tab: 'lab',
      prepare: () => clickWhenReady('#tour-lab-tab-overview'),
      target: '#tour-lab-banner',
      title: 'Лаборатория N=1',
      description:
        'Полноценное рабочее место для исследований на себе: гибкие эксперименты, свои показатели, ежедневные замеры и честная статистика только по реальным данным.',
      bullets: [
        'Обзор, Исследования, Показатели и Связи',
        'Данные хранятся в облаке, на устройстве — кэш',
        'ИИ помогает оформить и объяснить, но меняет данные только после вашего подтверждения',
      ],
    },
    {
      id: 'lab-overview',
      tab: 'lab',
      prepare: () => clickWhenReady('#tour-lab-tab-overview'),
      target: '#tour-lab-overview',
      title: 'Обзор и ии-исследователь',
      description:
        'Здесь видно, что можно отметить сегодня, какие исследования активны, и можно написать ИИ-исследователю обычным текстом.',
      bullets: [
        'Ежедневный чек-ин сразу по всем активным исследованиям',
        'Значения из приложения подставляются автоматически — их можно поправить',
        'ИИ предлагает действия в предпросмотре: вы подтверждаете каждое вручную',
      ],
    },
    {
      id: 'lab-experiments',
      tab: 'lab',
      prepare: () => clickWhenReady('#tour-lab-tab-experiments'),
      target: '#tour-lab-experiments',
      title: 'Исследования',
      description:
        'У каждого исследования есть гипотеза, дизайн (непрерывный, A–B или A–B–A), результат и факторы влияния. Замеры вносятся по дням.',
      bullets: [
        'Готовые шаблоны открываются в мастере — можно поправить под себя',
        'Факторы: сон, шаги, питание, тренировки, тело или свои показатели',
        'Внутри исследования — статистика, графики, честный вывод и экспорт',
      ],
    },
    {
      id: 'lab-metrics',
      tab: 'lab',
      prepare: () => clickWhenReady('#tour-lab-tab-metrics'),
      target: '#tour-lab-metrics',
      title: 'Свои показатели',
      description:
        'Заводите собственные показатели: боль в плече, стресс, приём креатина. Здесь же значения по дням и графики.',
      bullets: [
        'Название, категория, единица измерения и шкала',
        'Число, шкала 1–10 или ответ «да / нет»',
        'При желании показатель можно добавить в «Прогресс → Своё тело»',
      ],
    },
    {
      id: 'lab-links',
      tab: 'lab',
      prepare: () => clickWhenReady('#tour-lab-tab-links'),
      target: '#tour-lab-links',
      title: 'Связи и корреляции',
      description:
        'Здесь считаются корреляции своих показателей по общим датам и сводка факторов по исследованиям. Если пар мало, приложение честно пишет «данных пока мало».',
      bullets: [
        'Корреляция Пирсона считается только по реальным пересечениям дат',
        'Нужно минимум 5 общих пар, иначе вывод не делается',
        'Связь не доказывает причинность — это написано прямо на экране',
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
    default:
      return null;
  }
}
