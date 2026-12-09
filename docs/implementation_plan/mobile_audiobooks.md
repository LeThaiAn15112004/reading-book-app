# Audiobooks on the phone (spec 022)

Spec, plan, research and contracts: `specs/022-mobile-audiobooks/`. This page is the map of what was built, the
decisions in short, and the device results (to be filled by the device tasks).

Scope: **single-file** audiobooks on Android (MP3, M4A, M4B, AAC, WAV, FLAC, OGG, Opus, each offered in a release build
only once `verified` on the reference phones). No ZIP / multi-track books, no transcription and no floating mini
player on the phone. iOS: the module has a stub that answers `NOT_AVAILABLE_ON_PLATFORM`.

## How it fits together

```
shared UI (WebView)                                   React Native host                 native (Kotlin)
audioPlayerStore ── createAudioElement() ─┐
  (screens/AudioBook/logic, unchanged     │ @app/platforms/audioElement
   rules; one listening session)          ├─ .electron.ts → new Audio()  (Desktop)
                                          └─ .native.ts   → NativeAudioElement ──postMessage──► host `audio.*` ──► AudioPlayerModule
                                                              (bridge/native-audio-element.ts)    (host/audio-service.ts,   AudioPlayerService
                                                              ◄────── host event `audio` ◄────────  audio-player-port.ts)    (Media3 ExoPlayer +
                                                                                                                           MediaSession, sleep
bridge/audio-checkpoint.ts ◄── audio.takeCheckpoints / ackCheckpoint ◄── {documents}/audio-checkpoint.json ◄── CheckpointWriter
```

No audio byte and no file path crosses `postMessage`: the native player opens `books/{uuid}/file` itself from the
book id. Tags, chapters and the cover are parsed in the WebView by `music-metadata` over ranged reads of the local
server (only the bytes the parser asks for).

## File map

