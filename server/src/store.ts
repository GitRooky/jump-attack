import type { SQLInputValue } from 'node:sqlite';

import { hashPassword, newId, newInviteCode, newToken, tokenId, verifyPassword } from './crypto.ts';
import type { Db } from './db.ts';
import { HttpError, badRequest, conflict, forbidden, notFound, unauthorized } from './http.ts';

/** Accounts, sessions, teams and backups: every statement the API runs, in one place. */

export type Account = { id: string; email: string; name: string; createdAt: string };
export type Role = 'coach' | 'athlete';
export type Membership = { id: string; name: string; role: Role; inviteCode: string | null };
export type DeviceRow = { id: string; device: string; createdAt: string; lastSeenAt: string };
export type BackupMeta = { hash: string; updatedAt: string; device: string };
export type Athlete = { accountId: string; name: string; email: string; teamId: string; teamName: string; latest: BackupMeta | null };

/** How long a sign-in lasts. Every use slides it forward, so a phone in daily use never has to sign in again. */
const SESSION_DAYS = 90;
const MIN_PASSWORD = 6;

const now = () => new Date().toISOString();
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

function one<T>(db: Db, sql: string, ...args: SQLInputValue[]): T | null {
  const row = db.prepare(sql).get(...args) as T | undefined;
  return row ?? null;
}

function many<T>(db: Db, sql: string, ...args: SQLInputValue[]): T[] {
  return db.prepare(sql).all(...args) as unknown as T[];
}

function run(db: Db, sql: string, ...args: SQLInputValue[]): void {
  db.prepare(sql).run(...args);
}

// --- accounts and sessions -------------------------------------------------------------------------------------

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function checkCredentials(email: string, password: string): string {
  const normalized = normalizeEmail(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) throw new HttpError(400, 'invalid_email', 'that is not an email address');
  if (password.length < MIN_PASSWORD) throw new HttpError(400, 'weak_password', `passwords need at least ${MIN_PASSWORD} characters`);
  return normalized;
}

type AccountRow = { id: string; email: string; name: string; created_at: string };

const toAccount = (row: AccountRow): Account => ({ id: row.id, email: row.email, name: row.name, createdAt: row.created_at });

/** A new account, signed in on the device that registered it. */
export function signUp(db: Db, email: string, name: string, password: string, device: string): { account: Account; token: string } {
  const normalized = checkCredentials(email, password);
  if (one<{ id: string }>(db, 'SELECT id FROM account WHERE email = ?', normalized)) {
    throw new HttpError(409, 'email_taken', 'that email already has an account');
  }
  const id = newId('acc');
  const createdAt = now();
  const displayName = name.trim() || normalized.split('@')[0];
  run(db, 'INSERT INTO account (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)', id, normalized, displayName, hashPassword(password), createdAt);
  return { account: { id, email: normalized, name: displayName, createdAt }, token: openSession(db, id, device) };
}

export function signIn(db: Db, email: string, password: string, device: string): { account: Account; token: string } {
  const row = one<AccountRow & { password_hash: string }>(db, 'SELECT id, email, name, created_at, password_hash FROM account WHERE email = ?', normalizeEmail(email));
  // The same answer whether the email is unknown or the password is wrong, so the API does not say which.
  if (!row || !verifyPassword(password, row.password_hash)) throw new HttpError(401, 'bad_credentials', 'wrong email or password');
  return { account: toAccount(row), token: openSession(db, row.id, device) };
}

function openSession(db: Db, accountId: string, device: string): string {
  const token = newToken();
  const at = now();
  run(db, 'INSERT INTO session (id, account_id, device, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', tokenId(token), accountId, device.trim() || 'unknown', at, at, inDays(SESSION_DAYS));
  return token;
}

/** The account behind a bearer token, or a 401. Also slides the session forward once a day. */
export function authenticate(db: Db, token: string): { account: Account; device: string } {
  type Row = AccountRow & { session_id: string; device: string; expires_at: string };
  const row = one<Row>(
    db,
    `SELECT s.id AS session_id, s.device AS device, s.expires_at AS expires_at,
            a.id AS id, a.email AS email, a.name AS name, a.created_at AS created_at
       FROM session s JOIN account a ON a.id = s.account_id
      WHERE s.id = ?`,
    tokenId(token),
  );
  if (!row) throw unauthorized('not signed in');
  if (row.expires_at <= now()) {
    run(db, 'DELETE FROM session WHERE id = ?', row.session_id);
    throw new HttpError(401, 'session_expired', 'this sign-in has expired');
  }
  if (Date.parse(row.expires_at) - Date.now() < (SESSION_DAYS - 1) * 86_400_000) {
    run(db, 'UPDATE session SET last_seen_at = ?, expires_at = ? WHERE id = ?', now(), inDays(SESSION_DAYS), row.session_id);
  }
  return { account: toAccount(row), device: row.device };
}

