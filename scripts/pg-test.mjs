/**
 * Проверка Postgres-ветки хранилища на настоящем SQL-движке (pg-mem, in-memory).
 * Внешняя база не нужна: проверяются миграции и все запросы server/storage.ts.
 * Запуск: npm run test:pg
 */
import { newDb } from 'pg-mem';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures += 1;
};

const db = newDb();
const { Pool } = db.adapters.createPg();
const pool = new Pool();

delete process.env.DATABASE_URL;
const storage = await import('../server/storage.ts');

let mode;
try {
  mode = await storage.initStorage({ pool });
} catch (err) {
  console.log('FAIL  миграции Postgres не выполнились ::', err.message);
  process.exit(1);
}
check('миграции выполнились, режим postgres', mode === 'postgres', String(mode));

const A = 'tg:111';
const B = 'tg:222';

// 1. Состояние пользователя (jsonb)
check('новый пользователь не найден', (await storage.getUserState(A)) === null);
const savedAt = await storage.saveUserState(A, { user: { name: 'Иван' }, pastWorkouts: [{ id: 'w1' }] });
check('saveUserState вернул отметку времени', typeof savedAt === 'string' && savedAt.length > 10, savedAt);
const loaded = await storage.getUserState(A);
check(
  'jsonb прочитан обратно без потерь',
  loaded?.state?.user?.name === 'Иван' && loaded?.state?.pastWorkouts?.[0]?.id === 'w1',
  JSON.stringify(loaded?.state),
);
check('состояния разных пользователей не смешиваются', (await storage.getUserState(B)) === null);

// 2. Повторная запись = upsert, а не ошибка дубликата
let upsertOk = true;
try {
  await storage.saveUserState(A, { user: { name: 'Иван', weight: 82 } });
} catch (err) {
  upsertOk = false;
  console.log('      ошибка upsert:', err.message);
}
const reloaded = await storage.getUserState(A);
check('повторное сохранение обновляет строку', upsertOk && reloaded?.state?.user?.weight === 82, JSON.stringify(reloaded?.state?.user));

// 3. Зарубы: создание, поиск по коду, присоединение
check('у нового пользователя нет заруб', (await storage.listUserBattles(A)).length === 0);
const invite = storage.generateInviteCode();
const created = await storage.saveBattle({
  id: 'battle_1',
  creatorId: A,
  opponentId: null,
  inviteCode: invite,
  payload: { title: 'Кто больше жмёт', targetGoal: 100, creatorProgress: 0 },
  status: 'pending',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});
check('заруба создана и прочитана обратно', created.id === 'battle_1' && created.inviteCode === invite, JSON.stringify(created.inviteCode));
check('поиск по коду приглашения работает', (await storage.getBattleByInvite(invite))?.id === 'battle_1');
check('код приглашения не зависит от регистра', (await storage.getBattleByInvite(invite.toLowerCase()))?.id === 'battle_1');
check('создатель видит зарубу', (await storage.listUserBattles(A)).length === 1);
check('посторонний зарубу не видит', (await storage.listUserBattles(B)).length === 0);

const joined = await storage.saveBattle({ ...created, opponentId: B, status: 'active', payload: { ...created.payload, opponentProgress: 0 } });
check('присоединение сохранилось', joined.opponentId === B && joined.status === 'active', JSON.stringify({ opp: joined.opponentId, status: joined.status }));
check('после присоединения зарубу видят оба', (await storage.listUserBattles(B)).length === 1);

// 4. Прогресс: обновление payload (jsonb) без потери остальных полей
await storage.saveBattle({ ...joined, payload: { ...joined.payload, creatorProgress: 30, opponentProgress: 50 } });
const progressed = await storage.getBattleById('battle_1');
check(
  'прогресс обеих сторон сохранён',
  progressed?.payload?.creatorProgress === 30 && progressed?.payload?.opponentProgress === 50 && progressed?.payload?.title === 'Кто больше жмёт',
  JSON.stringify(progressed?.payload),
);

// 5. Коллекции: upsert по составному ключу (user_id, id)
await storage.upsertCollectionItem('experiments', A, { id: 'e1', title: 'Креатин' });
await storage.upsertCollectionItem('experiments', A, { id: 'e1', title: 'Креатин 5г' });
const experimentsA = await storage.listCollection('experiments', A);
check('повторный upsert обновляет, а не дублирует', experimentsA.length === 1 && experimentsA[0].title === 'Креатин 5г', JSON.stringify(experimentsA));
await storage.upsertCollectionItem('experiments', B, { id: 'e1', title: 'Свой эксперимент' });
check('одинаковый id у разных пользователей не конфликтует', (await storage.listCollection('experiments', A)).length === 1 && (await storage.listCollection('experiments', B)).length === 1);
check('эксперименты разных пользователей изолированы', (await storage.listCollection('experiments', B))[0].title === 'Свой эксперимент');

await storage.upsertCollectionItem('cycles', A, { id: 'c1', title: 'Силовой блок' });
check('таблица cycles работает', (await storage.listCollection('cycles', A))[0].title === 'Силовой блок');
await storage.upsertCollectionItem('custom_metrics', A, { id: 'm1', name: 'Обхват бедра' });
check('таблица custom_metrics работает', (await storage.listCollection('custom_metrics', A))[0].name === 'Обхват бедра');

