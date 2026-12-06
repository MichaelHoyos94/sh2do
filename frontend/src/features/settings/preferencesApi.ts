import { request } from '@/api/client';
import type { UpdateUserPreferencesRequest, UserPreferences } from '@/api/types';

export const getPreferences = () =>
  request<UserPreferences>('GET', '/users/me/preferences', { auth: true });
export const updatePreferences = (body: UpdateUserPreferencesRequest) =>
  request<UserPreferences>('PATCH', '/users/me/preferences', { auth: true, body });
