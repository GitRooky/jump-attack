// 登记每日负荷: a day's session RPE × minutes, logged by hand on a day without a workout of its own, and the entry
// from the training tab's day card.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';

import { listSessionLoads, saveDailyLoad, saveSessionLoad } from '@/db/load';
import { saveDaySession } from '@/db/sessions';
import { migrate } from '@/db/migrations';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { startPlan } from '@/db/training';
import { addDays, toISODate } from '@/domain/dates';

import Train from '../(tabs)/train';
import DailyLoad from '../dailyload';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};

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
    useLocalSearchParams: () => mockParams,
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

function byLabel(root: ReactTestInstance, label: string): ReactTestInstance {
  return root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label)[0];
}

function pressableWithText(root: ReactTestInstance, label: string): ReactTestInstance {
  return root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().includes(label)));
}

async function render(el: React.ReactElement): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  await act(async () => {});
  return r;
}

beforeAll(async () => {
  await migrate(mockDb);
  await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: monday, weekdays: [2, 4, 6] });
});

beforeEach(() => {
  for (const f of Object.values(mockRouter)) f.mockClear();
  mockParams = {};
});

it('logs a day’s load from the RPE and minutes, and clears it again', async () => {
  const r = await render(<DailyLoad />);
  expect(texts(r.root)).toContain('点一下 RPE、填上分钟，这一天的负荷就出来了。');

  await act(async () => byLabel(r.root, '整节课多累（RPE） 8 分').props.onPress());
  const minutes = r.root.findAllByType(TextInput).find((i) => i.props.accessibilityLabel === '训练时长（分钟）')!;
  await act(async () => minutes.props.onChangeText('60'));
  expect(texts(r.root)).toContain('这天的负荷 480');
  await act(async () => pressableWithText(r.root, '保存这天的负荷').props.onPress());
  await act(async () => {});
  expect(await listSessionLoads(mockDb, 1)).toEqual([{ date: today, rpe: 8, minutes: 60 }]);
  expect(texts(r.root)).toContain('这天的负荷 480');
  expect(texts(r.root)).toContain('RPE 8 · 60 分钟');
  await act(async () => r.unmount());
});

it('clears the day again, leaving no load behind', async () => {
  const r = await render(<DailyLoad />);
  expect(texts(r.root)).toContain('这天的负荷 480');
  await act(async () => pressableWithText(r.root, '清除这天的负荷').props.onPress());
  await act(async () => {});
  expect(await listSessionLoads(mockDb, 1)).toEqual([]);
  expect(texts(r.root)).toContain('保存这天的负荷');
  await act(async () => r.unmount());
});

it('opens on the day the training tab asks for and steps back a day at a time', async () => {
  const yesterday = addDays(today, -1);
  mockParams = { date: yesterday };
  const r = await render(<DailyLoad />);
  expect(texts(r.root)).not.toContain('今天');
  await act(async () => byLabel(r.root, '前一天').props.onPress());
  await act(async () => byLabel(r.root, '整节课多累（RPE） 6 分').props.onPress());
  const minutes = r.root.findAllByType(TextInput).find((i) => i.props.accessibilityLabel === '训练时长（分钟）')!;
  await act(async () => minutes.props.onChangeText('45'));
  await act(async () => pressableWithText(r.root, '保存这天的负荷').props.onPress());
  await act(async () => {});
  expect(await listSessionLoads(mockDb, 1)).toEqual([{ date: addDays(today, -2), rpe: 6, minutes: 45 }]);
  await act(async () => r.unmount());
});

it('offers the entry on the training tab’s day card and shows what the day comes to', async () => {
  const r = await render(<Train />);
  expect(texts(r.root)).toContain('登记这天的负荷 ›');
  // The load logged a couple of days ago shows on that day only.
  await act(async () => byLabel(r.root, '登记这天的负荷').props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/dailyload', params: { date: today } });
  await act(async () => r.unmount());
});

it('shows a logged day’s load on the training tab, with a way back into it', async () => {
  await saveDailyLoad(mockDb, 1, today, { rpe: 7, minutes: 40 });
  const r = await render(<Train />);
  expect(texts(r.root)).toContain('这天的负荷 280（RPE × 分钟）· 改 ›');
  await act(async () => byLabel(r.root, '改这天的负荷').props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/dailyload', params: { date: today } });
  await act(async () => r.unmount());
});

it('logs a day of two arranged sessions one by one, and adds them into the day', async () => {
  const day = addDays(today, -3);
  await saveDaySession(mockDb, 1, day, { name: '力量', focus: '下肢', items: [] });
  await saveDaySession(mockDb, 1, day, { name: '田径', focus: '起跳', items: [] });
  mockParams = { date: day };
  const r = await render(<DailyLoad />);
  expect(texts(r.root)).toContain('每节点一下 RPE、填上分钟，这天的负荷是各节相加。');

  await act(async () => byLabel(r.root, '力量 多累（RPE） 8 分').props.onPress());
  const minutes = (name: string) => r.root.findAllByType(TextInput).find((i) => i.props.accessibilityLabel === `${name} 的训练时长（分钟）`)!;
  await act(async () => minutes('力量').props.onChangeText('40'));
  await act(async () => byLabel(r.root, '田径 多累（RPE） 6 分').props.onPress());
  await act(async () => minutes('田径').props.onChangeText('30'));
  expect(texts(r.root)).toContain('这节 320');
  expect(texts(r.root)).toContain('这天的负荷 500（2 节相加）');

  await act(async () => pressableWithText(r.root, '保存这天的负荷').props.onPress());
  await act(async () => {});
  expect((await listSessionLoads(mockDb, 1)).filter((l) => l.date === day)).toEqual([
    { date: day, rpe: 8, minutes: 40 },
    { date: day, rpe: 6, minutes: 30 },
  ]);
  expect(texts(r.root)).toContain('2 节相加');
  await act(async () => r.unmount());
});

it('shows the sum of the day’s sessions on the training tab, not one session’s load', async () => {
  const morning = await saveDaySession(mockDb, 1, today, { name: '力量', focus: '', items: [] });
  const afternoon = await saveDaySession(mockDb, 1, today, { name: '田径', focus: '', items: [] });
  await saveSessionLoad(mockDb, 1, morning, { rpe: 8, minutes: 40 });
  await saveSessionLoad(mockDb, 1, afternoon, { rpe: 6, minutes: 30 });
  const r = await render(<Train />);
  // 320 from 力量 + 180 from 田径 = 500, and the day-level 280 logged earlier is gone (per-session wins).
  expect(texts(r.root)).toContain('这天的负荷 500（RPE × 分钟）· 改 ›');
  await act(async () => r.unmount());
});
