import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SetTaskRemindersRequest } from '@/api/types';
import { getTaskReminders, setTaskReminders } from './remindersApi';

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
