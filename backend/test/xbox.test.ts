import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PsnConnector } from '../src/connectors/psnConnector.js';
import { SteamConnector } from '../src/connectors/steamConnector.js';
import { ConnectorError } from '../src/connectors/types.js';
import { XboxConnector } from '../src/connectors/xboxConnector.js';
import { createDatabase } from '../src/db/connection.js';
import { SavepointRepository } from '../src/db/repositories.js';
import { SyncService } from '../src/services/syncService.js';

describe('XboxConnector (V1.5 OpenXBL Public Gamertag Lookup)', () => {
  it('sends required OpenXBL headers, caches xuid on exact match, caps batch to 5 with concurrency <= 2, and formats Gamerscore', async () => {
    const db = createDatabase(':memory:');
    try {
      const repo = new SavepointRepository(db);
      let searchCalls = 0;
      let activeAchievementFetches = 0;
      let maxConcurrency = 0;
      const fetchedTitleIds: string[] = [];
      const seenHeaders: Array<Record<string, string>> = [];

      const mockTitles = Array.from({ length: 8 }, (_, idx) => ({
        titleId: String(2000 + idx),
        name: `Xbox Game ${idx + 1}`,
        type: 'Game',
        displayImage: `https://images.xbox.com/game-${idx + 1}.jpg`,
        titleHistory: {
          lastTimePlayed: new Date(Date.UTC(2026, 11, 10 + idx)).toISOString(),
        },
        achievement: {
          currentAchievements: 2,
          totalAchievements: 10,
          progressPercentage: 20,
        },
      }));
      // Add a non-game app to ensure it is filtered out
      mockTitles.push({
        titleId: '9999',
        name: 'Xbox Settings App',
        type: 'Application',
        displayImage: '',
        titleHistory: { lastTimePlayed: '2026-12-29T00:00:00Z' },
        achievement: {
          currentAchievements: 0,
          totalAchievements: 0,
          progressPercentage: 0,
        },
      });

      const fetchStub: typeof fetch = async (input, init) => {
        const url = String(input);
        const headers = (init?.headers ?? {}) as Record<string, string>;
        seenHeaders.push(headers);

        if (url.includes('/v2/search/')) {
          searchCalls += 1;
          return new Response(
            JSON.stringify({
              people: [
                { xuid: '11111', gamertag: 'MasterChief99' },
                { xuid: '2533274812345678', gamertag: 'MasterChief' },
              ],
            }),
            { status: 200 },
          );
        }

        if (url.includes('/v2/player/titleHistory/2533274812345678')) {
          return new Response(
            JSON.stringify({
              xuid: '2533274812345678',
              titles: mockTitles,
            }),
            { status: 200 },
          );
        }

        const achMatch = /\/v2\/achievements\/player\/2533274812345678\/title\/(\d+)$/.exec(
          url,
        );
        if (achMatch) {
          activeAchievementFetches += 1;
          maxConcurrency = Math.max(maxConcurrency, activeAchievementFetches);
          fetchedTitleIds.push(achMatch[1]);
          await new Promise((r) => setTimeout(r, 10));
          activeAchievementFetches -= 1;

          return new Response(
            JSON.stringify({
              achievements: [
                {
                  id: '1',
                  name: 'Finish the Fight',
                  description: 'Complete the campaign.',
                  lockedDescription: 'Hidden campaign achievement.',
                  progressState: 'Achieved',
                  mediaAssets: [{ type: 'Icon', url: 'https://images.xbox.com/icon1.png' }],
                  progression: { timeUnlocked: '2026-12-28T12:00:00Z' },
                  rewards: [{ type: 'Gamerscore', value: '50' }],
                },
                {
                  id: '2',
                  name: 'Legendary Hero',
                  description: 'Complete on Legendary.',
                  lockedDescription: 'Beat every mission on Legendary.',
                  progressState: 'NotStarted',
                  mediaAssets: [],
                  progression: { timeUnlocked: '0001-01-01T00:00:00Z' },
                  rewards: [{ type: 'Gamerscore', value: '100' }],
                },
              ],
            }),
            { status: 200 },
          );
        }

        return new Response('Not Found', { status: 404 });
      };

      const xboxConnector = new XboxConnector({
        openXblApiKey: 'test-openxbl-key',
        gamertag: 'masterchief', // lowercase to verify case-insensitive exact match
        fetchImpl: fetchStub,
      });

      const syncService = new SyncService(repo, {
        steam: new SteamConnector({ apiKey: '', steamId: '' }),
        psn: new PsnConnector(),
        xbox: xboxConnector,
      });

      const log = await syncService.syncPlatform('xbox');
      assert.equal(log.status, 'ok');
      assert.equal(searchCalls, 1); // XUID cached across library + 5 achievement fetches!
      assert.equal(fetchedTitleIds.length, 5); // Strict cap of 5 recent games
      assert.ok(maxConcurrency <= 2); // Concurrency <= 2

      // Verify required OpenXBL headers on every request
      for (const h of seenHeaders) {
        assert.equal(h['X-Authorization'], 'test-openxbl-key');
        assert.equal(h['Accept'], 'application/json');
        assert.equal(h['Accept-Language'], 'zh-TW');
      }

      const xboxGames = repo.listGames({ platform: 'xbox' });
      assert.equal(xboxGames.length, 8); // Application filtered out
      assert.equal(xboxGames[0].playtime_minutes, null); // Never faked

      // Verify Gamerscore formatting and unlocked/locked descriptions on synced game
      const syncedGame = xboxGames.find((g) => g.external_id === '2007')!;
      const achievements = repo.getAchievementsByGameId(syncedGame.id);
      assert.equal(achievements.length, 2);
      const unlocked = achievements.find((a) => a.external_id === '1')!;
      const locked = achievements.find((a) => a.external_id === '2')!;
      assert.equal(unlocked.is_unlocked, true);
      assert.equal(unlocked.tier_or_points, '50G');
      assert.equal(locked.is_unlocked, false);
      assert.equal(locked.unlocked_at, null);
      assert.equal(locked.tier_or_points, '100G');

      // Oldest game (external_id = 2000) was NOT in top 5 -> Lazy Fetch populates it
      const oldest = xboxGames.find((g) => g.external_id === '2000')!;
      assert.equal(oldest.achievements_synced_at, null);
      const detail = await syncService.getGameDetail(oldest.id);
      assert.ok(detail);
      assert.equal(detail.lazy_fetched, true);
      assert.equal(detail.achievements.length, 2);
      assert.equal(searchCalls, 1); // XUID still cached!
    } finally {
      db.close();
    }
  });

  it('maps 401, 429, and XBOX_USER_NOT_FOUND cleanly and preserves existing real Xbox games on error', async () => {
    const db = createDatabase(':memory:');
    try {
      const repo = new SavepointRepository(db);
      repo.upsertGames(
        [
          {
            source_platform: 'xbox',
            external_id: 'REAL_XBOX_1',
            title: 'Real Xbox Game',
            cover_url: null,
            playtime_minutes: null,
            last_played_at: '2026-12-28T00:00:00.000Z',
          },
        ],
        '2026-12-28T00:00:00.000Z',
      );

      // 1. 401 Unauthorized -> auth_expired, preserves existing real game
      const conn401 = new XboxConnector({
        openXblApiKey: 'bad-key',
        gamertag: 'MasterChief',
        fetchImpl: async () => new Response('Unauthorized', { status: 401 }),
      });
      const svc401 = new SyncService(repo, {
        steam: new SteamConnector({ apiKey: '', steamId: '' }),
        psn: new PsnConnector(),
        xbox: conn401,
      });
      const log401 = await svc401.syncPlatform('xbox');
      assert.equal(log401.status, 'auth_expired');
      assert.equal(repo.listGames({ platform: 'xbox' }).length, 1);
      assert.equal(repo.listGames({ platform: 'xbox' })[0].title, 'Real Xbox Game');

      // 2. 429 Rate Limit -> rate_limited
      const conn429 = new XboxConnector({
        openXblApiKey: 'key',
        gamertag: 'MasterChief',
        fetchImpl: async () => new Response('Rate limited', { status: 429 }),
      });
      await assert.rejects(
        () => conn429.fetchLibrary(),
        (err: unknown) =>
          err instanceof ConnectorError && err.syncStatus === 'rate_limited',
      );

      // 3. Not found -> XBOX_USER_NOT_FOUND
      const connNotFound = new XboxConnector({
        openXblApiKey: 'key',
        gamertag: 'NoSuchPlayer',
        fetchImpl: async () =>
          new Response(JSON.stringify({ people: [] }), { status: 200 }),
      });
      await assert.rejects(
        () => connNotFound.fetchLibrary(),
        (err: unknown) =>
          err instanceof ConnectorError &&
          err.code === 'XBOX_USER_NOT_FOUND' &&
          err.message.includes('XBOX_USER_NOT_FOUND'),
      );
    } finally {
      db.close();
    }
  });
});
