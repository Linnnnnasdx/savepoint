import { STEAM_MOCK_GAMES } from '../fixtures/steamMock.js';
import type {
  PlatformAchievementInput,
  PlatformGameInput,
} from '../types.js';
import {
  ConnectorError,
  type ConnectorAchievementsResult,
  type ConnectorLibraryResult,
  type PlatformConnector,
} from './types.js';

export interface SteamConnectorOptions {
  apiKey: string;
  steamId: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface SteamOwnedGameRaw {
  appid: number;
  name?: string;
  playtime_forever?: number;
  rtime_last_played?: number;
}

interface SteamOwnedGamesResponse {
  response?: {
    game_count?: number;
    games?: SteamOwnedGameRaw[];
  };
}

interface SteamPlayerAchievementRaw {
  apiname: string;
  achieved: number;
  unlocktime?: number;
  name?: string;
  description?: string;
}

interface SteamPlayerAchievementsResponse {
  playerstats?: {
    success?: boolean;
    error?: string;
    achievements?: SteamPlayerAchievementRaw[];
  };
}

interface SteamSchemaAchievementRaw {
  name: string;
  displayName?: string;
  description?: string;
  icon?: string;
  icongray?: string;
}

interface SteamSchemaResponse {
  game?: {
    availableGameStats?: {
      achievements?: SteamSchemaAchievementRaw[];
    };
  };
}

const STEAM_API_BASE = 'https://api.steampowered.com';

export class SteamConnector implements PlatformConnector {
  readonly platform = 'steam' as const;
  private readonly apiKey: string;
  private readonly steamId: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: SteamConnectorOptions) {
    this.apiKey = options.apiKey.trim();
    this.steamId = options.steamId.trim();
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  private get hasCredentials(): boolean {
    return this.apiKey.length > 0 && this.steamId.length > 0;
  }

  getMockLibrary(): {
    games: PlatformGameInput[];
    achievementsByExternalId: Map<string, PlatformAchievementInput[]>;
  } {
    const achievementsByExternalId = new Map<string, PlatformAchievementInput[]>();
    const games: PlatformGameInput[] = STEAM_MOCK_GAMES.map((item) => {
      achievementsByExternalId.set(item.external_id, item.achievements);
      return {
        source_platform: 'steam',
        external_id: item.external_id,
        title: item.title,
        cover_url: item.cover_url,
        default_play_status: item.default_play_status,
        playtime_minutes: item.playtime_minutes,
        last_played_at: item.last_played_at,
      };
    });
    return { games, achievementsByExternalId };
  }

  async fetchLibrary(): Promise<ConnectorLibraryResult> {
    if (!this.hasCredentials) {
      const mock = this.getMockLibrary();
      return {
        games: mock.games,
        mode: 'mock',
        status: 'mock',
        message: 'STEAM_API_KEY or STEAM_ID not configured; loaded Steam mock fixture',
      };
    }

    const url = new URL(`${STEAM_API_BASE}/IPlayerService/GetOwnedGames/v1/`);
    url.searchParams.set('key', this.apiKey);
    url.searchParams.set('steamid', this.steamId);
    url.searchParams.set('include_appinfo', '1');
    url.searchParams.set('include_played_free_games', '1');
    url.searchParams.set('format', 'json');

    const data = await this.fetchJson<SteamOwnedGamesResponse>(url);
    const rawGames = data.response?.games ?? [];

    const games: PlatformGameInput[] = rawGames.map((game) => {
      const appId = String(game.appid);
      const lastPlayedAt =
        typeof game.rtime_last_played === 'number' && game.rtime_last_played > 0
          ? new Date(game.rtime_last_played * 1000).toISOString()
          : null;
      const playtimeMinutes =
        typeof game.playtime_forever === 'number' && game.playtime_forever >= 0
          ? game.playtime_forever
          : null;

      return {
        source_platform: 'steam',
        external_id: appId,
        title: game.name?.trim() || `Steam App ${appId}`,
        cover_url: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900_2x.jpg`,
        default_play_status:
          playtimeMinutes !== null && playtimeMinutes > 0 ? 'playing' : 'backlog',
        playtime_minutes: playtimeMinutes,
        last_played_at: lastPlayedAt,
      };
    });

    return {
      games,
      mode: 'live',
      status: 'ok',
      message: `Synced ${games.length} games from Steam Web API`,
    };
  }

  async fetchGameAchievements(
    externalGameId: string,
  ): Promise<ConnectorAchievementsResult> {
    if (!this.hasCredentials) {
      const mock = this.getMockLibrary();
      return {
        achievements: mock.achievementsByExternalId.get(externalGameId) ?? [],
        mode: 'mock',
      };
    }

    const playerUrl = new URL(
      `${STEAM_API_BASE}/ISteamUserStats/GetPlayerAchievements/v1/`,
    );
    playerUrl.searchParams.set('appid', externalGameId);
    playerUrl.searchParams.set('key', this.apiKey);
    playerUrl.searchParams.set('steamid', this.steamId);
    playerUrl.searchParams.set('l', 'english');

    const schemaUrl = new URL(
      `${STEAM_API_BASE}/ISteamUserStats/GetSchemaForGame/v2/`,
    );
    schemaUrl.searchParams.set('appid', externalGameId);
    schemaUrl.searchParams.set('key', this.apiKey);
    schemaUrl.searchParams.set('l', 'english');

    let playerResp: SteamPlayerAchievementsResponse;
    try {
      playerResp = await this.fetchJson<SteamPlayerAchievementsResponse>(playerUrl, {
        allowBadRequest: true,
      });
    } catch (err) {
      if (err instanceof ConnectorError) {
        throw err;
      }
      throw new ConnectorError(
        'error',
        err instanceof Error ? err.message : 'Failed to fetch Steam achievements',
      );
    }

    if (
      !playerResp.playerstats?.success ||
      !Array.isArray(playerResp.playerstats.achievements)
    ) {
      return { achievements: [], mode: 'live' };
    }

    let schemaMap = new Map<string, SteamSchemaAchievementRaw>();
    try {
      const schemaResp = await this.fetchJson<SteamSchemaResponse>(schemaUrl, {
        allowBadRequest: true,
      });
      const schemaList = schemaResp.game?.availableGameStats?.achievements ?? [];
      schemaMap = new Map(schemaList.map((a) => [a.name, a]));
    } catch {
      // Schema icons/descriptions are best-effort; do not fail player achievements
    }

    const achievements: PlatformAchievementInput[] =
      playerResp.playerstats.achievements.map((ach) => {
        const schema = schemaMap.get(ach.apiname);
        const isUnlocked = ach.achieved === 1;
        const unlockedAt =
          isUnlocked && typeof ach.unlocktime === 'number' && ach.unlocktime > 0
            ? new Date(ach.unlocktime * 1000).toISOString()
            : null;
        const iconUrl = isUnlocked
          ? (schema?.icon ?? null)
          : (schema?.icongray ?? schema?.icon ?? null);

        return {
          external_id: ach.apiname,
          title: schema?.displayName || ach.name || ach.apiname,
          description: schema?.description || ach.description || '',
          icon_url: iconUrl,
          is_unlocked: isUnlocked,
          unlocked_at: unlockedAt,
          tier_or_points: null,
        };
      });

    return { achievements, mode: 'live' };
  }

  private async fetchJson<T>(
    url: URL,
    options: { allowBadRequest?: boolean } = {},
  ): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(url.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new ConnectorError(
        'error',
        `Steam API request failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new ConnectorError(
        'auth_expired',
        `Steam API authentication failed (HTTP ${response.status})`,
      );
    }
    if (response.status === 429) {
      throw new ConnectorError(
        'rate_limited',
        'Steam API rate limit exceeded (HTTP 429)',
      );
    }
    if (response.status === 400 && options.allowBadRequest) {
      try {
        return (await response.json()) as T;
      } catch {
        return {} as T;
      }
    }
    if (!response.ok) {
      throw new ConnectorError(
        'error',
        `Steam API returned unexpected HTTP ${response.status}`,
      );
    }

    return (await response.json()) as T;
  }
}
