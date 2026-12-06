import { Router } from 'express';
import { validateBody } from '../../shared/http/validate.js';
import { requireAuth } from '../auth/require-auth.middleware.js';
import { getCurrentUser, getMyPreferences, updateMyPreferences } from './users.controller.js';
import { updatePreferencesSchema } from './users.schemas.js';

export const usersRoutes = Router();

usersRoutes.get('/me', requireAuth, getCurrentUser);
usersRoutes.get('/me/preferences', requireAuth, getMyPreferences);
usersRoutes.patch(
  '/me/preferences',
  requireAuth,
  validateBody(updatePreferencesSchema),
  updateMyPreferences,
);
