// node --test tools/period-log/*.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { buildTables, lettersFor, mergeOcr, prescriptionFor, reachFor } from './build-backup.mjs';
import { codeFor } from './exercise-codes.mjs';
import { parseLoadCell, parseOcrFile, parseSetsCell } from './parse-ocr.mjs';
import { cleanNote, parseDistanceCm, parseExercise, parseHeights, parseInjury, parseLog, parseTests, sleepHours, toMinutes } from './parse-log.mjs';

test('an exercise line reads sets, reps, per side and the load', () => {
  assert.deepEqual(parseExercise('高拉 4x5 60kg'), { name: '高拉', sets: 4, reps: 5, seconds: undefined, perSide: false, loadKg: 60, note: undefined });
  assert.equal(parseExercise('全蹲 4x10 75kg 脚外旋20deg 臀部发力').note, '脚外旋20deg 臀部发力');
  assert.equal(parseExercise('侧弓箭步 L/R 3x10 20kg').perSide, true);
  assert.equal(parseExercise('单腿分腿蹲 3x10 50kg 单侧').loadKg, 50);
  assert.equal(parseExercise('负重仰卧 3x30 20lb').loadKg, 9);
  assert.equal(parseExercise('单腿提踵 3x10 20的片 史密斯').loadKg, 20);
  // "3x65kg" is 3 sets at 65 kg with the reps left out; a line that could mean two things stays a note.
  const setsOnly = parseExercise('power clean 3x65kg 每个间歇20s');
  assert.deepEqual([setsOnly.sets, setsOnly.reps, setsOnly.loadKg], [3, 1, 65]);
  assert.match(setsOnly.note, /次数没写/);
  assert.equal(parseExercise('power clean 3x5360kg 没顶肘'), null);
  // Not an exercise line: no sets × reps, or numbers that make no sense.
  assert.equal(parseExercise('A 16kg 6'), null);
  assert.equal(parseExercise('热身 泡沫轴 髋4项 动态'), null);
  assert.equal(parseExercise('深蹲 40x10 100kg'), null);
});

test('a time set keeps its seconds, and a note keeps only the words', () => {
  const hold = parseExercise('保加利亚分腿蹲 2x30s L/R 20kg');
  assert.deepEqual([hold.sets, hold.reps, hold.seconds, hold.perSide], [2, 30, 30, true]);
  assert.equal(cleanNote('75kg 脚外旋20deg 臀部发力'), '脚外旋20deg 臀部发力');
  assert.equal(cleanNote('30s｜60s'), undefined);
  assert.equal(cleanNote('20lb'), undefined);
});

test('loads come out in kg, pounds and plates', () => {
  assert.equal(parseLoadCell('20kg'), 20);
  assert.equal(parseLoadCell('140lb'), 63.5);
  assert.equal(parseLoadCell('bw'), null);
  assert.equal(parseLoadCell(null), null);
});

test('a screenshot’s sets cell is sets × reps, per side when said so', () => {
  assert.deepEqual(parseSetsCell('3x10'), { sets: 3, reps: 10, perSide: false, seconds: undefined });
  assert.deepEqual(parseSetsCell('2x30SL/R'), { sets: 2, reps: 30, perSide: true, seconds: undefined });
  assert.equal(parseSetsCell('30min'), null);
});

test('sleep hours and minutes read the way the log writes them', () => {
  assert.equal(sleepHours('poor - 4.5h'), 4.5);
  assert.equal(sleepHours('6h'), 6);
  assert.equal(sleepHours('pretty poor'), null);
  assert.equal(toMinutes('70', 'm'), 70);
  assert.equal(toMinutes('1', 'h'), 60);
});

test('a day header, its blocks, RPE, minutes and notes', () => {
  const lines = ['Day9 2026.11.5', 'A1', '高拉 4x5 65kg', 'A2', '坐姿跳 4x5', 'D1', '分腿蹲 3x10 60kg', '站姿提踵 3x12 史密斯两边各25kg', '总耗时 60min', 'PRE 8'];
  const { days } = parseLog(lines);
  assert.equal(days.length, 1);
  const day = days[0];
  assert.equal(day.date, '2026-11-05');
  assert.equal(day.sessions[0].rpe, 8);
  assert.equal(day.sessions[0].minutes, 60);
  assert.deepEqual(day.sessions[0].items.map((i) => [i.block, i.name, i.sets, i.reps, i.loadKg]), [
    ['A1', '高拉', 4, 5, 65],
    ['A2', '坐姿跳', 4, 5, null],
    ['D1', '分腿蹲', 3, 10, 60],
    ['D1', '站姿提踵', 3, 12, 25],
  ]);
});

