/**
 * Unit-проверки группировки истории питания по приёмам.
 * Запуск: npm run test:meals (через tsx: скрипт импортирует .ts напрямую)
 */
import {
  groupMealsForDay,
  mealGroupKey,
  mealsWord,
  productsWord,
  removeMealGroup,
  removeMealGroupItem,
} from '../src/lib/mealGroups.ts';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures += 1;
};

const meal = (id, name, mealType, calories, extra = {}) => ({
  id,
  name,
  mealType,
  grams: 100,
  calories,
  protein: 10,
  fat: 5,
  carbs: 20,
  fiber: 2,
  timestamp: '2026-12-12T08:00:00.000Z',
  ...extra,
});

const breakfast = [
  meal('b1', 'Овсянка', 'breakfast', 352),
  meal('b2', 'Молоко', 'breakfast', 156),
  meal('b3', 'Яйцо', 'breakfast', 345),
  meal('b4', 'Сыр', 'breakfast', 107),
  meal('b5', 'Сухари протеиновые бомбар', 'breakfast', 200),
];
const dinner = meal('d1', 'Куриное филе', 'dinner', 226);
const snackApple = meal('s1', 'Яблоко', 'snack', 78);
const snackCake = meal('s2', 'Торт', 'snack', 450);
const dayMeals = [...breakfast, dinner, snackApple, snackCake];

const groups = groupMealsForDay(dayMeals);
check(
  'завтрак, ужин и два перекуса — четыре приёма',
  groups.length === 4 &&
    groups[0].key === 'breakfast' &&
    groups[1].key === 'dinner' &&
    groups[2].key === 'snack:s1' &&
    groups[3].key === 'snack:s2',
  JSON.stringify(groups.map((group) => [group.key, group.items.length])),
);
check(
  'пять продуктов завтрака собраны в одну карточку',
  groups[0].items.length === 5 &&
    groups[0].totals.calories === 1160 &&
    groups[0].items[4].name === 'Сухари протеиновые бомбар',
  JSON.stringify(groups[0]),
);
check(
  'перекусы не смешиваются между собой',
  groups[2].items.length === 1 &&
    groups[2].items[0].name === 'Яблоко' &&
    groups[3].items[0].name === 'Торт',
  JSON.stringify(groups.slice(2)),
);
check(
  'у каждого перекуса свой ключ',
  mealGroupKey(snackApple) !== mealGroupKey(snackCake) &&
    mealGroupKey(breakfast[0]) === 'breakfast',
  JSON.stringify([mealGroupKey(snackApple), mealGroupKey(snackCake)]),
);

const withoutEgg = removeMealGroupItem(dayMeals, 'b3');
const afterItemDelete = groupMealsForDay(withoutEgg);
check(
  'удаление продукта уменьшает состав завтрака, но не число приёмов',
  withoutEgg.length === 7 &&
    afterItemDelete.length === 4 &&
    afterItemDelete[0].items.length === 4 &&
    !afterItemDelete[0].items.some((item) => item.name === 'Яйцо'),
  JSON.stringify(afterItemDelete[0].items.map((item) => item.name)),
);

const withoutBreakfast = removeMealGroup(dayMeals, groups[0]);
check(
  'удаление всего приёма убирает все продукты завтрака',
  withoutBreakfast.length === 3 &&
    groupMealsForDay(withoutBreakfast).length === 3 &&
    !withoutBreakfast.some((item) => item.mealType === 'breakfast'),
  JSON.stringify(withoutBreakfast.map((item) => item.name)),
);

const composite = meal('c1', 'Завтрак стандартный', 'breakfast', 500, {
  components: [
    {
      name: 'Овсянка',
      grams: 100,
      calories: 352,
      protein: 12.3,
      fat: 6.2,
      carbs: 61.8,
      fiber: 10.6,
    },
    {
      name: 'Молоко',
      grams: 300,
      calories: 156,
      protein: 8.4,
      fat: 7.5,
      carbs: 14.1,
      fiber: 0,
    },
  ],
});
const compositeGroups = groupMealsForDay([composite]);
check(
  'составное блюдо раскрывается на ингредиенты',
  compositeGroups.length === 1 &&
    compositeGroups[0].items.length === 2 &&
    compositeGroups[0].totals.calories === 508,
  JSON.stringify(compositeGroups[0]),
);
const withoutOats = removeMealGroupItem([composite], 'c1', 0);
check(
  'удаление ингредиента пересчитывает составное блюдо',
  withoutOats.length === 1 &&
    withoutOats[0].components.length === 1 &&
    withoutOats[0].calories === 156 &&
    withoutOats[0].protein === 8.4,
  JSON.stringify(withoutOats),
);
check(
  'склонения счётчиков',
  productsWord(1) === 'продукт' &&
    productsWord(3) === 'продукта' &&
    productsWord(5) === 'продуктов' &&
    mealsWord(1) === 'приём' &&
    mealsWord(2) === 'приёма' &&
    mealsWord(5) === 'приёмов',
);

console.log(failures === 0 ? '\nГРУППИРОВКА ПРИЁМОВ РАБОТАЕТ' : `\nПРОВАЛОВ: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
