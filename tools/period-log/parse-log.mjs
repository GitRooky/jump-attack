// Parses the training log's own text (ref/period training log.pages) into days, sessions and exercises.
// The log is written by hand, so every rule here is a best effort with a sanity check: anything that does not parse
// cleanly is kept as a note on the day rather than guessed at.

const NUM = '(\\d+(?:\\.\\d+)?)';
const LB_TO_KG = 0.45359237;

/** "2026.11.5" / "2026-11-05" → "2026-11-05". */
export function isoDate(y, m, d) {
  return `${y}-${String(Number(m)).padStart(2, '0')}-${String(Number(d)).padStart(2, '0')}`;
}

const DAY_HEADER = new RegExp(`^Day\\s*(\\d+)\\s+(\\d{4})[.\\-/](\\d{1,2})[.\\-/](\\d{1,2})\\b(.*)$`, 'i');
const BLOCK_ONLY = /^([A-G])(\d)?$/;
const BLOCK_INLINE = /^([A-G]\d?)\s+(.+)$/;
const SETS = new RegExp(`^(.*?)\\s*(\\d{1,2})\\s*[x×X]\\s*(\\d{1,3})\\s*(s|秒)?\\s*(.*)$`);
const PART_MARK = /^(上午|中午|下午|晚上?|早上)$/;
const RPE_LINE = /^(?:rpe|pre)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*$/i;
const FEEL_LINE = /^(主观感受|整体感受|总体难度|整体)\s*[:：]*\s*(.+)$/;
const MINUTES_LINE = new RegExp(`^(?:tt|time|总时长|总耗时|总时间|时长)\\s*[:：]?\\s*${NUM}\\s*(min|m|h|分钟|小时)?\\s*$`, 'i');
const MINUTES_INLINE = new RegExp(`${NUM}\\s*(min|minutes?)\\s+in total|(?:总时长|总耗时)\\s*${NUM}\\s*(min|m|h)?`, 'i');

/** The hours in a sleep line, "4.5h" or "6 小时". */
export function sleepHours(line) {
  const m = new RegExp(`(?:^|[^\\d])${NUM}\\s*(?:h|hr|hrs|小时)\\s*$`, 'i').exec(line.trim());
  return m ? Number(m[1]) : null;
}

/** 60 → 60, "1h" → 60, "1.5h" → 90. */
export function toMinutes(value, unit) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return /^(h|小时)$/i.test(unit ?? '') ? Math.round(n * 60) : Math.round(n);
}

/** A load in kg out of whatever the line says after the sets: "60kg", "30lb", "20的片", "bw". */
export function parseLoad(tail) {
  const kg = /(\d+(?:\.\d+)?)\s*(?:kg|千克|公斤)/i.exec(tail);
  if (kg) return { loadKg: Number(kg[1]), bodyweight: false };
  const plate = /(\d+(?:\.\d+)?)\s*的片/.exec(tail);
  if (plate) return { loadKg: Number(plate[1]), bodyweight: false };
  const lb = /(\d+(?:\.\d+)?)\s*(?:lb|lbs)/i.exec(tail);
  if (lb) return { loadKg: Math.round(Number(lb[1]) * LB_TO_KG * 2) / 2, bodyweight: false };
  if (/\bbw\b/i.test(tail)) return { loadKg: null, bodyweight: true };
  return { loadKg: null, bodyweight: false };
}

const CM_PER_INCH = 2.54;
/** "312cm", "30inch" — a height typed on the item's line; the unit is cm or inches, kept as cm. */
const HEIGHT_TOKEN = /(\d+(?:\.\d+)?)\s*(inch(?:es)?|cm)\b/i;
/** "30inches 1set/ 36inches 3sets": the sets written out one height at a time. */
const HEIGHT_SEGMENT = /(\d+(?:\.\d+)?)\s*(inch(?:es)?|cm)\s*[x×*]?\s*(\d+)\s*sets?\b/gi;
/** "距离2.5m左右": how far the jump went, in metres unless it says cm. */
const DISTANCE_TOKEN = /(?:距离|远度)\s*(\d+(?:\.\d+)?)\s*(cm|厘米|m|米)?/i;

