import { Router, type RequestHandler } from 'express';
import { AppError } from '../../shared/http/problem.js';
import { validateQuery } from '../../shared/http/validate.js';
import { requireAuth } from '../auth/require-auth.middleware.js';
import {
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './notifications.controller.js';
import {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
} from './notifications.schemas.js';

/** Un id que no es un entero positivo no puede ser de nadie: 404 como uno inexistente. */
const validateNotificationId: RequestHandler = (req, _res, next) => {
  if (!notificationIdParamSchema.safeParse(req.params.notificationId).success) {
    return next(new AppError('NOT_FOUND', 'Esta notificación no existe.'));
  }
  next();
};

// Solo requireAuth: una cuenta sin verificar también ve sus notificaciones (plan R-01).
export const notificationsRoutes = Router();

notificationsRoutes.use(requireAuth);
notificationsRoutes.get('/', validateQuery(listNotificationsQuerySchema), listNotifications);
notificationsRoutes.get('/unread-count', getUnreadCount);
notificationsRoutes.post('/read-all', markAllNotificationsRead);
notificationsRoutes.put('/:notificationId/read', validateNotificationId, markNotificationRead);
