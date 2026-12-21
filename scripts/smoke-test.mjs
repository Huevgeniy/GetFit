const BASE = 'http://127.0.0.1:3100';
let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures += 1;
};

const call = async (path, { method = 'GET', token, body } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
};

// 1. Health
const health = await call('/api/health');
check('health 200 + production mode', health.status === 200 && health.json.mode === 'production', JSON.stringify(health.json));

// 2. Без токена закрыто
const noAuth = await call('/api/me');
check('GET /api/me без токена = 401', noAuth.status === 401, String(noAuth.status));

const syncNoAuth = await call('/api/db/sync');
check('GET /api/db/sync без токена = 401', syncNoAuth.status === 401, String(syncNoAuth.status));

// 3. Логин двух dev-пользователей
const loginA = await call('/api/auth/telegram', { method: 'POST', body: { devId: 'alice' } });
const loginB = await call('/api/auth/telegram', { method: 'POST', body: { devId: 'bob' } });
check('dev-логин A выдал токен', loginA.status === 200 && !!loginA.json.token, loginA.json?.userId);
check('dev-логин B выдал токен', loginB.status === 200 && !!loginB.json.token, loginB.json?.userId);
const A = loginA.json.token, B = loginB.json.token;
check('разные пользователи получили разные id', loginA.json.userId !== loginB.json.userId);

// 4. Подделанный токен не проходит
const forged = await call('/api/me', { token: A.slice(0, -3) + 'xyz' });
check('подделанный токен = 401', forged.status === 401, String(forged.status));

// 4b. /api/me отдаёт пользователя и режим хранилища (клиент показывает это в UI)
const meAuthed = await call('/api/me', { token: A });
check(
  '/api/me отдаёт пользователя и режим хранилища',
  meAuthed.status === 200 && meAuthed.json?.userId === 'dev:alice' && ['postgres', 'file'].includes(meAuthed.json?.storage),
  JSON.stringify(meAuthed.json),
);

// 5. Пустой initData в production-режиме отклоняется... но ALLOW_DEV_AUTH=true разрешает dev-вход
const emptyInit = await call('/api/auth/telegram', { method: 'POST', body: {} });
check('вход без initData даёт dev-сессию при ALLOW_DEV_AUTH', emptyInit.status === 200 && emptyInit.json.devMode === true);

// 6. Синхронизация состояния
const state = { user: { name: 'Алиса', telegramUsername: '@alice' }, pastWorkouts: [{ id: 'w1', title: 'Жим' }] };
const save = await call('/api/db/sync', { method: 'POST', token: A, body: state });
check('POST /api/db/sync сохранил', save.status === 200 && save.json.success === true);
const load = await call('/api/db/sync', { token: A });
check('GET /api/db/sync вернул те же данные', load.json?.found === true && load.json.data?.user?.name === 'Алиса');
const loadB = await call('/api/db/sync', { token: B });
check('данные A не видны пользователю B', loadB.json?.found === false, JSON.stringify(loadB.json));

// 6b. Полный блоб клиента (все 10 ключей) переживает запись и чтение без потерь
const fullBlob = {
  user: { id: 'user_local', name: 'Алиса', telegramUsername: '@alice', currentWeight: 63.5, disciplineScore: 92, streakDays: 7, selectedDisciplines: ['powerlifting', 'streetlifting'], inBodyRecords: [{ id: 'ib1', date: '2026-03-01', weightKg: 63.5, bodyFatPercent: 18.2 }] },
  workoutPlans: [{ id: 'p1', title: 'День ног', scheduledDay: 'Вторник', exercises: [{ id: 'e1', name: 'Присед', targetSets: 5, targetReps: 5, targetWeight: 100, restMinutes: 3 }], status: 'scheduled' }],
  pastWorkouts: [{ id: 'w1', title: 'Жим', startedAt: '2026-03-09T15:00:00.000Z', durationMinutes: 62, totalTonnageKg: 5400, status: 'completed', exercises: [{ exerciseId: 'e2', name: 'Жим лёжа', sets: [{ setNumber: 1, weight: 105, reps: 8, rpe: 8.5, timestamp: '2026-03-09T15:20:00.000Z', calculated1RM: 133, normalizedRepsAt100kg: 8.4 }] }] }],
  penalties: [{ id: 'pen1', date: '2026-03-08', reason: 'Пропуск', penaltyTask: '50 бурпи', pointsDeducted: 5, status: 'pending' }],
  achievements: [{ id: 'ach1', title: 'Первая сотка', description: 'Жим 100 кг', unlockedAt: '2026-02-20', icon: '🏆' }],
  dailyNutritionRecords: [{ id: 'n1', date: '2026-03-09', totalCalories: 2650, protein: 180, fats: 80, carbs: 260, meals: [{ id: 'm1', name: 'Овсянка', calories: 420 }] }],
  sleepRecords: [{ id: 's1', date: '2026-03-09', durationHours: 7.5, qualityScore: 8, deepSleepMinutes: 95, remSleepMinutes: 110, restingHeartRate: 54 }],
  customFoods: [{ id: 'f1', name: 'Творог 5%', calories: 121, protein: 17, fats: 5, carbs: 3, per: 100 }],
  personalRecords: [{ id: 'pr1', exerciseName: 'Жим лёжа', value: '105 кг × 8', date: '2026-03-09', history: [{ id: 'h1', date: '9 мар', value: '105 кг × 8' }] }],
  customTemplates: [{ id: 't1', title: 'Спина+бицепс', scheduledDay: 'Пятница', exercises: [], isCustomTemplate: true }],
};
const fullSave = await call('/api/db/sync', { method: 'POST', token: A, body: fullBlob });
check('полный блоб сохранён', fullSave.status === 200 && fullSave.json?.success === true);
const fullLoad = await call('/api/db/sync', { token: A });
const restored = fullLoad.json?.data || {};
const missingKeys = Object.keys(fullBlob).filter((key) => !(key in restored));
check('все 10 ключей состояния вернулись', missingKeys.length === 0, missingKeys.length ? `потеряны: ${missingKeys.join(', ')}` : '');

