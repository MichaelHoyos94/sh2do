import { request } from '@/api/client';
import type { Notification, NotificationPage, UnreadCount } from '@/api/types';

export const listNotifications = (cursor?: string | null) =>
  request<NotificationPage>(
    'GET',
    cursor ? `/notifications?cursor=${encodeURIComponent(cursor)}` : '/notifications',
    { auth: true },
  );
export const getUnreadCount = () =>
  request<UnreadCount>('GET', '/notifications/unread-count', { auth: true });
export const markRead = (id: number) =>
  request<Notification>('PUT', `/notifications/${id}/read`, { auth: true });
export const markAllRead = () => request('POST', '/notifications/read-all', { auth: true });
