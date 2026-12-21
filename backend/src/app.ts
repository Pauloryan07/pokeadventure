import cors from 'cors';
import express from 'express';
import { env } from './config/env.js';
import { errorMiddleware } from './middlewares/error.middleware.js';
import { authRouter } from './routes/auth.routes.js';
import { battleRouter } from './routes/battle.routes.js';
import { resourceRouter } from './routes/resource.routes.js';
import { pokegramRouter } from './routes/pokegram.routes.js';
import { pookpeRouter } from './routes/pookpe.routes.js';
import { housingRouter } from './routes/housing.routes.js';
import { multiplayerRouter } from './routes/multiplayer.routes.js';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: env.corsOrigin === '*' ? true : env.corsOrigin.split(',').map((o) => o.trim()),
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.get(['/health', '/api/health'], (_req, res) => {
    res.json({ status: 'ok', service: 'pokeadventure-battle-backend', port: env.port });
  });

  app.use('/auth', authRouter);
  app.use('/api/auth', authRouter);

  app.use('/pokegram', pokegramRouter);
  app.use('/api/pokegram', pokegramRouter);

  app.use('/pookpe', pookpeRouter);
  app.use('/api/pookpe', pookpeRouter);

  app.use('/houses', housingRouter);
  app.use('/api/houses', housingRouter);

  app.use('/multiplayer', multiplayerRouter);
  app.use('/api/multiplayer', multiplayerRouter);

  // Aceita tanto rotas diretas (/battles/...) quanto prefixadas (/api/battles/...)
  app.use('/battles', battleRouter);
  app.use('/api/battles', battleRouter);
  app.use('/', resourceRouter);
  app.use('/api', resourceRouter);

  app.use((req, res) => {
    res.status(404).json({
      error: `Rota não encontrada no backend: ${req.method} ${req.originalUrl}`,
    });
  });

  app.use(errorMiddleware);

  return app;
}
