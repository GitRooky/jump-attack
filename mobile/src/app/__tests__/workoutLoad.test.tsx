// 负重 on a custom exercise: the weight is switched on when the sequence is put together (选今天的训练项), the workout
// screen then reads it like any lift's — kg on every set, the weight on the item's line — and 动作负荷 draws it.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';

import { TrendChart } from '@/components/TrendChart';
import { migrate } from '@/db/migrations';
import { getAthlete, type Athlete } from '@/db/repo';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { listSets, logSet, setWorkoutItems, startPlan, startWorkout } from '@/db/training';
import { addDays, toISODate } from '@/domain/dates';
import { customItem, fromLibrary } from '@/domain/exercises';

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
  now: new Date(2026, 9, 19, 10), // Monday: session A of the plan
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

let workoutId = 0;

beforeAll(async () => {
  await migrate(mockDb);
  mockAthlete.current = await getAthlete(mockDb, 1);
  const planId = await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: today, weekdays: [1, 3, 5] });
  const w = await startWorkout(mockDb, { planId, date: today, sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
  workoutId = w.id;
  mockParams = { date: today };
});

it('reads a custom exercise marked 负重 like any lift, and 动作负荷 draws its weight', async () => {
  // What 选今天的训练项 saves: an exercise of the athlete's own, taking a weight, beside a bodyweight jump.
  await setWorkoutItems(mockDb, workoutId, [customItem('Keiser 小腿推', { loaded: true })!, fromLibrary('squat_jump')!]);
  const r = await render(<WorkoutScreen />);
  // The custom item's three sets carry a kg box each; 深蹲跳 stays bodyweight and gets none.
  expect(kgBoxes(r.root)).toHaveLength(3);
  await act(async () => kgBoxes(r.root)[0].props.onChangeText('40'));
  await act(async () => byLabel(r.root, 'Keiser 小腿推 第 1 组').props.onPress());
  await act(async () => {});

  const sets = await listSets(mockDb, workoutId);
  expect(sets.find((s) => s.exercise_code === 'Keiser 小腿推' && s.set_no === 1)?.load_kg).toBe(40);
  // Its line reads the weight, and it stays under the name the athlete wrote.
  expect(texts(r.root)).toContain('3 × 8 · 40 kg');
  await act(async () => r.unmount());

  // 动作负荷 reads the same set, by that name: the weight line, then reps and sets.
  const load = await render(<ExerciseLoad />);
  expect(texts(load.root)).toContain('Keiser 小腿推');
  expect(texts(load.root)).toContain('最重 40.0 kg');
  const charts = load.root.findAllByType(TrendChart);
  expect(charts[0].props.points.map((p: { value: number }) => p.value)).toEqual([40]);
  expect(charts).toHaveLength(3);
  await act(async () => load.unmount());
});

it('leaves an exercise added as bodyweight without a kg box', async () => {
  await setWorkoutItems(mockDb, workoutId, [customItem('地雷杆侧向弓步')!, fromLibrary('back_squat')!]);
  const r = await render(<WorkoutScreen />);
  // Only the squat's four sets take a weight; the custom movement added as 自重 has no kg box.
  expect(kgBoxes(r.root)).toHaveLength(4);
  expect(texts(r.root)).toContain('地雷杆侧向弓步');
  await act(async () => r.unmount());
});

it('reads the weight written on the item before any set is logged, not 自重', async () => {
  // A session set up with its weights: nothing is logged yet, so the lines read the starting weights the athlete
  // wrote (the same number the kg boxes are prefilled with); the bodyweight one stays 自重.
  await setWorkoutItems(mockDb, workoutId, [customItem('负重跳箱', { loaded: true, loadKg: 20 })!, customItem('自重跳箱')!, customItem('空杠深蹲', { loadKg: 0 })!]);
  const r = await render(<WorkoutScreen />);
  expect(texts(r.root)).toContain('3 × 8 · 20 kg');
  expect(texts(r.root)).toContain('3 × 8 · 自重');
  await act(async () => r.unmount());
});

