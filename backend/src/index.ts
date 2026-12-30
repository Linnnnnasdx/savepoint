import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createConnectors } from './connectors/index.js';
import { createDatabase } from './db/connection.js';
import { seedMockData } from './db/seed.js';

const config = loadConfig();
const db = createDatabase(config.DB_PATH);

// Seed initial 3-platform mock data on a fresh empty database so the app works out-of-the-box
const existingCountRow = db
  .prepare('SELECT COUNT(*) AS count FROM games')
  .get() as { count: number };
if (existingCountRow.count === 0) {
  const seeded = seedMockData(db);
  console.log(
    `[Savepoint] Initialized fresh DB with ${seeded.seededGames} mock games and ${seeded.seededAchievements} achievements`,
  );
}

const connectors = createConnectors(config);
const { app } = createApp({ db, connectors });

const server = app.listen(config.PORT, config.HOST, () => {
  console.log(
    `[Savepoint] Backend API listening on http://${config.HOST}:${config.PORT} (DB: ${config.DB_PATH})`,
  );
});

function shutdown(signal: string): void {
  console.log(`[Savepoint] Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
