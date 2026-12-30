import type { DatabaseConnection } from './connection.js';
import type {
  AchievementRecord,
  GameRecord,
  GameSummary,
  Platform,
  PlatformAchievementInput,
  PlatformGameInput,
  PlayStatus,
  SyncLogRecord,
  SyncStatus,
} from '../types.js';
import { PLATFORMS } from '../types.js';

interface RawGameSummaryRow {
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
  unlocked_achievements_count: number;
  total_achievements_count: number;
}

interface RawAchievementRow {
  id: number;
  game_id: number;
  external_id: string;
  title: string;
  description: string;
  icon_url: string | null;
  is_unlocked: number;
  unlocked_at: string | null;
  tier_or_points: string | null;
}

export interface GameListFilter {
  platform?: Platform;
  status?: PlayStatus;
  q?: string;
  sort?: 'last_played_desc' | 'title_asc' | 'playtime_desc' | 'completion_desc';
}

export interface GamePatchInput {
  play_status?: PlayStatus;
  notes?: string;
  canonical_game_id?: string | null;
}

export interface PlatformStatusSummary {
  platform: Platform;
  status: SyncStatus | 'never';
  last_synced_at: string | null;
  message: string;
  game_count: number;
}

export interface DashboardResponse {
  summary: {
    total_games: number;
    playing_count: number;
    completed_count: number;
    mastered_count: number;
    backlog_count: number;
    dropped_count: number;
    average_completion_rate: number;
  };
  platform_statuses: PlatformStatusSummary[];
  recent_games: GameSummary[];
}

function toGameSummary(row: RawGameSummaryRow): GameSummary {
  const total = Number(row.total_achievements_count ?? 0);
  const unlocked = Number(row.unlocked_achievements_count ?? 0);
  const completionRate =
    total > 0 ? Math.round((unlocked / total) * 1000) / 10 : 0;

  return {
    id: row.id,
    source_platform: row.source_platform,
    external_id: row.external_id,
    title: row.title,
    cover_url: row.cover_url,
    play_status: row.play_status,
    playtime_minutes: row.playtime_minutes,
    last_played_at: row.last_played_at,
    last_seen_at: row.last_seen_at,
    notes: row.notes,
    canonical_game_id: row.canonical_game_id,
    achievements_synced_at: row.achievements_synced_at,
    unlocked_achievements_count: unlocked,
    total_achievements_count: total,
    completion_rate: completionRate,
  };
}

function toAchievement(row: RawAchievementRow): AchievementRecord {
  return {
    id: row.id,
    game_id: row.game_id,
    external_id: row.external_id,
    title: row.title,
    description: row.description,
    icon_url: row.icon_url,
    is_unlocked: row.is_unlocked === 1,
    unlocked_at: row.unlocked_at,
    tier_or_points: row.tier_or_points,
  };
}

const GAME_SUMMARY_SELECT = `
  SELECT
    g.id,
    g.source_platform,
    g.external_id,
    g.title,
    g.cover_url,
    g.play_status,
    g.playtime_minutes,
    g.last_played_at,
    g.last_seen_at,
    g.notes,
    g.canonical_game_id,
    g.achievements_synced_at,
    COALESCE(a.unlocked_count, 0) AS unlocked_achievements_count,
    COALESCE(a.total_count, 0) AS total_achievements_count
  FROM games g
  LEFT JOIN (
    SELECT
      game_id,
      COUNT(*) AS total_count,
      SUM(CASE WHEN is_unlocked = 1 THEN 1 ELSE 0 END) AS unlocked_count
    FROM achievements
    GROUP BY game_id
  ) a ON a.game_id = g.id
`;

export class SavepointRepository {
  constructor(private readonly db: DatabaseConnection) {}

  /**
   * Upserts platform games without EVER overwriting user-controlled fields:
   * play_status, notes, and canonical_game_id.
   */
  upsertGames(games: PlatformGameInput[], seenAtIso: string): Map<string, number> {
    const upsertStmt = this.db.prepare(`
      INSERT INTO games (
        source_platform,
        external_id,
        title,
        cover_url,
        play_status,
        playtime_minutes,
        last_played_at,
        last_seen_at,
        notes,
        canonical_game_id
      ) VALUES (
        @source_platform,
        @external_id,
        @title,
        @cover_url,
        @play_status,
        @playtime_minutes,
        @last_played_at,
        @last_seen_at,
        '',
        NULL
      )
      ON CONFLICT(source_platform, external_id) DO UPDATE SET
        title = excluded.title,
        cover_url = COALESCE(excluded.cover_url, games.cover_url),
        playtime_minutes = excluded.playtime_minutes,
        last_played_at = excluded.last_played_at,
        last_seen_at = excluded.last_seen_at
      RETURNING id, external_id
    `);

    const idMap = new Map<string, number>();

    const run = this.db.transaction((items: PlatformGameInput[]) => {
      for (const item of items) {
        const row = upsertStmt.get({
          source_platform: item.source_platform,
          external_id: item.external_id,
          title: item.title,
          cover_url: item.cover_url,
          play_status: item.default_play_status ?? 'backlog',
          playtime_minutes: item.playtime_minutes,
          last_played_at: item.last_played_at,
          last_seen_at: seenAtIso,
        }) as { id: number; external_id: string };
        idMap.set(row.external_id, row.id);
      }
    });

    run(games);
    return idMap;
  }

