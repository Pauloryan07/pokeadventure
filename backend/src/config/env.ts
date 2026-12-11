import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '../..');

// Carrega backend/.env primeiro e também suporta .env na raiz do repositório como fallback
dotenv.config({ path: path.resolve(backendRoot, '.env') });
dotenv.config({ path: path.resolve(backendRoot, '../.env') });

const rawDbPath = process.env.DB_PATH || './data/pokeadventure.sqlite';
const databaseUrl = process.env.DATABASE_URL?.trim();

export const env = {
  port: Number(process.env.PORT || 3001),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:5174',
  backendRoot,
  dbPath: path.isAbsolute(rawDbPath) ? rawDbPath : path.resolve(backendRoot, rawDbPath),
  databaseUrl: databaseUrl || null,
};
