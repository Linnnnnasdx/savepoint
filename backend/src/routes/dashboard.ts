import { Router } from 'express';
import type { SavepointRepository } from '../db/repositories.js';

export function createDashboardRouter(repo: SavepointRepository): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const dashboard = repo.getDashboard();
    res.json(dashboard);
  });

  return router;
}
