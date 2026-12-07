import { z } from 'zod';
import type { Notification } from '../../generated/prisma/client.js';

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 20; // tamaño de la bandeja (R-01)
const MAX_INT = 2_147_483_647; // el id es INT en MySQL

const positiveInt = (message: string) =>
  z
    .string()
    .regex(/^[1-9]\d{0,9}$/, message)
    .transform(Number)
    .pipe(z.number().max(MAX_INT, message));

const limitMessage = `El límite debe ser un entero entre 1 y ${MAX_PAGE_SIZE}.`;

export const listNotificationsQuerySchema = z.strictObject({
  cursor: positiveInt('El cursor no es válido.').optional(),
  limit: z
    .string()
    .regex(/^\d+$/, limitMessage)
    .transform(Number)
    .pipe(z.number().min(1, limitMessage).max(MAX_PAGE_SIZE, limitMessage))
    .default(DEFAULT_PAGE_SIZE),
});
export type ListNotificationsQuery = z.output<typeof listNotificationsQuerySchema>;

export const notificationIdParamSchema = positiveInt('Esta notificación no existe.');

export interface NotificationDto {
  id: number;
  kind: Notification['kind'];
  title: string;
  body: string | null;
  readAt: string | null;
  createdAt: string;
}

export const toNotificationDto = (n: Notification): NotificationDto => ({
  id: n.id,
  kind: n.kind,
  title: n.title,
  body: n.body,
  readAt: n.readAt?.toISOString() ?? null,
  createdAt: n.createdAt.toISOString(),
});
