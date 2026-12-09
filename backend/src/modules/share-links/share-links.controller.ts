import type { RequestHandler } from 'express';
import { shareLinksService } from './share-links.service.js';

// validatePlanId (en plans.routes) ya garantizó que :planId es un entero positivo.
export const getShareLink: RequestHandler = async (req, res) => {
  res.json(await shareLinksService.getStatus(req.user!.id, Number(req.params.planId)));
};

export const createShareLink: RequestHandler = async (req, res) => {
  res.status(201).json(await shareLinksService.create(req.user!.id, Number(req.params.planId)));
};
