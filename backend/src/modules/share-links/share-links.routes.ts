import { Router } from 'express';
import { optionalAuth } from '../auth/optional-auth.middleware.js';
import { createShareLink, getSharedPlan, getShareLink } from './share-links.controller.js';

// Se monta en plans.routes bajo /:planId/share-link: hereda requireAuth y validatePlanId.
export const shareLinksRoutes = Router({ mergeParams: true });

shareLinksRoutes.get('/', getShareLink);
shareLinksRoutes.post('/', createShareLink);

// Público, bajo /share-links: quien llega por el enlace no tiene por qué tener sesión (STD-21).
export const publicShareLinksRoutes = Router();

publicShareLinksRoutes.get('/:token', optionalAuth, getSharedPlan);
