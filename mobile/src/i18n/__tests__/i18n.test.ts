import { decimal, getLang, htmlTexts, langFromLocales, localizeHtml, localized, setLang, speechLanguage, tr } from '..';

// The mechanism, with a dictionary of its own; the real one is checked in dictionaries.test.ts.
jest.mock('../en', () => ({ en: { 我的: 'Me', '导出 {name} 的数据': 'Export {name}’s data', 引号: `it's <b>` } }));

afterEach(() => setLang('zh'));

describe('tr', () => {
  it('returns the Chinese source text in Chinese, the default', () => {
    expect(getLang()).toBe('zh');
    expect(tr('我的')).toBe('我的');
  });

  it('looks the Chinese text up in the English dictionary', () => {
    setLang('en');
    expect(tr('我的')).toBe('Me');
  });

  it('fills in {name} placeholders in both languages', () => {
    expect(tr('导出 {name} 的数据', { name: 'Sam' })).toBe('导出 Sam 的数据');
    setLang('en');
    expect(tr('导出 {name} 的数据', { name: 'Sam' })).toBe('Export Sam’s data');
  });

  it('writes placeholder values the way a template literal would', () => {
    expect(tr('{a}{b}', { a: 3.5, b: null })).toBe('3.5null');
  });

  it('falls back to the Chinese text when a translation is missing', () => {
    setLang('en');
    expect(tr('这句没有翻译 {n}', { n: 1 })).toBe('这句没有翻译 1');
  });
});

describe('decimal numbers', () => {
  it('writes a decimal point in both languages', () => {
    expect(decimal(1.754, 2)).toBe('1.75');
    setLang('en');
    expect(decimal(1.754, 2)).toBe('1.75');
    expect(decimal(-12.8, 1)).toBe('-12.8');
    expect(decimal(305, 0)).toBe('305');
  });

  it('writes placeholder values the way a template literal would, numbers and text alike', () => {
    expect(tr('{a}{b}', { a: 3.5, b: '1.75' })).toBe('3.51.75');
    setLang('en');
    expect(tr('{a}{b}', { a: 3.5, b: '1.75' })).toBe('3.51.75');
  });
});

describe('langFromLocales', () => {
  it('picks the first of the phone’s languages the app speaks', () => {
    expect(langFromLocales(['zh-Hans-CN'])).toBe('zh');
    expect(langFromLocales(['zh-Hant-TW'])).toBe('zh');
    expect(langFromLocales(['en-GB'])).toBe('en');
    expect(langFromLocales(['fr-FR', 'zh-CN'])).toBe('zh');
  });

  it('falls back to English for a phone in neither language', () => {
    expect(langFromLocales(['fr-FR', 'ja-JP'])).toBe('en');
    expect(langFromLocales([])).toBe('en');
  });
});

describe('localized', () => {
  it('reads text fields of module-level data in the language current at the time', () => {
    const item = localized({ code: 'me', name: '我的' }, 'name');
    expect(item.name).toBe('我的');
    setLang('en');
    expect(item.name).toBe('Me');
    expect({ ...item }).toEqual({ code: 'me', name: 'Me' });
    expect(JSON.stringify(item)).toBe('{"code":"me","name":"Me"}');
  });

  it('reaches into nested objects and arrays, and translates lists of text', () => {
    const shared = { name: '我的' };
    const listed = { name: '我的', steps: ['我的', '我的'] };
    const data = localized({ items: [shared, listed], again: shared }, 'name', 'steps');
    setLang('en');
    expect(data.items[0].name).toBe('Me');
    expect(listed.steps).toEqual(['Me', 'Me']);
    expect(data.again.name).toBe('Me');
  });

  it('translates every text field when no field is named, for tables keyed by code', () => {
    const table = localized({ a: '我的', b: { what: '我的' } });
    setLang('en');
    expect(table).toEqual({ a: 'Me', b: { what: 'Me' } });
  });

  it('keeps the Chinese key when the same data is wrapped twice, whatever the language', () => {
    const item = localized({ name: '我的' }, 'name');
    localized(item, 'name');
    setLang('en');
    expect(item.name).toBe('Me');
    setLang('zh');
    expect(item.name).toBe('我的');
  });

  it('lets code overwrite a translated field', () => {
    const item = localized({ name: '我的' }, 'name');
    item.name = 'Sam';
    setLang('en');
    expect(item.name).toBe('Sam');
  });

  it('returns the original array reference in zh and caches a translated array per language', () => {
    const rawSteps = ['我的', '我的'];
    const item = localized({ steps: rawSteps }, 'steps');
    expect(item.steps).toBe(rawSteps);
    setLang('en');
    const enFirst = item.steps;
    expect(enFirst).toEqual(['Me', 'Me']);
    expect(item.steps).toBe(enFirst);
    setLang('zh');
    expect(item.steps).toBe(rawSteps);
  });
});

describe('localizeHtml', () => {
  const page = "<div id=\"msg\">我的</div><script>post({ message: '我的' }); post({ message: '我的：' + e.name });</script>";

  it('finds the Chinese text nodes and quoted script strings of a WebView page', () => {
    expect(htmlTexts(page)).toEqual(['我的', '我的', '我的：']);
  });

  it('leaves the page alone in Chinese and translates what it can in English', () => {
    expect(localizeHtml(page)).toBe(page);
    setLang('en');
    expect(localizeHtml(page)).toBe("<div id=\"msg\">Me</div><script>post({ message: 'Me' }); post({ message: '我的：' + e.name });</script>");
  });

  it('escapes what it puts into a script string or a text node', () => {
    setLang('en');
    expect(localizeHtml("<p>引号</p><script>x('引号')</script>")).toBe("<p>it's &lt;b&gt;</p><script>x('it\\'s <b>')</script>");
  });
});

describe('speechLanguage', () => {
  it('speaks cues in the app’s language', () => {
    expect(speechLanguage()).toBe('zh-CN');
    setLang('en');
    expect(speechLanguage()).toBe('en-US');
  });
});
