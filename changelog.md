# Changelog

每次提交改了什么、什么时候改的，最新的在最上面。

## 2027-01-02 · feat(load): 负荷页顶上「最近 7 天」三个指标：单调性 / strain、跳跃触地、RPE 记录，点进去各有一页讲它是什么意思

迭代建议里「数据已经有的那三条」先落地：`domain/load.ts` 加 Foster 1998 的周单调性与 strain，`domain/injury.ts` 的 NSCA 触地参考
按训练水平分档，「负荷曲线」页顶上一张「最近 7 天」（到昨天——今天的课还在练，不进这周的读数）三条读数，每条点开一页：
这是什么意思 / 怎么算 / 依据哪本书 / 这周的数字。

- `domain/load.ts`：`WEEK_DAYS = 7`、`MONOTONY_HIGH = 2`（Foster 的经验线）、`weekLoad(loads, end, days = 7)` →
  `{ from, to, days, total, daysWithLoad, mean, sd, monotony, strain }`（休息日按 0 计、SD 是总体标准差、窗口里没负荷返回
  null、每天一样 SD 0 时单调性为 null）；`rpeCoverage(loads, end, days = 7)` → `{ from, to, days, logged, missing }`
  （RPE 0 也算记了）。
- `domain/injury.ts`：`JumpLevel`、`JUMP_LEVELS`、`DEFAULT_JUMP_LEVEL = 'intermediate'`、`JUMP_LEVEL_NAMES`、`jumpLevelOf`
  （空 / 不认识的值当中级）、`jumpCap` / `jumpFloor`、`lowerJumpLevel`、`jumpLevelFor(level, status)`（下肢不是绿时低一档）、
  `jumpVolumeNote(jumps, level)` 按档写「中级每节参考 100–120 次」。
- `db/migrations.ts` v30：`athlete.jump_level TEXT`；`db/repo.ts` 新增 `setJumpLevel`，`listAthletes` / `getAthlete` 读这一列
  （跟着备份和整库同步走）。
- `domain/rules.ts`：`RuleFacts.jumpLevel`（`domain/advice.ts` 收 `Athlete.jump_level`，不给按时中级）；`jump-cap` 改成
  「超过你这个水平的每节上限（初 100 / 中 120 / 高 140）」+ 伤时按低一档；新增 `load-monotony`（最近 7 天整节课负荷单调性
  > 2，info）——规则 22 → 23 条，`docs/advice-rules.md` 的规则表、阈值表、「已知缺口」一起改。
- `state/load.ts`：`loadCurves` 多返回 `week` / `prevWeek` / `contacts` / `rpe`（读 `loadTrainingLoads`，窗口固定是 `to`
  前一天结束的 7 天，不随页面上的区间变）。
- `app/load.tsx`：顶上「最近 7 天」卡三条（`MetricRow`，无障碍标签 `负荷单调性，点开看它是什么意思`）：`1.5` +
  `合计 540 · strain 823`；`3 次` + `中级：每节参考 100–120 次`；`5/7` + `缺 2 天：2026-10-26、2026-10-27`。
- `app/load/[metric].tsx`（新）：`monotony` / `contacts` / `rpe` 三页（这是什么意思 + 怎么算 + 依据 + 这周数字 + 前 7 天对比）；
  触地那页三档 chip 选训练水平（写 `athlete.jump_level`，训练页和完成卡立刻跟着变）；RPE 那页把缺的每一天列出来，
  「补录 2026-10-26」直接进 `/dailyload?date=`。
- `app/_layout.tsx` 注册 `load/[metric]`；`app/(tabs)/train.tsx` 把 `jumpLevel` 传进 `PlanView` → `sessionAdvice`；
  `app/workout/[date].tsx` 的完成卡读同一个水平。
- i18n：新增 41 条英文（`初级 / 中级 / 高级`、`负荷单调性`、`跳跃触地`、`RPE 记录`、三页的解释与依据、`load-monotony` 那句），
  删掉旧的两条 `jumpVolumeNote` 文案和旧的 `jump-cap` 文案。
- 测试：`domain/__tests__/load.test.ts`（`weekLoad`：一天 1200 的算例、六天 100 + 一天 140 → 均值 105.71 / SD 14.00 /
  单调性 7.55、SD 0 → null、窗口外的负荷不算；`rpeCoverage`：2 天的情况、RPE 0 也算、今天不在窗口里）；
  `injury.test.ts`（三档上限与 `jumpVolumeNote`、`jumpLevelOf`、伤时低一档）；`rules.test.ts`（`load-monotony` 的 7.6、
  今天的大负荷不进这周、休息日多的周不触发；`jump-cap` 随水平和伤变）；
  `app/__tests__/loadMetrics.test.tsx`（新：三条读数 + 点进三条路由 + 三页内容 + 选水平写库 + 补录跳转 + 未知指标）；
  `knee.test.tsx` 完成卡文案跟着分档；`migrations.test.ts` / `db/__tests__/injury.test.ts` 的老库用例多 drop 一列
  `athlete.jump_level`，`repo.test.ts` 的 athlete 形状加 `jump_level`。
- 说明：`jump-cap` 的线从「140 一刀切」变成按水平（默认中级 120，伤时 100）——就是这轮要的分档；旧的 `JUMP_WARN = 140` 还在，
  当最高一档的上限。

## 2027-01-02 · feat(injury): 伤病历史里每一条也能改、能删

「历史 → 伤病 → 某个部位」那页的「每一次记录」原来是只读的清单。现在那一列就是训练 tab 用的同一个可编辑清单
（`InjuryList`）：每一条「改」「删掉」都在行上，「＋ 加一个部位」加的默认就是这个部位（今天、训练中）；改完 / 删完，上面的
疼痛曲线、最高分、首次以来那些数字立刻跟着重算，数据还是那一条 `injury` 记录（同源）。

- `components/InjuryList.tsx`：新增 `all`（整段历史都列出来，不只最近一周）、`showSite`（这个部位自己的页面不重复写部位名，
  改写成 `训练中 / 次日早上`）和 `addSite`（新记录默认落在哪个部位）三个 props；行上的无障碍标签带上日期
  （`改 膝 / 髌腱 2026-12-10 周四 这条伤病`），同一天或同一部位的几条也能分开点。
- `components/injuryHistory.tsx`：记录清单换成 `<InjuryList entries={siteEntries} today={today} all addSite={site}
  showSite={false} onChange={reload} />`；`KIND_NAMES` 挪到 `domain/injury.ts`（两处共用）。
- i18n：`改 {site} {date} 这条伤病`、`删掉 {site} {date} 这条伤病`（替掉不带日期的两条）。
- 测试：`app/__tests__/injuryHistory.test.tsx` 加一条——在走势页「改」12-10 那条（6 分 → 2 分）→ 库里改了、曲线变成
  `[2, 3]`；「删掉」12-12 那条（确认）→ 库里只剩一条、曲线变成 `[2]`；`trainInjuryList.test.tsx` 的标签跟着带上日期。

## 2027-01-02 · feat(injury): 「本次课伤病」里能一个一个加、能改能删，历史那边同一份数据跟着变

训练 tab 的「本次课伤病」原来只列 `injury.reasons`（黄 / 红灯的长句）和一个「记录今天的伤病 ›」链接。现在是一份可编辑的
清单：

- `components/InjuryList.tsx`（新）：最近一周的每条伤病一行（`2026-12-20 周六 · 膝 / 髌腱 · 6 分`，下一行是影响 + 发生方式，
  次日早上的那条也标出来），每行右边「改」「删掉」；底部「＋ 加一个部位」直接挑还没记过的部位（今天、训练中）。
  加 / 改是一个内联表单：部位 chip、疼痛 0–10 的 ScoreScale、对训练的影响、怎么来的、保存 / 取消。改的时候换了部位，
  旧记录删掉、新记录写进去（一个部位一天一条，不会算两次）。
- `db/injury.ts`：新增 `deleteInjury(db, athleteId, { date, kind, site })`。
- `app/(tabs)/train.tsx`：这张卡换成 `<InjuryList entries={injuries} today={today} onChange={onInjuriesChanged} />`，
  `onInjuriesChanged` 走 `reload` —— 加 / 改 / 删之后本页的 `injuryStatus`（红灯、减跳、训练建议那几行）当场重算；
  底部链接改成「打开伤病记录 ›」。
- **数据同源**：写的还是 `injury` 表（`saveInjury` / `deleteInjury` + `bumpDbVersion`），所以「历史 → 伤病」的走势、
  「训练建议」里的伤病行、训练页的减跳都读同一份；切到历史 tab（focus 重载）立刻能看到新加 / 改过 / 删掉的那条。
- i18n：`打开伤病记录 ›`、`＋ 加一个部位`、`加一个伤病部位`、`改`、`改 {site} 这条伤病`、`删掉 {site} 这条伤病`、
  `删掉这条伤病？`、`{label}，删掉之后训练建议和伤病走势都跟着变。`、`先选现在最疼几分`、`保存这条伤病`、`取消这条伤病`、
  `最近一周没有伤病记录。加一个部位，明天的训练会按它调整。`（替掉旧的「…开练前记一条…」和「记录今天的伤病 ›」）。
- 测试：`app/__tests__/trainInjuryList.test.tsx`（新：加一条 → 卡上出现 → 改疼痛 6→3 还是一条 → 「历史 → 伤病」能读到 →
  确认删掉后两边都没有）。

## 2027-01-02 · feat(history): 「历史 → 体测」每一行写上最近一次测的日期

「历史」页的体测那一组原来只写「N 次记录」，看不出这数字是哪天测的（12-20 那批测力台 / Keiser 数字也一样）。现在和
「测试」页一致：`卧推 1RM · 3 次记录 · 最近 2026-12-20 周六`。

- `app/(tabs)/history.tsx`：体测行用 `bodyTestLatest` 给的 `date`，文案换成 `{length} 次记录 · 最近 {date}`（`shortDate`，带年份）。
- 测试：`app/__tests__/dunkHome.test.tsx` 体测那组加两条断言（「3 次记录 · 最近 <今天>」「2 次记录 · 最近 <今天>」）。

## 2027-01-02 · feat(injury): 训练建议里按部位写伤病建议——一行一个部位，重的在前

「训练建议」里的伤病那条原来只在有黄 / 红灯的部位才出一句，而且用的是「膝 / 髌腱：6 分，明显影响，要减量；这次跳跃减半，
不做跳深」这种长句。现在改成**每个记过的部位一行、说清该做的那件事**，重的排前面；读的还是每天训练里记的那张伤病表
（`injury`，和「本次课伤病」卡、伤病走势同一份数据），一周（`INJURY_WINDOW_DAYS`）之前的记录不再提。部位可能只有一个，
也可能好几个，各占一行：

- ≥ 7 分或「练不了」：`膝 / 髌腱：8 分，先不加负荷，找康复师或医生看一下`
- > 5 分或「明显影响」：`膝 / 髌腱：6 分，跳跃减半，不做跳深`
- 3–5 分或「有点影响」：`小腿：4 分，照常练，疼痛别超过 3 分`
- ≤ 2 分且不影响：`踝：1 分，照常练`

- `domain/injury.ts`：新增 `injuryAdvice(status)`（按 `LIGHT_ORDER` 从重到轻排，一行一个部位）。
- `domain/rules.ts`：`injury` 规则改成 `say: injuryAdvice`，`when` 看 `injury.sites.length > 0`（以前只看非绿灯的
  `reasons`，绿灯部位不出声）。
- i18n：四条一行式的建议文案（中 / 英）。
- 测试：`domain/__tests__/advice.test.ts`（三个部位 + 一个过期的部位 → 三行、重的在前；只有一个部位 → 一行；全过期 → 没有
  这句）、`app/__tests__/trainAdviceInjury.test.tsx`（新：训练 tab 点开「训练建议」能看到两行且顺序对、过期部位不出现；
  「本次课伤病」卡和它是同一批记录）。

## 2027-01-02 · feat(injury): 「历史」页多一组「伤病」走势——每个部位一条疼痛曲线

- `domain/injury.ts`：新增 `injurySeries(entries)`（每个记过的部位一条：记录按日期从旧到新，同一天先「训练中」再「次日早上」，
  带 `lastPain` / `maxPain` / `count` / `firstDate` / `lastDate`，部位按最近一次记录倒序）；`injuryCode(site)` /
  `injurySiteOf(code)`（历史页的 `injury:knee` 这类代号），`InjuryPoint` 带上 `onset`。
- `app/(tabs)/history.tsx`：多加载 `cachedInjuries`，在「摸高 · 按助跑长度」和「体测」之间加一组「伤病」——每个部位一行：部位名、
  `N 次记录 · 最近 2026-12-12 周六`、最近一次疼痛分（超过 5 分用警示色），点一行进它自己的曲线；「还没有记录」的空态把伤病也算上。
- `components/injuryHistory.tsx`（新）：一个部位的走势页——最新一次疼痛（大数字 /10）、首次以来的变化、区间与最高分、
  疼痛 0–10 的曲线（虚线是 `PAIN_LIMIT` 的「减跳线 5 分」）、逐条记录（日期 · 训练中 / 次日早上、对训练的影响 · 发生方式、
  X 分），底部「去「伤病记录」记一条」。
- `app/history/[metric].tsx`：`injury:<site>` 的代号路由到 `InjurySiteHistory`。
- i18n：`伤病`、`训练中`、`次日早上`、`分`、`{from} – {to} · 最高 {max} 分 · 最近 {date}`、`减跳线 {n} 分`、`每一次记录`、
  `这个部位还没有记录`、`在「伤病记录」里记一条，这里就会出现它的走势。`、`去「伤病记录」记一条`。
- 测试：`domain/__tests__/injury.test.ts`（走势：部位排序、逐条顺序、`lastPain` / `maxPain`、代号解析）、
  `app/__tests__/injuryHistory.test.tsx`（新：历史页的伤病组与跳转、一个部位的曲线与逐条记录、没记录过的部位）。

## 2027-01-02 · feat(exerciseLoad): 动作负荷改成下拉选动作；所有「几月几号」的日期都带上年份