// jsonb в Postgres не сохраняет порядок ключей объекта, поэтому сравниваем
// канонически (с сортировкой ключей), а порядок массивов проверяем отдельно.
const canon = (value) => {
  if (Array.isArray(value)) return value.map(canon);
  if (value && typeof value === 'object') {
    return Object.keys(value)
      .sort()
      .reduce((acc, key) => {
        acc[key] = canon(value[key]);
        return acc;
      }, {});
  }
  return value;
};
const mismatched = Object.keys(fullBlob).filter(
  (key) => JSON.stringify(canon(restored[key])) !== JSON.stringify(canon(fullBlob[key])),
);
check('содержимое совпадает полностью (с учётом порядка ключей jsonb)', mismatched.length === 0, mismatched.join(', '));
check(
  'порядок и длина массивов сохранены',
  Array.isArray(restored.pastWorkouts) &&
    restored.pastWorkouts.length === fullBlob.pastWorkouts.length &&
    restored.pastWorkouts[0]?.exercises?.[0]?.sets?.length === 1 &&
    restored.workoutPlans?.[0]?.exercises?.[0]?.name === 'Присед',
  JSON.stringify({ workouts: restored.pastWorkouts?.length, sets: restored.pastWorkouts?.[0]?.exercises?.[0]?.sets?.length }),
);
check('вложенные числа не превратились в строки', restored.user?.currentWeight === 63.5 && restored.pastWorkouts?.[0]?.exercises?.[0]?.sets?.[0]?.rpe === 8.5);
check('кириллица не побилась', restored.penalties?.[0]?.penaltyTask === '50 бурпи' && restored.personalRecords?.[0]?.value === '105 кг × 8');

// 6c. Сервер сам заполняет пустые поля профиля из подписанной сессии
await call('/api/db/sync', { method: 'POST', token: A, body: { user: { name: '', telegramUsername: '' }, workoutPlans: [], pastWorkouts: [] } });
const patched = await call('/api/db/sync', { token: A });
check('пустое имя заполнено из сессии', patched.json?.data?.user?.name === 'Dev alice', JSON.stringify(patched.json?.data?.user));
check('пустой ник заполнен из сессии', String(patched.json?.data?.user?.telegramUsername || '').startsWith('@'), patched.json?.data?.user?.telegramUsername);

await call('/api/db/sync', { method: 'POST', token: A, body: { user: { name: 'СвоёИмя', telegramUsername: '@custom' } } });
const kept = await call('/api/db/sync', { token: A });
check('заполненный профиль сервер не перезаписывает', kept.json?.data?.user?.name === 'СвоёИмя' && kept.json?.data?.user?.telegramUsername === '@custom', JSON.stringify(kept.json?.data?.user));

// 7. Заруба: создаёт A, присоединяется B
const created = await call('/api/battles/create', {
  method: 'POST', token: A,
  body: { title: 'Кто больше жмёт', targetGoal: 100, unit: 'кг', friendName: 'Боб', friendTelegram: '@bob', userProgress: 0, friendProgress: 0 },
});
check('заруба создана', created.status === 200 && !!created.json.battle?.inviteCode, created.json?.battle?.inviteCode);
const battleId = created.json.battle.id;
const inviteCode = created.json.battle.inviteCode;
check(
  'ссылка-приглашение ведёт в чат с ботом (?start=<код>)',
  /^https:\/\/t\.me\/[A-Za-z0-9_]+\?start=[A-Za-z0-9_-]{6,32}$/.test(created.json.battle.inviteLink || '') &&
    created.json.battle.inviteLink.endsWith(inviteCode),
  created.json.battle.inviteLink,
);
check('создатель видит статус pending_friend', created.json.battle.status === 'pending_friend', created.json.battle.status);

const badJoin = await call('/api/battles/join', { method: 'POST', token: B, body: { inviteCode: 'NOPE1234' } });
check('несуществующий код = 404', badJoin.status === 404, String(badJoin.status));

const joined = await call('/api/battles/join', { method: 'POST', token: B, body: { inviteCode } });
check('B присоединился и видит себя соперником', joined.status === 200 && joined.json.battle.mySide === 'opponent', joined.json?.battle?.mySide);
check('после принятия статус active', joined.json.battle.status === 'active', joined.json.battle.status);

const thirdUser = await call('/api/auth/telegram', { method: 'POST', body: { devId: 'carol' } });
const joinedAgain = await call('/api/battles/join', { method: 'POST', token: thirdUser.json.token, body: { inviteCode } });
check('третий участник в зарубу не пускается (409)', joinedAgain.status === 409, String(joinedAgain.status));

// 8. Прогресс с двух сторон (сторона определяется сессией, не телом запроса)
const progA = await call('/api/battles/update-progress', { method: 'POST', token: A, body: { battleId, amount: 30, isCreator: false } });
check('A внёс 30 (флаг isCreator в теле игнорируется)', progA.json?.battle?.userProgress === 30, JSON.stringify({ u: progA.json?.battle?.userProgress, f: progA.json?.battle?.friendProgress }));

const progB = await call('/api/battles/update-progress', { method: 'POST', token: B, body: { battleId, amount: 50 } });
check('B внёс 50 и видит это своим прогрессом', progB.json?.battle?.userProgress === 50 && progB.json.battle.friendProgress === 30, JSON.stringify({ u: progB.json?.battle?.userProgress, f: progB.json?.battle?.friendProgress }));

const listA = await call('/api/battles', { token: A });
const viewA = listA.json.battles.find((b) => b.id === battleId);
check('A видит себя 30, соперника 50', viewA?.userProgress === 30 && viewA?.friendProgress === 50, JSON.stringify({ u: viewA?.userProgress, f: viewA?.friendProgress }));
check('A видит имя соперника', viewA?.friendName === 'Dev bob', viewA?.friendName);

const progC = await call('/api/battles/update-progress', { method: 'POST', token: thirdUser.json.token, body: { battleId, amount: 10 } });
check('посторонний не может менять прогресс (403)', progC.status === 403, String(progC.status));

// 9. Автопобеда при достижении цели
const progB2 = await call('/api/battles/update-progress', { method: 'POST', token: B, body: { battleId, amount: 100 } });
check('B достиг цели и победил (user_won)', progB2.json?.battle?.status === 'user_won', progB2.json?.battle?.status);
const viewA2 = (await call('/api/battles', { token: A })).json.battles.find((b) => b.id === battleId);
check('A видит свой проигрыш (friend_won)', viewA2?.status === 'friend_won', viewA2?.status);

