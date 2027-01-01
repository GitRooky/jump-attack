import { goalLine } from '../goalLine';

describe('the goal line', () => {
  it('uses the dunk line when no target is set', () => {
    expect(goalLine(null, 320)).toEqual({ line: 320, source: 'dunk', dunk: null });
    expect(goalLine(undefined, 320)).toEqual({ line: 320, source: 'dunk', dunk: null });
  });

  it('measures against the athlete’s target, and remembers the dunk line when it differs', () => {
    expect(goalLine(330, 320)).toEqual({ line: 330, source: 'target', dunk: 320 });
    // A target below the dunk line is still the goal: it may be a step on the way.
    expect(goalLine(310, 320)).toEqual({ line: 310, source: 'target', dunk: 320 });
  });

  it('draws one line when the target is the dunk line', () => {
    expect(goalLine(320, 320)).toEqual({ line: 320, source: 'target', dunk: null });
  });

  it('ignores a target no touch could be, falling back to the dunk line', () => {
    for (const bad of [NaN, Infinity, 0, -330, 999]) expect(goalLine(bad, 320).source).toBe('dunk');
    expect(goalLine(150, 320).line).toBe(150);
    expect(goalLine(420, 320).line).toBe(420);
  });
});