**动作负荷** 以前把练过的每个动作（一多就几十行）全铺在页面上。现在页面上只有一行：选中动作的图标（和首页那颗杠铃一样）、
名字、它自己的数字（几天 · 几组 · 最近哪天 · 最重多少），点这一行才展开完整列表 —— 每行写「N 天 · M 组 · 最近 2027-01-02」
和「最重 X kg / 自重」（记过高度、距离的还带上），选一条就收起列表、换成它的曲线。列表最高 340，动作再多也不把页面撑开。

**日期**：`shortDate` 从「12/20 周六」改成「2026-12-20 周六」；历史指标页、FVP 页、团队页各自写的日期也补上年份（2027-01-02）；
图上刻度同样带年份，刻度标签加宽到 60、两端夹住不越界，刻度间距从最多 8 个改成 5 个，免得挤在一起。

- `app/exerciseLoad.tsx`：`open` 状态 + `picker` 行（无障碍标签 `选一个动作（现在 {name}）`；折叠只显示选中项，展开是全部
  动作的 `ScrollView`，`nestedScrollEnabled`、`maxHeight: 340`）；`rowText(u)` 统一右侧文案。动作清单从页面中部移到最上面。
- `domain/dates.ts`：`shortDate` → `{y}-{m}-{d} 周{day}`；`app/history/[metric].tsx`、`app/jumps/fvp.tsx`、`app/team.tsx`
  各自的日期函数补上年份。
- `components/TrendChart.tsx`：日期刻度宽 60、左右夹边、间距 `n/5`。
- 测试：`app/__tests__/exerciseLoad.test.tsx`（折叠时只有选中那一行、展开列出全部并带天数 / 组数 / 最近日期 / 最重、选中后
  收起）、`exerciseLoadMeasures.test.tsx`（先展开再选）；`domain/__tests__/dates.test.ts`、`domain/__tests__/goal.test.ts`、
  `app/__tests__/goal.test.tsx`、`components/__tests__/dayField.test.tsx` 里的日期期望都带上年份。
- i18n：新增 `选一个动作（现在 {name}）`、`练过的动作（{n} 个）· 按最近一次练排；…`（合并原来的两条）、`{y}-{m}-{d} 周{day}`
  （替掉 `{m}/{d} 周{day}`）。

## 2027-01-02 · fix(train): session 里的重量和录进去的是同一个数——自己写的起始重量排在建议前面

训练页每组的 kg 框原来按「这次课的上一组 → VBT 建议 → 上次（按状态调过）→ 自己写的起始重量」预填，于是自排课 / 选今天的
训练项里写的 12.5 kg，项目行上写 12.5 kg、组里的框却摆着上次的 10 kg ——同一张卡两个数。现在顺序是：这次课的上一组 →
**这一项自己写的起始重量** → VBT 建议 → 上次（按状态调过）。框里给什么、打勾记下什么、项目行上写什么，都是同一个数
（没记过时就是起始重量）。

- `app/workout/[date].tsx`：每组的默认重量 `prevKg` 里 `p.loadKg` 挪到 `suggestion.kg` / `eased.kg` 前面（VBT 建议和
  「上次」的提示行照旧在，只是不再抢掉你自己写的数）。
- 测试：`app/__tests__/workoutLoad.test.tsx` 加「两天前推举 10 kg、今天这项写了起始重量 12.5 kg → 框里给 12.5、行上也是
  12.5 kg、直接打勾记下 12.5」；README（中 / 英）补了预填顺序。

## 2027-01-02 · feat(train): 动作的第二个数（次数）能换单位——默认「次」，点一下变「秒」（坚持多少秒）

- `app/session/edit.tsx`（自排课）和 `app/workout/items.tsx`（选今天的训练项）：每行「组数 × 次数」的次数右边多一颗单位
  chip，默认「次」（无量纲，代表几次），点一下变「秒」——平板支撑这种就是 `3 × 30 秒`；再点一下回到「次」。存的就是
  `Prescription.seconds`（本来就是模型里的字段，之前只有导入的日志在用，界面上没地方设），切回「次」会把字段删掉。
- `app/workout/[date].tsx`：每组的次数框单位跟着走——`p.seconds` 的项目写「秒」（每侧是「秒/侧」），记下的数还是进
  `set_log.reps`，所以「训练」tab 的行写 `3 × 30 秒`、动作负荷按同样的组读。
- `domain/plan.ts`：`formatSets` 早就会写「3 × 30 秒 / 侧」（`p.seconds`），这次没动；只是行上的文案和单位框跟着它。
- i18n：新增 `{name} 的次数单位（次 / 秒）` 和两条说明（自排课 / 选今天的训练项里「次数后面的「次」点一下换成「秒」…」），
  去掉不再用的 `次/侧`（现在按 `次` + `/侧` 拼）。
- 测试：`app/__tests__/repUnit.test.tsx`（新：自排课里点一下 → 行写 `3 × 30 秒` → 存下 `seconds: true` → 再开是「秒」→
  点回去字段删掉；选今天的训练项里同样切一次并存住）、`app/__tests__/workoutLoad.test.tsx`（训练页里 `seconds` 的项目
  那行写 `3 × 30 秒`、次数框写「秒」，打勾记下的 `reps` 是 30）。

## 2027-01-02 · fix(train): 课表上的重量先读你自己写的起始重量，不再一上来就写「自重」

自排课 / 选今天的训练项里给动作写了起始重量（那一行的 kg 框），但当天还没记任何一组时，训练页和「训练」tab 的课表行都写
「自重」——2027-01-02 那节课的 Overhead press（12.5 kg）、Medball toss / Medball slam（2.27 kg）、Landmine rotation（17.5 kg）
全是这样。现在那一行读：当天记下的最重一组 → 没有就读这个动作自己的起始重量 → 都没有才写「自重」。

- `domain/plan.ts`：新增 `itemLoad(sets, p)` = 当天记下的最重一组（`loggedLoad`）→ 这个动作的起始重量（`loadKg`）→ null
  （自重）；`formatItem` 的说明跟着改。
- `app/workout/[date].tsx`（动作卡上的剂量行）和 `components/training.tsx`（训练 tab 的课表行）都改用 `itemLoad`。
- 测试：`domain/__tests__/plan.test.ts`（起始重量、记过的组优先、没设负重时起始重量不读）、
  `app/__tests__/workoutLoad.test.tsx`（训练页那行在没记组时读起始重量，自重的还是自重）、
  `components/__tests__/sessionItems.test.tsx`（新：训练 tab 课表行：记过的组 / 起始重量 / 自重）。

## 2027-01-02 · feat(bodytest): 「测试」页把体测表每一项都列出来——点进去记一次、看曲线，「加一个项目」也在那一页

- `app/tests/index.tsx`：「体测」一组，体测表的每一项（8 条预设 + 自己加的，「力量 / 测力台 / Keiser」按
  `domain/bodyTests.ts` 的顺序）各占一行；右边是最近一次的数值，下面写「N 次记录 · 最近 日期」，没记过的写
  「还没有记录，点进去记一次」。点一行进 `/history/[metric]`，就是它自己的曲线。这些行最后一条是「加一个项目」
  （进 `/bodytest/new`），再下面是原来的「体测数据记录」（按天把一整张表一起录、删自己加的指标），「辅助」留在老位置。
- `app/bodytest/new.tsx`（新）：加一个体测项目——名字、单位、越高越好 / 越低越好，校验用 `customMetricProblem`
  （重名、名字太长都拦下、写出原因），存进 `body_test_metric` 后回上一页；路由 `bodytest/new` 注册在 `app/_layout.tsx`。
- `components/bodyTestHistory.tsx`：体测指标的曲线页多一个「＋ 记一次」——日期（DayField，最多到今天）+ 数值 + 保存，
  写的就是按天手录那张 `body_test` 表，存完曲线、最新值、逐次记录当场刷新；数不合理（非数字、> 10000）时说明原因、
  框不收、写的还在；空区间的提示改成指向这个按钮。
- i18n：新增 `加一个体测项目`、`加一个项目`、`添加项目`、`记一次`、`{name} 的数值`、`{length} 次记录 · 最近 {date}`、
  `还没有记录，点进去记一次`、`测试都在这里：…`、`按天把一整张表一起录；…`、`体测表里没有的…`，并删掉不再用的 3 条旧串
  （`1RM · 测力台 · Keiser，按天手录；曲线在「历史」里` 等）。
- 测试：`app/__tests__/tests.test.tsx`（体测表的项都列出来、有记录的写数值和次数、点一条进它的曲线、加项目进
  `/bodytest/new`）、`app/__tests__/bodyTestEntry.test.tsx`（新：曲线页「＋ 记一次」写进 `body_test` 并当场画出来、
  离谱的数被拦下、加项目落库且重名被拒）。

## 2027-01-02 · fix(data): 12-20 的测力台 / Keiser 数据真正存进备份文件——每个数字都落到位，四份备份都补上

`ref/测力台&Keiser测试数据_2026_1220.pdf` 的数字上次只在 `period-training-log` 那份备份里走过一遍，手机导出的
`backups/jump-attack-backup-2027-01-02-*.json` 四份里还是手写日志留下的旧值：`bt_imtp_peak_force` 3400、`bt_dsi` 0.74、
`bt_imtp_200ms` 2500，没有自定义指标，`cmj / sj / dj_rsi` 三个测试一次都没记。这次重新按 PDF 解析，写进四份备份：

- 跳跃指标（`test_session` + `trial`）：`cmj` 50.5、`sj` 45.6、`dj_rsi` 一个 session 三箱 —— 30 cm RSI 1.51 / 触地 294 ms /
  跳高 44.4 cm，45 cm 1.82 / 236 / 43.0，60 cm 1.61 / 240 / 38.7。
- 体测预设（`bt_*`，12-20）：连续直腿跳 RSI 1.43、IMTP 峰值力 3332、IMTP 200 ms 2463、DSI 0.67、Keiser 深蹲 2850 W、
  Keiser 小腿 997 W；旧的 3400 / 2500 / 0.74 被换掉。手写日志里把「小腿 997 W」记在 12-18，那份就是这张表上的同一次测试，
  挪到 12-20，不再算两次；12-16 的 Keiser 深蹲 1850 W 是另一次，留着。
- 自定义指标（`body_test_metric` + `body_test`，19 条）：CMJ 有摆臂跳高 57.6、无摆臂 / 有摆臂的起跳峰值力 2245 / 2395、
  峰值功率每公斤体重 66.9 / 73.3、反向移动深度 42.1 / 50.5、发力时间 720 / 782、SJ 起跳峰值力 2197、连续直腿跳平均跳高
  24.8 / 平均触地 174 / 主动刚度 左 21.45 · 右 18.42、IMTP 100 ms 1375、Keiser 深蹲 / 小腿每公斤体重 38.5 / 13.5，
  以及这次补上的 **Keiser 峰值功率对应的负荷**：深蹲 190 kg、小腿 105 kg。
- `bt_cmj_free / bt_cmj_arm / bt_sj / bt_eur`（跳跃 / EUR 已经有自己的指标，EUR 由 cmj ÷ sj 算）从体测表删掉。
- `backups/period-log-en/forceplate-2026-12-20.mjs`：补上小腿预设、两条 Keiser 负荷、12-18 → 12-20 的搬家，以及把
  新 trial 的 id 修成不跳号；`tools/period-log/README.md` 的数字跟着改（24 → 26 行体测：6 预设 + 19 自定义 + 12-16 那一条）。
- 四份备份都用 app 自己的 `restoreBackup` 恢复过一遍（恢复后 12-20 读出 25 行体测、19 个自定义指标、cmj 1 / sj 1 /
  dj_rsi 3 条 trial），备份文件本身 gitignored，没有进仓库。

## 2027-01-02 · feat(train): 每个动作都能写「笔记」——点一下编辑，点旁边的「保存」存下来

每个动作（训练页的卡片、自排课的行、「选今天的训练项」的行）下面多了一行「笔记」：点一下变成输入框，写完点旁边的
「保存」就存下来；再点开能看到上次写的，清空再保存就是删掉。笔记跟着**动作**走，不跟某一天——同一个动作下次练、
在自排课里排的时候读到的还是这一行，所以「起跳时手臂摆到最高」这种注意事项写一次就够了。

- `db/migrations.ts` v29：新表 `exercise_note`（`athlete_id`、`code`、`note`，`(athlete_id, code)` 唯一）。备份 / 云同步
  跟着走备份文件里的全部表，不用另外登记。
- `db/notes.ts`（新）：`listExerciseNotes(db, athleteId)` 读回 `{ code: note }`，`setExerciseNote(db, athleteId, code, note)`
  写一条（空白就是删掉），写的时候照常用 `withWriteTx`，所以会被记成一次待同步的改动。
- `components/ItemNote.tsx`（新）：那行「笔记」本身——没写笔记时是「笔记 · 点这里写注意事项」，写了就写出来；点开后是
  一个多行输入框加右边的「保存」（保存中转圈文字），存不下去时框不收起、文字还在。
- 接入三处：`app/workout/[date].tsx`（动作卡片里，动作提示下面）、`app/session/edit.tsx`（自排课每行下面）、
  `app/workout/items.tsx`（今天的训练项每行下面）；三处都从 `listExerciseNotes` 读同一份，存完当场就能看到。
- i18n：`笔记`、`点这里写注意事项`、`注意事项，比如「起跳时手臂摆到最高」`、`{name} 的笔记`、`{name} 的笔记内容`、
  `保存 {name} 的笔记`。
- 测试：`db/__tests__/notes.test.ts`（每个动作一条、改写不叠加、清空即删、不同运动员互不相干、算作待同步的改动）、
  `app/__tests__/itemNotes.test.tsx`（训练页写一条 → 存进库里 → 再点开是它 → 清空删掉；自排课里读到的也是同一个动作
  那条笔记）；`db/__tests__/migrations.test.ts`（LATEST_VERSION 29）、`db/__tests__/backup.test.ts`（备份里多了
  `exercise_note` 表）。

## 2027-01-02 · fix(dunk): 扣篮线 / 目标线的字写到线下面，不压着线上的图案

