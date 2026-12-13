/**
 * Проверка разбора ответа vision-модели по фото еды:
 * пересчёт «на порцию/упаковку → на 100 г», кДж → ккал, защита от мусора.
 * Запуск: npm run test:food-photo
 */
const {
  normalizeFoodPhoto,
  normalizeMealType,
  parseFoodPhotoJson,
} = await import('../server/foodPhoto.ts');

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures += 1;
};

const near = (actual, expected, tolerance = 0.11) => Math.abs(actual - expected) <= tolerance;

/* ---------- Разбор JSON ---------- */
check(
  'JSON в markdown-обёртке разбирается',
  parseFoodPhotoJson('```json\n{"name":"Батончик"}\n```')?.name === 'Батончик',
);
check(
  'JSON с текстом вокруг разбирается',
  parseFoodPhotoJson('Вот результат: {"name":"Рис"} спасибо')?.name === 'Рис',
);
check('пустой ответ даёт null', parseFoodPhotoJson('') === null);
check('не-JSON ответ даёт null', parseFoodPhotoJson('не могу распознать') === null);
check('неизвестный приём пищи → перекус', normalizeMealType('brunch') === 'snack');
check('известный приём пищи сохраняется', normalizeMealType('dinner') === 'dinner');

/* ---------- Готовое блюдо ---------- */
const dish = normalizeFoodPhoto(
  {
    name: 'Курица с рисом',
    grams: 350,
    calories: 520,
    protein: 32,
    fat: 14,
    carbs: 62,
    fiber: 4,
    confidence: 'medium',
  },
  'dish',
  'lunch',
);
check('блюдо распознано', Boolean(dish));
check('блюдо: название', dish?.meal.name === 'Курица с рисом');
check('блюдо: граммы', dish?.meal.grams === 350);
check('блюдо: приём пищи', dish?.meal.mealType === 'lunch');
check('блюдо: ккал', dish?.meal.calories === 520);
check('блюдо: белок', dish?.meal.protein === 32);
check('блюдо: источник — оценка', dish?.meal.source === 'estimated');
check('блюдо: по умолчанию не в базу', dish?.meal.saveToBase === false);
check('блюдо: без таблицы на 100 г', dish?.label === undefined);
check('блюдо: уверенность', dish?.confidence === 'medium');

const dishKj = normalizeFoodPhoto(
  { name: 'Салат', grams: 200, energyKj: 1046, protein: 20, fat: 10, carbs: 50 },
  'dish',
  'snack',
);
check('блюдо: кДж переводятся в ккал', dishKj?.meal.calories === 250, String(dishKj?.meal.calories));

const dishMismatch = normalizeFoodPhoto(
  { name: 'Странное блюдо', calories: 100, protein: 30, fat: 20, carbs: 50 },
  'dish',
  'snack',
);
check('блюдо: расхождение ккал и БЖУ отмечено', Boolean(dishMismatch?.notes));

check('пустые данные блюда отбрасываются', normalizeFoodPhoto({}, 'dish') === null);
check('null отбрасывается', normalizeFoodPhoto(null, 'dish') === null);
check(
  'блюдо без названия получает подпись',
  normalizeFoodPhoto({ calories: 300, protein: 10, fat: 10, carbs: 40 }, 'dish')?.meal.name ===
    'Блюдо с фото',
);

/* ---------- Упаковка: на 100 г ---------- */
const label100 = normalizeFoodPhoto(
  {
    name: 'Батончик Bombbar',
    brand: 'Bombbar',
    basis: 'per_100g',
    calories: 380,
    protein: 20,
    fat: 10,
    carbs: 50,
    fiber: 5,
    packageGrams: 60,
    confidence: 'high',
  },
  'label',
  'snack',
);
check('упаковка 100 г: распознана', Boolean(label100?.label));
check('упаковка 100 г: источник', label100?.label?.basis === 'per_100g');
check('упаковка 100 г: ккал', label100?.label?.per100g.calories === 380);
check('упаковка 100 г: белок', label100?.label?.per100g.protein === 20);
check('упаковка 100 г: порция = упаковка 60 г', label100?.meal.grams === 60);
check('упаковка 100 г: ккал порции', label100?.meal.calories === 228);
check('упаковка 100 г: белок порции', near(label100?.meal.protein, 12));