test('two sessions in one day keep their own RPE and minutes', () => {
  const lines = ['Day56 2026.12.21', 'rest day', '中午', 'A1 实力推 4x8 10kg', 'rpe 3', 'tt 30min', '晚', 'A1 引体 4x6 bw', 'rpe 2', 'tt 15min'];
  const { days } = parseLog(lines);
  const [day] = days;
  assert.equal(day.rest, false, 'a rest day with exercises is a training day');
  const sessions = day.sessions.filter((s) => s.items.length > 0);
  assert.deepEqual(sessions.map((s) => [s.part, s.rpe, s.minutes]), [
    ['noon', 3, 30],
    ['pm', 2, 15],
  ]);
  const tables = buildTables([day]);
  assert.deepEqual(tables.day_session.map((r) => [r.name, r.rpe, r.minutes]), [
    ['中午', 3, 30],
    ['下午', 2, 15],
  ]);
});

test('sleep, body mass, injuries and the tests a day carries', () => {
  const lines = [
    'Day51 2026.12.16',
    'sleep quality',
    'poor - 4.5h',
    'injuries：',
    'left wrist tfcc 2026.11.17 90% healed',
    'right ankle 2026.11.13 85% healed',
    'left knee 99% 2026.11.27',
    'bw 74kg',
    'keiser squat - 190kg 1850w',
    'A1 实力推 4x8 10kg',
  ];
  const { days } = parseLog(lines);
  const [day] = days;
  assert.equal(day.sleepH, 4.5);
  assert.equal(day.sleepQuality, 'poor');
  assert.equal(day.bodyKg, 74);
  assert.deepEqual(day.injuries.map((i) => `${i.date}:${i.side}:${i.what}`), ['2026-11-17:left:wrist tfcc', '2026-11-13:right:ankle', '2026-11-27:left:knee']);
  assert.deepEqual(day.tests.map((t) => t.kind), ['keiserSquat']);
  const tables = buildTables([day]);
  assert.deepEqual(tables.injury.map((r) => [r.date, r.site, r.onset]), [
    ['2026-11-17', 'elbow', 'acute'],
    ['2026-11-13', 'ankle', 'overuse'],
    ['2026-11-27', 'knee', 'overuse'],
  ]);
  assert.deepEqual(tables.body_test.map((r) => [r.metric, r.value]), [['bt_keiser_squat_power', 1850]]);
  assert.deepEqual(tables.test_session.map((s) => s.metric_code).sort(), ['body_mass', 'rec_sleep']);
});

test('a healing note without a date of its own is not a second injury', () => {
  assert.equal(parseInjury('Tffcc of left hand —  70% healed', '2026-12-27').dated, false);
  assert.equal(parseInjury('left ankle hurts 遇到冷风', '2026-12-10').date, '2026-12-10');
});

test('test numbers: touch heights, 1RM, force plate and Keiser', () => {
  assert.deepEqual(parseTests('原地摸高 307'), [{ kind: 'touch', run: 'stand', cm: 307 }]);
  assert.deepEqual(parseTests('助跑摸高 315'), [{ kind: 'touch', run: 'approach', cm: 315 }]);
  assert.deepEqual(parseTests('1rm 测试 - 大腿平行地面，140kg-145kg之间，145kg卡住了'), [{ kind: 'squat1rm', kg: 142.5 }]);
  assert.deepEqual(parseTests('max force 3400 N'), [{ kind: 'imtpPeak', n: 3400 }]);
  assert.deepEqual(parseTests('200ms 2500N'), [{ kind: 'imtp200', n: 2500 }]);
  assert.deepEqual(parseTests('无摆臂 cmj 3次  50cm'), [{ kind: 'cmjFree', cm: 50 }]);
  assert.deepEqual(parseTests('摆臂 注意手臂下摆停一下 消除上摆速度 cmj 3次 55cm'), [{ kind: 'cmjArm', cm: 55 }]);
  assert.equal(parseTests('泡沫轴+髋关节+动态热身 3组冲刺'), null);
});

