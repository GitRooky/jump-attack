import { EXERCISES, CUSTOM_NAME_MAX, canToggleLoad, customItem, exerciseByName, exerciseDef, fromLibrary, groupLetter } from '../exercises';
import { isLoaded } from '../plan';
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

  it('turns a name of the athlete’s own into an item of its own, bodyweight unless it takes a weight', () => {
    // The name is the code, so the set log, 动作负荷 and the history all read it by that name.
    expect(customItem('  地雷杆侧向弓步  ')).toEqual({ code: '地雷杆侧向弓步', name: '地雷杆侧向弓步', kind: 'accessory', sets: 3, reps: 8 });
    expect(customItem('Keiser 小腿推', { loaded: true })).toMatchObject({ code: 'Keiser 小腿推', kind: 'accessory', loaded: true });
    expect(customItem('Keiser 小腿推', { loaded: true, sets: 4, reps: 10 })).toMatchObject({ sets: 4, reps: 10 });
    expect(isLoaded(customItem('地雷杆侧向弓步')!)).toBe(false);
    expect(isLoaded(customItem('Keiser 小腿推', { loaded: true })!)).toBe(true);
    expect(customItem('   ')).toBeNull();
    // A name that is far too long is cut to what a row can hold.
    expect(customItem('x'.repeat(80))!.code).toHaveLength(CUSTOM_NAME_MAX);

    // A name the library already has is that exercise, so one log and one demo serve both.
    expect(customItem('杠铃后蹲')).toMatchObject({ code: 'back_squat', kind: 'strength', loaded: true });
    expect(customItem('back_squat')).toMatchObject({ code: 'back_squat' });
    expect(customItem('POGO 跳')).toMatchObject({ code: 'pogo' });
    expect(exerciseByName('no such exercise')).toBeUndefined();
  });

  it('keeps the weight, the height or the distance written beside a new name as the item’s starting point', () => {
    expect(customItem('Keiser 小腿推', { loaded: true, loadKg: 20 })).toMatchObject({ loaded: true, loadKg: 20 });
    // A weight alone makes the item loaded.
    expect(customItem('高拉 2', { loadKg: 60 })).toMatchObject({ loaded: true, loadKg: 60 });
    expect(customItem('两步跳', { heightCm: 76.2 })).toMatchObject({ name: '两步跳', heightCm: 76.2 });
    expect(customItem('跨步跳 2', { distanceCm: 250 })).toMatchObject({ distanceCm: 250 });
    // The numbers ride along when the name is one the library has.
    expect(customItem('跨步跳', { distanceCm: 250 })).toMatchObject({ code: 'bound', distanceCm: 250 });
    // A height or a distance nobody could jump is dropped, and an item is measured one way or the other, not both.
    expect(customItem('跳箱 2', { heightCm: 900 })).not.toHaveProperty('heightCm');
    expect(customItem('跳远 2', { distanceCm: 9000 })).not.toHaveProperty('distanceCm');
    expect(customItem('写了两样', { heightCm: 60, distanceCm: 300 })).not.toHaveProperty('heightCm');
    expect(customItem('写了两样', { heightCm: 60, distanceCm: 300 })).not.toHaveProperty('distanceCm');
  });

  it('lets anything but a strength lift be switched between bodyweight and loaded', () => {
    expect(canToggleLoad(exerciseDef('back_squat')!)).toBe(false);
    expect(canToggleLoad(exerciseDef('squat_jump')!)).toBe(true);
    expect(canToggleLoad(customItem('地雷杆侧向弓步')!)).toBe(true);
  });

  it('answers for an exercise no template has, so its jumps still count', () => {
    expect(exerciseIn(BLOCK_PLAN_CODE, 'back_squat')).toBeDefined();
    expect(exerciseIn(BLOCK_PLAN_CODE, 'flying_30')).toMatchObject({ code: 'flying_30', kind: 'transfer' });
    expect(exerciseIn('no-such-template', 'nordic')).toMatchObject({ code: 'nordic' });
    expect(exerciseIn(BLOCK_PLAN_CODE, 'nope')).toBeUndefined();
  });
});
