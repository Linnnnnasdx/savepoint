import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PsnConnector } from '../src/connectors/psnConnector.js';
import { SteamConnector } from '../src/connectors/steamConnector.js';
import { ConnectorError, type PlatformConnector } from '../src/connectors/types.js';
import { XboxConnector } from '../src/connectors/xboxConnector.js';
import { createDatabase } from '../src/db/connection.js';
import { SavepointRepository } from '../src/db/repositories.js';
import { SyncLock, SyncLockError } from '../src/services/syncLock.js';
import {
  RECENT_ACHIEVEMENT_BATCH_LIMIT,
  SyncService,
} from '../src/services/syncService.js';
import type { PlatformAchievementInput, PlatformGameInput } from '../src/types.js';

describe('Connectors, SyncLock, Throttling & Lazy Fetch', () => {
  it('prevents concurrent sync on the same platform with SyncLock', async () => {
    const lock = new SyncLock();
    let releaseFirst!: () => void;
    const firstDone = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const p1 = lock.withLock('steam', async () => {
      await firstDone;
      return 'first';
    });

    assert.equal(lock.isLocked('steam'), true);
    assert.equal(lock.isLocked('psn'), false);

    await assert.rejects(
      () => lock.withLock('steam', async () => 'second'),
      SyncLockError,
    );

    releaseFirst();
    assert.equal(await p1, 'first');
    assert.equal(lock.isLocked('steam'), false);
  });

  it('caps batch achievement fetch to top 20 recent games with max concurrency 3 and lazy fetches the rest', async () => {
    const db = createDatabase(':memory:');
    try {
      const repo = new SavepointRepository(db);
      const games: PlatformGameInput[] = Array.from({ length: 25 }, (_, i) => ({
        source_platform: 'steam',
        external_id: String(1000 + i),
        title: `Steam Game ${i + 1}`,
        cover_url: null,
        playtime_minutes: (i + 1) * 10,
        last_played_at: new Date(Date.UTC(2026, 11, 1 + i)).toISOString(),
      }));

      let activeFetches = 0;
      let maxObservedConcurrency = 0;
      const fetchedIds: string[] = [];

      const customSteam: PlatformConnector = {
        platform: 'steam',
        recentAchievementBatchLimit: RECENT_ACHIEVEMENT_BATCH_LIMIT,
        achievementFetchConcurrency: 3,
        getMockLibrary: () => ({ games: [], achievementsByExternalId: new Map() }),
        resolveHandle: async (handle) => ({
          platform: 'steam',
          handle,
          external_account_id: '76561198000000000',
          privacy_status: 'ok',
          message: 'ok',
        }),
        fetchLibrary: async () => ({
          games,
          mode: 'live',
          status: 'ok',
          message: 'Synced 25 mock-live games',
        }),
        fetchGameAchievements: async (externalId: string) => {
          activeFetches += 1;
          maxObservedConcurrency = Math.max(maxObservedConcurrency, activeFetches);
          fetchedIds.push(externalId);
          await new Promise((r) => setTimeout(r, 10));
          activeFetches -= 1;
          const ach: PlatformAchievementInput[] = [
            {
              external_id: `ACH_${externalId}`,
              title: `Achievement for ${externalId}`,
              description: 'Unlocked during test',
              icon_url: null,
              is_unlocked: true,
              unlocked_at: '2026-12-28T00:00:00.000Z',
              tier_or_points: null,
            },
          ];
          return { achievements: ach, mode: 'live' };
        },
      };

      const syncService = new SyncService(repo, {
        steam: customSteam,
        psn: new PsnConnector(),
        xbox: new XboxConnector(),
      });

      const log = await syncService.syncPlatform('steam');
      assert.equal(log.status, 'ok');
      assert.equal(fetchedIds.length, RECENT_ACHIEVEMENT_BATCH_LIMIT);
      assert.ok(maxObservedConcurrency <= 3);

      // Oldest game (external_id = 1000) was NOT in the top 20 batch -> achievements_synced_at is null
      const allGames = repo.listGames({ platform: 'steam' });
      const oldest = allGames.find((g) => g.external_id === '1000')!;
      assert.equal(oldest.achievements_synced_at, null);
      assert.equal(oldest.total_achievements_count, 0);

      // Opening detail triggers Lazy Fetch
      const detail1 = await syncService.getGameDetail(oldest.id);
      assert.ok(detail1);
      assert.equal(detail1.lazy_fetched, true);
      assert.equal(detail1.achievements.length, 1);

      // Second open uses SQLite cache (lazy_fetched = false)
      const detail2 = await syncService.getGameDetail(oldest.id);
      assert.ok(detail2);
      assert.equal(detail2.lazy_fetched, false);

      // Pull-to-refresh with force=true bypasses achievements_synced_at cache
      const detail3 = await syncService.getGameDetail(oldest.id, { force: true });
      assert.ok(detail3);
      assert.equal(detail3.lazy_fetched, true);
    } finally {
      db.close();
    }
  });

  it('degrades Steam to mock when DB is empty on upstream failure, but preserves real data if already cached', async () => {
    const db = createDatabase(':memory:');
    try {
      const repo = new SavepointRepository(db);

      const failingSteam = new SteamConnector({
        apiKey: 'fake-key',
        steamId: '76561198000000000',
        fetchImpl: async () => new Response('Rate limited', { status: 429 }),
      });

      const syncService = new SyncService(repo, {
        steam: failingSteam,
        psn: new PsnConnector(),
        xbox: new XboxConnector(),
      });

      // Empty DB -> logs rate_limited AND degrades to mock fixture
      const log1 = await syncService.syncPlatform('steam');
      assert.equal(log1.status, 'rate_limited');
      assert.ok(repo.countGamesByPlatform('steam') > 0);

      // Replace with one real Steam game and test upstream auth_expired preserves it
      db.prepare("DELETE FROM games WHERE source_platform = 'steam'").run();
      repo.upsertGames(
        [
          {
            source_platform: 'steam',
            external_id: '999999',
            title: 'Real Owned Game',
            cover_url: null,
            playtime_minutes: 500,
            last_played_at: '2026-12-29T00:00:00.000Z',
          },
        ],
        '2026-12-29T00:00:00.000Z',
      );

      const authFailConnector: PlatformConnector = {
        platform: 'steam',
        recentAchievementBatchLimit: RECENT_ACHIEVEMENT_BATCH_LIMIT,
        achievementFetchConcurrency: 3,
        getMockLibrary: () => failingSteam.getMockLibrary(),
        resolveHandle: async (handle) => ({
          platform: 'steam',
          handle,
          external_account_id: null,
          privacy_status: 'not_found',
          message: 'not found',
        }),
        fetchLibrary: async () => {
          throw new ConnectorError('auth_expired', 'Invalid Steam API key');
        },
        fetchGameAchievements: async () => ({ achievements: [], mode: 'live' }),
      };

      const syncService2 = new SyncService(repo, {
        steam: authFailConnector,
        psn: new PsnConnector(),
        xbox: new XboxConnector(),
      });

      const log2 = await syncService2.syncPlatform('steam');
      assert.equal(log2.status, 'auth_expired');
      const remaining = repo.listGames({ platform: 'steam' });
      assert.equal(remaining.length, 1);
      assert.equal(remaining[0].title, 'Real Owned Game');
    } finally {
      db.close();
    }
  });
});
