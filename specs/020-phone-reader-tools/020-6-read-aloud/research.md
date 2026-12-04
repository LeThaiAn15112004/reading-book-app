# Research: 020-6 — Read Aloud on the phone (EPUB)

Every Technical Context unknown is resolved below. Items marked **Device check** are decided; their behaviour is
confirmed on the reference phones by the checks named in [quickstart.md](quickstart.md). A failing check changes the
implementation, not the decision, except R2 (the FR-023 trial), whose fallback is part of the spec.

## R1 — Which speech engine speaks

**Decision**: Android's own `android.speech.tts.TextToSpeech`, driven natively from the existing local Expo module
`modules/audio-player` (spec 022) as a second controller (`ReadAloudController.kt`) and a second Expo module class
(`ReadmateReadAloud`) in the same Android library. The WebView reaches it through new host requests `readAloud.*` and the
host event `readAloud` ([contracts/host-read-aloud.md](contracts/host-read-aloud.md)).

**Rationale**:
- Spec FR-019 says "the voices the phone provides": those are the system TTS engine's voices (Google, Samsung, …).
- Background reading with the screen locked (scenario 4) and the media notification / headset buttons (FR-019f) need
  a foreground `mediaPlayback` service and a media session. Spec 022 already ships exactly that
  (`AudioPlayerService : MediaSessionService`, Media3 1.8.0, permissions in the module manifest). Putting Read Aloud in
  the same library reuses the service, the manifest, the cover loading and the launch intent. It also gives the app ONE
  media service instead of two that compete for the notification.
- Desktop's Web Speech engine (`webSpeechEngine.ts`) runs in the page. As far as we know, Android System WebView does
  not implement `speechSynthesis`; even where it does, a page cannot keep a foreground service or a media session alive
  (spec 022 research R1). Desktop stays as it is (parent FR-017).

**Alternatives considered**:
- **`expo-speech`**: wraps the same `TextToSpeech`, but it has no audio focus, no media session, no foreground service
  and no queue that keeps running while JS is paused. We would still need Kotlin for all of that. Rejected.
- **A separate module `modules/read-aloud` with its own service**: a second `MediaSessionService` and a second
  notification channel, competing with the audiobook's. Rejected.
- **Web Speech in the WebView**: see above. Rejected.

## R2 — The FR-023 trial: marking the spoken sentence

**Decision**: the phone uses the computer's marking unchanged: `setReadAloudCursor` paints the sentence with the CSS
Custom Highlight API (`epubReadAloudDom.ts`) and turns the page so the sentence stays visible. The trial (quickstart
**T1**) proves on the reference mid-range phone that:
1. the mark appears on the sentence being spoken,
2. it moves within ≤ 300 ms of the sentence starting,
3. the page follows across a page end and a chapter end,
4. with no visible jank.

**Fallback (if T1 fails)**: `markSentence` is off for the phone (a constant in the phone store). The cursor is then
moved with `null` highlighting, and the page still follows through the same API: `setReadAloudCursor` is called and the
highlight is cleared at once. The result is recorded in this sub-feature (parent SC-011).

**Rationale**: Android System WebView is Chromium ≥ 105, which has `CSS.highlights`. The open question is only timing on
a mid-range phone, which only the device can answer.

## R3 — Who holds the sentence queue (the WebView may not run with the screen off)

**Decision**: the **native controller** holds the queue: an ordered list of items `{ key, text }`, where
`key = "<spineIndex>:<segmentIndex>"`. It speaks them one after another with `QUEUE_FLUSH` for the current item and
`QUEUE_ADD` for the next one, so there is no gap. It reports `itemStarted { key }` for each item. The WebView keeps the
queue topped up:
- it starts with the rest of the current section (from the first visible sentence);
- it then appends whole following sections until at least `READ_ALOUD_LOOKAHEAD_CHARS` (20 000 characters, about 20
  minutes at 1×) are queued past the current item;
- it tops up again on every `needText` event, which native sends when fewer than 10 000 characters remain;
- the last section is appended with `endOfBook: true`.

If the queue runs dry before more text arrives, native pauses with reason `waitingForText`: the notification shows
"paused" and nothing is lost. The WebView then appends and resumes when it next runs.

