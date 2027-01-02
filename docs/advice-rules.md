# 训练建议规则库

训练页那张「训练建议」卡片不是模型生成的话，也不是服务器算的：它是一张规则表跑出来的。每条规则 = 一个
条件 + 一句话 + 一个出处，引擎在设备上跑，见 `mobile/src/domain/rules.ts`。

## 为什么是规则表

- **离线**：手机上不联网也要给建议，所以没有模型、没有接口，只有本地确定的计算。
- **多设备**：同一份数据同步到几台设备上必须给出同一句话。规则是纯函数（`runRules(facts)`），只吃一张
  `RuleFacts` 数据快照，不读时钟（`today` 由界面传进来）、不读网络、不写数据库；结果不落库，每次由数据算
  出来，所以两台设备的数据一样，建议就一样。
- **能查**：每句话都挂着出处（书里的页码或仓库里已有的阈值），改一条规则就要改它的出处，测试盯着这件事。
- **缺数据不乱说**：还没同步过来的设备只知道一部分数据，每条规则自己判断够不够，不够就不说话。

`domain/advice.ts` 只干一件事：把训练页手上的东西（准备度、伤病、两条每日负荷、减载周标记、目标日、今天
这堂课调完以后的脚触地与跳深、深蹲 ÷ 体重、这期计划的摸高记录、训练水平）凑成 `RuleFacts`，交给规则库。判断都不在那里。

## 规则表

级别：`warn` 要改今天的安排，`info` 说明情况，`good` 是一切正常那一句。输出按 warn → info → good 排，
同级按表内顺序 —— 睡眠排在最前，因为它是决定这一天的那一项。

| id | 什么时候说 | 级别 | 出处 |
|---|---|---|---|
| `sleep-very-short` | 昨晚不到 5 小时，或睡眠分数低于 50（单独就够减量） | warn | 03 p.78（多数运动员需要约 10 小时睡眠）；Mah 2011（连续 5–7 周多睡，冲刺与反应都变好）；`domain/recovery.ts` `VERY_SHORT_SLEEP_H` |
| `sleep-debt` | 最近 3 晚里有 ≥ 2 晚没睡够（< 6 小时或分数 < 60），哪怕昨晚睡得不错 | warn | Mah 2011（睡眠债会累积，一晚长睡还不回来）；`domain/recovery.ts` `SLEEP_DEBT_NIGHTS` |
| `sleep-warnings` | 昨晚睡眠时长或睡眠分数低于线或个人范围；两条都低算 warn（已被上面两条说过的就不再重复） | info / warn | 03 p.78（多数运动员需要约 10 小时睡眠）；`domain/recovery.ts` 的 7 天基线 |
| `sleep-missing` | 昨晚睡眠还没记 | info | `domain/recovery.ts`（一天就读这两项） |
| `sleep-enough` | 昨晚睡眠在你自己近 7 天的范围里 | good | 03 p.78；`domain/recovery.ts` 的 7 天基线 |
| `deload-week` | 本周被标成减载周 | info | 01 表 21.1；`ref/text/07` §4（每个中周期都要有 deload 周） |
| `fatigue-streak` | 连续 ≥ 3 次测量都有疲劳信号，且本周还不是减载周 | warn | 01 p.1680；`ref/text/07` §4 |
| `fatigued` | 今天的准备度是疲劳（CMJ 掉 > 5 % 或睡眠差） | warn | 01 p.1708 图 24.15（自感恢复最灵敏，几天内就有变化） |
| `ready` | 准备度正常 | good | `domain/readiness.ts`（CMJ 在近 7 次 ±5 % 内、睡眠在本人的范围里） |
| `readiness-unknown` | CMJ 基线不足 3 天 | info | `domain/assess.ts` `cmjReadiness` |
| `cmj-drop` | 今天 CMJ 低于近期均值；掉过 5 % 变 warn | info / warn | 01 p.1708（跳跃高度本身是钝指标，要和别的一起看）；`FATIGUE_DROP` |
| `load-high` | 某条负荷的急:慢比 > 1.5 | warn | `domain/load.ts`（EWMA 7 / 28 天）；Impellizzeri 2020（这个比值不是受伤风险） |
| `load-usual` | 负荷比在 ±10 % 内，或还没记满 28 天 | info | `domain/load.ts` |
| `load-monotony` | 最近 7 天（到昨天）整节课负荷的单调性 > 2（日均 ÷ 标准差） | info | Foster 1998（session RPE 的周单调性与 strain）；`domain/load.ts` `MONOTONY_HIGH` |
| `injury` | 最近 7 天有不是绿的伤病记录；red、stop 算 warn | info / warn | Silbernagel 2007（疼痛监控模型）；Clarsen 2013（OSTRC 四级） |
| `taper` | 离目标日 1–10 天 | info | Bosquet 2007（8–14 天、量减 41–60 %）；`domain/goal.ts` `TAPER_DAYS` |
| `jump-cap` | 今天这堂课调完后的脚触地数 > 你这个水平的每节上限（初级 100 / 中级 120 / 高级 140）；下肢有伤（不是绿）时按低一档看 | warn | 01 表 19.6（p.1279）；`domain/injury.ts` `JUMP_GUIDE` / `jumpLevelFor`；`athlete.jump_level` |
| `plyo-spacing` | 今天有跳跃，且昨天刚跳过 | warn | 01 p.1279（课后跳跃表现可低 72 小时）；03 p.178、p.273（高强度日之间 48 小时） |
| `strength-base` | 今天有跳深，而深蹲 1RM < 1.5 × 体重 | warn | `ref/text/07` §2（脑图：深蹲 1RM ≥ 1.5 × 体重）；Suchomel 2016 |
| `heavy-athlete` | 今天有跳跃，且体重 > 100 kg | info | `ref/text/07` §2（体重超过 100 kg 要谨慎设计） |
| `reach-gain` | 14 天内有一条摸高记录，原地和助跑都测了 | info | `domain/reach.ts`（一节课四种一起测）；Hank 2012（助跑加成 5.7 ± 3.1 cm） |
| `reach-technique` | 同上，且助跑加成 ≤ 2.6 cm（或助跑不比原地高） | info | Hank 2012；`THRESHOLDS.approachGainCm`（2.6 / 5.7） |
| `reach-down` | 最近一次摸高的最高一次，比再往前 ≥ 3 次的均值低 > 5 % | warn | `ref/text/07` §6（热身后的弹跳高度是 OTS 监控项之一）；`FATIGUE_DROP` |