  upsertAchievements(
    gameId: number,
    achievements: PlatformAchievementInput[],
    syncedAtIso: string,
  ): void {
    const upsertStmt = this.db.prepare(`
      INSERT INTO achievements (
        game_id,
        external_id,
        title,
        description,
        icon_url,
        is_unlocked,
        unlocked_at,
        tier_or_points
      ) VALUES (
        @game_id,
        @external_id,
        @title,
        @description,
        @icon_url,
        @is_unlocked,
        @unlocked_at,
        @tier_or_points
      )
      ON CONFLICT(game_id, external_id) DO UPDATE SET
        title = excluded.title,
        description = excluded.description,
        icon_url = COALESCE(excluded.icon_url, achievements.icon_url),
        is_unlocked = excluded.is_unlocked,
        unlocked_at = excluded.unlocked_at,
        tier_or_points = COALESCE(excluded.tier_or_points, achievements.tier_or_points)
    `);

    const markSyncedStmt = this.db.prepare(`
      UPDATE games
      SET achievements_synced_at = ?
      WHERE id = ?
    `);

    const run = this.db.transaction(() => {
      for (const item of achievements) {
        upsertStmt.run({
          game_id: gameId,
          external_id: item.external_id,
          title: item.title,
          description: item.description,
          icon_url: item.icon_url,
          is_unlocked: item.is_unlocked ? 1 : 0,
          unlocked_at: item.unlocked_at,
          tier_or_points: item.tier_or_points,
        });
      }
      markSyncedStmt.run(syncedAtIso, gameId);
    });

    run();
  }

