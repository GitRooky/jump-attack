// 训练 tab's session list: each exercise line reads its load off the day's sets, else the weight the item was set up
// with, else 自重 — or 负重 for an exercise that takes a bar and has no number on file yet.
import { Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import type { LoggedSet, Prescription } from '@/domain/plan';

import { SessionItems } from '../training';

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

const squat: Prescription = { code: 'back_squat', name: '杠铃后蹲', kind: 'strength', sets: 4, reps: 5, loaded: true };
const press: Prescription = { code: 'overhead_press', name: '肩上推举', kind: 'strength', sets: 4, reps: 5, loaded: true, loadKg: 12.5 };
const pogo: Prescription = { code: 'pogo', name: 'Pogo 跳', kind: 'plyo', sets: 3, reps: 10 };
const top: Prescription = { code: 'Medball toss', name: 'Medball toss', kind: 'accessory', sets: 3, reps: 8, loaded: true, loadKg: 2.27 };

const set = (code: string, kg: number | null): LoggedSet => ({ exercise_code: code, set_no: 1, reps: 5, load_kg: kg, rpe: null });

function render(sets: LoggedSet[]): ReactTestRenderer {
  let r!: ReactTestRenderer;
  act(() => {
    r = create(<SessionItems session={{ code: 'S', name: 'Session 1', focus: '', items: [squat, press, pogo, top] }} sets={sets} />);
  });
  return r;
}

it('reads a logged weight, else the starting weight the item was set up with, else 自重', () => {
  // Nothing logged yet: the weights the athlete wrote on the items, not 自重.
  const before = render([]);
  expect(texts(before.root)).toContain('4 × 5 · 自重');
  expect(texts(before.root)).toContain('4 × 5 · 12.5 kg');
  expect(texts(before.root)).toContain('3 × 10 · 自重');
  expect(texts(before.root)).toContain('3 × 8 · 2.27 kg');
  act(() => before.unmount());

  // A set logged with a heavier weight: the log wins over the starting weight.
  const after = render([set('overhead_press', 15), set('back_squat', 100)]);
  expect(texts(after.root)).toContain('4 × 5 · 15 kg');
  expect(texts(after.root)).toContain('4 × 5 · 100 kg');
  act(() => after.unmount());
});
