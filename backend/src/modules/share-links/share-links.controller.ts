import type { RequestHandler } from 'express';
import { consume } from '../../shared/security/rate-limit.js';
import { shareLinksService } from './share-links.service.js';

// validatePlanId (en plans.routes) ya garantizó que :planId es un entero positivo.
export const getShareLink: RequestHandler = async (req, res) => {
  res.json(await shareLinksService.getStatus(req.user!.id, Number(req.params.planId)));
};

// Público (sesión opcional). El intento se cuenta antes de buscar el token, también los de formato inválido (R-09).
export const getSharedPlan: RequestHandler = async (req, res) => {
  await consume(`rl:plan-link:${req.ip ?? 'unknown'}`, 30, 60);
  const plan = await shareLinksService.getSharedPlan(String(req.params.token), req.user?.id);
  res.set('Cache-Control', 'no-store').json(plan);
};

export const createShareLink: RequestHandler = async (req, res) => {
  res.status(201).json(await shareLinksService.create(req.user!.id, Number(req.params.planId)));
};
