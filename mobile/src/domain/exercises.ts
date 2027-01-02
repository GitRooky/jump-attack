import { localized } from '@/i18n';

import { MEASURE_MAX_CM } from './measures';
import type { Prescription } from './plan';

/**
 * The exercises the athlete can pick for a session by hand: strength lifts and the track-and-field work that goes
 * with jumping. Each one is a `Prescription` with default sets and reps; the athlete's own numbers replace them, and a
 * lift with no weight to add (a jump, a sprint drill) stays bodyweight — `loaded` marks the ones that take a bar.
 * Order is the code's, which is its English name in snake_case, so the list reads the same in both languages.
 */

export type ExerciseDef = Prescription & {
  /** Bodyweight work: no weight is added, the set is logged at 0 kg. */
  bw?: boolean;
};

const ex = (def: ExerciseDef): ExerciseDef => def;

/** The library, alphabetical by code (its English name). */
export const EXERCISES: ExerciseDef[] = localized<ExerciseDef[]>(
  [
    ex({ code: 'a_skip', name: 'A-skip', kind: 'technique', sets: 3, reps: 20, bw: true, cue: '小步幅高频率，前脚掌落地' }),
    ex({ code: 'ankle_hop', name: '踝跳', kind: 'reactive', sets: 3, reps: 20, bw: true, jump: true, cue: '膝盖几乎不弯，只靠脚踝弹' }),
    ex({ code: 'approach_jump', name: '助跑摸高', kind: 'transfer', sets: 5, reps: 3, intense: true, jump: true, bw: true, cue: '3–5 步助跑，全力起跳摸高，每次休息 1 分钟' }),
    ex({ code: 'approach_run', name: '助跑起跳练习', kind: 'technique', sets: 4, reps: 3, jump: true, bw: true, cue: '最后两步一长一短，先求节奏不求高度' }),
    ex({ code: 'b_skip', name: 'B-skip', kind: 'technique', sets: 3, reps: 20, bw: true }),
    ex({ code: 'back_extension', name: '山羊挺身', kind: 'accessory', sets: 3, reps: 10, bw: true }),
    ex({ code: 'back_squat', name: '杠铃后蹲', kind: 'strength', sets: 4, reps: 5, rpe: 8, loaded: true, cue: '大重量，每次下到大腿平行' }),
    ex({ code: 'bench_press', name: '卧推', kind: 'strength', sets: 3, reps: 5, rpe: 8, loaded: true }),
    ex({ code: 'bound', name: '跨步跳', kind: 'reactive', sets: 3, reps: 12, perSide: true, bw: true, jump: true, cue: '左右连续跨步，落地即起' }),
    ex({ code: 'box_jump', name: '跳箱', kind: 'plyo', sets: 4, reps: 4, bw: true, jump: true, cue: '落在箱上要轻，走下来不跳下来' }),
    ex({ code: 'calf_raise', name: '单腿提踵', kind: 'accessory', sets: 3, reps: 12, perSide: true, loaded: true }),
    ex({ code: 'dead_bug', name: '死虫', kind: 'accessory', sets: 3, reps: 10, perSide: true, bw: true }),
    ex({ code: 'deadlift', name: '杠铃硬拉', kind: 'strength', sets: 4, reps: 3, rpe: 8, loaded: true }),
    ex({ code: 'depth_jump', name: '跳深', kind: 'reactive', sets: 4, reps: 5, intense: true, bw: true, jump: true, cue: '用测试找到的最佳箱高，一触地就起跳' }),
    ex({ code: 'flying_30', name: '飞跑 30 m', kind: 'transfer', sets: 3, reps: 1, intense: true, bw: true, cue: '助跑 20 m 后全速跑 30 m' }),
    ex({ code: 'front_squat', name: '杠铃前蹲', kind: 'strength', sets: 4, reps: 4, rpe: 8, loaded: true }),
    ex({ code: 'hip_thrust', name: '臀推', kind: 'strength', sets: 3, reps: 8, rpe: 8, loaded: true }),
    ex({ code: 'hurdle_hop', name: '连续跨栏跳', kind: 'reactive', sets: 4, reps: 5, bw: true, jump: true, cue: '栏高到膝盖下方，落地即起，不要停顿' }),
    ex({ code: 'leg_curl', name: '腿弯举', kind: 'accessory', sets: 3, reps: 10, loaded: true }),
    ex({ code: 'lunge', name: '弓步走', kind: 'strength', sets: 3, reps: 8, perSide: true, loaded: true }),
    ex({ code: 'nordic', name: '北欧腿弯举', kind: 'accessory', sets: 3, reps: 5, bw: true }),
    ex({ code: 'overhead_press', name: '肩上推举', kind: 'strength', sets: 3, reps: 5, rpe: 8, loaded: true }),
    ex({ code: 'pogo', name: 'Pogo 跳', kind: 'reactive', sets: 3, reps: 15, bw: true, jump: true, cue: '膝盖微屈，靠脚踝弹，触地越短越好' }),
    ex({ code: 'pull_up', name: '引体向上', kind: 'accessory', sets: 3, reps: 6, bw: true }),
    ex({ code: 'rdl', name: '罗马尼亚硬拉', kind: 'strength', sets: 3, reps: 6, rpe: 7.5, loaded: true }),
    ex({ code: 'row', name: '杠铃划船', kind: 'strength', sets: 3, reps: 8, rpe: 7.5, loaded: true }),
    ex({ code: 'single_leg_hop', name: '单腿连续跳', kind: 'reactive', sets: 3, reps: 5, perSide: true, bw: true, jump: true, cue: '触地短，膝盖对准脚尖' }),
    ex({ code: 'split_squat', name: '保加利亚分腿蹲', kind: 'strength', sets: 3, reps: 6, perSide: true, rpe: 7.5, loaded: true }),
    ex({ code: 'sprint_10', name: '10 m 冲刺', kind: 'transfer', sets: 4, reps: 1, bw: true, cue: '站立起跑全力冲，走回来休息' }),
    ex({ code: 'sprint_20', name: '20 m 冲刺', kind: 'transfer', sets: 4, reps: 1, intense: true, bw: true, cue: '站立起跑全力冲，每趟走回来休息 2 分钟' }),
    ex({ code: 'sprint_30', name: '30 m 冲刺', kind: 'transfer', sets: 3, reps: 1, intense: true, bw: true }),
    ex({ code: 'squat_jump', name: '深蹲跳', kind: 'transfer', sets: 3, reps: 3, bw: true, jump: true, cue: '每次落地站稳再跳，追求高度' }),
    ex({ code: 'step_up', name: '登箱', kind: 'strength', sets: 3, reps: 8, perSide: true, loaded: true }),
    ex({ code: 'trap_bar_deadlift', name: '六角杠铃硬拉', kind: 'strength', sets: 3, reps: 5, rpe: 8, loaded: true }),
    ex({ code: 'trap_bar_jump', name: '六角杠铃跳', kind: 'transfer', sets: 4, reps: 4, loaded: true, jump: true, cue: '用后蹲 1RM 的 20–30%，每次都全力跳' }),
  ],
  'name',
  'cue',
);