it('offers the weight written on the item before last time’s, and the line says the same', async () => {
  // Two days ago the press was lifted at 10 kg …
  const plan = await mockDb.getFirstAsync<{ id: number }>('SELECT id FROM plan');
  const earlier = await startWorkout(mockDb, { planId: plan!.id, date: addDays(today, -2), sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
  await logSet(mockDb, earlier.id, { exercise_code: 'overhead_press', set_no: 1, reps: 5, load_kg: 10, rpe: null });
  // … and today's item carries the starting weight the athlete wrote (12.5 kg): the box offers 12.5, not 10, and the
  // item's line reads the same number — same source, same display.
  await setWorkoutItems(mockDb, workoutId, [{ ...fromLibrary('overhead_press')!, loadKg: 12.5 }]);
  const r = await render(<WorkoutScreen />);
  expect(kgBoxes(r.root)[0].props.placeholder).toBe('12.5');
  expect(texts(r.root)).toContain('12.5 kg');

  // Ticking the set as it stands logs the athlete's own weight, and the line keeps reading it.
  await act(async () => byLabel(r.root, '肩上推举 第 1 组').props.onPress());
  await act(async () => {});
  const sets = await listSets(mockDb, workoutId);
  expect(sets.find((s) => s.exercise_code === 'overhead_press' && s.set_no === 1)?.load_kg).toBe(12.5);
  await act(async () => r.unmount());
});

it('reads a timed item in seconds: the line says 3 × 30 秒 and the reps box asks for 秒', async () => {
  // A plank: seconds held, not reps (Prescription.seconds, switched on its row in 自排课 / 选今天的训练项).
  await setWorkoutItems(mockDb, workoutId, [{ ...customItem('平板支撑', { sets: 3, reps: 30 })!, seconds: true }]);
  const r = await render(<WorkoutScreen />);
  expect(texts(r.root)).toContain('3 × 30 秒');
  expect(texts(r.root)).toContain('秒');

  await act(async () => byLabel(r.root, '平板支撑 第 1 组').props.onPress());
  await act(async () => {});
  // The seconds are kept where reps go (set_log.reps), the way 训练 tab and 动作负荷 read them.
  const sets = await listSets(mockDb, workoutId);
  expect(sets.find((s) => s.exercise_code === '平板支撑' && s.set_no === 1)?.reps).toBe(30);
  await act(async () => r.unmount());
});

it('starts a custom item’s sets at the weight, the height or the distance it was added with', async () => {
  // 选今天的训练项 writes the numbers beside a new name (domain/exercises.ts customItem); the sets start at them.
  // Names of their own, so nothing logged above is this item's history: no set to prefill from.
  await setWorkoutItems(mockDb, workoutId, [customItem('两步跳', { heightCm: 76.2 })!, customItem('负重跳箱', { loaded: true, loadKg: 20 })!]);
  const r = await render(<WorkoutScreen />);
  const heightBoxes = () => r.root.findAll((n) => n.type === TextInput && n.props.accessibilityLabel === '高度');
  // 两步跳 is measured over 76.2 cm: every set's box already says so, and ticking one logs it as it stands.
  expect(heightBoxes()[0].props.value).toBe('76.2');
  await act(async () => byLabel(r.root, '两步跳 第 1 组').props.onPress());
  // 负重跳箱 starts at 20 kg: the kg box offers it, the way it offers last time's weight, so ticking logs 20.
  expect(kgBoxes(r.root)[0].props.placeholder).toBe('20');
  await act(async () => byLabel(r.root, '负重跳箱 第 1 组').props.onPress());
  await act(async () => {});

  const sets = await listSets(mockDb, workoutId);
  expect(sets.find((s) => s.exercise_code === '两步跳' && s.set_no === 1)).toMatchObject({ height_cm: 76.2, load_kg: null });
  expect(sets.find((s) => s.exercise_code === '负重跳箱' && s.set_no === 1)).toMatchObject({ load_kg: 20 });
  await act(async () => r.unmount());
});

