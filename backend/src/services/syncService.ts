import type { ConnectorRegistry } from '../connectors/index.js';
import { ConnectorError } from '../connectors/types.js';
import type { SavepointRepository } from '../db/repositories.js';
import {
  PLATFORMS,
  type AchievementRecord,
  type GameSummary,
  type Platform,
  type PlatformGameInput,
  type SyncLogRecord,
} from '../types.js';
import { mapWithConcurrency } from './concurrency.js';
import { SyncLock, SyncLockError } from './syncLock.js';

export const RECENT_ACHIEVEMENT_BATCH_LIMIT = 20;
export const ACHIEVEMENT_FETCH_CONCURRENCY = 3;

export interface GameDetailResult {
  game: GameSummary;
  achievements: AchievementRecord[];
  lazy_fetched: boolean;
}

export class SyncService {
  constructor(
    private readonly repo: SavepointRepository,
    private readonly connectors: ConnectorRegistry,
    private readonly syncLock: SyncLock = new SyncLock(),
  ) {}

  isPlatformSyncing(platform: Platform): boolean {
    return this.syncLock.isLocked(platform);
  }

  async syncPlatform(platform: Platform): Promise<SyncLogRecord> {
    return this.syncLock.withLock(platform, async () => {
      const connector = this.connectors[platform];
      const nowIso = new Date().toISOString();

      try {
        const libraryResult = await connector.fetchLibrary();
        const idMap = this.repo.upsertGames(libraryResult.games, nowIso);

        const topRecentGames = selectTopRecentGames(
          libraryResult.games,
          connector.recentAchievementBatchLimit,
        );

        let achievementSuccessCount = 0;
        let achievementFailureCount = 0;

        await mapWithConcurrency(
          topRecentGames,
          connector.achievementFetchConcurrency,
          async (gameInput) => {
            const gameId = idMap.get(gameInput.external_id);
            if (gameId === undefined) {
              return;
            }
            try {
              const achResult = await connector.fetchGameAchievements(
                gameInput.external_id,
              );
              this.repo.upsertAchievements(
                gameId,
                achResult.achievements,
                new Date().toISOString(),
              );
              achievementSuccessCount += 1;
            } catch {
              achievementFailureCount += 1;
            }
          },
        );

        const suffix =
          achievementFailureCount > 0
            ? ` (${achievementSuccessCount}/${topRecentGames.length} recent game achievements synced)`
            : ` (${achievementSuccessCount} recent games achievements synced)`;

        return this.repo.insertSyncLog(
          platform,
          libraryResult.status,
          `${libraryResult.message}${suffix}`,
          new Date().toISOString(),
        );
      } catch (err) {
        const syncStatus =
          err instanceof ConnectorError ? err.syncStatus : 'error';
        const baseMessage =
          err instanceof Error ? err.message : 'Unknown sync error';

        const existingCount = this.repo.countGamesByPlatform(platform);
        if (existingCount === 0) {
          const mock = connector.getMockLibrary();
          const idMap = this.repo.upsertGames(mock.games, nowIso);
          for (const game of mock.games) {
            const gameId = idMap.get(game.external_id);
            if (gameId !== undefined) {
              this.repo.upsertAchievements(
                gameId,
                mock.achievementsByExternalId.get(game.external_id) ?? [],
                nowIso,
              );
            }
          }
          return this.repo.insertSyncLog(
            platform,
            syncStatus,
            `${baseMessage}; degraded to mock fixture because no cached ${platform.toUpperCase()} data existed`,
            new Date().toISOString(),
          );
        }

        return this.repo.insertSyncLog(
          platform,
          syncStatus,
          `${baseMessage}; preserved ${existingCount} cached ${platform.toUpperCase()} games`,
          new Date().toISOString(),
        );
      }
    });
  }

  async syncAll(): Promise<{
    results: SyncLogRecord[];
    skipped_locked: Platform[];
  }> {
    const results: SyncLogRecord[] = [];
    const skippedLocked: Platform[] = [];

    for (const platform of PLATFORMS) {
      try {
        const log = await this.syncPlatform(platform);
        results.push(log);
      } catch (err) {
        if (err instanceof SyncLockError) {
          skippedLocked.push(platform);
        } else {
          throw err;
        }
      }
    }

    return { results, skipped_locked: skippedLocked };
  }

  async getGameDetail(
    gameId: number,
    options: { lazyFetch?: boolean; force?: boolean } = {},
  ): Promise<GameDetailResult | null> {
    const existing = this.repo.getGameSummaryById(gameId);
    if (!existing) {
      return null;
    }

    const shouldFetch =
      options.force === true ||
      (options.lazyFetch !== false && existing.achievements_synced_at === null);

    let lazyFetched = false;
    if (shouldFetch) {
      const connector = this.connectors[existing.source_platform];
      try {
        const achResult = await connector.fetchGameAchievements(
          existing.external_id,
        );
        this.repo.upsertAchievements(
          existing.id,
          achResult.achievements,
          new Date().toISOString(),
        );
        lazyFetched = true;
      } catch {
        // Keep previously cached achievements if upstream fails during lazy/forced fetch
      }
    }

    const updatedGame = this.repo.getGameSummaryById(gameId) ?? existing;
    const achievements = this.repo.getAchievementsByGameId(gameId);

    return {
      game: updatedGame,
      achievements,
      lazy_fetched: lazyFetched,
    };
  }
}

export function selectTopRecentGames(
  games: readonly PlatformGameInput[],
  limit: number,
): PlatformGameInput[] {
  return [...games]
    .sort((a, b) => {
      const aTime = a.last_played_at ? Date.parse(a.last_played_at) : -Infinity;
      const bTime = b.last_played_at ? Date.parse(b.last_played_at) : -Infinity;
      if (aTime !== bTime) {
        return bTime - aTime;
      }
      const aPlay = a.playtime_minutes ?? -1;
      const bPlay = b.playtime_minutes ?? -1;
      return bPlay - aPlay;
    })
    .slice(0, limit);
}