出处简称：01 = `ref/text/01-essentials-strength-training`（Essentials of Strength Training and Conditioning 第 5 版），
03 = `ref/text/03-periodization-training-for-sports`（Bompa & Buzzichelli），`ref/text/07` =
`ref/text/07-baofali-plan-design/notes.zh.md`（《爆发力计划设计》长图笔记）。按页检索用
`ref/text/find.sh` 和 `ref/text/pp.sh`。

## 阈值和它们的位置

规则不另立数字，用的都是仓库里已经在用的那些：

| 数字 | 值 | 在哪 |
|---|---|---|
| 睡得太少（单独就减量） | < 5 小时 | `domain/recovery.ts` `VERY_SHORT_SLEEP_H` |
| 睡眠分数很低（单独就减量） | < 50 | `domain/recovery.ts` `VERY_LOW_SLEEP_SCORE` |
| 睡眠不够（一条警告） | < 6 小时，或分数 < 60 | `domain/recovery.ts` `SHORT_SLEEP_H` / `LOW_SLEEP_SCORE` |
| 睡眠债 | 最近 3 晚里 ≥ 2 晚没睡够 | `domain/recovery.ts` `SLEEP_DEBT_LOOKBACK` / `SLEEP_DEBT_NIGHTS` |
| 睡眠基线 | 前 7 天，至少 3 天 | `domain/recovery.ts` `BASELINE_DAYS` / `MIN_BASELINE_DAYS` |
| CMJ 疲劳线 | 5 % | `domain/assess.ts` `FATIGUE_DROP` |
| 连续疲劳信号 → 建议减载 | 3 次 | `domain/readiness.ts` `DELOAD_STREAK` |
| 负荷比高 | > 1.5 | `domain/load.ts` `ACWR_HIGH` |
| 负荷比要看 | 28 天 | `domain/load.ts` `MIN_LOAD_DAYS` |
| 单调性高 | > 2（7 天日均 ÷ 标准差） | `domain/load.ts` `MONOTONY_HIGH`（Foster 1998） |
| 每节触地上限 | 按训练水平：初级 100 / 中级 120 / 高级 140（`athlete.jump_level`，没选按中级） | `domain/injury.ts` `JUMP_GUIDE` / `jumpCap` |
| 跳深力量门槛 | 深蹲 1RM ≥ 1.5 × 体重 | `domain/dunk.ts` `THRESHOLDS.squatRatio` |
| 助跑加成 | 2.6 / 5.7 cm | `domain/dunk.ts` `THRESHOLDS.approachGainCm` |
| 赛前减量 | 10 天 | `domain/goal.ts` `TAPER_DAYS` |
| 大体重 | 100 kg | `domain/rules.ts` `HEAVY_KG`（来自 `ref/text/07` §2） |
| 摸高记录的记忆 | 14 天 | `domain/rules.ts` `REACH_MEMORY_DAYS` |

