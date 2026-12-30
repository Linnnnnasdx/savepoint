import { Router } from 'express';
import { z } from 'zod';
import type { SavepointRepository } from '../db/repositories.js';
import type { SyncService } from '../services/syncService.js';
import { PLATFORMS, PLAY_STATUSES } from '../types.js';

const listGamesQuerySchema = z.object({
  platform: z.enum(PLATFORMS).optional(),
  status: z.enum(PLAY_STATUSES).optional(),
  q: z.string().max(200).optional(),
  sort: z
    .enum(['last_played_desc', 'title_asc', 'playtime_desc', 'completion_desc'])
    .optional(),
});

const patchGameBodySchema = z
  .object({
    play_status: z.enum(PLAY_STATUSES).optional(),
    notes: z.string().max(10_000).optional(),
    canonical_game_id: z.string().max(200).nullable().optional(),
  })
  .strict();

function parseGameId(rawId: string | string[] | undefined): number | null {
  if (typeof rawId !== 'string' || !/^\d+$/.test(rawId)) {
    return null;
  }
  const id = Number.parseInt(rawId, 10);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function parseBoolQuery(value: unknown, defaultValue: boolean): boolean {
  if (value === undefined) {
    return defaultValue;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') {
      return true;
    }
    if (normalized === 'false' || normalized === '0') {
      return false;
    }
  }
  return defaultValue;
}

export function createGamesRouter(
  repo: SavepointRepository,
  syncService: SyncService,
): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const parsed = listGamesQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        error: 'invalid_query',
        message: 'Invalid query parameters',
        details: parsed.error.flatten(),
      });
      return;
    }

    const games = repo.listGames(parsed.data);
    res.json({
      games,
      total: games.length,
    });
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const gameId = parseGameId(req.params.id);
      if (gameId === null) {
        res.status(400).json({
          error: 'invalid_id',
          message: 'Game ID must be a positive integer',
        });
        return;
      }

      const lazyFetch = parseBoolQuery(req.query.lazy_fetch, true);
      const force = parseBoolQuery(req.query.force, false);

      const detail = await syncService.getGameDetail(gameId, {
        lazyFetch,
        force,
      });

      if (!detail) {
        res.status(404).json({
          error: 'not_found',
          message: `Game ${gameId} not found`,
        });
        return;
      }

      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/achievements/refresh', async (req, res, next) => {
    try {
      const gameId = parseGameId(req.params.id);
      if (gameId === null) {
        res.status(400).json({
          error: 'invalid_id',
          message: 'Game ID must be a positive integer',
        });
        return;
      }

      const detail = await syncService.getGameDetail(gameId, {
        lazyFetch: true,
        force: true,
      });

      if (!detail) {
        res.status(404).json({
          error: 'not_found',
          message: `Game ${gameId} not found`,
        });
        return;
      }

      res.json({
        game: detail.game,
        achievements: detail.achievements,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', (req, res) => {
    const gameId = parseGameId(req.params.id);
    if (gameId === null) {
      res.status(400).json({
        error: 'invalid_id',
        message: 'Game ID must be a positive integer',
      });
      return;
    }

    const parsed = patchGameBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'invalid_body',
        message: 'Invalid patch payload',
        details: parsed.error.flatten(),
      });
      return;
    }

    const updated = repo.patchGame(gameId, parsed.data);
    if (!updated) {
      res.status(404).json({
        error: 'not_found',
        message: `Game ${gameId} not found`,
      });
      return;
    }

    res.json({ game: updated });
  });

  return router;
}
