import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/AuthProvider';
import { VerifyEmailBanner } from '@/features/auth/VerifyEmailBanner';
import { NotificationsBell } from '@/features/notifications/NotificationsBell';

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function onLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="min-h-screen">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2"
      >
        Saltar al contenido
      </a>
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <div className="flex items-center gap-6">
            <p className="text-xl font-extrabold tracking-tight text-primary">Sh2do</p>
            <nav aria-label="Principal" className="flex gap-4">
              <NavLink
                to="/tasks"
                className="text-sm font-semibold underline-offset-4 hover:underline aria-[current=page]:text-primary aria-[current=page]:underline"
              >
                Pendientes
              </NavLink>
              <NavLink
                to="/plans/new"
                className="text-sm font-semibold underline-offset-4 hover:underline aria-[current=page]:text-primary aria-[current=page]:underline"
              >
                Nuevo plan
              </NavLink>
              <NavLink
                to="/tags"
                className="text-sm font-semibold underline-offset-4 hover:underline aria-[current=page]:text-primary aria-[current=page]:underline"
              >
                Etiquetas
              </NavLink>
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <span className="max-w-40 truncate text-sm sm:max-w-xs">{user?.displayName}</span>
            <NotificationsBell />
            <Link
              to="/settings/notifications"
              title="Configurar notificaciones"
              aria-label="Configurar notificaciones"
              className="-mx-1.5 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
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
                <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            </Link>
            <Button variant="outline" onClick={onLogout}>
              Cerrar sesión
            </Button>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-6">
        <VerifyEmailBanner />
        <main id="contenido">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
