import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { buildOverview } from '../services/herdAnalytics.js';

export const overviewRouter = Router();

overviewRouter.get('/', (_req, res) => {
  const overview = buildOverview(getDb());
  res.json({ ok: true, ...overview });
});
