# Quickstart: validating phone audiobook ZIP import

## Prerequisites
- Android emulator or device; `features.audiobookZipImportEnabled = true` **locally only** (never committed).
- Fixtures (create once, keep out of git): `ok.zip` = `1.mp3`, `2.mp3`, `10.mp3` (≈ 20 s each), `cover.jpg`, `__MACOSX/._1.mp3`, `notes.txt`;
  `big.zip` = 20 MP3 ≈ 500 MB; Desktop's malicious fixtures from `spike:audio:zip`.
- Push fixtures: `adb push ok.zip /sdcard/Download/`.

## Automated checks (every phase)
```bash
npm run sdk:test
```
```bash
npm run mobile:test
```
```bash
npm run mobile:typecheck && npm run mobile:typecheck:web
```
```bash
npm run check:boundaries && npm run check:build-split
```
Desktop unchanged: `npm run spike:audio:zip`, `spike:audio:zip-import`, `spike:audio:zip-store` stay green.

## Device scenarios (`npm run android`)
- **A-1** Multi-chapter fixture book (dev seed) plays ch.1, auto-advances to ch.2 (gap < 1 s), resumes ch.2 at the saved second after an app kill.
- **A-2** Notification next / previous switch chapters; single-file book unchanged.
- **B-1** Import → Audiobook ZIP → `ok.zip`: tracks 1, 2, 10; cover proposed; junk + `notes.txt` ignored with reasons.
- **B-2** Each malicious fixture refused with Desktop's message; preview cancel leaves `zip-import/` empty (`adb shell run-as <pkg> ls files/zip-import`).
- **C-1** Import ≥ 2 tracks → one book, chapters in order, cover, plays (A-1).
- **C-2** Same ZIP again → "already in the library" + Open.
- **C-3** Cancel mid-extraction and kill mid-extraction → after restart no book, no `.partial` folder, "did not finish" notice once.
- **C-4** One selected track → ordinary single-file audiobook.
- **C-5** `big.zip`: preview < 10 s, import < 2 min, app memory flat (Android Studio profiler).
- **D-1** Notes in ch.1 and ch.3, grouped by chapter, jump across chapters; Notes on a single-file book.
- **D-2** Remove the multi-chapter book → folder, cover, rows gone; storage freed.
- **D-3** Background playback across a chapter boundary with the screen off: measure the gap (research R8 risk).
