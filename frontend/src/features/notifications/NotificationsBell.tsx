import { useRef, useState } from 'react';
import type { Notification } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { useAuth } from '@/features/auth/AuthProvider';
import { formatInstant } from '@/features/tasks/format';
import { cn } from '@/lib/utils';
import {
  useMarkAllRead,
  useMarkRead,
  useNotificationList,
  useUnreadCount,
} from './useNotifications';

export function NotificationsBell() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const unread = useUnreadCount();
  const list = useNotificationList(open);
  const markRead = useMarkRead();
  const markAllRead = useMarkAllRead();

  const count = unread.data?.count ?? 0;
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  // Al marcar, el botón pulsado desaparece: el foco pasa al título para no perderlo.
  const keepFocus = { onSuccess: () => headingRef.current?.focus() };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        markRead.reset();
        markAllRead.reset();
        if (next) void unread.refetch();
      }}
    >
      <PopoverTrigger
        aria-label={count > 0 ? `Notificaciones, ${count} sin leer` : 'Notificaciones'}
        className="relative -mx-1.5 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-xs font-bold leading-none text-white"
          >
            {count > 99 ? '99+' : count}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent className="flex max-h-[min(28rem,70vh)] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <PopoverTitle ref={headingRef} tabIndex={-1} className="text-base font-semibold">
            Notificaciones
          </PopoverTitle>
          {count > 0 && (
            <Button
              variant="link"
              onClick={() => {
                markRead.reset();
                markAllRead.mutate(undefined, keepFocus);
              }}
              className="min-h-11"
            >
              Marcar todas como leídas
            </Button>
          )}
        </div>
        <div className="space-y-3 overflow-y-auto py-3">
          {(markRead.isError || markAllRead.isError) && (
            <Alert variant="destructive" role="alert" className="mx-4">
              No se pudo marcar como leída. Inténtalo de nuevo.
            </Alert>
          )}
          {list.isPending && (
            <p role="status" className="px-4 text-sm text-muted-foreground">
              Cargando…
            </p>
          )}
          {list.isError && (
            <div className="space-y-3 px-4">
              <Alert variant="destructive" role="alert">
                No se pudieron cargar tus notificaciones.
              </Alert>
              <Button variant="outline" onClick={() => void list.refetch()}>
                Reintentar
              </Button>
            </div>
          )}
          {list.data && items.length === 0 && (
            <p className="px-4 text-sm text-muted-foreground">No tienes notificaciones.</p>
          )}
          {items.length > 0 && count === 0 && unread.data && (
            <p className="px-4 text-sm font-medium text-success">Estás al día.</p>
          )}
          {items.length > 0 && (
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <NotificationItem
                  key={item.id}
                  item={item}
                  timeZone={user?.timezone}
                  onMarkRead={() => {
                    markAllRead.reset();
                    markRead.mutate(item.id, keepFocus);
                  }}
                />
              ))}
            </ul>
          )}
          {list.hasNextPage && (
            <div className="px-4">
              <Button
                variant="outline"
                // `aria-disabled` y no `disabled`: un botón deshabilitado pierde el foco del teclado.
                aria-disabled={list.isFetchingNextPage}
                onClick={() => {
                  if (list.isFetchingNextPage) return;
                  // Sin más páginas el botón desaparece: el foco pasa al título para no perderse.
                  void list.fetchNextPage().then((result) => {
                    if (!result.hasNextPage) headingRef.current?.focus();
                  });
                }}
              >
                Cargar más
              </Button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function NotificationItem({
  item,
  timeZone,
  onMarkRead,
}: {
  item: Notification;
  timeZone: string | undefined;
  onMarkRead: () => void;
}) {
  const isUnread = item.readAt === null;
  return (
    <li className={cn('flex gap-3 px-4 py-3', isUnread && 'bg-muted')}>
      <span
        aria-hidden="true"
        className={cn('mt-1.5 size-2.5 shrink-0 rounded-full', isUnread && 'bg-primary')}
      />
      <div className="min-w-0 flex-1 space-y-1">
        <p className={cn('wrap-break-word text-sm', isUnread ? 'font-bold' : 'font-medium')}>
          {isUnread && <span className="sr-only">No leída</span>} {item.title}
        </p>
        {item.body && <p className="wrap-break-word text-sm text-muted-foreground">{item.body}</p>}
        <p className="text-xs text-muted-foreground">
          <time dateTime={item.createdAt}>{formatInstant(item.createdAt, timeZone)}</time>
        </p>
        {isUnread && (
          <Button
            variant="outline"
            aria-label={`Marcar como leída: ${item.title}`}
            onClick={onMarkRead}
          >
            Marcar como leída
          </Button>
        )}
      </div>
    </li>
  );
}
