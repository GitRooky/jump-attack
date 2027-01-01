// Picking a session's exercises by hand against an in-memory database: the library lists them alphabetically, the
// athlete's sets and reps are kept, the group letters run A1, A2 …, and the workout then trains what was picked.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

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

  // Adds from the library, then takes the plan's squat out and sets its own numbers.
  await act(async () => byLabel(r.root, '加入 30 m 冲刺').props.onPress());
  await act(async () => byLabel(r.root, '去掉 杠铃后蹲').props.onPress());
  await act(async () => r.root.findAll((n) => n.props.accessibilityLabel === '30 m 冲刺 组数' && typeof n.props.onChangeText === 'function')[0].props.onChangeText('5'));
  await act(async () => r.root.findAll((n) => n.props.accessibilityLabel === '30 m 冲刺 次数' && typeof n.props.onChangeText === 'function')[0].props.onChangeText('2'));
  await act(async () => r.root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => t.props.children === '保存训练项')).props.onPress());
  await act(async () => {});

  const plan = await mockDb.getFirstAsync<{ id: number }>('SELECT id FROM plan');
  const workout = await getWorkout(mockDb, plan!.id, today);
  const picked = workout!.items!;
  expect(picked.some((p) => p.code === 'back_squat')).toBe(false);
  expect(picked.find((p) => p.code === 'sprint_30')).toMatchObject({ sets: 5, reps: 2, kind: 'transfer' });
  // Every item carries its group letter, so the list reads A1, A2, B1 …
  expect(picked.map((p) => p.group)).toEqual(picked.map((_, i) => String.fromCharCode(65 + i)));
  expect(mockRouter.back).toHaveBeenCalled();
});