export function signOut(db: Db, token: string): void {
  run(db, 'DELETE FROM session WHERE id = ?', tokenId(token));
}

export function listDevices(db: Db, accountId: string): DeviceRow[] {
  return many<{ id: string; device: string; created_at: string; last_seen_at: string }>(
    db,
    'SELECT id, device, created_at, last_seen_at FROM session WHERE account_id = ? ORDER BY last_seen_at DESC',
    accountId,
  ).map((r) => ({ id: r.id, device: r.device, createdAt: r.created_at, lastSeenAt: r.last_seen_at }));
}

// --- teams -----------------------------------------------------------------------------------------------------

export function teamsOf(db: Db, accountId: string): Membership[] {
  return many<{ id: string; name: string; role: Role; invite_code: string | null }>(
    db,
    `SELECT t.id AS id, t.name AS name, m.role AS role, t.invite_code AS invite_code
       FROM team_member m JOIN team t ON t.id = m.team_id
      WHERE m.account_id = ? ORDER BY t.name`,
    accountId,
  ).map((r) => ({ id: r.id, name: r.name, role: r.role, inviteCode: r.role === 'coach' ? r.invite_code : null }));
}

function membershipOf(db: Db, accountId: string, teamId: string): Role | null {
  return one<{ role: Role }>(db, 'SELECT role FROM team_member WHERE team_id = ? AND account_id = ?', teamId, accountId)?.role ?? null;
}

function requireCoach(db: Db, accountId: string, teamId: string): void {
  if (membershipOf(db, accountId, teamId) !== 'coach') throw forbidden('only the team coach can do that');
}

export function createTeam(db: Db, accountId: string, name: string): Membership {
  const teamName = name.trim();
  if (!teamName) throw badRequest('a team needs a name');
  const id = newId('team');
  const code = newInviteCode();
  run(db, 'INSERT INTO team (id, name, owner_id, invite_code, created_at) VALUES (?, ?, ?, ?, ?)', id, teamName, accountId, code, now());
  run(db, "INSERT INTO team_member (team_id, account_id, role, joined_at) VALUES (?, ?, 'coach', ?)", id, accountId, now());
  return { id, name: teamName, role: 'coach', inviteCode: code };
}

/** An athlete joins with the coach's code. Joining is what lets that coach read their data; leaving takes it back. */
export function joinTeam(db: Db, accountId: string, code: string): Membership {
  const team = one<{ id: string; name: string }>(db, 'SELECT id, name FROM team WHERE invite_code = ?', code.trim().toUpperCase());
  if (!team) throw notFound('no team has that code');
  const already = membershipOf(db, accountId, team.id);
  if (already === 'coach') throw conflict('you already coach this team');
  if (!already) run(db, "INSERT INTO team_member (team_id, account_id, role, joined_at) VALUES (?, ?, 'athlete', ?)", team.id, accountId, now());
  return { id: team.id, name: team.name, role: 'athlete', inviteCode: null };
}

export function leaveTeam(db: Db, accountId: string, teamId: string): void {
  if (membershipOf(db, accountId, teamId) === 'coach') throw forbidden('a coach cannot leave their own team');
  run(db, "DELETE FROM team_member WHERE team_id = ? AND account_id = ? AND role = 'athlete'", teamId, accountId);
}

export function rotateInvite(db: Db, accountId: string, teamId: string): string {
  requireCoach(db, accountId, teamId);
  const code = newInviteCode();
  run(db, 'UPDATE team SET invite_code = ? WHERE id = ?', code, teamId);
  return code;
}

export type Member = { accountId: string; name: string; email: string; role: Role; latest: BackupMeta | null };

export function membersOf(db: Db, accountId: string, teamId: string): Member[] {
  requireCoach(db, accountId, teamId);
  return many<{ account_id: string; name: string; email: string; role: Role; hash: string | null; updated_at: string | null; device: string | null }>(
    db,
    `SELECT a.id AS account_id, a.name AS name, a.email AS email, m.role AS role,
            b.hash AS hash, b.updated_at AS updated_at, b.device AS device
       FROM team_member m
       JOIN account a ON a.id = m.account_id
       LEFT JOIN backup b ON b.account_id = a.id AND b.updated_at = (SELECT MAX(updated_at) FROM backup WHERE account_id = a.id)
      WHERE m.team_id = ? AND m.role = 'athlete'
      ORDER BY a.name`,
    teamId,
  ).map((r) => ({
    accountId: r.account_id,
    name: r.name,
    email: r.email,
    role: r.role,
    latest: r.hash ? { hash: r.hash, updatedAt: r.updated_at as string, device: r.device as string } : null,
  }));
}

