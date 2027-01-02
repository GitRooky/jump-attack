// A day arranged by the athlete: several sessions on one day, each built from a template or by hand, saved as a
// template, edited and deleted — driven through the training tab, the template picker and the session editor.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text, TextInput } from 'react-native';

import { migrate } from '@/db/migrations';
import { Chip } from '@/components/ui';
import { listSessionLoads } from '@/db/load';
import { listDaySessions, listSessionTemplates, saveDaySession, saveSessionTemplate } from '@/db/sessions';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { startPlan } from '@/db/training';
import { addDays, toISODate } from '@/domain/dates';
import type { Prescription } from '@/domain/plan';

import Train from '../(tabs)/train';
import SessionEdit from '../session/edit';
import SessionTemplates from '../session/templates';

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

const lift = (code: string, group: string, sets = 4): Prescription => ({ code, name: code, kind: 'strength', sets, reps: 5, loaded: true, group });

const strength = { name: '力量', focus: '下肢', items: [lift('back_squat', 'A'), lift('rdl', 'A'), lift('cmj', 'B', 3)] };
const track = { name: '田径', focus: '起跳', items: [lift('approach_run', 'A', 6)] };

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

/** The first pressable with this label (a day with two sessions has two of each). */
function byLabel(root: ReactTestInstance, label: string): ReactTestInstance {
  return root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label)[0];
}

function pressableWithText(root: ReactTestInstance, label: string): ReactTestInstance {
  return root.find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().includes(label)));
}

/** Drags a row by its handle: a row ROW_H high, so a drag of that many pixels is one place up or down. */
const ROW_H = 60;
async function drag(root: ReactTestInstance, label: string, dy: number) {
  const handle = root.find((n) => n.props.accessibilityLabel === label && typeof n.props.onResponderGrant === 'function');
  // The row the handle sits in is what a drag is measured in, and the layout is what says how tall it is.
  let row: ReactTestInstance | null = handle.parent;
  while (row && typeof row.props.onLayout !== 'function') row = row.parent;
  await act(async () => row!.props.onLayout({ nativeEvent: { layout: { height: ROW_H } } }));
  await act(async () => handle.props.onResponderGrant({ nativeEvent: { pageY: 200 } }));
  await act(async () => handle.props.onResponderMove({ nativeEvent: { pageY: 200 + dy } }));
  await act(async () => handle.props.onResponderRelease({ nativeEvent: { pageY: 200 + dy } }));
  await act(async () => {});
}

async function render(el: React.ReactElement): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  await act(async () => {});
  return r;
}

/** Answers the confirm dialog the way a tap on its destructive button would. */
function confirmDestructive() {
  return jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    buttons?.find((b) => b.style === 'destructive')?.onPress?.();
  });
}

beforeAll(async () => {
  await migrate(mockDb);
  await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: monday, weekdays: [2, 4, 6] });
});