首页摸高器里的「扣篮线 / 目标 xxx」、摸高趋势图和历史曲线里的同一行字，原来都写在线**上面**——正好压在杆上的刻度条、线上的点和曲线。

- `components/ReachHero.tsx`：线的名字挪到它自己那条线下面（原来在线上一行）；文字带一块底色，杆上的刻度条和网不再从字里
  透出来。目标线和扣篮线一起画时，「扣篮线 xxx」那行小字也在各自的线下面，只有两条线几乎重合（挤在一起）才回到线上；篮筐
  正贴在线下方时（那里写着「篮筐 305」）也回到线上。
- `components/TouchChart.tsx`（首页扣篮卡的摸高趋势、历史页的摸高趋势）：「扣篮线 / 目标 xxx」挪到虚线下方，并带上自己
  的底色，点或曲线从后面过也压不到字。
- `components/TrendChart.tsx`（历史 → 助跑摸高的曲线）：目标 / 扣篮线的字同样写到线下；线贴着图底、下面放不下时才回到线上。
- 测试：`components/__tests__/ReachHero.test.tsx`、`components/__tests__/TrendChart.test.tsx` 各加「字在线下面」，
  新增 `components/__tests__/touchChart.test.tsx`（扣篮线 / 目标的字在虚线下方、且不超出图框）。

## 2027-01-02 · fix(train): 每个动作都写出「负重 / 自重」——动作库和这节课的动作都一样

自排课的「动作库」每行只写「3 × 5」，没有「力量 / 跳跃」和「负重 / 自重 bw」；「这节课的动作」里力量动作（比如
Overhead press）那行也没有负重 / 自重的标签——只有能切自重 / 负重的项目才有那颗 chip。

- `components/ui.tsx` 的 `Chip`：`onPress` 改成可选——不给就渲染成一颗只表态、按不动的 chip（力量动作的「负重」不是开关）。
- `app/session/edit.tsx`：动作库每行写全「力量 · 负重 · 3 × 5」「跳跃 · 自重 bw · 4 × 4」（和「选今天的训练项」一致）；
  「这节课的动作」里力量动作也挂上选中的「负重」chip（按不动），自重 / 负重可切的项目照旧是开关。
- `app/workout/items.tsx`：「今天的训练项」里力量动作原来是说明文字里的「· 负重」，统一换成同一颗 chip。
- 测试：`app/__tests__/daySessions.test.tsx`（动作库两行写全 kind + 负重 / 自重；肩上推举是选中的「负重」且没有 onPress，
  跳箱是「自重 bw」可切）、`app/__tests__/workoutItems.test.tsx`（杠铃后蹲负重不可切、深蹲跳可切、动作库行写全）。

## 2027-01-02 · feat(train): 冲刺只留一个动作，距离自己填（10 / 20 / 30 m…）

动作库里 10 m 冲刺 / 20 m 冲刺 / 30 m 冲刺 各占一个动作，加进来也只能是那一档；现在合成了一个「冲刺」，距离在那一行填。

- `domain/exercises.ts`：`sprint_10` / `sprint_20` / `sprint_30` 合成 `sprint`（冲刺，默认 `distanceM: 20`）；
  `domain/templates.ts` 的 `BX.sprint` 同样换成 code `sprint`，`domain/floor.ts` 的「休息 2 分钟」认 `sprint`。
- `Prescription` 新增 `distanceM`（米）：`formatPrescription` 出「4 × 20 m」（一组两趟是「4 × 2 × 30 m」），
  `formatSets` 只写「4 × 1」（选择页里距离有自己的输入框时用）。
- 「选今天的训练项」和自排课里，带距离的项目那一行多一个距离输入框（默认 20，改完存进 `Prescription.distanceM`，和负重项目
  的 kg 框同一个样子）；训练页的项目卡和当天卡片跟着写「4 × 20 m」。
- `domain/demos.ts` 的动作示范改到 `sprint` 下（「全力冲过 20 m」改成「全力冲过终点线」），示范数据 `demoAthlete` 跟着改。
- i18n：新增 `{name} 的距离（m）`、`全力冲过终点线，减速后走回起点。`；去掉三个不再用的「10 / 20 / 30 m 冲刺」。
- 测试：`domain/__tests__/exercises.test.ts`（库里是 `sprint`）、`floor.test.ts`（`sprint` 休息 120 秒）、`plan.test.ts`
  （`4 × 30 m`、`formatSets` 的 `4 × 1`、`4 × 2 × 30 m`）、`app/__tests__/workoutItems.test.tsx`（加入 冲刺 → 距离框是 20
  → 改成 30 → 存下 `distanceM: 30`）。

## 2027-01-02 · feat(train): 每个动作一个拖动按钮（≡），拖上拖下调整顺序

- `components/DragHandle.tsx`（新）：一行左端的「≡」手柄，按住上下拖，一格（一行高）挪一位；用 React Native 自己的
  responder 事件，不引手势库，iOS / Android / 网页同一套，测试里直接调 responder 回调就能模拟一次拖动。拖的时候手柄高亮。
- `domain/sessionPlan.ts`：`moveItem(items, from, to)`——挪一个、其余次序不变，越过两端就停在端上，原数组不动。
- `app/session/edit.tsx`（这节课的动作）和 `app/workout/items.tsx`（选今天的训练项）：每行左端多了手柄。自排课里挪动
  不改环节字母（字母是环节，位置是 A1 / A2 的编号顺序）；选今天的训练项里挪完按新顺序把 A、B、C… 重排一遍（保存时本来
  也按位置发字母）。
- i18n：`拖动 {name} 调整顺序`。
- 测试：`domain/__tests__/sessionPlan.test.ts`（`moveItem`）、`app/__tests__/daySessions.test.tsx`（拖一行上去 → 保存
  的顺序是新顺序，字母跟着走）、`app/__tests__/workoutItems.test.tsx`（选今天的训练项里拖 → 保存后字母按新顺序重排）。

## 2027-01-02 · fix(train): 每组不再记 RPE——RPE 是整节课的数

每组的输入框里原来还有一个 RPE（占位是计划 / 动作库写的目标 RPE，比如 7.5、8），记一组就把那个数当成本组的 RPE 存进
`set_log.rpe`。RPE 是整节课的：完成训练时会问一次，登记每日负荷、自排课编辑器里各记一次，都已经有了。

- `app/workout/[date].tsx` 的 `SetRow`：去掉 RPE 输入框（一组的输入只剩 次 / kg / m/s / 高度或距离），记一组写进
  `set_log` 的 `rpe` 固定是 `null`；`setProblem` 仍传 `rpe: null`（校验分支保留给别的调用方）。
- 数据：`set_log.rpe` 这一列留着（老数据读得出来），新记的组都是 null；手写日志导入器本来就写 null。
- 测试：`app/__tests__/training.test.tsx`（断言训练页里没有 RPE 输入框；杠铃后蹲在计划里有目标 RPE 7.5，记下的那组
  `rpe` 仍是 null；打勾两组 → 完成训练 2/9）。

## 2027-01-02 · feat(train): 每个负重动作都能写起始重量（kg）——加动作 / 改动作时就在那一行填

以前只有「自己加一个动作」那张表里能写起始 kg；从动作库加进来的、或本来就在这节课里的动作，切到「负重」之后没有地方写
重量，得进训练页一组一组敲。

- `app/session/edit.tsx`（自排课 / 我的模版「这节课的动作」）和 `app/workout/items.tsx`（选今天的训练项）：每一项在
  「负重」亮着时就多一个 kg 输入框（紧挨「负重 / 自重 bw」），改完存进 `Prescription.loadKg`，训练页每组的 kg 框预填它；
  切回「自重 bw」时这个起始重量跟着清掉。输入时保留原文（「12.」不会把小数点吞掉），写 0 或留空等于不设。
- `domain/plan.ts`：`itemDefaults(p)` 现在只写高度 / 距离（「高度 76.2 cm」）——起始重量有自己的框，不在说明里重复。
- 选今天的训练项顶部说明改成「负重动作可以写一个起始重量（kg），记到组里时会预填好…」。
- 测试：`domain/__tests__/plan.test.ts`（`itemDefaults` 只写高度 / 距离）、`app/__tests__/workoutItems.test.tsx`
  （加的自定义动作 kg 框里是 20；Pogo 跳切成负重后出框、填 12.5 存下来）、`app/__tests__/daySessions.test.tsx`
  （自排课里 25 → 改成 30 存下来）。

## 2027-01-02 · fix(train): 项目的说明行去掉目标 RPE（`4 × 5 · RPE 8` → `4 × 5`）

训练页当天卡片、训练页里每张项目卡、两个选动作页和模版预览的说明行里，以前在「组数 × 次数」后面带着动作库 / 计划里写死的
目标 RPE（`4 × 5 · RPE 7.5`、`3 × 30 秒/侧 · RPE 7`）——那是动作库的默认值，不是练的时候记下的，看着像被认错的数字。

- `domain/plan.ts`：`formatPrescription(p)` 不再拼 ` · RPE x`，只留 `4 × 5`、`3 × 5/侧`、`2 × 30 秒/侧`；`formatItem` 跟着变成
  `4 × 5 · 自重` / `4 × 5 · 85 kg` / `3 × 5 · 自重 · 高度 312 cm`。
- 同一条线的都用它：`components/training.tsx` 的 `SessionItems`（训练页当天卡片）、`app/workout/[date].tsx` 的项目卡、
  「选今天的训练项」和自排课的列表（`app/workout/items.tsx`、`app/session/edit.tsx`）、模版预览（`app/session/templates.tsx`）。
- 数据没动：`Prescription.rpe` 还在（每组 RPE 输入框的占位、空着记一组时的默认值、减量时「RPE 7.5 → 6.5」这条建议都读它），
  只是不再写进项目的说明行。
- 测试：`domain/__tests__/plan.test.ts`（`formatPrescription` 不再带 RPE）、`app/__tests__/training.test.tsx`
  （`4 × 5 · 自重`，并断言整屏没有 `· RPE`）、`app/__tests__/itemLoad.test.tsx`（项目行的期望去掉 RPE）。

## 2027-01-02 · feat(dates): 记录日期都能手填年、月、日；自排课的环节字母点开后展开选

日期的填写以前只能一天一天点「前一天 / 后一天」，补一个月前的测试要点三十下；自排课里每个动作的环节字母（A / B / C）
也是点一下挪一格。

- `domain/dates.ts` 新增 `isoOfParts(年, 月, 日)`：三个数拼成 `YYYY-MM-DD`，不存在的那天（2 月 30 日、4 月 31 日）或
  1900–2100 之外直接不认。
- `components/DayField.tsx`（新）：一整块「这一天」——`前一天 / 后一天` 两支箭头，下面年 / 月 / 日三个数字框；任一框
  失焦时读一次：真的日子才换，比 `max`（今天）晚就说「最早只能填到今天」，不是日子就说该怎么填；换的日子在标题上跟着变。
- 四处记日期的都换成它：手填测试成绩（`app/measure/entry.tsx`）、测试结果的「这次是哪天测的」(`app/measure/result.tsx`)、
  体测按天录（`app/bodytest/index.tsx`）、登记每日负荷（`app/dailyload.tsx`）；恢复页保留「今天 / 昨天」两颗 chip，
  下面多一组只填年 / 月 / 日的框（`arrows={false}`）。
- `app/session/edit.tsx`：环节字母不再点一下 A→B→C 挪一格——点字母展开 A–H 一排，点哪个就把这个动作放进哪个环节
  （再点一下收起），说明文字跟着改。
- i18n：`年` / `月` / `日`、`年、月、日填全，像 2026 年 11 月 8 日这样`、`最早只能填到今天`、`只能填到 {max} 这一天`、
  `{name} 的环节（点开换）`、`把 {name} 放到 {letter} 环节`、`放到哪个环节：` 等。
- 测试：`domain/__tests__/dates.test.ts`（`isoOfParts`）、`components/__tests__/dayField.test.tsx`（新：填出 8 月 8 日、
  31 日不存在、明天不让填）、`app/__tests__/bodyTest.test.tsx`（填年月日直接跳到六周前并把数字存在那天）、
  `app/__tests__/daySessions.test.tsx`（点字母展开 → 选 B）。

## 2027-01-02 · feat(train): 自己加动作时就能写负重、高度、距离；训练页的组直接预填好

自己起名字的动作（动作库没有的）以前只能在加的时候选「自重 / 负重」，重量、高度、距离还得进训练页一组一组填。

- `domain/exercises.ts` 的 `customItem(name, { loaded, sets, reps, loadKg, heightCm, distanceCm })`：写名字时一起写的
  数值成了这个项目的起点——`loadKg`（写了重量就算负重）、`heightCm` / `distanceCm`（只留一个：一个动作一种量法；不在
  500 cm / 5000 cm 里的丢掉）。名字是动作库里已有的，用回库里那个动作，起点照样带上。
- 选今天的训练项 / 自排课：「自己加一个动作」多了两行——「自重 bw / 负重」+ 起始 kg 输入框、「不涉及 / 高度 / 距离」+
  数值输入框和 cm / 英寸切换（英寸按 2.54 折成 cm 存，和训练页同一套 `parseMeasure`）；写错会拦下来说明，留空也行。
  每一项的说明行把这些起点也写出来：「20 kg · 高度 76.2 cm」。
- 训练页（不改布局，只预填）：`Prescription` 新增 `loadKg / heightCm / distanceCm`——kg 框的推荐值先看这一组、再看到过
  的重量 / 上次的重量，最后才是加动作时写的 `loadKg`；高度 / 距离没选过时按项目写的那个来，每组的框里已经是它，勾上就
  记进 `set_log`（cm / 英寸照旧能切）。
- 测试：`domain/__tests__/exercises.test.ts`（起点三种、写了重量就算负重、名字在库里也带上、不合理的丢掉）、
  `domain/__tests__/plan.test.ts`（`itemDefaults` 的写法）、`app/__tests__/workoutItems.test.tsx`（加动作时写 20 kg +
  高度 76.2 → 存下来、行上写出来）、`app/__tests__/daySessions.test.tsx`（自排课里写 25 kg + 距离 250）、
  `app/__tests__/workoutLoad.test.tsx`（训练页预填：76.2 cm 的高度框、20 kg 的推荐值，勾上就记进 `set_log`）。