/** cm out of a height written in cm or inches, to a tenth of a cm. */
export function heightCmOf(value, unit) {
  const n = Number(value);
  return Math.round((/^in/i.test(unit) ? n * CM_PER_INCH : n) * 10) / 10;
}

/**
 * The height an item was done over, out of the words after the sets: "A 两步跳 3x5 312cm" → 312, "B2 两步跳 3x3 30inch"
 * → 76.2. When the line gives a height per set ("3步跳 4x6 30inches 1set/ 36inches 3sets") the sets are written out
 * in `setHeights`; anything that is not a plausible height stays where it was, as a note.
 */
export function parseHeights(tail) {
  const text = String(tail ?? '');
  const setHeights = [];
  HEIGHT_SEGMENT.lastIndex = 0;
  let seg;
  while ((seg = HEIGHT_SEGMENT.exec(text)) !== null) {
    const cm = heightCmOf(seg[1], seg[2]);
    const n = Math.min(Number(seg[3]) || 1, 12);
    for (let i = 0; i < n; i++) setHeights.push(cm);
  }
  if (setHeights.length > 0 && setHeights.every(plausibleHeight)) return { heightCm: setHeights[0], setHeights };
  const one = HEIGHT_TOKEN.exec(text);
  if (!one) return { heightCm: null, setHeights: null };
  const cm = heightCmOf(one[1], one[2]);
  return plausibleHeight(cm) ? { heightCm: cm, setHeights: null } : { heightCm: null, setHeights: null };
}

function plausibleHeight(cm) {
  return cm >= 10 && cm <= 500;
}

/** The distance an item went, cm: "距离2.5m左右" → 250. Null when the line names none. */
export function parseDistanceCm(tail) {
  const m = DISTANCE_TOKEN.exec(String(tail ?? ''));
  if (!m) return null;
  const n = Number(m[1]);
  const cm = /cm|厘米/i.test(m[2] ?? '') ? n : n * 100;
  return cm >= 10 && cm <= 5000 ? Math.round(cm * 10) / 10 : null;
}

/** One exercise line: name, sets × reps, per side, load, and the height / distance it was done over. Null when it is not one. */
export function parseExercise(line) {
  const m = SETS.exec(line);
  if (!m) return null;
  const [, rawName, setsText, repsText, seconds, tail] = m;
  // A load typed into the name ("中腿跳 35kg 2x5") belongs with the sets, not in the exercise's name.
  const named = /^(.*?)[\s\-]*(\d+(?:\.\d+)?)\s*(kg|lb|lbs)\s*$/i.exec(rawName.replace(/^[-–—•\s]+/, '').trim());
  const name = (named && named[1].trim() ? named[1] : rawName.replace(/^[-–—•\s]+/, '')).trim();
  if (!name) return null;
  const nameLoad = named && named[1].trim() ? (/^lb/i.test(named[3]) ? Math.round(Number(named[2]) * LB_TO_KG * 2) / 2 : Number(named[2])) : null;
  const sets = Number(setsText);
  const reps = Number(repsText);
  const rest = tail;
  // A rep count over 100 is a mis-typed line ("power clean 3x5360kg" could be 5 × 60 or 53 × …): left as a note.
  if (!(sets >= 1 && sets <= 12) || !(reps >= 1 && reps <= 100)) return null;
  // "3x65kg": the athlete wrote sets × load and left the reps out. Keep the load, take the reps as 1, say so.
  if (!named && /^\s*(kg|lb|lbs)/i.test(tail) && reps <= 400) {
    const unit = /^\s*(kg|lb|lbs)/i.exec(tail)[1];
    const load = /^lb/i.test(unit) ? Math.round(reps * LB_TO_KG * 2) / 2 : reps;
    const note = cleanNote(tail.replace(/^\s*(kg|lb|lbs)/i, ' '));
    return {
      name,
      sets,
      reps: 1,
      perSide: /\b(l\s*\/\s*r|r\s*\/\s*l)\b|每侧|\/侧|单侧/i.test(`${name} ${tail}`),
      loadKg: load,
      note: note ? `${note}（次数没写）` : '次数没写',
    };
  }
  const { loadKg, bodyweight } = parseLoad(rest);
  const time = Boolean(seconds) || /^\s*\d+\s*s\b/i.test(tail);
  const { heightCm, setHeights } = parseHeights(rest);
  const distanceCm = parseDistanceCm(rest);
  return {
    name,
    sets,
    reps,
    seconds: time ? reps : undefined,
    perSide: /\b(l\s*\/\s*r|r\s*\/\s*l)\b|每侧|\/侧|单侧/i.test(`${name} ${tail}`),
    loadKg: bodyweight ? null : (loadKg ?? nameLoad),
    ...(heightCm != null ? { heightCm } : {}),
    ...(setHeights ? { setHeights } : {}),
    ...(distanceCm != null ? { distanceCm } : {}),
    note: cleanNote(rest),
  };
}

