import { readinessOn } from '../assess';
import {
  adjustForReadiness,
  blockOn,
  blockPosition,
  calendarDate,
  formatItem,
  formatPrescription,
  formatSets,
  itemDefaults,
  itemLoad,
  loadText,
  loggedLoad,
  isJump,
  missedThisWeek,
  nextSession,
  personalNote,
  planDay,
  planFinished,
  planPosition,
  planWeekOf,
  plannedContacts,
  scaleSession,
  setProblem,
  summarizeWorkout,
  type PlanSettings,
  type SessionTemplate,
  weekMark,
} from '../plan';
import { DUNK_TEST_SESSION, TAPER } from '../goal';
import { BLOCK_PLAN_CODE, defaultWeekdays, getTemplate, TEMPLATES } from '../templates';

const fourPlusOne = getTemplate('jump-4-1')!;
const maintain = getTemplate('jump-maintain-2')!;
// Starts on a Wednesday, trains Monday / Wednesday / Friday.
const settings: PlanSettings = { templateCode: 'jump-4-1', startDate: '2026-10-21', weekdays: [5, 1, 3] };

const item = (session: SessionTemplate, code: string) => session.items.find((p) => p.code === code);

describe('templates', () => {
  it('have one session per training day and unique exercise codes per session', () => {
    for (const t of TEMPLATES) {
      expect(t.sessions.length).toBe(defaultWeekdays(t.sessions.length).length);
      for (const s of t.sessions) expect(new Set(s.items.map((p) => p.code)).size).toBe(s.items.length);
    }
  });
});

describe('planDay', () => {
  it('maps training weekdays to sessions in order and skips rest days', () => {
    expect(planDay(fourPlusOne, settings, '2026-10-21')?.session.code).toBe('B'); // Wednesday
    expect(planDay(fourPlusOne, settings, '2026-10-23')?.session.code).toBe('C'); // Friday
    expect(planDay(fourPlusOne, settings, '2026-10-26')?.session.code).toBe('A'); // next Monday
    expect(planDay(fourPlusOne, settings, '2026-10-22')).toBeNull(); // Thursday
  });

  it('starts on the start date and counts weeks from its Monday', () => {
    expect(planDay(fourPlusOne, settings, '2026-10-19')).toBeNull(); // Monday before the start
    expect(planDay(fourPlusOne, settings, '2026-10-21')?.week).toBe(0);
    expect(planDay(fourPlusOne, settings, '2026-10-26')?.week).toBe(1);
  });

  it('progresses through the weeks and deloads in the last one', () => {
    const w1 = planDay(fourPlusOne, settings, '2026-10-26')!; // week 2 (index 1), Monday A
    expect(item(w1.session, 'back_squat')).toMatchObject({ sets: 4, rpe: 8 });
    const w3 = planDay(fourPlusOne, settings, '2026-11-09')!; // week index 3
    expect(w3.phase).toBe('intensify');
    expect(item(w3.session, 'back_squat')).toMatchObject({ sets: 5, rpe: 8.5 });

    const deload = planDay(fourPlusOne, settings, '2026-11-18')!; // week index 4, Wednesday B
    expect(deload.phase).toBe('deload');
    expect(item(deload.session, 'depth_jump')).toBeUndefined();
    expect(item(deload.session, 'pogo')?.sets).toBe(2);
  });

  it('ends a fixed plan after its last week and loops a repeating one', () => {
    expect(planDay(fourPlusOne, settings, '2026-11-23')).toBeNull();
    expect(planFinished(fourPlusOne, settings, '2026-11-22')).toBe(false);
    expect(planFinished(fourPlusOne, settings, '2026-11-23')).toBe(true);

    const loop: PlanSettings = { templateCode: 'jump-maintain-2', startDate: '2026-10-19', weekdays: [2, 5] };
    const week4 = planDay(maintain, loop, '2026-11-10')!; // week index 3 → first week again
    expect(week4.phase).toBe('accumulate');
    expect(planFinished(maintain, loop, '2027-06-01')).toBe(false);
  });

  it('finds the next session from a rest day', () => {
    expect(nextSession(fourPlusOne, settings, '2026-10-24')?.date).toBe('2026-10-26');
  });
});

