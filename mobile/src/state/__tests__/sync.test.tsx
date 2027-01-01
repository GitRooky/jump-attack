// The sync provider on a new phone: opening the app signed in restores the cloud backup, and a phone
// with its own data asks first. Real in-memory database, fake server session and fake cloud.
import { useEffect } from 'react';
import { act, create } from 'react-test-renderer';
import { Alert, AppState, type AlertButton } from 'react-native';

import { exportBackup } from '@/db/backup';
import { migrate } from '@/db/migrations';
import { addTrial, createAthlete, ensureSession, listAthletes } from '@/db/repo';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { backupHash as mockHash, type Backup } from '@/domain/backup';
import type { CloudBackups } from '@/sync/cloud';
import type { Session } from '@/sync/client';

import { SyncProvider, useSync, useSyncEpoch } from '../sync';

let mockDb = openMemoryDb();
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
const mockKv = new Map<string, string>();
jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: { getItem: async (k: string) => mockKv.get(k) ?? null, setItem: async (k: string, v: string) => void mockKv.set(k, v), removeItem: async (k: string) => void mockKv.delete(k) },
}));

let mockCloudBackup: Backup | null = null;
const mockUpload = jest.fn();
jest.mock('@/sync/cloud', () => ({
  apiBackups: (): CloudBackups => ({
    latest: async () => mockCloudBackup && { hash: mockHash(mockCloudBackup), updatedAt: '2026-10-27T20:00:00Z', device: 'iPhone' },
    download: async () => mockCloudBackup && { data: JSON.parse(JSON.stringify(mockCloudBackup)), hash: mockHash(mockCloudBackup) },
    upload: async (b) => void mockUpload(b),
  }),
}));

const account = { id: 'u1', email: 'me@example.com', name: '我自己', createdAt: '2026-10-01T00:00:00Z' };
const storedSession: Session = { token: 'token-1', account, teams: [], devices: [] };
let mockStored: Session | null = storedSession;
const mockSaveSession = jest.fn(async (_s: Session) => {});
const mockClearSession = jest.fn(async () => {});
const mockSignIn = jest.fn(async (email: string, _p: string, _d: string): Promise<Session> => ({ ...storedSession, account: { ...account, email } }));
const mockSignUp = jest.fn(async (email: string, _p: string, _n: string, _d: string): Promise<Session> => ({ ...storedSession, account: { ...account, email } }));
const mockSignOut = jest.fn(async (_token: string) => {});
jest.mock('@/sync/client', () => ({
  isCloudConfigured: () => true,
  readSession: async () => mockStored,
  saveSession: (s: Session) => mockSaveSession(s),
  clearSession: () => mockClearSession(),
  signInWithPassword: (e: string, p: string, d: string) => mockSignIn(e, p, d),
  signUpAccount: (e: string, p: string, n: string, d: string) => mockSignUp(e, p, n, d),
  signOutAccount: (t: string) => mockSignOut(t),
  fetchProfile: async () => ({ account, teams: [], devices: [] }),
  createTeam: async () => ({ id: 'team1', name: '一队', role: 'coach', inviteCode: 'CODE' }),
  joinTeam: async () => ({ id: 'team1', name: '一队', role: 'athlete', inviteCode: null }),
  leaveTeam: async () => {},
  rotateInvite: async () => 'NEWCODE',
  listAthletes: async () => [],
  athleteBackup: async () => ({ hash: 'h1', updatedAt: '2026-10-27T20:00:00Z', data: null }),
  authProblem: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));

const probe: { seen: ReturnType<typeof useSync> | null; mounts: number } = { seen: null, mounts: 0 };
function Probe() {
  useEffect(() => {
    probe.mounts += 1;
  }, []);
  const value = useSync();
  useEffect(() => {
    probe.seen = value;
  });
  return null;
}

async function open() {
  await act(async () => {
    create(
      <SyncProvider>
        <Probe />
      </SyncProvider>,
    );
  });
  // Let the deferred first sync run.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

async function phoneWithData() {
  const db = openMemoryDb();
  await migrate(db);
  await createAthlete(db, '队友');
  await ensureSession(db, 's1', 1, 'cmj');
  await addTrial(db, { session_id: 's1', value: 45.2 });
  return db;
}

let alerts: { title: string; buttons?: AlertButton[] }[] = [];
beforeEach(async () => {
  alerts = [];
  jest.spyOn(Alert, 'alert').mockImplementation((title, _m, buttons) => void alerts.push({ title: title ?? '', buttons }));
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: () => {} } as ReturnType<typeof AppState.addEventListener>);
  mockKv.clear();
  mockUpload.mockClear();
  mockStored = storedSession;
  mockSaveSession.mockClear();
  mockClearSession.mockClear();
  mockSignIn.mockClear();
  mockSignUp.mockClear();
  mockSignOut.mockReset().mockResolvedValue(undefined);
  probe.mounts = 0;
  mockDb = openMemoryDb();
  await migrate(mockDb);
});

it('restores the cloud backup on a new phone as soon as the app opens signed in, and remounts every screen', async () => {
  mockCloudBackup = await exportBackup(await phoneWithData());
  await open();
  expect((await listAthletes(mockDb)).map((a) => a.name)).toEqual(['我自己', '队友']);
  expect(probe.seen?.email).toBe('me@example.com');
  expect(probe.seen?.account?.id).toBe('u1');
  expect(probe.seen?.status).toMatch(/^已从云端恢复 · /);
  expect(probe.seen?.epoch).toBe(1);
  expect(probe.mounts).toBe(2); // remounted, so screens below read the restored data
  expect(alerts).toEqual([]);
});

