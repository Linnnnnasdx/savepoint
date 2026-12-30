import { Router } from 'express';
import type { SavepointRepository } from '../db/repositories.js';

export function createExportRouter(repo: SavepointRepository): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const snapshot = repo.exportSnapshot();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="savepoint-backup.json"',
    );
    res.json(snapshot);
  });

  return router;
}
