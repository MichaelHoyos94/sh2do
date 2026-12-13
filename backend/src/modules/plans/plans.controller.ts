import type { RequestHandler } from 'express';
import type { ListParticipantsQuery } from '../participation/participation.schemas.js';
import type { ListMyPlansQuery, ListPlanHistoryQuery } from './plans.schemas.js';
import { plansService } from './plans.service.js';

export const createPlan: RequestHandler = async (req, res) => {
  const plan = await plansService.create(req.user!.id, req.body);
  res.status(201).location(`/api/v1/plans/${plan.id}`).json(plan);
};

// En las rutas con :planId, validatePlanId ya garantizó que es un entero positivo.
export const getPlan: RequestHandler = async (req, res) => {
  res.json(await plansService.getVisible(req.user!.id, Number(req.params.planId)));
};

export const listMyPlans: RequestHandler = async (req, res) => {
  res.json(await plansService.listMine(req.user!.id, req.query as unknown as ListMyPlansQuery));
};

export const listPlanHistory: RequestHandler = async (req, res) => {
  res.json(
    await plansService.listHistory(req.user!.id, req.query as unknown as ListPlanHistoryQuery),
  );
};

export const updatePlan: RequestHandler = async (req, res) => {
  res.json(await plansService.update(req.user!.id, Number(req.params.planId), req.body));
};

export const listParticipants: RequestHandler = async (req, res) => {
  res.json(
    await plansService.listParticipants(
      req.user!.id,
      Number(req.params.planId),
      req.query as unknown as ListParticipantsQuery,
    ),
  );
};

export const getMyReminders: RequestHandler = async (req, res) => {
  res.json(await plansService.getMyReminders(req.user!.id, Number(req.params.planId)));
};

export const setMyReminders: RequestHandler = async (req, res) => {
  res.json(await plansService.setMyReminders(req.user!.id, Number(req.params.planId), req.body));
};

export const cancelPlan: RequestHandler = async (req, res) => {
  res.json(await plansService.cancel(req.user!.id, Number(req.params.planId)));
};
