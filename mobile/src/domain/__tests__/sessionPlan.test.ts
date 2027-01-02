import { asDaySession, daySessions, groupLabels, joinGroup, mergedDaySession, moveItem, nextGroupLetter, plannedDayFor, sessionProblem } from '../sessionPlan';
import type { PlannedSession, Prescription, SessionTemplate } from '../plan';

const item = (code: string, group?: string, sets = 4): Prescription => ({
  code,
  name: code,
  kind: 'strength',
  sets,
  reps: 5,
  ...(group ? { group } : {}),
});

const planSession: SessionTemplate = { code: 'A', name: '力量', focus: '下肢', items: [item('squat'), item('cmj')] };

describe('group numbers', () => {
  it('numbers the exercises of one block A1, A2 and the next B1', () => {
    const labels = groupLabels([item('squat', 'A'), item('rdl', 'A'), item('cmj', 'B')]);
    expect([...labels.values()]).toEqual(['A1', 'A2', 'B1']);
    expect(labels.get('rdl')).toBe('A2');
  });

  it('leaves a plan’s own list unnumbered, as it has always read', () => {
    expect(groupLabels(planSession.items).size).toBe(0);
  });

  it('puts a new exercise in a fresh block, and a tap can join it to another', () => {
    const items = [item('squat', 'A'), item('cmj', 'B')];
    expect(nextGroupLetter(items)).toBe('C');
    expect(nextGroupLetter([])).toBe('A');
    expect(joinGroup(items, 'cmj', 'A').map((p) => p.group)).toEqual(['A', 'A']);
  });
});

describe('a session’s content', () => {
  it('needs a name, at least one exercise and real sets and reps', () => {
    expect(sessionProblem('', [item('squat', 'A')])).toBe('给这节课起个名字');
    expect(sessionProblem('力量', [])).toBe('这节课还没有动作，先加一个');
    expect(sessionProblem('力量', [item('squat', 'A', 0)])).toBe('每个动作的组数和次数都要大于 0');
    expect(sessionProblem('力量', [item('squat', 'A')])).toBeNull();
  });

  it('copies a template onto a day with a block letter for every exercise', () => {
    const copy = asDaySession(planSession);
    expect(copy.items.map((p) => p.group)).toEqual(['A', 'B']);
    expect(copy.items.map((p) => p.code)).toEqual(['squat', 'cmj']);
    // A copy: editing the day never reaches back into the template.
    expect(copy.items[0]).not.toBe(planSession.items[0]);
  });

  it('keeps the letters a session already had', () => {
    const copy = asDaySession({ name: '力量', focus: '', items: [item('squat', 'A'), item('rdl', 'A')] });
    expect(copy.items.map((p) => p.group)).toEqual(['A', 'A']);
    expect([...groupLabels(copy.items).values()]).toEqual(['A1', 'A2']);
  });
});

describe('a day’s sessions', () => {
  const morning = { name: '力量', focus: '下肢', items: [item('squat', 'A')] };
  const afternoon = { name: '田径', focus: '起跳', items: [item('cmj', 'A', 3)] };

  it('trains the plan’s session when the athlete arranged nothing', () => {
    expect(daySessions(planSession, [])).toEqual([{ name: '力量', focus: '下肢', items: planSession.items }]);
  });

  it('trains the athlete’s own sessions instead of the plan’s, in the order they were added', () => {
    expect(daySessions(planSession, [morning, afternoon]).map((s) => s.name)).toEqual(['力量', '田径']);
  });

  it('merges them for the readiness and injury rules, keeping each item’s session and block letter', () => {
    const merged = mergedDaySession([morning, afternoon]);
    expect(merged.name).toBe('力量 + 田径');
    expect(merged.focus).toBe('下肢 / 起跳');
    expect(merged.items.map((p) => [p.code, p.session, p.group])).toEqual([
      ['squat', '力量', 'A'],
      ['cmj', '田径', 'A'],
    ]);
  });

  it('gives a rest day the athlete arranged a session to train, and leaves an empty day empty', () => {
    const planned: PlannedSession = { date: '2026-12-21', week: 3, phase: 'accumulate', session: planSession };
    expect(plannedDayFor(planned, [], '2026-12-21', 3)).toBe(planned);
    expect(plannedDayFor(planned, [morning, afternoon], '2026-12-21', 3)?.session.items).toHaveLength(2);
    const arranged = plannedDayFor(null, [morning], '2026-12-26', 3);
    expect(arranged?.session.name).toBe('力量');
    expect(arranged?.week).toBe(3);
    expect(plannedDayFor(null, [], '2026-12-26', 3)).toBeNull();
  });

  it('moves one exercise to another place, the rest keeping their order', () => {
    const list = ['a', 'b', 'c', 'd'];
    expect(moveItem(list, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(list, 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    // Past either end stops at the end; nowhere to move is the list as it was.
    expect(moveItem(list, 1, 99)).toEqual(['a', 'c', 'd', 'b']);
    expect(moveItem(list, 1, -5)).toEqual(['b', 'a', 'c', 'd']);
    expect(moveItem(list, 2, 2)).toEqual(list);
    expect(moveItem(list, 9, 0)).toEqual(list);
    // The list given is never touched.
    expect(list).toEqual(['a', 'b', 'c', 'd']);
  });
});