describe('inserted deload weeks', () => {
  // Fatigue on Wednesday 2026-10-28 (week index 1): a deload runs to Tuesday 11-03 and the plan resumes a week later.
  const withDeload: PlanSettings = { ...settings, deloads: ['2026-10-28'] };

  it('keeps the days before it as planned', () => {
    expect(planDay(fourPlusOne, withDeload, '2026-10-26')).toEqual(planDay(fourPlusOne, settings, '2026-10-26'));
  });

  it('turns the next 7 days into a deload of the sessions due then', () => {
    const wed = planDay(fourPlusOne, withDeload, '2026-10-28')!;
    expect(wed).toMatchObject({ phase: 'deload', inserted: true, week: 1 });
    expect(wed.session.code).toBe('B');
    expect(wed.session.items.some((p) => p.intense)).toBe(false);
    expect(item(wed.session, 'pogo')!.sets).toBeLessThan(item(planDay(fourPlusOne, settings, '2026-10-28')!.session, 'pogo')!.sets);
    expect(planDay(fourPlusOne, withDeload, '2026-11-02')).toMatchObject({ inserted: true, session: { code: 'A' } });
  });

  it('pushes the rest of the plan back a week', () => {
    expect(planDay(fourPlusOne, withDeload, '2026-11-04')).toEqual({ ...planDay(fourPlusOne, settings, '2026-10-28')!, date: '2026-11-04' });
    expect(planWeekOf(withDeload, '2026-11-09')).toBe(2);
    expect(planFinished(fourPlusOne, withDeload, '2026-11-23')).toBe(false);
    expect(planFinished(fourPlusOne, withDeload, '2026-11-30')).toBe(true);
  });
});

describe('weeks the athlete marked as deload weeks', () => {
  // Week 0 of the plan is Mon 2026-10-19 – Sun 10-25; the athlete answers it with "no", week 1 with "yes".
  const marked: PlanSettings = { ...settings, weekMarks: [{ week: '2026-11-02', deload: true }, { week: '2026-10-19', deload: false }] };

  it('reads the answer by calendar week, and says nothing for a week not answered yet', () => {
    expect(weekMark(marked, '2026-11-04')).toBe(true);
    expect(weekMark(marked, '2026-10-21')).toBe(false);
    expect(weekMark(marked, '2026-11-11')).toBeUndefined();
    expect(weekMark(settings, '2026-11-04')).toBeUndefined();
  });

  it('trains a marked week light without pushing the plan back', () => {
    const asPlanned = planDay(fourPlusOne, settings, '2026-11-04')!;
    const light = planDay(fourPlusOne, marked, '2026-11-04')!;
    expect(light.phase).toBe('deload');
    expect(light.inserted).toBeUndefined();
    expect(light.week).toBe(asPlanned.week);
    expect(light.session.items.some((p) => p.intense)).toBe(false);
    expect(item(light.session, 'pogo')!.sets).toBeLessThan(item(asPlanned.session, 'pogo')!.sets);
    // The rest of the plan still lines up with the calendar.
    expect(planDay(fourPlusOne, marked, '2026-11-09')).toEqual(planDay(fourPlusOne, settings, '2026-11-09'));
  });

  it('leaves a week the athlete said no to exactly as planned', () => {
    expect(planDay(fourPlusOne, marked, '2026-10-21')).toEqual(planDay(fourPlusOne, settings, '2026-10-21'));
  });
});

describe('adjustForReadiness', () => {
  const b = planDay(fourPlusOne, settings, '2026-10-21')!.session;
  const a = planDay(fourPlusOne, settings, '2026-10-26')!.session;

  it('leaves the session alone unless fatigued', () => {
    expect(adjustForReadiness(b, 'ready')).toEqual({ session: b, adjustments: [] });
    expect(adjustForReadiness(b, 'unknown').adjustments).toEqual([]);
  });

  it('drops maximal work and cuts about 30% of sets and one RPE point when fatigued', () => {
    const { session, adjustments } = adjustForReadiness(a, 'fatigued');
    expect(item(session, 'back_squat')).toMatchObject({ sets: 3, rpe: 7 });
    expect(adjustments).toContainEqual({ code: 'back_squat', name: '杠铃后蹲', change: '4 组 → 3 组，RPE 8 → 7' });

    const reactive = adjustForReadiness(b, 'fatigued');
    expect(item(reactive.session, 'depth_jump')).toBeUndefined();
    expect(reactive.adjustments[2]).toEqual({ code: 'depth_jump', name: '跌落跳', change: '今天取消（最大强度）' });
  });
});