const BY_CODE = new Map(EXERCISES.map((e) => [e.code, e]));

export function exerciseDef(code: string): ExerciseDef | undefined {
  return BY_CODE.get(code);
}

/** A preset exercise as a manual one: the athlete's sets and reps on the library's defaults. */
export function fromLibrary(code: string, sets?: number, reps?: number): Prescription | null {
  const def = exerciseDef(code);
  if (!def) return null;
  const { bw: _bw, ...rest } = def;
  return { ...rest, sets: sets ?? def.sets, reps: reps ?? def.reps };
}

/** The library's exercise whose code or name is exactly this text (any case), for a name typed by hand. */
export function exerciseByName(text: string): ExerciseDef | undefined {
  const t = text.trim().toLowerCase();
  if (!t) return undefined;
  return EXERCISES.find((e) => e.code.toLowerCase() === t || e.name.toLowerCase() === t);
}

/** The longest a name the athlete writes for an exercise can be. */
export const CUSTOM_NAME_MAX = 30;

/**
 * An exercise the athlete wrote themselves ("地雷杆侧向弓步", "Keiser 小腿推"): the library is a fixed list and the
 * log has names it does not carry, so a name of one's own becomes an item of its own — it keeps the name as its code,
 * the way the Pages-log importer does, so the set log, 动作负荷 and the history read it by that name. Bodyweight unless
 * they say it takes a weight. A name the library already has gives the library's exercise, so the two share one log.
 *
 * The numbers written beside it at that moment are kept as the item's starting point: a weight for a loaded one
 * (`loadKg`) and the height (`heightCm`) or the distance (`distanceCm`) it is done over, which its sets start at —
 * the numbers a jump is measured by belong to the item, not to each set typed again.
 */
export function customItem(
  name: string,
  opts: { loaded?: boolean; sets?: number; reps?: number; loadKg?: number; heightCm?: number; distanceCm?: number } = {},
): Prescription | null {
  const text = name.trim().replace(/\s+/g, ' ').slice(0, CUSTOM_NAME_MAX).trim();
  if (!text) return null;
  const loaded = opts.loaded === true || (opts.loadKg != null && opts.loadKg > 0);
  const loadKg = opts.loadKg != null && opts.loadKg > 0 ? opts.loadKg : null;
  // A height or a distance only when it is one a person could really jump: the same limits the set log keeps.
  const heightCm = opts.heightCm != null && opts.heightCm > 0 && opts.heightCm <= MEASURE_MAX_CM.height ? opts.heightCm : null;
  const distanceCm = opts.distanceCm != null && opts.distanceCm > 0 && opts.distanceCm <= MEASURE_MAX_CM.distance ? opts.distanceCm : null;
  const start: Partial<Prescription> = {
    ...(loaded ? { loaded: true } : {}),
    ...(loadKg != null ? { loadKg } : {}),
    ...(heightCm != null && distanceCm == null ? { heightCm } : {}),
    ...(distanceCm != null && heightCm == null ? { distanceCm } : {}),
  };
  const lib = exerciseByName(text);
  if (lib) return { ...fromLibrary(lib.code, opts.sets, opts.reps)!, ...start };
  return {
    code: text,
    name: text,
    kind: 'accessory',
    sets: opts.sets ?? 3,
    reps: opts.reps ?? 8,
    ...start,
  };
}

/** Whether the athlete can switch an item between bodyweight and loaded: a strength lift always takes a bar. */
export function canToggleLoad(p: Prescription): boolean {
  return p.kind !== 'strength';
}

/** The group letter of the n-th exercise added to a manual session: A, B, C … */
export function groupLetter(index: number): string {
  return String.fromCharCode(65 + (index % 26));
}
