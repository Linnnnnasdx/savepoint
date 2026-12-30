import type Database from 'better-sqlite3';

export function initializeSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_platform TEXT NOT NULL CHECK (source_platform IN ('steam', 'psn', 'xbox')),
      external_id TEXT NOT NULL,
      title TEXT NOT NULL,
      cover_url TEXT,
      play_status TEXT NOT NULL DEFAULT 'backlog'
        CHECK (play_status IN ('backlog', 'playing', 'completed', 'mastered', 'dropped')),
      playtime_minutes INTEGER,
      last_played_at TEXT,
      last_seen_at TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      canonical_game_id TEXT,
      achievements_synced_at TEXT,
      UNIQUE(source_platform, external_id)
    );

    CREATE INDEX IF NOT EXISTS idx_games_platform_status
      ON games(source_platform, play_status);

    CREATE INDEX IF NOT EXISTS idx_games_last_played_at
      ON games(last_played_at DESC);

    CREATE TABLE IF NOT EXISTS achievements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      external_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      icon_url TEXT,
      is_unlocked INTEGER NOT NULL DEFAULT 0 CHECK (is_unlocked IN (0, 1)),
      unlocked_at TEXT,
      tier_or_points TEXT,
      UNIQUE(game_id, external_id)
    );

    CREATE INDEX IF NOT EXISTS idx_achievements_game_id
      ON achievements(game_id);

    CREATE INDEX IF NOT EXISTS idx_achievements_game_unlocked
      ON achievements(game_id, is_unlocked);

    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL CHECK (platform IN ('steam', 'psn', 'xbox')),
      status TEXT NOT NULL CHECK (status IN ('ok', 'auth_expired', 'rate_limited', 'mock', 'error')),
      last_synced_at TEXT NOT NULL,
      message TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_sync_logs_platform_synced
      ON sync_logs(platform, last_synced_at DESC);
  `);
}
