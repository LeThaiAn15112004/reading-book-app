# Quickstart: validating 020-6 — Read Aloud (every text format)

## Automated checks (repository root)

```bash
npm run sdk:test            # incl. phone-read-aloud (keys, look-ahead, rate cycle, voice decision, reducer, restart), tools
npm run mobile:test         # incl. host read-aloud service on a fake port, bridge engine event contract
npm run mobile:typecheck && npm run mobile:typecheck:web
npm run typecheck           # Desktop still compiles: renderer addition is optional, READ_ALOUD_RATES re-exported
npm run lint
npm run check:boundaries && npm run check:platform-adapters && npm run check:build-split
```

Kotlin JVM unit tests of the module, with no device:
`cd android && ./gradlew :audio-player:testDebugUnitTest`. They cover the queue, resume offset, focus decisions
and argument parsing.

Desktop regression: `npm run spike:reader:toolbar` passes unchanged, and Desktop Read Aloud is unchanged by hand (menu,
both modes, speed, volume).

## Build for the device

`npm run android` builds the native app with the module; Expo Go cannot run it. Use a real phone over USB. Allow about
4–6 GB of RAM for Gradle, and skip the emulator on 8 GB machines.

## Device trial FIRST (parent FR-023, research R2) — reference mid-range Android phone, Google TTS

| # | Steps | Pass when |
|---|---|---|
| T1 | EPUB in English, Page view; start Read Aloud mid-page; listen across 2 page ends and 1 chapter end; same in Scroll view | The spoken sentence is marked each time within ≤ 300 ms of it starting; the page turns to keep it visible; no visible stutter |

Record the result (passed / fallback used) in `spec.md` (parent SC-011) before building the rest. If it fails, set the
phone store's `markSentence` to false (research R2): the page still follows.

## Device checks

| # | Steps | Pass when | Spec / research |
|---|---|---|---|
| T2 | Pause mid-sentence from the strip, wait 10 s, resume; repeat with Samsung TTS | Resumes at the same word (± 1 word) on both engines | Independent Test, R5 |
| T3 | Book with short chapters; start; lock the screen for 30 min | Reading continues through ≥ 3 chapters; record whether `needText` was answered with the screen off | Sc. 4, R3 |
| T4 | While reading: receive a call; play music in another app; unplug wired headphones / turn off Bluetooth headphones; receive a message with a chime (e.g. a chat app); start a navigation prompt | Call, music, headphones: each pauses and nothing resumes by itself after it. Chime / prompt: reading pauses and resumes by itself right after the sound | Edge cases, FR-019b, R7 |
| T5 | Screen locked: notification and lock screen show the title, cover, chapter, play / pause and ✕; press headset play / pause twice; press ✕ | Shown as listed; headset pauses and resumes; ✕ ends reading, the strip is gone after unlock, and the notification goes | FR-019f, R8 |
| T6 | `adb shell dumpsys meminfo <package>` before / during 10 min of reading | App PSS grows by < 30 MB; no growth across chapters | R14 |

## Device pass (one EPUB in Vietnamese, one in English)

| # | Steps | Expected | Spec |
|---|---|---|---|
| 1 | Open the English EPUB mid-chapter → Tools → Read aloud | Panel closes; reading starts at the first visible sentence within 2 s; the strip shows Pause · 1× · ✕; the chip is unchanged | Sc. 1, SC-008, FR-019e |
| 2 | Tap the speed until 1.5×; close and reopen the book; start again | 0.75 → 1 → 1.25 → 1.5 steps apply at once; 1.5× is remembered; no volume control anywhere | FR-019d |
| 3 | Turn the page by hand (swipe), then use the slider, then a TOC entry | Each time reading restarts from the first sentence of the new place | Sc. 3, R10 |
| 4 | Pick Highlight while listening and mark a sentence | Reading goes on; the mark is made; the strip and the Highlight chip both show | FR-019e, edge case |
| 5 | Bars shown, then hidden after 4 s | The strip stays visible; the marked sentence is never under the strip | FR-019b |
| 6 | Remove the Vietnamese voice (TTS settings), open the Vietnamese EPUB → Read aloud | Nothing spoken; the dialog names Vietnamese and offers both choices | Sc. 2, FR-019 |
| 7 | In the dialog → Open voice settings → install the Vietnamese voice → back to the app | The dialog closes by itself and reading starts in the Vietnamese voice | FR-019, R6 |
| 8 | Repeat 6 → Read with the default voice | Reading starts in the default voice; not asked again until the book is closed | FR-019, R6 |
| 9 | While an audiobook plays (spec 022), start Read Aloud; then press ✕ | The audiobook pauses; one notification only (Read Aloud); after ✕ the audiobook's notification comes back, paused | R8 |
| 10 | Open a text PDF, a TXT and a Markdown book → Tools → Read aloud; on each, listen across a page / block end and turn by hand once | Read aloud is listed; it starts at the first visible sentence, marks it, follows, and restarts from the new place after the turn | FR-019a, R16 – R19 |
| 10b | Open a scanned PDF (no text layer) → Tools → Read aloud | "Nothing to read here"; nothing is spoken. A PDF with some scanned pages: those pages are skipped | FR-019a, R17 |
| 11 | Close the book while reading | Reading stops; the notification goes | FR-019b |
| 12 | Switch the app to Vietnamese; repeat 1 and 6 | Every text, label, notification button and accessible name is in Vietnamese | Parent FR-015 |
| 13 | TalkBack on: move over the strip | Each control is announced with its name and state | Parent FR-016 |

## Computer pass — every text format (FR-019g, research R20 / R21)

| # | Steps | Expected |
|---|---|---|
| D1 | A text PDF, a TXT and a Markdown book: toolbar Audio → "Read what is visible" | Reads the visible sentences only, each marked, then stops |
| D2 | Same books → "Read on from here" for 2 minutes | Reads on across pages / blocks; the marked sentence stays on screen; speed and volume apply at once |
| D3 | PDF in Page view and in Scroll view, zoomed in | The page follows the sentence in both views |
| D4 | TXT: type a letter while it reads | Read Aloud stops with "Reading aloud stopped"; nothing else changes |
| D5 | An EPUB: the same as before the change | Menu, both modes, speed, volume unchanged |
| D6 | An audiobook and a placeholder format | No Audio button |
