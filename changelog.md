# Changelog

每次提交改了什么、什么时候改的，最新的在最上面。

## 2027-01-01 · feat(recovery)!: 每日监控改为睡眠时长和睡眠分数

需求 1：睡眠时长单位 h、睡眠分数无量纲，都是 Apple Watch / iPhone 的采集结果，手动输入。

- `domain/recovery.ts`：`RecoveryDay` 只剩 `sleep` / `sleepScore`，`RECOVERY_CODES = rec_sleep / rec_sleep_score`。
  准备度只看睡眠：不足 6 小时、或低于自己近 7 天的范围算一次警告；睡眠分数低于 60、或低于自己近 7 天的范围也算一次；
  一个警告 = `fair`，两个 = `poor`。删掉只服务 HRV 的 30 天对数基线、7 天趋势、"连续两次偏低"那套判断，
  `createRecoveryIndex` 改为同样的两项判断（与 `readRecovery` 逐日一致，测试里逐日比对）。
- `domain/metrics.ts`：`RECOVERY_METRICS` 改为 睡眠 `rec_sleep` + 睡眠分数 `rec_sleep_score`（0–100）；
  旧的 `rec_hrv` / `rec_rhr` / `rec_resp` 移进 `RETIRED_RECOVERY_METRICS`，仍留在 `METRICS` 里，
  所以旧记录在「历史」照旧能看（迁移只追加、历史不丢）；恢复分类副标题改成「睡眠时长 · 睡眠分数」。
- `domain/healthImport.ts`：只认「睡眠」和「睡眠分数」（分数先匹配，免得把睡眠分数当成睡眠时长）；示例文本同步。
- `domain/geminiVision.ts`：识读字段改为 `sleep_hours` / `sleep_score`。
- `app/recovery/index.tsx`、`app/recovery/health.tsx`、`app/(tabs)/train.tsx`、`app/backup.tsx`：界面与快捷指令步骤同步；
  没有单位的指标输入框不再显示空括号。
- 测试：重写 `domain/__tests__/recovery.test.ts`、`healthImport.test.ts`、`geminiVision` 的恢复用例，
  其余测试里 `saveRecoveryDay` 的 hrv/rhr/resp 改成 sleep/sleepScore。
  **期望值变化的原因就是监控项本身变了**（CLAUDE.md 规则 2 要求说明理由）。

## 2027-01-01 · refactor(i18n): 只保留中英文

- 删除德语词典 `mobile/src/i18n/de.ts` 和 `README.de.md`；`Lang` 只剩 `zh` / `en`，语言选择里不再有 Deutsch。
- `i18n/index.ts`：去掉德语专用分支（小数逗号 `value()` / `decimal()`、`speechLanguage` 的 `de-DE`、`isLang`、`langFromLocales`）。
- `domain/dates.ts` 的 `WEEKDAYS` 去掉德语行。
- 测试跟着去掉德语期望值：`i18n/__tests__/i18n.test.ts`、`lazy.test.ts`、`names.test.ts`、`dictionaries.test.ts`（只校验英文词典）、`app/__tests__/translations.test.tsx`（德语小节与德语小数逗号用例删除）、`language.test.tsx`、`state/__tests__/lang.test.tsx`、`domain/__tests__/athletes.test.ts`、`healthImport.test.ts`。
