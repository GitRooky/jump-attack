import { EXERCISES, exerciseDef, fromLibrary, groupLetter } from '../exercises';
import { BLOCK_PLAN_CODE, exerciseIn } from '../templates';

describe('the exercise library', () => {
  it('lists strength lifts and track-and-field work, alphabetical by code', () => {
    const codes = EXERCISES.map((e) => e.code);
    expect(codes).toEqual([...codes].sort());
    expect(EXERCISES.length).toBeGreaterThan(25);
    expect(codes).toEqual(expect.arrayContaining(['back_squat', 'rdl', 'sprint_20', 'approach_jump', 'hurdle_hop', 'flying_30']));
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('keeps a bodyweight exercise without a bar and marks the loaded ones', () => {
    expect(exerciseDef('pogo')!.loaded).toBeUndefined();
    expect(exerciseDef('back_squat')!.loaded).toBe(true);
    // Every strength lift takes a weight, every jump counts as jumps in the report.
    expect(EXERCISES.filter((e) => e.kind === 'strength').every((e) => e.loaded === true)).toBe(true);
    expect(exerciseDef('box_jump')!.jump).toBe(true);
  });

  it('gives a preset with the library’s defaults, or the athlete’s own numbers', () => {
    const preset = fromLibrary('back_squat')!;
    expect(preset).toMatchObject({ code: 'back_squat', sets: 4, reps: 5, loaded: true });
    expect(fromLibrary('back_squat', 3, 3)).toMatchObject({ sets: 3, reps: 3 });
    expect(fromLibrary('not_an_exercise')).toBeNull();
  });

  it('numbers a hand-picked session A, B, C …', () => {
    expect([0, 1, 25, 26].map(groupLetter)).toEqual(['A', 'B', 'Z', 'A']);
  });

  it('answers for an exercise no template has, so its jumps still count', () => {
    expect(exerciseIn(BLOCK_PLAN_CODE, 'back_squat')).toBeDefined();
    expect(exerciseIn(BLOCK_PLAN_CODE, 'flying_30')).toMatchObject({ code: 'flying_30', kind: 'transfer' });
    expect(exerciseIn('no-such-template', 'nordic')).toMatchObject({ code: 'nordic' });
    expect(exerciseIn(BLOCK_PLAN_CODE, 'nope')).toBeUndefined();
  });
});