it('backs up a phone whose account has nothing in the cloud yet', async () => {
  mockCloudBackup = null;
  mockDb = await phoneWithData();
  await open();
  expect(mockUpload).toHaveBeenCalledTimes(1);
  expect(probe.seen?.status).toMatch(/^已备份到云端 · /);
});

it('asks once which side to keep when the phone already has other data, and does what is picked', async () => {
  mockCloudBackup = await exportBackup(await phoneWithData());
  await ensureSession(mockDb, 'mine', 1, 'sj');
  await addTrial(mockDb, { session_id: 'mine', value: 30 });
  await open();
  expect(alerts.map((a) => a.title)).toEqual(['手机和云端的数据不一样']);
  expect(probe.seen?.conflict).toMatchObject({ phone: '1 个测试对象、1 次测试、0 次训练', cloud: '2 个测试对象、1 次测试、0 次训练' });

  await act(async () => {
    await probe.seen?.syncNow(); // e.g. coming back to the app: still open, no second prompt
  });
  expect(alerts).toHaveLength(1);

  await act(async () => {
    alerts[0].buttons?.find((b) => b.text === '用云端的')?.onPress?.();
    await new Promise((r) => setTimeout(r, 20));
  });
  expect((await listAthletes(mockDb)).map((a) => a.name)).toEqual(['我自己', '队友']);
  expect(probe.seen?.conflict).toBeNull();
});

it('does not re-render useSyncEpoch consumers when busy/status toggles during sync', async () => {
  mockCloudBackup = null;
  mockDb = await phoneWithData();
  const tracker = { renders: 0, last: -1 };
  function EpochOnly() {
    const epoch = useSyncEpoch();
    useEffect(() => {
      tracker.renders += 1;
      tracker.last = epoch;
    });
    return null;
  }

  await act(async () => {
    create(
      <SyncProvider remountChildren={false}>
        <Probe />
        <EpochOnly />
      </SyncProvider>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  const afterInitial = tracker.renders;
  expect(tracker.last).toBe(0);

  await act(async () => {
    await probe.seen?.syncNow();
  });
  expect(tracker.renders).toBe(afterInitial);

  await act(async () => {
    await probe.seen?.dataReplaced();
  });
  expect(tracker.last).toBe(1);
  expect(tracker.renders).toBe(afterInitial + 1);
});

it('releases the sync lock and reports an error when syncWithCloud throws, so a later sync still runs', async () => {
  mockCloudBackup = null;
  mockDb = await phoneWithData();
  const syncMod = jest.requireActual('@/sync/sync');
  const spy = jest.spyOn(syncMod, 'syncWithCloud').mockRejectedValueOnce(new Error('boom'));
  const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

  await open();
  expect(probe.seen?.busy).toBe(false);
  expect(probe.seen?.status).toContain('boom');

  await act(async () => {
    await probe.seen?.syncNow();
  });
  expect(mockUpload).toHaveBeenCalledTimes(1);
  expect(probe.seen?.busy).toBe(false);
  expect(probe.seen?.status).toMatch(/^已备份到云端 · /);
  spy.mockRestore();
  errSpy.mockRestore();
});

it('catches signOut errors and shows an alert instead of rejecting unhandled', async () => {
  mockCloudBackup = null;
  mockDb = await phoneWithData();
  mockSignOut.mockRejectedValueOnce(new Error('network down'));
  const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

  await open();
  await act(async () => {
    await probe.seen?.signOut();
  });
  expect(alerts.some((a) => a.title === '出错了')).toBe(true);
  // The server never confirmed it, so the phone keeps its session rather than losing both.
  expect(mockClearSession).not.toHaveBeenCalled();
  expect(probe.seen?.email).toBe('me@example.com');
  errSpy.mockRestore();
});

it('ends the session on the server and on the phone when signing out', async () => {
  mockCloudBackup = null;
  await open();
  await act(async () => {
    await probe.seen?.signOut();
  });
  expect(mockSignOut).toHaveBeenCalledWith('token-1');
  expect(mockClearSession).toHaveBeenCalledTimes(1);
  expect(probe.seen?.email).toBeNull();
  expect(probe.seen?.account).toBeNull();
});

it('stays signed out on a cold start with nothing stored, and signs in on demand', async () => {
  mockStored = null;
  mockCloudBackup = null;
  mockDb = await phoneWithData();
  await open();
  expect(probe.seen?.configured).toBe(true);
  expect(probe.seen?.email).toBeNull();
  expect(mockUpload).not.toHaveBeenCalled();

  await act(async () => {
    const problem = await probe.seen?.signIn('me@example.com', 'secret123');
    expect(problem).toBeNull();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(mockSignIn).toHaveBeenCalledWith('me@example.com', 'secret123', 'iPhone');
  expect(mockSaveSession).toHaveBeenCalledTimes(1);
  expect(probe.seen?.email).toBe('me@example.com');
  expect(mockUpload).toHaveBeenCalledTimes(1); // signing in starts the first sync
});

it('reports a sign-in the server refused instead of signing the phone in', async () => {
  mockStored = null;
  mockCloudBackup = null;
  mockSignIn.mockRejectedValueOnce(new Error('wrong email or password'));
  await open();
  await act(async () => {
    expect(await probe.seen?.signIn('me@example.com', 'nope')).toBe('wrong email or password');
  });
  expect(probe.seen?.email).toBeNull();
  expect(mockSaveSession).not.toHaveBeenCalled();
});
