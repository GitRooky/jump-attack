// The session's touch heights by run-up (workout.reach): read on the training tab, typed in with sleep there, and
// drawn in 历史 as their own group.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';

import { ReachMetricHistory } from '@/components/reachHistory';
import { migrate } from '@/db/migrations';
import { listRecoveryDays } from '@/db/recovery';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { getActivePlan, getWorkout, setWorkoutReach, startPlan, startWorkout } from '@/db/training';
import { addDays, toISODate } from '@/domain/dates';

import History from '../(tabs)/history';
import Train from '../(tabs)/train';
import WorkoutScreen from '../workout/[date]';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
const mockAthlete = { current: { id: 1, name: '我自己', body_mass_kg: 74, standing_reach_cm: null } }; // stable, like the provider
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

// A fixed Monday, so the plan's session for "today" doesn't depend on when the test runs. Only Date is faked.
jest.useFakeTimers({
  now: new Date(2026, 9, 19, 10),
  doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
});
const today = toISODate(new Date());
const lastWeek = addDays(today, -7);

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
  await act(async () => {}); // let focus-effect loads settle
  mounted.push(r);
  return r;
}

afterEach(() => {
  jest.clearAllMocks();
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

const box = (root: ReactTestInstance, label: string) => root.find((n) => n.type === TextInput && n.props.accessibilityLabel === label);
const press = (root: ReactTestInstance, label: string) =>
  root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().includes(label)));

beforeAll(async () => {
  await migrate(mockDb);
  await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: lastWeek, weekdays: [1, 3, 5] });
  const plan = (await getActivePlan(mockDb, 1))!;
  const before = await startWorkout(mockDb, { planId: plan.id, date: lastWeek, sessionCode: 'A', readiness: 'unknown', cmjDrop: null, adjustments: [] });
  await setWorkoutReach(mockDb, before.id, { stand: 315, step1: 322 });
  const now = await startWorkout(mockDb, { planId: plan.id, date: today, sessionCode: 'A', readiness: 'unknown', cmjDrop: null, adjustments: [] });
  await setWorkoutReach(mockDb, now.id, { stand: 318, step3: 330 });
});

it('shows the run-ups in 历史, each opening its own curve', async () => {
  const r = await render(<History />);
  const shown = texts(r.root);
  expect(shown).toContain('摸高 · 按助跑长度');
  // Only the run-ups that were measured: no two-step row when nobody measured one.
  expect(shown).toContain('原地摸高');
  expect(shown).toContain('一步助跑摸高');
  expect(shown).toContain('三步助跑摸高');
  expect(shown).not.toContain('两步助跑摸高');
  expect(shown).toContain('330.0');

  await act(async () => press(r.root, '三步助跑摸高').props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/history/[metric]', params: { metric: 'reach_step3' } });
});

it('draws one run-up over time: its latest height and how many readings there are', async () => {
  mockParams = { metric: 'reach_step3' };
  const r = await render(<ReachMetricHistory code="reach_step3" />);
  const shown = texts(r.root);
  expect(shown).toContain('330.0');
  expect(shown).toContain('1 次记录');
  // A day's row leads to that session, where the four heights are typed in.
  const row = r.root.find((n) => typeof n.props.onPress === 'function' && String(n.props.accessibilityLabel ?? '').startsWith('改 '));
  await act(async () => row.props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/workout/[date]', params: { date: today } });
  // A run-up nobody measured yet says so rather than drawing an empty chart.
  const none = await render(<ReachMetricHistory code="reach_step2" />);
  expect(texts(none.root)).toContain('这段区间里没有记录');
});

it('says what the day measured and leads back to the session, where the heights are typed in', async () => {
  const r = await render(<Train />);
  expect(texts(r.root)).toContain('这天的摸高 原地 318.0 · 三步 330.0 cm · 改 ›');
  const link = r.root.find((n) => n.props.accessibilityLabel === '改这天的摸高' && typeof n.props.onPress === 'function');
  await act(async () => link.props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/workout/[date]', params: { date: today } });
});

it('takes the heights during the session, not only after it is ticked off', async () => {
  mockParams = { date: today };
  const r = await render(<WorkoutScreen />);
  // Mid-session the card is on the page already: opened with 录摸高, a jump tested between sets can be typed in.
  await act(async () => press(r.root, '录摸高').props.onPress());
  const step2 = box(r.root, '两步助跑摸高（cm）');
  await act(async () => step2.props.onChangeText('326'));
  await act(async () => step2.props.onBlur());
  await act(async () => {});
  const plan = (await getActivePlan(mockDb, 1))!;
  expect((await getWorkout(mockDb, plan.id, today))!.reach).toEqual({ stand: 318, step3: 330, step2: 326 });
});

it('takes last night’s sleep and score right on the training tab', async () => {
  const r = await render(<Train />);
  await act(async () => box(r.root, '睡眠（小时）').props.onChangeText('4.5'));
  await act(async () => box(r.root, '睡眠分数').props.onChangeText('45'));
  await act(async () => press(r.root, '保存').props.onPress());
  await act(async () => {});
  expect(await listRecoveryDays(mockDb, 1)).toEqual([{ date: today, sleep: 4.5, sleepScore: 45 }]);
  // Four and a half hours is a poor night on its own: the readiness card says so once the numbers are in.
  expect(texts(r.root)).toContain('昨晚睡眠 4.5 小时 · 分数 45');
});

