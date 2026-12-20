/**
 * Слой хранения данных GetFitBot.
 *
 * Два режима:
 *  - `postgres` — если задан DATABASE_URL (Supabase/Neon/любой Postgres). Основной режим.
 *  - `file`     — JSON-файл data/cloud_db.json. Только для локальной разработки:
 *                 на Render файловая система эфемерная и данные теряются при деплое.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Pool } from 'pg';

export type StorageMode = 'postgres' | 'file';

export interface BattleRecord {
  id: string;
  creatorId: string;
  opponentId: string | null;
  inviteCode: string;
  payload: Record<string, any>;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface SharedTemplateRecord {
  id: string;
  ownerId: string;
  /** Короткий код для ссылки-приглашения (без префикса tpl_). */
  code: string;
  title: string;
  isPublic: boolean;
  payload: Record<string, any>;
  copies: number;
  createdAt: string;
  updatedAt: string;
}

export interface DisciplineContractRecord {
  id: string;
  ownerId: string;
  friendId: string | null;
  /** Короткий код для ссылки-приглашения (без префикса dc_). */
  inviteCode: string;
  status: string;
  payload: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

/** Состояние автобэкапа JSON в личный Telegram-чат пользователя. */
export interface BackupLogRecord {
  userId: string;
  enabled: boolean;
  lastSentAt: string | null;
  lastAttemptAt: string | null;
  lastHash: string | null;
  lastStatus: 'sent' | 'error' | null;
  lastError: string | null;
  lastSize: number | null;
  updatedAt: string;
}

type CollectionName = 'experiments' | 'cycles' | 'custom_metrics';
const COLLECTION_TABLES: Record<CollectionName, string> = {
  experiments: 'experiments',
  cycles: 'cycles',
  custom_metrics: 'custom_metrics',
};

let mode: StorageMode = 'file';
let pool: Pool | null = null;
let dbFile = '';
let writeChain: Promise<unknown> = Promise.resolve();

export function storageMode(): StorageMode {
  return mode;
}

export function generateInviteCode(): string {
  return crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, '').slice(0, 8).toUpperCase();
}

/* ------------------------------------------------------------------ */
/* Инициализация                                                       */
/* ------------------------------------------------------------------ */

/**
 * Инициализация хранилища.
 * @param options.pool — готовый пул (используется тестами с in-memory Postgres).
 *
 * Переменная STORAGE=file принудительно включает локальный файл, даже если задан
 * DATABASE_URL: так проверки можно гонять, не задевая боевую базу.
 */
export async function initStorage(options: { pool?: Pool } = {}): Promise<StorageMode> {
  const url = process.env.DATABASE_URL?.trim();
  const forceFile = (process.env.STORAGE || '').trim().toLowerCase() === 'file';
  dbFile = path.join(process.env.DATA_DIR || path.join(process.cwd(), 'data'), 'cloud_db.json');

  if (!forceFile && options.pool) {
    pool = options.pool;
    await migratePostgres();
    mode = 'postgres';
    console.log('[storage] режим: postgres (внешний пул)');
    return mode;
  }

  if (!forceFile && url) {
    const isLocal = /@(localhost|127\.0\.0\.1|\[::1\])/.test(url);
    pool = new Pool({
      connectionString: url,
      max: Number(process.env.PG_POOL_MAX) || 4,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
      connectionTimeoutMillis: 15000,
    });
    pool.on?.('error', (err: Error) => console.error('[storage] ошибка пула Postgres:', err.message));
    await migratePostgres();
    mode = 'postgres';
    console.log('[storage] режим: postgres');
    return mode;
  }

  mode = 'file';
  ensureFileDb();
  console.warn(
    forceFile
      ? `[storage] режим: file (${dbFile}) — принудительно через STORAGE=file, Postgres не используется.`
      : `[storage] режим: file (${dbFile}). DATABASE_URL не задан — данные не переживут деплой/рестарт хостинга.`,
  );
  return mode;
}

