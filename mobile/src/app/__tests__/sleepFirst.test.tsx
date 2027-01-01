// Sleep comes first: the training tab's readiness card leads with last night's numbers, and a night too short or a
// sleep debt cuts today's session on its own (domain/recovery.ts, domain/rules.ts).
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

import { migrate } from '@/db/migrations';
import { saveRecoveryDay } from '@/db/recovery';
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

// Tuesday 2026-10-20, 10:00. Only Date is faked.
jest.useFakeTimers({
  now: new Date(2026, 9, 20, 10),
  doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
});
const today = toISODate(new Date());
const monday = addDays(today, -1);

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

async function render(el: React.ReactElement): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  await act(async () => {});
  return r;
}

/** The advice card starts folded; open it so its lines can be read. */
async function openAdvice(root: ReactTestInstance): Promise<string> {
  const button = root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => t.props.children === '训练建议'));
  await act(async () => button.props.onPress());
  return texts(root);
}


/** A week of steady 7.5 h nights and 78 scores, then the nights given. */
async function sleepWeek(nights: { date: string; sleep: number; sleepScore: number }[]) {
  for (let i = 7; i >= 1; i--) await saveRecoveryDay(mockDb, 1, { date: addDays(today, -i), sleep: 7.5, sleepScore: 78 });
  for (const n of nights) await saveRecoveryDay(mockDb, 1, n);
}

beforeAll(async () => {
  await migrate(mockDb);
  await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: monday, weekdays: [2, 4, 6] });
});

it('leads the readiness card with last night’s sleep and its numbers', async () => {
  await sleepWeek([{ date: today, sleep: 7.5, sleepScore: 78 }]);
  const r = await render(<Train />);
  expect(texts(r.root)).toContain('昨晚睡眠 7.5 小时 · 分数 78（良好）›');
  expect(await openAdvice(r.root)).toContain('昨晚睡了 7.5 小时，睡眠分数 78，在你自己近 7 天的范围里');
  await act(async () => r.unmount());
});

it('cuts the day on its own when last night was under five hours', async () => {
  await saveRecoveryDay(mockDb, 1, { date: today, sleep: 4.5, sleepScore: 78 });
  const r = await render(<Train />);
  const shown = texts(r.root);
  expect(shown).toContain('昨晚睡眠 4.5 小时 · 分数 78（疲劳）›');
  // The all-clear is gone: the day is a fatigued one and the session is cut.
  expect(shown).toContain('已按疲劳信号减量');
  expect(await openAdvice(r.root)).toContain('昨晚睡了 4.5 小时，睡眠分数 78：睡眠太少，今天按减量练');
  expect(texts(r.root)).not.toContain('准备度正常，按计划练');
  await act(async () => r.unmount());
});

it('names the sleep debt even after one well-slept night', async () => {
  await sleepWeek([
    { date: addDays(today, -2), sleep: 5.2, sleepScore: 55 },
    { date: addDays(today, -1), sleep: 5.4, sleepScore: 58 },
    { date: today, sleep: 7.5, sleepScore: 78 },
  ]);
  const r = await render(<Train />);
  expect(await openAdvice(r.root)).toContain('最近 3 晚里有 2 晚没睡够');
  await act(async () => r.unmount());
});