/* ---------- Упаковка: на порцию ---------- */
const labelServing = normalizeFoodPhoto(
  {
    name: 'Протеиновый батончик',
    basis: 'per_serving',
    servingGrams: 30,
    calories: 120,
    protein: 6,
    fat: 3,
    carbs: 15,
    fiber: 2,
  },
  'label',
  'snack',
);
check('упаковка на порцию: пересчёт ккал на 100 г', labelServing?.label?.per100g.calories === 400);
check('упаковка на порцию: белок на 100 г', labelServing?.label?.per100g.protein === 20);
check('упаковка на порцию: жир на 100 г', labelServing?.label?.per100g.fat === 10);
check('упаковка на порцию: углеводы на 100 г', labelServing?.label?.per100g.carbs === 50);
check('упаковка на порцию: клетчатка на 100 г', near(labelServing?.label?.per100g.fiber, 6.7));
check('упаковка на порцию: порция 30 г', labelServing?.meal.grams === 30);
check('упаковка на порцию: ккал порции', labelServing?.meal.calories === 120);
check('упаковка на порцию: белок порции', near(labelServing?.meal.protein, 6));

/* ---------- Упаковка: подписи basis другими словами ---------- */
const labelRuServing = normalizeFoodPhoto(
  {
    name: 'Творог',
    basis: 'на порцию',
    servingGrams: 50,
    calories: 200,
    protein: 10,
    fat: 5,
    carbs: 25,
    fiber: 0,
  },
  'label',
  'breakfast',
);
check(
  'basis «на порцию» понимается по-русски',
  labelRuServing?.label?.basis === 'per_serving' &&
    labelRuServing?.label?.per100g.calories === 400,
  String(labelRuServing?.label?.per100g.calories),
);

const labelRu100 = normalizeFoodPhoto(
  { name: 'Сыр', basis: 'на 100 г', calories: 350, protein: 25, fat: 25, carbs: 0 },
  'label',
  'snack',
);
check('basis «на 100 г» остаётся на 100 г', labelRu100?.label?.basis === 'per_100g');

/* ---------- Упаковка: на упаковку ---------- */
const labelPackage = normalizeFoodPhoto(
  {
    name: 'Йогурт',
    basis: 'per_package',
    packageGrams: 60,
    calories: 240,
    protein: 12,
    fat: 6,
    carbs: 30,
    fiber: 3,
  },
  'label',
  'breakfast',
);
check('упаковка на всю упаковку: ккал на 100 г', labelPackage?.label?.per100g.calories === 400);
check('упаковка на всю упаковку: порция 60 г', labelPackage?.meal.grams === 60);
check('упаковка на всю упаковку: белок порции', near(labelPackage?.meal.protein, 12));
check('упаковка на всю упаковку: приём пищи', labelPackage?.meal.mealType === 'breakfast');

/* ---------- Упаковка: только кДж ---------- */
const labelKj = normalizeFoodPhoto(
  {
    name: 'Печенье',
    basis: 'per_100g',
    energyKj: 2092,
    protein: 8,
    fat: 20,
    carbs: 60,
  },
  'label',
  'snack',
);
check('упаковка: кДж → ккал на 100 г', labelKj?.label?.per100g.calories === 500);

/* ---------- Ошибки ---------- */
check(
  'упаковка «на порцию» без граммов отбрасывается',
  normalizeFoodPhoto({ basis: 'per_serving', calories: 100, protein: 5 }, 'label') === null,
);
check(
  'упаковка без цифр отбрасывается',
  normalizeFoodPhoto({ name: 'Пустая упаковка', basis: 'per_100g' }, 'label') === null,
);
check(
  'огромные значения ограничиваются',
  normalizeFoodPhoto(
    { name: 'Тест', calories: 999999, protein: 9999, fat: 9999, carbs: 9999, fiber: 9999 },
    'dish',
  )?.meal.calories <= 5000,
);

if (failures > 0) {
  console.error(`\n${failures} проверок не прошло.`);
  process.exit(1);
}
console.log('\nВсе проверки фото еды прошли.');
