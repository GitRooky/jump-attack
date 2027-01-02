// 伤病走势: the injury log's records read as a curve — one row per body site in 历史, and its own pain curve behind it.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text } from 'react-native';

import { TrendChart } from '@/components/TrendChart';
import { InjurySiteHistory } from '@/components/injuryHistory';
import { listInjuries, saveInjury } from '@/db/injury';
import { migrate } from '@/db/migrations';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { PAIN_LIMIT } from '@/domain/injury';

import History from '../(tabs)/history';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
const mockAthlete = { current: { id: 1, name: '我自己', body_mass_kg: 74, standing_reach_cm: null, target_touch_cm: null } };
jest.mock('@/state/athlete', () => ({ useAthlete: () => mockAthlete }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), notificationAsync: jest.fn(), impactAsync: jest.fn(), NotificationFeedbackType: { Success: 'success' }, ImpactFeedbackStyle: { Heavy: 'heavy' } }));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    get router() {
      return mockRouter;
    },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
    Link: ({ children }: { children: unknown }) => children,
  };
});

jest.useFakeTimers({
  now: new Date(2026, 11, 20, 10), // Sunday 2026-12-20
  doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
});

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

const mounted: ReactTestRenderer[] = [];

async function render(el: React.ReactElement): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  await act(async () => {});
  mounted.push(r);
  return r;
}

afterEach(() => {
  jest.clearAllMocks();
  while (mounted.length) {
    const r = mounted.pop()!;
    act(() => {
      try {
        r.unmount();
      } catch {
        // Already left the screen.
      }
    });
  }
});

const byLabel = (root: ReactTestInstance, label: string) =>
  root.find((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label);
const pressText = (root: ReactTestInstance, label: string) =>
  root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().join('') === label));

beforeAll(async () => {
  await migrate(mockDb);
  // Knee twice (6 then 3), ankle once — the knee is the most recent, so its row comes first.
  await saveInjury(mockDb, 1, { date: '2026-12-10', kind: 'session', site: 'knee', pain: 6, impact: 2, onset: 'overuse' });
  await saveInjury(mockDb, 1, { date: '2026-12-12', kind: 'session', site: 'knee', pain: 3, impact: 1, onset: 'overuse' });
  await saveInjury(mockDb, 1, { date: '2026-12-11', kind: 'session', site: 'ankle', pain: 2, impact: 0, onset: 'acute' });
});

it('lists every recorded body site in 历史, and opens its own curve on a tap', async () => {
  mockParams = {};
  const r = await render(<History />);
  const t = texts(r.root);
  expect(t).toContain('伤病');
  expect(t).toContain('膝 / 髌腱');
  expect(t).toContain('踝');
  // The count of each site's records and its newest date.
  expect(t).toContain('2 次记录 · 最近 2026-12-12 周六');
  expect(t).toContain('1 次记录 · 最近 2026-12-11 周五');

  await act(async () => byLabel(r.root, '膝 / 髌腱').props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/history/[metric]', params: { metric: 'injury:knee' } });
});

it('draws one site’s pain over the days against the line that cuts the jumps', async () => {
  const r = await render(<InjurySiteHistory site="knee" />);
  const t = texts(r.root);
  expect(t).toContain('2 次记录');
  // 6 then 3 — the pain going down, the latest reading up top.
  const chart = r.root.findByType(TrendChart);
  expect(chart.props.points.map((p: { value: number }) => p.value)).toEqual([6, 3]);
  expect(chart.props.target).toEqual({ value: PAIN_LIMIT, label: '减跳线 5 分' });
  expect(t).toContain('每一次记录');
  expect(t).toContain('2026-12-12 周六 · 训练中');
  expect(t).toContain('6 分');

  // The way back to the log that feeds the curve.
  await act(async () => pressText(r.root, '去「伤病记录」记一条').props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith('/injury');
});

it('says so when a site has never been recorded', async () => {
  const r = await render(<InjurySiteHistory site="hip" />);
  expect(texts(r.root)).toContain('这个部位还没有记录');
  expect(r.root.findAllByType(TrendChart)).toHaveLength(0);
});

it('edits and deletes any record of the site from its own history list', async () => {
  // The older knee record (2026-12-10, 6 points) comes down to 2: 改 opens the box with it filled in.
  const r = await render(<InjurySiteHistory site="knee" />);
  await act(async () => byLabel(r.root, '改 膝 / 髌腱 2026-12-10 周四 这条伤病').props.onPress());
  await act(async () => byLabel(r.root, '现在最疼几分 2 分').props.onPress());
  await act(async () => pressText(r.root, '保存').props.onPress());
  await act(async () => {});
  expect((await listInjuries(mockDb, 1)).filter((e) => e.site === 'knee')).toEqual([
    { date: '2026-12-10', kind: 'session', site: 'knee', pain: 2, impact: 2, onset: 'overuse' },
    { date: '2026-12-12', kind: 'session', site: 'knee', pain: 3, impact: 1, onset: 'overuse' },
  ]);
  // The curve redraws from the same row: 2 then 3.
  expect(r.root.findByType(TrendChart).props.points.map((p: { value: number }) => p.value)).toEqual([2, 3]);
  await act(async () => r.unmount());

  // 删掉 on the newer one, confirmed: it goes from the table and from the curve.
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.find((b) => b.text === '删掉')?.onPress?.());
  const again = await render(<InjurySiteHistory site="knee" />);
  await act(async () => byLabel(again.root, '删掉 膝 / 髌腱 2026-12-12 周六 这条伤病').props.onPress());
  await act(async () => {});
  expect((await listInjuries(mockDb, 1)).filter((e) => e.site === 'knee')).toEqual([
    { date: '2026-12-10', kind: 'session', site: 'knee', pain: 2, impact: 2, onset: 'overuse' },
  ]);
  expect(again.root.findByType(TrendChart).props.points.map((p: { value: number }) => p.value)).toEqual([2]);
  await act(async () => again.unmount());
  jest.restoreAllMocks();
});
