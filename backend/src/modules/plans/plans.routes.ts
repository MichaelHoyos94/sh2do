import { Router, type RequestHandler } from 'express';
import { AppError } from '../../shared/http/problem.js';
import { validateBody, validateQuery } from '../../shared/http/validate.js';
import { requireAuth } from '../auth/require-auth.middleware.js';
import { requireVerifiedEmail } from '../auth/require-verified-email.middleware.js';
import { listParticipantsQuerySchema } from '../participation/participation.schemas.js';
import {
  cancelPlan,
  createPlan,
  getPlan,
  listMyPlans,
  listParticipants,
  updatePlan,
} from './plans.controller.js';
import { shareLinksRoutes } from '../share-links/share-links.routes.js';
import {
  createPlanSchema,
  listMyPlansQuerySchema,
  planIdParamSchema,
  updatePlanSchema,
} from './plans.schemas.js';

/** Un id que no es un entero positivo no puede ser de nadie: 404 como uno inexistente, y antes de validar el body. */
const validatePlanId: RequestHandler = (req, _res, next) => {
  if (!planIdParamSchema.safeParse(req.params.planId).success) {
    return next(new AppError('NOT_FOUND', 'Este plan no existe.'));
  }
  next();
};

// Sin DELETE: los planes se cancelan, no se eliminan.
export const plansRoutes = Router();

plansRoutes.use(requireAuth);
plansRoutes.post('/', requireVerifiedEmail, validateBody(createPlanSchema), createPlan);
plansRoutes.get('/', validateQuery(listMyPlansQuerySchema), listMyPlans);
plansRoutes.get('/:planId', validatePlanId, getPlan);
plansRoutes.patch('/:planId', validatePlanId, validateBody(updatePlanSchema), updatePlan);
plansRoutes.post('/:planId/cancel', validatePlanId, cancelPlan);
plansRoutes.get(
  '/:planId/participants',
  validatePlanId,
  validateQuery(listParticipantsQuerySchema),
  listParticipants,
);
plansRoutes.use('/:planId/share-link', validatePlanId, shareLinksRoutes);
