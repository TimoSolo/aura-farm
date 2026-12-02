# Aura Farm for the web: spec

**Status: Draft, 2 Dec 2026. Owner: Tim.** W0 (the scaffold), W1 (`core`), W2 (the pose check) and W3 (the session) are built; the rest is not. Until W4 the win beat ends with a Done button where Android shows the card. Decisions still open are in §15.

This is a port of the Android app in this repository (`android/`, v0.7.0) to an installable web app (a PWA). The aim is to reach
iPhones and anyone who won't sideload an APK. It is not a rewrite of the product. What the app does, the form rules and the visual
and brand language are already specified in [docs/DESIGN.md](../docs/DESIGN.md). This file covers only what is different on the web
and how to build it. Where the two disagree, DESIGN.md is right about the product and this file is right about the web.

## 1. Goals

1. **The same daily plank, in a browser.** Same session, form checks, aura, chicken sounds, card, streak and calendar as Android v0.7.0.
2. **Installable.** Added to the home screen on Android (Chrome) and iPhone (Safari), it opens full screen like an app and works offline.
3. **The same grading as Android.** The form rules are ported, not re-tuned. The recorded runs that test the Kotlin code test the
   TypeScript port, and both must give the same verdicts (§4).
4. **Your data stays on your device**, in the same text formats as Android. A backup from the Android app restores into the web app,
   and the other way round.
5. **Anyone can host their own copy.** It runs on Cloudflare's free tier with one `wrangler deploy`. Reminders are optional: the app
   works fully without the server part.

**Not goals for v1:** accounts, sync between devices, leaderboards, a second exercise, a desktop layout beyond "it works".

## 2. Where it runs

| Target | Priority | Notes |
|---|---|---|
| Android, Chrome, installed | Primary | Real install (WebAPK). Landscape lock, push without installing, everything works. |
| iPhone, Safari, added to the Home Screen | Primary | Push only once installed (iOS 16.4+). **No orientation lock**: the session asks you to turn the phone (§7). Motion sensor needs a permission tap. |
| Android or iPhone, not installed | Supported | Works, but storage may be cleared (Safari: after about 7 days without a visit) and no reminders on iPhone. The app asks to be installed. |
| Desktop Chrome, Safari or Firefox | Dev and demo | Webcam on a laptop is enough to develop against. Not a design target. |

Lowest supported: iOS 16.4, Chrome 113 (WebGPU is not needed; WebGL2 is).

## 3. Stack and layout

**Vite + TypeScript + Preact, served by one Cloudflare Worker.** This is the same stack as bankrun's app. Preact rather than React
because the UI is a handful of screens and the heavy lifting is canvas drawing and MediaPipe, not the DOM. Preact is about 4 KB against
React's 45 KB, on a page that has to load a 5.8 MB model anyway, and `preact/compat` keeps the door open to React libraries if one is
ever needed.

```
web/
  SPEC.md          this file
  core/            the port of android/core: plain TypeScript, no DOM, no browser APIs. Vitest.
  app/             the PWA: Preact screens, camera, MediaPipe, canvas drawing, sounds, sensors, IndexedDB, service worker
  worker/          the Cloudflare Worker: serves the built app (static assets), and the optional push reminders (§10)
  e2e/             a thin Playwright smoke run with a recorded plank fed in as the camera (§12)
```

**The house rule from Android carries over unchanged:** anything that decides something goes in `core` and gets a test; `app` only
draws, plays, schedules and stores. `core` must never import from `app` or touch `window`, so it can run in vitest, in the Worker
(reminder text, streaks) and in the browser.

Assets are **not copied** out of `android/`. The build reads the pose model (`android/app/src/main/assets/pose_landmarker_lite.task`)
and the four sounds (`android/app/src/main/res/raw/*.wav`) from where they are, so the two apps cannot drift apart. The same goes for the
icon and the mascot (drawn from the Android vector drawables) and the session's drawing, which is ported function for
function from the Compose code (`app/src/draw/`), down to the hash behind every wobble (`rnd`, checked against Java).
The session's logic (`app/src/session/session.ts`, from `CoachViewModel`) takes its clock, sounds and storage as
arguments, so its flows are tested in vitest. The MediaPipe
WebAssembly files come from the `@mediapipe/tasks-vision` npm package and are served from our own origin, never a CDN, so offline works
and no request leaves for Google (§11).

## 4. Porting `core`

`android/core` is about 1,300 lines of plain Kotlin and the only part that is hard to get right. It ports file for file, keeping the
names, so a change on one side can be found and copied to the other.

