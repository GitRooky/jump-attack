// Drives the home screen's state row, the history tab's touch chart and limiter tiles, and the approach-touch
// history against an in-memory database.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

import { migrate } from '@/db/migrations';
import { recordBodyHeight, recordBodyMass } from '@/db/bodyMass';
import { saveBodyTestDay } from '@/db/bodyTest';
import { saveRecoveryDay } from '@/db/recovery';
import { addTrial, ensureSession, getAthlete, updateAthlete, type Athlete } from '@/db/repo';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { addVbtSet } from '@/db/vbt';
import { addDays, shortDate, toISODate } from '@/domain/dates';
import { TouchChart } from '@/components/TouchChart';
import { TrendChart } from '@/components/TrendChart';

import Home from '../(tabs)/index';
import History from '../(tabs)/history';
import MetricHistory from '../history/[metric]';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), navigate: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
const mockAthlete: { current: Athlete | null } = { current: null };
jest.mock('@/state/athlete', () => ({ useAthlete: () => mockAthlete }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    get router() {
      return mockRouter;
    },
    Link: ({ children }: { children: React.ReactNode }) => children,
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
  };
});

const today = toISODate(new Date());

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

async function press(root: ReactTestInstance, label: string) {
  await act(async () => root.find((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label).props.onPress());
}

/** Presses the node showing `label` as its text: chips and the history rows carry no accessibility label. */
async function pressText(root: ReactTestInstance, label: string) {
  await act(async () =>
    root
      .find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().join('') === label))
      .props.onPress(),
  );
}

async function render(el: React.ReactElement): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  await act(async () => {});
  return r;
}

async function result(metric: string, session: string, values: number[], at?: string) {
  await ensureSession(mockDb, session, 1, metric);
  if (at) await mockDb.runAsync('UPDATE test_session SET started_at = ? WHERE id = ?', at, session);
  for (const value of values) await addTrial(mockDb, { session_id: session, value });
}

async function setAthlete(changes: Partial<Athlete>) {
  await updateAthlete(mockDb, { ...(await getAthlete(mockDb, 1))!, ...changes });
  mockAthlete.current = await getAthlete(mockDb, 1);
}

beforeAll(async () => {
  await migrate(mockDb);
  mockAthlete.current = await getAthlete(mockDb, 1);
});

beforeEach(() => {
  for (const f of Object.values(mockRouter)) f.mockClear();
});

describe('before any test', () => {
  it('asks for a CMJ or recovery data to judge today, at the top of the training modules', async () => {
    const r = await render(<Home />);
    const t = texts(r.root);
    expect(t).toContain('训练\n测一次 CMJ 或记录恢复数据，判断今天的状态');
  });

  it('keeps training and tests apart: training on the home screen, every test behind one row', async () => {
    const r = await render(<Home />);
    const t = texts(r.root);
    const shown = (name: string) => r.root.findAll((n) => n.props.accessibilityLabel === name).length > 0;
    // 训练: the day's state row and 动作负荷.
    expect(t).toContain('动作负荷');
    expect(shown('测试与体测')).toBe(true);
    expect(t).toContain('跳跃 · 速度 · VBT · 恢复 · 体测记录与指标曲线');
    for (const name of ['跳跃测试', '速度训练', 'VBT 训练', '恢复', '体测数据记录', '辅助']) expect(shown(name)).toBe(false);
  });

  it('keeps the history tab empty but tells how to get a touch curve', async () => {
    const r = await render(<History />);
    const t = texts(r.root);
    expect(t).toContain('还没有记录');
    expect(t).toContain('在「我的」填站立摸高，摸高曲线就会出现在这里。');
  });
});