describe('formatPrescription', () => {
  it('shows sets, reps and sides, and leaves the target effort off the line', () => {
    // The target RPE stays on the item (its set's RPE box still offers it) but is not written into the item's line.
    expect(formatPrescription({ code: 'x', name: 'x', kind: 'strength', sets: 4, reps: 5, rpe: 7.5 })).toBe('4 × 5');
    expect(formatPrescription({ code: 'x', name: 'x', kind: 'plyo', sets: 3, reps: 5, perSide: true })).toBe('3 × 5/侧');
  });

  it('reads a sprint by its distance — 4 × 30 m — with the sets and reps there when the distance has its own box', () => {
    const sprint = { code: 'sprint', name: '冲刺', kind: 'transfer' as const, sets: 4, reps: 1, distanceM: 30 };
    expect(formatPrescription(sprint)).toBe('4 × 30 m');
    expect(formatSets(sprint)).toBe('4 × 1');
    // Two runs of thirty metres a set reads 4 × 2 × 30 m.
    expect(formatPrescription({ ...sprint, reps: 2 })).toBe('4 × 2 × 30 m');
  });

  it('reads a timed set as seconds, per side when it is', () => {
    expect(formatPrescription({ code: 'x', name: 'x', kind: 'strength', sets: 2, reps: 30, seconds: true, perSide: true })).toBe('2 × 30 秒/侧');
    expect(formatPrescription({ code: 'x', name: 'x', kind: 'strength', sets: 3, reps: 5, seconds: true })).toBe('3 × 5 秒');
  });
});

describe('an item’s load', () => {
  const sets = [
    { exercise_code: 'back_squat', set_no: 1, reps: 5, load_kg: 80, rpe: null },
    { exercise_code: 'back_squat', set_no: 2, reps: 5, load_kg: 85, rpe: null },
    { exercise_code: 'pogo', set_no: 1, reps: 10, load_kg: null, rpe: null },
  ];

  it('takes the heaviest set logged that day, and nothing when the sets were bodyweight', () => {
    expect(loggedLoad(sets, 'back_squat')).toBe(85);
    expect(loggedLoad(sets, 'pogo')).toBeNull();
    expect(loggedLoad(sets, 'never_logged')).toBeNull();
  });

  it('writes the load beside the dose, 自重 by default', () => {
    expect(loadText(85)).toBe('85 kg');
    expect(loadText(null)).toBe('自重');
    const squat = { code: 'back_squat', name: '杠铃后蹲', kind: 'strength' as const, sets: 4, reps: 5, loaded: true };
    expect(formatItem(squat, loggedLoad(sets, squat.code))).toBe('4 × 5 · 85 kg');
    expect(formatItem({ code: 'pogo', name: 'Pogo 跳', kind: 'plyo' as const, sets: 3, reps: 10 }, loggedLoad(sets, 'pogo'))).toBe('3 × 10 · 自重');
  });

  it('reads the weight the item was set up with before a set is logged', () => {
    const press = { code: 'overhead_press', name: '肩上推举', kind: 'strength' as const, sets: 4, reps: 5, loaded: true, loadKg: 12.5 };
    // Nothing logged yet: the athlete's own starting weight, not 自重.
    expect(itemLoad(sets, press)).toBe(12.5);
    expect(formatItem(press, itemLoad(sets, press))).toBe('4 × 5 · 12.5 kg');
    // Once a set is logged, the log wins.
    expect(itemLoad([{ exercise_code: 'overhead_press', set_no: 1, reps: 5, load_kg: 15, rpe: null }], press)).toBe(15);
    // A starting weight on an item that is not switched to 负重 is not read (the switch drops it anyway).
    expect(itemLoad([], { code: 'medball_slam', name: '药球下砸', kind: 'accessory', sets: 3, reps: 8, loadKg: 20 })).toBeNull();
    // Bodyweight items with nothing on file stay 自重.
    expect(itemLoad([], { code: 'pogo', name: 'Pogo 跳', kind: 'plyo', sets: 3, reps: 10 })).toBeNull();
  });

  it('writes the height or the distance an item was added with (its starting weight has a box of its own)', () => {
    const own = { code: 'Keiser 小腿推', name: 'Keiser 小腿推', kind: 'accessory' as const, sets: 3, reps: 8 };
    expect(itemDefaults(own)).toBeNull();
    expect(itemDefaults({ ...own, heightCm: 76.2 })).toBe('高度 76.2 cm');
    expect(itemDefaults({ ...own, distanceCm: 250 })).toBe('距离 250 cm');
    // A weight is not part of the caption: a loaded item shows it in the kg box beside its 负重 switch.
    expect(itemDefaults({ ...own, loaded: true, loadKg: 20 })).toBeNull();
    expect(itemDefaults({ ...own, loaded: true, loadKg: 20, heightCm: 76.2 })).toBe('高度 76.2 cm');
  });
});

