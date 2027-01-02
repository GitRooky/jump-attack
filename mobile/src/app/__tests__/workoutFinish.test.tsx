// 训练完的登记: finishing a session asks how hard it was and how long it took — the two numbers the day's load is —
// and the finished card takes the same two later ("先不填" leaves them unset).
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text, TextInput } from 'react-native';

import { migrate } from '@/db/migrations';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { getWorkout, startPlan, startWorkout } from '@/db/training';
import { toISODate } from '@/domain/dates';

import WorkoutScreen from '../workout/[date]';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
// One athlete object, the same on every render: a fresh one each time would re-run the screen's loads forever.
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

/** The pressable that carries this label as its text (保存, 先不填) or as its accessibility label (the RPE cells). */
const pressable = (root: ReactTestInstance, label: string) =>
  root.find((n) => typeof n.props.onPress === 'function' && (n.props.accessibilityLabel === label || n.findAllByType(Text).some((t) => [t.props.children].flat().join('') === label)));

const promptMinutes = (root: ReactTestInstance) => root.findAll((n) => n.type === TextInput && n.props.accessibilityLabel === '这节课练了多久（分钟）')[0];
const promptOpen = (root: ReactTestInstance) => texts(root).includes('训练完了');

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
  jest.restoreAllMocks();
});

let planId = 0;

beforeAll(async () => {
  await migrate(mockDb);
  planId = await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: today, weekdays: [1, 3, 5] });
  await startWorkout(mockDb, { planId, date: today, sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
  mockParams = { date: today };
});

/** Finishes the session the way the athlete does, answering the "sets left" dialog with 结束. */
async function finish(r: ReactTestRenderer) {
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.find((b) => b.text === '结束')?.onPress?.());
  await act(async () => pressable(r.root, '完成训练').props.onPress());
  await act(async () => {});
}

it('asks for the session’s RPE and minutes the moment it is finished, and saves them as the day’s load', async () => {
  const r = await render();
  expect(promptOpen(r.root)).toBe(false);
  await finish(r);

  // The popup comes up over the finished page, with the same two numbers the finished card takes later.
  expect(promptOpen(r.root)).toBe(true);
  await act(async () => promptMinutes(r.root).props.onChangeText('50'));
  await act(async () => pressable(r.root, '这节课多累（RPE） 7 分').props.onPress());
  expect(texts(r.root)).toContain('这节负荷 350（RPE × 分钟）');
  await act(async () => pressable(r.root, '保存').props.onPress());
  await act(async () => {});

  expect(await getWorkout(mockDb, planId, today)).toMatchObject({ sessionRpe: 7, durationMin: 50 });
  expect(promptOpen(r.root)).toBe(false);
  // The finished card agrees.
  expect(texts(r.root)).toContain('这节负荷 350（RPE × 分钟）');
});

it('writes nothing when skipped, and the finished card still takes the two numbers afterwards', async () => {
  // Wednesday, session B: a session of its own, so the one above is left as it was.
  const day = '2026-10-21';
  await startWorkout(mockDb, { planId, date: day, sessionCode: 'B', readiness: 'ready', cmjDrop: null, adjustments: [] });
  mockParams = { date: day };
  const r = await render();
  await finish(r);
  expect(promptOpen(r.root)).toBe(true);

  await act(async () => pressable(r.root, '先不填').props.onPress());
  expect(promptOpen(r.root)).toBe(false);
  const skipped = (await getWorkout(mockDb, planId, day))!;
  expect(skipped.sessionRpe ?? null).toBeNull();
  expect(skipped.durationMin ?? null).toBeNull();

  // The card's own RPE scale and minutes box take it, as before.
  const minutes = r.root.find((n) => n.type === TextInput && n.props.accessibilityLabel === '训练时长（分钟）');
  await act(async () => minutes.props.onChangeText('40'));
  await act(async () => minutes.props.onBlur());
  await act(async () => pressable(r.root, '整节课多累（RPE） 6 分').props.onPress());
  await act(async () => {});
  expect(await getWorkout(mockDb, planId, day)).toMatchObject({ sessionRpe: 6, durationMin: 40 });
  expect(texts(r.root)).toContain('这节负荷 240（RPE × 分钟）');
  mockParams = { date: today };
});