// 10. Общие шаблоны тренировок
const sharedTemplate = {
  id: 'tmpl_smoke',
  title: 'Смоук-шаблон',
  scheduledDay: 'Понедельник',
  estimatedDurationMinutes: 45,
  exercises: [
    { id: 'ex1', name: 'Жим лёжа', targetSets: 3, targetReps: 8, targetWeight: 60, restMinutes: 2 },
  ],
};
const shareRes = await call('/api/templates/share', {
  method: 'POST',
  token: A,
  body: { template: sharedTemplate, isPublic: false },
});
const shareCode = shareRes.json?.template?.code;
const shareId = shareRes.json?.template?.id;
const copiesBeforeImport = shareRes.json?.template?.copies || 0;
check('шаблон расшарен и получил код', shareRes.status === 200 && /^[A-Z0-9]{6,12}$/.test(shareCode || ''), shareCode);
check(
  'ссылка ведёт в бота с tpl_-кодом',
  String(shareRes.json?.template?.link || '').includes(`start=tpl_${shareCode}`),
  shareRes.json?.template?.link,
);

const mineRes = await call('/api/templates/mine', { token: A });
check(
  'свой шаблон виден в библиотеке',
  mineRes.status === 200 && mineRes.json?.templates?.some((t) => t.code === shareCode),
  JSON.stringify(mineRes.json?.templates?.map((t) => t.code)),
);

const publicBefore = await call('/api/templates/public', { token: B });
check(
  'неопубликованный шаблон не виден другим',
  !publicBefore.json?.templates?.some((t) => t.code === shareCode),
);

const importRes = await call('/api/templates/import', {
  method: 'POST',
  token: B,
  body: { code: `tpl_${shareCode}` },
});
check(
  'импорт по коду отдаёт копию шаблона',
  importRes.status === 200 &&
    importRes.json?.template?.template?.id === sharedTemplate.id &&
    importRes.json?.template?.template?.sourceCode === shareCode,
  JSON.stringify(importRes.json?.template?.template),
);
check(
  'импорт увеличил счётчик копий на один',
  importRes.json?.template?.copies === copiesBeforeImport + 1,
  `${copiesBeforeImport} -> ${importRes.json?.template?.copies}`,
);

const publishRes = await call('/api/templates/share', {
  method: 'POST',
  token: A,
  body: { template: sharedTemplate, isPublic: true },
});
check(
  'публикация сохраняет тот же код',
  publishRes.status === 200 && publishRes.json?.template?.code === shareCode && publishRes.json?.template?.isPublic === true,
  JSON.stringify(publishRes.json?.template?.code),
);

const publicAfter = await call('/api/templates/public', { token: B });
check(
  'опубликованный шаблон виден другим',
  publicAfter.json?.templates?.some((t) => t.code === shareCode && t.ownerName),
  JSON.stringify(publicAfter.json?.templates?.map((t) => t.code)),
);

const foreignRemove = await call('/api/templates/remove', {
  method: 'POST',
  token: B,
  body: { id: shareId },
});
check('чужой шаблон нельзя снять с публикации', foreignRemove.status === 403, String(foreignRemove.status));

const unpublishRes = await call('/api/templates/remove', {
  method: 'POST',
  token: A,
  body: { id: shareId, mode: 'unpublish' },
});
check(
  'владелец снимает шаблон с публикации',
  unpublishRes.status === 200 && unpublishRes.json?.template?.isPublic === false,
  JSON.stringify(unpublishRes.json?.template?.isPublic),
);

const publicFinal = await call('/api/templates/public', { token: B });
check(
  'после снятия шаблон исчез из общей библиотеки',
  !publicFinal.json?.templates?.some((t) => t.code === shareCode),
);

const importAfterUnpublish = await call('/api/templates/import', {
  method: 'POST',
  token: B,
  body: { code: shareCode },
});
check(
  'ссылка-приглашение работает и после снятия с публикации',
  importAfterUnpublish.status === 200 && importAfterUnpublish.json?.template?.code === shareCode,
);

const invalidTemplate = await call('/api/templates/share', {
  method: 'POST',
  token: A,
  body: { template: { title: 'Без упражнений' } },
});
check('шаблон без упражнений отклоняется', invalidTemplate.status === 400, String(invalidTemplate.status));

// 10b. Договор дисциплины: создание, приглашение, подтверждение другом
const contractText = 'Я обязуюсь тренироваться 4 раза в неделю и спать не меньше 7 часов.';
const shortContract = await call('/api/discipline/contracts/create', {
  method: 'POST', token: A, body: { text: 'мало', friendName: 'Боб' },
});
check('слишком короткий договор отклоняется', shortContract.status === 400, String(shortContract.status));

const contractCreate = await call('/api/discipline/contracts/create', {
  method: 'POST', token: A, body: { text: contractText, friendName: 'Боб' },
});
const contract = contractCreate.json?.contract;
check(
  'договор создан и получил dc_-ссылку',
  contractCreate.status === 200 &&
    /^[A-Z0-9]{6,12}$/.test(contract?.inviteCode || '') &&
    String(contract?.inviteLink || '').includes(`start=dc_${contract?.inviteCode}`),
  JSON.stringify({ status: contractCreate.status, code: contract?.inviteCode, link: contract?.inviteLink }),
);
check(
  'создатель ждёт подтверждения и не может подтвердить сам',
  contract?.status === 'pending' && contract?.mySide === 'owner' && contract?.canAccept === false && contract?.canDecline === false,
  JSON.stringify({ status: contract?.status, side: contract?.mySide, accept: contract?.canAccept }),
);
check(
  'создатель видит договор в своём списке',
  (await call('/api/discipline/contracts', { token: A })).json?.contracts?.some((item) => item.id === contract.id),
);
check(
  'друг не видит чужой договор в списке до подтверждения',
  !(await call('/api/discipline/contracts', { token: B })).json?.contracts?.some((item) => item.id === contract.id),
);

const inviteView = await call(`/api/discipline/contracts/invite/dc_${contract.inviteCode}`, { token: B });
check(
  'друг открывает приглашение, но договор ещё не активен',
  inviteView.status === 200 &&
    inviteView.json?.contract?.status === 'pending' &&
    inviteView.json?.contract?.canAccept === true &&
    inviteView.json?.contract?.canDecline === true,
  JSON.stringify({ status: inviteView.json?.contract?.status, accept: inviteView.json?.contract?.canAccept }),
);
const ownerInviteView = await call(`/api/discipline/contracts/invite/${contract.inviteCode}`, { token: A });
check(
  'автор по своей ссылке не получает кнопку подтверждения',
  ownerInviteView.status === 200 && ownerInviteView.json?.contract?.isOwner === true && ownerInviteView.json?.contract?.canAccept === false,
  JSON.stringify({ owner: ownerInviteView.json?.contract?.isOwner, accept: ownerInviteView.json?.contract?.canAccept }),
);
const unknownInvite = await call('/api/discipline/contracts/invite/NOPE0000', { token: B });
check('несуществующий код договора = 404', unknownInvite.status === 404, String(unknownInvite.status));