体重读的是「我的」里填的体重（`athlete.body_mass_kg`），不是称重记录；深蹲 ÷ 体重读的是诊断里那一项
（`squat_ratio`），和扣篮诊断用的同一个数。

## 数据不够的时候

每条规则自己判断，不够就不说话。需要历史的条件写在这里，免得以后有人把「没说话」当成「没问题」：

- CMJ 基线要 3 天（`domain/assess.ts`）——不到就出 `readiness-unknown`，请运动员练前测一次；
- 睡眠基线也要 3 天（`domain/recovery.ts` `MIN_BASELINE_DAYS`）——不到就只按 6 / 5 小时与 60 / 50 分这些硬线判，
  不和个人范围比；
- 负荷比要 28 天（`domain/load.ts`）——不到就只给最近 7 天和前 7 天的比较；
- 摸高基线要再往前 3 次（`domain/rules.ts` `reachDrop`）——不到就不出 `reach-down`；
- 摸高记录 14 天后就不再当成今天的建议（`REACH_MEMORY_DAYS`）——它是当天状态的读数，不是能力档案；
  训练页只拿到当前计划里的课，所以跨计划的摸高记录不进基线（助跑摸高测试的曲线在 `history`，那是另一条线）；
- 深蹲 ÷ 体重来自诊断（`DunkDiagnosis.metrics` 里 `squat_ratio` 那一项），缺 1RM 或体重就没有这个事实，
  `strength-base` 直接跳过。

`domain/__tests__/rules.test.ts` 里有一条「还没同步的设备」用例：全部未知时只给出两条「去记数据」的提示，
不出任何基于数字的判断。

## 加一条规则

1. `domain/rules.ts`：在 `RuleId` 加 id，在 `RULES` 加一条（`id` / `source` / `level` / `when` / `say`），
   `when` 自己挡住缺数据的情况。
2. 这张表加一行 —— `scripts/__tests__/rules.test.ts` 会比对文档和 `RULES` 的 id，多一条少一条都红。
3. `domain/__tests__/rules.test.ts` 的 `TRIGGERS` 加一份能触发它的数据（用例会检查级别和文字非空）。
4. 新的中文写进 `i18n/en.ts`（`dictionaries.test.ts` 会检查有没有漏）。
5. 如果用的是新数字，先想想仓库里是不是已经有同一个阈值。

## 已知缺口

- **没有赛季表**：`profile.ts` 里只有体重、摸高、腿长、下蹲高、筐高、过筐余量，01 的赛季表没地方落。
  训练水平（初级 / 中级 / 高级）落在 `athlete.jump_level`，在「负荷曲线 → 跳跃触地」里选，没选按中级读。
- **接触次数上限表不全**：01 表 19.6 的中等、高强度两列在 OCR 里坏了（原文印成 `Nr to 40`、`20 to 100`），
  要用得先翻 p.1279 的 PDF。
- **没有每日自感问卷**：01 p.1708 说自感恢复是最灵敏的过训练指标（几天内就有变化），App 现在只有睡眠和
  CMJ，缺这一项。
- **单次课的 RPE 没有离群判断**：RPE 只进 sRPE 负荷，没做「这堂课 RPE 比你平时高很多」这类规则。
