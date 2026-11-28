import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH } from '../config.js';

let instance: DatabaseSync | null = null;

/**
 * Returns the singleton SQLite database connection, creating its parent directory on first access.
 */
export function getDb(): DatabaseSync {
  if (instance) {
    return instance;
  }

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  instance = db;
  return instance;
}
