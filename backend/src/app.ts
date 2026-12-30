import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { ConnectorRegistry } from './connectors/index.js';
import type { DatabaseConnection } from './db/connection.js';
import { SavepointRepository } from './db/repositories.js';
import { createDashboardRouter } from './routes/dashboard.js';
import { createExportRouter } from './routes/export.js';
import { createGamesRouter } from './routes/games.js';
import { createHealthRouter } from './routes/health.js';
import { createPlatformsRouter } from './routes/platforms.js';
import { createSyncRouter } from './routes/sync.js';
import { SyncLock } from './services/syncLock.js';
import { SyncService } from './services/syncService.js';

export interface CreateAppOptions {
  db: DatabaseConnection;
  connectors: ConnectorRegistry;
  syncLock?: SyncLock;
}

export interface AppContext {
  app: Express;
  repo: SavepointRepository;
  syncService: SyncService;
}

export function createApp(options: CreateAppOptions): AppContext {
  const repo = new SavepointRepository(options.db);
  const syncService = new SyncService(
    repo,
    options.connectors,
    options.syncLock ?? new SyncLock(),
  );

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/health', createHealthRouter(options.db));
  app.use('/api/dashboard', createDashboardRouter(repo));
  app.use('/api/games', createGamesRouter(repo, syncService));
  app.use('/api/platforms', createPlatformsRouter(options.connectors));
  app.use('/api/sync', createSyncRouter(repo, syncService));
  app.use('/api/export', createExportRouter(repo));

  app.use((_req, res) => {
    res.status(404).json({
      error: 'not_found',
      message: 'Endpoint not found',
    });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[Savepoint API Error]', err);
    res.status(500).json({
      error: 'internal_server_error',
      message: err instanceof Error ? err.message : 'Unexpected server error',
    });
  });

  return { app, repo, syncService };
}