/** Every athlete of every team this coach runs, with the last time each one synced. */
export function athletesOf(db: Db, coachId: string): Athlete[] {
  return many<{ account_id: string; name: string; email: string; team_id: string; team_name: string; hash: string | null; updated_at: string | null; device: string | null }>(
    db,
    `SELECT a.id AS account_id, a.name AS name, a.email AS email, t.id AS team_id, t.name AS team_name,
            b.hash AS hash, b.updated_at AS updated_at, b.device AS device
       FROM team_member me
       JOIN team t ON t.id = me.team_id
       JOIN team_member m ON m.team_id = t.id AND m.role = 'athlete'
       JOIN account a ON a.id = m.account_id
       LEFT JOIN backup b ON b.account_id = a.id AND b.updated_at = (SELECT MAX(updated_at) FROM backup WHERE account_id = a.id)
      WHERE me.account_id = ? AND me.role = 'coach'
      ORDER BY t.name, a.name`,
    coachId,
  ).map((r) => ({
    accountId: r.account_id,
    name: r.name,
    email: r.email,
    teamId: r.team_id,
    teamName: r.team_name,
    latest: r.hash ? { hash: r.hash, updatedAt: r.updated_at as string, device: r.device as string } : null,
  }));
}

/** Whether `coachId` runs a team that `athleteId` joined: the only way one account may read another's data. */
export function coaches(db: Db, coachId: string, athleteId: string): boolean {
  return Boolean(
    one<{ ok: number }>(
      db,
      `SELECT 1 AS ok FROM team_member me JOIN team_member m ON m.team_id = me.team_id AND m.role = 'athlete'
        WHERE me.account_id = ? AND me.role = 'coach' AND m.account_id = ? LIMIT 1`,
      coachId,
      athleteId,
    ),
  );
}

// --- backups ---------------------------------------------------------------------------------------------------

export function latestBackup(db: Db, accountId: string): BackupMeta | null {
  const row = one<{ hash: string; updated_at: string; device: string }>(
    db,
    'SELECT hash, updated_at, device FROM backup WHERE account_id = ? ORDER BY updated_at DESC LIMIT 1',
    accountId,
  );
  return row ? { hash: row.hash, updatedAt: row.updated_at, device: row.device } : null;
}

export function latestBackupData(db: Db, accountId: string): { hash: string; updatedAt: string; schemaVersion: number; data: unknown } | null {
  const row = one<{ hash: string; updated_at: string; schema_version: number; data: string }>(
    db,
    'SELECT hash, updated_at, schema_version, data FROM backup WHERE account_id = ? ORDER BY updated_at DESC LIMIT 1',
    accountId,
  );
  if (!row) return null;
  return { hash: row.hash, updatedAt: row.updated_at, schemaVersion: row.schema_version, data: JSON.parse(row.data) as unknown };
}

export type PutResult = { ok: true; hash: string; updatedAt: string } | { ok: false; conflict: true; latestHash: string | null; updatedAt: string | null };

/**
 * Stores a whole-database snapshot, replacing the row for that day, but only if the cloud still holds
 * `expectedHash`. Two phones of the same account uploading at once would otherwise overwrite each other
 * silently; the loser is told the winner's hash, so the next sync can ask which one to keep.
 */
export function putBackup(
  db: Db,
  accountId: string,
  input: { date: string; hash: string; schemaVersion: number; device: string; data: unknown; expectedHash: string | null },
): PutResult {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw badRequest('date must be YYYY-MM-DD');
  if (!Number.isInteger(input.schemaVersion) || input.schemaVersion < 0) throw badRequest('schemaVersion must be a whole number');
  const json = JSON.stringify(input.data ?? null);
  db.exec('BEGIN IMMEDIATE');
  try {
    const current = one<{ hash: string; updated_at: string }>(db, 'SELECT hash, updated_at FROM backup WHERE account_id = ? ORDER BY updated_at DESC LIMIT 1', accountId);
    if (current && input.expectedHash !== current.hash) {
      db.exec('ROLLBACK');
      return { ok: false, conflict: true, latestHash: current.hash, updatedAt: current.updated_at };
    }
    const at = now();
    run(
      db,
      `INSERT INTO backup (account_id, backup_date, hash, schema_version, device, updated_at, data)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (account_id, backup_date) DO UPDATE SET
         hash = excluded.hash, schema_version = excluded.schema_version, device = excluded.device,
         updated_at = excluded.updated_at, data = excluded.data`,
      accountId,
      input.date,
      input.hash,
      input.schemaVersion,
      input.device,
      at,
      json,
    );
    db.exec('COMMIT');
    return { ok: true, hash: input.hash, updatedAt: at };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
