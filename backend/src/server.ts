import http from 'node:http';
import { createApp } from './app.js';
import { ensureDatabaseReady } from './config/bootstrapDb.js';
import { env } from './config/env.js';
import { attachPvpSocketServer } from './pvp/pvpSocketServer.js';

async function bootstrap() {
  try {
    await ensureDatabaseReady();
  } catch (err) {
    console.error('[DB] Erro ao inicializar banco de dados:', err);
    process.exit(1);
  }

  const app = createApp();
  const httpServer = http.createServer(app);
  attachPvpSocketServer(httpServer);

  httpServer.listen(env.port, () => {
    console.log(`[Server] API de Batalha Pokémon + PvP Socket.IO rodando em http://localhost:${env.port}`);
  });
}

bootstrap();
