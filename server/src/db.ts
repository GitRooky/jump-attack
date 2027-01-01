import { DatabaseSync } from 'node:sqlite';

/** The server's own SQLite handle: one file for accounts, teams and the backups athletes upload. */
export type Db = DatabaseSync;

/**
 * The whole server schema, created on every start (all statements are idempotent). The phone keeps its own
 * append-only migrations; this database only ever holds accounts and copies of what the phones sent, so it can be
 * rebuilt from them.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS account (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS session (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  device       TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS session_account ON session (account_id);

CREATE TABLE IF NOT EXISTS team (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  owner_id    TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  invite_code TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS team_member (
  team_id    TEXT NOT NULL REFERENCES team (id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('coach', 'athlete')),
  joined_at  TEXT NOT NULL,
  PRIMARY KEY (team_id, account_id)
);
CREATE INDEX IF NOT EXISTS team_member_account ON team_member (account_id);

CREATE TABLE IF NOT EXISTS backup (
  account_id     TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  backup_date    TEXT NOT NULL,
  hash           TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  device         TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  data           TEXT NOT NULL,
  PRIMARY KEY (account_id, backup_date)
);
-- The newest snapshot of an account is what every sync compares against, so it gets an index of its own.
CREATE INDEX IF NOT EXISTS backup_latest ON backup (account_id, updated_at DESC);
`;

export function openDb(file: string): Db {
  const db = new DatabaseSync(file);
  // WAL: coaches read while an athlete's upload writes. The rest is what the phone's database uses too.
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(SCHEMA);
  return db;
}
