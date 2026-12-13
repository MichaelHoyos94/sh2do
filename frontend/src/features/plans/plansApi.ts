import { request } from '@/api/client';
import type {
  CreatePlanRequest,
  MyPlansPage,
  MyPlansRole,
  MyRsvp,
  Plan,
  PlanHistoryPage,
  ParticipantsPage,
  RsvpResponse,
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
export const revokeShareLink = (id: number) =>
  request<void>('DELETE', `/plans/${id}/share-link`, { auth: true });
export const regenerateShareLink = (id: number) =>
  request<ShareLinkCreated>('POST', `/plans/${id}/share-link/regenerate`, { auth: true });

/** Sesión opcional: el Bearer solo se envía si hay sesión, así un anónimo nunca recibe un 401. */
export const getSharedPlan = (token: string, authenticated: boolean) =>
  request<SharedPlan>('GET', `/share-links/${encodeURIComponent(token)}`, { auth: authenticated });

const rsvpPath = (token: string) => `/share-links/${encodeURIComponent(token)}/rsvp`;
export const getMyRsvp = (token: string) => request<MyRsvp>('GET', rsvpPath(token), { auth: true });
export const putMyRsvp = (token: string, response: RsvpResponse) =>
  request<MyRsvp>('PUT', rsvpPath(token), { auth: true, body: { response } });

export function listParticipants(
  planId: number,
  response: RsvpResponse,
  cursor?: string | null,
) {
  const query = new URLSearchParams({ response });
  if (cursor) query.set('cursor', cursor);
  return request<ParticipantsPage>('GET', `/plans/${planId}/participants?${query}`, {
    auth: true,
  });
}

export function listPlanHistory(cursor?: string | null) {
  const query = new URLSearchParams();
  if (cursor) query.set('cursor', cursor);
  return request<PlanHistoryPage>('GET', `/plans/history${cursor ? `?${query}` : ''}`, {
    auth: true,
  });
}

export function listMyPlans(role: MyPlansRole, cursor?: string | null) {
  const query = new URLSearchParams({ role });
  if (cursor) query.set('cursor', cursor);
  return request<MyPlansPage>('GET', `/plans?${query}`, { auth: true });
}