## 2027-01-02 · feat(train): 训练完弹一下问「多累、练了多久」；这节课的 RPE 和时长在会话编辑器里随时能改

这节课的负荷是 RPE × 时长，以前这两个数只在「训练完成」后的卡片上方能填（页面滚回顶部才看得到），也没有别的地方改。

- `app/workout/[date].tsx` 新增 `FinishLoadPrompt`：点「完成训练」→ 记录完 → **弹出来问这两个数**（同一个 0–10 的
  `ScoreScale` + 分钟输入框，分钟默认按开始时间算好），下面实时写「这节负荷 420（RPE × 分钟）」。**保存**写进
  `workout.session_rpe / duration_min`（`setSessionLoad`），**先不填**什么都不写——训练完成的卡片上原来那两行照旧能补。
  弹窗盖在页面上，标签和卡片上的分开（「这节课多累（RPE）」/「这节课练了多久（分钟）」），两者不会打架。
- `db/sessions.ts` 的 `saveDaySession` 接 `rpe` / `minutes`：给了就写，没给就保持原样（`hasLoad` 判断），所以别的调用方
  不会把已有的负荷冲掉。
- `app/session/edit.tsx`（自排课 / 我的模版）多一张「这节课的负荷」卡：`ScoreScale` 选 RPE（再点一次取消）+ 时长输入框，
  保存后写进 `day_session.rpe / minutes`。`listSessionLoads` 读的就是这张表，所以「登记每日负荷」和负荷曲线立刻跟着变。
- 训练页（continue training）这次没有再动：负重还是选训练项时定，页面和上一版一样。
- 测试：`app/__tests__/workoutFinish.test.tsx`（新：完成后弹窗、填 7 分 + 50 分钟 → 存进 workout，卡片写「这节负荷
  350」；「先不填」不写，卡片上照旧能补）；`app/__tests__/daySessions.test.tsx` 加「编辑器里改 RPE 和时长 → 存下来
  → `listSessionLoads` 跟着变」；`db/__tests__/sessions.test.ts` 加 `saveDaySession` 的 rpe / minutes（写入、改、清空、
  不传就保持）。`app/__tests__/workoutLoad.test.tsx` 改成按现在的流程：选训练项时选负重 → 训练页出 kg → 记 40 kg →
  动作负荷画出来。

## 2027-01-02 · feat(train): 训练项可以自己加——动作库外的名字也能排，每个项目都能切「负重」，重量进「动作负荷」

动作库只有 35 个动作：日志里的「地雷杆侧向弓步」「Keiser 小腿推」这类动作既排不进课里，也没有地方记重量。

- `domain/exercises.ts`：新增 `customItem(name, { loaded, sets, reps })` —— 运动员自己写的名字变一个训练项，**名字就是它的
  code**（和手写日志导入器一样），所以 `set_log`、「动作负荷」和历史都按这个名字读；写的是动作库已有的名字（中文名或
  code，不分大小写）时用回动作库那个动作（`exerciseByName`），共用一份记录和示范；加进来是 3 × 8 的辅助动作，默认自重。
  `canToggleLoad(p)` 说清谁能切：力量动作本来就带杠铃，其余都可以在自重 / 负重之间切。
- 自己加动作：`app/workout/items.tsx`（训练页「选今天的训练项 ›」）和 `app/session/edit.tsx`（自排课 / 我的模版）都多了
  「自己加一个动作」——写名字、选「自重 bw」/「负重」、点「加入」，重名会拦下来并说明；两个页面的**每个项目**也多了一颗
  「自重 bw / 负重」的开关，保存后跟着训练项 / 这节课一起存（`Prescription.loaded`）。
- 训练页（`app/workout/[date].tsx`）不加东西：负重是选训练项时定下来的（`Prescription.loaded`），训练页照旧按
  `isLoaded(p)` 决定每组有没有 kg 输入框，自己加的动作和动作库的动作在那里看起来一样。
- 重量照旧写进 `set_log`，「动作负荷」按 code 分组画线：自己加的动作以自己的名字出现在列表里，负重 / 次数 / 组数三
  条线一样画（`app/__tests__/workoutLoad.test.tsx` 钉住「选训练项时选了负重 → 出 kg → 记 40 kg → 动作负荷里画出 40」）。
- `components/ui.tsx` 的 `Chip` 多收一个 `accessibilityLabel`（读屏能说清是哪一项的那颗），不给就用 label 本身。
- 测试：`domain/__tests__/exercises.test.ts`（名字即 code、写库里的名字用回库里那个、谁能切负重）、
  `app/__tests__/workoutItems.test.tsx`（加自己的动作 + 切负重 + 存下来）、`app/__tests__/daySessions.test.tsx`（自排课里
  加自己的动作）、`app/__tests__/workoutLoad.test.tsx`（新）。

## 2027-01-02 · feat(sets): 每组可记高度 / 距离——跳高、跳远的动作在「动作负荷」里多画两条线

跳高、跳远的动作（摸高、两步跳、3 步跳、跨步跳、跳箱…）以前只能记重量和次数，高度和距离都写进了提示里，画不出曲线。
现在每组可以带一个高度或一个距离：

- `domain/measures.ts`（新）：`height` / `distance` 两种量、`cm` / `in` 两种输入单位，`toCm` / `fromCm`（英寸按 2.54 折，
  保留一位小数）、`parseMeasure`（空 = 这组不量；不是数、超过上限 500 cm / 5000 cm 都拦下来并说明）、
  `loggedMeasure`（当天最高 / 最远）、`itemMeasure`（这个动作量的是哪一种）、`measureText` / `measureLine`（「高度 312 cm」）。
- 数据库：迁移 v28 给 `set_log` 加 `height_cm`、`distance_cm` 两列（cm）；`db/training.ts` 的 `logSet` / `listSets` /
  `listDaySets`、`db/load.ts` 的 `listExerciseSets`、`state/load.ts` 跟着带上这两列。
- `app/workout/[date].tsx`：项目标题下多一行「高度 / 距离」——**不涉及**（默认）/ 高度 / 距离，选了再选单位 **cm** /
  **英寸**；挑中的那一行每组的输入框跟着变（厘米、英寸互相换算，切的只是显示，值始终存 cm），项目行写「高度 312 cm」
  （当天最高的一次）；换单位、改值、撤销都照常走原来的撤销条，复制一组也带上高度 / 距离；练完（`done`）那行不显示。
- `domain/plan.ts`：`LoggedSet` 加 `height_cm` / `distance_cm`，`formatItem(p, kg, measure?)` 把「高度 312 cm」接在
  「3 × 5 · 自重」后面；`components/training.tsx` 的 `SessionItems` 用 `measureLine` 写出来（训练页当天卡片）。
- `domain/exerciseLoad.ts`：`uses / days / totals` 多带 `heightCm / distanceCm / maxHeightCm / maxDistanceCm`；
  `app/exerciseLoad.tsx` 有高度就多画一条「高度（当天最高，cm）」、有距离就多画一条「距离（当天最远，cm）」，列表行
  写「高度 316 cm」、区间合计写「最高的一次 316.0 cm。」/「最远的一次 250.0 cm。」；标题按实际维度数写（举重还是
  「三个维度」，摸高是「5 个维度」）。
- 手写日志（`tools/period-log/parse-log.mjs`）：`parseHeights` 认 `312cm`、`30inch`（→76.2）和逐组写的
  `30inches 1set/ 36inches 3sets`；`parseDistanceCm` 认 `距离2.5m左右`（→250）；读出来的数字不再留在提示里
  （`cleanNote`）。`build-backup.mjs` 把高度 / 距离写进 `set_log`（逐组的高度一个不落），`.md` 里写「高度 / 距离」。
- 备份：`backups/period-training-log-2027-01-01.json` 和 `-en.json` 重新生成，29 组带上高度或距离（12-15 两步跳 312 /
  助跑跳 315、12-23 坐姿起跳 61、两步跳 76.2 + 距离 250、12-24 3 步跳 76.2 / 91.4 ×3、12-27 原地 cjm 76.2 ×5、
  12-30 同上、12-31 三步跳 320），其余表不变（`tools/period-log/README.md` 转到 schema v28）。
- 测试：`domain/__tests__/measures.test.ts`（新）、`domain/__tests__/exerciseLoad.test.ts` 加高度 / 距离的分组、
  `app/__tests__/exerciseLoadMeasures.test.tsx`（新：五条线、只有距离的动作、举重仍是三条）、
  `app/__tests__/workoutMeasure.test.tsx`（新：默认不涉及、cm/英寸互转、不涉及就清掉、重载后还在）、
  `db/__tests__/training.test.ts` 加 `height_cm / distance_cm` 的往返，`db/__tests__/{migrations,load,injury}.test.ts`、
  `app/__tests__/training.test.tsx` 跟上新增的两列，`tools/period-log/parse-log.test.mjs` 加高度 / 距离的两条。

## 2027-01-01 · refactor(tests): 同一个项目只用一个指标——体测表去掉和跳跃测试 / VBT 重复的行

首页「当前短板」那几项（跳深 RSI、跳深触地、CMJ ÷ SJ、深蹲 ÷ 体重）以前在「跳跃测试 / VBT」和「体测记录」里各存一份：
`cmj / sj / dj_rsi / squat_1rm` 一份，`bt_cmj_free / bt_sj / bt_dj30·45·60_rsi / bt_dj_contact_ms / bt_eur / bt_squat_1rm`
一份。现在只留一份，记在跳跃测试 / VBT 的指标里：

- `domain/bodyTests.ts`：预设 17 → 8 条。去掉 `bt_squat_1rm`、`bt_cmj_free`、`bt_cmj_arm`、`bt_sj`、`bt_dj30_rsi`、
  `bt_dj45_rsi`、`bt_dj60_rsi`、`bt_dj_contact_ms`、`bt_eur`；留下的都是没有对应指标的：高翻 / 卧推 1RM、连续直腿跳 RSI、
  IMTP 峰值力 / 200 ms、DSI、Keiser 深蹲 / 小腿。首页诊断、历史曲线、测试页读的是同一批数据（`dj_rsi` 的每条试验带
  `box_cm / contact_ms / height_cm`，换箱高、触地、跳高都在同一条里；EUR 由 `cmj ÷ sj` 算出来）。
- `tools/period-log/build-backup.mjs`：日志里的 CMJ / SJ 写进 `cmj` / `sj` 指标，不再进体测表；不再写 `bt_eur`。
- 备份里的 12-20 测力台数据跟着搬家：`cmj` 50.5、`sj` 45.6、`dj_rsi` 一个 session 三箱（30 cm RSI 1.51 / 触地 294 ms /
  跳高 44.4 cm；45 cm 1.82 / 236 / 43.0；60 cm 1.61 / 240 / 38.7），原来那 9 条 `bt_*` 行删掉；有摆臂 CMJ 57.6 没有对应
  指标，留成自定义「CMJ arm-swing jump height」；DJ 每箱的触地 / 跳高也进了试验，不再单列自定义。体测表 37 → 24 行
  （12-16 Keiser 1850 W、12-18 小腿 997 W、12-20 的 5 条预设 + 17 条自定义）。
- 测试：`domain/__tests__/bodyTests.test.ts` 改用留下的预设（卧推 1RM、连续直腿跳 RSI），钉住那 9 条不再在预设里、
  「越低越好」现在只来自自定义指标；`app/__tests__/bodyTest.test.tsx`、`app/__tests__/dunkHome.test.tsx` 跟着换码；
  `tools/period-log/parse-log.test.mjs` 加「一次测试里的 CMJ / SJ 进指标、不写 bt_eur」；`i18n/en.ts` 去掉 6 条不再用的译文。

## 2027-01-01 · feat(backup): 「我的」页加「保存全部」——把当前数据写回刚才恢复的那个备份文件

以前的流程是「从备份文件恢复」，之后要更新那份文件只能「导出备份文件」——出来一份新名字的副本，iCloud 云盘里很快就一堆
`jump-attack-backup-日期-时间.json`。现在「我的」页多一行 **保存全部**：

- 恢复时记下那份文件的名字（`sync/lastBackup.ts` 的 `rememberLoadedBackup` / `loadedBackupName`，存在设备的键值库
  里，和「上次对齐」同一个地方）；`sync/files.ts` 的 `pickBackupFile()` 把名字一起带回来，老的 `pickBackupText()`
  还在（导入运动员用到）。
- 点「保存全部」= 整库导出（`exportBackup`，所有表、所有人），再交给 `saveBackupOver(name, backup)` 写进那份文件：
  - 网页版（有 File System Access API 的浏览器）：恢复时拿到的文件句柄直接 `createWritable()` 写回，**一次点按、不用
    再选文件**；没有句柄时弹一次保存对话框（默认就填那份文件的名字），之后同样记住；再没有就退回下载。
  - iPhone / Android：系统不让写回文件选择器给的副本，所以把同名文件交给分享面板——在「文件」里选同一个文件、点
    「替换」。
  - 从没恢复过备份文件的设备：写一份带日期的新文件（和「导出备份文件」一样）。
- 写成功后同样调用 `rememberBackupAligned`（「上次导出或恢复」的时间跟着更新）；提示会说明落在哪里（已写进 / 分享面板
  里替换 / 已下载）。
- 新增 8 条英文文案。
- 测试：`app/__tests__/saveAll.test.tsx`（读文件带回名字、手机走分享面板且文件名一致、网页版有句柄时直接写进文件不再
  弹框）；`app/__tests__/me.test.tsx` 加「我的」页那一行写回记住的文件、导出的是整库（athlete / plan / workout /
  set_log / test_session / trial）。

## 2027-01-01 · feat(train): 每个训练项写出负荷（自重 / kg），手写日志的负重和三种起跳高度补齐

**每个训练项都有负荷指标了**：以前项目行只有「4 × 10」，看不出是自重还是负重、多重。

