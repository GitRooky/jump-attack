// Drives the finished-workout card against a real (in-memory) database: the start time typed, the touch heights by
// run-up opened, typed, read back and cleared again.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text, TextInput } from 'react-native';

import { migrate } from '@/db/migrations';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { finishWorkout, getActivePlan, getWorkout, startPlan, startWorkout } from '@/db/training';
import { toISODate } from '@/domain/dates';

import WorkoutScreen from '../workout/[date]';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
const mockAthlete = { current: { id: 1, name: '我自己' } }; // stable, like the real provider's state
jest.mock('@/state/athlete', () => ({ useAthlete: () => mockAthlete }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), notificationAsync: jest.fn(), impactAsync: jest.fn(), NotificationFeedbackType: { Success: 'success' }, ImpactFeedbackStyle: { Heavy: 'heavy' } }));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    // Read lazily: this factory runs while the screens are imported, before mockRouter is assigned.
    get router() {
      return mockRouter;
    },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
  };
});

// A fixed Monday: the session for "today" doesn't depend on when the test runs. Only Date is faked.
jest.useFakeTimers({
  now: new Date(2026, 9, 19, 18, 35),
  doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
});
const today = toISODate(new Date());

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

/** The one input whose spoken name is `label`. */
function input(root: ReactTestInstance, label: string): ReactTestInstance {
  return root.find((n) => n.type === TextInput && n.props.accessibilityLabel === label);
}

const chip = (root: ReactTestInstance) => root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().includes('录摸高')));

const mounted: ReactTestRenderer[] = [];

async function render(): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<WorkoutScreen />);
  });
  await act(async () => {}); // let focus-effect loads settle
  mounted.push(r);
  return r;
}

async function leave(r: ReactTestRenderer) {
  await act(async () => {
    r.unmount();
  });
  await act(async () => {}); // let an unmount flush land
  mounted.splice(mounted.indexOf(r), 1);
}

afterEach(() => {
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

async function type(r: ReactTestRenderer, label: string, value: string) {
  const box = input(r.root, label);
  await act(async () => box.props.onChangeText(value));
  await act(async () => box.props.onBlur());
  await act(async () => {});
}

const workoutNow = async () => (await getWorkout(mockDb, (await getActivePlan(mockDb, 1))!.id, today))!;

beforeAll(async () => {
  await migrate(mockDb);
  // Monday is the first training day of a 4+1 plan, so today is session A.
  await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: today, weekdays: [1, 3, 5] });
  const plan = (await getActivePlan(mockDb, 1))!;
  const w = await startWorkout(mockDb, { planId: plan.id, date: today, sessionCode: 'A', readiness: 'unknown', cmjDrop: null, adjustments: [] });
  await finishWorkout(mockDb, w.id);
  // The app was opened at 18:10 and the session ticked off at 18:35:20; SQLite's own clock isn't faked, so pin both.
  await mockDb.runAsync(
    'UPDATE workout SET started_at = ?, finished_at = ? WHERE id = ?',
    new Date(2026, 9, 19, 18, 10).toISOString(),
    new Date(2026, 9, 19, 18, 35, 20).toISOString(),
    w.id,
  );
});

it('records the start time the athlete typed, and the duration follows it', async () => {
  mockParams = { date: today };
  const first = await render();
  // Nothing typed yet: the clock the app started the session at, and the minutes from it to the finish.
  expect(texts(first.root)).toContain('18:10 开始');
  expect(input(first.root, '开始时间（时:分）').props.value).toBe('18:10');
  expect(input(first.root, '训练时长（分钟）').props.value).toBe('25');

  // Typed the way the session really went: an hour and a bit earlier.
  await type(first, '开始时间（时:分）', '17:30');
  expect((await workoutNow()).startTime).toBe('17:30');
  expect(texts(first.root)).toContain('17:30 开始');

  // A time that isn't one is refused, said so, and left unsaved.
  await type(first, '开始时间（时:分）', '25:00');
  expect(texts(first.root)).toContain('开始时间按 18:30 这样填');
  expect((await workoutNow()).startTime).toBe('17:30');
  await leave(first);

  // Read back from the database: the box starts where it was left, and 17:30–18:35:20 is 65 minutes.
  const again = await render();
  expect(input(again.root, '开始时间（时:分）').props.value).toBe('17:30');
  expect(texts(again.root)).toContain('17:30 开始');
  expect(input(again.root, '训练时长（分钟）').props.value).toBe('65');
  await leave(again);
});

it('logs the touch heights by run-up once the athlete opens it, and clears them only after asking', async () => {
  mockParams = { date: today };
  const labels = ['原地摸高（cm）', '一步助跑摸高（cm）', '两步助跑摸高（cm）', '三步助跑摸高（cm）'];
  const boxes = (r: ReactTestRenderer) => r.root.findAll((n) => n.type === TextInput && labels.includes(n.props.accessibilityLabel)).length;
  const r = await render();
  expect((await workoutNow()).reach).toBeNull();
  // Off until asked: the four boxes aren't there yet.
  expect(boxes(r)).toBe(0);

  await act(async () => chip(r.root).props.onPress());
  expect(boxes(r)).toBe(4);

  await type(r, '原地摸高（cm）', '318');
  expect((await workoutNow()).reach).toEqual({ stand: 318 });
  await type(r, '三步助跑摸高（cm）', '330');
  expect((await workoutNow()).reach).toEqual({ stand: 318, step3: 330 });
  expect(texts(r.root)).toContain('助跑加成 12.0 cm：最好的一次比原地高');

  // A height nobody reaches stays in its box with its reason, and doesn't go into the record.
  await type(r, '一步助跑摸高（cm）', '999');
  expect(texts(r.root)).toContain('摸高一般在 150–420 cm，检查一下输入');
  expect((await workoutNow()).reach).toEqual({ stand: 318, step3: 330 });

  // Typed and never left: the box is flushed to the database when the page goes.
  await act(async () => input(r.root, '两步助跑摸高（cm）').props.onChangeText('326'));
  await leave(r);
  expect((await workoutNow()).reach).toEqual({ stand: 318, step2: 326, step3: 330 });

  // Reopened with a record: the four boxes are there, with what was typed.
  const again = await render();
  expect(boxes(again)).toBe(4);
  expect(input(again.root, '原地摸高（cm）').props.value).toBe('318');
  expect(input(again.root, '三步助跑摸高（cm）').props.value).toBe('330');

  // Turning it off clears the record, but only once the athlete says so.
  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.find((b) => b.text === '清空')?.onPress?.());
  await act(async () => chip(again.root).props.onPress());
  expect(alert).toHaveBeenCalledWith('不再录摸高？', '关掉「录摸高」会清掉这节课填的摸高。', expect.any(Array));
  expect((await workoutNow()).reach).toBeNull();
  expect(boxes(again)).toBe(0);
  alert.mockRestore();
});