describe('summarizeWorkout', () => {
  it('counts planned sets done, jumps and lifted volume', () => {
    const a = planDay(fourPlusOne, settings, '2026-10-26')!.session;
    const s = summarizeWorkout(a, [
      { exercise_code: 'squat_jump', set_no: 1, reps: 5, load_kg: null, rpe: null },
      { exercise_code: 'back_squat', set_no: 1, reps: 5, load_kg: 100, rpe: 8 },
      { exercise_code: 'back_squat', set_no: 2, reps: 5, load_kg: 100, rpe: 8 },
      { exercise_code: 'calf_raise', set_no: 1, reps: 12, load_kg: null, rpe: null },
    ]);
    expect(s).toEqual({ setsDone: 4, setsPlanned: 13, jumps: 5, volumeKg: 1000 });
  });

  it('counts the foot contacts a session plans the same way, single-leg sets twice', () => {
    const session: SessionTemplate = {
      code: 'X',
      name: 'x',
      focus: 'x',
      items: [
        { code: 'pogo', name: 'pogo', kind: 'plyo', sets: 3, reps: 10 },
        { code: 'single', name: 'single', kind: 'reactive', sets: 2, reps: 6, perSide: true },
        { code: 'back_squat', name: '深蹲', kind: 'strength', sets: 4, reps: 5 },
      ],
    };
    expect(plannedContacts(session)).toBe(3 * 10 + 2 * 6 * 2);
    expect(plannedContacts({ ...session, items: [session.items[2]] })).toBe(0);
  });
});

describe('readinessOn', () => {
  const at = (day: number, hour = 10) => new Date(2026, 9, day, hour).toISOString();

  it('compares the day’s best CMJ with earlier days', () => {
    const results = [
      { started_at: at(14), best: 40 },
      { started_at: at(15), best: 41 },
      { started_at: at(16), best: 40.5 },
      { started_at: at(19, 8), best: 37 },
      { started_at: at(19, 9), best: 38 },
    ];
    const r = readinessOn(results, '2026-10-19');
    expect(r.today).toBe(38);
    expect(r.readiness).toBe('fatigued');
    expect(r.dropPct).toBeCloseTo(0.0617, 3);
  });

  it('is unknown until CMJ is tested that day', () => {
    expect(readinessOn([{ started_at: at(14), best: 40 }], '2026-10-19')).toEqual({ today: null, readiness: 'unknown', dropPct: 0 });
  });
});

