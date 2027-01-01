// Minimal stand-in for expo-sqlite's async API on top of Node's built-in SQLite, so SQL can be tested in Jest.
import type { SQLiteDatabase } from 'expo-sqlite';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite');

type Params = unknown[];

function flatten(args: unknown[]): Params {
  return args.length === 1 && Array.isArray(args[0]) ? (args[0] as Params) : args;
}

const BEGIN = /^BEGIN(?:\s+(?:DEFERRED|IMMEDIATE|EXCLUSIVE))?(?:\s+TRANSACTION)?$/i;
const END = /^(?:COMMIT|END|ROLLBACK)(?:\s+TRANSACTION)?$/i;

/** A migration's statements, comments dropped. */
function statementsOf(sql: string): string[] {
  return sql
    .replace(/--[^\n]*/g, '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function openMemoryDb(): SQLiteDatabase {
  const db = new DatabaseSync(':memory:');
  // DatabaseSync#isTransaction only arrives in Node 22.16 (23.0 on the odd releases), and CI's "22" can be older, as
  // is the Mac this was set up on (22.13). Without it isInTransactionAsync() was falsy forever: migrate() then
  // skipped the ROLLBACK that clears a transaction left by a failed earlier start, and the PRAGMAs that follow
  // failed with "Safety level may not be changed inside a transaction". Track BEGIN/COMMIT/ROLLBACK until the
  // runtime can answer for itself; on a phone expo-sqlite always answers.
  let inTx = false;
  const track = (sql: string) => {
    for (const s of statementsOf(sql)) {
      if (BEGIN.test(s)) inTx = true;
      else if (END.test(s)) inTx = false;
    }
  };
  const api = {
    async execAsync(sql: string) {
      db.exec(sql);
      track(sql);
    },
    async runAsync(sql: string, ...args: unknown[]) {
      const r = db.prepare(sql).run(...flatten(args));
      track(sql);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    async getAllAsync(sql: string, ...args: unknown[]) {
      return db.prepare(sql).all(...flatten(args)).map((row: object) => ({ ...row }));
    },
    async getFirstAsync(sql: string, ...args: unknown[]) {
      const row = db.prepare(sql).get(...flatten(args));
      return row ? { ...row } : null;
    },
    async isInTransactionAsync() {
      const native = (db as { isTransaction?: boolean }).isTransaction;
      return typeof native === 'boolean' ? native : inTx;
    },
    async withTransactionAsync(fn: () => Promise<void>) {
      db.exec('BEGIN');
      inTx = true;
      try {
        await fn();
        db.exec('COMMIT');
        inTx = false;
      } catch (e) {
        db.exec('ROLLBACK');
        inTx = false;
        throw e;
      }
    },
  };
  return api as unknown as SQLiteDatabase;
}