| Kotlin (`android/core/.../core/`) | TypeScript (`web/core/`) | Notes |
|---|---|---|
| `PlankPose.kt` | `plank-pose.ts` | `gradePlank` and **`PlankTolerances` with every comment kept**: the comments are the record of what each number was tuned on. |
| `PlankTracker.kt` | `plank-tracker.ts` | Already works on elapsed milliseconds, not frame counts, so a slower frame rate on the web does not change its timings. |
| `AuraMeter.kt`, `PlankTarget.kt`, `PlankTimeline.kt`, `Framing.kt`, `Exercise.kt` | same names, kebab-case | Straight ports. |
| `PlankRecording.kt`, `SessionLog.kt`, `PoseLog.kt` | same | Read and write **exactly** the formats in [docs/DATA.md](../docs/DATA.md). |
| `PlankCard.kt` | `plank-card.ts` | Gaussian smoothing, streak filter, the stop rule. |
| `CalendarGrid.kt`, `Reminder.kt` | same | `java.time` replaced with small date helpers on `Date` plus the user's IANA time zone. Day boundaries are the device's local midnight, as on Android. |
| `Backup.kt` | `backup.ts` | `java.util.zip` replaced with `fflate`. The zip layout must match, so backups move between the two apps. |

**Parity tests.** The fixtures in `android/core/src/test/resources/` (the cat run, the knees-down run, the phone run with its
verdicts, the video landmarks) are read in place by the vitest suite, and the TypeScript port must give the same verdicts and
events as the Kotlin tests assert. Port each Kotlin test file alongside its source file. Any threshold change is made in Kotlin and
TypeScript in the same pull request, with the evidence in both comments.

**How the port stays exact** (as built in W1):

- **Float.** Kotlin's `Float` is 32-bit and much of `core` computes in it (the tracker's filter, the aura, the green zone,
  every landmark). The port rounds each such step with `f32` (`Math.fround`), so the tracker's smoothed signal is the same
  number on both sides, not a close one. Landmarks are made with `landmark(x, y, …)`, which rounds them as Kotlin stores them.
- **Number formatting.** Java's `"%.2f"` rounds half-up on the shortest decimal form; `toFixed` does not. `formatFixed` in
  `core/jvm.ts` follows Java, so the files the two apps write are byte for byte the same.
- **Dates.** `java.time` is replaced by `core/time.ts`: `Instant` keeps nanoseconds (sessions are matched on their start time
  when backups merge, so it must survive a round trip exactly); a `LocalDate` is its ISO string; zones come from `Intl`, with
  java.time's rules for the hour that DST skips or repeats.
- **Checked against Java itself.** `core/testdata/java-reference.txt` holds about 14,000 answers from a real JVM for the
  formatting, float parsing, `exp` and `hypot` rounded to float, `Instant` text and zone rules; `jvm-parity.test.ts` compares the
  port with every one. Regenerate it with `java web/core/testdata/JavaReference.java > web/core/testdata/java-reference.txt`.
- Every Kotlin test is ported under the same name (`it('aRealLapseWarnsThen…')`), so a test on one side can be found on the other.

## 5. Camera and pose detection

- **Camera:** `getUserMedia({ video: { facingMode, width: { ideal: 1280 }, height: { ideal: 960 }, aspectRatio: { ideal: 4 / 3 } } })` (4:3 as on Android, which leaves the side of a landscape screen for the controls), front camera by default
  with a flip button, as on Android. The picture is mirrored for the front camera, and the `mirror=` flag in the recording header
  follows suit.
- **Pose:** `PoseLandmarker` from `@mediapipe/tasks-vision`, the same `pose_landmarker_lite` model, `runningMode: "VIDEO"`, one person.
  Try the **GPU delegate** first and fall back to CPU if it fails to start. Log which one ran in the pose log header. (The Android app
  runs on the CPU today, so the web may match it on speed.)
- **The frame loop:** `requestVideoFrameCallback` where available, else `requestAnimationFrame`. Call `detectForVideo` with the
  video frame's own timestamp: its capture time (or presentation time), which is on the page's clock. Not `mediaTime`, which starts
  again at 0 when the camera is flipped to a new stream while the detector, which outlives the flip, has already seen later times. **Timestamps must strictly increase** or MediaPipe throws, the same guard `PoseAnalyzer.kt` has. Skip
  a frame rather than queue one if detection has not finished.
- **Landmarks** go to `core` normalised exactly as on Android (x right, y down, 0..1, possibly outside 0..1) with the video's aspect
  ratio, so `gradePlank` sees the same numbers.
