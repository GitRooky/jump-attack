// 训练建议 (the session advice on the training tab) reads the injury log: one short line per sore site — one site or
// several — the worst first, off the same records the training tab and the workout screen write.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

import { saveInjury } from '@/db/injury';
import { migrate } from '@/db/migrations';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { startPlan } from '@/db/training';
import { addDays, toISODate } from '@/domain/dates';

import Train from '../(tabs)/train';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
const mockAthlete = { current: { id: 1, name: '我自己' } };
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
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
  };
});

jest.useFakeTimers({
  now: new Date(2026, 9, 19, 10), // Monday: session A of the plan
  doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
});
const today = toISODate(new Date());

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

const pressText = (root: ReactTestInstance, label: string) =>
  root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().join('') === label));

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

beforeAll(async () => {
  await migrate(mockDb);
  await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: today, weekdays: [1, 3, 5] });
  // Two sites within the week: a knee at 6 (red) and an ankle at 1 (green, no impact) — and an old hip record out of
  // the window, which gets no line.
  await saveInjury(mockDb, 1, { date: addDays(today, -2), kind: 'session', site: 'knee', pain: 6, impact: 2, onset: 'overuse' });
  await saveInjury(mockDb, 1, { date: addDays(today, -1), kind: 'session', site: 'ankle', pain: 1, impact: 0, onset: 'acute' });
  await saveInjury(mockDb, 1, { date: addDays(today, -30), kind: 'session', site: 'hip', pain: 7, impact: 3, onset: 'overuse' });
});

it('writes one short line per sore site in the training advice, the worst first', async () => {
  const r = await render(<Train />);
  // The advice is behind its button: open it.
  expect(texts(r.root)).not.toContain('· 膝 / 髌腱：6 分，跳跃减半');
  await act(async () => pressText(r.root, '训练建议').props.onPress());
  const t = texts(r.root);
  // One line each, in plain words: the knee cuts the jumps, the ankle is fine as it is.
  expect(t).toContain('· 膝 / 髌腱：6 分，跳跃减半，不做跳深');
  expect(t).toContain('· 踝：1 分，照常练');
  // The old hip record is outside the week-long window: no line for it.
  expect(t).not.toContain('髋 / 腹股沟');
  // The knee's line comes first: it is the one that warns.
  expect(t.indexOf('膝 / 髌腱：6 分')).toBeLessThan(t.indexOf('踝：1 分'));
});

it('keeps the same records behind the 本次课伤病 card — one source for both', async () => {
  const r = await render(<Train />);
  const t = texts(r.root);
  expect(t).toContain('本次课伤病');
  // The card's detailed reason is the same knee record the advice line sums up.
  expect(t).toContain('膝 / 髌腱：6 分');
});