describe('block plans', () => {
  const blocks = getTemplate(BLOCK_PLAN_CODE)!;
  // Monday start, Monday / Wednesday / Friday, one reactive block.
  const s: PlanSettings = { templateCode: BLOCK_PLAN_CODE, startDate: '2026-10-19', weekdays: [1, 3, 5], blocks: [{ start: '2026-10-19', type: 'reactive' }] };

  it('takes sessions and weeks from the block the day falls in', () => {
    expect(planDay(blocks, s, '2026-10-19')).toMatchObject({ phase: 'accumulate', session: { code: 'R1' }, block: { index: 0, type: 'reactive', week: 0, start: '2026-10-19', end: '2026-11-16' } });
    expect(planDay(blocks, s, '2026-10-23')?.session.code).toBe('R3');
    expect(planDay(blocks, s, '2026-11-02')).toMatchObject({ phase: 'intensify', block: { week: 2 } });
  });

  it('deloads and retests in week 4, then runs the block again until another is picked', () => {
    const retest = planDay(blocks, s, '2026-11-09')!;
    expect(retest).toMatchObject({ phase: 'deload', block: { week: 3 } });
    expect(item(retest.session, 'depth_jump')).toBeUndefined();
    expect(planDay(blocks, s, '2026-11-16')).toMatchObject({ phase: 'accumulate', session: { code: 'R1' }, block: { week: 0, start: '2026-11-16' } });
    expect(planFinished(blocks, s, '2027-06-01')).toBe(false);
  });

  it('tells which block a day is in', () => {
    const switched: PlanSettings = { ...s, blocks: [...s.blocks!, { start: '2026-11-16', type: 'transfer' }] };
    expect(blockOn(switched, '2026-10-18')).toBeNull();
    expect(blockOn(switched, '2026-11-15')).toBe('reactive');
    expect(blockOn(switched, '2026-11-16')).toBe('transfer');
    expect(planDay(blocks, switched, '2026-11-16')?.session.code).toBe('T1');
    expect(blockOn(settings, '2026-10-26')).toBeNull();
  });

  it('pushes blocks back with an inserted deload', () => {
    const withDeload: PlanSettings = { ...s, deloads: ['2026-10-28'] };
    expect(planDay(blocks, withDeload, '2026-10-28')).toMatchObject({ inserted: true, phase: 'deload', block: { week: 1 } });
    expect(planDay(blocks, withDeload, '2026-11-16')).toMatchObject({ phase: 'deload', block: { week: 3 } });
    expect(blockPosition(withDeload, '2026-11-23')).toMatchObject({ week: 0 });
    expect(calendarDate(withDeload, '2026-10-27')).toBe('2026-10-27');
    expect(calendarDate(withDeload, planPosition(withDeload, '2026-11-04').planDate)).toBe('2026-11-04');
    expect(calendarDate(withDeload, '2026-11-16')).toBe('2026-11-23');
  });

  it('adds the extras a block switched on to their session', () => {
    const extras: PlanSettings = { ...s, blocks: [{ start: '2026-10-19', type: 'transfer', extras: ['technique', 'heavy_squat'] }] };
    expect(item(planDay(blocks, extras, '2026-10-19')!.session, 'penultimate_step')?.kind).toBe('technique');
    expect(item(planDay(blocks, extras, '2026-10-23')!.session, 'back_squat')).toBeDefined();
    expect(item(planDay(blocks, s, '2026-10-19')!.session, 'penultimate_step')).toBeUndefined();
  });

  it('tags every block exercise and counts reactive and transfer jumps', () => {
    for (const b of Object.values(blocks.blocks!)) {
      expect(b.weeks.filter((w) => w.retest)).toHaveLength(1);
      for (const session of b.sessions) {
        expect(new Set(session.items.map((p) => p.code)).size).toBe(session.items.length);
        for (const p of session.items) expect(['strength', 'reactive', 'transfer', 'technique', 'accessory']).toContain(p.kind);
      }
    }
    const r1 = planDay(blocks, s, '2026-10-19')!.session;
    expect(summarizeWorkout(r1, [{ exercise_code: 'pogo', set_no: 1, reps: 15, load_kg: null, rpe: null }]).jumps).toBe(15);
    expect(isJump({ code: 'sprint_20', name: '20 m 冲刺', kind: 'transfer', sets: 1, reps: 1 })).toBe(false);
  });
});

describe('goal date', () => {
  const blocks = getTemplate(BLOCK_PLAN_CODE)!;
  const s: PlanSettings = { templateCode: BLOCK_PLAN_CODE, startDate: '2026-10-19', weekdays: [1, 3, 5], blocks: [{ start: '2026-10-19', type: 'transfer' }] };
  const goal: PlanSettings = { ...s, goalDate: '2026-12-01' };

  it('halves the sets in the last 10 days, keeping the intensity and the training days', () => {
    expect(planDay(blocks, goal, '2026-11-20')).toEqual(planDay(blocks, s, '2026-11-20')); // 11 days out
    const taper = planDay(blocks, goal, '2026-11-23')!; // Monday, 8 days out
    expect(taper.goal).toBe('taper');
    expect(taper.session).toEqual(scaleSession(blocks.blocks!.transfer.sessions[0], TAPER));
    expect(taper.session.items.map((p) => p.sets)).toEqual(blocks.blocks!.transfer.sessions[0].items.map((p) => Math.max(1, Math.round(p.sets / 2))));
    expect(planDay(blocks, goal, '2026-11-24')).toBeNull(); // still a rest day
  });

  it('makes the goal day the dunk test, even on a rest day or after the plan ends', () => {
    expect(planDay(blocks, goal, '2026-12-01')).toMatchObject({ goal: 'test', session: DUNK_TEST_SESSION });
    expect(planDay(blocks, s, '2026-12-01')).toBeNull();
    const ended: PlanSettings = { ...settings, goalDate: '2027-03-02' };
    expect(planFinished(fourPlusOne, ended, '2027-03-02')).toBe(true);
    expect(planDay(fourPlusOne, ended, '2027-03-02')?.goal).toBe('test');
  });

  it('goes back to the plan after the goal day', () => {
    expect(planDay(blocks, goal, '2026-12-02')).toEqual(planDay(blocks, s, '2026-12-02'));
  });
});