test('letters of a session: A1 and A2 share A, a missing block gets the next free letter', () => {
  assert.deepEqual(lettersFor([{ block: 'A1' }, { block: 'A2' }, { block: 'C1' }, { block: null }]), ['A', 'A', 'C', 'B']);
  assert.deepEqual(prescriptionFor({ name: '深蹲', sets: 4, reps: 10, loadKg: 80, note: '脚外旋' }, 'A'), {
    code: 'back_squat',
    name: '深蹲',
    kind: 'strength',
    sets: 4,
    reps: 10,
    loaded: true,
    cue: '脚外旋',
    group: 'A',
  });
});

test('a library code is only taken when the whole name fits it', () => {
  assert.equal(codeFor('深蹲'), 'back_squat');
  assert.equal(codeFor('踮脚尖下 全蹲'), 'back_squat');
  assert.equal(codeFor('power clean'), 'power_clean');
  assert.equal(codeFor('保加利亚分腿蹲'), 'split_squat');
  assert.equal(codeFor('卧推'), 'bench_press');
  // Two different exercises must not share one code: the app keys set logs by it.
  assert.equal(codeFor('单侧哑铃卧推'), '单侧哑铃卧推');
  assert.equal(codeFor('潘德雷划船'), '潘德雷划船');
  assert.equal(codeFor('高拉'), '高拉');
});

test('a day of two sessions logs one workout, and two presses keep their own sets', () => {
  const { days } = parseLog(['Day1 2026.11.05', 'A1 卧推 3x5 60kg', 'C1 单侧哑铃卧推 3x8 14kg', 'A2 卧推 2x5 60kg', 'tt 40min', 'rpe 7']);
  const tables = buildTables(days);
  assert.equal(tables.workout.length, 1);
  assert.ok(tables.workout[0].finished_at, 'a day with minutes is finished');
  assert.deepEqual([...new Set(tables.set_log.map((r) => r.exercise_code))].sort(), ['bench_press', '单侧哑铃卧推']);
  // The bench press is in the day twice: its sets carry on numbering instead of colliding.
  assert.deepEqual(
    tables.set_log.filter((r) => r.exercise_code === 'bench_press').map((r) => r.set_no),
    [1, 2, 3, 4, 5],
  );
  assert.equal(tables.day_session[0].rpe, 7);
  assert.equal(tables.day_session[0].minutes, 40);
});

test('a day with only a load (no exercises) lands in daily_load', () => {
  const { days } = parseLog(['Day1 2026.10.28', 'bench 60kg 5-6', '48min in total', '主观感受 整体5-6分之间']);
  const tables = buildTables(days);
  assert.equal(tables.day_session.length, 0);
  assert.deepEqual(tables.daily_load.map((r) => [r.date, r.rpe, r.minutes]), [['2026-10-28', 5.5, 48]]);
  assert.equal(tables.workout.length, 0);
});

test('OCR rows become exercises, and a day with typed exercises keeps them', () => {
  const cells = [
    { x: 0.04, y: 0.28, text: 'A' },
    { x: 0.09, y: 0.27, text: '弓步蹲（等长）' },
    { x: 0.38, y: 0.28, text: '2x30SL/R' },
    { x: 0.64, y: 0.27, text: '20kg' },
    { x: 0.04, y: 0.41, text: 'B' },
    { x: 0.09, y: 0.4, text: '臀推等长' },
    { x: 0.38, y: 0.4, text: '3x10' },
    { x: 0.64, y: 0.4, text: 'bw' },
    { x: 0.4, y: 0.02, text: 'Day9 （2026.11.5）' },
  ];
  const shot = parseOcrFile(cells);
  assert.equal(shot.date, '2026-11-05');
  assert.equal(shot.dayNo, 9);
  assert.deepEqual(shot.items.map((i) => [i.block, i.name, i.setsText, i.loadText]), [
    ['A', '弓步蹲（等长）', '2x30SL/R', '20kg'],
    ['B', '臀推等长', '3x10', 'bw'],
  ]);

  const emptyDay = () => [
    {
      date: '2026-11-05',
      dayNo: 9,
      rest: false,
      deload: false,
      sessions: [{ part: null, items: [], notes: [], rpe: null, minutes: null }],
      injuries: [],
      sleepH: null,
      sleepQuality: null,
      bodyKg: null,
      notes: [],
      tests: [],
      block: null,
    },
  ];
  const typed = emptyDay();
  typed[0].sessions[0].items = [{ name: '深蹲', sets: 4, reps: 10, loadKg: 80 }];
  assert.equal(mergeOcr(typed, [shot]).filled, 0, 'typed exercises win');
  const blank = emptyDay();
  assert.equal(mergeOcr(blank, [shot]).filled, 1);
  assert.equal(blank[0].sessions[0].items.length, 2);
});