const acceptContract = await call('/api/discipline/contracts/join', {
  method: 'POST', token: B, body: { inviteCode: contract.inviteCode },
});
check(
  'друг подтвердил договор',
  acceptContract.status === 200 &&
    acceptContract.json?.contract?.status === 'active' &&
    acceptContract.json?.contract?.mySide === 'friend' &&
    Boolean(acceptContract.json?.contract?.friendAcceptedAt),
  JSON.stringify({ status: acceptContract.json?.contract?.status, side: acceptContract.json?.contract?.mySide }),
);
const ownerContracts = await call('/api/discipline/contracts', { token: A });
const ownerContract = ownerContracts.json?.contracts?.find((item) => item.id === contract.id);
check(
  'автор видит подтверждение и имя друга',
  ownerContract?.status === 'active' &&
    ownerContract?.friendName === 'Dev bob' &&
    Boolean(ownerContract?.friendAcceptedAt),
  JSON.stringify({ status: ownerContract?.status, friend: ownerContract?.friendName }),
);
check(
  'подтверждённый договор виден другу в его списке',
  (await call('/api/discipline/contracts', { token: B })).json?.contracts?.some((item) => item.id === contract.id),
);

const thirdJoin = await call('/api/discipline/contracts/join', {
  method: 'POST', token: thirdUser.json.token, body: { inviteCode: contract.inviteCode },
});
check('третий участник не может перехватить договор (409)', thirdJoin.status === 409, String(thirdJoin.status));
const friendCancel = await call('/api/discipline/contracts/cancel', {
  method: 'POST', token: B, body: { id: contract.id },
});
check('друг не может отменить договор автора (403)', friendCancel.status === 403, String(friendCancel.status));
const ownerCancel = await call('/api/discipline/contracts/cancel', {
  method: 'POST', token: A, body: { id: contract.id },
});
check(
  'автор отменяет договор',
  ownerCancel.status === 200 && ownerCancel.json?.contract?.status === 'cancelled',
  ownerCancel.json?.contract?.status,
);
const joinCancelled = await call('/api/discipline/contracts/join', {
  method: 'POST', token: thirdUser.json.token, body: { inviteCode: contract.inviteCode },
});
check('отменённый договор нельзя подтвердить (409)', joinCancelled.status === 409, String(joinCancelled.status));

const secondContract = await call('/api/discipline/contracts/create', {
  method: 'POST', token: A, body: { text: contractText, friendName: 'Кэрол' },
});
const declined = await call('/api/discipline/contracts/decline', {
  method: 'POST', token: thirdUser.json.token, body: { inviteCode: secondContract.json?.contract?.inviteCode },
});
check(
  'друг может отклонить договор',
  declined.status === 200 && declined.json?.contract?.status === 'declined',
  declined.json?.contract?.status,
);
const declineAgain = await call('/api/discipline/contracts/decline', {
  method: 'POST', token: thirdUser.json.token, body: { inviteCode: secondContract.json?.contract?.inviteCode },
});
check('повторное отклонение уже неактуально (409)', declineAgain.status === 409, String(declineAgain.status));
const joinDeclined = await call('/api/discipline/contracts/join', {
  method: 'POST', token: B, body: { inviteCode: secondContract.json?.contract?.inviteCode },
});
check('отклонённый договор нельзя подтвердить (409)', joinDeclined.status === 409, String(joinDeclined.status));

// 11. Валидация initData (настоящая подпись)
const goodInit = await call('/api/auth/telegram', { method: 'POST', body: { initData: 'user=%7B%22id%22%3A1%7D&auth_date=1&hash=' + 'a'.repeat(64) } });
check('фальшивый initData с корректным форматом hash = 401', goodInit.status === 401, goodInit.json?.error);

// 11. Корректно подписанный initData должен проходить.
// Токен берём из окружения, затем из .env, если файл есть. Без токена — честный SKIP:
// отсутствие .env не должно выглядеть как регрессия API.
const { createHmac } = await import('node:crypto');
const fs = await import('node:fs');
const readEnvFile = (key) => {
  try {
    if (!fs.existsSync('.env')) return '';
    const line = fs.readFileSync('.env', 'utf-8').split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
    return line ? line.slice(key.length + 1).trim() : '';
  } catch {
    return '';
  }
};
const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim() || readEnvFile('TELEGRAM_BOT_TOKEN');
let realLogin = null;
if (!botToken) {
  console.log('SKIP  TELEGRAM_BOT_TOKEN не задан — подписанный initData и доставка уведомлений пропущены');
} else {
  const tgUser = JSON.stringify({ id: 777001, first_name: 'Иван', username: 'ivan_test' });
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'AAAtest', user: tgUser };
  const dataCheckString = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  const signedInit = new URLSearchParams({ ...fields, hash }).toString();
  realLogin = await call('/api/auth/telegram', { method: 'POST', body: { initData: signedInit } });
  check('корректная подпись initData принята', realLogin.status === 200 && realLogin.json.userId === 'tg:777001', JSON.stringify({ status: realLogin.status, userId: realLogin.json?.userId, error: realLogin.json?.error }));
  check('в сессии есть имя из Telegram', !!realLogin.json.token);

  // 12. Просроченный initData (auth_date = 3 дня назад) отклоняется
  const oldFields = { ...fields, auth_date: String(Math.floor(Date.now() / 1000) - 3 * 86400) };
  const oldCheck = Object.keys(oldFields).sort().map((k) => `${k}=${oldFields[k]}`).join('\n');
  const oldHash = createHmac('sha256', secretKey).update(oldCheck).digest('hex');
  const expired = await call('/api/auth/telegram', { method: 'POST', body: { initData: new URLSearchParams({ ...oldFields, hash: oldHash }).toString() } });
  check('просроченный initData (3 дня) = 401', expired.status === 401, expired.json?.error);
}

