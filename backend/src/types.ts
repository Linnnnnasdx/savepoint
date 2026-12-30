export const PLATFORMS = ['steam', 'psn', 'xbox'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const PLAY_STATUSES = [
  'backlog',
  'playing',
  'completed',
  'mastered',
  'dropped',
] as const;
export type PlayStatus = (typeof PLAY_STATUSES)[number];

export const SYNC_STATUSES = [
  'ok',
  'auth_expired',
  'rate_limited',
  'mock',
  'error',
] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export interface GameRecord {
  id: number;
  source_platform: Platform;
  external_id: string;
  title: string;
  cover_url: string | null;
  play_status: PlayStatus;
  playtime_minutes: number | null;
  last_played_at: string | null;
  last_seen_at: string;
  notes: string;
  canonical_game_id: string | null;
  achievements_synced_at: string | null;
}

export interface GameSummary extends GameRecord {
  unlocked_achievements_count: number;
  total_achievements_count: number;
  completion_rate: number;
}

export interface AchievementRecord {
  id: number;
  game_id: number;
  external_id: string;
  title: string;
  description: string;
  icon_url: string | null;
  is_unlocked: boolean;
  unlocked_at: string | null;
  tier_or_points: string | null;
}

export interface SyncLogRecord {
  id: number;
  platform: Platform;
  status: SyncStatus;
  last_synced_at: string;
  message: string;
}

export interface PlatformGameInput {
  source_platform: Platform;
  external_id: string;
  title: string;
  cover_url: string | null;
  default_play_status?: PlayStatus;
  playtime_minutes: number | null;
  last_played_at: string | null;
}

export interface PlatformAchievementInput {
  external_id: string;
  title: string;
  description: string;
  icon_url: string | null;
  is_unlocked: boolean;
  unlocked_at: string | null;
  tier_or_points: string | null;
}

export interface MockGameFixture extends PlatformGameInput {
  achievements: PlatformAchievementInput[];
}
