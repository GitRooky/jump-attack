// 笔记: what the athlete wants to remember about one exercise. A tap on the line opens the box, the 保存 beside it
// writes the note, an empty one clears it — and the note belongs to the exercise, so the workout screen and 自排课 read
// the same line.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';

import { migrate } from '@/db/migrations';
import { listExerciseNotes } from '@/db/notes';
import { listDaySessions, saveDaySession } from '@/db/sessions';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { startPlan, startWorkout } from '@/db/training';
import { toISODate } from '@/domain/dates';
import type { Prescription } from '@/domain/plan';

import SessionEdit from '../session/edit';
import WorkoutScreen from '../workout/[date]';

const mockDb = openMemoryDb();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
const mockAthlete = { current: { id: 1, name: '我自己' } };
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

// Monday 2026-10-19, 10:00: session A, whose first item is 深蹲跳. Only Date is faked.
jest.useFakeTimers({
  now: new Date(2026, 9, 19, 10),
  doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
});
const today = toISODate(new Date());

const mounted: ReactTestRenderer[] = [];

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

const byLabel = (root: ReactTestInstance, label: string) => root.find((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label);
const noteBox = (root: ReactTestInstance, label: string) => root.findAll((n) => n.type === TextInput && n.props.accessibilityLabel === label)[0];

async function render(node: React.ReactElement): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(node);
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
        // already unmounted
      }
    });
  }
});

beforeAll(async () => {
  await migrate(mockDb);
  await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: today, weekdays: [1, 3, 5] });
  const plan = await mockDb.getFirstAsync<{ id: number }>('SELECT id FROM plan');
  await startWorkout(mockDb, { planId: plan!.id, date: today, sessionCode: 'A', readiness: 'unknown', cmjDrop: null, adjustments: [] });
  mockParams = { date: today };
});

it('writes a note about an exercise on the workout screen, and clears it again', async () => {
  const r = await render(<WorkoutScreen />);
  // Nothing written yet: the line under the cue asks for one.
  expect(texts(r.root)).toContain('点这里写注意事项');
  expect(noteBox(r.root, '深蹲跳 的笔记内容')).toBeUndefined();

  await act(async () => byLabel(r.root, '深蹲跳 的笔记').props.onPress());
  // The tap opened the box; what is typed is kept by the 保存 beside it, not by anything else on the screen.
  await act(async () => noteBox(r.root, '深蹲跳 的笔记内容').props.onChangeText('起跳时手臂摆到最高'));
  await act(async () => byLabel(r.root, '保存 深蹲跳 的笔记').props.onPress());
  await act(async () => {});

  expect((await listExerciseNotes(mockDb, 1)).squat_jump).toBe('起跳时手臂摆到最高');
  expect(texts(r.root)).toContain('起跳时手臂摆到最高');
  expect(noteBox(r.root, '深蹲跳 的笔记内容')).toBeUndefined();

  // Opened again: the box holds what was saved. An empty note clears it, and the line asks again.
  await act(async () => byLabel(r.root, '深蹲跳 的笔记').props.onPress());
  expect(noteBox(r.root, '深蹲跳 的笔记内容').props.value).toBe('起跳时手臂摆到最高');
  await act(async () => noteBox(r.root, '深蹲跳 的笔记内容').props.onChangeText('  '));
  await act(async () => byLabel(r.root, '保存 深蹲跳 的笔记').props.onPress());
  await act(async () => {});
  expect((await listExerciseNotes(mockDb, 1)).squat_jump).toBeUndefined();
  expect(texts(r.root)).not.toContain('起跳时手臂摆到最高');
  expect(texts(r.root)).toContain('点这里写注意事项');
});

it('reads the same note in 自排课, where the exercise is arranged', async () => {
  const item: Prescription = { code: 'squat_jump', name: '深蹲跳', kind: 'plyo', sets: 3, reps: 5, group: 'A' };
  await saveDaySession(mockDb, 1, today, { name: '力量', focus: '下肢', items: [item] });
  const row = (await listDaySessions(mockDb, 1, today))[0];
  mockParams = { date: today, id: String(row.id) };
  const r = await render(<SessionEdit />);

  // Written here: the same note the workout screen reads for the exercise.
  await act(async () => byLabel(r.root, '深蹲跳 的笔记').props.onPress());
  await act(async () => noteBox(r.root, '深蹲跳 的笔记内容').props.onChangeText('落地时膝盖对准脚尖'));
  await act(async () => byLabel(r.root, '保存 深蹲跳 的笔记').props.onPress());
  await act(async () => {});
  expect((await listExerciseNotes(mockDb, 1)).squat_jump).toBe('落地时膝盖对准脚尖');
  expect(texts(r.root)).toContain('落地时膝盖对准脚尖');
});