// 13. Планировщик напоминаний закрыт секретом.
// Полная проверка требует запуска сервера с CRON_SECRET=test-cron-secret.
const notifyNoSecret = await call('/api/notifications/run');
if (notifyNoSecret.status === 503) {
  console.log('SKIP  планировщик напоминаний выключен (CRON_SECRET не задан на сервере)');
} else {
  check('планировщик без секрета = 401', notifyNoSecret.status === 401, String(notifyNoSecret.status));
  const notifyWrong = await call('/api/notifications/run?key=wrong-secret');
  check('планировщик с неверным секретом = 401', notifyWrong.status === 401, String(notifyWrong.status));
  const notifyDry = await call('/api/notifications/run?dryRun=1&key=test-cron-secret');
  check(
    'планировщик с верным секретом отвечает (dry-run)',
    notifyDry.status === 200 && notifyDry.json?.dryRun === true && Array.isArray(notifyDry.json?.due),
    JSON.stringify({ status: notifyDry.status, checked: notifyDry.json?.checkedUsers, due: notifyDry.json?.due?.length }),
  );
}

// 13. Проверка доставки уведомлений: dev-пользователю нельзя, реальному — уходит в Telegram
const notifyTestDev = await call('/api/notifications/test', { method: 'POST', token: A });
check(
  'проверка уведомлений недоступна вне Telegram (dev)',
  notifyTestDev.status === 400 && notifyTestDev.json?.delivered === false,
  JSON.stringify(notifyTestDev.json),
);
const notifyTestUnAuth = await call('/api/notifications/test', { method: 'POST' });
check('проверка уведомлений требует авторизации', notifyTestUnAuth.status === 401, String(notifyTestUnAuth.status));
if (realLogin) {
  const notifyTestReal = await call('/api/notifications/test', { method: 'POST', token: realLogin.json.token });
  check(
    'для реального пользователя попытка отправки доходит до Telegram',
    notifyTestReal.status === 502 && notifyTestReal.json?.delivered === false && /Telegram/i.test(notifyTestReal.json?.error || ''),
    JSON.stringify(notifyTestReal.json),
  );
} else {
  console.log('SKIP  доставка уведомлений: нет TELEGRAM_BOT_TOKEN');
}

// 14. Пакетная проверка заметок: авторизация и валидация без вызова ИИ
const batchNoAuth = await call('/api/knowledge/verify-batch', {
  method: 'POST',
  body: { notes: [{ id: 'n1', title: 'Т', content: 'Текст' }] },
});
check('батч-проверка заметок без токена = 401', batchNoAuth.status === 401, String(batchNoAuth.status));

const batchEmpty = await call('/api/knowledge/verify-batch', {
  method: 'POST',
  token: A,
  body: { notes: [] },
});
check(
  'пустой батч заметок отклоняется (400)',
  batchEmpty.status === 400 && batchEmpty.json?.error === 'empty_batch',
  JSON.stringify(batchEmpty.json),
);

const batchTooMany = await call('/api/knowledge/verify-batch', {
  method: 'POST',
  token: A,
  body: {
    notes: Array.from({ length: 6 }, (_, index) => ({
      id: `n${index}`,
      title: `Заметка ${index}`,
      content: 'Текст',
    })),
  },
});
check(
  'батч больше 5 заметок отклоняется (400)',
  batchTooMany.status === 400 && batchTooMany.json?.error === 'too_many_notes',
  JSON.stringify(batchTooMany.json),
);

const batchInvalid = await call('/api/knowledge/verify-batch', {
  method: 'POST',
  token: A,
  body: {
    notes: [
      { id: '', title: 'Без id', content: 'Текст' },
      { id: 'n_empty', title: '', content: '' },
      { id: 'n_long', title: 'Длинная', content: 'x'.repeat(12001) },
    ],
  },
});
const batchInvalidResults = batchInvalid.json?.results || [];
check(
  'батч-эндпоинт возвращает results с ошибками по каждой заметке',
  batchInvalid.status === 200 &&
    Array.isArray(batchInvalidResults) &&
    batchInvalidResults.length === 3 &&
    batchInvalidResults[0].ok === false &&
    batchInvalidResults[0].error === 'missing_id' &&
    batchInvalidResults[1].id === 'n_empty' &&
    batchInvalidResults[1].ok === false &&
    batchInvalidResults[1].error === 'empty_note' &&
    batchInvalidResults[2].id === 'n_long' &&
    batchInvalidResults[2].ok === false &&
    batchInvalidResults[2].error === 'too_long',
  JSON.stringify(batchInvalidResults),
);

// 14. Лаборатория: исследования, свои показатели и ИИ-эндпоинты
const expNoAuth = await call('/api/experiments');
check('GET /api/experiments без токена = 401', expNoAuth.status === 401, String(expNoAuth.status));

const expBad = await call('/api/experiments', {
  method: 'POST',
  token: A,
  body: { title: '   ', dependentMetric: null },
});
check('POST /api/experiments с мусором = 400', expBad.status === 400 && expBad.json?.error === 'invalid_experiment', JSON.stringify(expBad.json));

const expPayload = {
  id: 'exp_smoke_1',
  title: '  Сон и жим  ',
  hypothesis: 'Если сплю 7+ часов, жим идёт легче',
  design: 'ab',
  status: 'active',
  startDate: '2026-03-01',
  durationDays: 14,
  baselineDays: 7,
  bundleId: 'bnd_smoke',
  bundleTitle: '  Пакет smoke  ',
  seriesId: 'ser_smoke',
  seriesTitle: 'Серия smoke',
  attemptNumber: 1,
  dependentMetric: {
    id: 'em_out',
    name: 'Жим лёжа',
    unit: 'кг',
    valueType: 'number',
    type: 'strength',
    source: { kind: 'app', sourceId: 'exercise.one_rep_max', exercise: 'Жим лёжа' },
  },
  independentMetrics: [
    {
      id: 'em_f',
      name: 'Сон',
      unit: 'ч',
      valueType: 'number',
      type: 'sleep',
      source: { kind: 'app', sourceId: 'sleep.duration' },
    },
  ],
  dailyLogs: {
    '2026-03-01': { date: '2026-03-01', outcomeValue: 80, factorValues: { em_f: 7.5 }, notes: 'ок', confounders: ['poor_sleep', 'bad'] },
    'not-a-date': { outcomeValue: 999 },
  },
};
const expCreated = await call('/api/experiments', {
  method: 'POST',
  token: A,
  body: { experiment: expPayload },
});
const savedExp = expCreated.json?.experiment || {};
check(
  'POST /api/experiments нормализует и сохраняет',
  expCreated.status === 200 &&
    savedExp.id === 'exp_smoke_1' &&
    savedExp.title === 'Сон и жим' &&
    Array.isArray(savedExp.phases) &&
    savedExp.phases.length > 0 &&
    Object.keys(savedExp.dailyLogs || {}).join(',') === '2026-03-01',
  JSON.stringify({ status: expCreated.status, title: savedExp.title, logs: Object.keys(savedExp.dailyLogs || {}), phases: savedExp.phases?.length }),
);
check(
  'POST /api/experiments сохраняет пакет, серию и исказители дня',
  savedExp.bundleId === 'bnd_smoke' &&
    savedExp.bundleTitle === 'Пакет smoke' &&
    savedExp.seriesId === 'ser_smoke' &&
    savedExp.attemptNumber === 1 &&
    savedExp.dailyLogs?.['2026-03-01']?.confounders?.join(',') === 'poor_sleep',
  JSON.stringify({ b: savedExp.bundleTitle, s: savedExp.seriesId, a: savedExp.attemptNumber, c: savedExp.dailyLogs?.['2026-03-01']?.confounders }),
);