describe('with results', () => {
  beforeAll(async () => {
    await setAthlete({ body_mass_kg: 80, standing_reach_cm: 240 });
    await result('cmj', 'cmj-1', [43], '2026-09-01T10:00:00.000Z');
    await result('cmj', 'cmj-2', [45], '2026-09-15T10:00:00.000Z');
    await result('approach_touch', 'touch-1', [288, 292], '2026-09-15T10:30:00.000Z');
    // 60 kg @ 1.0 m/s and 100 kg @ 0.6 m/s put the 1RM at 130 kg: 1.63× body mass.
    await addVbtSet(mockDb, 1, 'vbt-1', 'vbt_squat', { load: 60, v: 1.0, reps: 3, source: 'manual' });
    await addVbtSet(mockDb, 1, 'vbt-1', 'vbt_squat', { load: 80, v: 0.8, reps: 3, source: 'manual' });
    await addVbtSet(mockDb, 1, 'vbt-1', 'vbt_squat', { load: 100, v: 0.6, reps: 2, source: 'manual' });
    await result('sprint_10', 'sp-1', [1.82], '2026-09-01T11:00:00.000Z');
    await result('sprint_10', 'sp-2', [1.78], '2026-09-15T11:00:00.000Z');
    await ensureSession(mockDb, 'dj-1', 1, 'dj_rsi');
    await addTrial(mockDb, { session_id: 'dj-1', value: 1.6, detail: { box_cm: 40, contact_ms: 230, height_cm: 30 } });
  });

  it('says how far a poor day relaxes the strength targets, and opens today’s training', async () => {
    // A short night with a low sleep score: a poor day.
    for (let i = 5; i >= 1; i--) await saveRecoveryDay(mockDb, 1, { date: addDays(today, -i), sleep: 7.5, sleepScore: 78 });
    await saveRecoveryDay(mockDb, 1, { date: today, sleep: 5, sleepScore: 55 });

    const r = await render(<Home />);
    expect(texts(r.root)).toContain('今天状态差 · 力量达标线放宽 10%');
    await press(r.root, '今日状态');
    expect(mockRouter.push).toHaveBeenCalledWith('/train');
  });

  it('leads the history tab with touch height and the three limiter tiles', async () => {
    const r = await render(<History />);
    const t = texts(r.root);
    // The mean of 288 and 292: 320 − 290 = 30.
    expect(t).toContain('离扣篮线还差 30.0 cm');
    expect(r.root.findByProps({ accessibilityRole: 'image' }).props.accessibilityLabel).toBe('摸高趋势，助跑实测 1 次，原地估算 2 次，扣篮线 320 cm');
    expect(t).toContain('1.63×');
    expect(t).toContain('深蹲 ÷ 体重 · 目标 2.0×');
    expect(t).toContain('跳深 RSI · 目标 2.0');
    expect(t).toContain('1.78 s');
    expect(t).toContain('10 m 冲刺 · −0.04 s');
    // Every other metric is still listed below.
    expect(t).toContain('CMJ 反向跳');

    await press(r.root, '摸高历史');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/history/[metric]', params: { metric: 'approach_touch' } });
    await press(r.root, '反应');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/history/[metric]', params: { metric: 'dj_rsi' } });
  });

  it('draws the dunk line on the approach-touch history, at the athlete’s own rim and clearance', async () => {
    await setAthlete({ dunk_clearance_cm: 20 });
    mockParams = { metric: 'approach_touch' };
    const r = await render(<MetricHistory />);
    expect(texts(r.root)).toContain('离扣篮线 325 cm 还差 35.0 cm');
    expect(texts(r.root)).toContain('最好 2 跳均值');
    expect(texts(r.root)).toContain('扣篮线 325');
  });

  it('reads the home tester and the touch curve against the target the athlete set', async () => {
    await setAthlete({ dunk_clearance_cm: null, target_touch_cm: 330 });
    // The average touch is 290 cm: 330 − 320 below the target, with the dunk line kept as the smaller mark.
    const home = texts((await render(<Home />)).root);
    expect(home).toContain('目标 330');
    expect(home).toContain('离目标还差');
    expect(home).toContain('扣篮线 320');

    const history = await render(<History />);
    expect(texts(history.root)).toContain('离目标还差 40.0 cm');
    expect(history.root.findByProps({ accessibilityRole: 'image' }).props.accessibilityLabel).toBe('摸高趋势，助跑实测 1 次，原地估算 2 次，目标 330 cm');

    mockParams = { metric: 'approach_touch' };
    const metric = texts((await render(<MetricHistory />)).root);
    expect(metric).toContain('离目标 330 cm 还差 40.0 cm');
    expect(metric).toContain('目标 330');

    await setAthlete({ target_touch_cm: null });
    expect(texts((await render(<History />)).root)).toContain('离扣篮线还差 30.0 cm');
  });
});

