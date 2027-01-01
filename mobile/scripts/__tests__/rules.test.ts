import fs from 'node:fs';
import path from 'node:path';

import { RULES } from '@/domain/rules';

// The advice rules are the one place the app says what to do about today's numbers, so the doc that answers for them
// has to list exactly the rules the code has: a rule with no row is undocumented, a row with no rule is a promise the
// app no longer keeps.
const doc = fs.readFileSync(path.resolve(__dirname, '../../../docs/advice-rules.md'), 'utf8');

/** The ids in the first column of the rule table. */
function idsInDoc(): string[] {
  return [...doc.matchAll(/^\|\s*`([a-z][a-z-]+)`\s*\|/gm)].map((m) => m[1]).sort();
}

it('lists every advice rule in the doc, and nothing the code no longer has', () => {
  expect(RULES.length).toBeGreaterThan(10);
  expect(idsInDoc()).toEqual(RULES.map((r) => r.id).sort());
});

it('gives every rule a level the doc names, and a source the doc can be checked against', () => {
  for (const rule of RULES) {
    expect(['warn', 'info', 'good']).toContain(typeof rule.level === 'function' ? 'warn' : rule.level);
    expect(rule.source.trim()).not.toBe('');
  }
  expect(doc).toContain('domain/rules.ts');
});
