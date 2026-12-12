import { request } from '@/api/client';
import type {
  PlanReminders,
  SetPlanRemindersRequest,
  SetTaskRemindersRequest,
  TaskReminders,
} from '@/api/types';

export const getTaskReminders = (taskId: number) =>
  request<TaskReminders>('GET', `/tasks/${taskId}/reminders`, { auth: true });
export const setTaskReminders = (taskId: number, body: SetTaskRemindersRequest) =>
  request<TaskReminders>('PUT', `/tasks/${taskId}/reminders`, { auth: true, body });

export const getPlanReminders = (planId: number) =>
  request<PlanReminders>('GET', `/plans/${planId}/reminders`, { auth: true });
export const setPlanReminders = (planId: number, body: SetPlanRemindersRequest) =>
  request<PlanReminders>('PUT', `/plans/${planId}/reminders`, { auth: true, body });