- **Camera refused or missing:** the session still works with buttons only, as on Android.
- **Leaving the app** (`visibilitychange` to hidden) winds the session up, as on Android. The camera is stopped, not just hidden.

**Performance budget:** at least 15 pose frames a second on a mid-range Android phone from about 2022, after 2 minutes (the phone
will have warmed up). Below that the session still works; grading just responds later. Show the frame rate and delegate in the debug
readout so it can be checked on real phones (§12).

## 6. Drawing

- **Canvas 2D** for the scene, the skeleton (`BoneArt`), the aura and sparkles, the ghost target, the card's replay and the hip graph.
  Port the drawing code from the Compose files function by function: `FieldWorld.kt`, `BoneArt.kt`, `WinBeat.kt`, `PlankCard.kt`.
- **Size the canvas in CSS, never from JavaScript** (`aspect-ratio`, `max-width:100%`, `max-height:100%`, `min-width:0`, `min-height:0`
  in a centred flex box). A JS fit on resize and orientation events lost the race in ai-den: a rotation measured mid-change left an
  inline `width:0px` in production. **Read the scale live** (`getBoundingClientRect()` on every use), never cache it. Set the backing store
  from `devicePixelRatio` on every frame, which costs nothing when unchanged.
- **The two visual vocabularies** (camera app and game HUD, DESIGN.md "Visual language") are ported as Preact components over the
  canvas: round camera buttons, the record button, the timer pill and stop capsule; the slanted HUD tiles, hard shadows and bold italic
  capitals. The HUD icons are drawn in code on a 24-unit grid as on Android: SVG, no icon library.
- `100dvh` (with `100%` as the fallback) so the layout follows a sliding browser toolbar.

## 7. Orientation, sensors and the screen

- **Session landscape, home and card portrait**, as on Android.
  - Android: `screen.orientation.lock("landscape")` when the session opens (works in the installed app; outside it, enter fullscreen
    first), `unlock()` when it closes.
  - iPhone: locking is not possible. If the phone is portrait when the session opens, show a full-screen "turn your phone sideways"
    card with the chicken, and start the camera only once it is landscape. After the win the card works in either orientation.
- **The scene follows the phone** (`rememberWorldView`): `deviceorientation` replaces the rotation vector sensor. Yaw is relative to where
  the session opened (±60°), pitch relative to how the phone was propped, as on Android. **Map the sensor to the screen per landscape
  direction** (`screen.orientation.angle` 90 vs 270): this exact mapping put the world upside down on Android once. iPhone needs
  `DeviceOrientationEvent.requestPermission()` from a tap: ask on the session's start button. If refused, the scene stays still.
- **Screen Wake Lock** (`navigator.wakeLock.request("screen")`) from the moment the camera is on until the session closes. Re-request
  it on `visibilitychange`, because the browser drops it when the page is hidden.

## 8. Sound

- Web Audio: decode the four WAVs once into `AudioBuffer`s; the quiet cluck is a looping source; the building *bwaaak* is started and
  stopped on the tracker's events. Timings come from `PlankTimeline` in `core`, as on Android.
- **Audio has to be unlocked by a tap.** Create and `resume()` the `AudioContext` inside the click handler that starts the session (the
  same tap that asks for the motion permission on iPhone). Never start a session's audio from a timer.
- The iPhone's silent switch mutes Web Audio. Say so in the session hint the first time, on iPhone only.

## 9. Storage, backup and offline

- **IndexedDB** holds the same two things as Android's `filesDir`: the session log (`sessions.csv` rows) and one recording per plank
  (`planks/<ms>.txt`), stored as the same text. Reading and writing go through `core`, so the formats in DATA.md hold, including
  "every format has to stay readable by newer versions". Wrap every access in try/catch, as ai-den does with `localStorage`.
- Call `navigator.storage.persist()` after the first completed plank, and on iPhone when not installed, show a one-time "Add to Home
  Screen so your streak is kept" card.
- **Backup** saves the same zip as Android (download on desktop and Android, the share sheet on iPhone through `navigator.share` with
  a `File`). **Restore** takes a zip from either app.
- **Offline:** the app, the model, the WASM and the sounds are precached by the service worker. After the first load everything except
  reminders works with no signal.

### The service worker and updates

Taken from ai-den, where each of these was learned the hard way:

