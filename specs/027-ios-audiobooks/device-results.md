# Device results: 027 — Audiobooks on iPhone

- Mac: Xcode 26.2 (17C52); Simulator iPhone 16 — runtimes iOS 18.6 and iOS 26.2 available.
- **No physical iPhone** (clarification 2026-12-11): every criterion is "verified on Simulator" or
  "not verified on hardware" (FR-021).

## Setup — 2026-12-11

- T001: free space on the data volume 12 GB; no Xcode DerivedData for the app and `ios/build` is 0.8 MB, so nothing to
  clean. Below the 15 GB the quickstart asks for: builds are watched for space.
- T002 baseline (from the code, not from a separate build, to save a full iOS build and disk): picking an audio file on
  iPhone copies it, then `audio.probe` answers `NOT_AVAILABLE_ON_PLATFORM` (stub `AudioPlayerModule.swift`) and the
  import is refused as not playable; with the local ZIP switch on, Import → Audiobook ZIP is offered and `zip.*` refuses
  (`zip.available` false: no iOS `ReadmateZipExtract`).

## Single-file audiobooks on the Simulator (T024, part of T030) — 2026-12-11

Simulator iPhone 14 Plus, iOS 18.6, Debug build (development build → audiobooks on, `pending` formats offered). Files
made by real encoders (ffmpeg): `Long Spoken.m4a`, `Long Book.m4b`, `Long Adts.aac`, `Long Wave.wav`, `Long Flac.flac`
(≈ 114 s each), `Opening.mp3` (20 s). All six picked in ONE multi-select from Files → "On My iPhone/Readmate Test".

| Format | Import (probe + duration) | Play | Pause | +30 s / −15 s | Position saved → restored |
|---|---|---|---|---|---|
| M4B | ✅ 1:54 | ✅ | ✅ | ✅ 0:12→0:42→0:27 | ✅ 0:27 on Continue reading, Resume opens at 0:27 |
| WAV | ✅ 1:54 | ✅ | ✅ | ✅ (+30 → 0:35) | ✅ 0:35 / 31 % on the card |
| MP3 | ✅ 0:20 | ✅ | ✅ | ✅ +30 clamps to the end; Play after the end restarts at 0 | — |
| FLAC | ✅ 1:54 | ✅ | ✅ | ✅ (+30 → 0:35) | ✅ 37 % on the card |
| M4A | ✅ 1:54 | ✅ | ✅ | ✅ (+30 → 0:35) | — |
| AAC (ADTS) | ✅ 1:52 | ✅ | ✅ | ✅ (+30 → 0:35) | — |

- Background (T030, Simulator): Home pressed while the MP3 played; audio went on in the background and reached the end
  (0:20) before the app was brought back. The checkpoint file `Documents/audio-checkpoint.json` holds one entry per
  book with position / duration / rate.
