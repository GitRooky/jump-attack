// From the tests page into one body-test item: a reading typed in on its curve page, and an item of one's own added
// from the sheet's list — the same `body_test` rows the day-by-day form writes.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';

import { listBodyTestRows, listCustomMetrics } from '@/db/bodyTest';
import { migrate } from '@/db/migrations';
import { getAthlete, type Athlete } from '@/db/repo';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { todayISO } from '@/state/training';

import { BodyTestMetricHistory } from '@/components/bodyTestHistory';
import BodyTestNew from '../bodytest/new';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn() };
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
    Link: ({ children }: { children: unknown }) => children,
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
  };
});

const today = todayISO();

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

const field = (root: ReactTestInstance, label: string) => root.findAll((n) => n.type === TextInput && n.props.accessibilityLabel === label)[0];
const pressable = (root: ReactTestInstance, label: string) =>
  root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().join('') === label));

async function render(el: React.ReactElement): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  await act(async () => {});
  return r;
}

beforeAll(async () => {
  await migrate(mockDb);
  mockAthlete.current = await getAthlete(mockDb, 1);
});

beforeEach(() => {
  mockRouter.push.mockClear();
  mockRouter.back.mockClear();
});

it('logs one reading from the item’s curve page, and draws it straight away', async () => {
  const r = await render(<BodyTestMetricHistory code="bt_imtp_peak_force" />);
  // Nothing on file yet: the curve page says so and asks for the reading.
  expect(texts(r.root)).toContain('这段区间里没有记录');
  await act(async () => pressable(r.root, '＋ 记一次').props.onPress());

  await act(async () => field(r.root, 'IMTP 峰值力 的数值').props.onChangeText('3332'));
  await act(async () => pressable(r.root, '保存').props.onPress());
  await act(async () => {});

  // The same row the day-by-day form writes: the metric, today, the number.
  expect(await listBodyTestRows(mockDb, 1)).toEqual([{ date: today, metric: 'bt_imtp_peak_force', value: 3332 }]);
  expect(texts(r.root)).toContain('1 次记录');
  expect(texts(r.root)).toContain('3332');
  await act(async () => r.unmount());
});

it('refuses a number no body test could be, and keeps the box open', async () => {
  const r = await render(<BodyTestMetricHistory code="bt_imtp_peak_force" />);
  await act(async () => pressable(r.root, '＋ 记一次').props.onPress());
  await act(async () => field(r.root, 'IMTP 峰值力 的数值').props.onChangeText('99999'));
  await act(async () => pressable(r.root, '保存').props.onPress());
  expect(await listBodyTestRows(mockDb, 1)).toHaveLength(1);
  expect(texts(r.root)).toContain('要在 0–');
  // Still open, with what was typed in it.
  expect(field(r.root, 'IMTP 峰值力 的数值').props.value).toBe('99999');
  await act(async () => r.unmount());
});

it('adds an item the sheet does not have, and says why not when the name is taken', async () => {
  const r = await render(<BodyTestNew />);
  await act(async () => field(r.root, '指标名字').props.onChangeText('深蹲跳峰值功率'));
  await act(async () => field(r.root, '单位').props.onChangeText('W'));
  await act(async () => pressable(r.root, '添加项目').props.onPress());
  await act(async () => {});

  expect((await listCustomMetrics(mockDb, 1)).map((m) => [m.name, m.unit, m.decimals, m.lowerIsBetter])).toEqual([['深蹲跳峰值功率', 'W', 1, false]]);
  expect(mockRouter.back).toHaveBeenCalled();
  await act(async () => r.unmount());

  // The same name again: refused, with the reason, and nothing added twice.
  const again = await render(<BodyTestNew />);
  await act(async () => field(again.root, '指标名字').props.onChangeText('深蹲跳峰值功率'));
  await act(async () => pressable(again.root, '添加项目').props.onPress());
  expect(texts(again.root)).toContain('已经有叫「深蹲跳峰值功率」的指标了');
  expect(await listCustomMetrics(mockDb, 1)).toHaveLength(1);
  await act(async () => again.unmount());
});
