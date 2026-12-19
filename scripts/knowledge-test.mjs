/**
 * Проверки базы знаний: нормализация, поиск, история, напоминания,
 * разбор ответа ИИ и серверная доставка в Telegram.
 * Запуск: npm run test:knowledge
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) failures += 1;
};

const projectRoot = process.cwd();
const outDir = path.join(projectRoot, '.tmp-knowledge');
fs.rmSync(outDir, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [
    path.join(projectRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
    '--outDir', outDir,
    '--module', 'commonjs',
    '--target', 'es2022',
    '--moduleResolution', 'node',
    '--esModuleInterop',
    '--skipLibCheck',
    '--lib', 'es2022,dom',
    '--rootDir', 'src',
    'src/lib/knowledgeBase.ts',
  ],
  { stdio: 'inherit' },
);
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }), 'utf-8');

const require_ = createRequire(import.meta.url);
const kb = require_(path.join(outDir, 'lib', 'knowledgeBase.js'));

/* ------------------------------------------------------------------ */
/* 1. Нормализация заметок                                             */
/* ------------------------------------------------------------------ */

const empty = kb.emptyKnowledgeNote({
  title: '  Сауна  ',
  content: 'Текст',
  tags: ['#сауна', 'сауна', 'вода', ''],
  sources: [{ title: 'PubMed', url: 'https://pubmed.ncbi.nlm.nih.gov/1/' }],
});
check('заметка получает id и даты', Boolean(empty.id) && Boolean(empty.createdAt));
check('теги очищаются от # и дублей', empty.tags.join(',') === 'сауна,вода', JSON.stringify(empty.tags));
check('источник сохраняется', empty.sources.length === 1 && empty.sources[0].title === 'PubMed');

const fromContent = kb.normalizeKnowledgeNote({
  content: 'Первая строка\nВторая строка',
  category: 'unknown',
  status: 'unknown',
  tags: ['#x'],
  sources: [
    { title: 'Статья', url: 'javascript:alert(1)', pmid: 'abc', doi: 'not-a-doi' },
    { title: '' },
  ],
});
check('заголовок берётся из первой строки', fromContent?.title === 'Первая строка', fromContent?.title);
check('неизвестная категория становится other', fromContent?.category === 'other');
check('неизвестный статус становится draft', fromContent?.status === 'draft');
check('опасная ссылка не сохраняется', fromContent?.sources[0]?.url === undefined);
check('некорректный PMID не сохраняется', fromContent?.sources[0]?.pmid === undefined);
check('пустая заметка отбрасывается', kb.normalizeKnowledgeNote({}) === null);

const validSource = kb.normalizeKnowledgeNote({
  title: 'Источник',
  sources: [{ title: 'EFSA', url: 'https://efsa.europa.eu', pmid: '12345678', doi: '10.1000/xyz123' }],
});
check('корректные PMID и DOI сохраняются', validSource?.sources[0]?.pmid === '12345678' && validSource?.sources[0]?.doi === '10.1000/xyz123');

/* ------------------------------------------------------------------ */
/* 2. История версий и откат                                           */
/* ------------------------------------------------------------------ */

let note = kb.emptyKnowledgeNote({ title: 'Версия 1', content: 'Старый текст' });
note = { ...note, content: 'Старый текст' };
const edited = kb.updateKnowledgeNote(note, { content: 'Новый текст' });
check('изменение создаёт ревизию', edited.revisions.length === 1 && edited.revisions[0].reason === 'edited');
check('ревизия хранит старый текст', edited.revisions[0].snapshot.content === 'Старый текст');

const noop = kb.updateKnowledgeNote(edited, { content: 'Новый текст' });
check('без изменений ревизия не плодится', noop.revisions.length === 1);

const restored = kb.restoreKnowledgeRevision(edited, edited.revisions[0].id);
check('откат возвращает старый текст', restored.content === 'Старый текст');
check('откат добавляет запись в историю', restored.revisions.length === 2 && restored.revisions[0].reason === 'restored');

/* ------------------------------------------------------------------ */
/* 3. Поиск, фильтры и счётчики                                        */
/* ------------------------------------------------------------------ */

