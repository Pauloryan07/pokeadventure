import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import initSqlJs, { Database, SqlValue } from 'sql.js';
import { Pool } from 'pg';
import { env } from './env.js';

const require = createRequire(import.meta.url);

let dbInstance: Database | null = null;
let initPromise: Promise<Database> | null = null;
const postgresPool = env.databaseUrl ? new Pool({ connectionString: env.databaseUrl }) : null;

function toPostgresPlaceholders(sql: string): string {
  let parameterIndex = 0;
  return sql.replace(/\?/g, () => `$${++parameterIndex}`);
}

export function getPostgresPool(): Pool {
  if (!postgresPool) {
    throw new Error('DATABASE_URL não configurada. Informe a URL de conexão do Supabase no backend/.env.');
  }
  return postgresPool;
}

function ensureDirectoryExists(filePath: string) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function persistDatabase(db: Database) {
  ensureDirectoryExists(env.dbPath);
  const data = db.export();
  const tempPath = `${env.dbPath}.tmp`;
  fs.writeFileSync(tempPath, Buffer.from(data));
  fs.renameSync(tempPath, env.dbPath);
}

export async function getDatabase(): Promise<Database> {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
    const SQL = await initSqlJs({
      locateFile: () => wasmPath,
    });

    ensureDirectoryExists(env.dbPath);

    let db: Database;
    if (fs.existsSync(env.dbPath)) {
      const fileBuffer = fs.readFileSync(env.dbPath);
      db = new SQL.Database(new Uint8Array(fileBuffer));
    } else {
      db = new SQL.Database();
      persistDatabase(db);
    }

    db.run('PRAGMA foreign_keys = ON;');
    dbInstance = db;
    return db;
  })();

  return initPromise;
}

export async function queryAll<T = Record<string, unknown>>(
  sql: string,
  params: SqlValue[] = []
): Promise<T[]> {
  if (postgresPool) {
    const result = await postgresPool.query(toPostgresPlaceholders(sql), params);
    return result.rows as T[];
  }

  const db = await getDatabase();
  const stmt = db.prepare(sql);
  try {
    if (params.length > 0) {
      stmt.bind(params);
    }
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as unknown as T);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

export async function queryOne<T = Record<string, unknown>>(
  sql: string,
  params: SqlValue[] = []
): Promise<T | null> {
  const rows = await queryAll<T>(sql, params);
  return rows[0] ?? null;
}

export async function execute(
  sql: string,
  params: SqlValue[] = []
): Promise<{ insertId: number; changes: number }> {
  if (postgresPool) {
    const accountInsert = /^\s*INSERT\s+INTO\s+game_accounts\b/i.test(sql);
    const returnsId = /^\s*INSERT\s+INTO\s+(player_pokemons|battles)\b/i.test(sql);
    const sqlWithReturning = (returnsId || accountInsert) && !/\bRETURNING\b/i.test(sql)
      ? `${sql.trim().replace(/;$/, '')} RETURNING ${accountInsert ? 'trainer_id AS id' : 'id'}`
      : sql;
    const result = await postgresPool.query(toPostgresPlaceholders(sqlWithReturning), params);
    return {
      insertId: Number(result.rows[0]?.id ?? 0),
      changes: result.rowCount ?? 0,
    };
  }

  const db = await getDatabase();
  db.run(sql, params);
  const changes = db.getRowsModified();
  const idRes = db.exec('SELECT last_insert_rowid() AS id');
  const insertId = Number(idRes[0]?.values?.[0]?.[0] ?? 0);
  persistDatabase(db);
  return { insertId, changes };
}

export async function execScript(sql: string): Promise<void> {
  const db = await getDatabase();
  db.exec(sql);
  db.run('PRAGMA foreign_keys = ON;');
  persistDatabase(db);
}

export async function closeDatabase(): Promise<void> {
  if (postgresPool) {
    await postgresPool.end();
  }

  if (dbInstance) {
    persistDatabase(dbInstance);
    dbInstance.close();
    dbInstance = null;
    initPromise = null;
  }
}
