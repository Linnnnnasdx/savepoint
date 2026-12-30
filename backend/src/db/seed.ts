import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';
import { createDatabase, type DatabaseConnection } from './connection.js';
import { SavepointRepository } from './repositories.js';
import { STEAM_MOCK_GAMES } from '../fixtures/steamMock.js';
import { PSN_MOCK_GAMES } from '../fixtures/psnMock.js';
import { XBOX_MOCK_GAMES } from '../fixtures/xboxMock.js';
import type { MockGameFixture, Platform } from '../types.js';

const ALL_MOCK_GROUPS: Array<{ platform: Platform; fixtures: MockGameFixture[] }> = [
  { platform: 'steam', fixtures: STEAM_MOCK_GAMES },
  { platform: 'psn', fixtures: PSN_MOCK_GAMES },
  { platform: 'xbox', fixtures: XBOX_MOCK_GAMES },
];

export function seedMockData(db: DatabaseConnection): {
  seededGames: number;
  seededAchievements: number;
} {
  const repo = new SavepointRepository(db);
  const now = new Date().toISOString();
  let seededGames = 0;
  let seededAchievements = 0;

  for (const group of ALL_MOCK_GROUPS) {
    const idMap = repo.upsertGames(group.fixtures, now);
    for (const fixture of group.fixtures) {
      const gameId = idMap.get(fixture.external_id);
      if (gameId !== undefined) {
        repo.upsertAchievements(gameId, fixture.achievements, now);
        seededGames += 1;
        seededAchievements += fixture.achievements.length;
      }
    }
    repo.insertSyncLog(
      group.platform,
      'mock',
      `Seeded ${group.fixtures.length} ${group.platform.toUpperCase()} mock games`,
      now,
    );
  }

  return { seededGames, seededAchievements };
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectExecution) {
  const config = loadConfig();
  const db = createDatabase(config.DB_PATH);
  try {
    const summary = seedMockData(db);
    console.log(
      `Seeded ${summary.seededGames} games and ${summary.seededAchievements} achievements into ${config.DB_PATH}`,
    );
  } finally {
    db.close();
  }
}