- `domain/plan.ts`：新增 `loggedLoad(sets, code)`（那天这个动作做过的最重一组）、`loadText(kg)`（`60 kg` /
  `自重`，没记负重就按 **bw** 显示）、`formatItem(p, loadKg)`（`4 × 5 · 60 kg`、`3 × 30 秒/侧 · 20 kg`）。
  数字读的是当天记下的组（`set_log`）——和「动作负荷」同一个来源，改一组的重量，项目行和历史一起变。
- `Prescription.seconds`：计时组（`3×30s`）按秒读，`formatPrescription` 输出「3 × 30 秒/侧」。
- `components/training.tsx` 的 `SessionItems` 接受当天的组（训练页当天卡片的每行）；`app/workout/[date].tsx` 的项目
  标题同样写负荷；`db/training.ts` 新增 `listDaySets(db, athleteId, date)` 取某天的组。

**手写日志（`ref/period training log.pages`）重新读了一遍，补两处缺的**：

- 计时组以前整组被跳过（`if (item.seconds) continue`），那些动作既没有组记录、也没有负重，，「动作负荷」里也缺；
  现在照常生成组（次数就是秒数），19 个动作、50 组回来了，负重从 537 组到 576 组。
- 写在动作名里的负重（`中腿跳 35kg 2x5`）归到组上，名字里不再带重量；lb 照旧折成 kg（×0.4536，取 0.5）。
- 起跳高度进当天的 `workout.reach`（`reachFor`）：测试块的 `原地摸高 307 / 两步摸高 311`，以及写在起跳旁的
  `两步跳 3x5 312cm`、`助跑跳 1x3 315cm`、`三步跳 4x6 320cm` 分别落到 step2 / step3：
  12-10 两步 311、12-12 两步 315、12-15 两步 312 + 三步 315、12-31 三步 320；在「历史 · 摸高 · 按助跑长度」各一条线。
  （11-24 日志里只有「2步起跳 - 314cm」，那天没有动作、app 里也没有训练课，放不进去。）

重新导出：`backups/period-training-log-2027-01-01-en.json`（46 次训练课、1001 组、负重 576 组、摸高 4 天、体测 9、
伤病 4、睡眠 10 晚），在手机「我的 → 数据备份与同步 → 从备份文件恢复」里选它再恢复一次。

测试：`tools/period-log/parse-log.test.mjs` 加「名字里的负重」「计时组按秒并记重量」「三种起跳高度进当天的 reach」；
`domain/__tests__/plan.test.ts` 加 `loggedLoad` / `loadText` / `formatItem` 与计时组的写法；新增
`app/__tests__/itemLoad.test.tsx`（训练页当天卡片与训练课的项目行都写出当天的最重一组和「自重」）。

## 2027-01-01 · feat(history): 历史里直接新增 / 改日期 / 删除一条测试记录

以前要补一条成绩，得从「测试」里重新走一遍流程；要改日期、删整条记录也没有地方。现在都在历史里：

- `app/history/[metric].tsx`：指标页多一个「＋ 记一次」按钮（能手填的指标都有），进手填页——那一页已经能选日期，
  所以补记哪天都行。
- `app/measure/result.tsx`（从历史点进来的那条记录）：加「这次是哪天测的？」一行，‹ 前一天 / 日期 / 后一天 ›，把整条
  记录挪到真正测的那天（最晚到今天）；再加「删除这次记录」，一次删掉这次的全部次数，问过之后才删，删完回到历史。
  改单次成绩、删单次还是原来的按钮。
- `db/repo.ts`：新增 `sessionDate`（读这条记录是哪天的）和 `deleteSession`（连同次数一起删掉）。
- 顺带把历史里另外两组也接上改的入口：摸高 · 按助跑长度每一行点进当天的训练课去改四个高度
  （`components/reachHistory.tsx`）；体测指标页底部加了「去「体测数据记录」记或改」（`components/bodyTestHistory.tsx`）。
- i18n 补 7 条英文。
- 测试：`app/__tests__/modules.test.tsx` 加「历史里新增一条、把日期往回挪一天、再删掉整条记录」；
  `db/__tests__/repo.test.ts` 加 `setSessionDate` / `sessionDate` / `deleteSession`；摸高曲线那页的测试加
  「点一行进那天」。

## 2027-01-01 · feat(jumps): 手填摸高（以及任何手填的成绩）可以选是哪一天

摸高这类手填的成绩以前一律记成「今天」，想补记几天前测的那一次只能改时间。现在在手填页面上直接选日期：

- `app/measure/entry.tsx`：页面上加一行「‹ 前一天 · 今天 / 日期 · 后一天 ›」，默认今天，往后最多到今天；哪天记的就存在哪天。
- `db/repo.ts`：新增 `setSessionDate(db, sessionId, date)`，把这次记录挂到那一天的本地中午（和每日恢复记录同一个时间口径，
  跨时区也不会掉到前一天或后一天）。
- 不只是助跑摸高：CMJ、SJ、冲刺、灵活度这些能手填的项目都跟着能补记（默认仍是今天，不选就不变）。
- i18n 补 1 条英文。
- 测试：`app/__tests__/modules.test.tsx` 加「往前翻一天再填摸高，这条记录落在昨天；『后一天』在今天按不动」。

## 2027-01-01 · feat(train): 一步 / 两步 / 三步摸高进「历史」，训练页上直接填昨晚睡眠

**摸高按助跑长度**（原地 / 一步 / 两步 / 三步）本来只在训练课里记（`workout.reach`），历史里看不到；现在四档各自
成一条曲线：

- `domain/reach.ts`：`REACH_TESTS` 带上卡片用的短名（原地 / 一步 / 两步 / 三步）；新增 `REACH_METRICS`（四档的
  `reach_stand` / `reach_step1` / `reach_step2` / `reach_step3` 与颜色，越长的助跑越接近助跑摸高的橙色）、
  `reachMetric(code)`（历史页按 code 找它）与 `reachSeries(days, key)`（一档按天取值）。
- `db/training.ts`：新增 `listReachDays(db, athleteId)`，从训练课里读出记过摸高的日子（旧到新）；`state/dbCache.ts`
  的 `cachedReachDays` 缓存它。
- `components/reachHistory.tsx` + `app/history/[metric].tsx`：`reach_*` 走 `ReachMetricHistory`，和体测指标一样
  有区间、最新值、首次以来变化、曲线和逐条记录（没测过的档说「这段区间里没有记录」）。
- `app/(tabs)/history.tsx`：新增「摸高 · 按助跑长度」这一组，只列测过的档，点一行进它的曲线。
- `app/workout/[date].tsx`：录摸高从「训练完成」卡片里挪出来，**训练中也在页面上**（未完成的课底部一张卡，完成
  后仍在完成卡片里），所以两组之间的摸高可以随手填。
- `app/(tabs)/train.tsx`：当天卡片加一行 —— 记过就写「这天的摸高 原地 318.0 · 三步 330.0 cm · 改 ›」，没记过写
  「记这天的摸高（原地 / 一步 / 两步 / 三步）›」，点一下进那天的训练课（还没开始的会自动开始）。

**昨晚睡眠**可以直接在训练页填：

- `app/(tabs)/train.tsx` 的 `SleepCard`：两格（小时 / 睡眠分数）＋保存，写的就是 `saveRecoveryDay` 那两列，存完
  准备度卡片立刻按新数字重算（睡得少会当场变成疲劳）；苹果健康导入和其他日子仍在「恢复」页。
- 训练页的 ScrollView 补上 `keyboardShouldPersistTaps` / `automaticallyAdjustKeyboardInsets`（页面有输入框了）。

测试：`domain/__tests__/reach.test.ts` 加四档的 code / 名称 / 短名 / 译文 / 按天取值；`db/__tests__/training.test.ts`
加「按训练课列出摸高、旧到新、别人的不算」；新增 `app/__tests__/reachHistory.test.tsx`（历史的分组与跳转、单档
曲线、当天卡片那一行与入口、训练中录摸高、训练页填睡眠后准备度跟着变）。i18n 补了 14 条英文。

## 2027-01-01 · feat(tools): 把 Apple Pages 里的周期训练日志转成 App 能恢复的备份文件

这一期的训练本来就是记在 Pages 里的（`ref/period training log.pages`），要让 App 从 2026-10-28 起接着用，先得把
那份日志搬进数据库。`tools/period-log/` 就是这条搬运线：Node 22，零依赖，OCR 那一步用 macOS 的 Vision。

- `pages.mjs`：读 `.pages`（zip + snappy 压缩的 IWA 对象流，重叠拷贝按字节处理），只解 `Index/Document.iwa`
  的正文（样式表、元数据、视图状态里是碎片副本，会读成多出来的训练日），`Data/` 里的截图去掉 `-small-` 缩略图后
  交给 OCR；带 `--images` 的命令行把正文打到标准输出、截图复制到指定目录。
- `ocr.swift`：Vision（zh-Hans + en-US）把每张截图读成 `文件 x y w h 文字` 的 TSV，结果存在备份旁边。
- `parse-ocr.mjs`：把 OCR 文字按行聚成表格行，再读成「区块字母 / 动作 / 组×次 / 负荷」。截图只有在自己写了
  「Day9（2026.11.5）」并且能读出至少两行时才算数——所以照着 App 表格截的那些天能补回来。
- `parse-log.mjs`：读手写的日子——「Day51 2026.12.16」表头、`A1 深蹲 4x10 80kg`、`3x30s`（计时）、`3x10L/R`
  （单侧）、`bw`（自重）、`kg / lb / 的片`、`rpe 8` / `pre 4` / `主观感受 5-6分`、`tt 60min` / `48min in total`、
  睡眠 `poor - 4.5h`、`injuries：` 块里的带日期伤病、测试（摸高、1RM 区间 140-145kg → 142.5、测力台 CMJ / SJ /
  IMTP、Keiser 功率）。数不清的行（`power clean 3x5360kg` 到底是 5×60 还是 53×60）不猜，留成备注。
- `exercise-codes.mjs`：动作名整名匹配动作库才用库里的 code（`深蹲` → `back_squat`），匹配不上就把中文名本身
  当 code——组记录是按 code 存的，两个不同动作绝不能共用一个 code。
- `build-backup.mjs`：拼成 `schema_version: 27` 的备份——一位运动员、一个计划（`1st round — gpp` 等阶段）、
  每个训练日一条训练课、每节课一条 `day_session`（上午 / 中午 / 下午 / 晚，各带自己的 RPE 与分钟）、每组一条
  `set_log`（同一天同一动作出现两次时组号接着数）、只有负荷没动作的日子进 `daily_load`、睡眠 / 体重 /
  摸高 / 1RM 进 `test_session` + `trial`（睡眠带上主观感受）、伤病进 `injury`、测力台与 Keiser 进 `body_test`
  （另算 `bt_eur`、`bt_dsi`）。有手写动作的日子保持手写，OCR 只补完全没有动作的日子。
- 导出结果：66 个日期标题（2026-10-28 … 2027-01-01），其中 26 天手写、20 天由截图补上 → 46 个训练日、
  48 节课、951 组、46 次训练课、10 天只有负荷；10 晚睡眠、1 次摸高 + 1 次深蹲 1RM、9 项体测、4 条伤病。
  备份里除了 JSON 还有一份 `.md`（人能读的那份）和 OCR 的 TSV，都放在 `backups/`（不进 git）。
- 测试：`parse-log.test.mjs` 15 个用例（动作行、计时与备注、单位、截图的组数格、睡眠、表头与多处 RPE / 分钟、
  一天两节课各自的 RPE、睡眠 / 体重 / 伤病 / 测试、没日期的愈合备注不算新伤病、各类测试数字、区块字母与
  处方、整名匹配 code、OCR 行与「手写优先」的合并、同动作两次组号接续、只有负荷的日子）。
  `.github/workflows/accuracy.yml` 加 `period-log` 这一路，`tools/**` 一改就跑。

## 2027-01-01 · feat(recovery): 睡眠优先——睡太少、睡眠债单独就把今天判成疲劳，建议也先说睡眠

睡眠是最灵敏、也最该先看的那一项，所以把它从「两条警告之一」提到「单独就能决定这一天」：

- `domain/recovery.ts`：
  - 新阈值：`VERY_SHORT_SLEEP_H = 5`（不到 5 小时）、`VERY_LOW_SLEEP_SCORE = 50`（分数低于 50）各算两条警告，
    单独就把当天判成 `poor`；`SLEEP_DEBT_LOOKBACK = 3` / `SLEEP_DEBT_NIGHTS = 2`：最近 3 晚有 2 晚没睡够
    （< 6 小时或分数 < 60）也算 `poor`，哪怕昨晚睡得不错（睡眠债一晚长睡还不回来，Mah 2011）。
  - `RecoveryRead` 多带 `lastNight`（昨晚的时长与分数）和 `debtNights`（最近 3 晚里几晚没睡够），给建议和界面用；
    `createRecoveryIndex` 与 `readRecovery` 用同一套判法（测试逐日对齐）。
  - `STATUS_TEXT` 的 advice 都改成先说睡眠：良好「睡够了，适合高强度训练」、一般「可以按计划练，今晚优先补觉」、
    疲劳「今天的训练会自动减量，今晚早点睡」。
- `domain/rules.ts`：规则库从 19 条加到 22 条，睡眠三条排在最前：
  - `sleep-very-short`（warn）：昨晚不到 5 小时或分数低于 50 → 今天按减量练、能午睡补 20–30 分钟、今晚提前 1 小时上床；
  - `sleep-debt`（warn）：最近 3 晚有 ≥ 2 晚没睡够 → 先把觉补回来，训练量按减量周；
  - `sleep-enough`（good）：昨晚在你自己近 7 天的范围里 → 睡眠够，可以按计划练；
  - `sleep-warnings` 只在没被上面两条说过时才说（不重复），新增 `sleptText` 把昨晚的数字写进句子里。
- `app/(tabs)/train.tsx`：准备度卡片改成**先睡眠**：状态标签下面第一行就是「昨晚睡眠 7.5 小时 · 分数 78（良好）›」，
  按状态上色（疲劳橙、良好绿），点一下进「恢复」；CMJ 的说明挪到它后面。
- `docs/advice-rules.md`：规则表补三条、表头注明「睡眠排在最前」，阈值表补 5 h / 50 / 6 h / 60 / 3 晚 2 晚 / 7 天基线，
  「数据不够的时候」补睡眠基线要 3 天。
