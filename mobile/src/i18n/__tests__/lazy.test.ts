describe('lazy dictionary loading', () => {
  it('does not load the English dictionary while the language stays zh, and caches it on first use', () => {
    jest.isolateModules(() => {
      const loadEn = jest.fn(() => ({ en: { 我的: 'Me' } }));
      jest.doMock('../en', loadEn);

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('..') as typeof import('..');
      expect(mod.tr('我的')).toBe('我的');
      const wrapped = mod.localized({ steps: ['我的'] }, 'steps');
      expect(wrapped.steps).toEqual(['我的']);
      expect(loadEn).not.toHaveBeenCalled();

      mod.setLang('en');
      expect(mod.tr('我的')).toBe('Me');
      expect(mod.tr('我的')).toBe('Me');
      expect(loadEn).toHaveBeenCalledTimes(1);
    });
  });
});
