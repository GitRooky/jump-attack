# Changelog

每次提交改了什么、什么时候改的，最新的在最上面。

## 2027-01-01 · feat(injury): 训练伤病记录改为 OSTRC 式结构与新的记录界面

需求 2：本次训练课开始时的伤病情况要格式化，说清身体部位和疼痛/恢复程度，用标准科学的记录方法。

- 记录方法定在 `domain/injury.ts`：**部位**（OSIICS 式 12 个分区，分下肢/非下肢）+ **疼痛 0–10**（NPRS）+
  **对训练的影响 0–3**（OSTRC 过度使用伤问卷的四级，Clarsen 2013）+ **发生方式**（一次动作引起 / 逐渐出现）。
  阈值沿用疼痛监测模型（Silbernagel 2007）：≤2 照常，>5 或影响 2 级 → 这次跳跃减半、不做跳深，≥7 或影响 3 级 → 停止加负荷；
  晨起比练前高、或连续两次红灯 → 停止。**只有下肢部位会减跳跃**，上肢记录照记不误但不动训练。
- 新表 `injury`（迁移 v18）：`knee_pain` 的旧记录由 `adoptKneePain()` 一次性搬过来（疼痛换算成影响级别），
  旧表只读保留；迁移只在真正升级的那次启动跑一次搬运，所以已升级的库启动不多查任何东西。
- `domain/injury.ts` 取代 `domain/pain.ts`：`injuryStatus / adjustForInjury / recentInjuries / createInjuryIndex`；
  `Adjustment.cause` 由 `'knee'` 改为 `'injury'`，`adjustmentBadge` 的 `kneeReasons` 改为 `injuryReasons`。
- 新界面 `app/injury.tsx`（部位、疼痛、影响、发生方式的表单 + 最近一周的记录与红灯原因），
  入口在训练页的「本次课伤病」卡和训练记录页的「记录今天的伤病」；首页的问句由「今早膝盖几分」改为「今早某部位几分」，
  影响与发生方式沿用上一条记录，只答疼痛。
- 训练记录页：当天已记过伤病时保留「训练中{部位}最疼几分」一键打分（只改疼痛，0 次读库），否则指向新界面。
- 测试：`domain/__tests__/injury.test.ts`、`db/__tests__/injury.test.ts`（含旧数据迁移用例）重写，
  `knee.test.tsx`、`target/floor/training/athleteData/backup/migrations/workoutPerf` 跟着更新；
  `LATEST_VERSION` 期望由 17 改为 18。
- 修复两处新暴露的问题：迁移的 `CREATE TABLE/INDEX` 用 `IF NOT EXISTS`（重复启动不再报 “already exists”），
  `repair()` 能识别 `INSERT OR IGNORE INTO`。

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
