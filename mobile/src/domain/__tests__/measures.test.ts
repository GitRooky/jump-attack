import {
  fromCm,
  itemMeasure,
  loggedMeasure,
  measureLine,
  measureName,
  measureText,
  parseMeasure,
  toCm,
  unitName,
  type MeasuredSet,
} from '../measures';

const sets: MeasuredSet[] = [
  { exercise_code: 'two_step_jump', height_cm: 312 },
  { exercise_code: 'two_step_jump', height_cm: 316 },
  { exercise_code: 'two_step_jump', distance_cm: null },
  { exercise_code: 'bound', height_cm: null, distance_cm: 250 },
  { exercise_code: 'back_squat', height_cm: null, distance_cm: null },
];

describe('the height / distance of a set', () => {
  it('keeps cm as they are and turns inches into cm, to a tenth', () => {
    expect(toCm(312, 'cm')).toBe(312);
    expect(toCm(30, 'in')).toBe(76.2);
    expect(toCm(36, 'in')).toBe(91.4);
    // …and back again for the input box.
    expect(fromCm(76.2, 'in')).toBe(30);
    expect(fromCm(312, 'cm')).toBe(312);
    expect(fromCm(250, 'in')).toBe(98.4);
  });

  it('names the two measures and the two units', () => {
    expect(measureName('height')).toBe('高度');
    expect(measureName('distance')).toBe('距离');
    expect(unitName('cm')).toBe('cm');
    expect(unitName('in')).toBe('英寸');
  });

  it('reads a typed value, blank for a set without one, and turns away what no jump could be', () => {
    expect(parseMeasure('312', 'cm', 'height')).toEqual({ ok: true, cm: 312 });
    expect(parseMeasure('30', 'in', 'height')).toEqual({ ok: true, cm: 76.2 });
    expect(parseMeasure('250', 'cm', 'distance')).toEqual({ ok: true, cm: 250 });
    // A comma decimal is read like a dot (a phone keyboard in some languages types one).
    expect(parseMeasure('76,2', 'cm', 'height')).toEqual({ ok: true, cm: 76.2 });
    expect(parseMeasure('  ', 'cm', 'height')).toEqual({ ok: true, cm: null });
    expect(parseMeasure('abc', 'cm', 'height')).toEqual({ ok: false, problem: '高度要填一个数' });
    expect(parseMeasure('0', 'cm', 'height').ok).toBe(false);
    // 600 cm is taller than any box; the limit is written in the unit that was typed in.
    expect(parseMeasure('600', 'cm', 'height')).toEqual({ ok: false, problem: '高度要在 0–500 cm 之间，检查一下输入' });
    expect(parseMeasure('300', 'in', 'height')).toEqual({ ok: false, problem: '高度要在 0–196.9 英寸 之间，检查一下输入' });
    // A bound goes farther than a jump goes high.
    expect(parseMeasure('600', 'cm', 'distance')).toEqual({ ok: true, cm: 600 });
  });

  it('writes a value in cm and reads the day’s best off the sets', () => {
    expect(measureText('height', 312)).toBe('高度 312 cm');
    expect(measureText('distance', 250)).toBe('距离 250 cm');
    expect(loggedMeasure(sets, 'two_step_jump', 'height')).toBe(316);
    expect(loggedMeasure(sets, 'two_step_jump', 'distance')).toBeNull();
    expect(loggedMeasure(sets, 'bound', 'distance')).toBe(250);
    expect(loggedMeasure(sets, 'back_squat', 'height')).toBeNull();
    expect(loggedMeasure(sets, 'never_trained', 'height')).toBeNull();
  });

  it('says which measure an item carries — and neither (the default) for a lift', () => {
    expect(itemMeasure(sets, 'two_step_jump')).toBe('height');
    expect(itemMeasure(sets, 'bound')).toBe('distance');
    expect(itemMeasure(sets, 'back_squat')).toBeNull();
    expect(measureLine(sets, 'two_step_jump')).toBe('高度 316 cm');
    expect(measureLine(sets, 'bound')).toBe('距离 250 cm');
    expect(measureLine(sets, 'back_squat')).toBeNull();
  });
});
