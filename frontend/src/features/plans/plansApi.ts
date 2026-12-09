import { request } from '@/api/client';
import type { CreatePlanRequest, Plan, UpdatePlanRequest } from '@/api/types';

export const createPlan = (data: CreatePlanRequest) =>
  request<Plan>('POST', '/plans', { auth: true, body: data });
export const getPlan = (id: number) => request<Plan>('GET', `/plans/${id}`, { auth: true });
export const updatePlan = (id: number, data: UpdatePlanRequest) =>
  request<Plan>('PATCH', `/plans/${id}`, { auth: true, body: data });
export const cancelPlan = (id: number) =>
  request<Plan>('POST', `/plans/${id}/cancel`, { auth: true });