const searchNote = kb.emptyKnowledgeNote({
  title: 'Сауна после тренировки',
  content: 'Нужно ещё воды',
  category: 'recovery',
  tags: ['вода', 'восстановление'],
  sources: [{ title: 'PubMed review' }],
});
check('поиск по заголовку', kb.noteMatchesQuery(searchNote, 'сауна'));
check('поиск по тексту с ё/е', kb.noteMatchesQuery(searchNote, 'еще'));
check('поиск по тегу', kb.noteMatchesQuery(searchNote, 'вода'));
check('поиск по источнику', kb.noteMatchesQuery(searchNote, 'pubmed'));

const pinned = { ...searchNote, id: 'n_pinned', pinned: true };
const archived = { ...searchNote, id: 'n_arch', archived: true };
const nutrition = kb.emptyKnowledgeNote({
  id: 'n_food',
  title: 'Углеводы',
  content: 'Перед тренировкой',
  category: 'nutrition',
  status: 'ai_checked',
});
const allNotes = [nutrition, archived, searchNote, pinned];
const active = kb.filterKnowledgeNotes(allNotes, {});
check('архивные заметки скрыты по умолчанию', active.every((item) => !item.archived));
check('закреплённая заметка сверху', active[0].id === 'n_pinned', active.map((item) => item.id).join(','));
check('фильтр по категории', kb.filterKnowledgeNotes(allNotes, { category: 'nutrition' }).length === 1);
check('фильтр по тегу', kb.filterKnowledgeNotes(allNotes, { tag: 'вода' }).length === 2);
check('фильтр по статусу', kb.filterKnowledgeNotes(allNotes, { status: 'ai_checked' }).length === 1);
check('просмотр архива', kb.filterKnowledgeNotes(allNotes, { archived: true }).length === 1);

const counts = kb.knowledgeCounts(allNotes);
check('счётчик активных заметок', counts.total === 3, JSON.stringify(counts));
check('счётчик проверенных', counts.checked === 1, JSON.stringify(counts));
check('счётчик архива', counts.archived === 1, JSON.stringify(counts));

const tags = kb.knowledgeTags(allNotes);
check('теги не включают архив', !tags.includes('архив') && tags.includes('вода'), JSON.stringify(tags));

/* ------------------------------------------------------------------ */
/* 4. Напоминания в приложении                                        */
/* ------------------------------------------------------------------ */

const reminderNote = kb.emptyKnowledgeNote({ id: 'note_1', title: 'Сауна', content: 'Текст' });
const archivedNote = kb.emptyKnowledgeNote({ id: 'note_arch', title: 'Архив', archived: true });

const normalizedReminder = kb.normalizeKnowledgeReminder({
  noteId: 'note_1',
  kind: 'weekdays',
  weekdays: [2, 2, 9, 0],
  time: '9:05',
  quietStart: '25:00',
});
check('weekdays очищаются и сортируются', normalizedReminder?.weekdays?.join(',') === '2', JSON.stringify(normalizedReminder?.weekdays));
check('время нормализуется', normalizedReminder?.time === '09:05', normalizedReminder?.time);
check('некорректные тихие часы отбрасываются', normalizedReminder?.quietStart === undefined);

const daily = {
  id: 'rem_daily',
  noteId: 'note_1',
  kind: 'daily',
  enabled: true,
  time: '09:00',
  quietStart: '23:00',
  quietEnd: '08:00',
  createdAt: '',
  updatedAt: '',
};
const tuesday0930 = new Date(2026, 2, 10, 9, 30);
const dueDaily = kb.getDueKnowledgeReminders([reminderNote], [daily], tuesday0930);
check('ежедневное напоминание приходит после времени', dueDaily.length === 1 && dueDaily[0].lateMinutes === 30);
check('ежедневное не приходит слишком поздно', kb.getDueKnowledgeReminders([reminderNote], [daily], new Date(2026, 2, 10, 14, 0)).length === 0);
check('тихие часы блокируют напоминание', kb.getDueKnowledgeReminders([reminderNote], [daily], new Date(2026, 2, 10, 7, 0)).length === 0);