**Rationale**: spec 022 research R1 / R3 found that Android may suspend the WebView with the screen off and that the
host reloads it if its renderer dies. A per-sentence round trip, which is what Desktop does, would stop reading in that
case. A queue held natively keeps reading for ≥ 20 minutes without JS, and in practice through the whole book,
because the WebView tops it up whenever it runs.

**Device check (T3)**: with the screen locked for 30 minutes on a book with short chapters, reading crosses ≥ 3
chapters without stopping. The check also records whether the WebView answered `needText` with the screen off.

**Alternatives considered**:
- Desktop's model (JS speaks one utterance, waits for `onEnd`): stops in background. Rejected.
- Sending the whole book at start: up to several MB of text over `postMessage`, and a long wait before the first word
  (SC-008: ≤ 2 s). Rejected; the look-ahead is enough.
- Native EPUB parsing: a second EPUB reader in Kotlin, and its sentence indices could differ from the page's. Rejected.

## R4 — Getting a section's sentences without displaying it

**Decision**: a new method on the EPUB renderer api, `getReadAloudSectionAt(spineIndex)`. It goes through the
renderer's existing `withSectionDocument`: the live document when the section is mounted, otherwise an off-DOM
`section.load()` that is unloaded afterwards. It applies the same `readAloudDataFor` (text walk + core
`segmentSectionText`). It returns `null` past the last section. The section's language comes from the same
`readAloudLang`.

**Rationale**: the off-DOM document is the same XHTML, and the text walk skips `head` / `script` / `style` / `svg`, so
the segment indices match the ones of the rendered section. Search and excerpts already load sections this way.
**Guard**: when a section is displayed, the store compares its live segment count with the queued one. If they differ,
the cursor falls back to the first visible sentence, so a wrong index is never painted.

## R5 — Pause, resume and speed with an engine that cannot pause

