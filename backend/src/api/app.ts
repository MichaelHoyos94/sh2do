import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { authRoutes } from '../modules/auth/auth.routes.js';
import { notificationsRoutes } from '../modules/notifications/notifications.routes.js';
import { plansRoutes } from '../modules/plans/plans.routes.js';
import { publicShareLinksRoutes } from '../modules/share-links/share-links.routes.js';
import { tagsRoutes } from '../modules/tags/tags.routes.js';
import { tasksRoutes } from '../modules/tasks/tasks.routes.js';
import { usersRoutes } from '../modules/users/users.routes.js';
import { env } from '../shared/config/env.js';
import { errorHandler, notFoundHandler } from '../shared/http/error-handler.js';
import { requestId } from '../shared/http/request-id.js';
import { logger } from '../shared/logger.js';

/**
 * El token del enlace viaja en la ruta: no puede quedar en los logs (R-10). Sin distinguir mayúsculas ni
 * barras repetidas, porque Express tampoco las distingue al enrutar.
 */
export const maskShareToken = (url: string) =>
  url.replace(/^(\/+api\/+v1\/+share-links\/+)[^/?#]+/i, '$1[redacted]');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      // Solo método, ruta y estado: sin cabeceras (cookies, Authorization) ni cuerpos.
      serializers: {
        // pino-http entrega aquí la request ya serializada: `url` es la ruta completa (originalUrl).
        req: (req) => ({ id: req.id, method: req.method, url: maskShareToken(req.url) }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/users', usersRoutes);
  app.use('/api/v1/tasks', tasksRoutes);
  app.use('/api/v1/tags', tagsRoutes);
  app.use('/api/v1/notifications', notificationsRoutes);
  app.use('/api/v1/plans', plansRoutes);
  app.use('/api/v1/share-links', publicShareLinksRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