const expListA = await call('/api/experiments', { token: A });
check(
  'GET /api/experiments возвращает своё исследование',
  expListA.status === 200 && expListA.json?.experiments?.some((e) => e.id === 'exp_smoke_1' && e.title === 'Сон и жим'),
);
const expListB = await call('/api/experiments', { token: B });
check('чужое исследование не видно', expListB.status === 200 && !expListB.json?.experiments?.some((e) => e.id === 'exp_smoke_1'));

const expDeleteForeign = await call('/api/experiments/exp_smoke_1', { method: 'DELETE', token: B });
check('удалить чужое исследование нельзя (404)', expDeleteForeign.status === 404, String(expDeleteForeign.status));
const expDeleteOwn = await call('/api/experiments/exp_smoke_1', { method: 'DELETE', token: A });
check('владелец удаляет исследование', expDeleteOwn.status === 200 && expDeleteOwn.json?.success === true, JSON.stringify(expDeleteOwn.json));
const expDeleteAgain = await call('/api/experiments/exp_smoke_1', { method: 'DELETE', token: A });
check('повторное удаление исследования = 404', expDeleteAgain.status === 404, String(expDeleteAgain.status));
const expAfterDelete = await call('/api/experiments', { token: A });
check('удалённое исследование исчезло из списка', !expAfterDelete.json?.experiments?.some((e) => e.id === 'exp_smoke_1'));

const metricNoAuth = await call('/api/custom-metrics');
check('GET /api/custom-metrics без токена = 401', metricNoAuth.status === 401, String(metricNoAuth.status));
const metricBad = await call('/api/custom-metrics', { method: 'POST', token: A, body: { name: '' } });
check('POST /api/custom-metrics без имени = 400', metricBad.status === 400 && metricBad.json?.error === 'invalid_metric', JSON.stringify(metricBad.json));

const metricCreated = await call('/api/custom-metrics', {
  method: 'POST',
  token: A,
  body: {
    metric: {
      id: 'cm_smoke_1',
      name: 'Боль в плече',
      trackingType: 'scale_1_10',
      values: {
        '2026-03-01': { date: '2026-03-01', value: 4 },
        bad: { date: 'bad', value: 10 },
      },
    },
  },
});
const savedMetric = metricCreated.json?.metric || {};
check(
  'POST /api/custom-metrics нормализует значения',
  metricCreated.status === 200 &&
    savedMetric.id === 'cm_smoke_1' &&
    savedMetric.name === 'Боль в плече' &&
    savedMetric.trackingType === 'scale_1_10' &&
    Object.keys(savedMetric.values || {}).join(',') === '2026-03-01',
  JSON.stringify({ status: metricCreated.status, type: savedMetric.trackingType, values: Object.keys(savedMetric.values || {}) }),
);
const metricListA = await call('/api/custom-metrics', { token: A });
check('GET /api/custom-metrics возвращает свой показатель', metricListA.json?.customMetrics?.some((m) => m.id === 'cm_smoke_1'));
const metricListB = await call('/api/custom-metrics', { token: B });
check('чужой показатель не виден', !metricListB.json?.customMetrics?.some((m) => m.id === 'cm_smoke_1'));
const metricDeleteForeign = await call('/api/custom-metrics/cm_smoke_1', { method: 'DELETE', token: B });
check('чужой показатель нельзя удалить (404)', metricDeleteForeign.status === 404, String(metricDeleteForeign.status));
const metricDeleteOwn = await call('/api/custom-metrics/cm_smoke_1', { method: 'DELETE', token: A });
check('владелец удаляет показатель', metricDeleteOwn.status === 200 && metricDeleteOwn.json?.success === true, JSON.stringify(metricDeleteOwn.json));
const metricAfterDelete = await call('/api/custom-metrics', { token: A });
check('удалённый показатель исчез из списка', !metricAfterDelete.json?.customMetrics?.some((m) => m.id === 'cm_smoke_1'));

const labAiNoAuth = await call('/api/ai/lab', { method: 'POST', body: { message: 'привет' } });
check('POST /api/ai/lab без токена = 401', labAiNoAuth.status === 401, String(labAiNoAuth.status));
const labAiEmpty = await call('/api/ai/lab', { method: 'POST', token: A, body: { message: '   ' } });
check('POST /api/ai/lab без текста = 400', labAiEmpty.status === 400 && labAiEmpty.json?.error === 'message_required', JSON.stringify(labAiEmpty.json));
const labAiLong = await call('/api/ai/lab', { method: 'POST', token: A, body: { message: 'x'.repeat(4001) } });
check('POST /api/ai/lab со слишком длинным текстом = 413', labAiLong.status === 413 && labAiLong.json?.error === 'message_too_long', String(labAiLong.status));

const analyzeNoAuth = await call('/api/ai/experiment-analyze', { method: 'POST', body: {} });
check('POST /api/ai/experiment-analyze без токена = 401', analyzeNoAuth.status === 401, String(analyzeNoAuth.status));
const analyzeBad = await call('/api/ai/experiment-analyze', { method: 'POST', token: A, body: { experiment: { title: '' } } });
check('POST /api/ai/experiment-analyze без данных = 400', analyzeBad.status === 400, JSON.stringify(analyzeBad.json));
const analyzeEmpty = await call('/api/ai/experiment-analyze', {
  method: 'POST',
  token: A,
  body: {
    experiment: {
      id: 'exp_empty',
      title: 'Пустое',
      startDate: '2026-03-01',
      durationDays: 7,
      dependentMetric: { id: 'em_o', name: 'Жим', unit: 'кг', valueType: 'number' },
    },
  },
});
const analyzed = analyzeEmpty.json || {};
check(
  'разбор без замеров даёт честное «данных пока мало» без вызова ИИ',
  analyzeEmpty.status === 200 &&
    analyzed.aiProvider === 'heuristic' &&
    analyzed.aiAvailable === false &&
    analyzed.verdict === 'insufficient' &&
    /мало/i.test(analyzed.summary || '') &&
    !/8[,.]5\s*%|\+?4[,.]2\s*%/.test(analyzed.summary || ''),
  JSON.stringify({ status: analyzeEmpty.status, provider: analyzed.aiProvider, verdict: analyzed.verdict, summary: String(analyzed.summary || '').slice(0, 160) }),
);

