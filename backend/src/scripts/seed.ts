import { runMigrations, runSeed } from '../config/bootstrapDb.js';
import { closeDatabase } from '../config/database.js';

async function main() {
  await runMigrations();
  await runSeed();
  console.log('[Seed] Concluído com sucesso!');
}

main()
  .catch((err) => {
    console.error('[Seed] Erro durante o seed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
