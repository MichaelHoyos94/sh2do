import type { RequestHandler } from 'express';
import { requireAuth } from './require-auth.middleware.js';

/** Sin `Authorization` sigue como anónimo; con uno presente se valida igual que `requireAuth` (inválido o vencido: 401). */
export const optionalAuth: RequestHandler = (req, res, next) =>
  req.headers.authorization ? requireAuth(req, res, next) : next();
