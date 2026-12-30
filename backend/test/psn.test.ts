import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PsnConnector,
  parseIsoDurationToMinutes,
  resolvePsnServiceName,
  type PsnApiAdapter,
} from '../src/connectors/psnConnector.js';
import { ConnectorError } from '../src/connectors/types.js';
import { SteamConnector } from '../src/connectors/steamConnector.js';
import { XboxConnector } from '../src/connectors/xboxConnector.js';
import { createDatabase } from '../src/db/connection.js';
import { SavepointRepository } from '../src/db/repositories.js';
import { SyncService } from '../src/services/syncService.js';

function createStubPsnApi(overrides: Partial<PsnApiAdapter> = {}): PsnApiAdapter {
  return {
    exchangeNpssoForAccessCode: async () => 'access-code-1',
    exchangeAccessCodeForAuthTokens: async () => ({
      accessToken: 'access-token-1',
      expiresIn: 3600,
      idToken: 'id-token',
      refreshToken: 'refresh-token-1',
      refreshTokenExpiresIn: 86400,
      scope: 'psn:mobile.v2.core',
      tokenType: 'bearer',
    }),
    exchangeRefreshTokenForAuthTokens: async () => ({
      accessToken: 'access-token-refreshed',
      expiresIn: 3600,
      idToken: 'id-token',
      refreshToken: 'refresh-token-2',
      refreshTokenExpiresIn: 86400,
      scope: 'psn:mobile.v2.core',
      tokenType: 'bearer',
    }),
    makeUniversalSearch: async () => ({
      prefix: 'PlayerOne',
      suggestions: [],
      fallbackQueried: false,
      domainResponses: [
        {
          domain: 'SocialAllAccounts',
          domainTitle: 'Players',
          domainTitleMessageId: 'players',
          zeroState: false,
          univexId: '1',
          facetOptions: [],
          next: '',
          totalResultCount: 2,
          results: [
            {
              id: '1',
              type: 'player',
              score: 100,
              socialMetadata: {
                accountId: '999999',
                country: 'TW',
                language: 'zh',
                onlineId: 'PlayerOneExtra',
                isPsPlus: false,
                isOfficiallyVerified: false,
                avatarUrl: '',
                verifiedUserName: '',
                highlights: { onlineId: [] },
              },
            },
            {
              id: '2',
              type: 'player',
              score: 99,
              socialMetadata: {
                accountId: '123456789012345',
                country: 'TW',
                language: 'zh',
                onlineId: 'PlayerOne',
                isPsPlus: true,
                isOfficiallyVerified: false,
                avatarUrl: '',
                verifiedUserName: '',
                highlights: { onlineId: [] },
              },
            },
          ],
        },
      ],
    }),
    getUserTitles: async () => ({
      trophyTitles: [
        {
          npServiceName: 'trophy2',
          npCommunicationId: 'NPWR_PS5_00',
          trophySetVersion: '01.00',
          trophyTitleName: 'ASTRO BOT',
          trophyTitleIconUrl: 'https://image.api.playstation.com/astro.png',
          trophyTitlePlatform: 'PS5',
          hasTrophyGroups: false,
          definedTrophies: { bronze: 1, silver: 1, gold: 1, platinum: 1 },
          progress: 100,
          earnedTrophies: { bronze: 1, silver: 1, gold: 1, platinum: 1 },
          hiddenFlag: false,
          lastUpdatedDateTime: '2026-12-29T10:00:00Z',
        },
        {
          npServiceName: 'trophy',
          npCommunicationId: 'NPWR_PS4_00',
          trophySetVersion: '01.00',
          trophyTitleName: 'Bloodborne',
          trophyTitleIconUrl: 'https://image.api.playstation.com/bb.png',
          trophyTitlePlatform: 'PS4',
          hasTrophyGroups: false,
          definedTrophies: { bronze: 1, silver: 0, gold: 0, platinum: 0 },
          progress: 50,
          earnedTrophies: { bronze: 1, silver: 0, gold: 0, platinum: 0 },
          hiddenFlag: false,
          lastUpdatedDateTime: '2026-12-28T08:00:00Z',
        },
      ],
      totalItemCount: 2,
    }),
    getUserPlayedGames: async () => ({
      titles: [
        {
          titleId: 'PPSA00001_00',
          name: 'ASTRO BOT',
          localizedName: 'ASTRO BOT',
          imageUrl: '',
          localizedImageUrl: '',
          category: 'ps5_native_game',
          service: 'none',
          playCount: 12,
          concept: { id: 1, titleIds: [], name: 'ASTRO BOT', media: { audios: [], videos: [], images: [] } },
          media: {},
          firstPlayedDateTime: '2026-12-20T00:00:00Z',
          lastPlayedDateTime: '2026-12-29T10:00:00Z',
          playDuration: 'PT12H30M0S',
        },
      ],
      totalItemCount: 1,
      nextOffset: 0,
      previousOffset: 0,
    }),
    getTitleTrophies: async () => ({
      trophySetVersion: '01.00',
      hasTrophyGroups: false,
      totalItemCount: 2,
      trophies: [
        {
          trophyId: 0,
          trophyHidden: false,
          trophyType: 'platinum',
          trophyName: 'Astro-nomical!',
          trophyDetail: 'Earn all trophies',
          trophyIconUrl: 'https://image.api.playstation.com/plat.png',
        },
        {
          trophyId: 1,
          trophyHidden: false,
          trophyType: 'bronze',
          trophyName: 'First Step',
          trophyDetail: 'Complete stage 1',
          trophyIconUrl: 'https://image.api.playstation.com/bronze.png',
        },
      ],
    }),
    getUserTrophiesEarnedForTitle: async () => ({
      trophySetVersion: '01.00',
      hasTrophyGroups: false,
      totalItemCount: 2,
      rarestTrophies: [],
      trophies: [
        {
          trophyId: 0,
          trophyHidden: false,
          trophyType: 'platinum',
          earned: true,
          earnedDateTime: '2026-12-29T10:00:00Z',
        },
        {
          trophyId: 1,
          trophyHidden: false,
          trophyType: 'bronze',
          earned: false,
        },
      ],
    }),
    ...overrides,
  };
}

