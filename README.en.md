<div align="center">

<sub><a href="README.md">中文</a> · <b>English</b></sub>

<img src="docs/assets/banner.en.png" alt="Jump Attack · Vertical jump training: find the gap to the dunk line, fix the weakness, dunk" width="880">

<p>
<a href="https://gitrooky.github.io/jump-attack/intro/"><img src="https://img.shields.io/badge/Product_page-English_%7C_中文-D9541E?style=flat-square&labelColor=17130E" alt="Product page"></a>
<a href="https://gitrooky.github.io/jump-attack/"><img src="https://img.shields.io/badge/Web_app-Open_now-2340C8?style=flat-square&labelColor=17130E" alt="Web app"></a>
<img src="https://img.shields.io/badge/Expo_SDK-58-2340C8?style=flat-square&labelColor=17130E" alt="Expo SDK 58">
<img src="https://img.shields.io/badge/React_Native-0.88-2340C8?style=flat-square&labelColor=17130E" alt="React Native 0.88">
<img src="https://img.shields.io/badge/TypeScript-6.0-2340C8?style=flat-square&labelColor=17130E" alt="TypeScript 6.0">
<img src="https://img.shields.io/badge/Data-Local_first-D9541E?style=flat-square&labelColor=17130E" alt="Local-first data">
</p>

<table>
<tr>
<td align="center" width="25%"><h3>320 cm</h3>Dunk line<br><sub>Rim 305 + 15 above it, adjustable</sub></td>
<td align="center" width="25%"><h3>4 core sections</h3>Jump · Speed · VBT · Recovery<br><sub>all on the Tests page, apart from training</sub></td>
<td align="center" width="25%"><h3>3 block types</h3>Strength · Reactive · Transfer<br><sub>Chosen by diagnosis, 4 weeks each</sub></td>
<td align="center" width="25%"><h3>0 third parties</h3>No analytics, no tracking<br><sub>Cloud backup goes to your own account only</sub></td>
</tr>
</table>

