// Drives the 体测数据记录 screen against an in-memory database: type numbers, save, clear, add a metric of one's own.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text, TextInput, type AlertButton } from 'react-native';

import { listBodyTestRows, listCustomMetrics } from '@/db/bodyTest';
import { migrate } from '@/db/migrations';
import { getAthlete, type Athlete } from '@/db/repo';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { addDays, shortDate, type ISODate } from '@/domain/dates';
import { todayISO } from '@/state/training';

import BodyTest from '../bodytest/index';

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
  };
});

const today: ISODate = todayISO();

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

const field = (root: ReactTestInstance, label: string) => root.findAll((n) => n.type === TextInput && n.props.accessibilityLabel === label)[0];

const pressable = (root: ReactTestInstance, label: string) =>
  root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().join('') === label));

async function type(root: ReactTestInstance, label: string, value: string) {
  await act(async () => field(root, label).props.onChangeText(value));
}

async function press(root: ReactTestInstance, label: string) {
  await act(async () => pressable(root, label).props.onPress());
}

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
});

it('saves a day’s numbers, replaces them, and clears one by emptying it', async () => {
  const r = await render(<BodyTest />);
  await type(r.root, '卧推 1RM', '145');
  await type(r.root, '连续直腿跳 RSI', '1,43');
  await press(r.root, '保存今天的数字');

  expect(await listBodyTestRows(mockDb, 1)).toEqual([
    { date: today, metric: 'bt_bench_1rm', value: 145 },
    { date: today, metric: 'bt_ht_rsi', value: 1.43 },
  ]);
  // The card under the form lists what was just saved.
  expect(texts(r.root)).toContain('卧推 1RM 145.0 kg · 连续直腿跳 RSI 1.43 m/s');

  await type(r.root, '连续直腿跳 RSI', '');
  await press(r.root, '保存今天的数字');
  expect(await listBodyTestRows(mockDb, 1)).toEqual([{ date: today, metric: 'bt_bench_1rm', value: 145 }]);
});

it('keeps what was typed with the day it was typed for', async () => {
  const r = await render(<BodyTest />);
  await type(r.root, '卧推 1RM', '150');
  // Yesterday is read from file: the unsaved 150 doesn't leak onto it.
  await act(async () => r.root.find((n) => n.props.accessibilityLabel === '前一天' && typeof n.props.onPress === 'function').props.onPress());
  expect(field(r.root, '卧推 1RM').props.value).toBe('');
  // Back on the day it was typed for, the unsaved value is still there.
  await act(async () => r.root.find((n) => n.props.accessibilityLabel === '后一天' && typeof n.props.onPress === 'function').props.onPress());
  expect(field(r.root, '卧推 1RM').props.value).toBe('150');
});

it('refuses a number no body test could be, and keeps the value on file until it is fixed', async () => {
  const r = await render(<BodyTest />);
  await type(r.root, 'IMTP 峰值力', '0');
  await press(r.root, '保存今天的数字');
  expect(texts(r.root)).toContain('IMTP 峰值力要在 0–10000 N 之间，检查一下输入');
  expect(await listBodyTestRows(mockDb, 1)).toEqual([{ date: today, metric: 'bt_bench_1rm', value: 145 }]);
});

it('adds a metric of the athlete’s own, refuses a duplicate, and deletes it with its numbers', async () => {
  const r = await render(<BodyTest />);
  await type(r.root, '指标名字', '深蹲跳峰值功率');
  await type(r.root, '单位', 'W');
  await press(r.root, '添加指标');
  expect(await listCustomMetrics(mockDb, 1)).toEqual([expect.objectContaining({ name: '深蹲跳峰值功率', unit: 'W', lowerIsBetter: false })]);
  // It joins the form as a field of its own.
  await type(r.root, '深蹲跳峰值功率', '5100');
  await press(r.root, '保存今天的数字');
  expect(await listBodyTestRows(mockDb, 1)).toContainEqual({ date: today, metric: 'custom:1', value: 5100 });

  await type(r.root, '指标名字', '卧推 1RM');
  await press(r.root, '添加指标');
  expect(texts(r.root)).toContain('已经有叫「卧推 1RM」的指标了');

  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons?: AlertButton[]) => {
    buttons?.find((b) => b.style === 'destructive')?.onPress?.();
  });
  await act(async () => r.root.find((n) => n.props.accessibilityLabel === '删掉 深蹲跳峰值功率' && typeof n.props.onPress === 'function').props.onPress());
  await act(async () => {});
  alert.mockRestore();
  expect(await listCustomMetrics(mockDb, 1)).toEqual([]);
  expect(await listBodyTestRows(mockDb, 1)).toEqual([{ date: today, metric: 'bt_bench_1rm', value: 145 }]);
});

it('sends the athlete to the history tab for the curve', async () => {
  const r = await render(<BodyTest />);
  await press(r.root, '去「历史」看曲线');
  expect(mockRouter.push).toHaveBeenCalledWith('/history');
});


it('jumps to a day typed in as 年 月 日, not only back an arrow at a time', async () => {
  // Six weeks back, typed in as year, month, day.
  const past = addDays(today, -42);
  const [y, m, d] = past.split('-');
  const r = await render(<BodyTest />);
  const setBox = async (label: string, value: string) => {
    await act(async () => field(r.root, label).props.onChangeText(value));
    await act(async () => field(r.root, label).props.onBlur());
  };
  await setBox('年', y);
  await setBox('月', String(Number(m)));
  await setBox('日', String(Number(d)));
  // The screen now reads that day, and what is typed is saved on it.
  expect(texts(r.root)).toContain(shortDate(past));
  expect(field(r.root, '年').props.value).toBe(y);
  await type(r.root, '卧推 1RM', '138');
  await press(r.root, '保存今天的数字');
  expect(await listBodyTestRows(mockDb, 1)).toContainEqual({ date: past, metric: 'bt_bench_1rm', value: 138 });
  await act(async () => r.unmount());
});