// 14b. Серия попыток, исказители, темы «Что проверить?» и подсказки по исказителям
const seriesAttempt1 = {
  id: 'exp_smoke_s1',
  title: 'Сон и сила · попытка 1',
  hypothesis: 'Больше сна — выше сила',
  design: 'continuous',
  status: 'active',
  startDate: '2026-03-01',
  durationDays: 5,
  seriesId: 'ser_smoke_test',
  seriesTitle: 'Сон → сила',
  attemptNumber: 1,
  bundleId: 'bnd_smoke_test',
  bundleTitle: 'Пакет сна',
  dependentMetric: { id: 'em_out_s', name: 'Сила', unit: 'кг', valueType: 'number', type: 'performance' },
  independentMetrics: [
    { id: 'em_f_sleep', name: 'Сон', unit: 'ч', valueType: 'number', type: 'sleep' },
    { id: 'em_f_stress', name: 'Стресс', unit: 'баллы (1–10)', valueType: 'scale', type: 'mental', lowerBetter: true },
  ],
  dailyLogs: {
    '2026-03-01': { dependentValue: 10, independentValues: { em_f_sleep: 6, em_f_stress: 4 } },
    '2026-03-02': { dependentValue: 11, independentValues: { em_f_sleep: 7, em_f_stress: 3 } },
    '2026-03-03': { dependentValue: 12, independentValues: { em_f_sleep: 8, em_f_stress: 3 } },
    '2026-03-04': { dependentValue: 13, independentValues: { em_f_sleep: 7, em_f_stress: 2 } },
    '2026-03-05': { dependentValue: 14, independentValues: { em_f_sleep: 8, em_f_stress: 2 } },
  },
};
const seriesAttempt2 = {
  ...seriesAttempt1,
  id: 'exp_smoke_s2',
  title: 'Сон и сила · попытка 2',
  startDate: '2026-03-08',
  repeatOf: 'exp_smoke_s1',
  attemptNumber: 2,
  changeNote: 'Добавил вечернюю прогулку',
  dailyLogs: {
    '2026-03-08': {
      dependentValue: 14,
      independentValues: { em_f_sleep: 5.5, em_f_stress: 8 },
      confounders: ['stress', 'poor_sleep'],
    },
    '2026-03-09': { dependentValue: 15, independentValues: { em_f_sleep: 5, em_f_stress: 9 } },
    '2026-03-10': { dependentValue: 16, independentValues: { em_f_sleep: 8, em_f_stress: 2 } },
    '2026-03-11': { dependentValue: 17, independentValues: { em_f_sleep: 7, em_f_stress: 2 } },
    '2026-03-12': { dependentValue: 18, independentValues: { em_f_sleep: 8, em_f_stress: 1 } },
  },
};
for (const payload of [seriesAttempt1, seriesAttempt2]) {
  const savedSeries = await call('/api/experiments', { method: 'POST', token: A, body: { experiment: payload } });
  check(
    `POST /api/experiments сохраняет серию: ${payload.id}`,
    savedSeries.status === 200 &&
      savedSeries.json?.experiment?.seriesId === 'ser_smoke_test' &&
      savedSeries.json?.experiment?.attemptNumber === payload.attemptNumber &&
      savedSeries.json?.experiment?.bundleTitle === 'Пакет сна',
    JSON.stringify({ status: savedSeries.status, sid: savedSeries.json?.experiment?.seriesId, an: savedSeries.json?.experiment?.attemptNumber }),
  );
}

const analyzeRegular = await call('/api/ai/experiment-analyze', {
  method: 'POST',
  token: A,
  body: { experiment: seriesAttempt2, today: '2026-03-13' },
});
check(
  'обычный разбор попытки: kind=experiment без сравнения серии',
  analyzeRegular.status === 200 &&
    analyzeRegular.json?.kind === 'experiment' &&
    analyzeRegular.json?.seriesComparison === undefined,
  JSON.stringify({ status: analyzeRegular.status, kind: analyzeRegular.json?.kind, hasSeries: Boolean(analyzeRegular.json?.seriesComparison) }),
);

const analyzeSeries = await call('/api/ai/experiment-analyze', {
  method: 'POST',
  token: A,
  body: {
    experiment: seriesAttempt2,
    kind: 'series',
    seriesAttempts: [seriesAttempt1],
    today: '2026-03-13',
  },
});
const seriesJson = analyzeSeries.json || {};
check(
  'разбор серии: kind=series, сравнение попыток и дельта среднего',
  analyzeSeries.status === 200 &&
    seriesJson.kind === 'series' &&
    seriesJson.aiAvailable === false &&
    seriesJson.aiProvider === 'heuristic' &&
    seriesJson.seriesComparison?.attempts?.length === 2 &&
    seriesJson.seriesComparison?.deltas?.[0]?.outcomeMeanDelta === 4 &&
    seriesJson.seriesComparison?.protocolChanges?.length === 1 &&
    seriesJson.seriesComparison.protocolChanges[0].changeNote === 'Добавил вечернюю прогулку' &&
    seriesJson.seriesComparison?.hypotheses?.some((text) => text.includes('изменилось на +4')) &&
    seriesJson.verdict === 'unclear',
  JSON.stringify({
    status: analyzeSeries.status,
    kind: seriesJson.kind,
    delta: seriesJson.seriesComparison?.deltas?.[0]?.outcomeMeanDelta,
    changes: seriesJson.seriesComparison?.protocolChanges?.length,
    verdict: seriesJson.verdict,
    summary: String(seriesJson.summary || '').slice(0, 200),
  }),
);
check(
  'разбор серии: исказители и расчёт без явных исказителей',
  seriesJson.stats?.confounders?.days === 1 &&
    seriesJson.stats?.confounders?.totalMarks === 2 &&
    seriesJson.stats?.sensitivity?.excludedDays === 1 &&
    seriesJson.stats?.sensitivity?.outcomeN === 4 &&
    seriesJson.stats?.sensitivity?.insufficientData === true &&
    seriesJson.stats?.flags?.includes('confounders_present') &&
    seriesJson.stats?.flags?.includes('sensitivity_insufficient') &&
    Array.isArray(seriesJson.warnings) &&
    seriesJson.warnings.some((text) => /исказител/i.test(text)),
  JSON.stringify({ conf: seriesJson.stats?.confounders, sens: seriesJson.stats?.sensitivity, flags: seriesJson.stats?.flags }),
);

