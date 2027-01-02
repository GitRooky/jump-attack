// Picking a session's exercises by hand against an in-memory database: the library lists them alphabetically, the
// athlete's sets and reps are kept, the group letters run A1, A2 …, and the workout then trains what was picked.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

import { Chip } from '@/components/ui';
import { migrate } from '@/db/migrations';
import { getWorkout, startPlan, startWorkout } from '@/db/training';
import { openMemoryDb } from '@/db/testing/memoryDb';

import WorkoutItems from '../workout/items';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('@/state/athlete', () => ({ useAthlete: () => ({ current: { id: 1, name: '我自己' } }) }));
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
  };
});

jest.useFakeTimers({
  now: new Date(2026, 9, 19, 10), // Monday
  doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
});
const today = '2026-10-19';

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

const byLabel = (root: ReactTestInstance, label: string) => root.find((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label);

/** The chip that says whether an item takes a weight, and a tap on it. */
const loadChip = (root: ReactTestInstance, label: string) => root.findAllByType(Chip).find((c) => c.props.accessibilityLabel === label)!;

/** Drags a row by its handle: the row is ROW_H high, so a drag of that many pixels is one place up or down. */
const ROW_H = 60;
async function drag(root: ReactTestInstance, label: string, dy: number) {
  const handle = root.find((n) => n.props.accessibilityLabel === label && typeof n.props.onResponderGrant === 'function');
  let row: ReactTestInstance | null = handle.parent;
  while (row && typeof row.props.onLayout !== 'function') row = row.parent;
  await act(async () => row!.props.onLayout({ nativeEvent: { layout: { height: ROW_H } } }));
  await act(async () => handle.props.onResponderGrant({ nativeEvent: { pageY: 200 } }));
  await act(async () => handle.props.onResponderMove({ nativeEvent: { pageY: 200 + dy } }));
  await act(async () => handle.props.onResponderRelease({ nativeEvent: { pageY: 200 + dy } }));
  await act(async () => {});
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
  while (mounted.length) {
    const r = mounted.pop()!;
    act(() => {
      try {
        r.unmount();
      } catch {
        // already gone
      }
    });
  }
});

beforeAll(async () => {
  await migrate(mockDb);
  await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: today, weekdays: [1, 3, 5] });
  const plan = await mockDb.getFirstAsync<{ id: number }>('SELECT id FROM plan');
  await startWorkout(mockDb, { planId: plan!.id, date: today, sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
  mockParams = { date: today };
});

it('lists the library alphabetically and saves the exercises the athlete picks', async () => {
  const r = await render(<WorkoutItems />);
  // The plan's own session is the starting point.
  expect(texts(r.root)).toContain('杠铃后蹲');
  // Every row says whether it takes a weight: 杠铃后蹲 is a lift (负重, nothing to switch); 深蹲跳 is bodyweight.
  expect(loadChip(r.root, '杠铃后蹲 负重').props.selected).toBe(true);
  expect(loadChip(r.root, '杠铃后蹲 负重').props.onPress).toBeUndefined();
  expect(loadChip(r.root, '深蹲跳 负重').props.selected).toBe(false);
  // And so does the library list below it.
  expect(texts(byLabel(r.root, '加入 肩上推举'))).toContain('力量 · 负重 · 3 × 5');

  // Adds from the library (one 冲刺 for every sprint, its distance set right there), then takes the plan's squat out
  // and sets its own numbers.
  await act(async () => byLabel(r.root, '加入 冲刺').props.onPress());
  await act(async () => byLabel(r.root, '去掉 杠铃后蹲').props.onPress());
  await act(async () => r.root.findAll((n) => n.props.accessibilityLabel === '冲刺 组数' && typeof n.props.onChangeText === 'function')[0].props.onChangeText('5'));
  await act(async () => r.root.findAll((n) => n.props.accessibilityLabel === '冲刺 次数' && typeof n.props.onChangeText === 'function')[0].props.onChangeText('2'));
  // 20 m until the athlete says otherwise; 30 m here.
  const distance = r.root.findAll((n) => n.props.accessibilityLabel === '冲刺 的距离（m）' && typeof n.props.onChangeText === 'function')[0];
  expect(distance.props.value).toBe('20');
  await act(async () => distance.props.onChangeText('30'));
  await act(async () => r.root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => t.props.children === '保存训练项')).props.onPress());
  await act(async () => {});

  const plan = await mockDb.getFirstAsync<{ id: number }>('SELECT id FROM plan');
  const workout = await getWorkout(mockDb, plan!.id, today);
  const picked = workout!.items!;
  expect(picked.some((p) => p.code === 'back_squat')).toBe(false);
  expect(picked.find((p) => p.code === 'sprint')).toMatchObject({ sets: 5, reps: 2, kind: 'transfer', distanceM: 30 });
  // Every item carries its group letter, so the list reads A1, A2, B1 …
  expect(picked.map((p) => p.group)).toEqual(picked.map((_, i) => String.fromCharCode(65 + i)));
  expect(mockRouter.back).toHaveBeenCalled();
});

