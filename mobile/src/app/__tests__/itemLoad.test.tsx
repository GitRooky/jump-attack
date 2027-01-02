// Every training item says its load: the weight logged that day, or 自重 when it was bodyweight. The number is read off
// the same set log 动作负荷 draws, so logging a set changes both.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

import { migrate } from '@/db/migrations';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { getActivePlan, logSet, startPlan, startWorkout } from '@/db/training';
import { addDays, toISODate } from '@/domain/dates';
import { planDay } from '@/domain/plan';
import { getTemplate } from '@/domain/templates';

import Train from '../(tabs)/train';
import WorkoutScreen from '../workout/[date]';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
const mockAthlete = { current: { id: 1, name: '我自己', body_mass_kg: 74, standing_reach_cm: null } };
jest.mock('@/state/athlete', () => ({ useAthlete: () => mockAthlete }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), notificationAsync: jest.fn(), impactAsync: jest.fn(), NotificationFeedbackType: { Success: 'success' }, ImpactFeedbackStyle: { Heavy: 'heavy' } }));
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

// A fixed Monday, so today is a training day of the plan.
jest.useFakeTimers({
  now: new Date(2026, 9, 19, 10),
  doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
});
const today = toISODate(new Date());

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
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
        // Already left the screen.
      }
    });
  }
});

type Item = { code: string; name: string; sets: number; reps: number; perSide?: boolean; rpe?: number };
let loaded: Item;
let bodyweight: Item;

beforeAll(async () => {
  await migrate(mockDb);
  await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: addDays(today, -7), weekdays: [1, 3, 5] });
  const plan = (await getActivePlan(mockDb, 1))!;
  const template = getTemplate(plan.templateCode)!;
  const session = planDay(template, plan, today)!.session;
  loaded = session.items[0];
  bodyweight = session.items.find((p) => p.code !== loaded.code)!;
  const w = await startWorkout(mockDb, { planId: plan.id, date: today, sessionCode: session.code, readiness: 'ready', cmjDrop: null, adjustments: [] });
  // Two sets of the first exercise with a bar, one of the next one at bodyweight.
  await logSet(mockDb, w.id, { exercise_code: loaded.code, set_no: 1, reps: 5, load_kg: 80, rpe: 8 });
  await logSet(mockDb, w.id, { exercise_code: loaded.code, set_no: 2, reps: 5, load_kg: 85, rpe: 8 });
  await logSet(mockDb, w.id, { exercise_code: bodyweight.code, set_no: 1, reps: 6, load_kg: null, rpe: null });
});

it('writes each item’s load on the training tab and in the session, off the logged sets', async () => {
  const train = await render(<Train />);
  const card = texts(train.root);
  // The heaviest set of that exercise, and 自重 for the exercise logged without a bar. The target RPE is not part of
  // the line: an item reads as its sets, its weight and (for a jump) the height.
  type Dose = { sets: number; reps: number; perSide?: boolean };
  const line = (p: Dose, load: string) => `${p.sets} × ${p.reps}${p.perSide ? '/侧' : ''} · ${load}`;
  expect(card).toContain(line(loaded, '85 kg'));
  expect(card).toContain(line(bodyweight, '自重'));

  mockParams = { date: today };
  const workout = await render(<WorkoutScreen />);
  expect(texts(workout.root)).toContain(line(loaded, '85 kg'));
});
