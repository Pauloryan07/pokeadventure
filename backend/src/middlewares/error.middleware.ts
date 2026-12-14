import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';

const DATABASE_CONNECTION_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
]);

function getErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  return String((error as { code: unknown }).code);
}

export function errorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Dados inválidos na requisição.',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  if (DATABASE_CONNECTION_ERROR_CODES.has(getErrorCode(err) ?? '')) {
    console.error('[Database Connection Error]', err);
    res.status(503).json({
      error: 'Banco de dados indisponível. Verifique se o projeto Supabase está ativo e se DATABASE_URL usa a conexão atual do painel.',
    });
    return;
  }

  console.error('[Unhandled Error]', req.method, req.originalUrl, err);
  res.status(500).json({ error: 'O servidor encontrou um problema ao processar a solicitação. Tente novamente em instantes.' });
}
