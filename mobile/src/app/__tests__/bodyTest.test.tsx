// Drives the 体测数据记录 screen and its 曲线 screen against an in-memory database: type numbers, save, add a metric,
// pick metrics and draw them.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text, TextInput, type AlertButton } from 'react-native';

import { MultiLineChart } from '@/components/MultiLineChart';
import { listBodyTestRows, listCustomMetrics, saveBodyTestDay } from '@/db/bodyTest';
import { migrate } from '@/db/migrations';
import { getAthlete, type Athlete } from '@/db/repo';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { addDays, type ISODate } from '@/domain/dates';
import { todayISO } from '@/state/training';

import BodyTest from '../bodytest/index';
import BodyTestCurves from '../bodytest/curves';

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
  await type(r.root, '全蹲 1RM', '145');
  await type(r.root, 'CMJ 无摆臂跳高', '50,5');
  await press(r.root, '保存今天的数字');

  expect(await listBodyTestRows(mockDb, 1)).toEqual([
    { date: today, metric: 'cmj_free', value: 50.5 },
    { date: today, metric: 'squat_1rm', value: 145 },
  ]);
  // The card under the form lists what was just saved.
  expect(texts(r.root)).toContain('全蹲 1RM 145.0 kg · CMJ 无摆臂跳高 50.5 cm');

  await type(r.root, 'CMJ 无摆臂跳高', '');
  await press(r.root, '保存今天的数字');
  expect(await listBodyTestRows(mockDb, 1)).toEqual([{ date: today, metric: 'squat_1rm', value: 145 }]);
});

it('keeps what was typed with the day it was typed for', async () => {
  const r = await render(<BodyTest />);
  await type(r.root, '全蹲 1RM', '150');
  // Yesterday is read from file: the unsaved 150 doesn't leak onto it.
  await act(async () => r.root.find((n) => n.props.accessibilityLabel === '前一天' && typeof n.props.onPress === 'function').props.onPress());
  expect(field(r.root, '全蹲 1RM').props.value).toBe('');
  // Back on the day it was typed for, the unsaved value is still there.
  await act(async () => r.root.find((n) => n.props.accessibilityLabel === '后一天' && typeof n.props.onPress === 'function').props.onPress());
  expect(field(r.root, '全蹲 1RM').props.value).toBe('150');
});

it('refuses a number no body test could be, and keeps the value on file until it is fixed', async () => {
  const r = await render(<BodyTest />);
  await type(r.root, 'DJ 触地时间', '0');
  await press(r.root, '保存今天的数字');
  expect(texts(r.root)).toContain('DJ 触地时间要在 0–10000 ms 之间，检查一下输入');
  expect(await listBodyTestRows(mockDb, 1)).toEqual([{ date: today, metric: 'squat_1rm', value: 145 }]);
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

  await type(r.root, '指标名字', '全蹲 1RM');
  await press(r.root, '添加指标');
  expect(texts(r.root)).toContain('已经有叫「全蹲 1RM」的指标了');

  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons?: AlertButton[]) => {
    buttons?.find((b) => b.style === 'destructive')?.onPress?.();
  });
  await act(async () => r.root.find((n) => n.props.accessibilityLabel === '删掉 深蹲跳峰值功率' && typeof n.props.onPress === 'function').props.onPress());
  await act(async () => {});
  alert.mockRestore();
  expect(await listCustomMetrics(mockDb, 1)).toEqual([]);
  expect(await listBodyTestRows(mockDb, 1)).toEqual([{ date: today, metric: 'squat_1rm', value: 145 }]);
});

it('opens the curve screen from the log', async () => {
  const r = await render(<BodyTest />);
  await press(r.root, '画曲线');
  expect(mockRouter.push).toHaveBeenCalledWith('/bodytest/curves');
});

describe('the curve screen', () => {
  beforeAll(async () => {
    await saveBodyTestDay(mockDb, 1, addDays(today, -60), { squat_1rm: 140, cmj_free: 50.5 });
    await saveBodyTestDay(mockDb, 1, addDays(today, -30), { squat_1rm: 142.5, cmj_free: 52 });
    await saveBodyTestDay(mockDb, 1, today, { squat_1rm: 145, cmj_free: 55 });
  });

  it('draws the picked metrics in different styles, and keeps their own numbers beside the chart', async () => {
    const r = await render(<BodyTestCurves />);
    await press(r.root, '全蹲 1RM');
    await press(r.root, 'CMJ 无摆臂跳高');
    await press(r.root, '绘制曲线');
    const chart = r.root.findByType(MultiLineChart);
    // Two units on one picture: each line is the percentage of its own first value.
    expect(chart.props.mode).toBe('percent');
    expect(chart.props.series.map((s: { label: string }) => s.label)).toEqual(['全蹲 1RM', 'CMJ 无摆臂跳高']);
    expect(chart.props.series[0].style).not.toEqual(chart.props.series[1].style);
    const t = texts(r.root);
    expect(t).toContain('3 次 · 最新 145.0 kg');
    expect(t).toContain('3 次 · 最新 55.0 cm');
    expect(t).toContain('140.0 kg → 145.0 kg');
    expect(t).toContain('+5.0');
    await act(async () => r.unmount());
  });

  it('leaves metrics of one unit on their own scale, and redraws only when the button is pressed again', async () => {
    const r = await render(<BodyTestCurves />);
    await press(r.root, '全蹲 1RM');
    await press(r.root, '绘制曲线');
    expect(r.root.findByType(MultiLineChart).props.mode).toBe('value');
    expect(r.root.findByType(MultiLineChart).props.series).toHaveLength(1);
    // Ticking another metric afterwards doesn't change the picture until 绘制曲线 is pressed again.
    await press(r.root, 'CMJ 无摆臂跳高');
    expect(r.root.findByType(MultiLineChart).props.series).toHaveLength(1);
    await press(r.root, '绘制曲线');
    expect(r.root.findByType(MultiLineChart).props.series).toHaveLength(2);
    await act(async () => r.unmount());
  });

  it('says so when the picked metrics have nothing in the stretch of days', async () => {
    const r = await render(<BodyTestCurves />);
    await press(r.root, '最近 30 天');
    await press(r.root, 'Keiser 深蹲峰值功率');
    await press(r.root, '绘制曲线');
    expect(texts(r.root)).toContain('这段区间里，选中的指标没有记录。');
    await act(async () => r.unmount());
  });
});

