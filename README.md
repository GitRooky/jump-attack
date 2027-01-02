<div align="center">

<sub><b>中文</b> · <a href="README.en.md">English</a></sub>

<img src="docs/assets/banner.png" alt="Jump Attack · 弹跳训练：测出离扣篮线差多少，找到短板，练回来" width="880">

<p>
<a href="https://gitrooky.github.io/jump-attack/intro/"><img src="https://img.shields.io/badge/产品介绍-中文_%7C_English-D9541E?style=flat-square&labelColor=17130E" alt="产品介绍"></a>
<a href="https://gitrooky.github.io/jump-attack/"><img src="https://img.shields.io/badge/网页版-直接打开-2340C8?style=flat-square&labelColor=17130E" alt="网页版"></a>
<img src="https://img.shields.io/badge/Expo_SDK-58-2340C8?style=flat-square&labelColor=17130E" alt="Expo SDK 58">
<img src="https://img.shields.io/badge/React_Native-0.88-2340C8?style=flat-square&labelColor=17130E" alt="React Native 0.88">
<img src="https://img.shields.io/badge/TypeScript-6.0-2340C8?style=flat-square&labelColor=17130E" alt="TypeScript 6.0">
<img src="https://img.shields.io/badge/数据-本地优先-D9541E?style=flat-square&labelColor=17130E" alt="数据本地优先">
</p>

<table>
<tr>
<td align="center" width="25%"><h3>320 cm</h3>扣篮线<br><sub>篮筐 305 + 过筐 15，可改</sub></td>
<td align="center" width="25%"><h3>4 个主板块</h3>跳跃 · 速度 · VBT · 恢复<br><sub>都在「测试」页，和训练分开</sub></td>
<td align="center" width="25%"><h3>3 种训练块</h3>力量 · 反应 · 转化<br><sub>按诊断排，4 周一块</sub></td>
<td align="center" width="25%"><h3>0 个第三方</h3>不加统计、不做追踪<br><sub>云备份只进你自己的账号</sub></td>
</tr>
</table>

