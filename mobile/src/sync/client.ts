import Storage from 'expo-sqlite/kv-store';

import { cloudConfigured } from './config';
import { api, ApiError, type BackupMeta } from './http';

import { tr } from '@/i18n';

export { ApiError, api, type BackupMeta };

/** Who the account is, which teams they belong to, and every device signed in as them. */
export type Account = { id: string; email: string; name: string; createdAt: string };
export type Role = 'coach' | 'athlete';
export type Team = { id: string; name: string; role: Role; inviteCode: string | null };
export type Device = { id: string; device: string; createdAt: string; lastSeenAt: string };
export type Profile = { account: Account; teams: Team[]; devices: Device[] };
export type Session = Profile & { token: string };
export type AthleteSummary = { accountId: string; name: string; email: string; teamId: string; teamName: string; latest: BackupMeta | null };

const SESSION_KEY = 'sync.session';

/** Whether a server is configured in sync/config.ts (no request, no clock). */
export function isCloudConfigured(): boolean {
  return cloudConfigured;
}

/** The session this phone kept, or null if it is signed out or what is stored cannot be read. */
export async function readSession(): Promise<Session | null> {
  if (!cloudConfigured) return null;
  try {
    const raw = await Storage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    return parsed && typeof parsed.token === 'string' && parsed.account ? parsed : null;
  } catch (e) {
    console.warn('Could not read the stored session:', e);
    return null;
  }
}

export async function saveSession(session: Session): Promise<void> {
  try {
    await Storage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch (e) {
    console.warn('Could not store the session:', e);
  }
}

export async function clearSession(): Promise<void> {
  try {
    await Storage.removeItem(SESSION_KEY);
  } catch (e) {
    console.warn('Could not clear the stored session:', e);
  }
}

// --- signing in ------------------------------------------------------------------------------------------------

export function signInWithPassword(email: string, password: string, device: string): Promise<Session> {
  return api<Session>('POST', '/api/v1/auth/login', { body: { email, password, device } });
}

export function signUpAccount(email: string, password: string, name: string, device: string): Promise<Session> {
  return api<Session>('POST', '/api/v1/auth/register', { body: { email, password, name, device } });
}

/** Ends this phone's session on the server. Other devices signed in to the same account stay signed in. */
export async function signOutAccount(token: string): Promise<void> {
  await api('POST', '/api/v1/auth/logout', { token });
}

/** Who the account is now: teams joined or left elsewhere show up here, as do the other devices. */
export function fetchProfile(token: string): Promise<Profile> {
  return api<Profile>('GET', '/api/v1/me', { token });
}

// --- teams -----------------------------------------------------------------------------------------------------

export function createTeam(token: string, name: string): Promise<Team> {
  return api<Team>('POST', '/api/v1/teams', { token, body: { name } });
}

/** Joins with a coach's invite code. Joining is what lets that coach read this account's data. */
export function joinTeam(token: string, code: string): Promise<Team> {
  return api<Team>('POST', '/api/v1/teams/join', { token, body: { code } });
}

/** Leaves a team, which takes the coach's access to this account's data away with it. */
export async function leaveTeam(token: string, teamId: string): Promise<void> {
  await api('DELETE', `/api/v1/teams/${encodeURIComponent(teamId)}/membership`, { token });
}

export async function rotateInvite(token: string, teamId: string): Promise<string> {
  const { inviteCode } = await api<{ inviteCode: string }>('POST', `/api/v1/teams/${encodeURIComponent(teamId)}/invite`, { token });
  return inviteCode;
}

/** Everyone in the teams this account coaches, with when each last synced. Empty for an athlete. */
export function listAthletes(token: string): Promise<AthleteSummary[]> {
  return api<AthleteSummary[]>('GET', '/api/v1/athletes', { token });
}

/** An athlete's newest snapshot. The server allows this only for the athlete themselves and their own coach. */
export function athleteBackup(token: string, accountId: string): Promise<{ hash: string; updatedAt: string; data: unknown }> {
  return api<{ hash: string; updatedAt: string; data: unknown }>('GET', `/api/v1/athletes/${encodeURIComponent(accountId)}/backup`, { token });
}

// --- words for what went wrong ----------------------------------------------------------------------------------

/** The server's codes and errors, in the words the rest of the app uses. */
export function authProblem(error: unknown): string {
  const code = typeof error === 'object' && error !== null ? (error as { code?: string }).code : undefined;
  const status = typeof error === 'object' && error !== null ? (error as { status?: number }).status : undefined;
  const message = error instanceof Error ? error.message : String(error);

  switch (code) {
    case 'bad_credentials':
      return tr('邮箱或密码不对；第一次用请点右边的「注册」。');
    case 'email_taken':
      return tr('这个邮箱已经注册过了，直接登录。');
    case 'weak_password':
      return tr('密码至少 6 位。');
    case 'invalid_email':
      return tr('邮箱格式不对。');
    case 'not_signed_in':
    case 'session_expired':
    case 'unauthorized':
      return tr('登录已过期，请重新登录。');
    case 'too_many_requests':
      return tr('尝试太频繁，过几分钟再试。');
    case 'not_found':
      return tr('找不到这个队伍或这份数据。');
    case 'network':
      return tr('连不上云端，检查网络后再试。');
  }
  if (status === 401) return tr('登录已过期，请重新登录。');
  if (status === 0 || /network|fetch|abort/i.test(message)) return tr('连不上云端，检查网络后再试。');
  return tr('登录失败：{message}', { message });
}
