#!/usr/bin/env node
// Turns the Pages training log (ref/period training log.pages) into a Jump Attack backup file the app can restore,
// plus a readable Markdown copy of what was read out of it.
//
//   node tools/period-log/build-backup.mjs \
//     --pages "ref/period training log.pages" --ocr <tsv from ocr.swift> [--out backups/…json]
//
// Without --ocr the screenshots are skipped and only the typed text is imported; with it, the days that were only
// screenshots get their exercises from the OCR (tools/period-log/README.md has the two commands that make the TSV).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { codeFor, kindFor } from './exercise-codes.mjs';
import { readPages } from './pages.mjs';
import { parseOcrTsv, parseLoadCell, parseSetsCell } from './parse-ocr.mjs';
import { cleanNote, parseLog } from './parse-log.mjs';

/** The app's schema this file was written against (PRAGMA user_version of mobile/src/db/migrations.ts). */
export const SCHEMA_VERSION = 27;
const FORMAT = 'jump-attack-backup';
const PLAN_TEMPLATE = 'jump-4-1';

const midday = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0).toISOString();
};
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The app's Prescription for one logged exercise; the block letter is the log's own (A1 and A2 are both A). */
export function prescriptionFor(item, letter) {
  const code = codeFor(item.name);
  return {
    code,
    name: item.name,
    kind: kindFor(code, item.loadKg != null),
    sets: item.sets,
    reps: item.reps,
    ...(item.seconds ? { seconds: true } : {}),
    ...(item.perSide ? { perSide: true } : {}),
    ...(item.loadKg != null ? { loaded: true } : {}),
    ...(item.note ? { cue: String(item.note).slice(0, 120) } : {}),
    group: letter,
  };
}

/** Block letters in the order they first appear: 'A1' and 'A2' share 'A'; anything without a block gets the next free one. */
export function lettersFor(items) {
  const used = [];
  const out = [];
  for (const item of items) {
    const own = item.block ? String(item.block)[0].toUpperCase() : null;
    if (own) {
      if (!used.includes(own)) used.push(own);
      out.push(own);
      continue;
    }
    const next = 'ABCDEFGH'.split('').find((l) => !used.includes(l)) ?? 'A';
    used.push(next);
    out.push(next);
  }
  return out;
}

/** OCR rows of one screenshot as exercises: sets × reps and load parsed, anything else kept as the note. */
export function itemsFromOcr(rows) {
  const items = [];
  for (const row of rows) {
    const sets = parseSetsCell(row.setsText);
    if (!sets) continue;
    items.push({
      name: row.name,
      block: row.block ?? null,
      sets: sets.sets,
      reps: sets.reps,
      perSide: sets.perSide,
      seconds: sets.seconds,
      loadKg: parseLoadCell(row.loadText),
      note: cleanNote(row.note),
    });
  }
  return items;
}

/** The log's injuries as the app's sites: a wrist counts as the app's elbow/wrist site. */
export function injurySite(what) {
  const t = String(what).toLowerCase();
  if (/wrist|tfcc|hand|elbow/.test(t)) return 'elbow';
  if (/ankle/.test(t)) return 'ankle';
  if (/knee/.test(t)) return 'knee';
  if (/hamstring/.test(t)) return 'hamstring';
  if (/achilles/.test(t)) return 'achilles';
  if (/calf/.test(t)) return 'calf';
  if (/foot/.test(t)) return 'foot';
  if (/shoulder/.test(t)) return 'shoulder';
  if (/quad/.test(t)) return 'quad';
  return 'other';
}

/**
 * Tests that belong in test_session/trial: the jump tests and the strength tests, each under the metric the app
 * already has for it (domain/metrics.ts) — the body-test sheet keeps only what has no metric of its own.
 */
const TEST_METRICS = { squat1rm: 'squat_1rm', approachTouch: 'approach_touch', cmjFree: 'cmj', sj: 'sj' };
/** Tests that belong on the body-test sheet: the numbers with no metric of their own (IMTP, Keiser). */
const BODY_TESTS = {
  imtpPeak: 'bt_imtp_peak_force',
  imtp200: 'bt_imtp_200ms',
  keiserSquat: 'bt_keiser_squat_power',
  keiserCalfPower: 'bt_keiser_calf_power',
};