**[为什么做](#为什么做) · [怎么打开](#怎么打开) · [能做什么](#能做什么) · [项目结构](#项目结构) · [开发](#开发)**

</div>

---

<p align="center">
  <img src="docs/assets/showcase.png" width="880" alt="三张手机截图：首页显示离扣篮线还差 12 cm、当前短板是反应块；历史页是摸高曲线和力量、反应、速度三格；训练页是反应块第 2 周的今日训练">
</p>

## 为什么做

练弹跳的人常常不知道自己**缺的是力量还是反应**，计划也不会跟着测试结果变。Jump Attack 把这件事做成一个闭环，每一步都对准一个目标：扣篮。

整个 App 只回答三个问题：**离扣篮线还差多少、差在哪块、今天练什么**。作者现在助跑摸高约 318 cm，目标是 12 月前无对抗扣进第一个篮。取舍也跟着这个目标走：测得准比功能多重要，记录要省事，数据不能丢。

```mermaid
flowchart LR
    T["📏 测试<br/>摸高 · CMJ · 跳深 · VBT"] --> D["🔍 诊断<br/>缺力量 / 反应 / 转化"]
    D --> P["🗓 计划<br/>4 周训练块"]
    P --> W["🏋️ 今日训练<br/>按恢复调整"]
    W --> R["📊 记录<br/>逐组、逐次"]
    R --> T
```

诊断规则一眼能看懂：

| 先看 | 没过线 | 就练 |
|---|---|---|
| 深蹲 1RM ÷ 体重 | < 1.5 | **力量块** |
| 跳深 RSI、触地时间 | RSI < 2.0 或触地 > 250 ms | **反应块** |
| 两项都过线 | | **转化块**（把力量变成跳高） |

最近两次测试结论一致才算数；第 4 周减量并复测，诊断变了就建议换块。

## 怎么打开

四种方式，**使用时都不用 Xcode，也不用 Apple / Google 开发者账号**：

| 方式 | 适合 | 怎么开 |
|---|---|---|
| 🤖 **安卓 APK** | 安卓手机独立使用，无需 Expo Go 或常开电脑 | 手机打开 **[APK 下载链接](https://expo.dev/artifacts/eas/wu10IYV8sd7gTaDn_2e_k9ymnRmiE-RkfEwvrDg4Dj8.apk)**，下载后允许该浏览器安装应用，再安装；[扫码与详细步骤](docs/android-install.md) |
| 🌐 **网页版** | 马上看一眼、给别人演示 | iPhone Safari 打开 **[gitrooky.github.io/jump-attack](https://gitrooky.github.io/jump-attack/)**，「分享 → 添加到主屏幕」后全屏使用。地址加 `?demo=1` 直接看示例运动员（助跑摸高 318 cm），不改自己的数据、不同步到云端 |
| 📱 **Expo Go 云端版** | 自己天天用，不开电脑 | Expo Go 登录自己的 Expo 账号，打开 `exp://u.expo.dev/589a8a7c-8269-46a9-a6f1-a9fa25be2636?channel-name=main` |
| 💻 **电脑启动** | 改代码、看最新分支 | 见下面的折叠块 |

网页版和 Expo Go 云端版在代码合并进 `main` 后由 GitHub Actions 自动更新；当前 APK 使用 `preview` 渠道，不会随 `main` 自动更新。APK 为 1.0.0，约 143 MB；Expo 标注构建保留至 **2026-12-15**，链接失效时需要重新提供安装包。

**第一次用**：在「我的」填写身高、体重、站立摸高和扣篮目标并保存（首页那一行会显示这三个数）→ 在首页进入相应测试，手填结果或导入视频 → 查看扣篮诊断，选择训练计划并记录今日训练。

各入口的数据独立保存。已有 Expo Go 或网页版记录时，在「我的 → 数据备份与同步」用同一邮箱恢复，或先导出备份文件，再到 APK 中恢复。恢复会替换当前记录，录像文件需另行保存；[迁移与更新说明](docs/android-install.md)。

<details>
<summary><b>💻 用电脑启动（Expo Go 扫码）</b></summary>

<br>

1. iPhone 从 App Store 装 **Expo Go**，电脑装 [Node.js](https://nodejs.org) LTS。
2. 下载 [main.zip](https://github.com/GitRooky/jump-attack/archive/refs/heads/main.zip) 并解压（重新下载前先删掉旧的 `jump-attack-main` 文件夹）。
3. 终端进入 `jump-attack-main/mobile`，运行 `npm install`，再运行 `npm start`。
4. 手机和电脑连同一个 Wi-Fi，用相机扫终端里的二维码。

</details>

<details>
<summary><b>打不开？</b></summary>

<br>

- 校园网（如 eduroam）会隔离设备：改用手机热点，或运行 `npx expo start --go --tunnel`。
- 网页版在微信、QQ 内置浏览器里打不开，请用 Safari。网页版只能从相册导入视频，逐帧定位不如 App 精确。
- Expo Go 提示 SDK 版本不匹配：以手机上的提示为准，项目要一起升级。
- 云端版只能打开自己账号（或所在组织）的项目。

</details>

## 不架服务器的同步：iCloud 云盘

不想跑服务器也能在几台设备间传数据：备份文件放在本项目的 `backups/` 文件夹里。这个仓库在 iCloud 云盘内，所以手机、iPad 的「文件」App 里能看到同一个文件夹，文件在设备之间自己同步；App 只负责「导出一份、恢复一次」。

- **改完就导一次**：「我的 → 数据备份与同步 → 导出备份文件」，在分享面板里选「存储到文件」，存进 `backups/`。文件名带日期和时间（`jump-attack-backup-2027-01-01-1830.json`），按名字排序就是按时间排序，一眼看得出哪份最新；卡片上还会写「上次导出或恢复：3 分钟前」。
- **换设备先恢复**：「从备份文件恢复」，选 `backups/` 里最新那份。确认框会给出备份的导出时间（到分钟）和两边各有多少数据，确认之后才替换。
- **这条路是手动的**：恢复是整库替换、没有合并，录像文件不在备份里；iPhone / iPad 上要点两下（分享面板 + 文件选择器，iOS 会记住上次那个文件夹）。真正的「改完自动同步」要用 iCloud 接口，需要 Apple 开发者账号和自定义构建，Expo Go 和网页版都用不了。以后想自动，把 `server/` 接上即可（见[开发](#开发)），`backups/` 这套备份照样能用。
- **Mac 上的网页版**：浏览器默认把导出的文件存到「下载」，得自己挪进 `backups/`（或在 Safari 里把下载位置设成「每次询问」，直接选这个文件夹）；恢复时在文件选择框里选 `backups/` 里的文件。
- **教练看运动员数据也不用服务器**：「我的 → 测试对象」里用「发送运动员数据」，隔空投送或存进 iCloud 云盘发给对方，对方用「导入运动员」。

`backups/` 里的文件含真实数据，已在 `.gitignore` 里忽略，不会进 git。iCloud 偶尔会留下冲突副本（`xxx 2.ts` 这种同名多一份的文件），不属于项目，可以直接删。

## 能做什么

| 板块 | 测什么 | 怎么测 |
|---|---|---|
| 🏀 **扣篮诊断** | 离扣篮线还差几厘米、当前短板、预计哪天过线、真实扣篮尝试 | 首页最上面，汇总下面所有测试；在「我的」设目标日，计划按它倒推减量；再设一个**目标摸高**，首页摸高器、摸高曲线和过线预测就都按这条线算（留空用扣篮线，两条不一样时摸高器上同时画出扣篮线）；去篮下试扣，每次点一下扣进、碰框或没够到 |
| ⬆️ **跳跃测试** | CMJ、SJ、单腿 CMJ、助跑摸高、跳深最佳箱高、10/5 连跳、力-速度曲线 | 测试日向导按 CMJ → 跳深 → 助跑摸高走一遍，相册一次多选视频；框出片段、点一下运动员，自动认出每一跳，算跳高、触地、RSI、RSR、DRI 和稳定性，带误差；不合规的自动剔除并给拍摄建议；回放并导出带数据的竖屏视频；也能手填，手填时能选是哪天测的（补记前几天的成绩） |
| ⏱ **速度** | 10 / 30 / 50 / 100 m 冲刺 | 慢动作逐帧，或光电门、秒表手填（分开比较） |
| 🏋️ **VBT** | 深蹲、高翻、高拉、深蹲跳的杠铃速度 | 手填测速设备读数、选测速截图 AI 识读，或录像算行程；估算深蹲 1RM |
| 📋 **体测数据记录** | 只有跳跃测试 / VBT 里没有指标的数字：1RM（高翻、卧推）、测力台（连续直腿跳 RSI、IMTP 峰值力 / 200 ms、DSI）、Keiser（深蹲、小腿峰值功率）；CMJ、SJ、跳深 RSI / 触地 / 跳高、EUR、深蹲 1RM 只记一次，就在跳跃测试 / VBT 的指标里 | 按天手录这些数字（日期能一天一天翻，也能直接填年 / 月 / 日；也可以自己加指标：名字、单位、越高还是越低越好），在「测试」页里，和训练分开；**「测试」页的「体测」把体测表每一项都列成一行**（预设 8 条 + 自己加的，没记过的写「还没有记录，点进去记一次」），点一行就是它自己的曲线，同一页上「＋ 记一次」填日期和数值（和按天手录写的是同一张 `body_test` 表），这些行最后一条「加一个项目」用来补体测表里没有的指标；**「历史」页的「体测」**同样每个有记录的指标一行，点开就是它自己的趋势（区间、第一次 → 最新、多了/少了、百分比、最好一次、逐次记录） |
| 🏋 **动作负荷** | 练过的每个动作：负重（当天最重的一组）、次数、组数、高度 / 距离（当天最高 / 最远，cm） | 从每节课记下的组里读，不用另外填；列出练过的所有动作（几天、多少组、最近一次、最重的一组；记过高度的还写「高度 312 cm」），选一个和区间，三条线分别画负重、次数、组数的变化，跳高 / 跳远的动作再加高度、距离两条线（都按 cm 画），下面给区间合计（几天 / 组 / 次、最重、总容量、最高 / 最远） |
| 💚 **恢复** | 睡眠时长、睡眠分数（身高、体重也在这一组：在「我的」里填，换值时留一次读数） | 手填、选健康/手表截图 AI 识读，或用「快捷指令」从苹果健康导入 |
| 🗓 **训练** | 训练块、今日训练、一天多节自排课、手动选训练项、训练报告、伤病记录、每日负荷、负荷曲线 | 手动挑今天的训练项（力量和田径跑跳，字母序，带分组编号）；**每个训练项都写负荷**（当天记下的最重一组；还没记过就读这个动作自己写的起始重量，都没有才是「自重」；计时组按秒读），和「动作负荷」同一个来源；跳高 / 跳远的项目可点「高度」或「距离」（默认「不涉及」），每组填 cm 或英寸（英寸按 2.54 折成 cm 存），项目行上写出当天最高的那次（「高度 312 cm」）；**训练项可以自己加**：动作库（35 个）里没有的动作，在「选今天的训练项 ›」或自排课里写个名字加进来（名字就是它的代号，和手写日志导入一样），加的时候就能选「自重 / 负重」并写一个起始 kg、选「高度 / 距离」并写数值（cm 或英寸），记到组里时预填好；每个项目都能切「自重 / 负重」（力量动作本来就带杠铃），**负重亮着的那一行就有个 kg 框**，随时能改起始重量，切到负重后每组填 kg，重量和动作库里的动作一样进「动作负荷」；训练页每组的 kg 框按「这次课的上一组 → 这一项自己写的起始重量 → VBT 建议 → 上次的重量（按当天状态调过）」预填——框里给的、项目行上写的（当天记下的最重一组，没记过就是自己写的起始重量）是同一个数，直接打勾记下的也是它；冲刺只有一个「冲刺」项目，距离（10 / 20 / 30 m…）在同一行填，项目行写「4 × 20 m」；**「组数 × 次数」里的次数能换单位**：默认「次」（无量纲，就是几次），点一下变「秒」——平板支撑这种就是「3 × 30 秒」，训练页每组的次数框也跟着写「秒」，切回「次」就是普通的次数；**每个动作都能写「笔记」**：点动作下面那行「笔记」，写下自己的注意事项（比如「起跳时手臂摆到最高」），点旁边的「保存」就存下——笔记跟着动作走、不跟某一天，训练页、自排课和「选今天的训练项」读的都是这一行，清空再保存就删掉；**一天可以排好几节课**：从计划的课、我的模版或空白写起，动作按环节编号 A1、A2、B1（点字母展开 A–H 选环节；每行左端有「≡」手柄，按住上下拖就能调整顺序），可改可删，一节内容能存成模版；每周自己说这周是不是减载周；练前测 3 次 CMJ 取均值，「训练建议」由一套本地规则库给出（睡眠优先，然后是负荷、伤病、跳深门槛、摸高基线，22 条规则每条都带出处和触发条件，见 [docs/advice-rules.md](docs/advice-rules.md)）；睡不到 5 小时或睡眠分数低于 50、或最近 3 晚有 2 晚没睡够，都会单独把今天判成疲劳日并自动减量；每节课记开始时间，测了摸高（原地、一步、两步、三步助跑，单位 cm）可点「录摸高」填，训练中和练完都能填，当天的卡片上写出来；昨晚睡眠（小时 + 睡眠分数）也能直接在训练页填；整节 RPE × 时长就是这天的负荷——点「完成训练」会**弹出来问一次**（0–10 的 RPE + 分钟，可「先不填」），一天好几节课时每节各记一次、按节相加，自排课 / 我的模版的编辑器里也能随时改；练完在课里点，或任何一天（含休息日、比赛日）在「登记每日负荷」里补，再按区间生成负荷与睡眠曲线；每次课记伤病（部位、疼痛 0–10、对训练的影响），红灯自动减跳；漏练的课能在休息日补 |
| 📈 **历史** | 摸高曲线为主，按助跑长度的摸高（原地 / 一步 / 两步 / 三步助跑）、其他指标（含身高、体重、体测）的趋势和逐次记录 | 超过「最小有意义变化」才算真进步；直接在历史里补记一条（自己选日期）、改某次的成绩或日期、删掉某次或整条记录 |
| ☁️ **备份** | 整库备份到自己的云端账号，或存成一份备份文件 | 邮箱登录后自动同步；也能导出备份文件存到 iCloud 云盘，在另一台设备恢复；恢复之后在「我的」点**保存全部**，就把当前数据写回刚才那份文件（网页版直接覆盖，手机在分享面板里选同一个文件替换）（见[不架服务器的同步](#不架服务器的同步icloud-云盘)） |

「测试」页底部「辅助」里还有两个对弹跳本身贡献小的板块：🧘 **灵活度**（踝、髋、腘绳肌、胸椎、肩，手机当量角器）和 🔁 **体能耐力**（Yo-Yo IR1、Cooper、RSA 6×(20+20 m)，App 报音）。

## 项目结构

```
jump-attack/
├── mobile/                 App（Expo + React Native），命令都在这里跑
│   ├── src/
│   │   ├── app/            页面（expo-router）：首页、训练、历史、我的，以及各测试板块
│   │   ├── domain/         纯计算：跳高、RSI、力-速度、1RM、诊断、训练块、准备度、训练建议规则库
│   │   ├── db/             SQLite 读写和迁移（只追加，不改已有的）
│   │   ├── sync/           云端备份与同步（连自己的后端，见 server/）
│   │   ├── components/     摸高器、图表、诊断卡、录像标帧等组件
│   │   └── state/ theme/   全局状态和「纸面球场」配色
│   └── scripts/            网页版打包
├── server/                 自己的后端：账号、教练/运动员队伍、整库备份（Node 22，零依赖）
├── backups/                备份文件放这里（在 iCloud 云盘内，不进 git），见「不架服务器的同步」
├── tools/                  离线工具：精度基线、姿态 / VBT / 跳高验证、Pages 训练日志 → 备份，各有 README
├── site/                   产品介绍页（纯 HTML，发布到网页版的 /intro/）
├── .github/workflows/      合并进 main 后自动发布网页版和云端版
├── design/                 UI 设计稿源文件和图标
└── docs/                   系统方案、训练建议规则库、隐私说明、README 图片
```

```mermaid
flowchart LR
    app["src/app<br/>页面，只做组合"] --> domain["src/domain<br/>纯计算，可单测"]
    app --> db["src/db<br/>SQL 和迁移"]
    db --> sqlite[("本机 SQLite")]
    sqlite -. 登录后同步 .-> cloud[("自己的后端<br/>server/")]
```

## 开发

```sh
cd mobile
npm install
npm start                                     # Expo Go 扫码
npm run build:web                             # 网页版导出到 dist/
npm test && npm run typecheck && npm run lint  # 提交前全部要过
```

自己的后端（账号、教练/运动员队伍、云端备份）不需要安装依赖，有 Node 22 就能跑：

```sh
cd server
npm start                                     # http://0.0.0.0:8787，库在 server/data/jumpattack.db
bash scripts/smoke.sh                         # 另开一个窗口：把注册、登录、队伍、上传、权限全走一遍
npm test                                      # node:test，真实端口 + 内存库
```

App 连到它只要在启动时给地址：`cd mobile && EXPO_PUBLIC_API_URL=http://<电脑的局域网 IP>:8787 npm start`；不给就只用备份文件，和以前一样。

先在 `mobile` 里跑过 `npm run build:web` 的话，服务器会把这个网页版一起托管（`WEB_ROOT`，默认 `mobile/dist`），于是**一个地址就是整个平台**：`http://<这台电脑>:8787/` 打开就是 App，`/api/v1/` 是接口。iPhone、iPad、MacBook 都开这个地址、登同一个账号，看到的就是同一份数据；要做到「随时、不限地点」，把这个地址放到 HTTPS 上（隧道或小服务器），网页版在手机上要 HTTPS 才能用本地数据库。

也可以让 **GitHub Pages 当网页前端、自己的服务器当后端**：Pages 只发静态文件，跑不了这个服务（Node 才读写得了 `data/jumpattack.db`），但构建时会读仓库变量 `JUMP_ATTACK_API_URL` 把服务器地址写进网页，所以在 GitHub 仓库的 Settings → Secrets and variables → Actions → Variables 里设成你的 `https://…` 地址推一次 `main`，线上那个网页版就跨设备可用、统一登录同一个账号。详见 [server/README.md](server/README.md#one-address-for-every-device)。

分层、测试和 Git 工作流（Conventional Commits、功能分支、普通合并）见 [CLAUDE.md](CLAUDE.md)，Expo 相关规则见 [mobile/AGENTS.md](mobile/AGENTS.md)，更多运行细节见 [mobile/README.md](mobile/README.md)。

## 文档

- [产品介绍页](https://gitrooky.github.io/jump-attack/intro/)：中英双语，源码在 [site/](site/)
- [系统方案](docs/system-design.md)：闭环设计、数据模型、开源选型
- [训练日志导入](tools/period-log/README.md)：把 Apple Pages 里的训练记录转成 App 能恢复的备份文件
- [UI 设计稿](https://claude.ai/artifact/TdA5bEMuYhctBQhrrQeKv9)：源文件在 [design/](design/)
- [隐私说明](docs/privacy.md)

<div align="center">
<br>
<sub>计划借鉴 <a href="https://github.com/astashov/liftosaur">Liftosaur</a> · 力-速度曲线按 Samozino 简易法 · 跳高按腾空时间 h = g·t²/8</sub>
</div>