- `README.md` / `README.en.md`、`site/index.html` / `site/i18n.js`：规则数 19 → 22，写明睡眠优先与三条硬线。
- `i18n/en.ts`：新增词条配了英文，去掉改掉的旧词条。
- 测试：`domain/__tests__/recovery.test.ts` 加「< 5 小时单独 poor」「分数 < 50 单独 poor」「睡眠债」「lastNight」四组；
  `domain/__tests__/rules.test.ts` 的触发表加三条、顺序断言（睡眠在最前）；`domain/__tests__/advice.test.ts` 全清那天
  变成 `sleep-enough` → `ready`；新增 `app/__tests__/sleepFirst.test.tsx`（卡片先显示昨晚数字、睡 4.5 小时当天自动
  减量并在建议里写明「睡眠太少」、睡眠债在睡好一晚后仍被点名）。

## 2027-01-01 · feat(load): 一天多节课时，每节各记 RPE × 时长，这天的负荷是各节相加

一天可以排好几节课了，负荷不能再一天只有一个数：两节课各有各的 RPE 和分钟，这天的负荷（sRPE）是它们**相加**，
负荷曲线、急性 / 慢性 EWMA、ACWR 和训练建议读的都是这个相加后的日负荷。

- `db/migrations.ts` v27：`day_session.rpe`、`day_session.minutes`（每节课自己的整节 RPE 与时长）；只追加。
- `domain/sessionPlan.ts`：`SessionDef` 带可选的 `rpe` / `minutes`（一天的课才有）。
- `domain/load.ts`：新增 `loadOn(loads, date)`（把同一天的多条负荷相加，没有就是 null）与
  `sessionLoads(sessions)`（一天各节各自的负荷，没记完的不算）。`ewma` / `acwrOn` / `loadSeries` / `loadNote` /
  `createLoadIndex` 本来就是按天累加，这里补测试钉住。
- `db/sessions.ts`：`listDaySessions` 连 `rpe`、`minutes` 一起读（改内容不会动它们）。
- `db/load.ts`：
  - `listSessionLoads` 改成**一节课一条**：一天的负荷来源只有一个，优先级为 ① 自排课各节 → ② 训练课整节 →
    ③ 手记的 `daily_load`。同一天的两节课就是两条负荷，下游按天相加。
  - 新增 `saveSessionLoad`：存某节课自己的 RPE 与时长；一旦按节记，那天的整天负荷（`workout` 上的与
    `daily_load` 里的）会被清掉，不会重复计。
  - `saveDailyLoad` / `dailyLoadOf` 不变，只用于没有自排课的日子。
- `app/dailyload.tsx`：那天有自排课时，改成**每节一张**（每节 RPE 0–10 ＋ 时长）＋「这天的负荷 N（k 节相加）」，
  一个「保存这天的负荷」一起存、一个「清除这天的负荷」一起清；没有自排课的日子还是原来那个整天编辑器。
  最近 14 天的列表显示每天合计，多节课的显示「k 节相加」。
- `app/(tabs)/train.tsx`：当天卡片上的负荷用 `loadOn` 求和（原来只取到第一节）。
- `app/workout/[date].tsx`：那天排了多节课时，课后的「整节 RPE 和时长」换成「今天排了 n 节课：整节 RPE 和时长按
  各节记 ›」，跳到「登记每日负荷」，避免整天一个数和各节两个数打架。
- `i18n/en.ts`：新增词条配了英文。
- 测试：`domain/__tests__/load.test.ts` 加 `loadOn` / `sessionLoads` 与「两节课相加后急慢性与 ACWR 和整天一个数
  一样」；`db/__tests__/load.test.ts` 加「每节一条、清一节留一节」「压过整天负荷并把它清掉」「RPE 有、分钟没填
  时整天不算」；`app/__tests__/dailyLoad.test.tsx` 加「两节课各记一次 → 500（2 节相加）」「训练页显示相加后的
  500」；`migrations.test.ts` 版本钉 26 → 27、降级脚本与 `injury.test.ts` 补上新表的 DROP。
- `docs/system-design.md` 数据模型补「每节 RPE 与时长」和来源优先级；`changelog.md` 本条。

## 2027-01-01 · feat(load): 登记每日负荷——任何一天都能记整节 RPE × 时长

之前整节 RPE 和时长只能在「完成训练」后的卡片上填（`workout.session_rpe` / `duration_min`），没在 App 里开始过的
那天（休息日自己练、比赛日、纸上的课）没法记负荷。现在补上：

- `db/migrations.ts` v26：新增 `daily_load`（athlete_id、date、rpe、minutes，一天一格，唯一索引），只追加。
- `db/load.ts`：`listSessionLoads` 改成返回按天的 `{ date, rpe, minutes }`——训练课自己的负荷 ＋ 手记的日子，
  同一天两边都有时以训练课的为准；新增 `dailyLoadOf`（某天现在的 RPE / 分钟，带训练课时长作为提示）与
  `saveDailyLoad`（有训练课的那天写进那节课，让课后卡片和这里一致；没课的日子写 `daily_load`；传空值即清除）。
- `state/load.ts`：两处调用跟着改成按天读。
- `app/dailyload.tsx`（新增，`/dailyload`「登记每日负荷」）：前一天 / 今天 / 后一天切日子；0–10 的 RPE 一次点选，
  时长手填（当天有训练课时按开始到结束预填并提示），当场算出这天的负荷；保存 / 清除；下面列出最近 14 天记下的
  负荷，点一行就能改。
- 入口：`app/load.tsx`（负荷曲线）顶部多了「登记每日负荷」按钮；`app/(tabs)/train.tsx` 当天卡片多了
  「登记这天的负荷 ›」，已记过则显示「这天的负荷 N（RPE × 分钟）· 改 ›」，休息日也能点。
- `app/_layout.tsx`：注册 `dailyload` 路由。
- `i18n/en.ts`：新增词条配了英文。
- 测试：`db/__tests__/load.test.ts` 加「一天一格、可改可清」「各人各自」「有训练课就写进那节课」「两边都有时以
  那节课为准」「时长用课上的时钟作提示」；`app/__tests__/dailyLoad.test.tsx` 加「点 RPE ＋ 填分钟 → 保存 →
  负荷 480」「清除后不留负荷」「按训练页给的日子打开、前一天能往回走」「训练页的入口与已记负荷」；`backup.test.ts`
  的表清单、`migrations.test.ts` 版本钉 25 → 26 同步。
- `README.md` / `README.en.md` 训练一行补上一天多节课与登记每日负荷；`docs/system-design.md` 数据模型补一行。

## 2027-01-01 · feat(train): 一天可以排好几节课，内容可选模版或自己改，还能存成模版

- `db/migrations.ts` v25：新增两张表（只追加）——
  - `day_session`（athlete_id、date、position、name、focus、items）：一天自排的课，有记录的那天就按这些课上，
    没记录就还是计划那一节；`items` 是 JSON，每个动作带环节字母（`group`）。
  - `session_template`（athlete_id、name、focus、items）：我的模版，同名覆盖；跟着备份文件与云同步走。
- `domain/plan.ts`：`Prescription.session?: string` —— 一天的多个课时，动作记着它属于哪一节。
- `domain/sessionPlan.ts`（新增）：`groupLabels`（A1、A2、B1 … 编号，计划的动作没有字母就不编号）、
  `nextGroupLetter`、`joinGroup`、`sessionProblem`、`asDaySession`（模版 → 一天的一节课，补上字母）、
  `daySessions`、`mergedDaySession`、`arrangedPlanned`、`plannedDayFor`（计划那一节 / 自排的课 / 休息日自排）。
- `db/sessions.ts`（新增）：`listDaySessions`、`listDaySessionDates`、`saveDaySession`（插入或按 id 改）、
  `deleteDaySession`、`clearDaySessions`（恢复按计划）、`listSessionTemplates`、`saveSessionTemplate`、
  `deleteSessionTemplate`。
- `state/dbCache.ts`：`cachedDaySessions`、`cachedSessionTemplates`。
- `state/training.ts`：`beginWorkout` 走 `plannedDayFor` —— 有自排的课就按它开始（休息日排了课也能开始），
  准备度 / 伤病的减量照样按合并后的整天上。
- `state/training.ts`、`app/workout/[date].tsx`、`app/workout/items.tsx`、`app/(tabs)/index.tsx`：都按
  `plannedDayFor` 取当天；训练记录页按课分块显示（每节课一条小标题），动作名前面带 A1、A2 编号。
- `components/training.tsx`：`SessionItems` 用 `groupLabels` 编号（原来是 A1、B2、C3，现在 A1、A2、B1），
  多个课时按 `session` 分小标题。
- `app/(tabs)/train.tsx`：选中那天有自排的课时，列出每节课（名字、练什么、动作、编辑 / 存为模版 / 删除），
  下面「＋ 再加一节课」和「恢复按计划」；没有自排课时，计划那一节下面多了「＋ 加一节课（自排这天的训练）」，
  休息日也能「＋ 加一节课」。周条上有自排课的日子算「有训练」。
- `app/session/templates.tsx`（新增，`/session/templates`）：「加一节课」——按计划的这节课、我的模版（可删）、
  自己写一节课；点一下就把内容复制到那天（改它不会动到模版）。那天还是照计划练、又还没排过课时，会先把计划那一节
  复制到那天，再把新的一节加在后面 —— 是「加一节课」，不是替换掉计划的课。
- `app/session/edit.tsx`（新增，`/session/edit`）：一节课的内容——名字、练什么、动作列表（组数、次数、点字母
  换环节、去掉）、动作库加动作（同一天同一动作只排一次，因为组记录按动作 code 记）、保存、存为模版、删除这节课。
  手写的新课（「自己写一节课」）保存时同样先把计划那一节留在前面。
- `app/workout/items.tsx`：手选训练项编号改用 `groupLabels`，起始内容也按当天自排的课。
- `app/_layout.tsx`：注册 `session/templates`、`session/edit` 两个路由。
- `i18n/en.ts`：新增词条配了英文。
- 测试：`domain/__tests__/sessionPlan.test.ts`（编号、校验、模版复制、多节课合并、休息日自排）、
  `db/__tests__/sessions.test.ts`（一天多节、改删互不影响、恢复按计划、格式坏了的格子读成空课、模版同名覆盖、
  各人各自、进备份）、`app/__tests__/daySessions.test.tsx`（训练页列出两节课与 A1/A2/B1、存为模版、删一节课、
  模版选择页加课、编辑页改组数/换环节/加动作并保存）；`backup.test.ts` 的表清单、`migrations.test.ts` 版本钉
  24 → 25 同步。
- `docs/system-design.md` 数据模型补两行。

## 2027-01-01 · feat(profile): 首页显示身高、体重和站立摸高；身高体重进历史曲线

- `db/migrations.ts` v24：`athlete.height_cm REAL`（身高，cm）；只追加。
- `db/repo.ts`：`Athlete.height_cm`，读写都带上这一列。
- `domain/profile.ts`：档案读数加 `height`（身高，120–230 cm，和 `HEIGHT` 指标同一把尺）。
- `domain/metrics.ts`：新增 `HEIGHT`（code `height`，category recovery，cm，neutral）并加进 `METRICS` —— 身高像
  体重一样，在历史页有一行、点开是它自己的趋势页。
- `db/bodyMass.ts`：把「一天一格的体重」抽成通用的 `listBodyMetric` / `recordBodyMetric`，新增
  `listBodyHeight` / `recordBodyHeight`（存的是 `test_session` 的 `height` 指标，和体重互不串）。
- `app/(tabs)/me.tsx`：档案加「身高（cm）」一栏；保存时若身高变了（或还没有任何读数）就记一条当天的身高读数，
  和体重一样。
- `app/(tabs)/index.tsx`：摸高器下面新增 `BodyStats` —— 身高 / 体重 / 站立摸高三个数（没填的显示「—」并提示去
  「我的」补），点一下进「我的」。
- `domain/demoAthlete.ts`：示例运动员补 185 cm 身高和一条身高读数。
- `state/dbCache.ts`：`athleteProfileKey` 带上身高，改身高就刷新缓存。
- `i18n/en.ts`：新增词条配了英文。
- 测试：`profile.test.ts` 加身高读数与越界；`db/__tests__/bodyMass.test.ts` 加身高的“一天一格、与体重互不串、
  各人各自”；`me.test.tsx` 加「填身高 → 保存 → 历史里有一条读数、重复保存不重复记」；`dunkHome.test.tsx` 加
  「没填时提示去「我的」」「首页显示 178 / 80 / 240」「历史页列出身高体重并能打开各自的趋势页」三组；
  `migrations.test.ts` 版本钉 23 → 24 并补 drop 列，`injury.test.ts`、`repo.test.ts` 同步。
- `README.md` / `README.en.md`、`site/index.html` 与 `site/i18n.js`：恢复与历史两行补上身高体重；
  `docs/system-design.md` 的 `athlete` 一行补身高。

## 2027-01-01 · refactor(history): 体测指标进「历史」页，点一行就是它的趋势

按「所有测试指标记录都放在 history 页」的意思改：体测（1RM、测力台、Keiser）不再有自己的曲线页，改成和其它
指标一样列在历史页里，点哪一行就看哪个指标的趋势。历史页的版式没动：最上面还是摸高那张大图（助跑/原地估算
＋目标线），下面还是 strength / reactive / speed 三格。

- `components/bodyTestHistory.tsx`（新增）：一个体测指标的历史页——最新一次的大数字、区间 chips（30/90/180/365
  天 / 全部）、它自己的 `TrendChart`、`第一次 → 最新` 与多了/少了、百分比、最好一次，以及逐次记录表（日期 /
  成绩 / 较上次，新的在上，按越低越好判颜色）。数据来自 `body_test`，不是 `test_result`。
- `app/history/[metric].tsx`：路由按 code 分流——`isBodyTestCode(code)` 时渲染上面那个组件，其余走原来的逻辑，
  所以「点一行看趋势」的跳转和别的指标完全一样。
