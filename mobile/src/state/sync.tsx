import { useSQLiteContext } from 'expo-sqlite';
import Storage from 'expo-sqlite/kv-store';
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState, Keyboard, Platform } from 'react-native';

import { toISODate } from '@/domain/dates';
import { tr } from '@/i18n';
import {
  athleteBackup as apiAthleteBackup,
  authProblem,
  clearSession,
  createTeam as apiCreateTeam,
  fetchProfile,
  isCloudConfigured,
  joinTeam as apiJoinTeam,
  leaveTeam as apiLeaveTeam,
  listAthletes as apiListAthletes,
  readSession,
  rotateInvite as apiRotateInvite,
  saveSession,
  signInWithPassword,
  signOutAccount,
  signUpAccount,
  type Account,
  type AthleteSummary,
  type Device,
  type Session,
  type Team,
} from '@/sync/client';
import { apiBackups } from '@/sync/cloud';
import { syncWithCloud, type SyncChoice, type SyncOutcome } from '@/sync/sync';

type Conflict = Extract<SyncOutcome, { kind: 'conflict' }>;
type Problem = { ok: false; problem: string };

type SyncContextValue = {
  /** Whether a server is set up in sync/config.ts. */
  configured: boolean;
  email: string | null;
  account: Account | null;
  teams: Team[];
  devices: Device[];
  busy: boolean;
  /** What the last sync did, in words. */
  status: string | null;
  conflict: Conflict | null;
  /** Each resolves to a problem to show, or null. */
  signIn: (email: string, password: string) => Promise<string | null>;
  signUp: (email: string, password: string, name?: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  syncNow: (choice?: SyncChoice) => Promise<void>;
  /** Call after the database was replaced (a restore), so every screen reads it again. */
  dataReplaced: () => Promise<void>;
  /** Counts restores; everything inside the provider is remounted when it changes. */
  epoch: number;
  /** Re-reads who you are: teams joined elsewhere, other devices, a rotated invite code. */
  refresh: () => Promise<void>;
  createTeam: (name: string) => Promise<string | null>;
  joinTeam: (code: string) => Promise<string | null>;
  leaveTeam: (teamId: string) => Promise<string | null>;
  rotateInvite: (teamId: string) => Promise<string | null>;
  /** The athletes this account coaches; empty for an account that coaches nobody. */
  roster: () => Promise<{ ok: true; athletes: AthleteSummary[] } | Problem>;
  athleteBackup: (accountId: string) => Promise<{ ok: true; hash: string; updatedAt: string; data: unknown } | Problem>;
};

const SyncContext = createContext<SyncContextValue | null>(null);
const SyncEpochContext = createContext<number>(0);

const device = () => (Platform.OS === 'web' ? tr('网页') : Platform.OS === 'ios' ? 'iPhone' : 'Android');

function clock(iso: string): string {
  const d = new Date(iso);
  return `${toISODate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const STATUS: Record<'nothing' | 'uploaded' | 'downloaded', string> = { nothing: '已是最新', uploaded: '已备份到云端', downloaded: '已从云端恢复' };

/**
 * Signs in to this platform's own server and keeps the local database backed up there: on sign-in, when the app
 * opens and when it goes to the background. Does nothing until sync/config.ts has a server address.
 * After a restore it remounts its children (athletes, navigator, screens) so nothing shows stale data.
 */
export function SyncProvider({ children, remountChildren = true }: { children: ReactNode; remountChildren?: boolean }) {
  const db = useSQLiteContext();
  const configured = isCloudConfigured();
  const [session, setSession] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [epoch, setEpoch] = useState(0);
  const running = useRef(false);
  const asked = useRef(false);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const dataReplaced = useCallback(async () => {
    Keyboard.dismiss();
    setEpoch((e) => e + 1);
  }, []);

  /** Drops a session the server no longer accepts, so the app asks for the password again. */
  const forget = useCallback(async (problem: string) => {
    await clearSession();
    setSession(null);
    setStatus(problem);
  }, []);

  /** One sync for an account; skipped while another is running. */
  const run = useCallback(
    async (current: Session, choice?: SyncChoice) => {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      let outcome: SyncOutcome;
      try {
        outcome = await syncWithCloud(db, apiBackups(current.token), Storage, current.account.id, device(), choice);
      } catch (e) {
        console.error('Cloud sync failed:', e);
        setStatus(tr('出错了：{message}', { message: e instanceof Error ? e.message : String(e) }));
        return;
      } finally {
        running.current = false;
        setBusy(false);
      }
      const now = clock(new Date().toISOString());
      if (outcome.kind === 'conflict') {
        setStatus(tr('手机和云端的数据不一样，选一份保留'));
        setConflict(outcome);
        return;
      }
      setConflict(null);
      setStatus(outcome.kind === 'failed' ? outcome.problem : `${tr(STATUS[outcome.kind])} · ${now}`);
      if (outcome.kind === 'downloaded') {
        try {
          await dataReplaced();
        } catch (e) {
          console.error('Could not refresh after cloud restore:', e);
        }
      }
    },
    [db, dataReplaced],
  );

  const syncNow = useCallback(
    async (choice?: SyncChoice) => {
      const current = sessionRef.current;
      if (current) await run(current, choice);
    },
    [run],
  );

  // Ask once per conflict, not again on every app switch while it stays open.
  useEffect(() => {
    if (!conflict) asked.current = false;
    else if (!asked.current) {
      asked.current = true;
      askWhichToKeep(conflict, (c) => void syncNow(c));
    }
  }, [conflict, syncNow]);

  // A phone that signed in before opens signed in: nothing is fetched until the stored session is read.
  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    void readSession()
      .then((stored) => {
        if (!stored || cancelled) return;
        setSession(stored);
        void run(stored);
      })
      .catch((e) => {
        console.error('Could not restore the stored session:', e);
      });
    return () => {
      cancelled = true;
    };
  }, [configured, run]);

  // Coming back to the app, and leaving it, are the two moments a phone's data can be behind the cloud.
  useEffect(() => {
    if (!configured) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' || state === 'background') void syncNow();
    });
    return () => sub.remove();
  }, [configured, syncNow]);

  /** A call that needs the signed-in token: a 401 signs this phone out and says why. */
  const guard = useCallback(
    async <T,>(fn: (token: string) => Promise<T>): Promise<{ ok: true; value: T } | Problem> => {
      const current = sessionRef.current;
      if (!current) return { ok: false, problem: tr('请先登录。') };
      try {
        return { ok: true, value: await fn(current.token) };
      } catch (e) {
        const problem = authProblem(e);
        if ((e as { status?: number }).status === 401) await forget(problem);
        return { ok: false, problem };
      }
    },
    [forget],
  );

  /** Stores what the server answered and starts the first sync of this sign-in. */
  const enter = useCallback(
    async (promise: Promise<Session>): Promise<string | null> => {
      try {
        const fresh = await promise;
        await saveSession(fresh);
        setSession(fresh);
        setStatus(null);
        setConflict(null);
        void run(fresh);
        return null;
      } catch (e) {
        return authProblem(e);
      }
    },
    [run],
  );

  const refresh = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) return;
    try {
      const profile = await fetchProfile(current.token);
      const next: Session = { ...profile, token: current.token };
      await saveSession(next);
      setSession(next);
    } catch (e) {
      const problem = authProblem(e);
      if ((e as { status?: number }).status === 401) await forget(problem);
    }
  }, [forget]);

  /** A team change: report what went wrong, or re-read the account so the screens show the new team at once. */
  const changeTeam = useCallback(
    async (fn: (token: string) => Promise<unknown>): Promise<string | null> => {
      const result = await guard(fn);
      if (!result.ok) return result.problem;
      await refresh();
      return null;
    },
    [guard, refresh],
  );

  // Kept stable on purpose: a screen that loads the roster does so when the account changes, not when sync status does.
  const createTeam = useCallback((name: string) => changeTeam((t) => apiCreateTeam(t, name)), [changeTeam]);
  const joinTeam = useCallback((code: string) => changeTeam((t) => apiJoinTeam(t, code)), [changeTeam]);
  const leaveTeam = useCallback((teamId: string) => changeTeam((t) => apiLeaveTeam(t, teamId)), [changeTeam]);
  const rotateInvite = useCallback((teamId: string) => changeTeam((t) => apiRotateInvite(t, teamId)), [changeTeam]);

  const roster = useCallback(async (): Promise<{ ok: true; athletes: AthleteSummary[] } | Problem> => {
    const result = await guard((t) => apiListAthletes(t));
    return result.ok ? { ok: true, athletes: result.value } : result;
  }, [guard]);

  const athleteBackup = useCallback(
    async (accountId: string): Promise<{ ok: true; hash: string; updatedAt: string; data: unknown } | Problem> => {
      const result = await guard((t) => apiAthleteBackup(t, accountId));
      return result.ok ? { ok: true, ...result.value } : result;
    },
    [guard],
  );

  const signOut = useCallback(async () => {
    const current = sessionRef.current;
    if (current) {
      try {
        await signOutAccount(current.token);
      } catch (e) {
        console.error('Sign out failed:', e);
        const problem = authProblem(e);
        setStatus(problem);
        Alert.alert(tr('出错了'), problem);
        return;
      }
    }
    await clearSession();
    setSession(null);
    setStatus(null);
    setConflict(null);
  }, []);

  const value = useMemo<SyncContextValue>(
    () => ({
      configured,
      email: session?.account.email ?? null,
      account: session?.account ?? null,
      teams: session?.teams ?? [],
      devices: session?.devices ?? [],
      busy,
      status,
      conflict,
      signIn: (email, password) => enter(signInWithPassword(email.trim(), password, device())),
      signUp: (email, password, name) => enter(signUpAccount(email.trim(), password, name?.trim() ?? '', device())),
      signOut,
      syncNow,
      dataReplaced,
      epoch,
      refresh,
      createTeam,
      joinTeam,
      leaveTeam,
      rotateInvite,
      roster,
      athleteBackup,
    }),
    [configured, session, busy, status, conflict, enter, signOut, syncNow, dataReplaced, epoch, refresh, createTeam, joinTeam, leaveTeam, rotateInvite, roster, athleteBackup],
  );

  return (
    <SyncEpochContext.Provider value={epoch}>
      <SyncContext.Provider value={value}>
        {remountChildren ? <Fragment key={epoch}>{children}</Fragment> : children}
      </SyncContext.Provider>
    </SyncEpochContext.Provider>
  );
}

export function askWhichToKeep(c: Conflict, choose: (choice: SyncChoice) => void) {
  Alert.alert(
    tr('手机和云端的数据不一样'),
    tr('手机上：{phone}\n云端（{p}）：{cloud}\n\n选一份保留，另一份会被它替换。云端以前每天的备份都还在。', { phone: c.phone, p: c.cloudAt ? clock(c.cloudAt) : tr('较早'), cloud: c.cloud }),
    [
      { text: tr('以后再说'), style: 'cancel' },
      { text: tr('用手机上的'), onPress: () => choose('phone') },
      { text: tr('用云端的'), onPress: () => choose('cloud') },
    ],
  );
}

export function useSync(): SyncContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error('useSync must be used inside SyncProvider');
  return ctx;
}

/** Optional read for screens that may be rendered in isolation without SyncProvider (e.g. unit tests). */
export function useOptionalSync(): SyncContextValue | null {
  return useContext(SyncContext);
}

/** Counts full database restores only, so layouts and providers do not re-render when sync busy/status changes. */
export function useSyncEpoch(): number {
  return useContext(SyncEpochContext);
}