describe('personalNote', () => {
  it('names the best box from the drop-jump test for depth jumps', () => {
    expect(personalNote('depth_jump', { bestBoxCm: 40, squat1rmKg: null })).toBe('你的最佳箱高 40 cm');
    expect(personalNote('depth_jump', { bestBoxCm: null, squat1rmKg: 130 })).toBeNull();
  });

  it('turns the 20–30% of the squat 1RM for trap-bar jumps into kilos', () => {
    // 130 × 0.2 = 26 → 25 kg, 130 × 0.3 = 39 → 40 kg, to the nearest 2.5 kg plate step.
    expect(personalNote('trap_bar_jump', { bestBoxCm: null, squat1rmKg: 130 })).toBe('建议 25–40 kg（后蹲 1RM 130 kg 的 20–30%）');
    expect(personalNote('trap_bar_jump', { bestBoxCm: 40, squat1rmKg: null })).toBeNull();
  });

  it('has nothing for other exercises', () => {
    expect(personalNote('pogo', { bestBoxCm: 40, squat1rmKg: 130 })).toBeNull();
  });
});

describe('missedThisWeek', () => {
  const t = getTemplate('jump-4-1')!;
  // Starts Monday 2026-10-19, training Monday, Wednesday and Friday.
  const s: PlanSettings = { templateCode: 'jump-4-1', startDate: '2026-10-19', weekdays: [1, 3, 5] };

  it('lists this week’s training days before today that were never started, oldest first', () => {
    // Thursday: Monday's A and Wednesday's B are open.
    expect(missedThisWeek(t, s, [], '2026-10-22').map((p) => [p.date, p.session.code])).toEqual([
      ['2026-10-19', 'A'],
      ['2026-10-21', 'B'],
    ]);
    expect(missedThisWeek(t, s, ['2026-10-19'], '2026-10-22').map((p) => p.date)).toEqual(['2026-10-21']);
  });

  it('does not reach into last week or before the plan started', () => {
    // Next Tuesday: only that week's Monday counts, not last Friday.
    expect(missedThisWeek(t, s, [], '2026-10-27').map((p) => p.date)).toEqual(['2026-10-26']);
    expect(missedThisWeek(t, { ...s, startDate: '2026-10-21' }, [], '2026-10-22').map((p) => p.date)).toEqual(['2026-10-21']);
    expect(missedThisWeek(t, s, [], '2026-10-19')).toEqual([]);
  });
});

describe('checking a set before it is logged', () => {
  const ok = { reps: 5, loadKg: 100, rpe: 8, velocity: null };
  it('takes a plausible set, bodyweight and blank RPE included', () => {
    expect(setProblem(ok)).toBeNull();
    expect(setProblem({ ...ok, loadKg: 0 })).toBeNull();
    expect(setProblem({ ...ok, loadKg: null, rpe: null })).toBeNull();
    expect(setProblem({ ...ok, loadKg: 500, rpe: 1 })).toBeNull();
  });

  it('turns away a weight outside 0–500 kg and an RPE outside 1–10', () => {
    expect(setProblem({ ...ok, loadKg: -20 })).toBe('重量一般在 0–500 kg，检查一下输入');
    expect(setProblem({ ...ok, loadKg: 1000 })).toBe('重量一般在 0–500 kg，检查一下输入');
    expect(setProblem({ ...ok, rpe: 15 })).toBe('RPE一般在 1–10，检查一下输入');
    expect(setProblem({ ...ok, rpe: -3 })).toBe('RPE一般在 1–10，检查一下输入');
  });

  it('still asks for numbers where text or nothing usable was typed', () => {
    expect(setProblem({ ...ok, reps: Number.NaN })).toBe('次数、重量和速度要填数字');
    expect(setProblem({ ...ok, rpe: Number.NaN })).toBe('次数、重量和速度要填数字');
    expect(setProblem({ ...ok, velocity: 3.5 })).toBe('次数、重量和速度要填数字');
  });
});