**[Why](#why) · [Getting started](#getting-started) · [Features](#features) · [Project structure](#project-structure) · [Development](#development)**

</div>

---

<p align="center">
  <img src="docs/assets/showcase.en.png" width="880" alt="Three phone screenshots: the home screen shows 12.8 cm below the dunk line with reactivity as the current weakness; the history screen shows the reach curve and tiles for strength, reactivity and speed; the training screen shows today’s session in week 2 of the reactive block">
</p>

<p align="center"><sub>Screens show a demo athlete. The app follows the phone’s language (Chinese or English); change it under Me → Language.</sub></p>

## Why

People who train their vertical often don’t know **whether they lack strength or reactivity**, and their plan doesn’t change when test results do. Jump Attack turns this into one loop, with every step aimed at a single goal: the dunk.

The app answers three questions: **how far am I from the dunk line, what is holding me back, and what do I train today**. The author’s running reach is about 318 cm today, and the goal is a clean dunk with no defender before December. Every trade-off follows that goal: accuracy over feature count, logging must be effortless, and data must never be lost.

```mermaid
flowchart LR
    T["📏 Test<br/>Reach · CMJ · Drop jump · VBT"] --> D["🔍 Diagnose<br/>Strength / Reactive / Transfer"]
    D --> P["🗓 Plan<br/>4-week block"]
    P --> W["🏋️ Today’s session<br/>Adjusted for recovery"]
    W --> R["📊 Log<br/>Every set, every rep"]
    R --> T
```

The diagnosis rules fit in one table:

| Check | Below target | Train |
|---|---|---|
| Squat 1RM ÷ body weight | < 1.5 | **Strength block** |
| Drop jump RSI, contact time | RSI < 2.0 or contact > 250 ms | **Reactive block** |
| Both on target | | **Transfer block** (turn strength into jump height) |

A diagnosis only counts when the last two tests agree. Week 4 is a deload with a retest, and a new diagnosis suggests a new block.

## Getting started

Four ways, **none require Xcode or an Apple / Google developer account to use**:

| Way | Best for | How |
|---|---|---|
| 🤖 **Android APK** | Standalone Android use, without Expo Go or a running computer | Open the **[APK download](https://expo.dev/artifacts/eas/wu10IYV8sd7gTaDn_2e_k9ymnRmiE-RkfEwvrDg4Dj8.apk)** on your phone, allow that browser to install apps, then install; [QR code and detailed guide (Chinese)](docs/android-install.md) |
| 🌐 **Web app** | A quick look or a demo | Open **[gitrooky.github.io/jump-attack](https://gitrooky.github.io/jump-attack/)** in Safari on iPhone, then Share → Add to Home Screen to run it full screen |
| 📱 **Expo Go cloud build** | Daily use without a computer | Sign in to Expo Go with your Expo account and open `exp://u.expo.dev/589a8a7c-8269-46a9-a6f1-a9fa25be2636?channel-name=main` |
| 💻 **From your computer** | Changing code, trying a branch | See the collapsed section below |

GitHub Actions updates the web app and Expo Go cloud build whenever code is merged into `main`. The current APK uses the `preview` channel and does not automatically follow `main`. APK version: 1.0.0, about 143 MB. Expo lists build retention until **2026-12-15**; a new download must be provided if the link expires.

**First use**: save your body mass, standing reach and dunk goal under Me → enter a test from Home and type results or import a video → review the dunk diagnosis, choose a training plan and log today's session.

Each entry point keeps separate local data. To bring records from Expo Go or the web app, use the same email under Me → Backup and sync, or export a backup there and restore it in the APK. Restoring replaces current records; video files must be saved separately. See the [migration and update guide (Chinese)](docs/android-install.md).

**No server needed — backup files in iCloud Drive.** Keep them in `backups/` inside this project: the repository sits in iCloud Drive, so the Files app on the phone and the iPad sees the same folder. Export under Me → Backup and sync and pick “Save to Files” into `backups/`; the file name carries the date and minute (`jump-attack-backup-2027-01-01-1830.json`), so the newest file sorts last, and the screen says when this device last exported or restored. On the next device, restore from the newest file — it replaces everything rather than merging, videos are not included, and it stays manual (syncing by itself would need the iCloud APIs, an Apple Developer account and a custom build). Details in the Chinese README section 不架服务器的同步.

<details>
<summary><b>💻 Start from your computer (scan with Expo Go)</b></summary>

<br>

1. Install **Expo Go** from the App Store on iPhone, and [Node.js](https://nodejs.org) LTS on your computer.
2. Download [main.zip](https://github.com/GitRooky/jump-attack/archive/refs/heads/main.zip) and unzip it (delete the old `jump-attack-main` folder before downloading again).
3. In a terminal, go to `jump-attack-main/mobile`, run `npm install`, then `npm start`.
4. Put phone and computer on the same Wi-Fi and scan the QR code in the terminal with the camera.

</details>

<details>
<summary><b>Won’t open?</b></summary>

<br>

- Campus networks such as eduroam isolate devices: use your phone’s hotspot, or run `npx expo start --go --tunnel`.
- In-app browsers like WeChat and QQ can’t open the web app. Use Safari. The web app can only import videos from the photo library, and frame-by-frame marking is less precise than in the app.
- Expo Go says the SDK version doesn’t match: go by the message on your phone, the project has to be upgraded with it.
- The cloud build only opens projects from your own account (or your organization).

</details>

## Features

| Section | What it measures | How |
|---|---|---|
| 🏀 **Dunk diagnosis** | Centimetres to the dunk line, current weakness, projected date you clear it, real dunk attempts | Top of the home screen, rolling up every test below; set a target date under Me and the plan tapers back from it; set a **target touch** too and the home tester, the touch curve and the forecast all read against that line (empty keeps the dunk line, and the tester still draws the dunk line when the two differ); at the rim, tap made, touched the rim or short for each attempt |
| ⬆️ **Jump tests** | CMJ, SJ, single-leg CMJ, running reach, best drop jump box height, 10/5 rebound test, force-velocity profile | The test-day guide walks through CMJ → drop jump → running reach, picking several videos from the camera roll at once; trim the clip, tap the athlete, and every jump is found automatically, with jump height, contact time, RSI, RSR, DRI and consistency, each with its error; invalid jumps are rejected with filming tips; replay and export a portrait video with the numbers; or type them in, choosing the day they were measured on |
| ⏱ **Speed** | 10 / 30 / 50 / 100 m sprints | Frame by frame from slow motion, or typed in from timing gates or a stopwatch (compared separately) |
| 🏋️ **VBT** | Bar speed for squat, power clean, high pull and squat jump | Type in readings from a velocity device, read a screenshot with Gemini, or film the lift to get bar travel; estimates squat 1RM |
| 📋 **Body-test log** | Only the numbers with no jump-test or VBT metric of their own: 1RM lifts (power clean, bench), the force plate (hop-test RSI, IMTP peak and 200 ms force, DSI) and Keiser (squat and calf peak power). CMJ, SJ, the drop jump ladder (RSI, contact time, jump height), the EUR and the squat 1RM are recorded once, in the jump and VBT metrics | Type the numbers in day by day (the day steps an arrow at a time or is typed in as year, month, day; metrics of your own too: a name, a unit, higher or lower is better), on the Tests page, apart from training; **the 体测 group on the Tests page lists every item of the sheet as a row of its own** (the eight presets plus your own, reading “no readings yet — tap to log one” until there is one); tapping a row opens its curve, where 记一次 takes a day and a reading (the same `body_test` row the day form writes), and the last row, 加一个项目, adds a metric the sheet does not have; **the 体测 group in History** lists one row per body-test metric with a reading, and tapping it shows its own trend (a stretch of days, first → latest, how much it moved, the percentage, the best reading, every recording) |
| 🏋 **Exercise load** | Every exercise trained: weight (the day’s heaviest set), reps, sets, and the height or distance (highest / farthest of the day, cm) | Read from the sets logged in the workouts — nothing extra to type; **the exercise is picked from a dropdown**: the page shows one row (the icon, the name, days · sets · last time, the heaviest set; a jump done for a height reads “height 312 cm”) and a tap opens the whole list of exercises trained (each with its days · sets · last date · heaviest set); picking one closes the list and draws that exercise over the stretch of days as three lines for weight, reps and sets — a jump for height or distance gets a height and a distance line too, both in cm — with the range total under them (days / sets / reps, heaviest set, volume, highest / farthest); **every date carries its year** (2026-12-20 周六, 2027-01-02 on the charts) |
| 💚 **Recovery** | Sleep hours, sleep score (height and weight sit here too: typed in Me, a reading is kept each time the value changes) | Type them in, read a health/watch screenshot with Gemini, or import from Apple Health with a Shortcut |
| 🗓 **Training** | Blocks, today’s session, several sessions a day, hand-picked exercises, session reports, injury log, a day’s load, load and sleep curves | Pick today’s exercises yourself (strength and track-and-field, alphabetical, numbered by group); **every exercise line shows its load** (the heaviest set logged that day; until one is logged, the starting weight written on the item itself; with neither, bodyweight (bw); timed sets read in seconds), off the same set log as the exercise-load view; a jump for height or distance can be marked **Height** or **Distance** (neither by default) and each set typed in cm or inches (inches converted to cm at 2.54), the line then showing the day’s best (“height 312 cm”); **exercises of your own** can be added — a movement the library of 35 does not have is written in by name under “Pick today’s exercises ›” or in the session editor (the name is its code, as in the Pages-log import), where it can also be marked **bodyweight or loaded** with a starting kg and given a **height or a distance** in cm or inches, the sets then starting at those numbers; every item can be switched between bodyweight and loaded (a strength lift always takes a bar), and **a loaded row carries its own kg box** so the starting weight can be changed any time, and a sprint is one 冲刺 item whose distance (10 / 20 / 30 m …) is typed on its row — the line reads “4 × 20 m”; once loaded, each set takes its kg, and the weight goes into exercise load like the library’s own lifts; a set’s kg box is prefilled in this order — the previous set of this workout, then the starting weight written on the item itself, then the VBT suggestion, then last time’s weight eased for the day — so the box offers the same number the item’s line shows (the heaviest set logged that day, or the starting weight before any set), and ticking the set logs it as it stands; **the second number of “sets × reps” has a unit** — reps by default, and a tap makes it seconds held (a plank reads 3 × 30 秒, and each set’s reps box on the workout screen asks for 秒 too); **every exercise carries a note** — tap the 笔记 line under an exercise, type what you want to remember (say “swing the arms up to the top”) and tap the 保存 beside the box to keep it; the note belongs to the exercise rather than to a day, so the workout screen, the session editor and today’s exercise picker all read the same line, and emptying it clears it; **a day can hold several sessions**, each from the plan’s session, one of your own templates, or a blank page, its exercises numbered by block (A1, A2, B1; tap a letter to open A–H and pick the block, and drag the ≡ handle on the left to move a row up or down), editable and deletable, and any session can be saved as a template; say each week whether it is a deload week; three CMJs before training, averaged, with session advice drawn from a local rule library (sleep first, then load, injuries, the depth-jump strength gate and touch baselines: 23 rules, each with its condition and its source, see [docs/advice-rules.md](docs/advice-rules.md)) — the injury rule writes one short line per sore site, the worst first (膝 / 髌腱：6 分，跳跃减半，不做跳深), and nothing from before the week; under 5 h of sleep, a sleep score under 50, or two short nights in the last three each make today a fatigued day on their own and cut the session; log the start time with the session’s touch heights if you measured any (standing, one, two, three steps, cm, typed in during the session or after it and shown on the day’s card); last night’s sleep (hours and score) can be typed straight onto the training tab; the session’s RPE × minutes is that day’s load — tapping **Finish** asks for both once (RPE 0–10 and the minutes, or “Not now”), with several sessions in a day each one is logged on its own and the day’s load is their sum, and the session editor changes either at any time; logged on the workout after training, or on any day (rest days and match days too) in “Log a day’s load”, then drawn as load and sleep curves over any range, and the load screen's top 最近 7 days card (the 7 days to yesterday) reads three numbers — **load monotony** (mean ÷ SD of the week's daily loads, above 2 monotonous, with its strain), **jump contacts** (the week's ground contacts against the NSCA per-session guide of the athlete's training level — beginner 80–100, intermediate 100–120, advanced 120–140, picked on that page and kept in `athlete.jump_level`, which the training tab's contact cap then follows) and **RPE logged** (how many of the week's days carry an RPE, with a log button into each missing day) — each tapping into a page that says what it means; log an injury per session (site, pain 0–10, impact on training) and a red light cuts the jumps; the training tab’s 「本次课伤病」 is an editable list — add one site at a time, edit or delete a row — written to the same `injury` table, so the history injury trend and the advice follow the same record; missed sessions can be made up on rest days |
| 📈 **History** | Reach curve first, the touch heights by run-up (standing, one, two, three steps), trends and full logs for every other metric, height and weight and the body tests included, and **injury trends** (one pain curve per body site recorded) | Only changes above the smallest meaningful change count as progress; a record can be added right there on a day you pick, an attempt’s value or a record’s date edited, and an attempt or a whole record deleted; a body-test row writes its last day too (“3 readings · last 2026-12-20 周六”); the 伤病 group has one row per site (readings · last date · latest pain) that opens its 0–10 pain curve — the dashed line is the jumps-cut threshold of 5 — with every record listed under it (in training / next morning, impact on training, how it came on) — each one editable and deletable right there (the same list the training tab uses) |
| ☁️ **Backup** | The whole database, backed up to your own cloud account | Syncs automatically after email sign-in; backup files can be exported and imported too, and after a restore “Save all” on the Me tab writes the data straight back over that same file (on the web it overwrites it; on a phone pick the same file in the share sheet to replace it) |

Two sections that matter little for jump height itself sit at the bottom of the Tests page under “Support”: 🧘 **Mobility** (ankle, hip, hamstrings, thoracic spine, shoulder, with the phone as a goniometer) and 🔁 **Conditioning** (Yo-Yo IR1, Cooper, RSA 6×(20+20 m), with audio cues from the app).

## Project structure

```
jump-attack/
├── mobile/                 The app (Expo + React Native); run every command here
│   ├── src/
│   │   ├── app/            Screens (expo-router): home, training, history, me, and each test section
│   │   ├── domain/         Pure calculations: jump height, RSI, force-velocity, 1RM, diagnosis, blocks, readiness, the advice rule library
│   │   ├── db/             SQLite reads, writes and migrations (append-only, never edited)
│   │   ├── sync/           Cloud backup and sync (Supabase)
│   │   ├── components/     Reach tester, charts, diagnosis card, video frame marking and more
│   │   └── state/ theme/   Global state and the “paper court” palette
│   ├── supabase/           Cloud table SQL
│   └── scripts/            Web build
├── tools/                  Offline tools: accuracy baselines, pose / VBT / jump validation, Pages log → backup; each has a README
├── site/                   Product page (plain HTML, published to /intro/ on the web app)
├── .github/workflows/      Publish the web app and cloud build after merges into main
├── design/                 UI design sources and icons
└── docs/                   System design, the advice rule library, privacy notes, README images
```

```mermaid
flowchart LR
    app["src/app<br/>Screens, composition only"] --> domain["src/domain<br/>Pure calculations, unit-tested"]
    app --> db["src/db<br/>SQL and migrations"]
    db --> sqlite[("SQLite on the phone")]
    sqlite -. syncs after sign-in .-> cloud[("Your own Supabase")]
```

## Development

```sh
cd mobile
npm install
npm start                                     # scan with Expo Go
npm run build:web                             # export the web app to dist/
npm test && npm run typecheck && npm run lint  # all must pass before committing
```

Layering, testing and the Git workflow (Conventional Commits, feature branches, merge commits) are in [CLAUDE.md](CLAUDE.md), Expo rules are in [mobile/AGENTS.md](mobile/AGENTS.md), and more run details are in [mobile/README.md](mobile/README.md). These are written in Chinese.

## Docs

- [Product page](https://gitrooky.github.io/jump-attack/intro/): English and Chinese, source in [site/](site/)
- [System design](docs/system-design.md) (Chinese): the loop, data model, open-source choices
- [Period log importer](tools/period-log/README.md) (Chinese): turns an Apple Pages training log into a restorable backup file
- [UI design](https://claude.ai/artifact/TdA5bEMuYhctBQhrrQeKv9): sources in [design/](design/)
- [Privacy](docs/privacy.md) (Chinese)

<div align="center">
<br>
<sub>Plan structure borrows from <a href="https://github.com/astashov/liftosaur">Liftosaur</a> · Force-velocity profile by Samozino’s simple method · Jump height from flight time h = g·t²/8</sub>
</div>
