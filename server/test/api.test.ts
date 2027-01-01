import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { after, before, describe, it } from 'node:test';

import { createApp } from '../src/app.ts';
import { openDb, type Db } from '../src/db.ts';

/** The whole API over a real socket and a real (in-memory) database — no mocks, no network. */
let db: Db;
let server: Server;
let base: string;

type Reply = { status: number; body: any };

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const raw = await res.text();
  return { status: res.status, body: raw ? JSON.parse(raw) : null };
}

before(async () => {
  db = openDb(':memory:');
  server = createServer(createApp(db));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

after(() => {
  server.close();
  db.close();
});

const password = 'secret123';

async function register(email: string, name: string, device = 'iPhone') {
  const res = await call('POST', '/api/v1/auth/register', { body: { email, password, name, device } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body as { token: string; account: { id: string; email: string; name: string }; teams: unknown[]; devices: { device: string }[] };
}

describe('accounts', () => {
  it('registers, signs in on the device that did it, and answers what it knows', async () => {
    const me = await register('Me@Example.com ', '我自己');
    assert.equal(me.account.email, 'me@example.com', 'emails are stored lowercased and trimmed');
    assert.equal(me.account.name, '我自己');
    assert.equal(me.teams.length, 0);
    assert.deepEqual(me.devices.map((d) => d.device), ['iPhone']);

    const profile = await call('GET', '/api/v1/me', { token: me.token });
    assert.equal(profile.status, 200);
    assert.equal(profile.body.account.id, me.account.id);
  });

  it('refuses a second account on the same email, and says so in a code the app knows', async () => {
    await register('twice@example.com', 'First');
    const again = await call('POST', '/api/v1/auth/register', { body: { email: 'twice@example.com', password, name: 'Second' } });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'email_taken');
  });

  it('refuses an address that is not one, and a password too short to be worth hashing', async () => {
    const bad = await call('POST', '/api/v1/auth/register', { body: { email: 'nope', password, name: 'x' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.code, 'invalid_email');

    const weak = await call('POST', '/api/v1/auth/register', { body: { email: 'weak@example.com', password: '123', name: 'x' } });
    assert.equal(weak.status, 400);
    assert.equal(weak.body.error.code, 'weak_password');
  });

  it('gives the same answer for an unknown email as for a wrong password', async () => {
    await register('known@example.com', 'Known');
    const wrongPassword = await call('POST', '/api/v1/auth/login', { body: { email: 'known@example.com', password: 'nope-nope' } });
    const unknownEmail = await call('POST', '/api/v1/auth/login', { body: { email: 'nobody@example.com', password: 'nope-nope' } });
    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownEmail.status, 401);
    assert.equal(wrongPassword.body.error.code, 'bad_credentials');
    assert.equal(unknownEmail.body.error.code, 'bad_credentials');
  });

  it('keeps one account signed in on several devices, and lists them', async () => {
    const first = await register('multi@example.com', 'Multi', 'iPhone');
    const second = await call('POST', '/api/v1/auth/login', { body: { email: 'multi@example.com', password, device: 'iPad' } });
    assert.equal(second.status, 200);
    const devices = await call('GET', '/api/v1/devices', { token: first.token });
    assert.deepEqual(devices.body.map((d: { device: string }) => d.device).sort(), ['iPad', 'iPhone']);
    // Both keys still work: signing in on a second device does not sign the first one out.
    assert.equal((await call('GET', '/api/v1/me', { token: second.body.token })).status, 200);
    assert.equal((await call('GET', '/api/v1/me', { token: first.token })).status, 200);
  });

  it('forgets a key as soon as it signs out, leaving the other devices signed in', async () => {
    const first = await register('out@example.com', 'Out', 'iPhone');
    const second = await call('POST', '/api/v1/auth/login', { body: { email: 'out@example.com', password, device: 'iPad' } });
    assert.equal((await call('POST', '/api/v1/auth/logout', { token: first.token })).status, 200);
    assert.equal((await call('GET', '/api/v1/me', { token: first.token })).status, 401);
    assert.equal((await call('GET', '/api/v1/me', { token: second.body.token })).status, 200);
  });

  it('answers 401 to anything that needs an account and has none', async () => {
    const res = await call('GET', '/api/v1/me');
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'not_signed_in');
    const bogus = await call('GET', '/api/v1/me', { token: 'not-a-real-token' });
    assert.equal(bogus.status, 401);
  });

  it('answers 400 to a body that is not JSON, and 404 to a path that does not exist', async () => {
    const res = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'not json' });
    assert.equal(res.status, 400);
    assert.equal((await call('GET', '/api/v1/nope')).status, 404);
  });
});

describe('a device syncing its whole database', () => {
  const snapshot = (name = '我自己') => ({
    format: 'jump-attack-backup',
    schema_version: 17,
    exported_at: '2026-11-01T09:00:00Z',
    tables: { athlete: [{ id: 1, name }] },
  });
  const put = (token: string, hash: string, extra: Record<string, unknown> = {}) =>
    call('POST', '/api/v1/backups', { token, body: { date: '2026-11-01', hash, schemaVersion: 17, device: 'iPhone', data: snapshot(hash), ...extra } });

  it('has nothing to compare with until the first upload', async () => {
    const me = await register('sync1@example.com', 'Sync');
    const latest = await call('GET', '/api/v1/backups/latest', { token: me.token });
    assert.equal(latest.status, 200);
    assert.equal(latest.body, null);
    assert.equal((await call('GET', '/api/v1/backups/latest/data', { token: me.token })).body, null);
  });

  it('stores a snapshot and reports its hash, device and time without sending the data again', async () => {
    const me = await register('sync2@example.com', 'Sync');
    const stored = await put(me.token, 'h1');
    assert.equal(stored.status, 200);
    assert.deepEqual((await call('GET', '/api/v1/backups/latest', { token: me.token })).body, {
      hash: 'h1',
      updatedAt: stored.body.updatedAt,
      device: 'iPhone',
    });
    const full = await call('GET', '/api/v1/backups/latest/data', { token: me.token });
    assert.deepEqual(full.body.data, snapshot('h1'));
    assert.equal(full.body.schemaVersion, 17);
  });

  it('replaces the day’s row on a second upload, so one account keeps one snapshot per day', async () => {
    const me = await register('sync3@example.com', 'Sync');
    await put(me.token, 'h1');
    assert.equal((await put(me.token, 'h2', { expectedHash: 'h1' })).status, 200);
    assert.equal((await call('GET', '/api/v1/backups/latest', { token: me.token })).body.hash, 'h2');
  });

  it('refuses an upload compared against a snapshot the cloud no longer holds, and names the one it does', async () => {
    const me = await register('sync4@example.com', 'Sync');
    await put(me.token, 'h1');
    // A second phone compared against nothing, then uploaded after the first one had already stored h1.
    const stale = await put(me.token, 'h2', { expectedHash: null, device: 'iPad' });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error.code, 'hash_conflict');
    assert.equal(stale.body.error.latestHash, 'h1');
    assert.equal((await call('GET', '/api/v1/backups/latest', { token: me.token })).body.hash, 'h1', 'the newer snapshot survives');
  });

  it('keeps one account’s snapshots out of another’s reach', async () => {
    const mine = await register('private1@example.com', 'Mine');
    const theirs = await register('private2@example.com', 'Theirs');
    await put(mine.token, 'h1');

    assert.equal((await call('GET', '/api/v1/backups/latest', { token: theirs.token })).body, null);
    const peek = await call('GET', `/api/v1/athletes/${mine.account.id}/backup`, { token: theirs.token });
    assert.equal(peek.status, 403);
    assert.equal(peek.body.error.code, 'forbidden');
    // Not a coach of anyone: the list is empty rather than everyone's.
    assert.deepEqual((await call('GET', '/api/v1/athletes', { token: theirs.token })).body, []);
  });
});

