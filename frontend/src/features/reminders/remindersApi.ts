import { request } from '@/api/client';
import type { SetTaskRemindersRequest, TaskReminders } from '@/api/types';

export const getTaskReminders = (taskId: number) =>
  request<TaskReminders>('GET', `/tasks/${taskId}/reminders`, { auth: true });
export const setTaskReminders = (taskId: number, body: SetTaskRemindersRequest) =>
  request<TaskReminders>('PUT', `/tasks/${taskId}/reminders`, { auth: true, body });