async function migratePostgres(): Promise<void> {
  if (!pool) return;
  await pool.query(`
    create table if not exists user_state (
      user_id    text primary key,
      state      jsonb not null default '{}'::jsonb,
      updated_at timestamptz not null default now()
    );
    create table if not exists battles (
      id          text primary key,
      creator_id  text not null,
      opponent_id text,
      invite_code text unique not null,
      payload     jsonb not null default '{}'::jsonb,
      status      text not null default 'pending',
      created_at  timestamptz not null default now(),
      updated_at  timestamptz not null default now()
    );
    create index if not exists battles_creator_idx  on battles (creator_id);
    create index if not exists battles_opponent_idx on battles (opponent_id);
    create index if not exists battles_invite_idx   on battles (invite_code);
    create table if not exists experiments (
      user_id    text not null,
      id         text not null,
      payload    jsonb not null,
      updated_at timestamptz not null default now(),
      primary key (user_id, id)
    );
    create table if not exists cycles (
      user_id    text not null,
      id         text not null,
      payload    jsonb not null,
      updated_at timestamptz not null default now(),
      primary key (user_id, id)
    );
    create table if not exists custom_metrics (
      user_id    text not null,
      id         text not null,
      payload    jsonb not null,
      updated_at timestamptz not null default now(),
      primary key (user_id, id)
    );
    create table if not exists notifications (
      user_id  text not null,
      type     text not null,
      sent_at  timestamptz not null default now(),
      primary key (user_id, type)
    );
    create table if not exists shared_templates (
      id          text primary key,
      owner_id    text not null,
      code        text unique not null,
      title       text not null default '',
      is_public   boolean not null default false,
      payload     jsonb not null default '{}'::jsonb,
      copies      integer not null default 0,
      created_at  timestamptz not null default now(),
      updated_at  timestamptz not null default now()
    );
    create index if not exists shared_templates_owner_idx  on shared_templates (owner_id);
    create index if not exists shared_templates_public_idx on shared_templates (is_public);
    create table if not exists discipline_contracts (
      id          text primary key,
      owner_id    text not null,
      friend_id   text,
      invite_code text unique not null,
      status      text not null default 'pending',
      payload     jsonb not null default '{}'::jsonb,
      created_at  timestamptz not null default now(),
      updated_at  timestamptz not null default now()
    );
    create index if not exists discipline_contracts_owner_idx  on discipline_contracts (owner_id);
    create index if not exists discipline_contracts_friend_idx on discipline_contracts (friend_id);
    create index if not exists discipline_contracts_invite_idx on discipline_contracts (invite_code);
    create table if not exists user_backup_log (
      user_id         text primary key,
      enabled         boolean not null default false,
      last_sent_at    timestamptz,
      last_attempt_at timestamptz,
      last_hash       text,
      last_status     text,
      last_error      text,
      last_size       integer,
      updated_at      timestamptz not null default now()
    );
    create index if not exists user_backup_log_enabled_idx on user_backup_log (enabled);
  `);
}

export async function closeStorage(): Promise<void> {
  if (pool) {
    await pool.end().catch(() => undefined);
    pool = null;
  }
}

/* ------------------------------------------------------------------ */
/* Файловый режим (локальная разработка)                               */
/* ------------------------------------------------------------------ */

interface FileDb {
  users: Record<string, any>;
  battles: BattleRecord[];
  experiments: any[];
  cycles: any[];
  customMetrics: any[];
  notifications?: { userId: string; type: string; sentAt: string }[];
  sharedTemplates?: SharedTemplateRecord[];
  disciplineContracts?: DisciplineContractRecord[];
  backupLogs?: BackupLogRecord[];
}

const EMPTY_DB: FileDb = {
  users: {},
  battles: [],
  experiments: [],
  cycles: [],
  customMetrics: [],
  notifications: [],
  sharedTemplates: [],
  disciplineContracts: [],
  backupLogs: [],
};