describe('PsnConnector (V1.5 Real Public ID Lookup)', () => {
  it('parses ISO duration and resolves PS5 vs PS4/PS3/PSVita npServiceName', () => {
    assert.equal(parseIsoDurationToMinutes('PT12H30M0S'), 750);
    assert.equal(parseIsoDurationToMinutes('P1DT2H15M'), 1575);
    assert.equal(parseIsoDurationToMinutes(undefined), null);

    assert.equal(resolvePsnServiceName('PS5'), undefined);
    assert.equal(resolvePsnServiceName('PS4,PS5'), undefined);
    assert.equal(resolvePsnServiceName('PS4'), 'trophy');
    assert.equal(resolvePsnServiceName('PS3'), 'trophy');
    assert.equal(resolvePsnServiceName('PSVITA'), 'trophy');
  });

  it('exact-matches onlineId case-insensitively, caches accountId & auth tokens, and refreshes on expiry', async () => {
    let currentMs = 1_700_000_000_000;
    let npssoCalls = 0;
    let refreshCalls = 0;
    let searchCalls = 0;
    const serviceNameByTitle = new Map<string, string | undefined>();

    const api = createStubPsnApi({
      exchangeNpssoForAccessCode: async () => {
        npssoCalls += 1;
        return 'code-1';
      },
      exchangeRefreshTokenForAuthTokens: async () => {
        refreshCalls += 1;
        return {
          accessToken: 'refreshed-access-token',
          expiresIn: 3600,
          idToken: 'id',
          refreshToken: 'refresh-2',
          refreshTokenExpiresIn: 86400,
          scope: 'psn',
          tokenType: 'bearer',
        };
      },
      makeUniversalSearch: async (auth, term, domain) => {
        searchCalls += 1;
        return createStubPsnApi().makeUniversalSearch(auth, term, domain);
      },
      getTitleTrophies: async (auth, npCommId, groupId, opts) => {
        serviceNameByTitle.set(npCommId, opts?.npServiceName);
        return createStubPsnApi().getTitleTrophies(auth, npCommId, groupId, opts);
      },
    });

    const connector = new PsnConnector({
      npssoToken: 'valid-64-char-npsso',
      onlineId: 'playerone', // lowercase to verify case-insensitive exact match
      api,
      now: () => currentMs,
    });

    const lib = await connector.fetchLibrary();
    assert.equal(lib.mode, 'live');
    assert.equal(lib.games.length, 2);
    assert.equal(lib.games[0].playtime_minutes, 750);
    assert.equal(lib.games[1].playtime_minutes, null);
    assert.equal(npssoCalls, 1);
    assert.equal(searchCalls, 1);

    // Fetch PS5 and PS4 trophies -> should reuse cached token & accountId and pick right npServiceName
    const ps5Trophies = await connector.fetchGameAchievements('NPWR_PS5_00');
    const ps4Trophies = await connector.fetchGameAchievements('NPWR_PS4_00');
    assert.equal(ps5Trophies.achievements.length, 2);
    assert.equal(ps5Trophies.achievements[0].tier_or_points, 'platinum');
    assert.equal(ps4Trophies.achievements.length, 2);
    assert.equal(serviceNameByTitle.get('NPWR_PS5_00'), undefined);
    assert.equal(serviceNameByTitle.get('NPWR_PS4_00'), 'trophy');
    assert.equal(npssoCalls, 1);
    assert.equal(searchCalls, 1);

    // Advance clock past access token expiry (but within refresh token expiry)
    currentMs += 3600 * 1000;
    await connector.fetchGameAchievements('NPWR_PS5_00');
    assert.equal(refreshCalls, 1);
    assert.equal(npssoCalls, 1);
  });

  it('retries cold-start Lazy Fetch with npServiceName="trophy" ONLY on 404, never on 401 or 429', async () => {
    // 1. 404 on PS5 (undefined) -> retries with "trophy" and succeeds
    const calls404: Array<string | undefined> = [];
    const api404 = createStubPsnApi({
      getTitleTrophies: async (auth, npCommId, groupId, opts) => {
        calls404.push(opts?.npServiceName);
        if (opts?.npServiceName === undefined) {
          throw Object.assign(new Error('Resource not found'), { status: 404 });
        }
        return createStubPsnApi().getTitleTrophies(auth, npCommId, groupId, opts);
      },
    });
    const conn404 = new PsnConnector({
      npssoToken: 'npsso',
      onlineId: 'PlayerOne',
      api: api404,
    });
    const res404 = await conn404.fetchGameAchievements('NPWR_COLD_PS4');
    assert.equal(res404.achievements.length, 2);
    assert.deepEqual(calls404, [undefined, 'trophy']);

    // 2. 401 Unauthorized -> MUST NOT retry with "trophy", throws auth_expired
    const calls401: Array<string | undefined> = [];
    const api401 = createStubPsnApi({
      getTitleTrophies: async (_auth, _npCommId, _groupId, opts) => {
        calls401.push(opts?.npServiceName);
        throw Object.assign(new Error('Unauthorized'), { status: 401 });
      },
    });
    const conn401 = new PsnConnector({
      npssoToken: 'npsso',
      onlineId: 'PlayerOne',
      api: api401,
    });
    await assert.rejects(
      () => conn401.fetchGameAchievements('NPWR_ANY'),
      (err: unknown) =>
        err instanceof ConnectorError && err.syncStatus === 'auth_expired',
    );
    assert.deepEqual(calls401, [undefined]);

    // 3. 429 Too Many Requests -> MUST NOT retry with "trophy", throws rate_limited
    const calls429: Array<string | undefined> = [];
    const api429 = createStubPsnApi({
      getTitleTrophies: async (_auth, _npCommId, _groupId, opts) => {
        calls429.push(opts?.npServiceName);
        throw Object.assign(new Error('Too Many Requests'), { status: 429 });
      },
    });
    const conn429 = new PsnConnector({
      npssoToken: 'npsso',
      onlineId: 'PlayerOne',
      api: api429,
    });
    await assert.rejects(
      () => conn429.fetchGameAchievements('NPWR_ANY'),
      (err: unknown) =>
        err instanceof ConnectorError && err.syncStatus === 'rate_limited',
    );
    assert.deepEqual(calls429, [undefined]);
  });

  it('silently keeps playtime_minutes=null when getUserPlayedGames fails and preserves cached real data on 401/429/private', async () => {
    const db = createDatabase(':memory:');
    try {
      const repo = new SavepointRepository(db);

      // Sync once with restricted playedGames -> should succeed with playtime_minutes = null
      const liveConnector = new PsnConnector({
        npssoToken: 'npsso',
        onlineId: 'PlayerOne',
        api: createStubPsnApi({
          getUserPlayedGames: async () => {
            throw Object.assign(new Error('Not permitted by access control'), {
              status: 403,
            });
          },
        }),
      });

      const syncService = new SyncService(repo, {
        steam: new SteamConnector({ apiKey: '', steamId: '' }),
        psn: liveConnector,
        xbox: new XboxConnector(),
      });

      const okLog = await syncService.syncPlatform('psn');
      assert.equal(okLog.status, 'ok');
      const psnGames = repo.listGames({ platform: 'psn' });
      assert.equal(psnGames.length, 2);
      assert.equal(psnGames[0].playtime_minutes, null);

      // Now simulate private profile error -> must log 'error' with privacy hint and NOT overwrite existing real games
      const privateConnector = new PsnConnector({
        npssoToken: 'npsso',
        onlineId: 'PlayerOne',
        api: createStubPsnApi({
          getUserTitles: async () => ({
            trophyTitles: [],
            totalItemCount: 0,
          }),
        }),
      });

      const syncServicePrivate = new SyncService(repo, {
        steam: new SteamConnector({ apiKey: '', steamId: '' }),
        psn: privateConnector,
        xbox: new XboxConnector(),
      });

      const errLog = await syncServicePrivate.syncPlatform('psn');
      assert.equal(errLog.status, 'error');
      assert.match(errLog.message, /隱私/);
      const preserved = repo.listGames({ platform: 'psn' });
      assert.equal(preserved.length, 2);
      assert.ok(preserved.some((g) => g.external_id === 'NPWR_PS5_00'));
    } finally {
      db.close();
    }
  });
});