describe('a coach and the athletes who join their team', () => {
  let count = 0;

  async function setup() {
    count += 1;
    const coach = await register(`coach${count}@example.com`, '教练', 'iPad');
    const athlete = await register(`athlete${count}@example.com`, '运动员', 'iPhone');
    const team = await call('POST', '/api/v1/teams', { token: coach.token, body: { name: '一队' } });
    assert.equal(team.status, 200);
    assert.equal(team.body.role, 'coach');
    return { coach, athlete, team: team.body as { id: string; name: string; inviteCode: string } };
  }

  const upload = (token: string) =>
    call('POST', '/api/v1/backups', { token, body: { date: '2026-11-01', hash: 'h1', schemaVersion: 17, device: 'iPhone', data: { tables: { athlete: [{ id: 1 }] } } } });

  it('lets an athlete join with the code and shows the coach their last sync', async () => {
    const { coach, athlete, team } = await setup();
    const joined = await call('POST', '/api/v1/teams/join', { token: athlete.token, body: { code: team.inviteCode.toLowerCase() } });
    assert.equal(joined.status, 200);
    assert.equal(joined.body.role, 'athlete');
    assert.equal(joined.body.inviteCode, null, 'only a coach is given the code');

    await upload(athlete.token);
    const roster = await call('GET', '/api/v1/athletes', { token: coach.token });
    assert.equal(roster.body.length, 1);
    assert.equal(roster.body[0].name, '运动员');
    assert.equal(roster.body[0].teamName, '一队');
    assert.equal(roster.body[0].latest.hash, 'h1');
  });

  it('lets the coach read the snapshot only after the athlete joined', async () => {
    const { coach, athlete, team } = await setup();
    await upload(athlete.token);
    const before = await call('GET', `/api/v1/athletes/${athlete.account.id}/backup`, { token: coach.token });
    assert.equal(before.status, 403);

    await call('POST', '/api/v1/teams/join', { token: athlete.token, body: { code: team.inviteCode } });
    const after = await call('GET', `/api/v1/athletes/${athlete.account.id}/backup`, { token: coach.token });
    assert.equal(after.status, 200);
    assert.equal(after.body.hash, 'h1');
    // The athlete can always read their own the same way.
    assert.equal((await call('GET', `/api/v1/athletes/${athlete.account.id}/backup`, { token: athlete.token })).status, 200);
  });

  it('stops the coach reading anything once the athlete leaves', async () => {
    const { coach, athlete, team } = await setup();
    await upload(athlete.token);
    await call('POST', '/api/v1/teams/join', { token: athlete.token, body: { code: team.inviteCode } });
    assert.equal((await call('GET', `/api/v1/athletes/${athlete.account.id}/backup`, { token: coach.token })).status, 200);

    assert.equal((await call('DELETE', `/api/v1/teams/${team.id}/membership`, { token: athlete.token })).status, 200);
    assert.equal((await call('GET', `/api/v1/athletes/${athlete.account.id}/backup`, { token: coach.token })).status, 403);
    assert.deepEqual((await call('GET', '/api/v1/athletes', { token: coach.token })).body, []);
  });

  it('keeps the roster and the invite code to the coach alone', async () => {
    const { coach, athlete, team } = await setup();
    await call('POST', '/api/v1/teams/join', { token: athlete.token, body: { code: team.inviteCode } });

    assert.equal((await call('GET', `/api/v1/teams/${team.id}/members`, { token: athlete.token })).status, 403);
    assert.equal((await call('POST', `/api/v1/teams/${team.id}/invite`, { token: athlete.token })).status, 403);
    assert.equal((await call('DELETE', `/api/v1/teams/${team.id}/membership`, { token: coach.token })).status, 403, 'a coach cannot leave their own team');

    const members = await call('GET', `/api/v1/teams/${team.id}/members`, { token: coach.token });
    assert.deepEqual(members.body.map((m: { name: string }) => m.name), ['运动员']);
  });

  it('makes an old invite code useless once the coach rotates it', async () => {
    const { coach, athlete, team } = await setup();
    const rotated = await call('POST', `/api/v1/teams/${team.id}/invite`, { token: coach.token });
    assert.notEqual(rotated.body.inviteCode, team.inviteCode);

    const stale = await call('POST', '/api/v1/teams/join', { token: athlete.token, body: { code: team.inviteCode } });
    assert.equal(stale.status, 404);
    assert.equal(stale.body.error.code, 'not_found');
    assert.equal((await call('POST', '/api/v1/teams/join', { token: athlete.token, body: { code: rotated.body.inviteCode } })).status, 200);
  });

  it('treats joining twice as joining once', async () => {
    const { coach, athlete, team } = await setup();
    await call('POST', '/api/v1/teams/join', { token: athlete.token, body: { code: team.inviteCode } });
    const again = await call('POST', '/api/v1/teams/join', { token: athlete.token, body: { code: team.inviteCode } });
    assert.equal(again.status, 200);
    assert.equal((await call('GET', `/api/v1/teams/${team.id}/members`, { token: coach.token })).body.length, 1);
  });
});


