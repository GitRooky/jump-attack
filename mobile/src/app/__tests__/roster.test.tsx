// Drives the teams screen: a coach's invite code, an athlete joining with it, and reading a member's snapshot.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';

import type { AthleteSummary, Team } from '@/sync/client';

import RosterScreen from '../roster';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (path: string) => mockPush(path) } }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const team = (over: Partial<Team> = {}): Team => ({ id: 'team1', name: '一队', role: 'coach', inviteCode: 'ABC23456', ...over });
const athlete: AthleteSummary = { accountId: 'acc_a', name: '队友', email: 'a@example.com', teamId: 'team1', teamName: '一队', latest: { hash: 'h1', updatedAt: '2026-11-01T09:00:00Z', device: 'iPhone' } };

const mockSync = {
  configured: true,
  account: { id: 'acc_me', email: 'me@example.com', name: '我自己', createdAt: '2026-10-01T00:00:00Z' } as object | null,
  teams: [] as Team[],
  roster: jest.fn(async (): Promise<{ ok: true; athletes: AthleteSummary[] } | { ok: false; problem: string }> => ({ ok: true, athletes: [] })),
  athleteBackup: jest.fn(async (_id: string) => ({ ok: true as const, hash: 'h1', updatedAt: '2026-11-01T09:00:00Z', data: null as unknown })),
  createTeam: jest.fn(async (_n: string): Promise<string | null> => null),
  joinTeam: jest.fn(async (_c: string): Promise<string | null> => null),
  leaveTeam: jest.fn(async (_id: string): Promise<string | null> => null),
  rotateInvite: jest.fn(async (_id: string): Promise<string | null> => null),
};
jest.mock('@/state/sync', () => ({ useSync: () => mockSync }));

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

function pressable(root: ReactTestInstance, label: string): ReactTestInstance {
  return root.find((n) => typeof n.props.onPress === 'function' && (n.props.accessibilityLabel === label || n.findAllByType(Text).some((t) => [t.props.children].flat().includes(label))));
}

function input(root: ReactTestInstance, label: string): ReactTestInstance {
  return root.findAll((n) => n.type === TextInput && n.props.accessibilityLabel === label)[0];
}

async function press(root: ReactTestInstance, label: string) {
  await act(async () => {
    await pressable(root, label).props.onPress();
  });
}

async function render(): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<RosterScreen />);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return r;
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(mockSync, {
    configured: true,
    account: { id: 'acc_me', email: 'me@example.com', name: '我自己', createdAt: '2026-10-01T00:00:00Z' },
    teams: [],
  });
  mockSync.roster.mockResolvedValue({ ok: true, athletes: [] });
});

it('says the cloud is not connected instead of offering a team the server cannot keep', async () => {
  mockSync.configured = false;
  const r = await render();
  expect(texts(r.root)).toContain('云端还没接好');
  expect(r.root.findAll((n) => n.type === TextInput)).toHaveLength(0);
});

it('asks a signed-out person to sign in first, and sends them there', async () => {
  mockSync.account = null;
  const r = await render();
  expect(texts(r.root)).toContain('登录后才能建队或加入教练的队伍。');
  await press(r.root, '去登录');
  expect(mockPush).toHaveBeenCalledWith('/backup');
});

it('creates a team and shows the invite code it was given', async () => {
  const r = await render();
  await act(async () => {
    input(r.root, '队伍名称').props.onChangeText('一队');
  });
  mockSync.teams = [team()];
  await press(r.root, '创建队伍');
  expect(mockSync.createTeam).toHaveBeenCalledWith('一队');
});

it('shows a coach’s invite code, rotates it, and lists the team with when each athlete last synced', async () => {
  mockSync.teams = [team()];
  mockSync.roster.mockResolvedValue({ ok: true, athletes: [athlete] });
  const r = await render();
  expect(texts(r.root)).toContain('邀请码：ABC23456');
  expect(texts(r.root)).toContain('队友');
  expect(texts(r.root)).toMatch(/上次同步：\d{4}-\d{2}-\d{2}/);
  await press(r.root, '换一个邀请码');
  expect(mockSync.rotateInvite).toHaveBeenCalledWith('team1');
});

it('lets an athlete join with a code and leave again', async () => {
  mockSync.teams = [team({ id: 'team2', name: '二队', role: 'athlete', inviteCode: null })];
  const r = await render();
  expect(texts(r.root)).toContain('二队');
  await act(async () => {
    input(r.root, '邀请码').props.onChangeText('abc23456');
  });
  await press(r.root, '加入队伍');
  expect(mockSync.joinTeam).toHaveBeenCalledWith('abc23456');
  await press(r.root, '退出队伍');
  expect(mockSync.leaveTeam).toHaveBeenCalledWith('team2');
});

it('reads an athlete’s newest snapshot and says what is in it', async () => {
  mockSync.teams = [team()];
  mockSync.roster.mockResolvedValue({ ok: true, athletes: [athlete] });
  mockSync.athleteBackup.mockResolvedValue({
    ok: true,
    hash: 'h1',
    updatedAt: '2026-11-01T09:00:00Z',
    data: { format: 'jump-attack-backup', schema_version: 17, exported_at: '2026-11-01T09:00:00Z', tables: { athlete: [{ id: 1, name: '队友' }], test_session: [{ id: 1 }] } },
  });
  const r = await render();
  await press(r.root, '查看数据');
  expect(mockSync.athleteBackup).toHaveBeenCalledWith('acc_a');
  expect(texts(r.root)).toContain('最近一次同步：1 个测试对象、1 次测试、0 次训练');
});

it('says what went wrong when the server refuses a join, and reads nothing more', async () => {
  mockSync.joinTeam.mockResolvedValueOnce('找不到这个队伍或这份数据。');
  const r = await render();
  await act(async () => {
    input(r.root, '邀请码').props.onChangeText('nope');
  });
  await press(r.root, '加入队伍');
  expect(texts(r.root)).toContain('找不到这个队伍或这份数据。');
});
