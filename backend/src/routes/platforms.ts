import { Router } from 'express';
import { z } from 'zod';
import type { ConnectorRegistry } from '../connectors/index.js';
import { ConnectorError } from '../connectors/types.js';
import { PLATFORMS } from '../types.js';

const platformParamSchema = z.enum(PLATFORMS);

const resolveBodySchema = z
  .object({
    handle: z.string().trim().min(1, 'handle is required').max(200),
  })
  .strict();

export function createPlatformsRouter(connectors: ConnectorRegistry): Router {
  const router = Router();

  router.post('/:platform/resolve', async (req, res, next) => {
    try {
      const parsedPlatform = platformParamSchema.safeParse(req.params.platform);
      if (!parsedPlatform.success) {
        res.status(400).json({
          error: 'invalid_platform',
          message: 'Platform must be one of: steam, psn, xbox',
        });
        return;
      }

      const parsedBody = resolveBodySchema.safeParse(req.body);
      if (!parsedBody.success) {
        res.status(400).json({
          error: 'invalid_body',
          message: 'Request body must include a non-empty "handle" string',
          details: parsedBody.error.flatten(),
        });
        return;
      }

      const connector = connectors[parsedPlatform.data];
      const result = await connector.resolveHandle(parsedBody.data.handle);
      res.json(result);
    } catch (err) {
      if (err instanceof ConnectorError) {
        const httpStatus =
          err.syncStatus === 'auth_expired'
            ? 401
            : err.syncStatus === 'rate_limited'
              ? 429
              : 502;
        res.status(httpStatus).json({
          error: err.syncStatus,
          code: err.code ?? err.syncStatus,
          message: err.message,
        });
        return;
      }
      next(err);
    }
  });

  return router;
}
