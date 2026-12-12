import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/client';
import type { SetPlanRemindersRequest, SetTaskRemindersRequest } from '@/api/types';
import { getPlanReminders, getTaskReminders, setPlanReminders, setTaskReminders } from './remindersApi';

export const remindersKey = (taskId: number | null) => ['tasks', taskId, 'reminders'] as const;

export const useTaskReminders = (taskId: number | null) =>
  useQuery({
    queryKey: remindersKey(taskId),
    queryFn: () => getTaskReminders(taskId!),
    enabled: taskId !== null,
  });

/** Deja la consulta al día con la respuesta del PUT, sin pedirla otra vez. */
export function useSetTaskReminders(taskId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SetTaskRemindersRequest) => setTaskReminders(taskId, body),
    onSuccess: (data) => queryClient.setQueryData(remindersKey(taskId), data),
  });
}

export const planRemindersKey = (planId: number | null) =>
  ['plans', planId, 'reminders'] as const;

export const usePlanReminders = (planId: number | null) =>
  useQuery({
    queryKey: planRemindersKey(planId),
    queryFn: () => getPlanReminders(planId!),
    enabled: planId !== null,
  });

export function useSetPlanReminders(planId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SetPlanRemindersRequest) => setPlanReminders(planId, body),
    onSuccess: (data) => queryClient.setQueryData(planRemindersKey(planId), data),
    // Un 409 es plan cancelado o ya empezado: se vuelve a pedir para mostrar su estado real.
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409)
        void queryClient.invalidateQueries({ queryKey: ['plans', planId], exact: true });
    },
  });
}