/** What is left of a line once the sets, the load and the rest time are read out: "脚外旋20deg 臀部发力". */
export function cleanNote(text) {
  const out = String(text ?? '')
    .replace(/\d+(?:\.\d+)?\s*(?:kg|lb|lbs|千克|公斤)/gi, ' ')
    .replace(/\d+(?:\.\d+)?\s*的片/g, ' ')
    // The height and the distance become fields of their own (parseHeights / parseDistanceCm), not part of the cue.
    .replace(/\d+(?:\.\d+)?\s*(?:inch(?:es)?|cm)\s*(?:[x×*]?\s*\d+\s*sets?\b)?/gi, ' ')
    .replace(/(?:距离|远度)\s*\d+(?:\.\d+)?\s*(?:cm|厘米|m|米)?\s*(?:左右|上下)?/gi, ' ')
    .replace(/^\s*(l\/r|r\/l)\s*/i, ' ')
    .replace(/\b\d+\s*(?:s|sec|min)(?:\s*[|｜/]\s*\d+\s*(?:s|min))?/gi, ' ')
    .replace(/\b\d+\s*秒(?:\s*[|｜/]\s*\d+\s*秒)?/g, ' ')
    .replace(/\bbw\b/gi, ' ')
    .replace(/[（(]\s*[)）]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,，、|｜/·–—-]+|[\s,，、|｜/·–—-]+$/g, '')
    .trim();
  // A note of nothing but numbers or units says nothing.
  return out && !/^[\d\s.,，、|｜/·–—-]+$/.test(out) ? out : undefined;
}

/**
 * One injury mention: "left wrist tfcc 2026.11.17 90% healed" → { side, what, date, dated }. A line with no date of
 * its own ("left ankle hurts 遇到冷风") takes the day it was written on and is marked as undated, so a progress note
 * ("left knee 99% healed") never becomes a second injury.
 */