/** "上午" / "下午" / "第 2 节": how a session of a multi-session day is named. */
function sessionName(session, position, count) {
  if (session.part === 'am') return '上午';
  if (session.part === 'noon') return '中午';
  if (session.part === 'pm') return '下午';
  return count > 1 ? `第 ${position + 1} 节` : '训练';
}


/** Which of the session's touch heights (domain/reach.ts ReachKey) a jump's name stands for, or null. */
function reachKeyOf(name) {
  const n = String(name ?? '');
  if (/一步|1\s*步/.test(n)) return 'step1';
  if (/两步|2\s*步/.test(n)) return 'step2';
  if (/三步|3\s*步/.test(n)) return 'step3';
  if (/助跑/.test(n)) return 'step3';
  return null;
}

/** A touch height written next to a jump ("312cm"): between a child's reach and the top of the backboard. */
function heightCm(text) {
  const m = /(\d{3})\s*(?:cm|厘米)/i.exec(String(text ?? ''));
  const v = m ? Number(m[1]) : null;
  return v != null && v >= 150 && v <= 420 ? v : null;
}

/**
 * The day's touch heights by run-up: what the tests block measured (原地 / 两步摸高) and what was written next to a step
 * jump ("两步跳 3x5 312cm"). Null when the day recorded none.
 */
export function reachFor(day, sessions) {
  const reach = {};
  for (const t of day.tests) {
    if (t.kind !== 'touch' || t.run === 'approach') continue;
    if (t.cm >= 150 && t.cm <= 420) reach[t.run] = t.cm;
  }
  for (const s of sessions) {
    for (const item of s.items) {
      const key = reachKeyOf(item.name);
      // The height read off the item line itself (its own field) or, on an older parse, out of the cue.
      const cm = item.heightCm ?? heightCm(item.note);
      if (key && cm != null) reach[key] = cm;
    }
  }
  return Object.keys(reach).length ? reach : null;
}

/**
 * The backup's tables out of the parsed log. One training day becomes: a day_session row per session (with its own
 * RPE and minutes), a workout row for the day (so the workout screen opens it) and a set_log row per set (so
 * 动作负荷 draws it). Sleep goes in as rec_sleep readings, body mass as weigh-ins, injuries as injury rows and the
 * tests where they belong.
 */