test('a load typed into the exercise name belongs with the sets', () => {
  const mid = parseExercise('中腿跳 35kg 2x5');
  assert.equal(mid.name, '中腿跳');
  assert.equal(mid.loadKg, 35);
  assert.deepEqual([mid.sets, mid.reps], [2, 5]);
  // A load after the sets still wins, and pounds in the name are converted like any other.
  assert.equal(parseExercise('中腿跳 35kg 2x5 40kg').loadKg, 40);
  assert.equal(parseExercise('药球下砸 20lb 3x5').name, '药球下砸');
});

test('a timed set is one set per hold, with its load, and reads as seconds', () => {
  const { days } = parseLog(['Day1 2026.11.05', 'C 保加利亚分腿蹲 2x30s L/R 20kg', 'A1 等长 3x5s']);
  const [split, hold] = days[0].sessions[0].items;
  assert.deepEqual([split.name, split.sets, split.reps, split.seconds, split.loadKg], ['保加利亚分腿蹲', 2, 30, 30, 20]);
  assert.equal(hold.seconds, 5);

  const tables = buildTables(days);
  const items = JSON.parse(tables.workout[0].items);
  assert.equal(items[0].seconds, true);
  assert.equal(items[0].loaded, true);
  // Timed sets are logged like any other: 2 + 3 sets, each with the load the line gave (the hold has none).
  assert.equal(tables.set_log.length, 5);
  assert.deepEqual(tables.set_log.filter((r) => r.exercise_code === items[0].code).map((r) => [r.reps, r.load_kg]), [
    [30, 20],
    [30, 20],
  ]);
  assert.equal(JSON.parse(tables.workout[0].items)[1].seconds, true);
});

test('the three step touches land on the day they were jumped, off cues and the tests block', () => {
  const cueDay = {
    date: '2026-12-15',
    dayNo: 50,
    rest: false,
    deload: false,
    sessions: [
      {
        part: null,
        items: [
          { name: '两步跳', sets: 3, reps: 5, loadKg: null, note: '312cm' },
          { name: '助跑跳', sets: 1, reps: 3, loadKg: null, note: '315cm' },
          { name: '卧推', sets: 2, reps: 8, loadKg: 75, note: '' },
        ],
        notes: [],
        rpe: 4,
        minutes: 32,
      },
    ],
    injuries: [],
    sleepH: null,
    sleepQuality: null,
    bodyKg: null,
    notes: [],
    tests: [],
    block: null,
  };
  const testDay = {
    ...cueDay,
    date: '2026-12-10',
    sessions: [{ part: null, items: [{ name: '深蹲', sets: 4, reps: 8, loadKg: 100, note: '' }], notes: [], rpe: 4, minutes: 60 }],
    tests: [
      { kind: 'touch', run: 'stand', cm: 307 },
      { kind: 'touch', run: 'step2', cm: 311 },
      { kind: 'touch', run: 'approach', cm: 315 },
    ],
  };
  assert.deepEqual(reachFor(cueDay, cueDay.sessions), { step2: 312, step3: 315 });
  // The approach touch is a test of its own (test_session), not one of the four session heights.
  assert.deepEqual(reachFor(testDay, testDay.sessions), { stand: 307, step2: 311 });

  const tables = buildTables([cueDay, testDay]);
  assert.deepEqual(tables.workout.map((w) => w.reach), [JSON.stringify({ step2: 312, step3: 315 }), JSON.stringify({ stand: 307, step2: 311 })]);
  // A day with no height written down keeps the column empty rather than an empty object.
  const plain = buildTables(parseLog(['Day1 2026.11.05', 'A1 深蹲 4x8 100kg']).days);
  assert.equal(plain.workout[0].reach, null);
});

