import { Router } from 'express';
import { validateBody } from '../../shared/http/validate.js';
import { requireAuth } from '../auth/require-auth.middleware.js';
import { requireVerifiedEmail } from '../auth/require-verified-email.middleware.js';
import { rsvpBodySchema } from '../participation/participation.schemas.js';
import { optionalAuth } from '../auth/optional-auth.middleware.js';
import {
  createShareLink,
  getMyRsvp,
  getSharedPlan,
  getShareLink,
  putMyRsvp,
  regenerateShareLink,
  revokeShareLink,
} from './share-links.controller.js';

// Se monta en plans.routes bajo /:planId/share-link: hereda requireAuth y validatePlanId.
export const shareLinksRoutes = Router({ mergeParams: true });

shareLinksRoutes.get('/', getShareLink);
shareLinksRoutes.post('/', createShareLink);
shareLinksRoutes.delete('/', revokeShareLink);
shareLinksRoutes.post('/regenerate', regenerateShareLink);

// Público, bajo /share-links: quien llega por el enlace no tiene por qué tener sesión (STD-21).
export const publicShareLinksRoutes = Router();

publicShareLinksRoutes.get('/:token', optionalAuth, getSharedPlan);
publicShareLinksRoutes.get('/:token/rsvp', requireAuth, getMyRsvp);
publicShareLinksRoutes.put(
  '/:token/rsvp',
  requireAuth,
  requireVerifiedEmail,
  validateBody(rsvpBodySchema),
  putMyRsvp,
);