export function buildTables(days) {
  const tables = { athlete: [], plan: [], workout: [], set_log: [], day_session: [], daily_load: [], test_session: [], trial: [], injury: [], body_test: [] };
  let workoutId = 0;
  let setLogId = 0;
  let daySessionId = 0;
  let trialId = 0;
  let bodyTestId = 0;
  let sessionSeq = 0;
  const seenInjuries = new Set();
  const seenTests = new Set();
  const firstDate = days[0]?.date ?? today();

  tables.athlete.push({
    id: 1,
    name: '我自己',
    body_mass_kg: null,
    standing_reach_cm: null,
    created_at: midday(firstDate),
    leg_length_cm: null,
    squat_height_cm: null,
    rim_height_cm: null,
    dunk_clearance_cm: null,
    goal_date: null,
    is_demo: 0,
    target_touch_cm: null,
    height_cm: null,
  });
  tables.plan.push({
    id: 1,
    athlete_id: 1,
    template_code: PLAN_TEMPLATE,
    start_date: firstDate,
    weekdays: '[]',
    created_at: midday(firstDate),
    ended_at: null,
    deloads: '[]',
    blocks: '[]',
    week_marks: '[]',
  });

  const addTrial = (date, metric, value, detail) => {
    sessionSeq += 1;
    const id = `log-${metric}-${date}-${sessionSeq}`;
    tables.test_session.push({ id, athlete_id: 1, metric_code: metric, started_at: midday(date) });
    trialId += 1;
    tables.trial.push({
      id: trialId,
      session_id: id,
      value,
      flight_ms: null,
      fps: null,
      takeoff_frame: null,
      landing_frame: null,
      video_uri: null,
      created_at: midday(date),
      load_kg: null,
      detail: JSON.stringify({ source: 'log', ...detail }),
    });
  };
  const bodyTest = (date, metric, value) => {
    // The same number written twice (once in the day, once in the "metrics" summary block) is one measurement.
    if (tables.body_test.some((r) => r.metric === metric && r.value === value)) return;
    bodyTestId += 1;
    tables.body_test.push({ id: bodyTestId, athlete_id: 1, date, metric, value, created_at: midday(date) });
  };
  const bodyValue = (date, metric) => tables.body_test.find((r) => r.date === date && r.metric === metric)?.value ?? null;

  for (const day of days) {
    const sessions = day.sessions.filter((s) => s.items.length > 0);

    sessions.forEach((s, position) => {
      const letters = lettersFor(s.items);
      const items = s.items.map((item, i) => prescriptionFor(item, letters[i]));
      daySessionId += 1;
      tables.day_session.push({
        id: daySessionId,
        athlete_id: 1,
        date: day.date,
        position,
        name: sessionName(s, position, sessions.length),
        focus: s.notes.join(' · ').slice(0, 300),
        items: JSON.stringify(items),
        created_at: midday(day.date),
        rpe: s.rpe,
        minutes: s.minutes,
      });
    });

    if (sessions.length === 0) {
      // No exercises on paper for the day, but it was given a load: keep that on its own (daily_load).
      const rpe = day.sessions.map((s) => s.rpe).find((v) => v != null) ?? null;
      const minutes = day.sessions.map((s) => s.minutes).find((v) => v != null) ?? null;
      if (rpe != null && minutes != null) {
        tables.daily_load.push({ id: tables.daily_load.length + 1, athlete_id: 1, date: day.date, rpe, minutes, created_at: midday(day.date) });
      }
    } else {
      workoutId += 1;
      const items = sessions.flatMap((s, position) => {
        const letters = lettersFor(s.items);
        return s.items.map((item, i) => ({
          ...prescriptionFor(item, letters[i]),
          ...(sessions.length > 1 ? { session: sessionName(s, position, sessions.length) } : {}),
        }));
      });
      const startedAt = midday(day.date);
      const reach = reachFor(day, sessions);
      const reachJson = reach ? JSON.stringify(reach) : null;
      const dayMinutes = sessions.map((s) => s.minutes).find((v) => v != null) ?? null;
      tables.workout.push({
        id: workoutId,
        plan_id: 1,
        date: day.date,
        session_code: 'LOG',
        readiness: 'unknown',
        cmj_drop: null,
        adjustments: '[]',
        started_at: startedAt,
        finished_at: dayMinutes != null ? new Date(Date.parse(startedAt) + (dayMinutes + 10) * 60000).toISOString() : null,
        reason: null,
        session_rpe: null,
        duration_min: null,
        swaps: '{}',
        items: JSON.stringify(items),
        start_time: null,
        reach: reachJson,
      });
      // A day can hold the same exercise twice (two names that map to one code): its sets carry on numbering, or the
      // second set of rows would collide with the first (set_log is unique per workout, exercise and set number).
      const nextSetNo = new Map();
      for (const s of sessions) {
        for (const item of s.items) {
          if (!(item.sets >= 1) || !(item.reps >= 1)) continue;
          const code = codeFor(item.name);
          const from = nextSetNo.get(code) ?? 1;
          nextSetNo.set(code, from + Math.min(item.sets, 12));
          for (let n = from; n < from + Math.min(item.sets, 12); n++) {
            setLogId += 1;
            // 高度 / 距离 as the log wrote them (cm, inches converted): a height per set when the line gave one each
            // ("30inches 1set/ 36inches 3sets"), else the item's own height on every set; null is the default.
            const heightCm = item.setHeights
              ? (item.setHeights[Math.min(n - from, item.setHeights.length - 1)] ?? null)
              : (item.heightCm ?? null);
            tables.set_log.push({
              id: setLogId,
              workout_id: workoutId,
              exercise_code: code,
              set_no: n,
              reps: item.reps,
              load_kg: item.loadKg,
              rpe: null,
              created_at: startedAt,
              mean_velocity: null,
              trial_id: null,
              height_cm: heightCm,
              distance_cm: item.distanceCm ?? null,
            });
          }
        }
      }
    }

    if (day.sleepH != null) addTrial(day.date, 'rec_sleep', day.sleepH, { quality: day.sleepQuality ?? null });
    if (day.bodyKg != null) addTrial(day.date, 'body_mass', day.bodyKg, {});

    for (const inj of day.injuries) {
      // A healing note ("left knee 99% healed") without a date of its own is not a new injury.
      if (!inj.dated && /healed|tfcc|%/i.test(inj.what)) continue;
      const site = injurySite(`${inj.side ?? ''} ${inj.what}`);
      const key = `${inj.date}:${site}:${inj.side ?? ''}`;
      if (seenInjuries.has(key)) continue;
      seenInjuries.add(key);
      tables.injury.push({
        id: tables.injury.length + 1,
        athlete_id: 1,
        date: inj.date,
        kind: 'session',
        site,
        pain: 0,
        impact: 0,
        onset: /twist|歪|tfcc|pulling|pull the/i.test(inj.what) ? 'acute' : 'overuse',
      });
    }

    for (const test of day.tests) {
      // The same reading repeated (a "metrics" block restating the day's tests) counts once.
      const value0 = test.cm ?? test.kg ?? test.n ?? test.w ?? null;
      const key = `${test.kind}:${test.run ?? ''}:${value0}`;
      if (seenTests.has(key)) continue;
      if (test.kind === 'touch' && test.run !== 'approach') continue;
      const metric =
        test.kind === 'touch' ? TEST_METRICS.approachTouch : (TEST_METRICS[test.kind] ?? null);
      if (metric) {
        seenTests.add(key);
        addTrial(day.date, metric, test.cm ?? test.kg, {});
        continue;
      }
      const bodyMetric = BODY_TESTS[test.kind];
      if (bodyMetric) {
        seenTests.add(key);
        const value = test.cm ?? test.n ?? test.w ?? test.kg ?? null;
        if (value != null) bodyTest(day.date, bodyMetric, value);
      }
    }
    // DSI is the 200 ms force over the peak force of the day's own sheet. EUR (CMJ ÷ SJ) is not stored: the diagnosis
    // works it out of the cmj and sj tests themselves (domain/dunk.ts).
    const peak = bodyValue(day.date, BODY_TESTS.imtpPeak);
    const early = bodyValue(day.date, BODY_TESTS.imtp200);
    if (peak && early != null) bodyTest(day.date, 'bt_dsi', Math.round((early / peak) * 100) / 100);
  }

  const lastBw = [...tables.test_session].reverse().find((s) => s.metric_code === 'body_mass');
  if (lastBw) tables.athlete[0].body_mass_kg = tables.trial.find((t) => t.session_id === lastBw.id)?.value ?? null;
  return tables;
}