- **Precache the whole build on install, cache-first on fetch.** The build stamps the cache name with the commit and time, so every
  deploy installs as a new worker and `activate` wipes the old cache. (Not stale-while-revalidate as in ai-den: every file belongs to
  exactly one build, so refreshing it gains nothing and would fetch the 5.8 MB model again on every open.) Install is all or
  nothing: a build with a file missing does not install.
- **The new worker waits** instead of taking over (no `skipWaiting` on install): a page mid-plank on an old build whose files had
  been swapped under it could break. It takes over when the user taps Update, or when every window of the app has closed.
- **An installed app has no reload button**, so the home screen shows a bar, *A new version is ready: Update*, when a new worker is
  waiting (or when another window already switched). It is a prompt, never an automatic reload: a reload mid-plank would throw the
  plank away. Never show it during a session.
- **A first install is not an update.** Read `navigator.serviceWorker.controller` before registering and stay quiet if there was none.
- Call `reg.update()` on load, on return to the foreground and when the connection comes back.
- Serve `/sw.js` with `Cache-Control: no-cache`. **Check the zone's Browser Cache TTL** (Respect Existing Headers, or a Cache Rule for
  `/sw.js`): on `7vn.dev` it is set to 4 hours and silently overrides the header on `.js` files.
- The model is 5.8 MB: precache it, but show progress the first time ("Fetching the chicken…") instead of a blank screen.

## 10. Reminders (optional, needs the Worker)

Android schedules its 6:00, 13:00 and 21:00 reminders on the phone. **Browsers cannot schedule a notification for later**: Chrome's
Notification Triggers experiment was dropped and Safari never had one. So on the web, reminders are Web Push sent by a server, and they
are the only thing that needs one.

- **Turned off when not configured.** With no VAPID key set on the Worker, the app hides the reminder option and works fully. This
  keeps self-hosting a single static deploy for anyone who doesn't want a server.
- **Opt-in,** not on by default as on Android: the browser permission prompt must come from a tap, and asking on first open gets refused.
  Offer it on the done screen after the first completed plank ("Want the chicken to nag you tomorrow?"). On iPhone, only once installed.
- **The Worker:** a `POST /push/subscribe` and `DELETE /push/subscribe` for the subscription and its settings; a Cron Trigger every
  15 minutes sends to each subscription whose local time has reached a slot it has not yet been sent today. Store in D1:

  | Column | Why |
  |---|---|
  | `endpoint`, `p256dh`, `auth` | The push subscription. The endpoint is the subscription's id. |
  | `tz` | The IANA zone, to know when 6:00 is. |
  | `slots` | Which of the three slots are on. |
  | `done_on` | The local date of the last completed plank. A slot is skipped when it equals today. |
  | `streak` | The streak count, for the streak saver's "%d days" and to send it only when there is a streak to lose. |
  | `last_sent` | The last slot sent, so a retried cron run does not send twice. |

  The app sends `done_on` and `streak` when a plank counts, and the tap on a notification opens the app.
  **Silent pushes are not an option**, so the server has to know whether today's plank is done: Chrome and Safari require every push to
  show a notification, and Safari withdraws the subscription from a site that does not.
- **The text** comes from `core/reminder.ts`, the same pools and day rotation as Android, run in the Worker.
- **Web Push encryption and VAPID:** reuse bankrun's `worker/src/push/webpush.ts` (RFC 8291 with WebCrypto, no Node dependencies).
  Delete a subscription when the push service answers 404 or 410.
- **Clearing a shown reminder** when the plank is done (Android does this): `registration.getNotifications()` then `close()`, on the
  completed plank.

## 11. Privacy

The privacy principle in DESIGN.md holds, with one honest change: **reminders, if you turn them on, need a server**, and it knows what
the table in §10 says: a push address, a time zone, which reminders are on, the date of your last plank and your streak count. Nothing
else, and no camera data, recordings or history ever leave the device. The settings screen says this in those words next to the switch,
and turning reminders off deletes the row.

- Everything the app loads comes from its own origin: no CDN, no fonts, no analytics. A Content Security Policy enforces it:
  `default-src 'self'`, `connect-src 'self'` (plus nothing else), `worker-src 'self'`; `wasm-unsafe-eval` is needed for MediaPipe.
- **MediaPipe's web build has its own telemetry** (found in W2, `@mediapipe/tasks-vision` 1.2.3): every task creates a logger that
  posts usage statistics (which task, the running mode, timings) to `https://odml.pa.googleapis.com/v1/log` once a minute, with an API
  key from inside the WASM. There is no option to turn it off. `connect-src 'self'` blocks it: once in `public/_headers` and once in a
  `<meta>` tag in `index.html`, so it is blocked on any host, the dev server and self-hosted copies included. After the first blocked send,
  MediaPipe stops trying (one console error). Pose detection works with the CSP on (checked in Chrome: GPU delegate, model and WASM
  from our origin, no request to any other origin). Re-check this whenever MediaPipe is upgraded.