describe('after a wall-reading calibration', () => {
  it('moves the standing estimates onto the wall scale', async () => {
    // Filmed touch: 240 reach + 50 cm flight-time jump = 290 from video, the wall read 300, so the offset is 10 cm.
    await ensureSession(mockDb, 'touch-2', 1, 'approach_touch');
    await mockDb.runAsync('UPDATE test_session SET started_at = ? WHERE id = ?', '2026-09-20T10:00:00.000Z', 'touch-2');
    await addTrial(mockDb, { session_id: 'touch-2', value: 300, detail: { source: 'video', jump_cm: 50, standing_reach_cm: 240, touched_cm: 300 } });

    const r = await render(<History />);
    // CMJ 43 and 45: 240 + 43 + 10 and 240 + 45 + 10.
    expect(r.root.findByType(TouchChart).props.standing.map((p: { value: number }) => p.value)).toEqual([293, 295]);
  });
});

describe('a sprint timed another way', () => {
  it('shows the new time on the speed tile without a change against the filmed ones', async () => {
    await ensureSession(mockDb, 'sp-hand', 1, 'sprint_10');
    await mockDb.runAsync('UPDATE test_session SET started_at = ? WHERE id = ?', '2026-09-25T11:00:00.000Z', 'sp-hand');
    await addTrial(mockDb, { session_id: 'sp-hand', value: 1.6, detail: { source: 'manual', timing: 'stopwatch' } });

    const t = texts((await render(<History />)).root);
    expect(t).toContain('1.60 s');
    expect(t).not.toContain('10 m 冲刺 · −0.18 s');
    expect(t).toContain('10 m 冲刺 · 秒表计时');
  });
});

describe('without a profile yet', () => {
  it('shows the body row empty and points at 我的', async () => {
    const r = await render(<Home />);
    const t = texts(r.root);
    expect(r.root.findAll((n) => n.props.accessibilityLabel === '身高、体重和站立摸高').length).toBeGreaterThan(0);
    expect(t).toContain('还没有填的，在「我的」里补上。');
  });
});

describe('the body row on the home screen', () => {
  beforeAll(async () => {
    await setAthlete({ height_cm: 178, body_mass_kg: 80, standing_reach_cm: 240 });
  });

  it('shows the height, weight and standing reach the app is reading from', async () => {
    const r = await render(<Home />);
    const t = texts(r.root);
    // 身高, 体重, 站立摸高 in one row: 178 cm, 80 kg, 240 cm.
    expect(t).toContain('身高\n178\ncm');
    expect(t).toContain('体重\n80\nkg');
    expect(t).toContain('站立摸高\n240\ncm');
    expect(t).not.toContain('还没有填的，在「我的」里补上。');
  });
});

