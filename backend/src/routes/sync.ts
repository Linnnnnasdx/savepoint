import { Router } from 'express';
import { z } from 'zod';
import type { SavepointRepository } from '../db/repositories.js';
import { SyncLockError } from '../services/syncLock.js';
import type { SyncService } from '../services/syncService.js';
import { PLATFORMS } from '../types.js';

const platformTargetSchema = z.enum(['all', ...PLATFORMS]);

const syncLogsQuerySchema = z.object({
  platform: z.enum(PLATFORMS).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export function createSyncRouter(
  repo: SavepointRepository,
  syncService: SyncService,
): Router {
  const router = Router();

  router.get('/logs', (req, res) => {
    const parsed = syncLogsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        error: 'invalid_query',
        message: 'Invalid query parameters',
        details: parsed.error.flatten(),
      });
      return;
    }

    const latestByPlatform = repo.getLatestSyncLogByPlatform();
    const logs = repo.listSyncLogs(parsed.data.platform, parsed.data.limit);
    res.json({
      latest_by_platform: latestByPlatform,
      logs,
    });
  });

  router.post('/:platform', async (req, res, next) => {
    try {
      const parsedTarget = platformTargetSchema.safeParse(req.params.platform);
      if (!parsedTarget.success) {
        res.status(400).json({
          error: 'invalid_platform',
          message: 'Platform must be one of: all, steam, psn, xbox',
        });
        return;
      }

      const target = parsedTarget.data;
      if (target === 'all') {
        const outcome = await syncService.syncAll();
        res.json(outcome);
        return;
      }

      const log = await syncService.syncPlatform(target);
      res.json({
        results: [log],
        skipped_locked: [],
      });
    } catch (err) {
      if (err instanceof SyncLockError) {
        res.status(409).json({
          error: 'sync_in_progress',
          platform: err.platform,
          message: err.message,
        });
        return;
      }
      next(err);
    }
  });

  return router;
}
