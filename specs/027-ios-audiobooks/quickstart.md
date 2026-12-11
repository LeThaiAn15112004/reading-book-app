# Quickstart: checking 027 on the iOS Simulator

Results go to `device-results.md` (create it on the first run), each line marked **verified on Simulator** or
**not verified on hardware** (FR-021). No physical iPhone is available (clarification 2026-12-11).

## Prerequisites

- Xcode 26.2, iPhone 16 Simulator on iOS 18.6 (and once on 26.2); ≥ 15 GB free disk for the first iOS build.
- Local, uncommitted: `features.iosAudiobooksEnabled` not needed (development build turns iOS audiobooks on, R8);
  `features.audiobookZipImportEnabled = true` for the ZIP parts.
- Fixtures: the ZIPs used for spec 026 (`Test Book MP3.zip`, `Spoken Book.zip`, `Unsafe.zip`) and one file per format
  (mp3, m4a, m4b with chapters, aac, wav, flac, ogg, opus), added to the Simulator with
  `xcrun simctl addmedia` or dragged into Files → On My iPhone.

## Build and run

```bash
npm run ios
```

## Checks

1. **Gate (release behaviour)**: build once with `--configuration Release`; pick an MP3 → refused before copy with
   "not available on iPhone yet"; Import menu has no "Audiobook ZIP" (SC-010).
2. **Formats** (dev build): each fixture imports or is refused; mp3 / m4a / m4b / aac / wav / flac import and play,
   pause, resume, seek; ogg / opus refused with a reason (SC-008). Record which may move to `verified` on iOS.
3. **Player**: open the m4b: chapters listed, chapter jump, speed (voice pitch natural), skip lengths, Book / Chapter
   scope, sleep "end of chapter" and "1 min" with the app in the background (`Home`).
4. **Background**: play, press Home, wait 5 min: audio continues; Control Center → Now Playing shows cover, title,
   chapter, position; its play / pause / skip / scrub act (Simulator); lock-screen / headphones / call / unplug:
   **not verified on hardware**.
5. **Progress after termination**: play, Home, `xcrun simctl terminate booted com.anle.readmate`, relaunch, open the
   book: resumes within 5 s (SC-003 Simulator part).
6. **Multi-chapter**: import `Test Book MP3.zip` (order 1, 2, 10; `__MACOSX` ignored; cover), open, play across a
   chapter boundary with the app in the background: gap < 1 s (measure from the native log lines), next / previous
   chapter from Control Center.
7. **ZIP safety and cleanup**: `Unsafe.zip` refused with the Android message; cancel an import of a large ZIP → no
   book, `zip-import/` empty; terminate during an import → next launch: no half book, "did not finish" message.
8. **Notes and removal**: Notes in two chapters, cross-chapter jump; remove the book while it plays → playback stops,
   Now Playing cleared, its folder gone.
9. **Android unchanged**: `npm run mobile:test`, `npm run sdk:test`; re-run the spec 026 Android run-2 table on the
   emulator (SC-009).
