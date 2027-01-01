// Reads the OCR of the log's screenshots (tools/period-log/ocr.swift writes "file<TAB>x<TAB>y<TAB>w<TAB>h<TAB>text"
// per recognised line) back into table rows: block letter, exercise name, sets × reps and load, one screenshot at a
// time. A screenshot is only used when it names its day ("Day9 （2026.11.5）") and yields at least two such rows.

const DATE_IN_TEXT = /Day\s*(\d+)\s*[（(]?\s*(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/i;
const BLOCK = /^[A-G]\d?$/;
const SETS = /^\d{1,2}\s*[x×X]\s*\d{1,3}/;
const TIME_ONLY = /^\d{1,3}\s*(s|秒|min|分钟)$/i;
const LOAD = /^(\d+(?:\.\d+)?)\s*(kg|lb)$/i;
const HEADER_WORDS = /训练动作|组数|重复次数|负荷|休息时间|备注|训练日|动作/;

const iso = (y, m, d) => `${y}-${String(Number(m)).padStart(2, '0')}-${String(Number(d)).padStart(2, '0')}`;

/** Lines of one file grouped into table rows: cells whose y is within 2 % of each other, left to right. */
export function groupRows(cells) {
  const sorted = [...cells].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const cell of sorted) {
    const row = rows.find((r) => Math.abs(r.y - cell.y) < 0.022);
    if (row) {
      row.cells.push(cell);
      row.y = (row.y * (row.cells.length - 1) + cell.y) / row.cells.length;
    } else rows.push({ y: cell.y, cells: [cell] });
  }
  return rows.map((r) => ({ y: r.y, cells: r.cells.sort((a, b) => a.x - b.x) })).sort((a, b) => a.y - b.y);
}

/** One screenshot's OCR lines → { dayNo, date, items: [{ block, name, setsText, loadText, note }] }. */
export function parseOcrFile(cells) {
  const rows = groupRows(cells);
  let dayNo = null;
  let date = null;
  for (const cell of cells) {
    const m = DATE_IN_TEXT.exec(cell.text);
    if (m) {
      dayNo = Number(m[1]);
      date = iso(m[2], m[3], m[4]);
      break;
    }
  }
  if (!date) return null;
  const items = [];
  let block = null;
  for (const row of rows) {
    let name = null;
    let setsText = null;
    let loadText = null;
    let note = null;
    for (const cell of row.cells) {
      const t = cell.text.trim();
      if (!t || HEADER_WORDS.test(t)) continue;
      if (DATE_IN_TEXT.test(t)) continue;
      if (BLOCK.test(t) && t.length <= 2) {
        block = t;
        continue;
      }
      if (!setsText && SETS.test(t)) {
        setsText = t;
        continue;
      }
      if (!loadText && (LOAD.test(t) || /^bw$/i.test(t))) {
        loadText = t;
        continue;
      }
      if (!name && /[\u4e00-\u9fff A-Za-z]{2}/.test(t) && !TIME_ONLY.test(t)) {
        name = t;
        continue;
      }
      if (!note && t.length >= 1 && !TIME_ONLY.test(t)) note = t;
    }
    if (name && setsText) items.push({ block, name, setsText, loadText, note });
  }
  return items.length >= 2 ? { dayNo, date, items } : null;
}

/** The whole TSV → { byDate: { "<date>": { dayNo, items } } }, one entry per screenshot that parsed. */
export function parseOcrTsv(tsv) {
  const byFile = new Map();
  for (const line of tsv.split('\n')) {
    const parts = line.split('\t');
    if (parts.length < 6) continue;
    const [file, x, y, , , ...rest] = parts;
    if (!/\.(jpe?g|png|heic)$/i.test(file)) continue;
    const text = rest.join('\t').trim();
    if (!text) continue;
    if (!byFile.has(file)) byFile.set(file, []);
    byFile.get(file).push({ x: Number(x), y: Number(y), text });
  }
  const screenshots = [];
  for (const [file, cells] of byFile) {
    const parsed = parseOcrFile(cells);
    if (parsed) screenshots.push({ file, ...parsed });
  }
  screenshots.sort((a, b) => a.date.localeCompare(b.date) || a.file.localeCompare(b.file));
  return { screenshots };
}

/** "3x10 L/R" → { sets: 3, reps: 10, perSide: true }; null when the cell is not sets × reps. */
export function parseSetsCell(text) {
  const m = /^(\d{1,2})\s*[x×X]\s*(\d{1,3})\s*(.*)$/.exec(text.trim());
  if (!m) return null;
  const sets = Number(m[1]);
  const reps = Number(m[2]);
  if (!(sets >= 1 && sets <= 12) || !(reps >= 1 && reps <= 200)) return null;
  const tail = m[3] ?? '';
  return { sets, reps, perSide: /l\s*\/\s*r|r\s*\/\s*l|每侧|单侧/i.test(tail), seconds: /\bs\b|秒/i.test(tail) ? reps : undefined };
}

/** "20kg" → 20, "20lb" → 9 (kg, to the nearest half), "bw" / missing → null. */
export function parseLoadCell(text) {
  if (!text) return null;
  const kg = /^(\d+(?:\.\d+)?)\s*kg$/i.exec(text.trim());
  if (kg) return Number(kg[1]);
  const lb = /^(\d+(?:\.\d+)?)\s*lb$/i.exec(text.trim());
  if (lb) return Math.round(Number(lb[1]) * 0.45359237 * 2) / 2;
  return null;
}
