// The requests the app sends to this platform's own server, checked without a network: fetch is replaced and the
// reply shapes come from server/test/api.test.ts (hash, updatedAt, device / hash, data / hash_conflict).
import type { Backup } from '@/domain/backup';

import { API_URL } from '../config';
import { ApiError } from '../http';
import { apiBackups } from '../cloud';

type Call = { method: string; url: string; headers: Record<string, string>; body: Record<string, unknown> | null };

function stub(reply: unknown, status = 200) {
  const calls: Call[] = [];
  const fetch = jest.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({
      method: init.method ?? 'GET',
      url,
      headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : null,
    });
    return new Response(JSON.stringify(reply), { status, headers: { 'Content-Type': 'application/json' } });
  });
  global.fetch = fetch as unknown as typeof global.fetch;
  return calls;
}

const backup: Backup = { format: 'jump-attack-backup', schema_version: 17, exported_at: '2026-11-01T08:00:00Z', tables: { athlete: [{ id: 1, name: '我自己' }] } };

afterEach(() => {
  jest.restoreAllMocks();
});

it('asks only for the newest snapshot’s hash when checking, signed with the account’s token', async () => {
  const calls = stub({ hash: 'h1', updatedAt: '2026-11-01T08:00:00Z', device: 'iPhone' });
  const cloud = apiBackups('token-1');
  expect(await cloud.latest()).toEqual({ hash: 'h1', updatedAt: '2026-11-01T08:00:00Z', device: 'iPhone' });
  expect(calls[0].method).toBe('GET');
  expect(calls[0].url).toBe(`${API_URL}/api/v1/backups/latest`);
  expect(calls[0].headers.Authorization).toBe('Bearer token-1');
});

it('reads no snapshot as null', async () => {
  stub(null);
  expect(await apiBackups('t').latest()).toBeNull();
});

it('downloads the newest snapshot’s data with the hash it was stored under', async () => {
  const calls = stub({ hash: 'h1', updatedAt: '2026-11-01T08:00:00Z', schemaVersion: 17, data: backup });
  expect(await apiBackups('t').download()).toEqual({ data: backup, hash: 'h1' });
  expect(calls[0].url).toBe(`${API_URL}/api/v1/backups/latest/data`);
});

it('uploads the day’s snapshot against the hash this round compared with', async () => {
  stub({ hash: 'h1', updatedAt: '2026-11-01T08:00:00Z', device: 'iPhone' });
  const cloud = apiBackups('t');
  await cloud.latest();
  const uploadCalls = stub({ ok: true, hash: 'h2', updatedAt: '2026-11-01T09:00:00Z' });
  await cloud.upload({ backup, hash: 'h2', device: 'iPhone', date: '2026-11-01' });
  const upload = uploadCalls[0];
  expect(upload.method).toBe('POST');
  expect(upload.url).toBe(`${API_URL}/api/v1/backups`);
  expect(upload.body).toMatchObject({ date: '2026-11-01', hash: 'h2', device: 'iPhone', schemaVersion: 17, data: backup, expectedHash: 'h1' });
});

it('uploads against nothing when the account has no snapshot yet', async () => {
  stub(null);
  const cloud = apiBackups('t');
  await cloud.latest();
  const calls = stub({ ok: true, hash: 'h1', updatedAt: '2026-11-01T09:00:00Z' });
  await cloud.upload({ backup, hash: 'h1', device: 'iPhone', date: '2026-11-01' });
  expect(calls[0].body?.expectedHash).toBeNull();
});

it('turns the server’s refusal into an error sync can report, keeping its code and the hash it holds', async () => {
  stub({ error: { code: 'hash_conflict', message: 'the cloud holds a different snapshot', latestHash: 'h9' } }, 409);
  const cloud = apiBackups('t');
  const failed = await cloud.upload({ backup, hash: 'h2', device: 'iPhone', date: '2026-11-01' }).catch((e: unknown) => e);
  expect(failed).toBeInstanceOf(ApiError);
  expect((failed as ApiError).status).toBe(409);
  expect((failed as ApiError).code).toBe('hash_conflict');
  expect((failed as ApiError).details.latestHash).toBe('h9');
});

it('reports an unreachable server as a network problem rather than crashing', async () => {
  global.fetch = jest.fn(async () => {
    throw new TypeError('Network request failed');
  }) as unknown as typeof global.fetch;
  const failed = await apiBackups('t').latest().catch((e: unknown) => e);
  expect((failed as ApiError).code).toBe('network');
  expect((failed as ApiError).status).toBe(0);
});