const weekdayReminder = { ...daily, id: 'rem_wd', kind: 'weekdays', weekdays: [2] };
check('напоминание по вторникам приходит во вторник', kb.getDueKnowledgeReminders([reminderNote], [weekdayReminder], tuesday0930).length === 1);
const otherDay = { ...weekdayReminder, weekdays: [3] };
check('напоминание по средам не приходит во вторник', kb.getDueKnowledgeReminders([reminderNote], [otherDay], tuesday0930).length === 0);

const once = { ...daily, id: 'rem_once', kind: 'once', date: '2026-03-10' };
check('разовое напоминание срабатывает в дату', kb.getDueKnowledgeReminders([reminderNote], [once], tuesday0930).length === 1);
check('разовое не срабатывает в другую дату', kb.getDueKnowledgeReminders([reminderNote], [{ ...once, date: '2026-03-11' }], tuesday0930).length === 0);

const pre = { ...daily, id: 'rem_pre', kind: 'pre_workout', time: undefined };
check('pre_workout не показывается без фазы тренировки', kb.getDueKnowledgeReminders([reminderNote], [pre], tuesday0930).length === 0);
check('pre_workout показывается в фазе перед тренировкой', kb.getDueKnowledgeReminders([reminderNote], [pre], tuesday0930, { includeWorkoutPhase: true, phase: 'pre_workout' }).length === 1);
const post = { ...daily, id: 'rem_post', kind: 'post_workout', time: undefined };
check('post_workout показывается в фазе после тренировки', kb.getDueKnowledgeReminders([reminderNote], [post], tuesday0930, { includeWorkoutPhase: true, phase: 'post_workout' }).length === 1);

check('напоминание архивной заметки не показывается', kb.getDueKnowledgeReminders([archivedNote], [{ ...daily, noteId: 'note_arch' }], tuesday0930).length === 0);
check('выключенное напоминание не показывается', kb.getDueKnowledgeReminders([reminderNote], [{ ...daily, enabled: false }], tuesday0930).length === 0);

const checklist = kb.workoutChecklist([reminderNote, archivedNote], [pre, { ...pre, id: 'rem_arch', noteId: 'note_arch' }]);
check('чек-лист тренировки содержит только активные pre_workout', checklist.length === 1 && checklist[0].id === 'note_1');

/* ------------------------------------------------------------------ */
/* 5. Нормализация ответа ИИ                                          */
/* ------------------------------------------------------------------ */

const review = kb.normalizeAiReviewResponse({
  summary: 'Есть упрощение',
  claims: [
    {
      quote: 'Сауна разгружает ЦНС',
      verdict: 'mixed',
      evidenceLevel: 'low',
      explanation: 'Доказательства касаются самочувствия.',
      suggestedRewrite: 'Сауна может помочь расслабиться.',
      sources: [{ title: 'PubMed', url: 'javascript:alert(1)' }],
    },
    { quote: '', verdict: 'supported' },
    { quote: 'Без вердикта', verdict: 'что-то', evidenceLevel: 'что-то' },
  ],
}, 'test-provider');
check('ответ ИИ нормализуется', review?.claims.length === 2, String(review?.claims.length));
check('неизвестный вердикт → unverified', review?.claims[1]?.verdict === 'unverified');
check('неизвестный уровень → unverified', review?.claims[1]?.evidenceLevel === 'unverified');
check('опасная ссылка ИИ отбрасывается', review?.claims[0]?.sources[0]?.url === undefined);
check('reviewHasConcerns видит mixed', kb.reviewHasConcerns(review) === true);
const cleanReview = { ...review, claims: [review.claims[0], { ...review.claims[1], verdict: 'supported' }] };
check('reviewHasConcerns не паникует на supported', kb.reviewHasConcerns({ ...cleanReview, claims: [{ ...cleanReview.claims[0], verdict: 'supported' }] }) === false);
check('провайдер сохраняется', review?.provider === 'test-provider');

