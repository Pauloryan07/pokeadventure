import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { ConnectionOptions } from 'node:tls';
import initSqlJs, { Database, SqlValue } from 'sql.js';
import { Pool } from 'pg';
import { env } from './env.js';

const require = createRequire(import.meta.url);

let dbInstance: Database | null = null;
let initPromise: Promise<Database> | null = null;

function resolveCertPath(rawCertPath: string): string | null {
  const candidates = path.isAbsolute(rawCertPath)
    ? [rawCertPath]
    : [
        path.resolve(env.backendRoot, rawCertPath),
        path.resolve(process.cwd(), rawCertPath),
        path.resolve(env.backendRoot, '..', rawCertPath),
      ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function createPostgresPool(rawDatabaseUrl: string): Pool {
  let connectionString = rawDatabaseUrl;
  let ssl: boolean | ConnectionOptions | undefined;

  try {
    const parsed = new URL(rawDatabaseUrl);
    const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    const rawRootCert = (parsed.searchParams.get('sslrootcert') || '').trim();
    const isSupabase =
      parsed.hostname.includes('supabase.com') || parsed.hostname.includes('supabase.co');

    // Remove parâmetros SSL da query string para que `pg` utilize exatamente o objeto `ssl` abaixo
    parsed.searchParams.delete('sslmode');
    parsed.searchParams.delete('sslrootcert');
    connectionString = parsed.toString();

    if (sslMode === 'disable') {
      ssl = false;
    } else if (rawRootCert || sslMode === 'verify-full' || sslMode === 'verify-ca' || isSupabase) {
      const certTarget = rawRootCert || './prod-ca-2021.crt';
      const resolvedCert = resolveCertPath(certTarget);

      if (resolvedCert) {
        ssl = {
          ca: fs.readFileSync(resolvedCert, 'utf-8'),
          rejectUnauthorized: sslMode !== 'no-verify',
        };
        console.log(`[DB] SSL PostgreSQL configurado com certificado CA: ${resolvedCert}`);
      } else if (sslMode === 'verify-full' || sslMode === 'verify-ca') {
        throw new Error(
          `[DB] Certificado SSL não encontrado (${certTarget}). Coloque o arquivo prod-ca-2021.crt em "${path.resolve(env.backendRoot, 'prod-ca-2021.crt')}" ou ajuste sslrootcert na DATABASE_URL.`
        );
      } else if (sslMode === 'require' || isSupabase) {
        console.warn(
          `[DB] Certificado ${certTarget} não encontrado; conectando ao Supabase com SSL (rejectUnauthorized: false).`
        );
        ssl = { rejectUnauthorized: false };
      }
    } else if (sslMode === 'require' || sslMode === 'prefer') {
      ssl = { rejectUnauthorized: false };
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('[DB]')) {
      throw err;
    }
    // Fallback se a URL não puder ser analisada pelo parser padrão
    ssl = { rejectUnauthorized: false };
  }

  return new Pool({
    connectionString,
    ssl,
  });
}

const postgresPool = env.databaseUrl ? createPostgresPool(env.databaseUrl) : null;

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
    const returnsId = /^\s*INSERT\s+INTO\s+(player_pokemons|battles|pokegram_groups|pokegram_messages)\b/i.test(sql);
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
