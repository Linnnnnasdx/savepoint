import type {
  Platform,
  PlatformAchievementInput,
  PlatformGameInput,
  SyncStatus,
} from '../types.js';

export interface ConnectorLibraryResult {
  games: PlatformGameInput[];
  mode: 'live' | 'mock';
  status: Extract<SyncStatus, 'ok' | 'mock'>;
  message: string;
}

export interface ConnectorAchievementsResult {
  achievements: PlatformAchievementInput[];
  mode: 'live' | 'mock';
}

export class ConnectorError extends Error {
  constructor(
    public readonly syncStatus: Extract<
      SyncStatus,
      'auth_expired' | 'rate_limited' | 'error'
    >,
    message: string,
  ) {
    super(message);
    this.name = 'ConnectorError';
  }
}

export interface PlatformConnector {
  readonly platform: Platform;
  fetchLibrary(): Promise<ConnectorLibraryResult>;
  fetchGameAchievements(externalGameId: string): Promise<ConnectorAchievementsResult>;
  getMockLibrary(): {
    games: PlatformGameInput[];
    achievementsByExternalId: Map<string, PlatformAchievementInput[]>;
  };
}