function ensureFileDb(): void {
  const dir = path.dirname(dbFile);
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(dbFile)) fs.writeFileSync(dbFile, JSON.stringify(EMPTY_DB, null, 2), 'utf-8');
  } catch (err) {
    console.error('[storage] не удалось создать файл БД:', err);
  }
}

function readFileDb(): FileDb {
  try {
    if (!fs.existsSync(dbFile)) return { ...EMPTY_DB };
    const parsed = JSON.parse(fs.readFileSync(dbFile, 'utf-8'));
    return {
      users: parsed.users || {},
      battles: parsed.battles || [],
      experiments: parsed.experiments || [],
      cycles: parsed.cycles || [],
      customMetrics: parsed.customMetrics || [],
      notifications: parsed.notifications || [],
      sharedTemplates: parsed.sharedTemplates || [],
      disciplineContracts: parsed.disciplineContracts || [],
      backupLogs: parsed.backupLogs || [],
    };
  } catch {
    return { ...EMPTY_DB };
  }
}

/** Последовательная запись в файл: исключает перетирание при параллельных запросах. */
function writeFileDb(mutator: (db: FileDb) => void): Promise<void> {
  writeChain = writeChain.then(() => {
    const db = readFileDb();
    mutator(db);
    ensureFileDb();
    fs.writeFileSync(dbFile, JSON.stringify(db, null, 2), 'utf-8');
  });
  return writeChain as Promise<void>;
}

const fileKey = (name: CollectionName): keyof FileDb =>
  ({ experiments: 'experiments', cycles: 'cycles', custom_metrics: 'customMetrics' } as const)[name];

/* ------------------------------------------------------------------ */
/* Состояние пользователя                                              */
/* ------------------------------------------------------------------ */

export async function getUserState(userId: string): Promise<{ state: any; updatedAt: string } | null> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query('select state, updated_at from user_state where user_id = $1', [userId]);
    if (!rows.length) return null;
    return { state: rows[0].state, updatedAt: new Date(rows[0].updated_at).toISOString() };
  }
  const db = readFileDb();
  const state = db.users[userId];
  if (!state) return null;
  return { state, updatedAt: state.lastSyncedAt || new Date().toISOString() };
}

export async function saveUserState(userId: string, state: unknown): Promise<string> {
  const payload = { ...(state as Record<string, any>), lastSyncedAt: new Date().toISOString() };
  if (mode === 'postgres' && pool) {
    await pool.query(
      `insert into user_state (user_id, state, updated_at) values ($1, $2, now())
       on conflict (user_id) do update set state = excluded.state, updated_at = now()`,
      [userId, payload],
    );
    return payload.lastSyncedAt;
  }
  await writeFileDb((db) => {
    db.users[userId] = payload;
  });
  return payload.lastSyncedAt;
}

/* ------------------------------------------------------------------ */
/* Зарубы                                                              */
/* ------------------------------------------------------------------ */

function rowToBattle(row: any): BattleRecord {
  return {
    id: row.id,
    creatorId: row.creator_id,
    opponentId: row.opponent_id ?? null,
    inviteCode: row.invite_code,
    payload: row.payload ?? {},
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listUserBattles(userId: string): Promise<BattleRecord[]> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      `select * from battles where creator_id = $1 or opponent_id = $1 order by created_at desc limit 200`,
      [userId],
    );
    return rows.map(rowToBattle);
  }
  const db = readFileDb();
  return db.battles.filter((b) => b.creatorId === userId || b.opponentId === userId);
}

export async function getBattleByInvite(inviteCode: string): Promise<BattleRecord | null> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query('select * from battles where invite_code = $1', [
      inviteCode.trim().toUpperCase(),
    ]);
    return rows.length ? rowToBattle(rows[0]) : null;
  }
  const db = readFileDb();
  return db.battles.find((b) => b.inviteCode?.toUpperCase() === inviteCode.trim().toUpperCase()) || null;
}