beforeEach(() => {
  for (const f of Object.values(mockRouter)) f.mockClear();
  mockParams = { date: today };
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('shows the plan’s own session on a day the athlete arranged nothing, with a way to add one', async () => {
  const r = await render(<Train />);
  const shown = texts(r.root);
  expect(shown).toContain('开始训练');
  expect(shown).toContain('＋ 加一节课（自排这天的训练）');
  expect(shown).not.toContain('自排的一节课');
  await pressableWithText(r.root, '＋ 加一节课（自排这天的训练）').props.onPress();
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/session/templates', params: { date: today } });
  await act(async () => r.unmount());
});

it('trains both sessions of a day arranged by the athlete, numbered A1, A2, B1', async () => {
  await saveDaySession(mockDb, 1, today, strength);
  await saveDaySession(mockDb, 1, today, track);
  const r = await render(<Train />);
  const shown = texts(r.root);
  expect(shown).toContain('自排的 2 节课');
  expect(shown).toContain('力量');
  expect(shown).toContain('田径');
  expect(shown).toContain('A1 · back_squat');
  expect(shown).toContain('A2 · rdl');
  expect(shown).toContain('B1 · cmj');
  expect(shown).toContain('＋ 再加一节课');
  expect(shown).toContain('恢复按计划');
  await act(async () => r.unmount());
});

it('saves a day’s session as a template and deletes another session of the day', async () => {
  const r = await render(<Train />);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await act(async () => byLabel(r.root, '存为模版').props.onPress());
  await act(async () => {});
  expect((await listSessionTemplates(mockDb, 1)).map((t) => t.name)).toEqual(['力量']);
  expect(alert).toHaveBeenCalledWith('存为模版了', expect.stringContaining('力量'));

  confirmDestructive();
  await act(async () => byLabel(r.root, '删除这节课').props.onPress());
  await act(async () => {});
  expect((await listDaySessions(mockDb, 1, today)).map((s) => s.name)).toEqual(['田径']);
  await act(async () => r.unmount());
});

it('puts my templates and the plan’s session on the day from the picker', async () => {
  await saveSessionTemplate(mockDb, 1, track);
  const r = await render(<SessionTemplates />);
  const shown = texts(r.root);
  expect(shown).toContain('我的模版');
  expect(shown).toContain('按计划的这节课');
  await act(async () => byLabel(r.root, '用模版田径').props.onPress());
  await act(async () => {});
  const day = await listDaySessions(mockDb, 1, today);
  expect(day.filter((s) => s.items.some((p) => p.code === 'approach_run'))).toHaveLength(2);
  expect(mockRouter.back).toHaveBeenCalled();
  await act(async () => r.unmount());
});

it('keeps the plan’s session when the first session is added to a day that followed the plan', async () => {
  // Thursday, a plan day with nothing arranged on it yet.
  const thursday = addDays(today, 2);
  mockParams = { date: thursday };
  const r = await render(<SessionTemplates />);
  await act(async () => byLabel(r.root, '用模版田径').props.onPress());
  await act(async () => {});
  const day = await listDaySessions(mockDb, 1, thursday);
  expect(day).toHaveLength(2);
  expect(day[0].name).not.toBe('田径');
  expect(day[1].name).toBe('田径');
  await act(async () => r.unmount());
});

it('adds a blank session written by hand to a plan day without dropping the plan’s session', async () => {
  const saturday = addDays(today, 4);
  mockParams = { date: saturday, fresh: '1' };
  const r = await render(<SessionEdit />);
  await act(async () => pressableWithText(r.root, '＋ 加动作').props.onPress());
  await act(async () => byLabel(r.root, '加入 跳箱').props.onPress());
  await act(async () => pressableWithText(r.root, '保存').props.onPress());
  await act(async () => {});
  const day = await listDaySessions(mockDb, 1, saturday);
  expect(day).toHaveLength(2);
  expect(day[1].items.map((p) => [p.code, p.group])).toEqual([['box_jump', 'A']]);
  await act(async () => r.unmount());
});

it('edits one session’s content: sets, a block letter and a new exercise from the library', async () => {
  const rows = await listDaySessions(mockDb, 1, today);
  const target = rows[rows.length - 1];
  mockParams = { date: today, id: String(target.id) };
  const r = await render(<SessionEdit />);

  const sets = r.root.findAllByType(TextInput).filter((i) => String(i.props.accessibilityLabel ?? '').endsWith(' 的组数'));
  await act(async () => sets[0].props.onChangeText('6'));
  // A tap on a row's letter opens the whole set of blocks; pick B so A1 and A2 can sit together.
  await act(async () => byLabel(r.root, 'approach_run 的环节（点开换）').props.onPress());
  expect(texts(r.root)).toContain('放到哪个环节：');
  await act(async () => byLabel(r.root, '把 approach_run 放到 B 环节').props.onPress());
  await act(async () => pressableWithText(r.root, '＋ 加动作').props.onPress());
  await act(async () => byLabel(r.root, '加入 保加利亚分腿蹲').props.onPress());
  await act(async () => pressableWithText(r.root, '保存').props.onPress());
  await act(async () => {});

  const saved = (await listDaySessions(mockDb, 1, today)).find((s) => s.id === target.id);
  expect(saved?.items.map((p) => [p.code, p.sets, p.group])).toEqual([
    ['approach_run', 6, 'B'],
    ['split_squat', 3, 'A'],
  ]);
  expect(mockRouter.back).toHaveBeenCalled();
  await act(async () => r.unmount());
});

it('adds an exercise of the athlete’s own to a session, taking a weight', async () => {
  // Sunday: a rest day of the plan, so the day holds only the session written here.
  const sunday = addDays(today, 5);
  mockParams = { date: sunday, fresh: '1' };
  const r = await render(<SessionEdit />);
  await act(async () => pressableWithText(r.root, '＋ 加动作').props.onPress());
  const name = r.root.find((n) => n.props.accessibilityLabel === '自定义动作名' && typeof n.props.onChangeText === 'function');
  const box = (label: string) => r.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onChangeText === 'function')[0];
  await act(async () => name.props.onChangeText('Keiser 小腿推'));
  await act(async () => byLabel(r.root, '新动作负重').props.onPress());
  await act(async () => box('新动作起始重量（kg）').props.onChangeText('25'));
  await act(async () => byLabel(r.root, '新动作距离').props.onPress());
  await act(async () => box('新动作距离（cm）').props.onChangeText('250'));
  await act(async () => byLabel(r.root, '加入自定义动作').props.onPress());
  // The row carries the load switch, so the weight is typed in when the sets are logged; what it starts at is on the
  // row: the distance in the caption, the weight in a kg box of its own.
  expect(r.root.findAllByType(Chip).find((c) => c.props.accessibilityLabel === 'Keiser 小腿推 负重')!.props.selected).toBe(true);
  expect(texts(r.root)).toContain('距离 250 cm');
  const kgBox = (name: string) => r.root.findAll((n) => n.props.accessibilityLabel === `${name} 的起始重量（kg）` && typeof n.props.onChangeText === 'function')[0];
  expect(kgBox('Keiser 小腿推').props.value).toBe('25');
  // 负重 可以在这里随时改：把 25 改成 30，存下来的起点就是 30。
  await act(async () => kgBox('Keiser 小腿推').props.onChangeText('30'));

  await act(async () => pressableWithText(r.root, '保存').props.onPress());
  await act(async () => {});
  const day = await listDaySessions(mockDb, 1, sunday);
  expect(day).toHaveLength(1);
  expect(day[0].items).toEqual([
    expect.objectContaining({
      code: 'Keiser 小腿推',
      name: 'Keiser 小腿推',
      kind: 'accessory',
      sets: 3,
      reps: 8,
      loaded: true,
      loadKg: 30,
      distanceCm: 250,
      group: 'A',
    }),
  ]);
  await act(async () => r.unmount());
});


it('changes a session’s RPE and minutes from the editor, and the day’s load follows', async () => {
  const rows = await listDaySessions(mockDb, 1, today);
  const target = rows[0];
  mockParams = { date: today, id: String(target.id) };
  const r = await render(<SessionEdit />);

  // The session's own load: the same 0–10 scale and minutes box the workout screen asks with, here any time.
  await act(async () =>
    r.root.find((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === '整节课多累（RPE） 8 分').props.onPress(),
  );
  const minutes = r.root.findAll((n) => n.type === TextInput && n.props.accessibilityLabel === '这节课的训练时长（分钟）')[0];
  await act(async () => minutes.props.onChangeText('55'));
  expect(texts(r.root)).toContain('这节负荷 440（RPE × 分钟）');

  await act(async () => pressableWithText(r.root, '保存').props.onPress());
  await act(async () => {});
  expect((await listDaySessions(mockDb, 1, today)).find((s) => s.id === target.id)).toMatchObject({ rpe: 8, minutes: 55 });
  // 登记每日负荷 and the load curves read the same row.
  expect((await listSessionLoads(mockDb, 1)).find((l) => l.date === today)).toMatchObject({ rpe: 8, minutes: 55 });
  await act(async () => r.unmount());
});


it('drags an exercise by its handle, and the saved session keeps the new order', async () => {
  // Friday is a rest day of the plan, so the day holds only the session written here.
  const friday = addDays(today, 3);
  mockParams = { date: friday, fresh: '1' };
  const r = await render(<SessionEdit />);
  await act(async () => pressableWithText(r.root, '＋ 加动作').props.onPress());
  for (const name of ['跳箱', '深蹲跳', '北欧腿弯举']) {
    await act(async () => byLabel(r.root, `加入 ${name}`).props.onPress());
  }
  // 深蹲跳 is the second row: dragging it one row height up puts it first.
  await drag(r.root, '拖动 深蹲跳 调整顺序', -ROW_H);
  await act(async () => pressableWithText(r.root, '保存').props.onPress());
  await act(async () => {});
  const day = await listDaySessions(mockDb, 1, friday);
  // The order follows the drag; each keeps the block letter it was given (深蹲跳 is B).
  expect(day[0].items.map((p) => [p.code, p.group])).toEqual([
    ['squat_jump', 'B'],
    ['box_jump', 'A'],
    ['nordic', 'C'],
  ]);
  await act(async () => r.unmount());
});

it('writes 负重 / 自重 on every exercise — in the library and in the session, strength lifts included', async () => {
  // Monday is a rest day of the plan: the day holds only the session written here.
  const day = addDays(today, 6);
  mockParams = { date: day, fresh: '1' };
  const r = await render(<SessionEdit />);
  await act(async () => pressableWithText(r.root, '＋ 加动作').props.onPress());

  // The library rows say what each exercise is: kind, 负重 or 自重 bw, and the dose.
  expect(texts(byLabel(r.root, '加入 肩上推举'))).toContain('力量 · 负重 · 3 × 5');
  expect(texts(byLabel(r.root, '加入 跳箱'))).toContain('跳跃 · 自重 bw · 4 × 4');

  await act(async () => byLabel(r.root, '加入 肩上推举').props.onPress());
  await act(async () => byLabel(r.root, '加入 跳箱').props.onPress());
  const loadChip = (name: string) => r.root.findAllByType(Chip).find((c) => c.props.accessibilityLabel === `${name} 负重`)!;
  // 肩上推举 is a lift: 负重, and nothing to switch; 跳箱 is bodyweight and can be switched to 负重.
  expect(loadChip('肩上推举').props.selected).toBe(true);
  expect(loadChip('肩上推举').props.onPress).toBeUndefined();
  expect(loadChip('跳箱').props.selected).toBe(false);
  expect(typeof loadChip('跳箱').props.onPress).toBe('function');
  await act(async () => r.unmount());
});


