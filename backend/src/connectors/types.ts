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

export type PrivacyStatus = 'ok' | 'private' | 'not_found' | 'mock';

export interface ResolveHandleResult {
  platform: Platform;
  handle: string;
  external_account_id: string | null;
  privacy_status: PrivacyStatus;
  message: string;
}

export class ConnectorError extends Error {
  constructor(
    public readonly syncStatus: Extract<
      SyncStatus,
      'auth_expired' | 'rate_limited' | 'error'
    >,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ConnectorError';
  }
}

export interface PlatformConnector {
  readonly platform: Platform;
  readonly recentAchievementBatchLimit: number;
  readonly achievementFetchConcurrency: number;
  fetchLibrary(): Promise<ConnectorLibraryResult>;
  fetchGameAchievements(externalGameId: string): Promise<ConnectorAchievementsResult>;
  resolveHandle(handle: string): Promise<ResolveHandleResult>;
  getMockLibrary(): {
    games: PlatformGameInput[];
    achievementsByExternalId: Map<string, PlatformAchievementInput[]>;
  };
}
