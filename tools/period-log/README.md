# Period training log → Jump Attack backup

Turns my Apple Pages training log (`ref/period training log.pages`) into a Jump Attack backup file the app can restore
(`backup.ts` format, schema v28), plus a readable `.md` copy. Plain Node 22, no packages; the OCR step needs macOS
(Vision) and `swiftc`.

What the current document gives: **67 day headings, 2026-10-28 … 2027-01-01, Day1 … Day60** (four day numbers appear
twice or more), 26 of them with typed exercises and 20 more filled from screenshots — 46 training days, 48 sessions,
1001 sets (29 of them with a height or a distance), 46 workouts, 10 days with only a load; 10 sleep nights, 1 touch +
1 squat-1RM test, 5 body-test values, 4 injuries. The force-plate & Keiser sheet of 2026-12-20 is added on top
(`backups/period-log-en/forceplate-2026-12-20.mjs`), which also runs over the backups exported from the phone
(`backups/jump-attack-backup-*.json`): 26 body-test rows — the log's 12-16 Keiser squat 1850 W, and on 12-20 six presets
(hop-test RSI, IMTP peak and 200 ms, DSI, Keiser squat 2850 W and calf 997 W, the calf moved off 12-18 where the log had
typed it) plus 19 custom metrics (takeoff forces, power per body mass, depths, contraction times, hop-test height and
contact, stiffness left / right, IMTP 100 ms, the Keiser loads 190 / 105 kg) — and CMJ 50.5, SJ 45.6 and the drop-jump
ladder (30 / 45 / 60 cm → RSI 1.51 / 1.82 / 1.61, contact 294 / 236 / 240 ms, height 44.4 / 43.0 / 38.7 cm) moved into
the jumps' own metrics.

## 1. Read the document

```
node tools/period-log/pages.mjs --images /tmp/period-log/img > /tmp/period-log/text.txt
```

A `.pages` file is a zip: `Index/*.iwa` holds the text (snappy-framed object streams, decoded byte by byte in
`pages.mjs`), `Data/*` the screenshots. Only `Index/Document.iwa` is read — the stylesheet, metadata and view-state
streams carry copies of the same fragments and would read as extra days. `-small-` thumbnails are left out, so the 49
images written to `--images` are the screenshots and test printouts themselves.

## 2. OCR the screenshots (macOS)

Days that were logged as a screenshot of the app instead of typed text only exist as pictures, so they are read with
Vision and put back into table rows:

```
swiftc -O tools/period-log/ocr.swift -o /tmp/period-log/ocr
/tmp/period-log/ocr /tmp/period-log/img/* > /tmp/period-log/ocr.tsv
```

`ocr.tsv` is `file<TAB>x<TAB>y<TAB>w<TAB>h<TAB>text` per recognised line; a copy is kept beside the backup in
`backups/`, because it pins the one step that cannot be reproduced on Linux or CI. A screenshot is only used when it names its day
(「Day9（2026.11.5）」) and yields at least two rows, and **a day with typed exercises always keeps them** — OCR only
fills days with no typed exercises at all. Two screenshots in the document are named for the wrong day
(`#18 (5K)-68.jpeg` says Day9, `(2026.10-60.jpeg)` says Day4); they land on the right date, so the day number is ignored
there.

## 3. Build the backup

```
node tools/period-log/build-backup.mjs --ocr /tmp/period-log/ocr.tsv
```

Writes `backups/period-training-log-<today>.json` and `.md` (that folder is gitignored — the log is personal data and
the backup replaces everything on the phone). Options: `--pages FILE`, `--ocr FILE` (leave it out to import only what
was typed), `--out FILE`.

## What ends up in the tables

| table | from the log |
| --- | --- |
| `athlete` | one athlete, body mass 74 kg from the `bw 74kg` line |
| `plan` | the phase headings (`1st round — gpp`, `2nd round — gpp`, `1st round — spp`) |
| `workout` | one per training day; finished when the day wrote its minutes |
| `day_session` | one per session (上午 / 中午 / 下午 / 晚), with that session's RPE and minutes |
| `set_log` | one per set; a set written `3x30s`, `2x30SL/R` or `3x10L/R` keeps its seconds / per-side note; a jump written with a height or a distance (`312cm`, `30inch`, `30inches 1set/ 36inches 3sets`, `距离2.5m左右`) keeps it in `height_cm` / `distance_cm`, converted to cm and set by set |
| `daily_load` | days that only wrote a load (`bench 60kg 5-6`, `48min in total`, `主观感受 5-6分`) — no exercises |
| `test_session`, `trial` | sleep nights (`rec_sleep`), body mass, approach touch, squat 1RM |
| `injury` | the dated lines of the `injuries：` block |
| `body_test` | the numbers with no metric of their own: IMTP peak / 200 ms (`bt_*`), Keiser squat / calf watts, DSI (200 ms ÷ peak). CMJ, SJ, 1RM and the approach touch go to the app's own metrics (`cmj`, `sj`, `squat_1rm`, `approach_touch`) — the diagnosis and the history read the same rows |

Exercise names the app's library knows take its code (`深蹲` → `back_squat`); a name is only matched when the **whole**
name fits, otherwise it keeps its Chinese name as its own code — two different lifts must never share a code, because
set logs are keyed by it. Set numbers carry on (`1,2,3,4,5`) when the same exercise is in a day twice.

## Quirks worth knowing

- `power clean 3x5360kg` is left as a note: it could be 5 × 60 or 53 × 60 kg, so nothing is invented.
- A height or a distance is only taken when it is plausible (10–500 cm high, 10–50 m far) and only in the units the log
  writes: `30inch` is 76.2 cm, `距离2.5m` is 250 cm; a written-out per-set height (`30inches 1set/ 36inches 3sets`)
  fills the sets in order. Anything else stays in the cue as a note.
- The 1RM test appears on two days (same 142.5 kg value); the repeats are recorded as trials of the same test.
- Only 助跑摸高 is stored of the three touches: the app has `approach_touch` and nothing for 原地摸高 / 两步摸高, so 307
  and 308 are dropped from the backup (the `.md` still lists them).
- `Day14`, `Day56`, `Day57`, `Day58` carry more than one heading in the document; the days keep their dates.
- Sleep, injuries and tests are attached to the day whose heading precedes them, not to the day the text names.

## Tests

```
node --test tools/period-log/*.test.mjs
```

Runs in CI (`.github/workflows/accuracy.yml`, job `period-log`) on every change under `tools/**`.

## Restoring it in the app

1. Open the backup in iCloud Drive on the phone (it is already there if you keep `backups/` in iCloud Drive).
2. In the app: 「我的 → 数据备份与同步 → 从备份文件恢复」 and pick `period-training-log-<date>.json`.
3. **Restoring replaces everything on the phone**: the log becomes the whole history. Export a backup first if the phone
   has sessions of its own.

After a new log entry, re-run steps 1–3 and restore again (or keep the phone's copy as the source of truth from then on).