const verifiedNote = {
  ...kb.emptyKnowledgeNote({ id: 'note_verified', title: 'Проверенная', content: 'Текст' }),
  status: 'ai_checked',
  aiReview: review,
  lastVerifiedAt: review.createdAt,
};
verifiedNote.revisions = [kb.makeRevision(verifiedNote, 'created')];
const restoredVerified = kb.restoreKnowledgeRevision(verifiedNote, verifiedNote.revisions[0].id);
check(
  'откат версии сбрасывает старую проверку ИИ',
  restoredVerified.aiReview === null && restoredVerified.lastVerifiedAt === undefined && restoredVerified.status === 'draft',
);

/* ------------------------------------------------------------------ */
/* 5b. Батч-проверка заметок и честные ссылки                          */
/* ------------------------------------------------------------------ */

check('лимит пакетной проверки — 5 заметок', kb.KNOWLEDGE_VERIFY_BATCH_LIMIT === 5);

const tOld = '2026-03-10T09:00:00.000Z';
const tNew = '2026-03-10T11:00:00.000Z';
const noteNever = { ...searchNote, id: 'n_never', lastVerifiedAt: undefined, updatedAt: tOld, archived: false };
const noteChanged = { ...searchNote, id: 'n_changed', lastVerifiedAt: tOld, updatedAt: tNew, archived: false };
const noteFresh = { ...searchNote, id: 'n_fresh', lastVerifiedAt: tNew, updatedAt: tOld, archived: false };
const archivedChanged = { ...searchNote, id: 'n_arch_changed', lastVerifiedAt: tOld, updatedAt: tNew, archived: true };
check(
  'изменённой считается непроверенная или правленая после проверки заметка',
  kb.needsKnowledgeVerification(noteNever) === true &&
    kb.needsKnowledgeVerification(noteChanged) === true &&
    kb.needsKnowledgeVerification(noteFresh) === false,
);
const changedList = kb.changedKnowledgeNotes([noteNever, noteChanged, noteFresh, archivedChanged]);
check(
  'changedKnowledgeNotes исключает свежие и архивные',
  changedList.length === 2 &&
    changedList.some((item) => item.id === 'n_never') &&
    changedList.some((item) => item.id === 'n_changed'),
  changedList.map((item) => item.id).join(','),
);

const chunks = kb.chunkKnowledgeBatch(Array.from({ length: 12 }, (_, index) => index));
check(
  'батч режется на последовательные чанки до 5',
  chunks.length === 3 &&
    chunks[0].length === 5 &&
    chunks[1].length === 5 &&
    chunks[2].length === 2 &&
    chunks[2][0] === 10,
  JSON.stringify(chunks.map((chunk) => chunk.length)),
);
check('chunkKnowledgeBatch не превышает лимит даже при большом размере', kb.chunkKnowledgeBatch([1, 2, 3, 4, 5, 6], 99).length === 2);

const batchPayload = kb.buildBatchVerificationPayload([noteChanged, noteFresh]);
check(
  'payload батча содержит id и поля заметки',
  batchPayload.notes.length === 2 &&
    batchPayload.notes[0].id === 'n_changed' &&
    batchPayload.notes[0].title === 'Сауна после тренировки' &&
    batchPayload.notes[0].content === 'Нужно ещё воды' &&
    batchPayload.notes[0].category === 'recovery' &&
    batchPayload.notes[0].tags.includes('вода'),
  JSON.stringify(batchPayload.notes[0]),
);
check(
  'payload ограничен пятью заметками',
  kb.buildBatchVerificationPayload(
    Array.from({ length: 7 }, (_, index) => ({ ...noteChanged, id: `n_${index}` })),
  ).notes.length === 5,
);

