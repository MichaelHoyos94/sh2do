import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/client';
import type { MyPlansRole, Plan, RsvpResponse, ShareLinkCreated } from '@/api/types';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  cancelPlan,
  createPlan,
  createShareLink,
  getPlan,
  getMyRsvp,
  getShareLink,
  getSharedPlan,
  listMyPlans,
  listParticipants,
  listPlanHistory,
  putMyRsvp,
  regenerateShareLink,
  revokeShareLink,
  updatePlan,
} from './plansApi';

const LIST_KEY = ['plans', 'list'] as const;
const planKey = (id: number | null) => ['plans', id] as const;

/** Un id que no es un entero positivo se trata como inexistente, sin llamar a la API. */
export const parsePlanId = (raw: string | undefined) =>
  raw && /^[1-9]\d*$/.test(raw) ? Number(raw) : null;

export const usePlan = (id: number | null) =>
  useQuery({ queryKey: planKey(id), queryFn: () => getPlan(id!), enabled: id !== null });

/** true si el plan no existe: id inválido o 404 del servidor (también si es ajeno). */
export const isPlanNotFound = (id: number | null, error: unknown) =>
  id === null || (error instanceof ApiError && error.status === 404);

/** Deja el plan cargado con la respuesta; ante un 409 (ya cancelado o pasado) lo vuelve a pedir. */
function useSavePlan<V>(save: (variables: V) => Promise<Plan>, id?: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: save,
    onSuccess: (plan) => {
      queryClient.setQueryData(planKey(plan.id), plan);
      void queryClient.invalidateQueries({ queryKey: ['plans', plan.id, 'reminders'] });
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
    },
    onError: (error) => {
      if (id !== undefined && error instanceof ApiError && error.status === 409)
        void queryClient.invalidateQueries({ queryKey: planKey(id) });
    },
  });
}

export const useCreatePlan = () => useSavePlan(createPlan);
export const useUpdatePlan = (id: number) =>
  useSavePlan((data: Parameters<typeof updatePlan>[1]) => updatePlan(id, data), id);
export const useCancelPlan = (id: number) => useSavePlan(() => cancelPlan(id), id);

const shareLinkKey = (id: number) => ['plans', id, 'share-link'] as const;

export const useShareLink = (id: number) =>
  useQuery({ queryKey: shareLinkKey(id), queryFn: () => getShareLink(id) });

/** Crear y regenerar: la consulta pasa a "tiene enlace"; ante un 409 se refresca el enlace y el plan (puede haberse cerrado). */
function useIssueShareLink(id: number, issue: (id: number) => Promise<ShareLinkCreated>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => issue(id),
    onSuccess: ({ createdAt }) =>
      queryClient.setQueryData(shareLinkKey(id), { shareLink: { createdAt } }),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: shareLinkKey(id) });
        void queryClient.invalidateQueries({ queryKey: planKey(id), exact: true });
      }
    },
  });
}

export const useCreateShareLink = (id: number) => useIssueShareLink(id, createShareLink);
export const useRegenerateShareLink = (id: number) => useIssueShareLink(id, regenerateShareLink);

export function useRevokeShareLink(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => revokeShareLink(id),
    onSuccess: () => queryClient.setQueryData(shareLinkKey(id), { shareLink: null }),
  });
}

/** Espera a que se resuelva la sesión y la incluye en la clave: si se pierde, la consulta se repite como anónima. */
export function useSharedPlan(token: string) {
  const status = useAuth().status;
  return useQuery({
    queryKey: ['shared-plan', token, status],
    queryFn: () => getSharedPlan(token, status === 'authenticated'),
    enabled: status !== 'loading',
  });
}

const rsvpKey = (token: string) => ['my-rsvp', token] as const;

export function useMyRsvp(token: string) {
  const status = useAuth().status;
  return useQuery({
    queryKey: rsvpKey(token),
    queryFn: () => getMyRsvp(token),
    enabled: status === 'authenticated',
  });
}

/** Ante un 409 el plan pudo cerrarse: se vuelve a pedir el plan compartido para mostrar su estado real. */
export function useRespond(token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (response: RsvpResponse) => putMyRsvp(token, response),
    onSuccess: (rsvp) => {
      queryClient.setQueryData(rsvpKey(token), rsvp);
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409)
        void queryClient.invalidateQueries({ queryKey: ['shared-plan', token] });
    },
  });
}

export const useParticipants = (planId: number, response: RsvpResponse) =>
  useInfiniteQuery({
    queryKey: ['plans', planId, 'participants', response],
    queryFn: ({ pageParam }) => listParticipants(planId, response, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

export const useMyPlans = (role: MyPlansRole) =>
  useInfiniteQuery({
    queryKey: [...LIST_KEY, role],
    queryFn: ({ pageParam }) => listMyPlans(role, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

/** Cuelga de LIST_KEY: crear, editar y cancelar ya lo invalidan. */
export const usePlanHistory = () =>
  useInfiniteQuery({
    queryKey: [...LIST_KEY, 'history'],
    queryFn: ({ pageParam }) => listPlanHistory(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
