// 本次课伤病 on the training tab: injuries added one at a time, edited and deleted on the row itself — the same
// `injury` table the history tab's 伤病 trend reads.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text } from 'react-native';

import { listInjuries } from '@/db/injury';
import { migrate } from '@/db/migrations';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { startPlan } from '@/db/training';
import { toISODate } from '@/domain/dates';

import History from '../(tabs)/history';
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
  now: new Date(2026, 9, 19, 10), // Monday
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
  jest.restoreAllMocks();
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
});

it('adds one injury from the card, edits it, and the history trend reads the same row', async () => {
  const r = await render(<Train />);
  expect(texts(r.root)).toContain('本次课伤病');
  expect(texts(r.root)).toContain('最近一周没有伤病记录。加一个部位，明天的训练会按它调整。');

  // ＋ 加一个部位 opens the box: the first free site, a pain score, the impact and how it came on.
  await act(async () => byLabel(r.root, '加一个伤病部位').props.onPress());
  await act(async () => byLabel(r.root, '现在最疼几分 6 分').props.onPress());
  await act(async () => byLabel(r.root, '保存这条伤病').props.onPress());
  await act(async () => {});
  expect(await listInjuries(mockDb, 1)).toEqual([
    { date: today, kind: 'session', site: 'knee', pain: 6, impact: 0, onset: 'overuse' },
  ]);
  // The row shows up in the card, with the day and the pain.
  expect(texts(r.root)).toContain(`膝 / 髌腱 · 6 分`);

  // 改 on the row: the pain comes down to 3, still one row.
  await act(async () => byLabel(r.root, '改 膝 / 髌腱 2026-10-19 周一 这条伤病').props.onPress());
  await act(async () => byLabel(r.root, '现在最疼几分 3 分').props.onPress());
  await act(async () => byLabel(r.root, '保存这条伤病').props.onPress());
  await act(async () => {});
  const rows = await listInjuries(mockDb, 1);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ site: 'knee', pain: 3 });
  expect(texts(r.root)).toContain('膝 / 髌腱 · 3 分');

  // 历史 reads the same injury table: the site's trend row is there with its one reading.
  const history = await render(<History />);
  expect(texts(history.root)).toContain('伤病');
  expect(texts(history.root)).toContain('膝 / 髌腱');
  expect(texts(history.root)).toContain('1 次记录 · 最近 ');
  await act(async () => history.unmount());
});

it('deletes a row from the card once asked, and it stops showing anywhere', async () => {
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.find((b) => b.text === '删掉')?.onPress?.());
  const r = await render(<Train />);
  await act(async () => byLabel(r.root, '删掉 膝 / 髌腱 2026-10-19 周一 这条伤病').props.onPress());
  await act(async () => {});
  expect(await listInjuries(mockDb, 1)).toEqual([]);
  expect(texts(r.root)).toContain('最近一周没有伤病记录。加一个部位，明天的训练会按它调整。');

  const history = await render(<History />);
  expect(texts(history.root)).not.toContain('膝 / 髌腱');
  await act(async () => history.unmount());
});