| Area | Files |
|---|---|
| Core (pure) | `source/core/src/audio/audio-formats.ts` (`PHONE_AUDIO_PLAYBACK_STATUS`, `phoneAudioPlaybackStatus`), `audio-probe.ts` (acceptance on the parser's container + codec), `audio-progress.ts` (`audioProgressPatch` with an explicit stamp), `audio-bookmarks.ts` (`canAddAnotherNote`, `MAX_AUDIO_BOOKMARKS`), `audio-chapters-map.ts` (`mapParsedChapters`) |
| Native module | `source/app/platforms/native/modules/audio-player/android/…/readmate/`: `AudioPlayerModule.kt` (JS API), `AudioPlayerService.kt` (`MediaSessionService`, foreground `mediaPlayback`), `AudioPlayerController.kt` (session rules: open / attach / replace / close / `closeIfBook`), `AudioProbe.kt`, `CheckpointWriter.kt`, `SleepTimer.kt`, `SkipMapping.kt` + `SkipForwardingPlayer.kt` (headset / notification skip lengths). Tests: `CheckpointWriterTest`, `SleepTimerTest`, `SkipMappingTest` |
| Host | `host/audio-service.ts` (validation, `audio.*` requests, event `audio`), `host/audio-player-port.ts` (the module behind a port; `closeIfBook`), `host/file-service.ts` (`beforeRemoveBook`), `host/host-runtime.ts` (wiring; the ads service reads "audio playing" from the same events) |
| Bridge (WebView) | `bridge/native-audio-element.ts` (`NativeAudioElement` = `AudioElementLike`, attach, `readNativeAudioState`), `bridge/audio.ts` (`getChapters`, `getTracks` = `[]`, Notes), `bridge/audio-checkpoint.ts` (reconciler), `bridge/audio-details.ts` (ranged `music-metadata`), `bridge/import-audio.ts` (import branch: native copy + digest → probe → details → acceptance → cover → one row), `stores/overlay-store.ts` (`saveAudioProgress` with a stamp, `getAudioBookmarks` / `saveAudioBookmarks`) |
| Platform adapter | `source/app/platforms/audioElement.{electron,native}.ts` + `audioElement-types.ts` (`createAudioElement`, `audioSource`, `setAudioSessionInfo`, `readAudioHostState`) |
| Shared store | `screens/AudioBook/logic/audioPlayerStore.ts`: `createAudioElement()` instead of `new Audio()`; optional native hooks (`setSleep`, `onSleepFired`, `onSessionEnded`) used only when the element has them — Desktop behaviour unchanged (`spike:audio:store`) |
| Phone UI | `screens/AudioBook/phone/MobileAudioBookScreen.tsx` (lazy in `ReaderRoute`), `phone/components/PhoneAudioSheets.tsx` (Chapters, Speed, Options), `PhoneSleepSheet.tsx`, `PhoneNotesSheet.tsx` (+ `PhoneNoteMenuSheet`), `phone/logic/phoneAudioSheetStore.ts`, `sleepCountdown.ts`, `attachNativeSession.ts`; `screens/AudioBook/logic/phoneMediaSession.ts` (notification metadata, chapters, translated labels); `screens/AudioBook/components/AudioNoteCard.tsx` (shared with Desktop's sidebar); `components/audio/PhoneNowPlayingBar.tsx`; Library marker `screens/Library/components/book/AudiobookMarker.tsx`; CSS in `styles/phone.css` (`.phone-audio-*`) |
| Texts | `source/core/src/i18n/catalogue/{en,vi}/audiobook-player.ts` (`phone.*`), `import.ts` (audio refusals) |
| Tests | `source/app/platforms/native/tests/audio-*.test.ts` (service, element, checkpoint, notes, player store on the native element, session), `import-audio.test.ts`, core `tests/audio/*` |

## Decisions (research R1–R14, in short)

| | Decision |
|---|---|
| R1 | A local Expo module on AndroidX Media3: one `ExoPlayer` inside a `MediaSessionService` (foreground type `mediaPlayback`). |
| R2 | Tags / chapters / cover read in the WebView with `music-metadata` over ranged reads of the local server — never the whole file. The native probe proves the file plays and gives the duration; it never decides the format. |
| R3 | Two writers, one rule set: the store saves in the foreground as on Desktop; the native player writes a checkpoint file (atomic, every 5 s while playing and at once on pause / seek / rate / end / sleep / session end); the WebView reconciles it at boot, on foreground and before `getAudioProgress` (newer only, acknowledged by `updatedAt`, one run at a time). |
| R4 | The sleep timer runs in the native service (`at` an epoch time, or at a `position`); the store only shows it. |
| R5 | Media3 session: title / author / current chapter / cover on the notification and lock screen; skip back, play / pause, skip forward with the listener's own lengths; headset buttons mapped the same way. |
| R6 | Audio focus and "becoming noisy" handled by ExoPlayer (`USAGE_MEDIA`, `CONTENT_TYPE_SPEECH`). |
| R7 | `POST_NOTIFICATIONS` is never requested (media-session notifications are exempt); with notifications off the player shows a hint. |
| R8 | A phone playback status per format (`verified` / `pending`), separate from Desktop's; release builds offer only `verified`, development builds also `pending` for the device check. |
| R9 | The shared store reaches the native player through the platform adapter `@app/platforms/audioElement` — no second store. |
| R10 | A separate phone player screen, lazy-loaded by `ReaderRoute`; sheets for Chapters, Speed, Sleep, Notes, Options. |
| R11 | The native session survives a WebView reload; at boot the UI asks `audio.state` and re-attaches (same session, no restart). |
| R12 | Large files: nothing new in the byte path (native copy + digest of spec 016; ranged reads for details). |
| R13 | The probe's duration is stored as `metadata_json.durationSeconds`; the phone Library shows an audiobook marker (icon + text) and the duration; "Read again" restarts the listening position. |
| R14 | `audiobooks` available on the phone; `audiobookZipImport`, `audiobookTranscription`, `miniPlayer` unavailable. |

## Rules not to "simplify"

- Removing a book: the host's `files.removeBook` ends the native session of that book (`closeIfBook`) before removing
  the files, so a removal from anywhere never leaves a notification playing a deleted file.
- The 501st Note is refused by the phone screen with the limit message; the shared store keeps Desktop's single-file
  behaviour.
- The "Now playing" bar sits in the layout flow between the content and `PhoneNav`: the content shrinks, nothing is
  covered, and there is never an ad in it.

## Device results

To be filled by the device tasks (T006, T045, T059, T065, T071, T078, T079): formats verified per reference phone,
background / lock screen / headset / interruption behaviour, Notes, the session across the app, the release-build
quickstart D1–D10 and the first-use test of SC-008.

| Task | Result |
|---|---|
| T006 (choose the two reference phones) | not done yet — the user picks them |
| T045 (US1 on device) | not run yet |
| T059 (US2 on device) | not run yet |
| T065 (US3 on device) | not run yet |
| T071 (US4 on device) | not run yet |
| T078 (formats) | not run yet — every format still `pending` |
| T079 (release quickstart + SC-008) | not run yet |
