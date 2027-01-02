// 次 / 秒 on an exercise's second number: reps by default, seconds held when the unit is switched. The choice is kept
// on the item (Prescription.seconds), so the rows read "3 × 30 秒" and the workout screen asks for seconds.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

import { migrate } from '@/db/migrations';
import { getAthlete, type Athlete } from '@/db/repo';
import { listDaySessions, saveDaySession } from '@/db/sessions';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { getWorkout, setWorkoutItems, startPlan, startWorkout } from '@/db/training';
import { toISODate } from '@/domain/dates';
import type { Prescription } from '@/domain/plan';

import SessionEdit from '../session/edit';
import WorkoutItems from '../workout/items';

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

const byLabel = (root: ReactTestInstance, label: string) =>
  root.find((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label);
const pressText = (root: ReactTestInstance, label: string) =>
  root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().join('') === label));

async function render(el: React.ReactElement): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  await act(async () => {});
  return r;
}

const plank: Prescription = { code: 'plank', name: '平板支撑', kind: 'accessory', sets: 3, reps: 30, group: 'A' };
let planId = 0;

beforeAll(async () => {
  await migrate(mockDb);
  mockAthlete.current = await getAthlete(mockDb, 1);
  planId = await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: today, weekdays: [1, 3, 5] });
});

beforeEach(() => {
  mockRouter.back.mockClear();
});

it('switches an exercise’s second number from reps to seconds held in 自排课, and keeps it on the item', async () => {
  const id = await saveDaySession(mockDb, 1, today, { name: '核心', focus: '', items: [plank] });
  mockParams = { date: today, id: String(id) };
  const r = await render(<SessionEdit />);
  // Reps by default: the unit chip says 次 and the line reads "3 × 30".
  expect(texts(r.root)).toContain('3 × 30');
  expect(texts(r.root)).not.toContain('3 × 30 秒');

  await act(async () => byLabel(r.root, '平板支撑 的次数单位（次 / 秒）').props.onPress());
  // Now it is seconds held: the item's line says so, and the row's own caption too.
  expect(texts(r.root)).toContain('3 × 30 秒');
  await act(async () => pressText(r.root, '保存').props.onPress());
  await act(async () => {});

  const saved = (await listDaySessions(mockDb, 1, today)).find((s) => s.id === id)!;
  expect(saved.items[0]).toMatchObject({ code: 'plank', sets: 3, reps: 30, seconds: true });
  await act(async () => r.unmount());

  // Opened again: the chip reads 秒, and a tap puts it back to reps — the flag goes off the item.
  mockParams = { date: today, id: String(id) };
  const again = await render(<SessionEdit />);
  expect(texts(again.root)).toContain('3 × 30 秒');
  await act(async () => byLabel(again.root, '平板支撑 的次数单位（次 / 秒）').props.onPress());
  await act(async () => pressText(again.root, '保存').props.onPress());
  await act(async () => {});
  const back = (await listDaySessions(mockDb, 1, today)).find((s) => s.id === id)!;
  expect(back.items[0].seconds).toBeUndefined();
  await act(async () => again.unmount());
});

it('does the same in 选今天的训练项, and the workout keeps the seconds with the item', async () => {
  const w = await startWorkout(mockDb, { planId, date: today, sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
  await setWorkoutItems(mockDb, w.id, [plank]);
  mockParams = { date: today };
  const r = await render(<WorkoutItems />);
  expect(texts(r.root)).not.toContain('3 × 30 秒');

  await act(async () => byLabel(r.root, '平板支撑 的次数单位（次 / 秒）').props.onPress());
  await act(async () => pressText(r.root, '保存训练项').props.onPress());
  await act(async () => {});

  const saved = (await getWorkout(mockDb, planId, today))!.items!;
  expect(saved[0]).toMatchObject({ code: 'plank', sets: 3, reps: 30, seconds: true });
  await act(async () => r.unmount());
});
