import { runMigrations } from '../config/bootstrapDb.js';
import { closeDatabase } from '../config/database.js';
import { env } from '../config/env.js';

runMigrations()
  .then(() => {
    console.log(env.databaseUrl
      ? '[Migrate] Migrations do Supabase Postgres aplicadas com sucesso!'
      : '[Migrate] Schema SQLite aplicado com sucesso!');
  })
  .catch((err) => {
    console.error('[Migrate] Erro ao executar migration:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
