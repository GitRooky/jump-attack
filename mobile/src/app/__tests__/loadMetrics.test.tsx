// 最近 7 天 on the load screen and the three pages behind it: Foster's monotony (mean ÷ SD of the week's daily
// loads), the week's jump contacts against the athlete's level, and the days of the week without an RPE.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

import { saveDailyLoad } from '@/db/load';
import { migrate } from '@/db/migrations';
import { addTrial, ensureSession, getAthlete, type Athlete } from '@/db/repo';
import { openMemoryDb } from '@/db/testing/memoryDb';

import Load from '../load';
import LoadMetric from '../load/[metric]';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};
const mockAthlete: { current: Athlete | null; reload: jest.Mock } = { current: null, reload: jest.fn() };

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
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

// Monday 2026-11-02: the week the three metrics read is 2026-10-26 – 2026-11-01 (today left out).
jest.useFakeTimers({
  now: new Date(2026, 10, 2, 17),
  doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
});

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
  mockRouter.push.mockClear();
  mockParams = {};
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
  mockAthlete.current = await getAthlete(mockDb, 1);
  mockAthlete.reload.mockImplementation(async () => {
    mockAthlete.current = await getAthlete(mockDb, 1);
  });
  // A week of loads: rpe 10 × 10 min = 100 on four days, 10 × 14 = 140 yesterday, nothing on the two days before those.
  for (const date of ['2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31']) await saveDailyLoad(mockDb, 1, date, { rpe: 10, minutes: 10 });
  await saveDailyLoad(mockDb, 1, '2026-11-01', { rpe: 10, minutes: 14 });
  // Three approach-touch attempts yesterday: three ground contacts for the knees.
  await ensureSession(mockDb, 'touch-1', 1, 'approach_touch');
  await mockDb.runAsync('UPDATE test_session SET started_at = ? WHERE id = ?', new Date(2026, 10, 1, 16).toISOString(), 'touch-1');
  for (const v of [310, 312, 314]) await addTrial(mockDb, { session_id: 'touch-1', value: v });
});

it('reads the week on the load screen: monotony, jump contacts and the days without an RPE', async () => {
  const r = await render(<Load />);
  const shown = texts(r.root);
  expect(shown).toContain('最近 7 天');
  expect(shown).toContain('到昨天（2026-11-01）为止的 7 天：点一条看它是什么意思。');
  // Days −7…−1: [0, 0, 100, 100, 100, 100, 140] — mean 540/7, SD 50.6, monotony 1.52, strain 540 × 1.52 = 823.
  expect(shown).toContain('负荷单调性');
  expect(shown).toContain('1.5');
  expect(shown).toContain('合计 540 · strain 823');
  // No level picked yet: the intermediate row of the NSCA guide stands (100–120 contacts a session).
  expect(shown).toContain('跳跃触地');
  expect(shown).toContain('3 次');
  expect(shown).toContain('中级：每节参考 100–120 次');
  expect(shown).toContain('RPE 记录');
  expect(shown).toContain('5/7');
  expect(shown).toContain('缺 2 天：2026-10-26、2026-10-27');

  await act(async () => byLabel(r.root, '负荷单调性，点开看它是什么意思').props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith('/load/monotony');
  await act(async () => byLabel(r.root, '跳跃触地，点开看它是什么意思').props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith('/load/contacts');
  await act(async () => byLabel(r.root, 'RPE 记录，点开看它是什么意思').props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith('/load/rpe');
});

it('says what monotony means, how it is worked out, and its numbers', async () => {
  mockParams = { metric: 'monotony' };
  const r = await render(<LoadMetric />);
  const shown = texts(r.root);
  expect(shown).toContain('这周（2026-10-26 – 2026-11-01）');
  expect(shown).toContain('单调性 = 日均 ÷ 标准差；超过 2 算单调。');
  expect(shown).toContain('合计 540 · 日均 77.1 · 标准差 50.6 · strain 823');
  expect(shown).toContain('5 天有训练。');
  expect(shown).toContain('这是什么意思');
  expect(shown).toContain('Foster 的经验是超过 2 值得留意');
  expect(shown).toContain('依据：Foster 1998（session RPE，周单调性与 strain）');
});

it('reads the week’s jump contacts against the level, and the level is saved on the athlete', async () => {
  mockParams = { metric: 'contacts' };
  const r = await render(<LoadMetric />);
  expect(texts(r.root)).toContain('3 次');
  expect(texts(r.root)).toContain('1 天有跳跃。');
  expect(texts(r.root)).toContain('中级：每节参考 100–120 次，超过 120 次会提醒；下肢有伤时按低一档看。');
  expect(texts(r.root)).toContain('NSCA 按训练水平给每节课的触地参考：初级 80–100、中级 100–120、高级 120–140 次');

  await act(async () => byLabel(r.root, '训练水平选 初级').props.onPress());
  await act(async () => {});
  expect((await getAthlete(mockDb, 1))!.jump_level).toBe('beginner');
  expect(texts(r.root)).toContain('初级：每节参考 80–100 次，超过 100 次会提醒；下肢有伤时按低一档看。');

  await act(async () => byLabel(r.root, '训练水平选 高级').props.onPress());
  await act(async () => {});
  expect((await getAthlete(mockDb, 1))!.jump_level).toBe('advanced');
  expect(texts(r.root)).toContain('高级：每节参考 120–140 次，超过 140 次会提醒；下肢有伤时按低一档看。');
});

it('lists the days without an RPE and leads each into 登记每日负荷 on that day', async () => {
  mockParams = { metric: 'rpe' };
  const r = await render(<LoadMetric />);
  const shown = texts(r.root);
  expect(shown).toContain('5/7');
  expect(shown).toContain('Foster 的建议是课后 30 分钟左右再回忆整节课的 RPE 和时长');
  expect(shown).toContain('2026-10-26 周一');
  expect(shown).toContain('2026-10-27 周二');

  await act(async () =>
    r.root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => t.props.children === '补录 2026-10-26')).props.onPress(),
  );
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/dailyload', params: { date: '2026-10-26' } });
});

it('says so when the metric is not one of the three', async () => {
  mockParams = { metric: 'nope' };
  const r = await render(<LoadMetric />);
  expect(texts(r.root)).toContain('没有这个指标');
});

