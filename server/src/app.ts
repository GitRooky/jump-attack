import type { IncomingMessage, ServerResponse } from 'node:http';

import type { Db } from './db.ts';
import { HttpError, badRequest, forbidden, notFound, optionalText, readJson, sendCors, sendJson, text, tooMany, unauthorized } from './http.ts';
import { createWebHandler } from './static.ts';
import * as store from './store.ts';

/**
 * The HTTP API the app talks to. Every handler returns the JSON body to send; a thrown HttpError becomes the
 * error body `{ error: { code, message } }` with its status, which the app maps to words for the person.
 */
type Ctx = {
  db: Db;
  url: URL;
  params: Record<string, string>;
  body: Record<string, unknown>;
  token: string | null;
  ip: string;
};

type Handler = (c: Ctx) => Promise<unknown> | unknown;
type Route = { method: string; parts: string[]; handler: Handler };

const routes: Route[] = [];

function route(method: string, path: string, handler: Handler): void {
  routes.push({ method, parts: path.split('/').filter(Boolean), handler });
}

function match(parts: string[], method: string): { route: Route; params: Record<string, string> } | null {
  for (const candidate of routes) {
    if (candidate.method !== method || candidate.parts.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < parts.length; i++) {
      const p = candidate.parts[i];
      if (p.startsWith(':')) params[p.slice(1)] = decodeURIComponent(parts[i]);
      else if (p !== parts[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { route: candidate, params };
  }
  return null;
}

/** Brute force protection for sign-in and registration: per address, in memory, enough for one small server. */
const attempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 30;
const ATTEMPT_WINDOW_MS = 10 * 60_000;

function rateLimit(ip: string): void {
  const at = Date.now();
  const entry = attempts.get(ip);
  if (!entry || entry.resetAt < at) {
    attempts.set(ip, { count: 1, resetAt: at + ATTEMPT_WINDOW_MS });
    return;
  }
  entry.count += 1;
  if (entry.count > MAX_ATTEMPTS) throw tooMany('too many attempts, wait a few minutes');
}

function bearer(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  const found = header ? /^Bearer\s+(.+)$/i.exec(header.trim()) : null;
  return found ? found[1] : null;
}

/** The signed-in account, or a 401 that the app turns into "sign in again". */
function account(c: Ctx): store.Account {
  if (!c.token) throw unauthorized('not signed in');
  return store.authenticate(c.db, c.token).account;
}

function deviceOf(c: Ctx): string {
  const named = optionalText(c.body, 'device', 120);
  return named?.trim() || 'unknown';
}

/** What the app needs after signing in: who you are, your teams, and every device signed in to this account. */
function profile(db: Db, account: store.Account) {
  return { account, teams: store.teamsOf(db, account.id), devices: store.listDevices(db, account.id) };
}

// --- who you are -----------------------------------------------------------------------------------------------

route('GET', '/api/v1/health', () => ({ ok: true, service: 'jump-attack', time: new Date().toISOString() }));

route('POST', '/api/v1/auth/register', (c) => {
  rateLimit(c.ip);
  const { account: created, token } = store.signUp(c.db, text(c.body, 'email', 320), optionalText(c.body, 'name', 120) ?? '', text(c.body, 'password', 200), deviceOf(c));
  return { token, ...profile(c.db, created) };
});

route('POST', '/api/v1/auth/login', (c) => {
  rateLimit(c.ip);
  const { account: signedIn, token } = store.signIn(c.db, text(c.body, 'email', 320), text(c.body, 'password', 200), deviceOf(c));
  return { token, ...profile(c.db, signedIn) };
});

route('POST', '/api/v1/auth/logout', (c) => {
  account(c);
  if (c.token) store.signOut(c.db, c.token);
  return { ok: true };
});

route('GET', '/api/v1/me', (c) => profile(c.db, account(c)));

route('GET', '/api/v1/devices', (c) => store.listDevices(c.db, account(c).id));

// --- teams -----------------------------------------------------------------------------------------------------

route('GET', '/api/v1/teams', (c) => store.teamsOf(c.db, account(c).id));

route('POST', '/api/v1/teams', (c) => store.createTeam(c.db, account(c).id, text(c.body, 'name', 120)));

route('POST', '/api/v1/teams/join', (c) => store.joinTeam(c.db, account(c).id, text(c.body, 'code', 64)));

route('POST', '/api/v1/teams/:id/invite', (c) => ({ inviteCode: store.rotateInvite(c.db, account(c).id, c.params.id) }));

route('DELETE', '/api/v1/teams/:id/membership', (c) => {
  store.leaveTeam(c.db, account(c).id, c.params.id);
  return { ok: true };
});

route('GET', '/api/v1/teams/:id/members', (c) => store.membersOf(c.db, account(c).id, c.params.id));

// --- backups ---------------------------------------------------------------------------------------------------

/** The newest snapshot's hash and when it was stored — all a device needs to know whether it is behind. */
route('GET', '/api/v1/backups/latest', (c) => store.latestBackup(c.db, account(c).id));

route('GET', '/api/v1/backups/latest/data', (c) => store.latestBackupData(c.db, account(c).id));

route('POST', '/api/v1/backups', (c) => {
  const me = account(c);
  const schemaVersion = Number(c.body.schemaVersion);
  const result = store.putBackup(c.db, me.id, {
    date: text(c.body, 'date', 10),
    hash: text(c.body, 'hash', 200),
    schemaVersion,
    device: deviceOf(c),
    data: c.body.data,
    expectedHash: optionalText(c.body, 'expectedHash', 200),
  });
  if (!result.ok) {
    // Another device of this account uploaded between this one's comparison and its upload. 409 tells the app to
    // keep what it has and compare again, instead of retrying blindly over the newer snapshot.
    throw new HttpError(409, 'hash_conflict', 'the cloud holds a different snapshot', { latestHash: result.latestHash, updatedAt: result.updatedAt });
  }
  return result;
});

// --- the coach's side ------------------------------------------------------------------------------------------
// A coach reads an athlete's data only because that athlete joined the coach's team with its invite code. Nothing
// else in the API lets one account read another's snapshots.

route('GET', '/api/v1/athletes', (c) => store.athletesOf(c.db, account(c).id));

route('GET', '/api/v1/athletes/:id/backup', (c) => {
  const me = account(c);
  const athleteId = c.params.id;
  if (athleteId !== me.id && !store.coaches(c.db, me.id, athleteId)) throw forbidden('you do not coach that athlete');
  const found = store.latestBackupData(c.db, athleteId);
  if (!found) throw notFound('that athlete has not synced yet');
  return found;
});

// --- the dispatcher --------------------------------------------------------------------------------------------

async function handle(db: Db, req: IncomingMessage, res: ServerResponse): Promise<void> {
  sendCors(res);
  const method = (req.method ?? 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    res.writeHead(204).end();
    return;
  }
  const url = new URL(req.url ?? '/', 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);
  try {
    const found = match(parts, method);
    if (!found) throw notFound(`no route for ${method} ${url.pathname}`);
    const body = method === 'GET' || method === 'DELETE' ? {} : await readJson(req);
    const payload = await found.route.handler({ db, url, params: found.params, body, token: bearer(req), ip: req.socket.remoteAddress ?? 'unknown' });
    sendJson(res, 200, payload);
  } catch (e) {
    const err = e instanceof HttpError ? e : new HttpError(500, 'server_error', e instanceof Error ? e.message : String(e));
    if (err.status >= 500) console.error('[api]', method, url.pathname, e);
    sendJson(res, err.status, { error: { code: err.code, message: err.message, ...(err.details ?? {}) } });
  }
}

/**
 * Turns a database into a request handler: `node:http` server, tests, or an embedding host.
 *
 * With `webRoot` the built web app (mobile/dist) is served from this same address, so one URL on a laptop, a tunnel
 * or a small server is the whole platform — and the app's own data never crosses an origin boundary.
 */
export function createApp(db: Db, options: { webRoot?: string | null } = {}): (req: IncomingMessage, res: ServerResponse) => void {
  const web = createWebHandler(options.webRoot ?? null);
  return (req, res) => {
    const pathname = (req.url ?? '/').split('?')[0] || '/';
    if (web && !pathname.startsWith('/api/')) {
      web(req, res);
      return;
    }
    void handle(db, req, res).catch((e) => {
      console.error('[api] unhandled:', e);
      if (!res.headersSent) sendJson(res, 500, { error: { code: 'server_error', message: 'unexpected failure' } });
      else res.end();
    });
  };
}