export async function getBattleById(id: string): Promise<BattleRecord | null> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query('select * from battles where id = $1', [id]);
    return rows.length ? rowToBattle(rows[0]) : null;
  }
  const db = readFileDb();
  return db.battles.find((b) => b.id === id) || null;
}

export async function saveBattle(battle: BattleRecord): Promise<BattleRecord> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      `insert into battles (id, creator_id, opponent_id, invite_code, payload, status)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (id) do update
         set opponent_id = excluded.opponent_id,
             payload     = excluded.payload,
             status      = excluded.status,
             updated_at  = now()
       returning *`,
      [
        battle.id,
        battle.creatorId,
        battle.opponentId,
        battle.inviteCode,
        battle.payload,
        battle.status,
      ],
    );
    return rowToBattle(rows[0]);
  }
  await writeFileDb((db) => {
    const idx = db.battles.findIndex((b) => b.id === battle.id);
    const record = { ...battle, updatedAt: new Date().toISOString() };
    if (idx >= 0) db.battles[idx] = { ...db.battles[idx], ...record };
    else db.battles.unshift(record);
  });
  return battle;
}

/* ------------------------------------------------------------------ */
/* Договоры дисциплины: отдельная сущность с подтверждением друга       */
/* ------------------------------------------------------------------ */

function rowToDisciplineContract(row: any): DisciplineContractRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    friendId: row.friend_id ?? null,
    inviteCode: row.invite_code,
    status: row.status,
    payload: row.payload ?? {},
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listUserDisciplineContracts(userId: string): Promise<DisciplineContractRecord[]> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      `select * from discipline_contracts
       where owner_id = $1 or friend_id = $1
       order by updated_at desc limit 100`,
      [userId],
    );
    return rows.map(rowToDisciplineContract);
  }
  const db = readFileDb();
  return (db.disciplineContracts || [])
    .filter((record) => record.ownerId === userId || record.friendId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getDisciplineContractByInvite(inviteCode: string): Promise<DisciplineContractRecord | null> {
  const normalized = inviteCode.trim().replace(/^dc_/i, '').toUpperCase();
  if (!normalized) return null;
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query('select * from discipline_contracts where upper(invite_code) = $1', [normalized]);
    return rows.length ? rowToDisciplineContract(rows[0]) : null;
  }
  const db = readFileDb();
  return (
    (db.disciplineContracts || []).find(
      (record) => record.inviteCode.toUpperCase() === normalized,
    ) || null
  );
}

export async function getDisciplineContractById(id: string): Promise<DisciplineContractRecord | null> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query('select * from discipline_contracts where id = $1', [id]);
    return rows.length ? rowToDisciplineContract(rows[0]) : null;
  }
  const db = readFileDb();
  return (db.disciplineContracts || []).find((record) => record.id === id) || null;
}

export async function saveDisciplineContract(record: DisciplineContractRecord): Promise<DisciplineContractRecord> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      `insert into discipline_contracts (id, owner_id, friend_id, invite_code, status, payload, created_at)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (id) do update
         set friend_id  = excluded.friend_id,
             status     = excluded.status,
             payload    = excluded.payload,
             updated_at = now()
       returning *`,
      [
        record.id,
        record.ownerId,
        record.friendId,
        record.inviteCode.toUpperCase(),
        record.status,
        record.payload,
        record.createdAt,
      ],
    );
    return rowToDisciplineContract(rows[0]);
  }
  const saved = {
    ...record,
    inviteCode: record.inviteCode.toUpperCase(),
    updatedAt: new Date().toISOString(),
  };
  await writeFileDb((db) => {
    if (!db.disciplineContracts) db.disciplineContracts = [];
    const idx = db.disciplineContracts.findIndex((entry) => entry.id === record.id);
    if (idx >= 0) db.disciplineContracts[idx] = { ...db.disciplineContracts[idx], ...saved };
    else db.disciplineContracts.unshift(saved);
  });
  return saved;
}

