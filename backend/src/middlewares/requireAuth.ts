import type { RequestHandler } from 'express';
import { getAuthenticatedUserId } from '../utils/session.ts';

export const requireAuth: RequestHandler = (req, _res, next) => {
  getAuthenticatedUserId(req);
  next();
};