test('the jumps a sheet measures go to the app metrics, not to the body-test sheet', () => {
  const day = {
    date: '2026-12-20',
    dayNo: 58,
    rest: false,
    deload: false,
    sessions: [{ part: null, items: [{ name: '深蹲', sets: 3, reps: 5, loadKg: 100, note: '' }], notes: [], rpe: 4, minutes: 60 }],
    injuries: [],
    sleepH: null,
    sleepQuality: null,
    bodyKg: null,
    notes: [],
    tests: [
      { kind: 'cmjFree', cm: 50 },
      { kind: 'sj', cm: 45 },
      { kind: 'imtpPeak', n: 3332 },
      { kind: 'imtp200', n: 2463 },
      { kind: 'keiserSquat', kg: 190, w: 2850 },
    ],
    block: null,
  };
  const tables = buildTables([day]);
  // CMJ and SJ are the app's own jump tests; IMTP and Keiser are numbers only the sheet has.
  assert.deepEqual(tables.test_session.map((s) => s.metric_code).sort(), ['cmj', 'sj']);
  assert.deepEqual(tables.trial.map((t) => t.value).sort(), [45, 50]);
  assert.deepEqual(tables.body_test.map((r) => [r.metric, r.value]), [
    ['bt_imtp_peak_force', 3332],
    ['bt_imtp_200ms', 2463],
    ['bt_keiser_squat_power', 2850],
    ['bt_dsi', 0.74],
  ]);
  // EUR is worked out by the diagnosis off cmj and sj, so nothing named bt_eur is stored.
  assert.equal(tables.body_test.some((r) => r.metric === 'bt_eur'), false);
});

test('a height typed on a jump line is read off it, in cm or inches', () => {
  // "A 两步跳 3x5 312cm": the height the jump was done over, no longer part of the cue.
  assert.deepEqual(parseHeights('312cm'), { heightCm: 312, setHeights: null });
  assert.equal(parseExercise('A 两步跳 3x5 312cm').heightCm, 312);
  assert.equal(parseExercise('A 两步跳 3x5 312cm').note, undefined);
  // Inches are converted: 30 in = 76.2 cm.
  assert.equal(parseHeights('30inch').heightCm, 76.2);
  const inches = parseExercise('B2 两步跳 3x3 30inch 注意右腿蹬出去 距离2.5m左右');
  assert.deepEqual([inches.heightCm, inches.distanceCm, inches.note], [76.2, 250, '注意右腿蹬出去']);
  // A height per set: "3步跳 4x6 30inches 1set/ 36inches 3sets".
  const perSet = parseExercise('3步跳 4x6 30inches 1set/ 36inches 3sets');
  assert.deepEqual(perSet.setHeights, [76.2, 91.4, 91.4, 91.4]);
  // Nothing that is not a plausible height becomes one, and a lift has neither height nor distance.
  assert.deepEqual(parseHeights('箱高 8cm'), { heightCm: null, setHeights: null });
  const lift = parseExercise('深蹲 3x5 100kg');
  assert.deepEqual([lift.heightCm, lift.distanceCm, lift.setHeights], [undefined, undefined, undefined]);
  assert.equal(parseDistanceCm('距离2.5m左右'), 250);
  assert.equal(parseDistanceCm('距离 300'), null); // 300 m is no jump
  assert.equal(parseDistanceCm('240cm'), null); // no 距离 / 远度 in front of it: not a distance
  // What is read out does not stay in the cue.
  assert.equal(perSet.note, undefined);
});

test('the sets carry the height and the distance into set_log, in cm', () => {
  const day = {
    date: '2026-12-15',
    dayNo: 50,
    rest: false,
    deload: false,
    sessions: [
      {
        part: null,
        items: [
          { name: '两步跳', sets: 2, reps: 5, loadKg: null, heightCm: 312, note: undefined },
          { name: '3步跳', sets: 4, reps: 6, loadKg: null, heightCm: 76.2, setHeights: [76.2, 91.4, 91.4, 91.4], note: undefined },
          { name: '跨步跳', sets: 2, reps: 5, loadKg: null, distanceCm: 250, note: undefined },
          { name: '深蹲', sets: 2, reps: 5, loadKg: 100, note: undefined },
        ],
        notes: [],
        rpe: 4,
        minutes: 60,
      },
    ],
    injuries: [],
    sleepH: null,
    sleepQuality: null,
    bodyKg: null,
    notes: [],
    tests: [],
    block: null,
  };
  const rows = buildTables([day]).set_log;
  const of = (code) => rows.filter((r) => r.exercise_code === code).map((r) => [r.set_no, r.height_cm, r.distance_cm]);
  assert.deepEqual(of('两步跳'), [
    [1, 312, null],
    [2, 312, null],
  ]);
  // One height per set where the line gave them; a distance, and a lift with neither.
  assert.deepEqual(of('3步跳'), [
    [1, 76.2, null],
    [2, 91.4, null],
    [3, 91.4, null],
    [4, 91.4, null],
  ]);
  assert.deepEqual(of('bound'), [
    [1, null, 250],
    [2, null, 250],
  ]);
  assert.deepEqual(of('back_squat'), [
    [1, null, null],
    [2, null, null],
  ]);
});
