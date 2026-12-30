import { XBOX_MOCK_GAMES } from '../fixtures/xboxMock.js';
import type {
  PlatformAchievementInput,
  PlatformGameInput,
} from '../types.js';
import type {
  ConnectorAchievementsResult,
  ConnectorLibraryResult,
  PlatformConnector,
} from './types.js';

export interface XboxConnectorOptions {
  openXblApiKey?: string;
}

/**
 * Xbox Series S Connector.
 *
 * MVP uses canonical mock fixtures simulating Gamerscore and achievement progress.
 * Future integration point: call OpenXBL (`https://xbl.io/api/v2/achievements`)
 * with `X-Authorization: <OPENXBL_API_KEY>`.
 */
export class XboxConnector implements PlatformConnector {
  readonly platform = 'xbox' as const;
  private readonly openXblApiKey: string;

  constructor(options: XboxConnectorOptions = {}) {
    this.openXblApiKey = (options.openXblApiKey ?? '').trim();
  }

  getMockLibrary(): {
    games: PlatformGameInput[];
    achievementsByExternalId: Map<string, PlatformAchievementInput[]>;
  } {
    const achievementsByExternalId = new Map<string, PlatformAchievementInput[]>();
    const games: PlatformGameInput[] = XBOX_MOCK_GAMES.map((item) => {
      achievementsByExternalId.set(item.external_id, item.achievements);
      return {
        source_platform: 'xbox',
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
    const note = this.openXblApiKey
      ? 'Xbox live integration reserved for OpenXBL; using Xbox Series S mock fixture'
      : 'Loaded Xbox Series S mock fixture (OPENXBL_API_KEY not configured)';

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