const normalizedBatch = kb.normalizeBatchVerificationResponse({
  results: [
    {
      id: 'n1',
      ok: true,
      review: {
        mode: 'retrieval',
        aiProvider: 'deepseek',
        summary: 'Формулировки корректны.',
        claims: [
          {
            quote: 'Цитата',
            verdict: 'supported',
            evidenceLevel: 'high',
            sources: [
              {
                title: 'PubMed',
                url: 'https://pubmed.ncbi.nlm.nih.gov/12345678/',
                pmid: '12345678',
                verified: true,
                verifiedBy: 'pubmed',
                verifiedAt: tNew,
              },
              {
                title: 'Неподтверждённая ссылка',
                url: 'https://fake.example/article',
                verified: false,
                verificationNote: 'Не найдено',
              },
            ],
          },
        ],
      },
    },
    { id: 'n2', ok: false, error: 'ai_unavailable', message: 'Нет ключа' },
    { id: 'n3', ok: true, review: null, message: 'Пусто' },
    { id: '', ok: true, summary: 'Без id' },
  ],
});
check(
  'батч-ответ разбирает успешный разбор и источники',
  normalizedBatch.length === 3 &&
    normalizedBatch[0].id === 'n1' &&
    normalizedBatch[0].ok === true &&
    normalizedBatch[0].review?.mode === 'retrieval' &&
    normalizedBatch[0].review?.provider === 'deepseek' &&
    normalizedBatch[0].review?.claims[0]?.sources[0]?.verified === true &&
    normalizedBatch[0].review?.claims[0]?.sources[0]?.verifiedBy === 'pubmed' &&
    normalizedBatch[0].review?.claims[0]?.sources[1]?.verified === false,
  JSON.stringify(normalizedBatch[0]).slice(0, 240),
);
check(
  'ошибка батча сохраняет код и сообщение',
  normalizedBatch[1].ok === false &&
    normalizedBatch[1].error === 'ai_unavailable' &&
    normalizedBatch[1].message === 'Нет ключа',
);
check(
  'ok без review превращается в ошибку',
  normalizedBatch[2].ok === false && normalizedBatch[2].error === 'bad_ai_response',
);
check('пустой ответ батча не падает', kb.normalizeBatchVerificationResponse(null).length === 0);

const reviewedAt = '2026-03-10T12:00:00.000Z';
const batchCleanReview = {
  id: 'rev_clean',
  createdAt: reviewedAt,
  mode: 'retrieval',
  provider: 'test',
  summary: 'Хорошо',
  claims: [
    {
      id: 'claim_clean',
      quote: 'Цитата',
      verdict: 'supported',
      evidenceLevel: 'high',
      explanation: '',
      sources: [],
    },
  ],
};
const appliedNote = kb.applyKnowledgeVerification(noteChanged, batchCleanReview);
check(
  'применение проверки обновляет разбор, дату и статус',
  appliedNote.aiReview === batchCleanReview &&
    appliedNote.lastVerifiedAt === reviewedAt &&
    appliedNote.status === 'ai_checked',
  `${appliedNote.status} / ${appliedNote.lastVerifiedAt}`,
);
const concernApplied = kb.applyKnowledgeVerification(noteChanged, {
  ...batchCleanReview,
  claims: [{ ...batchCleanReview.claims[0], verdict: 'mixed' }],
});
check('проверка с замечанием ставит статус needs_review', concernApplied.status === 'needs_review', concernApplied.status);

const sanitizedSources = kb.sanitizeSources([
  {
    title: 'PubMed',
    url: 'https://pubmed.ncbi.nlm.nih.gov/12345678/',
    pmid: '12345678',
    doi: '10.1000/abc.123',
    verified: true,
    verifiedBy: 'pubmed',
    verifiedAt: tNew,
    verificationNote: 'Подтверждено в PubMed',
  },
  {
    title: 'Фейк',
    url: 'javascript:alert(1)',
    pmid: 'abc',
    doi: 'bad',
    verified: false,
    verifiedBy: 'pubmed',
  },
]);
check(
  'sanitizeSources сохраняет бейдж подтверждённого источника и чистит неподтверждённый',
  sanitizedSources[0]?.verified === true &&
    sanitizedSources[0]?.verifiedBy === 'pubmed' &&
    sanitizedSources[0]?.url === 'https://pubmed.ncbi.nlm.nih.gov/12345678/' &&
    sanitizedSources[0]?.pmid === '12345678' &&
    sanitizedSources[0]?.doi === '10.1000/abc.123' &&
    sanitizedSources[0]?.verificationNote === 'Подтверждено в PubMed' &&
    sanitizedSources[1]?.verified === false &&
    sanitizedSources[1]?.verifiedBy === undefined &&
    sanitizedSources[1]?.url === undefined &&
    sanitizedSources[1]?.pmid === undefined &&
    sanitizedSources[1]?.doi === undefined,
  JSON.stringify(sanitizedSources),
);

