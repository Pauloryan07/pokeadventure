import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import initSqlJs, { Database, SqlValue } from 'sql.js';
import { env } from './env.js';

const require = createRequire(import.meta.url);

let dbInstance: Database | null = null;
let initPromise: Promise<Database> | null = null;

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
  if (dbInstance) {
    persistDatabase(dbInstance);
    dbInstance.close();
    dbInstance = null;
    initPromise = null;
  }
}
