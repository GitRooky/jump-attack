// The 测试 page: every test module in one place, then every item of the body-test sheet as a row of its own — tap one
// to log a reading and read its curve — plus a way to add an item the sheet does not have.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

import { addCustomMetric, saveBodyTestDay } from '@/db/bodyTest';
import { migrate } from '@/db/migrations';
import { getAthlete, type Athlete } from '@/db/repo';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { shortDate } from '@/domain/dates';

import Tests from '../tests/index';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn() };
const mockAthlete: { current: Athlete | null } = { current: null };

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('@/state/athlete', () => ({ useAthlete: () => mockAthlete }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    get router() {
      return mockRouter;
    },
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
    Link: ({ children }: { children: unknown }) => children,
  };
});

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

const shown = (root: ReactTestInstance, name: string) => root.findAll((n) => n.props.accessibilityLabel === name).length > 0;
const row = (root: ReactTestInstance, name: string) =>
  root.find((n) => n.props.accessibilityLabel === name && typeof n.props.onPress === 'function');

async function render(): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<Tests />);
  });
  await act(async () => {});
  return r;
}

beforeAll(async () => {
  await migrate(mockDb);
  mockAthlete.current = await getAthlete(mockDb, 1);
  // One reading on file: the sheet's IMTP peak force; and a metric of the athlete's own with nothing recorded yet.
  await saveBodyTestDay(mockDb, 1, '2027-01-01', { bt_imtp_peak_force: 3332 });
  await addCustomMetric(mockDb, 1, { name: '深蹲跳峰值功率', unit: 'W', decimals: 1, lowerIsBetter: false });
});

beforeEach(() => {
  mockRouter.push.mockClear();
});

it('lists every test module with the body-test sheet’s items, and no training module', async () => {
  const r = await render();
  for (const name of ['跳跃测试', '速度训练', 'VBT 训练', '恢复', '体测数据记录']) expect(shown(r.root, name)).toBe(true);
  // The sheet's presets — and the metric the athlete added — are rows of their own.
  for (const name of ['连续直腿跳 RSI', 'IMTP 峰值力', 'IMTP 200 ms 力', 'DSI', 'Keiser 深蹲峰值功率', '深蹲跳峰值功率']) {
    expect(shown(r.root, name)).toBe(true);
  }
  // 灵活度 and 体能耐力 add little to the jump itself: they sit at the bottom, under 辅助.
  expect(texts(r.root)).toContain('辅助');
  expect(shown(r.root, '灵活度')).toBe(true);
  expect(shown(r.root, '体能耐力')).toBe(true);
  // The training side stays out of this page.
  expect(shown(r.root, '动作负荷')).toBe(false);
  await act(async () => r.unmount());
});

it('shows the newest reading on the item that has one, and opens its curve on a tap', async () => {
  const r = await render();
  expect(texts(r.root)).toContain('3332');
  expect(texts(r.root)).toContain(`1 次记录 · 最近 ${shortDate('2027-01-01')}`);
  // The athlete's own metric has no reading yet: the row says so instead of a number.
  expect(texts(r.root)).toContain('还没有记录，点进去记一次');

  await act(async () => row(r.root, 'IMTP 峰值力').props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/history/[metric]', params: { metric: 'bt_imtp_peak_force' } });
  mockRouter.push.mockClear();
  await act(async () => row(r.root, '深蹲跳峰值功率').props.onPress());
  expect(mockRouter.push.mock.calls[0][0].pathname).toBe('/history/[metric]');
  expect(mockRouter.push.mock.calls[0][0].params.metric).toMatch(/^custom:/);
  await act(async () => r.unmount());
});

it('opens the place to add an item the sheet does not have', async () => {
  const r = await render();
  await act(async () => row(r.root, '加一个体测项目').props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith('/bodytest/new');
  await act(async () => r.unmount());
});
