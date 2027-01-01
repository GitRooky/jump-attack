// The exercise library's codes (mobile/src/domain/exercises.ts) and how the log's own names map onto them. A name
// that matches nothing keeps itself as its code: the app shows an unknown code as its own text (exerciseLoad.ts
// exerciseName falls back to the code), so "高拉" and "地雷杆侧向弓箭步" still read as written in the log.
// Only names that are certainly the library's exercise are mapped — a wrong code would draw the wrong demo and the
// wrong jump count.

/**
 * Needles → library code, most specific first. A needle only matches when the whole log name fits it: a "单侧哑铃卧推"
 * is not a barbell "卧推", and it keeps its own name as its code rather than sharing the bench press's set log.
 */
const RULES = [
  [/power\s*clean|^高翻$|高翻\s/, 'power_clean'],
  [/保加利亚|bulgaria|分腿蹲|split\s*squat/i, 'split_squat'],
  [/侧弓箭步|地雷杆.*弓箭步|^弓步走?$|lunge/i, 'lunge'],
  [/^臀推|臀推等长|hip\s*thrust/i, 'hip_thrust'],
  [/直腿拉|罗马尼亚|^rdl$|single-leg\s*rdl|直腿\s*硬拉/i, 'rdl'],
  [/深蹲跳|squat\s*jump/i, 'squat_jump'],
  [/前蹲|front\s*squat/i, 'front_squat'],
  [/箱蹲|box\s*squat/i, 'back_squat'],
  [/深蹲|全蹲|平行蹲|full\s*squat|back\s*squat|^squat$/i, 'back_squat'],
  [/硬拉|deadlift/i, 'deadlift'],
  [/^卧推$|^杠铃卧推$|^bench(\s*press)?$/i, 'bench_press'],
  [/^引体(向上)?$|^pull\s*ups?$/i, 'pull_up'],
  [/^划船$|^杠铃划船$|潘德雷\s*row|^row$/i, 'row'],
  [/实力推|肩上推|^推肩$|overhead\s*press/i, 'overhead_press'],
  [/^提踵$|坐姿提踵|站姿提踵|单腿提踵|calf\s*raise/i, 'calf_raise'],
  [/跳深|^dj$/i, 'depth_jump'],
  [/跳箱|box\s*jump/i, 'box_jump'],
  [/跨步跳|bound/i, 'bound'],
  [/踝跳|脚踝跳|pogo/i, 'pogo'],
  [/腿弯举|leg\s*curl/i, 'leg_curl'],
  [/北欧|nordic/i, 'nordic'],
  [/山羊挺|back\s*extension/i, 'back_extension'],
  [/死虫|dead\s*bug/i, 'dead_bug'],
  [/登箱|step\s*up/i, 'step_up'],
  [/六角杠铃硬拉|trap\s*bar\s*deadlift/i, 'trap_bar_deadlift'],
  [/六角杠铃跳|trap\s*bar\s*jump/i, 'trap_bar_jump'],
  [/仰卧起坐|sit\s*up/i, 'sit_up'],
];

/** The library code for a name, or the name itself (trimmed) when nothing matches. */
export function codeFor(name) {
  const text = String(name).trim();
  for (const [re, code] of RULES) if (re.test(text)) return code;
  return text || 'unknown';
}

/** Prescription kind (domain/plan.ts ItemKind) used when the code is not in the library. */
export function kindFor(code, loaded) {
  if (/跳|jump|hop|bound|pogo|sprint|冲刺/i.test(code)) return 'plyo';
  return loaded ? 'strength' : 'accessory';
}