  countGamesByPlatform(platform: Platform): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM games WHERE source_platform = ?')
      .get(platform) as { count: number };
    return Number(row.count ?? 0);
  }

  listGames(filter: GameListFilter = {}): GameSummary[] {
    const clauses: string[] = [];
    const params: Record<string, unknown> = {};

    if (filter.platform) {
      clauses.push('g.source_platform = @platform');
      params.platform = filter.platform;
    }
    if (filter.status) {
      clauses.push('g.play_status = @status');
      params.status = filter.status;
    }
    if (filter.q && filter.q.trim().length > 0) {
      clauses.push('(LOWER(g.title) LIKE @q OR LOWER(g.notes) LIKE @q)');
      params.q = `%${filter.q.trim().toLowerCase()}%`;
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

    let orderBySql: string;
    switch (filter.sort) {
      case 'title_asc':
        orderBySql = 'ORDER BY LOWER(g.title) ASC';
        break;
      case 'playtime_desc':
        orderBySql =
          'ORDER BY CASE WHEN g.playtime_minutes IS NULL THEN 1 ELSE 0 END, g.playtime_minutes DESC, LOWER(g.title) ASC';
        break;
      case 'completion_desc':
        orderBySql = `ORDER BY
          CASE WHEN COALESCE(a.total_count, 0) > 0
            THEN CAST(COALESCE(a.unlocked_count, 0) AS REAL) / a.total_count
            ELSE -1
          END DESC,
          LOWER(g.title) ASC`;
        break;
      case 'last_played_desc':
      default:
        orderBySql =
          'ORDER BY CASE WHEN g.last_played_at IS NULL THEN 1 ELSE 0 END, g.last_played_at DESC, g.last_seen_at DESC, LOWER(g.title) ASC';
        break;
    }

    const rows = this.db
      .prepare(`${GAME_SUMMARY_SELECT} ${whereSql} ${orderBySql}`)
      .all(params) as RawGameSummaryRow[];

    return rows.map(toGameSummary);
  }

  getGameSummaryById(id: number): GameSummary | null {
    const row = this.db
      .prepare(`${GAME_SUMMARY_SELECT} WHERE g.id = ?`)
      .get(id) as RawGameSummaryRow | undefined;
    return row ? toGameSummary(row) : null;
  }

  getGameRecordById(id: number): GameRecord | null {
    const row = this.db
      .prepare('SELECT * FROM games WHERE id = ?')
      .get(id) as GameRecord | undefined;
    return row ?? null;
  }

  getAchievementsByGameId(gameId: number): AchievementRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, game_id, external_id, title, description, icon_url, is_unlocked, unlocked_at, tier_or_points
         FROM achievements
         WHERE game_id = ?
         ORDER BY is_unlocked DESC, unlocked_at DESC, LOWER(title) ASC`,
      )
      .all(gameId) as RawAchievementRow[];
    return rows.map(toAchievement);
  }

  patchGame(id: number, patch: GamePatchInput): GameSummary | null {
    const existing = this.getGameRecordById(id);
    if (!existing) {
      return null;
    }

    const sets: string[] = [];
    const params: Record<string, unknown> = { id };

    if (patch.play_status !== undefined) {
      sets.push('play_status = @play_status');
      params.play_status = patch.play_status;
    }
    if (patch.notes !== undefined) {
      sets.push('notes = @notes');
      params.notes = patch.notes;
    }
    if (patch.canonical_game_id !== undefined) {
      sets.push('canonical_game_id = @canonical_game_id');
      params.canonical_game_id = patch.canonical_game_id;
    }

    if (sets.length > 0) {
      this.db
        .prepare(`UPDATE games SET ${sets.join(', ')} WHERE id = @id`)
        .run(params);
    }

    return this.getGameSummaryById(id);
  }

  insertSyncLog(
    platform: Platform,
    status: SyncStatus,
    message: string,
    syncedAtIso: string,
  ): SyncLogRecord {
    const row = this.db
      .prepare(
        `INSERT INTO sync_logs (platform, status, last_synced_at, message)
         VALUES (?, ?, ?, ?)
         RETURNING id, platform, status, last_synced_at, message`,
      )
      .get(platform, status, syncedAtIso, message) as SyncLogRecord;
    return row;
  }

  listSyncLogs(platform?: Platform, limit = 20): SyncLogRecord[] {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    if (platform) {
      return this.db
        .prepare(
          `SELECT id, platform, status, last_synced_at, message
           FROM sync_logs
           WHERE platform = ?
           ORDER BY last_synced_at DESC, id DESC
           LIMIT ?`,
        )
        .all(platform, safeLimit) as SyncLogRecord[];
    }
    return this.db
      .prepare(
        `SELECT id, platform, status, last_synced_at, message
         FROM sync_logs
         ORDER BY last_synced_at DESC, id DESC
         LIMIT ?`,
      )
      .all(safeLimit) as SyncLogRecord[];
  }

  getLatestSyncLogByPlatform(): SyncLogRecord[] {
    const results: SyncLogRecord[] = [];
    const stmt = this.db.prepare(
      `SELECT id, platform, status, last_synced_at, message
       FROM sync_logs
       WHERE platform = ?
       ORDER BY last_synced_at DESC, id DESC
       LIMIT 1`,
    );
    for (const platform of PLATFORMS) {
      const row = stmt.get(platform) as SyncLogRecord | undefined;
      if (row) {
        results.push(row);
      }
    }
    return results;
  }

  getDashboard(): DashboardResponse {
    const allGames = this.listGames({ sort: 'last_played_desc' });

    let playingCount = 0;
    let completedCount = 0;
    let masteredCount = 0;
    let backlogCount = 0;
    let droppedCount = 0;
    let completionSum = 0;
    let gamesWithAchievements = 0;

    for (const game of allGames) {
      switch (game.play_status) {
        case 'playing':
          playingCount += 1;
          break;
        case 'completed':
          completedCount += 1;
          break;
        case 'mastered':
          masteredCount += 1;
          break;
        case 'backlog':
          backlogCount += 1;
          break;
        case 'dropped':
          droppedCount += 1;
          break;
      }

      if (game.total_achievements_count > 0) {
        completionSum += game.completion_rate;
        gamesWithAchievements += 1;
      }
    }

    const averageCompletionRate =
      gamesWithAchievements > 0
        ? Math.round((completionSum / gamesWithAchievements) * 10) / 10
        : 0;

    const latestByPlatform = new Map(
      this.getLatestSyncLogByPlatform().map((log) => [log.platform, log]),
    );

    const platformStatuses: PlatformStatusSummary[] = PLATFORMS.map((platform) => {
      const latest = latestByPlatform.get(platform);
      return {
        platform,
        status: latest ? latest.status : 'never',
        last_synced_at: latest ? latest.last_synced_at : null,
        message: latest ? latest.message : 'Not synced yet',
        game_count: this.countGamesByPlatform(platform),
      };
    });

    const recentGames = allGames.slice(0, 10);

    return {
      summary: {
        total_games: allGames.length,
        playing_count: playingCount,
        completed_count: completedCount + masteredCount,
        mastered_count: masteredCount,
        backlog_count: backlogCount,
        dropped_count: droppedCount,
        average_completion_rate: averageCompletionRate,
      },
      platform_statuses: platformStatuses,
      recent_games: recentGames,
    };
  }

  exportSnapshot(): {
    exported_at: string;
    version: string;
    games: Array<GameSummary & { achievements: AchievementRecord[] }>;
    sync_logs: SyncLogRecord[];
  } {
    const games = this.listGames({ sort: 'last_played_desc' }).map((game) => ({
      ...game,
      achievements: this.getAchievementsByGameId(game.id),
    }));
    const syncLogs = this.listSyncLogs(undefined, 100);
    return {
      exported_at: new Date().toISOString(),
      version: '1.0',
      games,
      sync_logs: syncLogs,
    };
  }
}
