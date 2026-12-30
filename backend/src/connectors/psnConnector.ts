import { PSN_MOCK_GAMES } from '../fixtures/psnMock.js';
import type {
  PlatformAchievementInput,
  PlatformGameInput,
} from '../types.js';
import type {
  ConnectorAchievementsResult,
  ConnectorLibraryResult,
  PlatformConnector,
} from './types.js';

export interface PsnConnectorOptions {
  npssoToken?: string;
}

/**
 * PlayStation Network (PS5) Connector.
 *
 * MVP uses canonical mock fixtures simulating Platinum / Gold / Silver / Bronze trophies.
 * Future integration point: exchange `npssoToken` via `psn-api`
 * (`exchangeNpssoForCode` -> `exchangeCodeForAccessToken` -> `getUserTitles` / `getTitleTrophies`).
 */
export class PsnConnector implements PlatformConnector {
  readonly platform = 'psn' as const;
  private readonly npssoToken: string;

  constructor(options: PsnConnectorOptions = {}) {
    this.npssoToken = (options.npssoToken ?? '').trim();
  }

  getMockLibrary(): {
    games: PlatformGameInput[];
    achievementsByExternalId: Map<string, PlatformAchievementInput[]>;
  } {
    const achievementsByExternalId = new Map<string, PlatformAchievementInput[]>();
    const games: PlatformGameInput[] = PSN_MOCK_GAMES.map((item) => {
      achievementsByExternalId.set(item.external_id, item.achievements);
      return {
        source_platform: 'psn',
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
    const mock = this.getMockLibrary();
    const note = this.npssoToken
      ? 'PSN live integration reserved for psn-api; using PS5 mock fixture'
      : 'Loaded PS5 mock fixture (PSN_NPSSO not configured)';

    return {
      games: mock.games,
      mode: 'mock',
      status: 'mock',
      message: note,
    };
  }

  async fetchGameAchievements(
    externalGameId: string,
  ): Promise<ConnectorAchievementsResult> {
    const mock = this.getMockLibrary();
    return {
      achievements: mock.achievementsByExternalId.get(externalGameId) ?? [],
      mode: 'mock',
    };
  }
}