/* ------------------------------------------------------------------ */
/* 6. Telegram: поиск и черновики                                      */
/* ------------------------------------------------------------------ */

const tg = await import('../server/knowledge.ts');
check(
  'команда «запиши в базу знаний» разбирается',
  tg.parseKnowledgeDraftCommand('запиши в базу знаний: сауна помогает расслабиться') === 'сауна помогает расслабиться',
);
check(
  'команда без текста возвращает пустую строку',
  tg.parseKnowledgeDraftCommand('запиши в базу знаний') === '',
);
check('обычный текст не считается командой', tg.parseKnowledgeDraftCommand('жим 100 на 5') === null);
const draft = tg.buildKnowledgeDraft('Сауна после лёгкой тренировки. При плохом самочувствии отложить.');
check('черновик получает заголовок', draft.title === 'Сауна после лёгкой тренировки', draft.title);
check('черновик получает раздел восстановления', draft.category === 'recovery', draft.category);
check('черновик получает тег Telegram', draft.tags.includes('из telegram'));
check('черновик получает стартовую ревизию', draft.revisions[0].reason === 'created');
check('поиск в Telegram находит по тексту', tg.noteMatchesText(draft, 'плохом самочувствии'));
check('расписание напоминания читается', tg.knowledgeScheduleLabel({ kind: 'weekdays', weekdays: [1, 3], time: '09:00' }) === 'Пн, Ср в 09:00');

/* ------------------------------------------------------------------ */
/* 7. Серверные напоминания знаний                                    */
/* ------------------------------------------------------------------ */

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'getfit-knowledge-'));
process.env.DATA_DIR = dataDir;
process.env.NOTIFY_TZ_OFFSET_HOURS = '3';
delete process.env.DATABASE_URL;

const yesterday = '2026-03-09';
const baseState = {
  user: { name: 'Тест' },
  workoutPlans: [],
  pastWorkouts: [],
  sleepRecords: [{ id: 's1', date: yesterday }],
  dailyNutritionRecords: [{ id: 'f1', date: yesterday }],
  experiments: [],
  knowledgeNotes: [
    { id: 'n1', title: 'Сауна <после>', content: 'Пей воду & отдыхай', archived: false, tags: ['сауна'] },
    { id: 'n_arch', title: 'Архив', content: 'Не показывать', archived: true },
  ],
  knowledgeReminders: [
    {
      id: 'r1',
      noteId: 'n1',
      kind: 'daily',
      enabled: true,
      time: '09:00',
      quietStart: '23:00',
      quietEnd: '08:00',
    },
  ],
};

const seed = {
  users: { 'tg:3003': baseState },
  battles: [],
  experiments: [],
  cycles: [],
  customMetrics: [],
  notifications: [],
};
fs.writeFileSync(path.join(dataDir, 'cloud_db.json'), JSON.stringify(seed, null, 2), 'utf-8');

const storage = await import('../server/storage.ts');
const notify = await import('../server/notifications.ts');
await storage.initStorage();

const at0930 = new Date('2026-03-10T06:30:00Z'); // 09:30 MSK, вторник
const decisions = notify.decideReminders('tg:3003', baseState, at0930, { appUrl: 'https://getfit.example' });
const knowledgeDecision = decisions.find((item) => item.type === 'knowledge:r1');
check('серверное напоминание знания срабатывает', Boolean(knowledgeDecision), JSON.stringify(decisions.map((item) => item.type)));
check('текст содержит заметку и ссылку', /Сауна/.test(knowledgeDecision?.text || '') && /getfit\.example/.test(knowledgeDecision?.text || ''));
check('HTML в тексте заметки экранируется', /&lt;после&gt;/.test(knowledgeDecision?.text || '') && /&amp;/.test(knowledgeDecision?.text || ''));

const late = notify.decideReminders('tg:3003', baseState, new Date('2026-03-10T07:30:00Z'));
check('позже окна напоминание не уходит', !late.some((item) => item.type === 'knowledge:r1'), JSON.stringify(late.map((item) => item.type)));

