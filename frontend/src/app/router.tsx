import { createBrowserRouter, Navigate, type RouteObject } from 'react-router';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage';
import { RedirectIfAuthenticated, RequireAuth } from '@/features/auth/RouteGuards';
import { VerifyEmailPage } from '@/features/auth/VerifyEmailPage';
import { EditPlanPage } from '@/features/plans/EditPlanPage';
import { NewPlanPage } from '@/features/plans/NewPlanPage';
import { PlanHistoryPage } from '@/features/plans/PlanHistoryPage';
import { PlansPage } from '@/features/plans/PlansPage';
import { PlanDetailPage } from '@/features/plans/PlanDetailPage';
import { PlanRemindersPage } from '@/features/plans/PlanRemindersPage';
import { SharedPlanPage } from '@/features/plans/SharedPlanPage';
import { EditTaskPage } from '@/features/tasks/EditTaskPage';
import { NewTaskPage } from '@/features/tasks/NewTaskPage';
import { TaskDetailPage } from '@/features/tasks/TaskDetailPage';
import { TasksPage } from '@/features/tasks/TasksPage';
import { TagsPage } from '@/features/tags/TagsPage';
import { TaskRemindersPage } from '@/features/reminders/TaskRemindersPage';
import { NotificationSettingsPage } from '@/features/settings/NotificationSettingsPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { AppLayout } from './AppLayout';

export const routes: RouteObject[] = [
  {
    element: <RedirectIfAuthenticated />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
    ],
  },
  // Pública y sin guardas: funciona con o sin sesión.
  { path: '/verify-email', element: <VerifyEmailPage /> },
  { path: '/reset-password', element: <ResetPasswordPage /> },
  { path: '/p/:token', element: <SharedPlanPage /> },
  {
    // Todo lo demás es privado; sin sesión incluso una URL inexistente va a /login.
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <Navigate to="/tasks" replace /> },
          { path: '/tasks', element: <TasksPage /> },
          { path: '/tasks/new', element: <NewTaskPage /> },
          { path: '/tasks/:taskId', element: <TaskDetailPage /> },
          { path: '/tasks/:taskId/edit', element: <EditTaskPage /> },
          { path: '/tasks/:taskId/reminders', element: <TaskRemindersPage /> },
          { path: '/plans', element: <PlansPage /> },
          { path: '/plans/history', element: <PlanHistoryPage /> },
          { path: '/plans/new', element: <NewPlanPage /> },
          { path: '/plans/:planId', element: <PlanDetailPage /> },
          { path: '/plans/:planId/edit', element: <EditPlanPage /> },
          { path: '/plans/:planId/reminders', element: <PlanRemindersPage /> },
          { path: '/tags', element: <TagsPage /> },
          { path: '/settings/notifications', element: <NotificationSettingsPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(routes);
