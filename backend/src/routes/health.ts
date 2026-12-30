import { Router } from 'express';
import type { DatabaseConnection } from '../db/connection.js';

export function createHealthRouter(db: DatabaseConnection): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    let dbConnected = false;
    try {
      db.prepare('SELECT 1').get();
      dbConnected = true;
    } catch {
      dbConnected = false;
    }

    res.status(dbConnected ? 200 : 503).json({
      status: dbConnected ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      db_connected: dbConnected,
    });
  });

  return router;
}
