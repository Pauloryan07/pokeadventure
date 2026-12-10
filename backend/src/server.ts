import { createApp } from './app.js';
import { ensureDatabaseReady } from './config/bootstrapDb.js';
import { env } from './config/env.js';

async function bootstrap() {
  try {
    await ensureDatabaseReady();
  } catch (err) {
    console.error('[DB] Erro ao inicializar banco SQLite local:', err);
    process.exit(1);
  }

  const app = createApp();
  app.listen(env.port, () => {
    console.log(`[Server] API de Batalha Pokémon rodando em http://localhost:${env.port}`);
  });
}

bootstrap();
