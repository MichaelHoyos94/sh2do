import type { RequestHandler } from 'express';
import { usersService } from './users.service.js';

export const getCurrentUser: RequestHandler = async (req, res) => {
  res.json(await usersService.getCurrent(req.user!.id));
};

export const getMyPreferences: RequestHandler = async (req, res) => {
  res.json(await usersService.getPreferences(req.user!.id));
};

export const updateMyPreferences: RequestHandler = async (req, res) => {
  res.json(await usersService.updatePreferences(req.user!.id, req.body));
};
