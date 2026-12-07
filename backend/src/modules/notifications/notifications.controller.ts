import type { RequestHandler } from 'express';
import type { ListNotificationsQuery } from './notifications.schemas.js';
import { notificationsService } from './notifications.service.js';

export const listNotifications: RequestHandler = async (req, res) => {
  // validateQuery ya dejó en req.query el resultado de Zod.
  res.json(
    await notificationsService.list(req.user!.id, req.query as unknown as ListNotificationsQuery),
  );
};

export const getUnreadCount: RequestHandler = async (req, res) => {
  res.json(await notificationsService.unreadCount(req.user!.id));
};

// validateNotificationId ya garantizó que :notificationId es un entero positivo.
export const markNotificationRead: RequestHandler = async (req, res) => {
  res.json(await notificationsService.markRead(req.user!.id, Number(req.params.notificationId)));
};

export const markAllNotificationsRead: RequestHandler = async (req, res) => {
  await notificationsService.markAllRead(req.user!.id);
  res.status(204).end();
};
