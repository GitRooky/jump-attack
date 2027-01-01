// Session and exercise names are titles on the training pages, so in English they start with a capital.
import { setLang } from '..';
import { BLOCK_TEMPLATES, TEMPLATES } from '@/domain/templates';

afterEach(() => setLang('zh'));

const sessions = () => [...Object.values(BLOCK_TEMPLATES).flatMap((b) => b.sessions), ...TEMPLATES.flatMap((t) => t.sessions)];

it('capitalizes every session and exercise name in English', () => {
  setLang('en');
  const names = sessions().flatMap((s) => [s.name, ...s.items.map((i) => i.name)]);
  expect(names.length).toBeGreaterThan(20);
  expect(names.filter((n) => !/^[A-Z0-9]/.test(n))).toEqual([]);
});