const quietState = {
  ...baseState,
  knowledgeReminders: [{ ...baseState.knowledgeReminders[0], quietStart: '09:00', quietEnd: '10:00' }],
};
check('тихие часы блокируют серверное напоминание', !notify.decideReminders('tg:3003', quietState, at0930).some((item) => item.type === 'knowledge:r1'));

const weekdayState = {
  ...baseState,
  knowledgeReminders: [{ ...baseState.knowledgeReminders[0], kind: 'weekdays', weekdays: [3] }],
};
check('серверное напоминание учитывает день недели', !notify.decideReminders('tg:3003', weekdayState, at0930).some((item) => item.type === 'knowledge:r1'));

const onceState = {
  ...baseState,
  knowledgeReminders: [{ ...baseState.knowledgeReminders[0], kind: 'once', date: '2026-03-10' }],
};
check('разовое серверное напоминание срабатывает в дату', notify.decideReminders('tg:3003', onceState, at0930).some((item) => item.type === 'knowledge:r1'));
const onceOtherState = {
  ...baseState,
  knowledgeReminders: [{ ...baseState.knowledgeReminders[0], kind: 'once', date: '2026-03-11' }],
};
check('разовое серверное напоминание не срабатывает в другую дату', !notify.decideReminders('tg:3003', onceOtherState, at0930).some((item) => item.type === 'knowledge:r1'));

const preState = {
  ...baseState,
  workoutPlans: [{ id: 'p1', title: 'Ноги', scheduledDay: 'Вторник', scheduledTime: '18:00', status: 'scheduled' }],
  knowledgeReminders: [{ ...baseState.knowledgeReminders[0], kind: 'pre_workout', time: undefined }],
};
const at1730 = new Date('2026-03-10T14:30:00Z');
check('перед тренировкой напоминание срабатывает за час', notify.decideReminders('tg:3003', preState, at1730).some((item) => item.type === 'knowledge:r1'));
const at1830 = new Date('2026-03-10T15:30:00Z');
check('после начала тренировки pre_workout не срабатывает', !notify.decideReminders('tg:3003', preState, at1830).some((item) => item.type === 'knowledge:r1'));

const postState = {
  ...baseState,
  pastWorkouts: [{ id: 'w1', completedAt: new Date(at0930.getTime() - 30 * 60 * 1000).toISOString() }],
  knowledgeReminders: [{ ...baseState.knowledgeReminders[0], kind: 'post_workout', time: undefined }],
};
check('после тренировки напоминание срабатывает', notify.decideReminders('tg:3003', postState, at0930).some((item) => item.type === 'knowledge:r1'));
const oldWorkoutState = {
  ...baseState,
  pastWorkouts: [{ id: 'w1', completedAt: new Date(at0930.getTime() - 5 * 60 * 60 * 1000).toISOString() }],
  knowledgeReminders: [{ ...baseState.knowledgeReminders[0], kind: 'post_workout', time: undefined }],
};
check('старая тренировка не вызывает post_workout', !notify.decideReminders('tg:3003', oldWorkoutState, at0930).some((item) => item.type === 'knowledge:r1'));

const archivedState = {
  ...baseState,
  knowledgeReminders: [{ ...baseState.knowledgeReminders[0], noteId: 'n_arch' }],
};
check('напоминание архивной заметки не уходит', !notify.decideReminders('tg:3003', archivedState, at0930).some((item) => item.type.startsWith('knowledge:')));

const sentCalls = [];
const send = async (userId, text) => {
  sentCalls.push({ userId, text });
};
const cycle = await notify.runNotificationCycle(send, { now: at0930 });
check('цикл отправляет напоминание знания', cycle.sent.some((item) => item.type === 'knowledge:r1'), JSON.stringify(cycle.sent.map((item) => item.type)));
const repeat = await notify.runNotificationCycle(send, { now: at0930 });
check('повторное напоминание знания не дублируется', !repeat.sent.some((item) => item.type === 'knowledge:r1'));

fs.rmSync(outDir, { recursive: true, force: true });
fs.rmSync(dataDir, { recursive: true, force: true });

console.log(`\n${failures === 0 ? 'ВСЕ ПРОВЕРКИ БАЗЫ ЗНАНИЙ ПРОЙДЕНЫ' : `ПРОВАЛОВ: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
