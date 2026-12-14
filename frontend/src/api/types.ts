import type { components } from './generated/std-6';
import type { components as std7 } from './generated/std-7';
import type { components as std9 } from './generated/std-9';
import type { components as std10 } from './generated/std-10';
import type { components as std11 } from './generated/std-11';
import type { components as std12 } from './generated/std-12';
import type { components as std15 } from './generated/std-15';
import type { components as std17 } from './generated/std-17';
import type { components as std18 } from './generated/std-18';
import type { components as std19 } from './generated/std-19';
import type { components as std20 } from './generated/std-20';
import type { components as std21 } from './generated/std-21';
import type { components as std22 } from './generated/std-22';
import type { components as std23 } from './generated/std-23';
import type { components as std25 } from './generated/std-25';
import type { components as std27 } from './generated/std-27';

export type User = components['schemas']['User'];
export type AuthSession = components['schemas']['AuthSession'];
export type RegisterRequest = components['schemas']['RegisterRequest'];
export type LoginRequest = components['schemas']['LoginRequest'];
export type Problem = components['schemas']['Problem'];
export type ForgotPasswordRequest = std7['schemas']['ForgotPasswordRequest'];
export type ResetPasswordRequest = std7['schemas']['ResetPasswordRequest'];

export type SetTaskStatusRequest = std9['schemas']['SetTaskStatusRequest'];

export type Task = std12['schemas']['Task'];
export type TaskRecurrence = std12['schemas']['TaskRecurrence'];
export type RecurrenceFrequency = std12['schemas']['RecurrenceFrequency'];
export type TaskPage = std12['schemas']['TaskPage'];
export type TaskStatus = std11['schemas']['TaskStatus'];
export type TaskPriority = std11['schemas']['TaskPriority'];
export type TaskTag = std11['schemas']['TaskTag'];
export type CreateTaskRequest = std12['schemas']['CreateTaskRequest'];
export type UpdateTaskRequest = std12['schemas']['UpdateTaskRequest'];

export type Tag = std10['schemas']['Tag'];
export type TagPage = std10['schemas']['TagPage'];
export type TagRequest = std10['schemas']['TagRequest'];

export type Reminder = std15['schemas']['Reminder'];
export type TaskReminders = std15['schemas']['TaskReminders'];
export type SetTaskRemindersRequest = std15['schemas']['SetTaskRemindersRequest'];

export type UserPreferences = std17['schemas']['UserPreferences'];
export type UpdateUserPreferencesRequest = std17['schemas']['UpdateUserPreferencesRequest'];

export type Notification = std18['schemas']['Notification'];
export type NotificationPage = std18['schemas']['NotificationPage'];
export type UnreadCount = std18['schemas']['UnreadCount'];

export type Plan = std19['schemas']['Plan'];
export type PlanState = std19['schemas']['PlanState'];
export type CreatePlanRequest = std19['schemas']['CreatePlanRequest'];
export type UpdatePlanRequest = std19['schemas']['UpdatePlanRequest'];

export type ShareLinkStatus = std20['schemas']['ShareLinkStatus'];
export type ShareLinkCreated = std20['schemas']['ShareLinkCreated'];

export type SharedPlan = std21['schemas']['SharedPlan'];

export type MyRsvp = std22['schemas']['MyRsvp'];
export type RsvpResponse = std22['schemas']['RsvpResponse'];
export type ParticipantsPage = std22['schemas']['ParticipantsPage'];

export type MyPlanItem = std23['schemas']['MyPlanItem'];
export type MyPlansPage = std23['schemas']['MyPlansPage'];
export type MyPlansRole = std23['schemas']['MyPlansRole'];

export type PlanHistoryItem = std27['schemas']['PlanHistoryItem'];
export type PlanHistoryPage = std27['schemas']['PlanHistoryPage'];

export type PlanReminders = std25['schemas']['PlanReminders'];
export type SetPlanRemindersRequest = std25['schemas']['SetPlanRemindersRequest'];