// 6. Общие шаблоны тренировок
const templateCode = storage.generateInviteCode();
const templateRecord = {
  id: `${A}:tmpl_1`,
  ownerId: A,
  code: templateCode,
  title: 'Жим по понедельникам',
  isPublic: false,
  payload: {
    template: { id: 'tmpl_1', title: 'Жим по понедельникам', exercises: [{ name: 'Жим лёжа' }] },
    ownerName: 'Иван',
  },
  copies: 0,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};
const savedTemplate = await storage.saveSharedTemplate(templateRecord);
check('общий шаблон сохранён', savedTemplate.code === templateCode && savedTemplate.title === templateRecord.title);
check(
  'свой шаблон виден владельцу',
  (await storage.listSharedTemplates(A)).some((item) => item.id === templateRecord.id),
);
check(
  'неопубликованный шаблон не попадает в общую библиотеку',
  (await storage.listPublicSharedTemplates(B)).every((item) => item.id !== templateRecord.id),
);
check(
  'поиск шаблона по коду не зависит от регистра и префикса',
  (await storage.getSharedTemplateByCode(`tpl_${templateCode.toLowerCase()}`))?.id === templateRecord.id,
);

const copied = await storage.incrementSharedTemplateCopies(templateCode);
check('импорт шаблона увеличивает счётчик копий', copied?.copies === 1, String(copied?.copies));

await storage.saveSharedTemplate({ ...savedTemplate, isPublic: true });
check(
  'опубликованный шаблон виден другим',
  (await storage.listPublicSharedTemplates(B)).some((item) => item.id === templateRecord.id),
);

check('чужой шаблон нельзя удалить', (await storage.deleteSharedTemplate(templateRecord.id, B)) === false);
check('владелец удаляет шаблон', (await storage.deleteSharedTemplate(templateRecord.id, A)) === true);
check(
  'после удаления шаблона нет ни у владельца, ни в общей библиотеке',
  (await storage.listSharedTemplates(A)).every((item) => item.id !== templateRecord.id) &&
    (await storage.listPublicSharedTemplates(B)).every((item) => item.id !== templateRecord.id),
);

// 7. Договоры дисциплины: отдельная сущность с подтверждением друга
const contractCode = storage.generateInviteCode();
const contractRecord = {
  id: 'contract_1',
  ownerId: A,
  friendId: null,
  inviteCode: contractCode,
  status: 'pending',
  payload: { text: 'Тренироваться 4 раза в неделю', ownerName: 'Иван', friendName: 'Боб' },
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};
const savedContract = await storage.saveDisciplineContract(contractRecord);
check(
  'договор сохранён в статусе pending',
  savedContract.id === 'contract_1' && savedContract.status === 'pending',
  JSON.stringify({ id: savedContract.id, status: savedContract.status }),
);
check(
  'поиск договора по коду не зависит от регистра',
  (await storage.getDisciplineContractByInvite(contractCode.toLowerCase()))?.id === 'contract_1',
);
check(
  'поиск договора принимает префикс dc_',
  (await storage.getDisciplineContractByInvite(`dc_${contractCode}`))?.id === 'contract_1',
);
check('владелец видит договор', (await storage.listUserDisciplineContracts(A)).some((item) => item.id === 'contract_1'));
check(
  'друг не видит договор до подтверждения',
  (await storage.listUserDisciplineContracts(B)).every((item) => item.id !== 'contract_1'),
);

const activatedContract = await storage.saveDisciplineContract({
  ...savedContract,
  friendId: B,
  status: 'active',
  payload: { ...savedContract.payload, friendAcceptedAt: new Date().toISOString() },
});
check(
  'подтверждение друга сохранилось',
  activatedContract.friendId === B &&
    activatedContract.status === 'active' &&
    Boolean(activatedContract.payload.friendAcceptedAt),
  JSON.stringify({ friend: activatedContract.friendId, status: activatedContract.status }),
);
check(
  'после подтверждения договор виден обоим',
  (await storage.listUserDisciplineContracts(A)).some((item) => item.id === 'contract_1') &&
    (await storage.listUserDisciplineContracts(B)).some((item) => item.id === 'contract_1'),
);
check('чтение договора по id работает', (await storage.getDisciplineContractById('contract_1'))?.status === 'active');

let contractDuplicateRejected = false;
try {
  await storage.saveDisciplineContract({ ...contractRecord, id: 'contract_2' });
} catch {
  contractDuplicateRejected = true;
}
check('дубликат кода договора отклонён базой', contractDuplicateRejected);

// 8. Уникальность кода приглашения на уровне схемы
let duplicateRejected = false;
try {
  await storage.saveBattle({ ...created, id: 'battle_2', inviteCode: invite });
} catch {
  duplicateRejected = true;
}
check('дубликат кода приглашения отклонён базой', duplicateRejected);

await storage.closeStorage();
console.log(`\n${failures === 0 ? 'ВСЕ ПРОВЕРКИ POSTGRES ПРОЙДЕНЫ' : `ПРОВАЛОВ: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
