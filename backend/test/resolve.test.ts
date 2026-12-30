import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { PsnConnector, type PsnApiAdapter } from '../src/connectors/psnConnector.js';
import {
  SteamConnector,
  extractSteamHandle,
} from '../src/connectors/steamConnector.js';
import { XboxConnector } from '../src/connectors/xboxConnector.js';
import { createDatabase, type DatabaseConnection } from '../src/db/connection.js';

describe('POST /api/platforms/:platform/resolve (Public Handle Verification)', () => {
  let db: DatabaseConnection;
  let server: Server;
  let baseUrl: string;

  before(async () => {
    db = createDatabase(':memory:');

    const steamFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('ResolveVanityURL')) {
        if (url.includes('vanityurl=gaben')) {
          return new Response(
            JSON.stringify({
              response: { success: 1, steamid: '76561197960287930' },
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({ response: { success: 42, message: 'No match' } }),
          { status: 200 },
        );
      }
      if (url.includes('GetOwnedGames')) {
        if (url.includes('steamid=76561197960287930')) {
          return new Response(
            JSON.stringify({
              response: { game_count: 15, games: [{ appid: 440 }] },
            }),
            { status: 200 },
          );
        }
        // Private Steam library returns empty object {}
        return new Response(JSON.stringify({ response: {} }), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    };

    const psnApi: PsnApiAdapter = {
      exchangeNpssoForAccessCode: async () => 'code',
      exchangeAccessCodeForAuthTokens: async () => ({
        accessToken: 'tok',
        expiresIn: 3600,
        idToken: 'id',
        refreshToken: 'ref',
        refreshTokenExpiresIn: 86400,
        scope: 'psn',
        tokenType: 'bearer',
      }),
      exchangeRefreshTokenForAuthTokens: async () => ({
        accessToken: 'tok2',
        expiresIn: 3600,
        idToken: 'id',
        refreshToken: 'ref2',
        refreshTokenExpiresIn: 86400,
        scope: 'psn',
        tokenType: 'bearer',
      }),
      makeUniversalSearch: async (_auth, term) => {
        const lower = term.toLowerCase();
        const results =
          lower === 'publicpsn'
            ? [
                {
                  id: '1',
                  type: 'player',
                  score: 100,
                  socialMetadata: {
                    accountId: '100001',
                    country: 'TW',
                    language: 'zh',
                    onlineId: 'PublicPSN',
                    isPsPlus: true,
                    isOfficiallyVerified: false,
                    avatarUrl: '',
                    verifiedUserName: '',
                    highlights: { onlineId: [] },
                  },
                },
              ]
            : lower === 'privatepsn'
              ? [
                  {
                    id: '2',
                    type: 'player',
                    score: 100,
                    socialMetadata: {
                      accountId: '100002',
                      country: 'TW',
                      language: 'zh',
                      onlineId: 'PrivatePSN',
                      isPsPlus: false,
                      isOfficiallyVerified: false,
                      avatarUrl: '',
                      verifiedUserName: '',
                      highlights: { onlineId: [] },
                    },
                  },
                ]
              : [];

        return {
          prefix: term,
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
              totalResultCount: results.length,
              results,
            },
          ],
        };
      },
      getUserTitles: async (_auth, accountId) => {
        if (accountId === '100002') {
          throw Object.assign(new Error('Not permitted by access control'), {
            code: 2240526,
          });
        }
        return {
          trophyTitles: [
            {
              npServiceName: 'trophy2',
              npCommunicationId: 'NPWR_1',
              trophySetVersion: '01.00',
              trophyTitleName: 'ASTRO BOT',
              trophyTitleIconUrl: '',
              trophyTitlePlatform: 'PS5',
              hasTrophyGroups: false,
              definedTrophies: { bronze: 1, silver: 0, gold: 0, platinum: 0 },
              progress: 100,
              earnedTrophies: { bronze: 1, silver: 0, gold: 0, platinum: 0 },
              hiddenFlag: false,
              lastUpdatedDateTime: '2026-12-29T00:00:00Z',
            },
          ],
          totalItemCount: 12,
        };
      },
      getUserPlayedGames: async () => ({
        titles: [],
        totalItemCount: 0,
        nextOffset: 0,
        previousOffset: 0,
      }),
      getTitleTrophies: async () => ({
        trophySetVersion: '01.00',
        hasTrophyGroups: false,
        totalItemCount: 0,
        trophies: [],
      }),
      getUserTrophiesEarnedForTitle: async () => ({
        trophySetVersion: '01.00',
        hasTrophyGroups: false,
        totalItemCount: 0,
        rarestTrophies: [],
        trophies: [],
      }),
    };

    const xboxFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/v2/search/PublicXbox')) {
        return new Response(
          JSON.stringify({
            people: [{ xuid: '2533274800000001', gamertag: 'PublicXbox' }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v2/search/PrivateXbox')) {
        return new Response(
          JSON.stringify({
            people: [{ xuid: '2533274800000002', gamertag: 'PrivateXbox' }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v2/search/')) {
        return new Response(JSON.stringify({ people: [] }), { status: 200 });
      }
      if (url.includes('/v2/player/titleHistory/2533274800000001')) {
        return new Response(
          JSON.stringify({
            titles: [{ titleId: '1', name: 'Forza Horizon 5', type: 'Game' }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v2/player/titleHistory/2533274800000002')) {
        return new Response('Forbidden', { status: 403 });
      }
      return new Response('Not Found', { status: 404 });
    };

    const { app } = createApp({
      db,
      connectors: {
        steam: new SteamConnector({
          apiKey: 'steam-test-key',
          steamId: '',
          fetchImpl: steamFetch,
        }),
        psn: new PsnConnector({
          npssoToken: 'psn-test-npsso',
          onlineId: '',
          api: psnApi,
        }),
        xbox: new XboxConnector({
          openXblApiKey: 'xbox-test-key',
          gamertag: '',
          fetchImpl: xboxFetch,
        }),
      },
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  });

  it('extracts Steam vanity names and SteamID64 from full community URLs', () => {
    assert.deepEqual(extractSteamHandle('https://steamcommunity.com/id/gaben/'), {
      kind: 'vanity',
      value: 'gaben',
    });
    assert.deepEqual(
      extractSteamHandle(
        'https://steamcommunity.com/profiles/76561197960287930/games/?tab=all',
      ),
      {
        kind: 'steam_id',
        value: '76561197960287930',
      },
    );
    assert.deepEqual(extractSteamHandle('76561197960287930'), {
      kind: 'steam_id',
      value: '76561197960287930',
    });
  });

  it('resolves PSN, Xbox, and Steam handles (including full Steam URLs) without writing to SQLite', async () => {
    // 1. PSN ok, private, not_found
    const psnOk = await fetch(`${baseUrl}/api/platforms/psn/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'PublicPSN' }),
    });
    assert.equal(psnOk.status, 200);
    const psnOkBody = (await psnOk.json()) as Record<string, unknown>;
    assert.equal(psnOkBody.platform, 'psn');
    assert.equal(psnOkBody.external_account_id, '100001');
    assert.equal(psnOkBody.privacy_status, 'ok');

    const psnPrivate = await fetch(`${baseUrl}/api/platforms/psn/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'PrivatePSN' }),
    });
    const psnPrivateBody = (await psnPrivate.json()) as Record<string, unknown>;
    assert.equal(psnPrivateBody.privacy_status, 'private');
    assert.equal(psnPrivateBody.external_account_id, '100002');

    const psnMissing = await fetch(`${baseUrl}/api/platforms/psn/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'GhostUser' }),
    });
    const psnMissingBody = (await psnMissing.json()) as Record<string, unknown>;
    assert.equal(psnMissingBody.privacy_status, 'not_found');
    assert.equal(psnMissingBody.external_account_id, null);

    // 2. Xbox ok & private
    const xboxOk = await fetch(`${baseUrl}/api/platforms/xbox/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'PublicXbox' }),
    });
    const xboxOkBody = (await xboxOk.json()) as Record<string, unknown>;
    assert.equal(xboxOkBody.external_account_id, '2533274800000001');
    assert.equal(xboxOkBody.privacy_status, 'ok');

    const xboxPriv = await fetch(`${baseUrl}/api/platforms/xbox/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'PrivateXbox' }),
    });
    const xboxPrivBody = (await xboxPriv.json()) as Record<string, unknown>;
    assert.equal(xboxPrivBody.privacy_status, 'private');

    // 3. Steam full URL vanity & private profile URL
    const steamUrl = await fetch(`${baseUrl}/api/platforms/steam/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'https://steamcommunity.com/id/gaben/' }),
    });
    const steamUrlBody = (await steamUrl.json()) as Record<string, unknown>;
    assert.equal(steamUrlBody.external_account_id, '76561197960287930');
    assert.equal(steamUrlBody.privacy_status, 'ok');

    const steamPriv = await fetch(`${baseUrl}/api/platforms/steam/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        handle: 'https://steamcommunity.com/profiles/76561198000000001/',
      }),
    });
    const steamPrivBody = (await steamPriv.json()) as Record<string, unknown>;
    assert.equal(steamPrivBody.external_account_id, '76561198000000001');
    assert.equal(steamPrivBody.privacy_status, 'private');

    // Verify ZERO writes to games, achievements, or sync_logs
    const gameCount = (
      db.prepare('SELECT COUNT(*) AS c FROM games').get() as { c: number }
    ).c;
    const logCount = (
      db.prepare('SELECT COUNT(*) AS c FROM sync_logs').get() as { c: number }
    ).c;
    assert.equal(gameCount, 0);
    assert.equal(logCount, 0);
  });

  it('returns privacy_status="mock" when service tokens are not configured', async () => {
    const mockDb = createDatabase(':memory:');
    const { app } = createApp({
      db: mockDb,
      connectors: {
        steam: new SteamConnector({ apiKey: '', steamId: '' }),
        psn: new PsnConnector(),
        xbox: new XboxConnector(),
      },
    });

    const mockServer = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const port = (mockServer.address() as AddressInfo).port;
      for (const platform of ['steam', 'psn', 'xbox'] as const) {
        const res = await fetch(
          `http://127.0.0.1:${port}/api/platforms/${platform}/resolve`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ handle: 'AnyUser' }),
          },
        );
        assert.equal(res.status, 200);
        const body = (await res.json()) as Record<string, unknown>;
        assert.equal(body.privacy_status, 'mock');
        assert.equal(body.external_account_id, null);
      }
    } finally {
      await new Promise<void>((resolve) => mockServer.close(() => resolve()));
      mockDb.close();
    }
  });
});