describe('身高 and 体重 in the history tab', () => {
  beforeAll(async () => {
    await recordBodyMass(mockDb, 1, 79.5, addDays(today, -30));
    await recordBodyMass(mockDb, 1, 78, today);
    await recordBodyHeight(mockDb, 1, 178, addDays(today, -30));
    await recordBodyHeight(mockDb, 1, 179, today);
  });

  it('lists both with their latest reading, and opens the same metric page', async () => {
    const r = await render(<History />);
    const t = texts(r.root);
    expect(t).toContain('身高');
    expect(t).toContain('179.0');
    expect(t).toContain('体重');
    expect(t).toContain('78.0');
    await pressText(r.root, '身高');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/history/[metric]', params: { metric: 'height' } });
  });

  it('draws each trend on its own metric page', async () => {
    mockParams = { metric: 'height' };
    const r = await render(<MetricHistory />);
    expect(r.root.findByType(TrendChart).props.points.map((p: { value: number }) => p.value)).toEqual([178, 179]);
    await act(async () => r.unmount());

    mockParams = { metric: 'body_mass' };
    const w = await render(<MetricHistory />);
    expect(w.root.findByType(TrendChart).props.points.map((p: { value: number }) => p.value)).toEqual([79.5, 78]);
    await act(async () => w.unmount());
  });
});

describe('体测 numbers in the history tab', () => {
  beforeAll(async () => {
    await saveBodyTestDay(mockDb, 1, addDays(today, -60), { bt_bench_1rm: 140 });
    await saveBodyTestDay(mockDb, 1, addDays(today, -25), { bt_bench_1rm: 142.5, bt_ht_rsi: 1.43 });
    await saveBodyTestDay(mockDb, 1, today, { bt_bench_1rm: 145, bt_ht_rsi: 1.55 });
  });

  it('lists every body-test metric with its latest reading, and opens the same metric page', async () => {
    const r = await render(<History />);
    const t = texts(r.root);
    expect(t).toContain('体测');
    expect(t).toContain('卧推 1RM');
    expect(t).toContain('3 次记录');
    expect(t).toContain('连续直腿跳 RSI');
    expect(t).toContain('2 次记录');
    // Each row says the day it was last measured — the year and all, the way the 测试 page writes it.
    expect(t).toContain(`3 次记录 · 最近 ${shortDate(today)}`);
    expect(t).toContain(`2 次记录 · 最近 ${shortDate(today)}`);
    await press(r.root, '卧推 1RM');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/history/[metric]', params: { metric: 'bt_bench_1rm' } });
  });

  it('draws the metric’s own numbers on its page, with the change and every reading listed', async () => {
    mockParams = { metric: 'bt_bench_1rm' };
    const r = await render(<MetricHistory />);
    const chart = r.root.findByType(TrendChart);
    expect(chart.props.points.map((p: { value: number }) => p.value)).toEqual([140, 142.5, 145]);
    const t = texts(r.root);
    expect(t).toContain('3 次记录');
    expect(t).toContain('140.0 kg → 145.0 kg');
    expect(t).toContain('多了 5.0 kg');
    expect(t).toContain('相对第一次 3.6%');
    expect(t).toContain('最好的一次 145.0 kg。');
    // Newest first: today's 145 (+2.5 on 142.5), then 142.5 (+2.5 on 140), then 140 with nothing before it.
    expect(t).toContain('145.0 kg');
    expect(t).toContain('+2.5');
    await act(async () => r.unmount());
  });

  it('narrows to the chosen stretch of days, and says so when nothing is inside it', async () => {
    mockParams = { metric: 'bt_bench_1rm' };
    const r = await render(<MetricHistory />);
    // 最近 30 天: the reading 60 days ago drops out.
    await pressText(r.root, '最近 30 天');
    expect(r.root.findByType(TrendChart).props.points.map((p: { value: number }) => p.value)).toEqual([142.5, 145]);
    mockParams = { metric: 'bt_keiser_squat_power' };
    const empty = await render(<MetricHistory />);
    expect(texts(empty.root)).toContain('这段区间里没有记录');
    await act(async () => r.unmount());
    await act(async () => empty.unmount());
  });

  it('still says 找不到这个指标 for a code that is neither a metric nor a body test', async () => {
    mockParams = { metric: 'not_a_metric' };
    const r = await render(<MetricHistory />);
    expect(texts(r.root)).toContain('找不到这个指标');
    await act(async () => r.unmount());
  });
});
