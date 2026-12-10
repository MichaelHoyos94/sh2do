import { request } from '@/api/client';
import type {
  CreatePlanRequest,
  Plan,
  ShareLinkCreated,
  ShareLinkStatus,
  SharedPlan,
  UpdatePlanRequest,
} from '@/api/types';

export const createPlan = (data: CreatePlanRequest) =>
  request<Plan>('POST', '/plans', { auth: true, body: data });
export const getPlan = (id: number) => request<Plan>('GET', `/plans/${id}`, { auth: true });
export const updatePlan = (id: number, data: UpdatePlanRequest) =>
  request<Plan>('PATCH', `/plans/${id}`, { auth: true, body: data });
export const cancelPlan = (id: number) =>
  request<Plan>('POST', `/plans/${id}/cancel`, { auth: true });
export const getShareLink = (id: number) =>
  request<ShareLinkStatus>('GET', `/plans/${id}/share-link`, { auth: true });
export const createShareLink = (id: number) =>
  request<ShareLinkCreated>('POST', `/plans/${id}/share-link`, { auth: true });

/** Sesión opcional: el Bearer solo se envía si hay sesión, así un anónimo nunca recibe un 401. */
export const getSharedPlan = (token: string, authenticated: boolean) =>
  request<SharedPlan>('GET', `/share-links/${encodeURIComponent(token)}`, { auth: authenticated });