/* ------------------------------------------------------------------ */
/* Коллекции пользователя: эксперименты, циклы, кастомные метрики       */
/* ------------------------------------------------------------------ */

export async function listCollection(name: CollectionName, userId: string): Promise<any[]> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      `select payload from ${COLLECTION_TABLES[name]} where user_id = $1 order by updated_at desc limit 500`,
      [userId],
    );
    return rows.map((r) => r.payload);
  }
  const key = fileKey(name);
  return (readFileDb()[key] as any[]).filter((item) => item.userId === userId);
}

export async function upsertCollectionItem(name: CollectionName, userId: string, item: any): Promise<any> {
  const record = { ...item, userId };
  if (mode === 'postgres' && pool) {
    await pool.query(
      `insert into ${COLLECTION_TABLES[name]} (user_id, id, payload) values ($1, $2, $3)
       on conflict (user_id, id) do update set payload = excluded.payload, updated_at = now()`,
      [userId, String(item.id), record],
    );
    return record;
  }
  const key = fileKey(name);
  await writeFileDb((db) => {
    const list = db[key] as any[];
    const idx = list.findIndex((entry) => entry.id === item.id && entry.userId === userId);
    if (idx >= 0) list[idx] = { ...list[idx], ...record };
    else list.unshift(record);
  });
  return record;
}

/**
 * Удаляет запись коллекции. Удаление в Лаборатории — только по явному
 * действию пользователя; ИИ-действия его не вызывают.
 */
export async function deleteCollectionItem(name: CollectionName, userId: string, id: string): Promise<boolean> {
  const cleanId = String(id || '').trim();
  if (!cleanId) return false;
  if (mode === 'postgres' && pool) {
    const { rowCount } = await pool.query(
      `delete from ${COLLECTION_TABLES[name]} where user_id = $1 and id = $2`,
      [userId, cleanId],
    );
    return Number(rowCount || 0) > 0;
  }
  const key = fileKey(name);
  let removed = false;
  await writeFileDb((db) => {
    const list = db[key] as any[];
    const next = list.filter((entry) => !(entry.id === cleanId && entry.userId === userId));
    removed = next.length !== list.length;
    db[key] = next;
  });
  return removed;
}

/**
 * Коллекции сразу для нескольких пользователей: нужно напоминаниям,
 * чтобы одним запросом получить активные эксперименты всех tg-пользователей.
 */
export async function listCollectionForUsers(
  name: CollectionName,
  userIds: string[],
): Promise<Record<string, any[]>> {
  const ids = Array.from(new Set((userIds || []).filter(Boolean)));
  const result: Record<string, any[]> = {};
  for (const id of ids) result[id] = [];
  if (!ids.length) return result;
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      `select user_id, payload from ${COLLECTION_TABLES[name]}
       where user_id = any($1::text[]) order by updated_at desc limit 2000`,
      [ids],
    );
    for (const row of rows) {
      const key = String(row.user_id || '');
      if (!result[key]) result[key] = [];
      result[key].push(row.payload);
    }
    return result;
  }
  const key = fileKey(name);
  for (const item of (readFileDb()[key] as any[]) || []) {
    if (item && result[item.userId]) result[item.userId].push(item);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Общие шаблоны тренировок                                            */
/* ------------------------------------------------------------------ */

function rowToSharedTemplate(row: any): SharedTemplateRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    code: row.code,
    title: row.title || '',
    isPublic: Boolean(row.is_public),
    payload: row.payload ?? {},
    copies: Number(row.copies) || 0,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listSharedTemplates(ownerId: string): Promise<SharedTemplateRecord[]> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      'select * from shared_templates where owner_id = $1 order by updated_at desc limit 200',
      [ownerId],
    );
    return rows.map(rowToSharedTemplate);
  }
  const db = readFileDb();
  return (db.sharedTemplates || [])
    .filter((record) => record.ownerId === ownerId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listPublicSharedTemplates(excludeOwnerId: string): Promise<SharedTemplateRecord[]> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      `select * from shared_templates
       where is_public = true and owner_id <> $1
       order by copies desc, updated_at desc
       limit 100`,
      [excludeOwnerId],
    );
    return rows.map(rowToSharedTemplate);
  }
  const db = readFileDb();
  return (db.sharedTemplates || [])
    .filter((record) => record.isPublic && record.ownerId !== excludeOwnerId)
    .sort((a, b) => b.copies - a.copies || b.updatedAt.localeCompare(a.updatedAt));
}