it('adds an exercise of the athlete’s own, and switches any item between bodyweight and loaded', async () => {
  // Its own day, so what the test above saved is not in it: Wednesday is session B of the plan.
  const plan = await mockDb.getFirstAsync<{ id: number }>('SELECT id FROM plan');
  const day = '2026-10-21';
  await startWorkout(mockDb, { planId: plan!.id, date: day, sessionCode: 'B', readiness: 'ready', cmjDrop: null, adjustments: [] });
  mockParams = { date: day };
  const r = await render(<WorkoutItems />);

  // 自己加一个动作: a name the library does not have, with the weight and the height it starts at, typed in one go.
  const name = r.root.find((n) => n.props.accessibilityLabel === '自定义动作名' && typeof n.props.onChangeText === 'function');
  const box = (label: string) => r.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onChangeText === 'function')[0];
  await act(async () => name.props.onChangeText('地雷杆侧向弓步'));
  await act(async () => byLabel(r.root, '新动作负重').props.onPress());
  await act(async () => box('新动作起始重量（kg）').props.onChangeText('20'));
  await act(async () => byLabel(r.root, '新动作高度').props.onPress());
  await act(async () => box('新动作高度（cm）').props.onChangeText('76.2'));
  await act(async () => byLabel(r.root, '加入自定义动作').props.onPress());
  expect(texts(r.root)).toContain('地雷杆侧向弓步');
  // What it starts at is on its row: the height in the caption, the weight in a kg box ready to be changed.
  expect(texts(r.root)).toContain('高度 76.2 cm');
  const kg = r.root.findAll((n) => n.props.accessibilityLabel === '地雷杆侧向弓步 的起始重量（kg）' && typeof n.props.onChangeText === 'function')[0];
  expect(kg.props.value).toBe('20');
  // It lands in the session with the load on, and its own switch says so.
  expect(loadChip(r.root, '地雷杆侧向弓步 负重').props.selected).toBe(true);

  // Pogo 跳 is bodyweight in the library; switched on, it takes a weight — and a kg box to write it in right there.
  expect(loadChip(r.root, 'Pogo 跳 负重').props.selected).toBe(false);
  const pogoKg = () => r.root.findAll((n) => n.props.accessibilityLabel === 'Pogo 跳 的起始重量（kg）' && typeof n.props.onChangeText === 'function')[0];
  expect(pogoKg()).toBeUndefined();
  await act(async () => loadChip(r.root, 'Pogo 跳 负重').props.onPress());
  expect(loadChip(r.root, 'Pogo 跳 负重').props.selected).toBe(true);
  expect(pogoKg().props.value).toBe('');
  await act(async () => pogoKg().props.onChangeText('12.5'));
  expect(pogoKg().props.value).toBe('12.5');

  await act(async () =>
    r.root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => t.props.children === '保存训练项')).props.onPress(),
  );
  await act(async () => {});

  const picked = (await getWorkout(mockDb, plan!.id, day))!.items!;
  expect(picked.find((p) => p.code === '地雷杆侧向弓步')).toMatchObject({
    name: '地雷杆侧向弓步',
    kind: 'accessory',
    sets: 3,
    reps: 8,
    loaded: true,
    loadKg: 20,
    heightCm: 76.2,
  });
  expect(picked.find((p) => p.code === 'pogo')).toMatchObject({ loaded: true, loadKg: 12.5 });
  expect(picked.map((p) => p.group)).toEqual(picked.map((_, i) => String.fromCharCode(65 + i)));
  mockParams = { date: today };
});

it('drags an exercise up the list, and the letters follow the new order', async () => {
  // Friday is session C of the plan: 六角杠铃跳, 保加利亚分腿蹲, 助跑摸高, 北欧腿弯举.
  const plan = await mockDb.getFirstAsync<{ id: number }>('SELECT id FROM plan');
  const day = '2026-10-23';
  await startWorkout(mockDb, { planId: plan!.id, date: day, sessionCode: 'C', readiness: 'ready', cmjDrop: null, adjustments: [] });
  mockParams = { date: day };
  const r = await render(<WorkoutItems />);
  // 保加利亚分腿蹲 is the second row: dragging it one row height up puts it first.
  await drag(r.root, '拖动 保加利亚分腿蹲 调整顺序', -ROW_H);
  await act(async () =>
    r.root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => t.props.children === '保存训练项')).props.onPress(),
  );
  await act(async () => {});

  const picked = (await getWorkout(mockDb, plan!.id, day))!.items!;
  expect(picked.slice(0, 2).map((p) => [p.code, p.group])).toEqual([
    ['split_squat', 'A'],
    ['trap_bar_jump', 'B'],
  ]);
  mockParams = { date: today };
});