export function parseInjury(line, fallbackDate) {
  const anyDate = /(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/.exec(line);
  const m = /^(?:(left|right|both)\s+)?([A-Za-z][A-Za-z\s']*?)\s*(?:\d+\s*%\s*)?(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/i.exec(line);
  if (m) return { side: m[1] ?? null, what: m[2].trim(), date: isoDate(m[3], m[4], m[5]), dated: true };
  if (anyDate) {
    const words = line.replace(/\d+\s*%|\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2}|healed|%/gi, ' ').trim();
    const site = /(ankle|knee|wrist|tfcc|hand|hamstring|calf|foot|shoulder|elbow)/i.exec(words)?.[1];
    if (site) return { side: /^left/i.test(line) ? 'left' : /^right/i.test(line) ? 'right' : null, what: site.toLowerCase(), date: isoDate(anyDate[1], anyDate[2], anyDate[3]), dated: true };
  }
  if (/tfcc|healed|ankle|knee|wrist/i.test(line)) {
    return {
      side: /^left/i.test(line) ? 'left' : /^right/i.test(line) ? 'right' : null,
      what: line.trim(),
      date: fallbackDate,
      dated: false,
    };
  }
  return null;
}

/**
 * The whole log: one entry per "DayN <date>" block. Sessions split on 上午 / 中午 / 下午 / 晚; each keeps its own RPE and
 * duration when the log gives them, and everything that is neither an exercise nor a number stays as a note.
 */
export function parseLog(lines) {
  const days = [];
  let day = null;
  let ctx = null; // where the reader is: exercises, the injuries list, the sleep lines, a number or plain notes

  const push = (text) => {
    const t = text.replace(/\s+/g, ' ').trim();
    if (t && day) day.notes.push(t);
  };
  const session = () => day.sessions[day.sessions.length - 1];
  const startSession = (part = null) => {
    day.sessions.push({ part, items: [], notes: [], rpe: null, minutes: null });
  };

  for (const raw of lines) {
    const line = raw.replace(/\t/g, ' ').replace(/\u00a0/g, ' ').trim();
    if (!line) continue;

    const head = DAY_HEADER.exec(line);
    if (head) {
      const [, dayNo, y, m, d, rest] = head;
      day = {
        dayNo: Number(dayNo),
        date: isoDate(y, m, d),
        deload: /deload/i.test(rest),
        rest: /rest\s*day/i.test(rest),
        sessions: [],
        injuries: [],
        sleepH: null,
        sleepQuality: null,
        bodyKg: null,
        notes: [],
        tests: [],
        block: null,
      };
      days.push(day);
      startSession(null);
      ctx = null;
      if (rest.trim()) push(rest.trim());
      continue;
    }
    if (!day) continue;

    // Chapter markers and page furniture: not part of a day.
    if (/^\d(st|nd|rd|th)\s+round/i.test(line) || /^gpp\d?\s*metrics/i.test(line) || line === '[PDF]' || line === 'Blank' || line === '￼' || line === '￼*') {
      continue;
    }

    if (PART_MARK.test(line)) {
      ctx = null;
      startSession(/上午|早上/.test(line) ? 'am' : /中午/.test(line) ? 'noon' : 'pm');
      continue;
    }
    if (/^rest\s*day/i.test(line)) {
      day.rest = true;
      const after = line.replace(/^rest\s*day/i, '').replace(/^[\s\-–—:：]+/, '').trim();
      if (after) push(after);
      ctx = null;
      continue;
    }
    if (/^sleep\s*quality/i.test(line)) {
      ctx = 'sleep';
      continue;
    }
    if (/^injuries\s*[:：]?$/i.test(line)) {
      ctx = 'injuries';
      continue;
    }

    if (ctx === 'sleep') {
      const h = sleepHours(line);
      if (h != null) {
        day.sleepH = h;
        const words = line.replace(new RegExp(`${NUM}\\s*(?:h|hr|hrs|小时)?`, 'i'), '').replace(/^[-–—\s]+|[-–—\s]+$/g, '');
        if (words) day.sleepQuality = words;
        ctx = null;
        continue;
      }
      if (/^(poor|pretty poor|good|fair|bad|ok)\b/i.test(line)) {
        day.sleepQuality = line;
        continue;
      }
      ctx = null;
    }

    if (ctx === 'injuries') {
      const inj = parseInjury(line, day.date);
      if (inj) {
        day.injuries.push(inj);
        continue;
      }
      ctx = null;
    }

    const rpe = RPE_LINE.exec(line);
    if (rpe) {
      session().rpe = Number(rpe[1]);
      ctx = 'number';
      continue;
    }
    const feel = FEEL_LINE.exec(line);
    if (feel) {
      const range = /(\d+(?:\.\d+)?)\s*[-–—~到]\s*(\d+(?:\.\d+)?)/.exec(feel[2]);
      const single = /(\d+(?:\.\d+)?)/.exec(feel[2]);
      const value = range ? (Number(range[1]) + Number(range[2])) / 2 : single ? Number(single[1]) : null;
      if (value != null && value >= 0 && value <= 10) session().rpe = value;
      const note = feel[2].replace(/整体|分之间|分/g, '').trim();
      if (note && !/^\d+(\.\d+)?$/.test(note)) push(feel[2].trim());
      ctx = 'number';
      continue;
    }
    const minutes = MINUTES_LINE.exec(line);
    if (minutes) {
      session().minutes = toMinutes(minutes[1], minutes[2]);
      ctx = 'number';
      continue;
    }
    const inlineMin = MINUTES_INLINE.exec(line);
    if (inlineMin) {
      session().minutes = toMinutes(inlineMin[1] ?? inlineMin[3], inlineMin[2] ?? inlineMin[4]);
      ctx = 'number';
      continue;
    }

    const bw = new RegExp(`^bw\\s*${NUM}\\s*kg`, 'i').exec(line);
    if (bw) {
      day.bodyKg = Number(bw[1]);
      continue;
    }

    const tests = parseTests(line);
    if (tests) {
      day.tests.push(...tests);
      continue;
    }

    if (BLOCK_ONLY.test(line)) {
      day.block = line;
      ctx = 'block';
      continue;
    }

    const inlineBlock = BLOCK_INLINE.exec(line);
    const exercise = parseExercise(inlineBlock ? inlineBlock[2] : line);
    if (exercise) {
      session().items.push({ ...exercise, block: inlineBlock ? inlineBlock[1] : day.block });
      ctx = 'block';
      continue;
    }
    push(line);
  }
  // A day the log called a rest day but did write exercises on was a training day after all.
  for (const d of days) if (d.sessions.some((s) => s.items.length > 0)) d.rest = false;
  return { days };
}


/** Test numbers on a line: what was measured, and the value in the app's own unit. Null when the line has none. */
export function parseTests(line) {
  const out = [];
  const first = (re, i = 1) => {
    const m = re.exec(line);
    return m ? Number(m[i]) : null;
  };
  const stand = first(new RegExp(`原地摸高\\D{0,6}(\\d{2,3})`));
  if (stand) out.push({ kind: 'touch', run: 'stand', cm: stand });
  const two = first(new RegExp(`(?:两步摸高|两步跳|两步起跳最高|两步起跳|2步起跳)\\D{0,8}(\\d{2,3})`));
  if (two) out.push({ kind: 'touch', run: 'step2', cm: two });
  const approach = first(new RegExp(`(?:助跑摸高|助跑跳)\\D{0,8}(\\d{2,3})`));
  if (approach) out.push({ kind: 'touch', run: 'approach', cm: approach });

  const range = new RegExp(`1rm\\D{0,14}(\\d{2,3})(?:kg)?\\s*[-–—~]\\s*(\\d{2,3})`, 'i').exec(line);
  const single = new RegExp(`1rm\\D{0,10}(\\d{2,3})\\s*kg`, 'i').exec(line);
  if (range) out.push({ kind: 'squat1rm', kg: (Number(range[1]) + Number(range[2])) / 2 });
  else if (single) out.push({ kind: 'squat1rm', kg: Number(single[1]) });

  const imtp = first(new RegExp(`max force\\s*${NUM}\\s*N`, 'i'));
  if (imtp) out.push({ kind: 'imtpPeak', n: imtp });
  const imtp200 = first(new RegExp(`200\\s*ms\\D{0,4}${NUM}\\s*N`, 'i'));
  if (imtp200) out.push({ kind: 'imtp200', n: imtp200 });

  const cmjFree = first(new RegExp(`无摆臂.{0,40}?(\\d{2})\\s*cm`));
  if (cmjFree) out.push({ kind: 'cmjFree', cm: cmjFree });
  const cmjArm = first(new RegExp(`(?<!无)摆臂.{0,40}?(\\d{2})\\s*cm`));
  if (cmjArm) out.push({ kind: 'cmjArm', cm: cmjArm });
  const sj = first(new RegExp(`纯向心.{0,20}?(\\d{2})\\s*cm`));
  if (sj) out.push({ kind: 'sj', cm: sj });

  const keiserSquat = new RegExp(`keiser\\s*squat[^\\d]{0,10}(\\d{2,3})\\s*kg[^\\d]{0,14}(\\d{3,4})\\s*w`, 'i').exec(line);
  if (keiserSquat) out.push({ kind: 'keiserSquat', kg: Number(keiserSquat[1]), w: Number(keiserSquat[2]) });
  const calf = first(new RegExp(`(?:小腿\\s*keiser|keiser\\s*calf)[^\\d]{0,10}(\\d{2,3})\\s*kg`, 'i'));
  if (calf) out.push({ kind: 'keiserCalf', kg: calf });
  const calfPower = first(new RegExp(`peak\\s*power\\s*(\\d{3,4})\\s*w`, 'i'));
  if (calfPower) out.push({ kind: 'keiserCalfPower', w: calfPower });
  return out.length ? out : null;
}