**Decision**: Android TTS has no pause. **Pause** = `stop()`, keeping `{ key, wordOffset }`, where `wordOffset` is the
last `onRangeStart` start (API 26+, the app's floor is above). **Resume** = speak the rest of that item from `wordOffset`
(snapped back to the word start), then the queue as before. A **speed** change takes effect at once: the current item is
re-spoken from its word offset at the new `setSpeechRate`. Speed steps are the computer's `READ_ALOUD_RATES`
(0.75 · 1 · 1.25 · 1.5 · 2), and Android's rate 1.0 is the engine's normal speed.

**Rationale**: this meets the spec's "pauses and resumes at the same word", and it is the same approach as Desktop's
`resume()` fallback (re-speak from the last boundary).

**Device check (T2)**: Google TTS and Samsung TTS both deliver `onRangeStart`. If an engine never does, resume restarts
the sentence; this is recorded and accepted.

## R6 — Voices and the "no voice" choice

**Decision**:
- `readAloud.checkVoice({ lang })` calls `isLanguageAvailable(Locale.forLanguageTag(lang))`. `LANG_AVAILABLE`,
  `LANG_COUNTRY_AVAILABLE` and `LANG_COUNTRY_VAR_AVAILABLE` count as **a voice**: the same language in another region
  counts, as on the computer (FR-019). `LANG_MISSING_DATA` (listed, not downloaded) and `LANG_NOT_SUPPORTED` count as
  **no voice**.
- At start, no voice → the voice dialog (`MobileReadAloudVoiceDialog`, chrome layer `readAloudVoice`) with "Open voice
  settings" and "Read with the default voice" (FR-019).
  - **Open voice settings** = `readAloud.openVoiceSettings()`: intent `com.android.settings.TTS_SETTINGS`, falling back
    to `TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA`.
  - When the app returns to the foreground, the dialog checks again; if a voice is now there, it closes and reading
    starts.
- **Read with the default voice**: `start` gets `voice: 'default'`, and native uses `tts.defaultVoice`. The choice is
  remembered for that book and language until the book is closed (session only).
- **A later section in another language with no voice**: reading goes on in the default voice and a toast says so once
  per language, as Desktop does. The dialog appears only at the start, because it cannot interrupt listening with the
  screen locked.
- **No TTS engine at all** (`readAloud.engine()` → `available: false`) and **module missing** (Expo Go, an older binary,
  iOS): the `speech` tool reports `unavailable` in the Tools panel. With no engine, it also offers the fix "Open voice
  settings" (020-1 `MobileToolFixDialog`); with no module, there is no fix.

## R7 — Audio focus, calls and headphones

**Decision**: native requests `AUDIOFOCUS_GAIN` with `AudioAttributes(USAGE_MEDIA, CONTENT_TYPE_SPEECH)` and
`setWillPauseWhenDucked(true)`. The same attributes go to `TextToSpeech.setAudioAttributes`.
- `LOSS` (another app's music / video) and `LOSS_TRANSIENT` (a call, a voice assistant) lead to **pause** with reason
  `focusLost`. Regaining focus does **not** resume (spec edge case: "does not resume by itself"). This differs from the
  audiobook's ExoPlayer, which resumes after a transient loss.
- `LOSS_TRANSIENT_CAN_DUCK` (a message chime, a navigation prompt: the other app only asks for lower volume) leads to
  **pause** with reason `ducked`: lowering a speaking voice under another voice is not understandable, so we pause. On
  `GAIN`, reading **resumes by itself** if the pause reason is still `ducked`, meaning the reader did not pause, stop or
  restart meanwhile (spec clarification 2026-12-04). Without this, every message chime would stop reading for good.
- `ACTION_AUDIO_BECOMING_NOISY` (headphones unplugged, Bluetooth disconnected) → pause with reason `noisy`.
- `USAGE_MEDIA` puts loudness on the media volume, so the phone's volume keys work (FR-019d).

**Device check (T4)**: an incoming call, another app's music, and unplugging headphones each pause, and nothing
resumes by itself.

## R8 — Notification, lock screen and headset buttons

**Decision**: a Media3 `SimpleBasePlayer` (`ReadAloudPlayer.kt`) represents the read-aloud session to a `MediaSession`
that the existing `AudioPlayerService` publishes.
- Its state: `playWhenReady` / `STATE_READY`, or `STATE_BUFFERING` while waiting for text or the engine.
- Its metadata: title = book title, artist = author, subtitle = current chapter title (from the item batch), artwork =
  `covers/{bookId}.png`, as spec 022 does.
- Commands: `COMMAND_PLAY_PAUSE` (notification, lock screen, wired / Bluetooth play-pause) and `COMMAND_STOP`. ✕ is a
  custom `CommandButton` in `setMediaButtonPreferences` that ends Read Aloud like the strip's ✕.
- There are **no** next / previous / seek commands (FR-019f).
- Swiping a paused notification away ends Read Aloud (`ended { reason: 'dismissed' }`).
- Button labels come from the WebView (`start.labels`), so they follow the app language (FR-015).
- The notification disappears when the session ends (the service removes the session).

**One media service, two sessions**: starting Read Aloud pauses a playing audiobook. The WebView does this with the
shared audio store's `pause()`, Desktop's `pausePlayingAudiobook` rule from spec 018. While Read Aloud is on, the
controller removes the audiobook session from the service and adds it back when Read Aloud ends, so only one media
notification shows. The audiobook session itself is kept.

**Device check (T5)**: the notification layout on both reference phones, the lock screen, headset play / pause, and
✕.

**Notification permission**: none requested. Media-session notifications are exempt on Android 13+ (spec 022 research
R7).

## R9 — Following the reading in the WebView

**Decision**:
- On `itemStarted { key }` the phone store calls the renderer's `setReadAloudCursor({ spineIndex, index })`. This is
  the computer's follow: one page turn, or a jump when far away. The reading position is then saved by the normal
  relocation path.
- On every `lifecycle { state: 'active' }` and after a WebView reload, the store asks `readAloud.state()` and moves the
  cursor to the current key. Events missed while the WebView was suspended are never replayed one by one.
- **Text laid out again** (font size, margins, rotation; spec edge case): the cursor keeps its `{ spineIndex, index }`.
  The renderer repaints the mark on `rendered`, as on Desktop, and the next `itemStarted` brings the sentence back into
  view through `setReadAloudCursor`. Nothing restarts.
- **Accepted limitation**: if the app is killed while the screen is off and the WebView never ran meanwhile, the book
  reopens at the last place the WebView showed, not at the last spoken sentence. Recording an EPUB position needs the
  renderer, and a native checkpoint like spec 022's would need a CFI per sentence. This is noted and not built.

## R10 — A page turn by hand while reading (scenario 3)

**Decision**: every navigation the reader makes is reported to the phone store as `userNavigated()`, and the store
restarts reading from the first visible sentence of the new place (`getReadAloudSegments('fromPosition')`). It flushes
the native queue and keeps playing, or stays paused if it was paused. The navigations are:
- a swipe or edge-tap turn,
- the slider,
- a TOC, bookmark, mark or search jump,
- in Scroll view, a scroll that ends (after 600 ms of rest) with the spoken sentence off screen.

Page turns made by the read-aloud cursor itself go through the renderer, not through the surface, so they never count.

For the Scroll view rule, the renderer gets one more optional method, `isReadAloudCursorVisible?(): boolean`. It sits
next to `setReadAloudCursor` and uses the existing `readAloudSegmentPlacement` (`'visible'` → true). Desktop does not
call it.

Desktop keeps its own rule: it jumps back to the spoken sentence (parent FR-017).

## R11 — The read-aloud strip and the page area

**Decision**:
- `MobileReadAloudStrip` is shown while the phone store's status is not `idle`.
- It contains: play / pause, the speed step (a tap cycles 0.75× → 1× → 1.25× → 1.5× → 2× → 0.75×), and ✕. Every
  control is ≥ 44 × 44 pt and named (parent FR-016).
- It sits just above the bottom safe area, outside the chrome layers, and never auto-hides (FR-019b). When the bottom
  bar is shown, the strip sits above it.
- Its height is reserved from the page area through the CSS variable `--phone-read-aloud-inset`, added to the reading
  container's bottom padding. This is one relayout at start and one at stop, so the marked sentence is never under it.
- Swipe page turns stay allowed: the strip is not a layer.

## R12 — Read Aloud is not the active tool (FR-019e)

**Decision**: the `speech` tool stays `kind: 'action'` in core `PHONE_TOOLS` and becomes `shippedOnPhone: true`.
- A tap on its row closes the Tools panel and **starts Read Aloud**. It does not dispatch `tool-pick`.
- If Read Aloud is already on, the row reads "Stop reading aloud", and a tap stops it.
- The chrome reducer's `activeTool` is untouched, so a Mark text or Draw tool keeps working while listening. Both the
  chip and the strip can be shown.
- A long-press does nothing more: the tool has no options, since speed is on the strip.

## R13 — Where the phone logic lives (no copy of the computer's)

**Decision**:
- **Pure rules** go in core `app-models/phone-read-aloud.ts`: item keys, look-ahead planning, the status reducer over
  native events, the rate cycle, the voice decision, and the restart decision after navigation. They are tested with
  vitest.
- `READ_ALOUD_RATES` moves to core. The Desktop store re-exports it, so its behaviour and import path are unchanged.
- **State** goes in a zustand store `screens/Reader/phone/logic/phoneReadAloudStore.ts`. The reason is recorded in
  `specs/008-shared-core-architecture/contracts/phone-ui.md`: Desktop's `readAloudStore` drives an engine one
  utterance at a time from JS, while the phone drives a native queue that must keep reading with the WebView suspended.
- **Shared with Desktop and not copied**: the renderer API (`getReadAloudSegments`, `setReadAloudCursor`, and the new
  `getReadAloudSectionAt`), the core segmentation, the rates, the i18n texts where wording matches, and
  `pausePlayingAudiobook`.
- **Engine access**: the platform adapter `@app/platforms/readAloudEngine`. `readAloudEngine.native.ts` re-exports
  `platforms/native/bridge/read-aloud-engine.ts` (host requests + `readAloud` host events). `readAloudEngine.electron.ts`
  exports `null`, because Desktop never uses it; this follows the `audioElement.*` pattern of spec 022.

## R14 — Resource use (RAM, CPU) and build cost

**Decision / figures** (estimates, measured in T6):
- **Runtime, phone**: the TTS engine runs in its own process (Google TTS: about 50–150 MB, outside our app). Our
  additions are the queue (≤ 200 000 characters, under 1 MB), one off-DOM section at a time while topping up (a few MB,
  released after use), and the Media3 session (already loaded for audiobooks).
- **No CPU work while paused**: no timers run while paused, and the native controller only reacts to engine callbacks.
- **Build machine**: a Gradle build of the app with the native module uses about 4–6 GB of RAM. A real phone over USB is
  recommended over an emulator on 8 GB machines. The Kotlin unit tests (JVM) run without a device.