const labAiNoKey = await call('/api/ai/lab', {
  method: 'POST',
  token: A,
  body: { message: 'Хочу проверить сон и силу', bundleTitle: 'Пакет сна', ideas: ['idea_sauna_sleep'] },
});
check(
  'POST /api/ai/lab без ключей ИИ = 503 ai_unavailable',
  labAiNoKey.status === 503 && labAiNoKey.json?.error === 'ai_unavailable',
  JSON.stringify({ status: labAiNoKey.status, error: labAiNoKey.json?.error }),
);

const ideasEmpty = await call('/api/ai/lab/ideas', { method: 'POST', token: A, body: { interests: '   ' } });
check(
  'POST /api/ai/lab/ideas без интересов = 400',
  ideasEmpty.status === 400 && ideasEmpty.json?.error === 'interests_required',
  JSON.stringify({ status: ideasEmpty.status, error: ideasEmpty.json?.error }),
);
const ideasLong = await call('/api/ai/lab/ideas', {
  method: 'POST',
  token: A,
  body: { interests: 'сон и сила '.repeat(200) },
});
check(
  'POST /api/ai/lab/ideas со слишком длинными интересами = 413',
  ideasLong.status === 413 && ideasLong.json?.error === 'interests_too_long',
  JSON.stringify({ status: ideasLong.status, error: ideasLong.json?.error }),
);
const ideasRes = await call('/api/ai/lab/ideas', {
  method: 'POST',
  token: A,
  body: { interests: 'сауна и сон', limit: 4 },
});
const ideasJson = ideasRes.json || {};
check(
  'POST /api/ai/lab/ideas без ИИ отдаёт каталог (200, aiAvailable=false)',
  ideasRes.status === 200 &&
    ideasJson.aiAvailable === false &&
    ideasJson.aiProvider === 'catalog' &&
    ideasJson.count === 4 &&
    ideasJson.ideas?.length === 4 &&
    ideasJson.ideas[0]?.id === 'idea_sauna_sleep' &&
    ideasJson.ideas[0]?.categoryLabel &&
    ideasJson.note &&
    ideasJson.disclaimer,
  JSON.stringify({ status: ideasRes.status, count: ideasJson.count, first: ideasJson.ideas?.[0]?.id, provider: ideasJson.aiProvider }),
);
const ideasText = JSON.stringify(ideasJson.ideas || []);
check(
  'каталог тем без выдуманных процентов, ссылок и «доказано»',
  !/доказано/i.test(ideasText) && !/pubmed|https?:\/\//i.test(ideasText) && !/\d+\s*%/.test(ideasText),
  ideasText.match(/доказано|pubmed|https?:\/\/|\d+\s*%/i)?.[0] || 'чисто',
);

const confInvalidDate = await call('/api/ai/lab/confounders', {
  method: 'POST',
  token: A,
  body: { date: '2026-13-45', notes: 'был стресс' },
});
check(
  'POST /api/ai/lab/confounders с плохой датой = 400 invalid_date',
  confInvalidDate.status === 400 && confInvalidDate.json?.error === 'invalid_date',
  JSON.stringify({ status: confInvalidDate.status, error: confInvalidDate.json?.error }),
);
const confMissing = await call('/api/ai/lab/confounders', {
  method: 'POST',
  token: A,
  body: { experimentId: 'exp_smoke_s2', date: '2026-03-20' },
});
check(
  'POST /api/ai/lab/confounders без данных = 400 missing_data',
  confMissing.status === 400 && confMissing.json?.error === 'missing_data',
  JSON.stringify({ status: confMissing.status, error: confMissing.json?.error }),
);

const beforeConfounders = await call('/api/experiments', { token: A });
const confNotes = await call('/api/ai/lab/confounders', {
  method: 'POST',
  token: A,
  body: {
    experimentId: 'exp_smoke_s2',
    date: '2026-03-08',
    notes: 'Простыл, не выспался, был сильный стресс',
  },
});
const confNotesJson = confNotes.json || {};
const confNotesIds = (confNotesJson.suggestions || []).map((item) => item.id);
check(
  'POST /api/ai/lab/confounders по заметке находит простуду, недосып и стресс',
  confNotes.status === 200 &&
    confNotesJson.aiAvailable === false &&
    confNotesJson.aiProvider === 'heuristic' &&
    confNotesJson.date === '2026-03-08' &&
    ['cold', 'poor_sleep', 'stress'].every((id) => confNotesIds.includes(id)) &&
    confNotesJson.suggestions.every((item) => item.id && item.label && item.shortLabel && item.hint && item.question) &&
    confNotesJson.questions?.length === confNotesJson.suggestions?.length &&
    confNotesJson.suggestions.find((item) => item.id === 'cold')?.question.includes('простуд') &&
    /не сохраняется/.test(confNotesJson.note || '') &&
    confNotesJson.disclaimer,
  JSON.stringify({ status: confNotes.status, ids: confNotesIds, provider: confNotesJson.aiProvider }),
);
const confValues = await call('/api/ai/lab/confounders', {
  method: 'POST',
  token: A,
  body: { experimentId: 'exp_smoke_s2', date: '2026-03-09' },
});
const confValuesIds = (confValues.json?.suggestions || []).map((item) => item.id);
check(
  'POST /api/ai/lab/confounders по значениям: сон 5 ч → недосып, стресс 9 → стресс',
  confValues.status === 200 &&
    confValuesIds.includes('poor_sleep') &&
    confValuesIds.includes('stress') &&
    !confValuesIds.includes('cold'),
  JSON.stringify({ status: confValues.status, ids: confValuesIds }),
);
const afterConfounders = await call('/api/experiments', { token: A });
check(
  'POST /api/ai/lab/confounders ничего не сохраняет в исследования',
  afterConfounders.status === 200 &&
    JSON.stringify(beforeConfounders.json?.experiments) === JSON.stringify(afterConfounders.json?.experiments),
  'изменились данные исследований',
);

console.log(`\n${failures === 0 ? 'ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ' : `ПРОВАЛОВ: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
