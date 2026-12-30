import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { createConnectors } from '../src/connectors/index.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseConnection } from '../src/db/connection.js';
import { seedMockData } from '../src/db/seed.js';
import type { Server } from 'node:http';

describe('REST API Contract (snake_case, ISO-8601, PATCH, Sync, Export)', () => {
  let db: DatabaseConnection;
  let server: Server;
  let baseUrl: string;

  before(async () => {
    db = createDatabase(':memory:');
    seedMockData(db);
    const config = loadConfig({
      HOST: '127.0.0.1',
      PORT: '3000',
      DB_PATH: ':memory:',
      STEAM_API_KEY: '',
      STEAM_ID: '',
    });
    const connectors = createConnectors(config);
    const { app } = createApp({ db, connectors });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  });

  it('GET /api/health returns ok and db_connected=true', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.status, 'ok');
    assert.equal(body.db_connected, true);
    assert.equal(typeof body.timestamp, 'string');
  });

  it('GET /api/dashboard returns summary, 3 platform statuses, and recent games', async () => {
    const res = await fetch(`${baseUrl}/api/dashboard`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      summary: { total_games: number; average_completion_rate: number };
      platform_statuses: Array<{ platform: string; status: string }>;
      recent_games: Array<{ unlocked_achievements_count: number }>;
    };

    assert.ok(body.summary.total_games >= 10);
    assert.equal(body.platform_statuses.length, 3);
    assert.ok(body.recent_games.length > 0);
    assert.equal(typeof body.recent_games[0].unlocked_achievements_count, 'number');
  });

  it('GET /api/games filters by platform/status/q and PATCH updates user fields', async () => {
    const listRes = await fetch(`${baseUrl}/api/games?platform=psn&q=astro`);
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as {
      games: Array<{ id: number; title: string; notes: string; play_status: string }>;
      total: number;
    };
    assert.equal(listBody.total, 1);
    const astro = listBody.games[0];
    assert.equal(astro.title, 'ASTRO BOT');

    const patchRes = await fetch(`${baseUrl}/api/games/${astro.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        play_status: 'mastered',
        notes: 'Platinum trophy unlocked!',
      }),
    });
    assert.equal(patchRes.status, 200);
    const patchBody = (await patchRes.json()) as {
      game: { play_status: string; notes: string };
    };
    assert.equal(patchBody.game.play_status, 'mastered');
    assert.equal(patchBody.game.notes, 'Platinum trophy unlocked!');

    // GET /api/games/:id?force=true works and preserves PATCHed notes
    const detailRes = await fetch(`${baseUrl}/api/games/${astro.id}?force=true`);
    assert.equal(detailRes.status, 200);
    const detailBody = (await detailRes.json()) as {
      game: { notes: string };
      achievements: Array<{ tier_or_points: string | null }>;
      lazy_fetched: boolean;
    };
    assert.equal(detailBody.lazy_fetched, true);
    assert.equal(detailBody.game.notes, 'Platinum trophy unlocked!');
    assert.ok(
      detailBody.achievements.some((a) => a.tier_or_points === 'platinum'),
    );
  });

  it('POST /api/sync/all, GET /api/sync/logs, and GET /api/export succeed', async () => {
    const syncRes = await fetch(`${baseUrl}/api/sync/all`, { method: 'POST' });
    assert.equal(syncRes.status, 200);
    const syncBody = (await syncRes.json()) as {
      results: Array<{ platform: string; status: string }>;
    };
    assert.equal(syncBody.results.length, 3);

    const logsRes = await fetch(`${baseUrl}/api/sync/logs?limit=10`);
    assert.equal(logsRes.status, 200);
    const logsBody = (await logsRes.json()) as {
      latest_by_platform: unknown[];
      logs: unknown[];
    };
    assert.equal(logsBody.latest_by_platform.length, 3);
    assert.ok(logsBody.logs.length >= 3);

    const exportRes = await fetch(`${baseUrl}/api/export`);
    assert.equal(exportRes.status, 200);
    const exportBody = (await exportRes.json()) as {
      version: string;
      games: Array<{ achievements: unknown[] }>;
      sync_logs: unknown[];
    };
    assert.equal(exportBody.version, '1.0');
    assert.ok(exportBody.games.length >= 10);
    assert.ok(Array.isArray(exportBody.games[0].achievements));
  });
});