/**
 * Days that were only screenshots get their exercises from the OCR; a day that already has typed exercises keeps them,
 * because the typed lines are the ones the athlete wrote out themselves.
 */
export function mergeOcr(days, screenshots) {
  let filled = 0;
  for (const shot of screenshots) {
    let day = days.find((d) => d.date === shot.date);
    if (!day) {
      day = {
        dayNo: shot.dayNo,
        date: shot.date,
        deload: false,
        rest: false,
        sessions: [{ part: null, items: [], notes: [], rpe: null, minutes: null }],
        injuries: [],
        sleepH: null,
        sleepQuality: null,
        bodyKg: null,
        notes: [],
        tests: [],
        block: null,
      };
      days.push(day);
      days.sort((a, b) => a.date.localeCompare(b.date));
    }
    if (day.sessions.some((s) => s.items.length > 0)) continue;
    const items = itemsFromOcr(shot.items);
    if (!items.length) continue;
    const session = day.sessions[0];
    session.items.push(...items);
    session.notes.push(`截图 OCR：${shot.file}`);
    filled += 1;
  }
  return { days, filled };
}

/** A readable copy of what was read out: one heading per training day, exercises with sets × reps and load. */
export function summaryMarkdown(days, tables) {
  const out = ['# 训练记录（从 ref/period training log.pages 导出）', ''];
  out.push(`- 训练日：${days.filter((d) => d.sessions.some((s) => s.items.length > 0)).length} 天，休息日 ${days.filter((d) => d.rest).length} 天`);
  out.push(`- 动作组：${tables.day_session.length} 节、${tables.set_log.length} 组、${tables.workout.length} 次训练课`);
  out.push(`- 睡眠：${tables.test_session.filter((s) => s.metric_code === 'rec_sleep').length} 晚；伤病：${tables.injury.length} 条；体测：${tables.body_test.length} 项`);
  out.push('');
  for (const day of days) {
    const sessions = day.sessions.filter((s) => s.items.length > 0);
    if (sessions.length === 0 && !day.rest && day.sleepH == null && day.tests.length === 0 && day.injuries.length === 0) continue;
    out.push(`## ${day.date} · Day${day.dayNo}${day.rest ? ' · 休息日' : ''}${day.deload ? ' · deload week' : ''}`);
    const meta = [];
    if (day.sleepH != null) meta.push(`睡眠 ${day.sleepH}h${day.sleepQuality ? `（${day.sleepQuality}）` : ''}`);
    if (day.bodyKg != null) meta.push(`体重 ${day.bodyKg} kg`);
    if (meta.length) out.push(meta.join(' · '));
    for (const s of sessions) {
      const title = [s.part === 'am' ? '上午' : s.part === 'pm' ? '下午' : s.part === 'noon' ? '中午' : null, s.rpe != null ? `RPE ${s.rpe}` : null, s.minutes != null ? `${s.minutes} 分钟` : null]
        .filter(Boolean)
        .join(' · ');
      if (title) out.push(`**${title}**`);
      for (const item of s.items) {
        const dose = `${item.sets}×${item.reps}${item.seconds ? '秒' : ''}${item.perSide ? '/侧' : ''}`;
        // 高度 / 距离 as they went into set_log, in cm whatever the log wrote (inches converted).
        const measured = [];
        if (item.setHeights) measured.push(`高度 ${item.setHeights.join(' / ')} cm`);
        else if (item.heightCm != null) measured.push(`高度 ${item.heightCm} cm`);
        if (item.distanceCm != null) measured.push(`距离 ${item.distanceCm} cm`);
        out.push(
          `- ${item.block ? item.block + ' ' : ''}${item.name} — ${dose}${item.loadKg != null ? ` @ ${item.loadKg} kg` : ''}${measured.length ? ` · ${measured.join(' · ')}` : ''}${item.note ? `（${item.note}）` : ''}`,
        );
      }
    }
    // The same value the backup stores (a Keiser test keeps its watts, not the load it was done with).
    for (const t of day.tests) out.push(`- 测试：${t.kind}${t.run ? `/${t.run}` : ''} ${t.cm ?? t.n ?? t.w ?? t.kg ?? ''}`);
    out.push('');
  }
  return out.join('\n');
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const pagesPath = path.resolve(arg('pages', path.join(root, 'ref/period training log.pages')));
  const ocrPath = arg('ocr', null);
  const outPath = path.resolve(arg('out', path.join(root, 'backups', `period-training-log-${today()}.json`)));
  const summaryPath = outPath.replace(/\.json$/, '.md');

  const pages = readPages(pagesPath);
  const { days } = parseLog(pages.lines);
  let filled = 0;
  if (ocrPath) {
    const { screenshots } = parseOcrTsv(fs.readFileSync(path.resolve(ocrPath), 'utf8'));
    filled = mergeOcr(days, screenshots).filled;
  } else {
    console.log('（没有 --ocr：只导入手写文字，截图里的课不进这份备份）');
  }
  const tables = buildTables(days);
  const backup = { format: FORMAT, schema_version: SCHEMA_VERSION, exported_at: new Date().toISOString(), tables };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(backup, null, 2));
  fs.writeFileSync(summaryPath, summaryMarkdown(days, tables));

  const items = tables.day_session.reduce((n, r) => n + JSON.parse(r.items).length, 0);
  console.log(`天 ${days.length}（有动作的 ${new Set(tables.day_session.map((r) => r.date)).size} 天，OCR 补 ${filled} 天）`);
  console.log(`节 ${tables.day_session.length}，动作 ${items}，组 ${tables.set_log.length}，训练课 ${tables.workout.length}，日负荷 ${tables.daily_load.length}`);
  console.log(`睡眠 ${tables.test_session.filter((s) => s.metric_code === 'rec_sleep').length} 晚，1RM/摸高测试 ${tables.test_session.filter((s) => s.metric_code !== 'rec_sleep' && s.metric_code !== 'body_mass').length}，体测 ${tables.body_test.length}，伤病 ${tables.injury.length}`);
  console.log(`→ ${outPath}\n→ ${summaryPath}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();


