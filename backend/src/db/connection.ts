import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { initializeSchema } from './schema.js';

export type DatabaseConnection = Database.Database;

export function createDatabase(dbPath: string): DatabaseConnection {
  if (dbPath !== ':memory:') {
    const resolvedPath = path.resolve(dbPath);
    const parentDir = path.dirname(resolvedPath);
    fs.mkdirSync(parentDir, { recursive: true });
    const db = new Database(resolvedPath);
    configureDatabase(db);
    return db;
  }

  const db = new Database(':memory:');
  configureDatabase(db);
  return db;
}

function configureDatabase(db: DatabaseConnection): void {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  initializeSchema(db);
}
