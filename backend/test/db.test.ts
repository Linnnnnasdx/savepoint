import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDatabase } from '../src/db/connection.js';
import { SavepointRepository } from '../src/db/repositories.js';
import { seedMockData } from '../src/db/seed.js';

describe('SQLite Schema & Upsert Protection', () => {
  it('enforces UNIQUE(source_platform, external_id) and UNIQUE(game_id, external_id)', () => {
    const db = createDatabase(':memory:');
    try {
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO games (source_platform, external_id, title, last_seen_at)
         VALUES ('steam', '1245620', 'ELDEN RING', ?)`,
      ).run(now);

      assert.throws(() => {
        db.prepare(
          `INSERT INTO games (source_platform, external_id, title, last_seen_at)
           VALUES ('steam', '1245620', 'ELDEN RING Duplicate', ?)`,
        ).run(now);
      });

      const game = db
        .prepare("SELECT id FROM games WHERE external_id = '1245620'")
        .get() as { id: number };

      db.prepare(
        `INSERT INTO achievements (game_id, external_id, title)
         VALUES (?, 'ACH_1', 'First')`,
      ).run(game.id);

      assert.throws(() => {
        db.prepare(
          `INSERT INTO achievements (game_id, external_id, title)
           VALUES (?, 'ACH_1', 'Duplicate')`,
        ).run(game.id);
      });
    } finally {
      db.close();
    }
  });

  it('never overwrites user play_status, notes, or canonical_game_id on sync upsert', () => {
    const db = createDatabase(':memory:');
    try {
      const repo = new SavepointRepository(db);
      const t1 = '2026-12-28T00:00:00.000Z';
      const idMap = repo.upsertGames(
        [
          {
            source_platform: 'steam',
            external_id: '1245620',
            title: 'ELDEN RING',
            cover_url: 'https://example.com/old.jpg',
            default_play_status: 'backlog',
            playtime_minutes: 100,
            last_played_at: '2026-12-27T12:00:00.000Z',
          },
        ],
        t1,
      );
      const gameId = idMap.get('1245620')!;

      repo.patchGame(gameId, {
        play_status: 'mastered',
        notes: 'All bosses defeated on NG+2',
        canonical_game_id: 'canonical-elden-ring',
      });

      const t2 = '2026-12-30T00:00:00.000Z';
      repo.upsertGames(
        [
          {
            source_platform: 'steam',
            external_id: '1245620',
            title: 'ELDEN RING: Shadow of the Erdtree',
            cover_url: 'https://example.com/new.jpg',
            default_play_status: 'playing',
            playtime_minutes: 250,
            last_played_at: '2026-12-29T18:00:00.000Z',
          },
        ],
        t2,
      );

      const updated = repo.getGameSummaryById(gameId)!;
      assert.equal(updated.title, 'ELDEN RING: Shadow of the Erdtree');
      assert.equal(updated.playtime_minutes, 250);
      assert.equal(updated.last_seen_at, t2);
      // User-owned fields MUST remain intact
      assert.equal(updated.play_status, 'mastered');
      assert.equal(updated.notes, 'All bosses defeated on NG+2');
      assert.equal(updated.canonical_game_id, 'canonical-elden-ring');
    } finally {
      db.close();
    }
  });

  it('aggregates achievement counts via SQL in listGames without N+1', () => {
    const db = createDatabase(':memory:');
    try {
      seedMockData(db);
      const repo = new SavepointRepository(db);
      const games = repo.listGames();
      assert.ok(games.length >= 10);

      const astroBot = games.find((g) => g.title === 'ASTRO BOT');
      assert.ok(astroBot);
      assert.equal(astroBot.unlocked_achievements_count, 4);
      assert.equal(astroBot.total_achievements_count, 4);
      assert.equal(astroBot.completion_rate, 100);

      const hollowKnight = games.find((g) => g.title === 'Hollow Knight');
      assert.ok(hollowKnight);
      assert.equal(hollowKnight.playtime_minutes, null);
      assert.equal(hollowKnight.last_played_at, null);
    } finally {
      db.close();
    }
  });
});
