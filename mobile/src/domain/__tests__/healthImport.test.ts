import { setLang, tr } from '@/i18n';

import { parseHealthImport, parseSleepHours, SAMPLE_IMPORT } from '../healthImport';

describe('parseSleepHours', () => {
  it.each([
    ['7.4', 7.4],
    ['7:24', 7.4],
    ['7小时24分钟', 7.4],
    ['7 hr 24 min', 7.4],
    ['7h 24m', 7.4],
    ['444 分钟', 7.4],
    ['26640 秒', 7.4],
    ['444', 7.4], // bare minutes
    ['26640', 7.4], // bare seconds
  ])('%s → %f h', (raw, h) => {
    expect(parseSleepHours(raw)).toBeCloseTo(h);
  });

  it('is null without a number', () => {
    expect(parseSleepHours('')).toBeNull();
  });
});

describe('parseHealthImport', () => {
  afterEach(() => setLang('zh'));

  it('reads what the Shortcut copies, units and all', () => {
    expect(parseHealthImport(SAMPLE_IMPORT)).toEqual({ values: { sleep: 7.4, sleepScore: 82 }, problems: [] });
  });

  it('reads the English sample, as the Shortcut copies it on an English iPhone', () => {
    setLang('en');
    expect(parseHealthImport(tr(SAMPLE_IMPORT))).toEqual({ values: { sleep: 7.4, sleepScore: 82 }, problems: [] });
  });

  it('takes the score line as the score, not as so many hours of sleep', () => {
    // Both lines say 睡眠, so the score has to be recognised first.
    expect(parseHealthImport('睡眠分数: 82\n睡眠: 7小时24分钟')!.values).toEqual({ sleepScore: 82, sleep: 7.4 });
    expect(parseHealthImport('Sleep Score: 78')!.values).toEqual({ sleepScore: 78 });
  });

  it('rounds to each metric’s precision and takes a decimal comma', () => {
    const r = parseHealthImport('睡眠：7,44 小时\n睡眠得分 82,5')!;
    expect(r.values).toEqual({ sleep: 7.4, sleepScore: 83 });
  });

  it('reads single-line JSON', () => {
    expect(parseHealthImport('{"sleep": 26640, "sleepScore": 81}')!.values).toEqual({ sleep: 7.4, sleepScore: 81 });
  });

  it('keeps the first value of each and skips lines without a number', () => {
    expect(parseHealthImport('Jump Attack 恢复数据\n睡眠: 7.5\n睡眠: 8\n睡眠分数:\n睡眠分数: 76')!.values).toEqual({ sleep: 7.5, sleepScore: 76 });
  });

  it('drops values that cannot be right', () => {
    const r = parseHealthImport('睡眠: 7.5\n睡眠分数: 180')!;
    expect(r.values).toEqual({ sleep: 7.5 });
    expect(r.problems).toEqual([expect.stringContaining('睡眠分数')]);
  });

  it('is null for unrelated text', () => {
    expect(parseHealthImport('https://example.com 123')).toBeNull();
    expect(parseHealthImport('')).toBeNull();
  });
});