- Formats stay `pending` in `PHONE_AUDIO_PLAYBACK_STATUS.ios` (Simulator evidence only; `verified` needs the user's OK).

### Bugs found and fixed during this run

1. **The WebView could not tell it was a development build** — the phone UI is always a production Vite build, so
   `import.meta.env.DEV` is false on the device: audio import was refused on iPhone even in a Debug build. The host now
   sends `development: __DEV__` in the boot values (`host/protocol.ts`, `host/host-runtime.ts`); the bridge turns on
   iPhone audiobooks and `pending` formats from it (`bridge/index.ts`). A release build sends `false`.
2. **Every single-file book was "not playable"** — the copy is `books/{id}/file` (no extension) and AVFoundation picks
   the container from the extension. New `AudioSniff.swift` reads the first bytes (ID3 → MP3 / ADTS, `ftyp`, RIFF/WAVE,
   `fLaC`, `OggS`, MPEG / ADTS sync) and both the probe and the player pass `AVURLAssetOverrideMIMETypeKey` (iOS 17+;
   the target is 18.2). Chapter files keep their extension and get no override. Check: `tests/sniff-checks.swift`
   (also on the real fixtures with `READMATE_AUDIO_FIXTURES=<dir>`).
3. **Play did nothing, then "Couldn't open this book"** — the Swift session id was `UUID().uuidString` (UPPERCASE); the
   host / bridge send it back lowercase, so every command answered `NO_SESSION` and every event was dropped. Now
   `.lowercased()`, as Android's `UUID.toString()` and the iOS Read Aloud module already do.

### Seen, not part of this spec

- The iOS WebView zooms on a double tap (the phone `index.html` viewport has no `maximum-scale` / `user-scalable=no`;
  Android's WebView does not zoom). Happens on every screen, not only the player.

## Audiobook ZIP on the Simulator (part of T033 / T038) — 2026-12-11

- `Test Book MP3.zip` (3 MP3 + `cover.jpg` + `__MACOSX`): preview opened from the ordinary "+" picker — 3 tracks in
  natural order (1, 2, 10), `__MACOSX` shown as archive metadata and not selectable, cover picked → Import 3 chapters →
  background job → "Audiobook added", 3 audio files listed; the book appears with the ZIP's cover. ✅
- Playback: "Track 1 of 3" plays; at the end of chapter 1 it moves on by itself to "Track 2 of 3" and keeps playing
  (gap not measured). ✅
- `Unsafe.zip`: refused before anything is extracted — "This archive contains unsafe file paths, so it was not
  opened." ✅

## More Simulator checks — 2026-12-11 (evening)

| Check | Result |
|---|---|
| Multi-track resume after a restart | ✅ "Continue reading" → Resume reopened "Track 2 of 3" at 0:13 |
| Auto-advance 2 → 3, end of book | ✅ moves on by itself; stops at the end of track 3 |
| Single-file resume after the app is killed while playing (`simctl terminate`) | ✅ Long Flac played 0:42 → about 0:49, killed; DB 49.4 s; reopened at 0:49 |
| Remove a multi-track book | ✅ after fix 5 below — "Remove audiobook?" ("its 3 chapter files…"); folder `books/{id}/`, the `books` row, 3 `book_audio_chapters` rows and the cover all gone |
| Now Playing (Control Center) | ⚠️ the Simulator's Control Center shows no media tile, so the controls cannot be checked here. The MediaRemote log shows duration / elapsed / rate set, but **the title is empty** (see open item 1) |
| T016 gate | ✅ `tests/ios-audiobook-gate.test.ts` (8) passes; `iosAudiobooksEnabled` stays `false`. A Release Simulator build was not made |

### Fixed in this run

4. **Opening a book from the grid showed 0:00 and saved 0 over the saved position** (Long Book 27.8 s → 0, Long Wave
   35.5 s → 0; the native player had seeked correctly, as its checkpoint showed). iOS answers `open` with "opening" and
   sends `ready` later; in `bridge/native-audio-element.ts` the first `state` event fired `loadedmetadata` (where the store
   restores the position), then set the element's position back to the event's 0, and on iOS the `seek` reply arrives
   before AVPlayer's seek completes, so `seeked` saved 0. Now the first metadata event does not overwrite a seek made by
   a `loadedmetadata` listener. Test: `native-audio-element.test.ts` "iOS order…" (the fake can now answer "opening"
   and send the seek's `state` after the reply); it fails without the fix (0 instead of 35). Android's order (snapshot
   already `ready`) is unchanged.
5. **"Remove from library" did nothing for a multi-track book on the phone** (Android too — spec 026): `PhoneBookSheet`
   always offered the plain removal, which the host refuses for a multi-chapter book (`ok: false`, no message). The
   sheet now offers "Remove audiobook…" when `chapterCount` is set, as `BookItemMenu` does on the computer.

### Open (found in this run, not fixed)

1. **Lock screen / Control Center show no title, author, cover or chapter, on iOS and Android**: nothing in the shared UI
   calls `setAudioSessionInfo` (`platforms/audioElement.*`), so the native session gets `metadata { title: '' }`. Spec
   022 T054 planned it ("push title / author / hasCover / chapters …") but no caller exists.
2. **The phone player has no sleep timer and no Notes**: `MobileAudioBookScreen` + `PhoneAudioSheets` offer speed,
   Chapters and Listening options only. The native sleep timer exists (`setSleep`) but nothing in the phone UI reaches
   it, so T030 (sleep) and T039 (Notes) cannot be run on the phone UI as it is.
3. **The Chapters sheet says "No chapters" for a multi-track book** — tracks are not listed there; there is no
   previous / next track control in the phone player (only auto-advance).
4. The iOS WebView also zooms in when the search field gets focus (input font under 16 px) — same family as the
   double-tap zoom above.
5. Ads are on in the committed `ads.config.json` (`enabled: true`, commit 1fc38c4): an interstitial test ad opened when
   leaving a book, and a tap on it opened Safari.

## Not run yet

ZIP cancel, `Spoken Book.zip` (M4A chapters), Read Aloud hand-over, Release Simulator build. Hardware-only items
(headphones, real lock screen and Control Center, interruptions by calls) stay "not verified on hardware".
