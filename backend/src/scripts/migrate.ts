import { runMigrations } from '../config/bootstrapDb.js';
import { closeDatabase } from '../config/database.js';

runMigrations()
  .then(() => {
    console.log('[Migrate] Schema SQLite aplicado com sucesso!');
  })
  .catch((err) => {
    console.error('[Migrate] Erro ao executar migration:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
