// 负重 / 自重 on the workout screen: a jump is bodyweight until the athlete says it takes a weight; the kg typed in
// then is logged, written on the item's line and drawn in 动作负荷 (exercise load) beside the library's own lifts.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';

import { Chip } from '@/components/ui';
import { TrendChart } from '@/components/TrendChart';
import { migrate } from '@/db/migrations';
import { getAthlete, type Athlete } from '@/db/repo';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { getWorkout, listSets, startPlan, startWorkout } from '@/db/training';
import { toISODate } from '@/domain/dates';

import ExerciseLoad from '../exerciseLoad';
import WorkoutScreen from '../workout/[date]';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};
const mockAthlete: { current: Athlete | null } = { current: null };

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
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
  now: new Date(2026, 9, 19, 10), // Monday: session A, whose first item is 深蹲跳, a bodyweight jump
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
const loadChip = (root: ReactTestInstance, label: string) => root.findAllByType(Chip).find((c) => c.props.accessibilityLabel === label)!;
/** The kg boxes on screen, in the order the items are drawn. */
const kgBoxes = (root: ReactTestInstance) => root.findAll((n) => n.type === TextInput && n.props.accessibilityLabel === 'kg');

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
        // already unmounted
      }
    });
  }
});

let planId = 0;
let workoutId = 0;

beforeAll(async () => {
  await migrate(mockDb);
  mockAthlete.current = await getAthlete(mockDb, 1);
  planId = await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: today, weekdays: [1, 3, 5] });
  const w = await startWorkout(mockDb, { planId, date: today, sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
  workoutId = w.id;
  mockParams = { date: today };
});

it('gives a jump a weight once 负重 is picked, and 动作负荷 draws it', async () => {
  const r = await render(<WorkoutScreen />);
  const before = kgBoxes(r.root).length;
  // A bodyweight jump starts at 自重 with no kg box of its own; a strength lift takes a bar and has no switch.
  expect(loadChip(r.root, '深蹲跳 自重').props.selected).toBe(true);
  expect(r.root.findAllByType(Chip).filter((c) => c.props.accessibilityLabel === '杠铃后蹲 负重')).toHaveLength(0);

  await act(async () => loadChip(r.root, '深蹲跳 负重').props.onPress());
  expect(loadChip(r.root, '深蹲跳 负重').props.selected).toBe(true);
  // Its three sets gained a kg box each, and they come first: 深蹲跳 is the session's first item.
  expect(kgBoxes(r.root).length).toBe(before + 3);
  await act(async () => kgBoxes(r.root)[0].props.onChangeText('20'));
  await act(async () => byLabel(r.root, '深蹲跳 第 1 组').props.onPress());
  await act(async () => {});

  const sets = await listSets(mockDb, workoutId);
  expect(sets.find((s) => s.exercise_code === 'squat_jump' && s.set_no === 1)?.load_kg).toBe(20);
  // The item's line carries the weight now, the way a lift's does.
  expect(texts(r.root)).toContain('3 × 5 · 20 kg');
  await act(async () => r.unmount());

  // 动作负荷 reads the same set: the day's weight, then reps and sets.
  const load = await render(<ExerciseLoad />);
  expect(texts(load.root)).toContain('深蹲跳');
  expect(texts(load.root)).toContain('最重 20.0 kg');
  const charts = load.root.findAllByType(TrendChart);
  expect(charts[0].props.points.map((p: { value: number }) => p.value)).toEqual([20]);
  expect(charts).toHaveLength(3);
  await act(async () => load.unmount());
});

it('keeps the weight the sets already carry after a reload, without picking it again', async () => {
  const r = await render(<WorkoutScreen />);
  expect(loadChip(r.root, '深蹲跳 负重').props.selected).toBe(true);
  expect((await getWorkout(mockDb, planId, today))?.id).toBe(workoutId);
  await act(async () => r.unmount());
});
