import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getUnreadCount, listNotifications, markAllRead, markRead } from './notificationsApi';

const ROOT_KEY = ['notifications'] as const;
export const unreadCountKey = [...ROOT_KEY, 'unread-count'] as const;

/** Sin tiempo real: el conteo se refresca cada 60 s y al volver a la pestaña (R-08). */
export const useUnreadCount = () =>
  useQuery({
    queryKey: unreadCountKey,
    queryFn: getUnreadCount,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

/** La bandeja solo se pide al abrirla (`enabled`). */
export const useNotificationList = (enabled: boolean) =>
  useInfiniteQuery({
    queryKey: [...ROOT_KEY, 'list'],
    queryFn: ({ pageParam }) => listNotifications(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  });

/** Siempre refresca conteo y bandeja: tras un 404 el aviso ya no existe en el servidor. */
function useMarkMutation<V>(fn: (variables: V) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ROOT_KEY }),
  });
}

export const useMarkRead = () => useMarkMutation(markRead);
export const useMarkAllRead = () => useMarkMutation(markAllRead);