- `app/(tabs)/history.tsx`：新增「体测」一组（`bodyTestLatest`），每个有记录的体测指标一行，显示最新成绩与记录
  次数，点了进同一个 `/history/[metric]` 页面；只在有体测记录时才不显示「还没有记录」的空状态。
- `domain/bodyTests.ts`：新增 `bodyTestLatest`、`isBodyTestCode`；**预设 code 全部加 `bt_` 前缀**
  （`bt_squat_1rm`、`bt_sj`…）。原先 `squat_1rm`、`sj` 和 `metrics.ts` 里的同名指标撞了，历史页按 code 分流会把
  VBT 的 1RM 页认成体测页（`modules.test.tsx` 抓到的就是这个）。新加的用例守着这件事：预设 code 不许出现在
  `METRICS` 里。
- 删掉 `app/bodytest/curves.tsx` 与它的路由注册；测试页去掉「体测指标曲线」一行；体测数据记录页的按钮改成
  「去「历史」看曲线」。
- `i18n/en.ts`：删掉随曲线页下线的词条，补上历史页与体测组的词条。
- 测试：`dunkHome.test.tsx` 新增「体测 numbers in the history tab」四组（历史页体测组与跳转、指标页的曲线与
  变化、区间筛选与无记录提示、不认识的 code 仍然说找不到）；`bodyTest.test.tsx` 去掉曲线页那部分；
  `tests.test.tsx` 改成断言测试页没有单独的曲线入口；`bodyTests.test.ts` 加 code 命名冲突守卫。

## 2027-01-01 · refactor(tests): 体测曲线改成单指标，测试和训练分成两块（新增「测试」页）

两处调整，都是一句话的要求：

1. **体测曲线只看一个指标**：选中一个指标 + 一个区间，点「绘制曲线」就画它自己的数值曲线（`TrendChart`），
   下面给第一次 → 最新、变化与百分比、最好一次。多指标同图、不同单位按 % 折算的那套（`MultiLineChart`、
   `plotSeries`）整个删掉，不留死代码。
2. **测试和训练分开**：新增「测试」页 `/tests`，收录全部测试类模块——跳跃测试、速度训练、VBT 训练、恢复、
   体测数据记录、体测指标曲线，以及首页原来收在「辅助」里的灵活度、体能耐力；首页只剩「训练」（今日状态 +
   动作负荷）和一行「测试与体测」入口。模块行组件抽到 `components/moduleRows.tsx`（`CategoryRow` / `ExtraRow`），
   首页和测试页共用。

- `app/bodytest/curves.tsx`：改成单选指标（点一个 chip 换指标），点「绘制曲线」才画；图下写区间与记录次数（带
  单位），「变化」卡片给 `第一次 → 最新`、多了/少了多少（按越低越好判颜色）、相对第一次的百分比、最好一次。
- 删掉 `components/MultiLineChart.tsx` 与其测试；`domain/bodyTests.ts` 删掉 `plotSeries` / `PlottedSeries`
  （`bodyTests.test.ts` 对应的用例一并删）。
- `app/tests/index.tsx`（新增）与 `app/_layout.tsx`（标题「测试」）；`app/(tabs)/index.tsx` 的「训练和测试」
  一节拆成「训练」（`DayStateRow` + 动作负荷）和「测试」（一行「测试与体测」→ `/tests`），首页不再直接列
  测试类模块，「辅助」的折叠也搬到测试页。
- `components/moduleRows.tsx`（新增）：`CategoryRow`（按 `CATEGORIES` 出的一行）与 `ExtraRow`（体测记录 /
  体测指标曲线 / 动作负荷这种非分类模块），首页与测试页共用，样式只有一份。
- `i18n/en.ts`：删掉随多指标图一起下线的词条，补上测试页与单指标曲线的词条。
- 测试：`app/__tests__/bodyTest.test.tsx` 的曲线部分按单指标重写（画出的点、第一→最新与百分比、最好一次；
  改选指标不重画、要再点按钮；30 天区间只剩区间内的点；没有记录时的提示）；新增
  `app/__tests__/tests.test.tsx`（测试页列出全部测试类模块和两个体测入口，不含动作负荷）；`dunkHome.test.tsx`
  改成「训练与测试分开」的断言；`dunk.test.tsx` 里首页标题的文本跟着改。

## 2027-01-01 · feat(load): 动作负荷——练过的每个动作，负重 / 次数 / 组数三条曲线

新模块【动作负荷】。数据不用另填：训练页记下的每一组（`set_log` 的 `load_kg`、`reps`、`set_no`）就是它的来源。
屏幕先把**练过的所有动作**总结出来（每个动作练过多少天、多少组、最近一次哪天、最重的一组），点一个动作再选
区间，三条线分别画它在区间里的**负重（当天最重的一组）**、**次数（当天合计）**和**组数（当天）**，下面给
区间合计（几天 / 组 / 次、最重的一组、总容量）。

- `db/load.ts`：新增 `listExerciseSets`——每组的日期（用 `workout.date` 的本地日）、模板、动作、次数、负重。
- `domain/exerciseLoad.ts`（新增）：`ExerciseSetRow` / `ExerciseDay` / `ExerciseUse`，`exerciseName`（先按计划
  模板里的名字，再退回动作库，最后用 code）、`exerciseUses`（按动作汇总：天数、组数、次数、首次、最近、最重，
  按最近一次排、同日按 code，保证两边语言下顺序一致）、`exerciseSeries`（某个动作在区间里每天的最重一组 /
  次数 / 组数，按日期排）、`exerciseTotals`（区间合计，自重组算次数不算容量）、`firstExerciseDate`。
- `state/load.ts` / `state/dbCache.ts`：`loadExerciseSets` 与 `cachedExerciseSets`。
- `app/exerciseLoad.tsx`（新增「动作负荷」）：区间 30 / 90 / 180 / 365 天 / 全部；「练过的动作（N 个）」列表，
  默认选最近练的那个，点一行换动作；三张 `TrendChart`（负重用主线蓝、次数用篮筐橙、组数用绿）；一直是自重的
  动作不出负重图并说明原因；区间里没练过时提示换大一点的区间；最下面是区间合计。没有记过任何一组时给空状态。
- `app/_layout.tsx` 注册；首页模块列表新增「动作负荷」入口（和「体测数据记录」共用一个新的 `ExtraRow`）。
- `i18n/en.ts`：新增词条都配了英文。
- 测试：`domain/__tests__/exerciseLoad.test.ts`（汇总与排序、按模板取名与退回 code、每天的三个数、区间过滤、
  合计与容量（自重不算容量）、最早日期）、`db/__tests__/load.test.ts` 加 `listExerciseSets` 一组、
  `app/__tests__/exerciseLoad.test.tsx`（列表与计数、默认选最近练的动作、三条线的数值和颜色、换成自重动作只
  剩两条线并说明、30 天区间与「全部」、没记过时的空状态）；`dunkHome.test.tsx` 加首页入口一行。
- `README.md` / `README.en.md`：功能表加「动作负荷」一行；`site/index.html` 与 `site/i18n.js`：历史板块写上按
  动作看三条线。

## 2027-01-01 · feat(bodytest): 体测数据记录——按天手录 1RM / 测力台 / Keiser，选指标画多线曲线

新模块【体测数据记录】。指标照 `ref/period training log.pages` 的测试日和
`ref/training/测力台&Keiser测试数据.pdf` 那份报告来：1RM（全蹲、高翻、卧推）、测力台（CMJ 无摆臂 / 有摆臂跳高、
SJ、DJ 30·45·60 的 RSI、触地时间、连续直腿跳 RSI、IMTP 峰值力 / 200 ms 力、EUR、DSI）、Keiser（深蹲、小腿峰值
功率），共 17 个预设；不够用可以自己加指标（名字、单位、越高越好还是越低越好），删掉指标时它的数字一起删。
「画曲线」按选中的区间和指标画多条线，每条线有自己的颜色、虚实和点形状。

- `db/migrations.ts` v23：两张表——`body_test`（运动员、日期、指标、数值，`UNIQUE (athlete_id, date, metric)`）
  和 `body_test_metric`（自定义指标：名字、单位、小数位、越高还是越低越好）；只追加。
- `db/bodyTest.ts`（新增）：`listBodyTestRows`、`saveBodyTestDay`（一格一个值，写是 upsert，空值删掉那一格，
  整天在一个事务里）、`listCustomMetrics` / `addCustomMetric` / `deleteCustomMetric`（连它的数字一起删）。
- `domain/bodyTests.ts`（新增）：17 个预设指标（code / 组 / 名字 / 单位 / 小数位 / 是否越低越好）、`customCode` /
  `customId`、`parseBodyTest`（0–10000，按指标的小数位取整，空 = 清掉）、`customMetricProblem`（名字 12 字内、
  单位 6 字内、同名不许重复，预设名也算占用）、`bodyTestSeries`（区间内按日期排序、没记录的指标不画）、
  `plotSeries`（单位相同画原值，不同则各按区间第一次的 % 画）、`seriesChange`（第一次 → 最后一次、变化与百分比、
  最好一次按越高/越低取）、`bodyTestDays`、`firstBodyTestDate`。
- `state/bodyTest.ts`、`state/dbCache.ts`：`loadBodyTest` / `cachedBodyTest`（行 + 自定义指标一起取）。
- `components/MultiLineChart.tsx`（新增）：多指标曲线，`SERIES_STYLES` 六套「颜色 + 虚实 + 点形状」（圆 / 方 /
  三角 / 菱形），x 轴用真实日期，y 轴是 plotSeries 给的数；读屏文案写清哪几条线、是不是百分比。
- `app/bodytest/index.tsx`（新增「体测数据记录」）：按天翻（前一天 / 后一天 / 回到今天），分组列输入框，保存今天
  的数字（空着就是删掉那一格）；未保存的输入跟着它那天走，换一天不会串；自定义指标增删；下面是最近的记录。
- `app/bodytest/curves.tsx`（新增「体测曲线」）：区间 30 / 90 / 180 / 365 天 / 全部，指标多选（最多 6 个），点
  「绘制曲线」才画（之后改选不重画，要再点一次）；图下是图例（线型 + 次数 + 最新）和每个指标的第一次 → 最新、
  变化与百分比（越低越好的指标按它自己那一边判好坏）。
- `app/_layout.tsx` 注册两个页面；`app/(tabs)/index.tsx` 在首页模块列表加「体测数据记录」入口。
- `i18n/en.ts`：新增词条都配了英文。
- 测试：`domain/__tests__/bodyTests.test.ts`（预设唯一、读数与取整、坏值、重名、区间与排序、同单位/混合单位的
  两种画法、变化与最好一次、按天分组）、`db/__tests__/bodyTest.test.ts`（存/改/清、多天与多运动员互不串、自定义
  指标增删连带数字）、`app/__tests__/bodyTest.test.tsx`（整条流程：录数 → 保存 → 清空 → 坏值拒绝 → 换天不串 →
  加自定义指标 → 重名被拒 → 删除 → 进曲线页；曲线页：两条线样式不同、百分比模式、单位相同时用原值、改选不重画、
  区间内没记录时的说明）、`components/__tests__/MultiLineChart.test.tsx`（六套样式不重复、线/点/读屏文案、
  没量到宽度时不画）；`migrations.test.ts` 版本钉 22 → 23、旧库用例补删两张表，`injury.test.ts` 同样补删，
  `backup.test.ts` 的表清单加上这两张（备份本来就自动带上新表），`dunkHome.test.tsx` 加首页入口一行。
- `README.md` / `README.en.md`：功能表加「体测数据记录」一行；`site/index.html` 与 `site/i18n.js` 加「体测记录」
  板块（原「备份」顺延为 IX）；`docs/system-design.md` 数据模型加这两张表。

## 2027-01-01 · feat(goal): 目标可以自己设——首页摸高器画一条可设置的目标线

最终目标是运动员自己设的目标摸高高度，不再是只有「篮筐 + 过筐余量」算出来的扣篮线。首页那张摸高器（Vertec）
上的线、还差多少、进度条、摸高曲线和「预计哪天过线」，都改成按这条线算；没设目标时还是原来的扣篮线。

- `db/migrations.ts` v22：`athlete.target_touch_cm REAL`（cm，null 表示用扣篮线顶替）；只追加。
- `db/repo.ts`：`Athlete.target_touch_cm`，读写都带上这一列。
- `domain/goalLine.ts`（新增）：`goalLine(targetTouchCm, dunkLine)` → `{ line, source: 'target' | 'dunk', dunk }`；
  目标不在摸高的量程（150–420 cm，和助跑摸高同一把尺）就当没设；目标和扣篮线一样高时只画一条。
- `domain/profile.ts`：档案读数加 `target`（`目标摸高`，同一量程与同一句报错）。
- `components/ReachHero.tsx`（首页那张图）：线按目标画、标签写「目标 330」，两条线不一样时把扣篮线画成更细的
  灰色虚线并标「扣篮线 320」；差多少、进度条、读屏文案都跟着走；点这条线的标签就跳去「我的」改。
- `domain/vanes.ts`：`reachVanes` 多返回一个 `cmY(cm)`，让第二条线也能落在柱子上。
- `domain/goal.ts`：`goalSummary` 多收 `lineSource`，达到时说「已经摸到目标线」；`state/goal.ts` 用目标线做预测。
- `components/TouchChart.tsx` / `app/(tabs)/history.tsx` / `app/history/[metric].tsx`：摸高曲线、图例、文字和
  图表的目标线都按目标线画，没设目标时照旧写扣篮线。
- `app/(tabs)/me.tsx`：扣篮目标一节新增「目标摸高（cm）· 主页那条线」，留空就用扣篮线，下面一行说明当前按哪条线算。
- `i18n/en.ts`：新增词条都配了英文。
- 测试：新增 `domain/__tests__/goalLine.test.ts`；`profile.test.ts` 加目标读数与越界；`ReachHero.test.tsx` 加
  目标线、超过目标、两条线一样高、点标签进「我的」四组；`me.test.tsx` 加「填目标 → 保存 → 清空后回到扣篮线」；
  `dunkHome.test.tsx` 加首页、历史曲线、指标页三处按目标线读；`goal.test.ts` 加目标线措辞；
  `migrations.test.ts` 版本钉从 21 改到 22，`injury.test.ts` 的旧库用例补 drop 新列，`repo.test.ts` 的默认运动员
  多一个 `target_touch_cm: null`。