export async function getSharedTemplateById(id: string): Promise<SharedTemplateRecord | null> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query('select * from shared_templates where id = $1', [id]);
    return rows.length ? rowToSharedTemplate(rows[0]) : null;
  }
  const db = readFileDb();
  return (db.sharedTemplates || []).find((record) => record.id === id) || null;
}

export async function getSharedTemplateByCode(code: string): Promise<SharedTemplateRecord | null> {
  const normalized = code.trim().replace(/^tpl_/i, '');
  if (!normalized) return null;
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query('select * from shared_templates where upper(code) = upper($1)', [normalized]);
    return rows.length ? rowToSharedTemplate(rows[0]) : null;
  }
  const db = readFileDb();
  return (db.sharedTemplates || []).find((record) => record.code.toUpperCase() === normalized.toUpperCase()) || null;
}

export async function saveSharedTemplate(record: SharedTemplateRecord): Promise<SharedTemplateRecord> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      `insert into shared_templates (id, owner_id, code, title, is_public, payload, copies, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (id) do update
         set code = excluded.code,
             title = excluded.title,
             is_public = excluded.is_public,
             payload = excluded.payload,
             updated_at = now()
       returning *`,
      [
        record.id,
        record.ownerId,
        record.code.toUpperCase(),
        record.title,
        record.isPublic,
        record.payload,
        record.copies,
        record.createdAt,
      ],
    );
    return rowToSharedTemplate(rows[0]);
  }
  await writeFileDb((db) => {
    if (!db.sharedTemplates) db.sharedTemplates = [];
    const idx = db.sharedTemplates.findIndex((entry) => entry.id === record.id);
    const saved = { ...record, code: record.code.toUpperCase(), updatedAt: new Date().toISOString() };
    if (idx >= 0) db.sharedTemplates[idx] = { ...db.sharedTemplates[idx], ...saved };
    else db.sharedTemplates.unshift(saved);
  });
  return {
    ...record,
    code: record.code.toUpperCase(),
    updatedAt: new Date().toISOString(),
  };
}

export async function deleteSharedTemplate(id: string, ownerId: string): Promise<boolean> {
  if (mode === 'postgres' && pool) {
    const { rowCount } = await pool.query('delete from shared_templates where id = $1 and owner_id = $2', [id, ownerId]);
    return (rowCount || 0) > 0;
  }
  let deleted = false;
  await writeFileDb((db) => {
    const before = db.sharedTemplates?.length || 0;
    db.sharedTemplates = (db.sharedTemplates || []).filter(
      (record) => !(record.id === id && record.ownerId === ownerId),
    );
    deleted = (db.sharedTemplates.length || 0) < before;
  });
  return deleted;
}

export async function incrementSharedTemplateCopies(code: string): Promise<SharedTemplateRecord | null> {
  const normalized = code.trim().replace(/^tpl_/i, '').toUpperCase();
  if (!normalized) return null;
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      `update shared_templates set copies = copies + 1, updated_at = updated_at
       where upper(code) = $1 returning *`,
      [normalized],
    );
    return rows.length ? rowToSharedTemplate(rows[0]) : null;
  }
  let updated: SharedTemplateRecord | null = null;
  await writeFileDb((db) => {
    const list = db.sharedTemplates || [];
    const idx = list.findIndex((record) => record.code.toUpperCase() === normalized);
    if (idx >= 0) {
      list[idx] = { ...list[idx], copies: (list[idx].copies || 0) + 1 };
      updated = list[idx];
    }
  });
  return updated;
}

