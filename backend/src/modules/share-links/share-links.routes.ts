import { Router } from 'express';
import { createShareLink, getShareLink } from './share-links.controller.js';

// Se monta en plans.routes bajo /:planId/share-link: hereda requireAuth y validatePlanId.
export const shareLinksRoutes = Router({ mergeParams: true });

shareLinksRoutes.get('/', getShareLink);
shareLinksRoutes.post('/', createShareLink);