- Same rule as Android: do not write "nothing leaves your phone" anywhere while reminders exist. Write what is true.

## 12. Testing

- **`web/core`: vitest**, with the Kotlin fixtures as the parity tests (§4). This is where almost all the testing goes.
- **`web/e2e`: one Playwright smoke run** in Chromium with a recorded plank fed in as the camera
  (`--use-fake-device-for-media-stream --use-file-for-fake-video-capture=<file>.y4m`): open, start a session, the timer starts, the win
  beat shows, the card shows, the calendar has today's egg. It checks that the pages work, not how they look; no pixel tests in CI.
  Needs a short y4m recording of a real plank; record one and keep it out of git if it shows a person (house rule 7).
- **A debug handle on `window`** (`AF`) with the live phase, the tracker state, the last grade and the frame rate, as ai-den's games have.
  It makes the browser pane and the e2e run able to check state without reading pixels.
- **On real phones before each release:** the device checklist in [docs/DEVICE-CHECKLIST.md](../docs/DEVICE-CHECKLIST.md), plus for the
  web: install on both platforms, the update bar, offline, rotation on iPhone, the motion permission, the silent switch, a reminder
  arriving, and the frame rate on the cheapest Android phone to hand.
- **CI** (GitHub Actions, on every pull request touching `web/`): typecheck, lint, vitest, a build, and the e2e smoke run.

## 13. Hosting

- **One Worker** with static assets for the app and, when configured, the push routes, the cron and a D1 database. Built and deployed
  from `web/` with `npm run deploy`. Tim's copy: see §15 for the domain.
- **Self-hosting:** clone, `npm install`, `npx wrangler deploy`. Reminders additionally need `npx wrangler d1 create`, a migration and a
  VAPID key pair (a script generates one: `npm run vapid`). Document this in `web/README.md` once it works.
- Deploys to Tim's copy wait for Tim's go, as in bankrun.

## 14. Milestones

One small pull request per row, each with its tests. Tim checks each on a phone before the next.

| | What | Done when |
|---|---|---|
| **W0** | Scaffold: `web/` with Vite, Preact, TS, vitest, ESLint, the Worker serving the build, CI. An empty installable shell with the service worker and update bar. | Installs on both phones and opens offline. |
| **W1** | Port `core` with its tests and the parity fixtures. | Every ported Kotlin test passes in vitest. |
| **W2** | Camera and pose: a debug screen with the video, the raw landmarks and the live grade, frame rate and delegate. | 15 fps or better on a mid-range Android phone; grade matches what the Android app shows for the same plank. |
| **W3** | The session: ready, plank, the tracker, sounds, wake lock, orientation, the scene and skeleton, the win beat. Saves the recording. | A full plank on both phones, with the chicken. |
| **W4** | Home, streak, calendar, the card with replay and graph, share, backup and restore. | An Android backup restores and shows the same calendar and cards. |
| **W5** | Reminders: the Worker routes, D1, cron, the opt-in on the done screen, the settings switch. | A reminder arrives on both phones and is skipped once the plank is done. |
| **W6** | The e2e smoke run, the privacy check (§11), the web device checklist, `web/README.md`, deploy. | Released. |

## 15. Open decisions

1. **Licence (campey).** The upstream repository has no licence. Tim to ask campey to add one upstream (MIT, Apache-2.0 or GPL-3.0,
   upstream ROADMAP decision 1) before this fork is promoted or anything is merged back. Keep the web work in `web/` so it can go upstream
   as one pull request if he wants it.
2. **The domain** for Tim's copy, e.g. `aura.7vn.dev` or `aurafarm.7vn.dev`.
3. **The server for reminders and upstream's "Not planned".** Upstream ROADMAP rules out anything that needs a server. Reminders here are
   optional and off unless configured, which may be enough, but it needs campey's view before going upstream.
4. **Reminders on by default** (Android) or **opt-in** (proposed here, §10).
5. **Should the Android app link to the web app** (or the other way round) for people moving between phones? Backups already work
   between them.
6. **The debug readout**: upstream decision 5 applies here too. Proposed: hidden behind a long press on the version number.
   For now (W2) the pose check is a plain button on the home screen, so it can be tried on phones; it moves when this is decided.