/* ------------------------------------------------------------------ */
/* Напоминания: отметки об отправке живут отдельно от состояния         */
/* пользователя, чтобы не перетирать данные клиента при записи.         */
/* ------------------------------------------------------------------ */

export async function listAllUserStates(): Promise<{ userId: string; state: any }[]> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query('select user_id, state from user_state order by updated_at desc limit 5000');
    return rows.map((row) => ({ userId: row.user_id, state: row.state }));
  }
  const db = readFileDb();
  return Object.entries(db.users).map(([userId, state]) => ({ userId, state }));
}

export async function getLastNotification(userId: string, type: string): Promise<string | null> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query('select sent_at from notifications where user_id = $1 and type = $2', [
      userId,
      type,
    ]);
    return rows.length ? new Date(rows[0].sent_at).toISOString() : null;
  }
  const db = readFileDb();
  const found = (db.notifications || []).find((n) => n.userId === userId && n.type === type);
  return found?.sentAt || null;
}

export async function recordNotification(userId: string, type: string): Promise<void> {
  if (mode === 'postgres' && pool) {
    await pool.query(
      `insert into notifications (user_id, type, sent_at) values ($1, $2, now())
       on conflict (user_id, type) do update set sent_at = now()`,
      [userId, type],
    );
    return;
  }
  const sentAt = new Date().toISOString();
  await writeFileDb((db) => {
    if (!db.notifications) db.notifications = [];
    const idx = db.notifications.findIndex((n) => n.userId === userId && n.type === type);
    if (idx >= 0) db.notifications[idx] = { userId, type, sentAt };
    else db.notifications.push({ userId, type, sentAt });
  });
}

/* ------------------------------------------------------------------ */
/* Автобэкап в Telegram: настройка и журнал отправок                    */
/* ------------------------------------------------------------------ */

function rowToBackupLog(row: any): BackupLogRecord {
  const iso = (value: any): string | null => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  };
  return {
    userId: row.user_id,
    enabled: Boolean(row.enabled),
    lastSentAt: iso(row.last_sent_at),
    lastAttemptAt: iso(row.last_attempt_at),
    lastHash: row.last_hash ?? null,
    lastStatus: row.last_status === 'sent' || row.last_status === 'error' ? row.last_status : null,
    lastError: row.last_error ?? null,
    lastSize: row.last_size === null || row.last_size === undefined ? null : Number(row.last_size),
    updatedAt: iso(row.updated_at) || new Date(0).toISOString(),
  };
}

export async function getBackupLog(userId: string): Promise<BackupLogRecord | null> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query('select * from user_backup_log where user_id = $1', [userId]);
    return rows.length ? rowToBackupLog(rows[0]) : null;
  }
  const db = readFileDb();
  return (db.backupLogs || []).find((record) => record.userId === userId) || null;
}

export async function setBackupEnabled(
  userId: string,
  enabled: boolean,
  at: Date = new Date(),
): Promise<BackupLogRecord> {
  const updatedAt = at.toISOString();
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      `insert into user_backup_log (user_id, enabled, updated_at) values ($1, $2, $3)
       on conflict (user_id) do update set enabled = excluded.enabled, updated_at = excluded.updated_at
       returning *`,
      [userId, enabled, updatedAt],
    );
    return rowToBackupLog(rows[0]);
  }
  let saved: BackupLogRecord | null = null;
  await writeFileDb((db) => {
    if (!db.backupLogs) db.backupLogs = [];
    const idx = db.backupLogs.findIndex((record) => record.userId === userId);
    if (idx >= 0) {
      db.backupLogs[idx] = { ...db.backupLogs[idx], enabled, updatedAt };
      saved = db.backupLogs[idx];
    } else {
      const record: BackupLogRecord = {
        userId,
        enabled,
        lastSentAt: null,
        lastAttemptAt: null,
        lastHash: null,
        lastStatus: null,
        lastError: null,
        lastSize: null,
        updatedAt,
      };
      db.backupLogs.push(record);
      saved = record;
    }
  });
  return saved as unknown as BackupLogRecord;
}

