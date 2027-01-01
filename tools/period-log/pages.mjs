// Reads an Apple Pages document (.pages): a zip of Index/*.iwa (snappy-framed object streams) and Data/* images.
// Only what the training log needs: the readable text runs (the same trick ref/text uses on the books) and the paths
// of the attached images, so their screenshots can be OCR'd separately.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Snappy's block format (Google's framing), the way iWork stores IWA streams: a preamble length then tags. Copies may
 * overlap the bytes they are writing (offset < length, how runs are built), so they go byte by byte.
 */
export function unsnappy(data) {
  let i = 0;
  let size = 0;
  let shift = 0;
  while (i < data.length && data[i] & 0x80) {
    size |= (data[i] & 0x7f) << shift;
    shift += 7;
    i++;
  }
  size |= (data[i] & 0x7f) << shift;
  i += 1;
  const out = Buffer.alloc(size);
  let written = 0;
  while (i < data.length) {
    const tag = data[i];
    const t = tag & 0x03;
    if (t === 0) {
      const ln = tag >> 2;
      let length;
      if (ln < 60) {
        length = ln + 1;
        i += 1;
      } else {
        const extra = ln - 59;
        length = data.readUIntLE(i + 1, extra) + 1;
        i += 1 + extra;
      }
      data.copy(out, written, i, i + length);
      written += length;
      i += length;
    } else {
      let length;
      let offset;
      if (t === 1) {
        length = ((tag >> 2) & 0x07) + 4;
        offset = ((tag >> 5) << 8) | data[i + 1];
        i += 2;
      } else if (t === 2) {
        length = (tag >> 2) + 1;
        offset = data.readUInt16LE(i + 1);
        i += 3;
      } else {
        length = (tag >> 2) + 1;
        offset = data.readUInt32LE(i + 1);
        i += 5;
      }
      let at = written - offset;
      for (let k = 0; k < length; k++) out[written++] = out[at++];
    }
  }
  return out.subarray(0, written);
}

/** One .iwa file: a run of chunks, each either raw (1) or snappy-compressed (0). */
export function decodeIwa(raw) {
  const parts = [];
  let i = 0;
  while (i + 4 <= raw.length) {
    const kind = raw[i];
    const len = raw.readUIntLE(i + 1, 3);
    const payload = raw.subarray(i + 4, i + 4 + len);
    parts.push(kind === 0 ? unsnappy(payload) : Buffer.from(payload));
    i += 4 + len;
  }
  return Buffer.concat(parts);
}

// Characters that break a run of readable text: control bytes, the replacement character and the private-use area
// Pages puts its attachments (images, charts) in.
const BAD = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffd\ue000-\uf8ff]/;

/** The readable runs of a decoded object stream, four characters or more (text.py's rule). */
export function readableRuns(text) {
  const runs = [];
  let cur = '';
  for (const ch of text) {
    if (BAD.test(ch)) {
      if (cur.trim().length >= 4) runs.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim().length >= 4) runs.push(cur.trim());
  return runs.filter((r) => /[\u4e00-\u9fff A-Za-z]{4}/.test(r));
}

/** Unzips a .pages file into a temp folder and returns its text lines in document order plus its attached images. */
export function readPages(pagesPath) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-'));
  execFileSync('unzip', ['-q', '-o', pagesPath, '-d', work]);
  const indexDir = path.join(work, 'Index');
  // Only the body: Document.iwa holds the text; the stylesheet, metadata and view-state streams hold copies of
  // fragments and junk that would read as extra days.
  const lines = readableRuns(decodeIwa(fs.readFileSync(path.join(indexDir, 'Document.iwa'))).toString('utf8')).flatMap((run) => run.split('\n'));
  const dataDir = path.join(work, 'Data');
  const images = fs.existsSync(dataDir)
    ? fs
        .readdirSync(dataDir)
        .filter((f) => /\.(jpe?g|png|heic)$/i.test(f))
        .map((f) => ({ name: f, path: path.join(dataDir, f), bytes: fs.statSync(path.join(dataDir, f)).size }))
        // Pages keeps a thumbnail next to every image: the real one is the larger of the pair.
        .filter((img) => !/-small-\d+\./.test(img.name))
    : [];
  return { work, lines, text: lines.join("\n"), images };
}

/**
 * CLI: prints the decoded text and, given --images DIR, puts the screenshots there for the OCR step:
 *
 *   node tools/period-log/pages.mjs --images /tmp/period-log/img > /tmp/period-log/text.txt
 */
function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const args = process.argv.slice(2);
  const flag = (name) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : null;
  };
  const pagesPath = path.resolve(flag('pages') ?? path.join(root, 'ref/period training log.pages'));
  const pages = readPages(pagesPath);
  const imageDir = flag('images');
  if (imageDir) {
    fs.mkdirSync(imageDir, { recursive: true });
    for (const img of pages.images) fs.copyFileSync(img.path, path.join(imageDir, img.name));
    console.error(`${pages.images.length} 张截图 → ${imageDir}`);
  }
  console.error(`${pages.lines.length} 行文字（${pagesPath}）`);
  process.stdout.write(pages.text.endsWith('\n') ? pages.text : `${pages.text}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