- `README.md` / `README.en.md`、`site/index.html` 与 `site/i18n.js`：扣篮诊断那一行写上可设目标摸高线；
  `docs/system-design.md` 的数据模型里 `athlete` 一行补目标摸高。

## 2027-01-01 · feat(advice): 训练建议改成一套本地规则库，每条规则带条件、出处和缺数据处理

`domain/advice.ts` 原来是一串 if：数字和话写在一起，加一条建议就得改那段函数，也没写清每个数字从哪本书来。
这一版把它拆成「事实」和「规则」两层：`domain/rules.ts` 是一张规则表，`domain/advice.ts` 只把训练页手上的东西
凑成一张 `RuleFacts` 交进去。规则全是纯函数——不读时钟、不读网络、不写库，所以离线能用，同一份同步数据在
哪台设备上都是同一句话。

- `domain/rules.ts`（新增）：`RuleFacts` 事实快照（今天、准备度、伤病、两条每日负荷、减载周、目标日、今天这堂
  课调完以后的脚触地与跳深、深蹲 ÷ 体重、体重、摸高记录）、`RULES` 19 条规则、`runRules`（warn → info → good，
  同级按表内顺序），每条规则带 `id`、`source`（书里的页码或仓库里已有的阈值）和 `when` / `say`。新增的规则：
  `jump-cap`（今天计划触地 > 140 次）、`plyo-spacing`（昨天刚跳过、今天又要跳）、`strength-base`（今天有跳深但
  深蹲 1RM < 1.5 × 体重）、`heavy-athlete`（体重 > 100 kg 还在练跳跃）、`reach-gain` / `reach-technique`
  （上次摸高的助跑加成，≤ 2.6 cm 提示练助跑节奏）、`reach-down`（最近一次摸高比前 ≥ 3 次的均值低 > 5 %，也算
  疲劳信号）。已有的 12 条（减载周、连续疲劳、准备度三态、CMJ 掉幅、睡眠告警、睡眠没记、负荷高/正常、伤病、
  赛前减量）搬到规则表里，文字和阈值没有改。
- `domain/advice.ts`：只留 `AdviceInput` → `toFacts` → `sessionAdvice`；`AdviceInput` 新增 `today`、`plan`、
  `squatRatio`、`bodyMassKg`、`reach`，`loads` 从「渲染好的文字」换成 `{ key, name, entries }` 的每日负荷，规则
  自己读数字。`AdviceItem` 多了 `id` 和 `source`。
- `domain/plan.ts`：新增 `plannedContacts(session)`，脚触地按 summarizeWorkout 与 jumpLoads 同样的口径数
  （单腿组 ×2），课后和课前的数字能对上。
- `domain/load.ts` / `state/load.ts`：`LoadKey`（`session` / `jump`）提到 domain，`NamedLoad` 带 `key`；规则按
  key 找跳跃负荷，换语言也不会认错。
- `app/(tabs)/train.tsx`：训练页在 `load()` 里多取一次已缓存的诊断（`cachedDiagnosis`）拿深蹲 ÷ 体重，把今天
  这堂课（准备度、伤病调整之后）的脚触地与跳深、体重、这期计划的摸高记录一起交给 `sessionAdvice`。
- `docs/advice-rules.md`（新增）：规则表（id / 什么时候说 / 级别 / 出处）、阈值和它们在哪、数据不够时怎么办、
  加一条规则的步骤、已知缺口（没有训练状态与赛季字段、01 表 19.6 的中/高两列 OCR 坏了、没有每日自感问卷）。
- `i18n/en.ts`：新增 8 条中文词条都配了英文，规则表的出处用英文缩写、不进词典。
- 测试：新增 `domain/__tests__/rules.test.ts`（每条规则一份触发数据、全部未知时只出两条「去记数据」的提示、
  缺数据不出判断、分级排序、同一份数据任何顺序都给出同样的行、跳跃间隔与摸高基线的边界）、
  `scripts/__tests__/rules.test.ts`（文档和 `RULES` 的 id 一一对应）；`domain/__tests__/advice.test.ts` 按新的
  `AdviceInput` 重写，`plan.test.ts` 补 `plannedContacts` 一组。
- `README.md` / `README.en.md`、`site/index.html` 与 `site/i18n.js`、`docs/system-design.md`：训练那一行和产品页
  写明训练建议由本地规则库给出，并指到 `docs/advice-rules.md`。

## 2027-01-01 · feat(workout): 每节课记开始时间，并可录入原地到三步助跑的摸高

新增需求 1：每次训练课要能记录开始时间，还能选择是否可录入跳跃指标，四种可选（原地摸高、一步助跑摸高、
两步助跑摸高、三步助跑摸高），单位 cm。另外把 `ref/爆发力训练设计.pages` 的科普课笔记读进设计里：原地起跳
触地约 500 ms、助跑第一步约 300 ms、第二步约 200 ms（步子越多越吃 SSC）、热身后的弹跳高度本身就是 OTS 的
监控项，所以这四级摸高按「一节课一组同时测」记，而不是当成新的测试日。

- `db/migrations.ts` v21：`workout.start_time`（本地 `HH:mm`；null 表示用 App 自己按下开始的那一刻）和
  `workout.reach`（JSON：`stand` / `step1` / `step2` / `step3`，cm）；只追加，不动旧迁移。
- `domain/dates.ts`：`toClock`、`parseClock`（认 `18:30`、`9:05`、`18.30`、`1830`、全角冒号，认不出来按项目
  约定返回 `{ ok: false, problem }`）、`atClock`（某天某时刻的本地时间）。
- `domain/load.ts`：`clockMinutes(date, clock, finishedAt)`，按运动员填的开始时间算到结束的分钟（1–240 分钟
  才算数），课后卡的「训练时长」优先用它预填，sRPE × 时长不受 App 什么时候打开影响。
- `domain/reach.ts`（新增）：四种摸高的名称、`reachProblem`（150–420 cm，和助跑摸高同一把尺）、
  `reachEntries`、`reachGain`（助跑里最好的一次 − 原地）、`reachNote`（「助跑加成 12.0 cm：最好的一次比原地高」）；
  注释里写明出处。
- `db/training.ts`：`Workout.startTime` / `Workout.reach`、`setWorkoutStartTime`、`setWorkoutReach`；坏掉的
  JSON 当没有记录（课照常打开），格子里不是数字的项丢掉。
- `app/workout/[date].tsx`：标题行显示「{clock} 开始」；课后卡新增「开始时间」（留空或与 App 自己的一致时列里
  仍是 null）和「摸高」区——点「录摸高」才展开四个输入框，失焦即存，离开页面时把还没失焦的也写进库；关掉会清掉
  这节课的记录，先弹确认。
- `i18n/en.ts`：新增的中文词条都配了英文。
- 测试：新增 `domain/__tests__/reach.test.ts`、`app/__tests__/workoutReach.test.tsx`（内存库驱动课后整条流程：
  填开始时间 → 时长跟着变 → 展开摸高 → 失焦保存 → 越界拒绝 → 未失焦也落库 → 重开读回 → 确认后清空）；
  `dates.test.ts`、`load.test.ts`、`db/__tests__/training.test.ts` 各加一组。`migrations.test.ts` 的版本钉从
  20 改到 21（v21 就是这两列），两个模拟旧库的用例补上 drop 新列的语句。

## 2027-01-01 · docs: README 与产品页补上开始时间和摸高

- `README.md` / `README.en.md`：训练那一行补「每节课记开始时间、测了摸高可录原地到三步助跑（cm）、训练时长按
  开始时间预填」。
- `site/index.html` + `site/i18n.js`（中文页面和英文字典一一对应）：训练板块和诊断循环第 5 步「记录」都写上
  开始时间和摸高。

## 2027-01-01 · docs: README、系统设计和产品页同步到睡眠监控与伤病、负荷曲线

上面五条功能改完后，把文档和产品页的说法对齐，中英文都改：

- `README.md` / `README.en.md`：功能表里「恢复」改成「睡眠时长、睡眠分数」；「训练」改成训练块、
  手动选训练项、每周确认减载、训练建议、伤病记录、负荷和睡眠曲线；膝盖评分那套说法删掉。
- `docs/system-design.md`：`Recovery` 一行改成睡眠时长和睡眠分数，并注明旧的 HRV、静息心率、呼吸频率只留历史；
  准备度那一行改成「昨晚的睡眠时长和睡眠分数对比个人基线」，数据模型里的 `recovery_daily` 也只写睡眠时长和睡眠分数。
- `docs/privacy.md`：Apple 健康权限一栏改成「读取睡眠时长和睡眠分数」，不再写静息心率和心率变异性。
- `site/index.html` 与 `site/i18n.js`（中文页面 + 英文词典一一对应）：恢复板块写睡眠时长和睡眠分数（2 项）；
  训练板块写手动选训练项（力量和田径跑跳、字母序、带分组编号）、每周自定减载、练前看训练建议、练后填 RPE 和时长、
  再记一条伤病；历史板块加载荷与睡眠曲线；诊断循环第 4、5 步改成训练建议和伤病记录。

## 2027-01-01 · feat(load): 「生成负荷曲线」按区间画负荷与睡眠

需求 5：点「生成负荷曲线」，生成指定区间内的负荷和睡眠变化曲线，算法参考 ref 与知识总结。

- `domain/load.ts` 新增 `loadSeries(loads, from, to)`：每天一条 `{date, load, acute, chronic, acwr}`，
  急性 = 7 天 EWMA、慢性 = 28 天 EWMA、比值在满 28 天后给出（和 `acwrOn` 同一套算法，测试里逐值比对）；
  平均线始终用全部历史算，所以只画 7 天也能看到真实的负荷比。
- `state/load.ts` 新增 `loadCurves()`：加载负荷序列，并把睡眠时长 / 分数按天补齐（没记的日子留空）。
- 新界面 `app/load.tsx`（标题「负荷曲线」）：区间选 7 / 28 / 90 天，四张图依次是每日负荷、急性与慢性 EWMA、
  负荷比（ACWR，1.5 画虚线；文案仍只说「比习惯的高还是低，不是受伤风险」）、睡眠时长与睡眠分数，
  每张图下面有区间合计/均值；训练页负荷行加「生成负荷曲线 ›」入口。
- 测试：`domain/__tests__/load.test.ts` 加 `loadSeries` 三条用例。

## 2027-01-01 · feat(workout): 训练项可手动选择，按字母序并带分组编号

需求 4：每次训练内容由用户手动选训练项 —— 力量与田径跑跳动作、按字母顺序、组数/次数自己填、不涉及负重就是自重（bw）、要有分组编号。

- 新增动作库 `domain/exercises.ts`：36 个动作（深蹲/硬拉/臀推/分腿蹲/提踵/卧推/推举/划船/引体… + 10–30 m 冲刺、飞跑 30 m、
  A/B-skip、Pogo、踝跳、跨栏跳、跳箱、跳深、跨步跳、单腿连续跳、助跑起跳、助跑摸高等）。按 `code` 排（就是英文名的
  snake_case，所以中英文界面顺序一致、字母序稳定），每个动作自带默认组数/次数，`loaded` 标记要不要填重量，
  没标记的就是自重 bw。
- `Prescription` 增加 `group`（分组编号）；`SessionItems` 显示成 `A1 · 杠铃后蹲` 这样，和纸质训练记录一致。
- 新表列 `workout.items`（迁移 v20）：手选的训练项存 JSON，null 表示仍用计划的课表；
  `workout/[date]` 有 items 就用它，没有就用计划项（换动作的 swaps 仍作用于计划项）。
- 新界面 `app/workout/items.tsx`（标题「今天的训练项」）：左边可改组数/次数、删项，右边是带搜索的动作库（字母序），
  保存时按顺序写回分组字母；训练记录页顶部加「选今天的训练项 ›」入口。
- `templates.exerciseIn` 找不到模板动作时回落动作库，所以手动加进来的动作也会被算进跳跃次数。
- 测试：新增 `domain/__tests__/exercises.test.ts`、`app/__tests__/workoutItems.test.tsx`（选、改、存一整条流程）；
  `LATEST_VERSION` 期望 19 → 20，迁移测试回调脚本补 `workout.items`。

## 2027-01-01 · feat(plan): 减载周由用户每周确认，并新增训练前的「训练建议」

需求 3：每个训练周是否是减载周必须每次由用户给出；每次训练前点「训练建议」，按关键指标给本次课的注意事项。

- `PlanSettings.weekMarks`（迁移 v19 给 `plan` 加 `week_marks`）：每周的答案按**日历周**记（周一为键），
  没答过的周就是「未答」，不再由模板或疲劳自动决定。`weekMark(plan, date)` 读答案，
  `planDay` 对答「是」的周套用减载规格（组数 ×0.6、RPE −1.5、取消最大强度），**不推后后面的计划**。
- `db/training.ts` 新增 `setWeekMark`；训练页去掉自动插入减载周的流程（原来的 `insertDeload` 与 `plan.deloads`
  保留，用于已有数据和旧记录）。
- 训练页新增「这周是减载周吗？」卡（是 / 不照计划），未回答时「开始训练」不可点并说明原因；
  疲劳连击 3 次仍给建议，但改成「把本周设为减载周」按钮，减载与否由用户点。
- 新增 `domain/advice.ts` 的 `sessionAdvice()`：只读准备度、睡眠、7/28 天负荷、伤病、本周是否减载、离目标日天数，
  给出 good/info/warn 三级条目；训练页加「训练建议」按钮（展开/收起）。
- 测试：新增 `domain/__tests__/advice.test.ts`，`plan.test.ts` 加周减载用例，`db/__tests__/modules.test.ts` 加 `setWeekMark`
  用例；`modules.test.tsx` 的减载用例改写成「问一周 → 答否/答是」；`LATEST_VERSION` 期望 18 → 19，
  迁移测试的回滚脚本补上 `injury` 表与 `plan.week_marks` 列。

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