export async function recordBackupSent(
  userId: string,
  info: { hash: string; size: number; at?: Date },
): Promise<BackupLogRecord> {
  const at = (info.at || new Date()).toISOString();
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      `insert into user_backup_log
         (user_id, enabled, last_sent_at, last_attempt_at, last_hash, last_status, last_error, last_size, updated_at)
       values ($1, false, $2, $2, $3, 'sent', null, $4, $2)
       on conflict (user_id) do update
         set last_sent_at = excluded.last_sent_at,
             last_attempt_at = excluded.last_attempt_at,
             last_hash = excluded.last_hash,
             last_status = 'sent',
             last_error = null,
             last_size = excluded.last_size,
             updated_at = excluded.updated_at
       returning *`,
      [userId, at, info.hash, info.size],
    );
    return rowToBackupLog(rows[0]);
  }
  let saved: BackupLogRecord | null = null;
  await writeFileDb((db) => {
    if (!db.backupLogs) db.backupLogs = [];
    const idx = db.backupLogs.findIndex((record) => record.userId === userId);
    const base: BackupLogRecord =
      idx >= 0
        ? db.backupLogs[idx]
        : {
            userId,
            enabled: false,
            lastSentAt: null,
            lastAttemptAt: null,
            lastHash: null,
            lastStatus: null,
            lastError: null,
            lastSize: null,
            updatedAt: at,
          };
    const next: BackupLogRecord = {
      ...base,
      lastSentAt: at,
      lastAttemptAt: at,
      lastHash: info.hash,
      lastStatus: 'sent',
      lastError: null,
      lastSize: info.size,
      updatedAt: at,
    };
    if (idx >= 0) db.backupLogs[idx] = next;
    else db.backupLogs.push(next);
    saved = next;
  });
  return saved as unknown as BackupLogRecord;
}

export async function recordBackupFailure(
  userId: string,
  error: string,
  at: Date = new Date(),
): Promise<BackupLogRecord> {
  const updatedAt = at.toISOString();
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      `insert into user_backup_log (user_id, enabled, last_attempt_at, last_status, last_error, updated_at)
       values ($1, false, $2, 'error', $3, $2)
       on conflict (user_id) do update
         set last_attempt_at = excluded.last_attempt_at,
             last_status = 'error',
             last_error = excluded.last_error,
             updated_at = excluded.updated_at
       returning *`,
      [userId, updatedAt, error],
    );
    return rowToBackupLog(rows[0]);
  }
  let saved: BackupLogRecord | null = null;
  await writeFileDb((db) => {
    if (!db.backupLogs) db.backupLogs = [];
    const idx = db.backupLogs.findIndex((record) => record.userId === userId);
    const base: BackupLogRecord =
      idx >= 0
        ? db.backupLogs[idx]
        : {
            userId,
            enabled: false,
            lastSentAt: null,
            lastAttemptAt: null,
            lastHash: null,
            lastStatus: null,
            lastError: null,
            lastSize: null,
            updatedAt,
          };
    const next: BackupLogRecord = {
      ...base,
      lastAttemptAt: updatedAt,
      lastStatus: 'error',
      lastError: error,
      updatedAt,
    };
    if (idx >= 0) db.backupLogs[idx] = next;
    else db.backupLogs.push(next);
    saved = next;
  });
  return saved as unknown as BackupLogRecord;
}

export async function listEnabledBackupUsers(): Promise<string[]> {
  if (mode === 'postgres' && pool) {
    const { rows } = await pool.query(
      'select user_id from user_backup_log where enabled = true order by updated_at asc limit 5000',
    );
    return rows.map((row) => row.user_id);
  }
  const db = readFileDb();
  return (db.backupLogs || []).filter((record) => record.enabled).map((record) => record.userId);
}
