// Picking 高度 / 距离 for an item on the workout screen: neither by default, typed in cm or inches (stored as cm), and
// read back on the item's own line.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';

import { migrate } from '@/db/migrations';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { listSets, startPlan, startWorkout } from '@/db/training';
import { toISODate } from '@/domain/dates';

import WorkoutScreen from '../workout/[date]';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
const mockAthlete = { current: { id: 1, name: '我自己' } };
jest.mock('@/state/athlete', () => ({ useAthlete: () => mockAthlete }));
jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(),
  notificationAsync: jest.fn(),
  impactAsync: jest.fn(),
  NotificationFeedbackType: { Success: 'success' },
  ImpactFeedbackStyle: { Heavy: 'heavy' },
}));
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
  };
});

jest.useFakeTimers({
  now: new Date(2026, 9, 19, 10), // Monday: session A, whose first item is 深蹲跳
  doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
});
const today = toISODate(new Date());

const mounted: ReactTestRenderer[] = [];

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

const byLabel = (root: ReactTestInstance, label: string) => root.find((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label);
const chip = (root: ReactTestInstance, label: string) =>
  root.findAll((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().join('') === label));
const measureInput = (root: ReactTestInstance, label: string) => root.findAll((n) => n.type === TextInput && n.props.accessibilityLabel === label);

async function render(): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<WorkoutScreen />);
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
        // already unmounted
      }
    });
  }
});

let workoutId = 0;

beforeAll(async () => {
  await migrate(mockDb);
  await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: today, weekdays: [1, 3, 5] });
  const plan = await mockDb.getFirstAsync<{ id: number }>('SELECT id FROM plan');
  const w = await startWorkout(mockDb, { planId: plan!.id, date: today, sessionCode: 'A', readiness: 'unknown', cmjDrop: null, adjustments: [] });
  workoutId = w.id;
  mockParams = { date: today };
});

it('keeps an item at neither until one is picked, then takes a height in cm or inches', async () => {
  const r = await render();
  // Nothing asked for: no height box on any set row, and the dose line still reads bodyweight only.
  expect(measureInput(r.root, '高度')).toHaveLength(0);
  expect(texts(r.root)).toContain('3 × 5 · 自重');

  // 深蹲跳, the session's first item, is measured over a height.
  await act(async () => chip(r.root, '高度')[0].props.onPress());
  expect(measureInput(r.root, '高度')).not.toHaveLength(0);

  const box = measureInput(r.root, '高度')[0];
  await act(async () => box.props.onChangeText('60'));
  await act(async () => byLabel(r.root, '深蹲跳 第 1 组').props.onPress());
  await act(async () => {});
  // 60 cm kept as cm.
  expect((await listSets(mockDb, workoutId)).find((s) => s.exercise_code === 'squat_jump' && s.set_no === 1)?.height_cm).toBe(60);
  expect(texts(r.root)).toContain('高度 60 cm');

  // Inches instead: what was typed converts to the same height (60 cm → 23.6 in), and 30 in is stored as 76.2 cm.
  await act(async () => chip(r.root, '英寸')[0].props.onPress());
  expect(measureInput(r.root, '高度')[0].props.value).toBe('23.6');
  // Each set has its own box (reps, kg, RPE … and the height), so set 2's value is typed into set 2's.
  await act(async () => measureInput(r.root, '高度')[1].props.onChangeText('30'));
  await act(async () => byLabel(r.root, '深蹲跳 第 2 组').props.onPress());
  await act(async () => {});
  expect((await listSets(mockDb, workoutId)).find((s) => s.exercise_code === 'squat_jump' && s.set_no === 2)?.height_cm).toBe(76.2);
  // The item's line carries the day's best, always in cm.
  expect(texts(r.root)).toContain('高度 76.2 cm');
});

it('clears the measure when the item goes back to 不涉及', async () => {
  const r = await render();
  // Read back from the sets already logged: the pick survives a reload.
  expect(measureInput(r.root, '高度')).not.toHaveLength(0);
  await act(async () => chip(r.root, '不涉及')[0].props.onPress());
  expect(measureInput(r.root, '高度')).toHaveLength(0);
  // A set logged now carries no height at all.
  await act(async () => byLabel(r.root, '深蹲跳 第 3 组').props.onPress());
  await act(async () => {});
  expect((await listSets(mockDb, workoutId)).find((s) => s.exercise_code === 'squat_jump' && s.set_no === 3)?.height_cm).toBeNull();
});
