import type { RequestHandler } from 'express';
import { plansService } from './plans.service.js';

export const createPlan: RequestHandler = async (req, res) => {
  const plan = await plansService.create(req.user!.id, req.body);
  res.status(201).location(`/api/v1/plans/${plan.id}`).json(plan);
};

// En las rutas con :planId, validatePlanId ya garantizó que es un entero positivo.
export const getPlan: RequestHandler = async (req, res) => {
  res.json(await plansService.getOwned(req.user!.id, Number(req.params.planId)));
};

export const updatePlan: RequestHandler = async (req, res) => {
  res.json(await plansService.update(req.user!.id, Number(req.params.planId), req.body));
};

export const cancelPlan: RequestHandler = async (req, res) => {
  res.json(await plansService.cancel(req.user!.id, Number(req.params.planId)));
};
