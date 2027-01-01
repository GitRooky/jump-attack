# Changelog

每次提交改了什么、什么时候改的，最新的在最上面。

## 2027-01-01 · refactor(i18n): 只保留中英文

- 删除德语词典 `mobile/src/i18n/de.ts` 和 `README.de.md`；`Lang` 只剩 `zh` / `en`，语言选择里不再有 Deutsch。
- `i18n/index.ts`：去掉德语专用分支（小数逗号 `value()` / `decimal()`、`speechLanguage` 的 `de-DE`、`isLang`、`langFromLocales`）。
- `domain/dates.ts` 的 `WEEKDAYS` 去掉德语行。
- 测试跟着去掉德语期望值：`i18n/__tests__/i18n.test.ts`、`lazy.test.ts`、`names.test.ts`、`dictionaries.test.ts`（只校验英文词典）、`app/__tests__/translations.test.tsx`（德语小节与德语小数逗号用例删除）、`language.test.tsx`、`state/__tests__/lang.test.tsx`、`domain/__tests__/athletes.test.ts`、`healthImport.test.ts`。
