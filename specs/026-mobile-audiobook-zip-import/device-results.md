# Device results — spec 026 (Android)

## Run 1 — 2026-12-11, Android emulator `Medium_Phone_API_36.0` (sdk_gphone64_arm64, API 36), debug build

Build: `npm run android` (native rebuild with `modules/zip-extract`; `ZipEntryExtractor` present in the APK), Metro already
running on 8081. `features.audiobookZipImportEnabled = true` locally only. Driven with `adb` (tap / screencap / logcat).

Fixtures (generated, not committed; `make-zips.mjs` in the session scratchpad, built on
`electron/spikes/audio/zip-fixtures.mjs`):
- `Test Book MP3.zip`: `1 Opening.mp3`, `2 Middle.mp3` (deflated), `10 Ending.mp3` (deflated) — 766 silent MPEG frames
  ≈ 20 s each — `cover.jpg` (real 64×64 JPEG), `__MACOSX/…/._1 Opening.mp3`, `readme.txt`.
- `Spoken Book.zip` (3 spoken M4A from macOS `say`), `Unsafe.zip` (`../evil.mp3`) — pushed, not exercised (see below).

| Step | Result |
|---|---|
| "+" (Add file) offers `.zip` in the system picker | **Pass** — ZIPs selectable |
| B-1 preview of `Test Book MP3.zip` | **Pass** after fix below — "3 audio tracks detected", order 1, 2, 10, durations 0:19 from the phone's own player, `__MACOSX` entry "Archive-generated metadata"; ≈ 6 s from pick to preview |
| C-1 Import (3 tracks) | **Pass** — background job, "Audiobook added · 3 audio files imported", library 5 → 6 books, ZIP cover on the card, files `books/{id}/tracks/0000-….mp3` … `0002-….mp3`, `zip-import/` empty afterwards |
| A-1 open + play | **Pass** — "Track 1 of 3", cover, play |
| A-1 auto-advance | **Pass with a defect** — 1 → 2 and 2 → 3 advance by themselves; gap 2 → 3 measured ≈ **5.3 s** (end 12:50:23.2 → playing 12:50:28.5: close → open 2.2 s, open → play 1.9 s). SC-005 (< 1 s) **not met** on this emulator. On the FIRST advance (1 → 2) the new session was released ≈ 1.4 s after it started playing and the player showed track 2 paused at 0:00; not reproduced on the second run. |
| A-1 resume per chapter | **Pass** — after an app restart "Continue reading" → Resume opened track 2 (`0001-…`) |
| End of book | **Pass** — stops at track 3, 0:19 |
| B-2 `Unsafe.zip`, Spoken (M4A) ZIP, A-2 notification next / previous, C-2…C-5, D-1…D-3 | **Not run** — the emulator became unresponsive (low memory: 130 MB free, `lowmemorykiller … device is not responding`; app ANR "Input dispatching timed out" at 12:52; the app also had ANRs at 12:35 / 12:37, before this run). |

### Defects found

1. **Fixed** — `zip.stageArchive` crashed: `globalThis.crypto.randomUUID` does not exist on Hermes (the host). The host now
   uses `randomUuid()` (v4 format; `getRandomValues` when present, else `Math.random`); test `zip-service-uuid.test.ts`.
2. **Open** — the AdMob test banner (development build) covers the ZIP preview dialog's Import button and the job panel.
   The spec 023 hide-first rule hides the banner when a back-close layer opens; the ZIP dialog / job panel apparently do
   not register one on the phone.
3. **Open** — chapter-to-chapter gap ≈ 5 s (SC-005). Mostly WebView-side: retire element → `audio.close` → new element →
   `audio.open` → `audio.play`. Research R8 fallback: let the native session queue the next chapter file.
4. **Open, seen once** — after the first auto-advance the new chapter's native session was closed ≈ 1.4 s after it began
   playing. Suspect: a close of the retired element's session racing the new element's open. Needs a re-run with the
   `[DEBUG026]` host logging (removed again after this run).
5. **To check** — the job panel ("Audiobook added") looked see-through over the Library grid on the phone.

## Run 2 — 2026-12-11 (evening), same emulator after a cold restart, build with the fixes

The emulator was restored from an older snapshot (library = 1 EPUB, app from 11:18 without the ZIP code): the 13:50 debug
APK was reinstalled and Metro started again. No ad banner showed in this run (fresh ad-usage record), so the ad-hiding
fix is covered by code + unit tests, not by this run.

| Step | Result |
|---|---|
| B-1 `Spoken Book.zip` (3 × M4A, one deflated) | **Pass** — 3 tracks 0:07 each (whole-file probe), order 01, 02, 03, `folder.jpg` cover preview shown, Import button fully visible |
| Android Back on the preview dialog | **Pass** — dialog closes, `zip-import/` empty afterwards |
| B-2 `Unsafe.zip` (`../evil.mp3`) | **Pass** — "This archive contains unsafe file paths, so it was not opened." |
| C-1 `Test Book MP3.zip` via "Choose another ZIP" | **Pass** — preview (order 1, 2, 10; `__MACOSX` ignored), import, library 1 → 2 books, ZIP cover |
| Job panel on the phone | **Pass** — solid background now (defect 5 fixed). It hides itself after 10 s without interaction (by design), so a late tap lands on the tab bar. |
| A-1 auto-advance 1 → 2 | **Pass** — end of chapter 1 `STOPPED pos=20017` at 21:29:48.544 → chapter 2 `PLAYING` at 21:29:48.800: **0.26 s gap** (was ≈ 5.3 s). No `ExoPlayerImpl Release/Init` at the switch: the native player swaps the file on the same session (defect 3 fixed; SC-005 met on this emulator). |

Defect 4 (a chapter's session closed ≈ 1.4 s after it started) was not seen again; the switch no longer closes any
session, which removes the suspected race.

## Desktop — 2026-12-11, macOS, built app (`npm run build`), hidden window, throw-away userData

The committed Desktop E2E specs `audiobook-zip-import.spec.ts` / `audiobook-zip-playback.spec.ts` (5 tests) could not be
used as they are: **all 5 fail in their setup, before the feature**, for reasons unrelated to spec 026:
1. on macOS `os.tmpdir()` is `/var/folders/…` while Electron reports `/private/var/folders/…` → the fixture's
   "userData is not isolated" guard throws (worked around with `TMPDIR` = the real path);
2. the app follows the macOS language (Vietnamese here) while the specs look for English labels (worked around with a
   temporary `defaults write com.github.Electron AppleLanguages (en)`, deleted afterwards);
3. the specs wait for a visible "Add file from this device" button that the current Import menu (dropdown since
   2026-12) no longer shows in the empty Library → `toBeVisible` times out.

Instead, a scratch Playwright script drove the same built app the same way (only `dialog.showOpenDialog` stubbed):
Import → Audiobook ZIP → preview → Import → Open audiobook → Play.

| ZIP | Result |
|---|---|
| `Test Book MP3.zip` | **Pass** — preview: order 1, 2, 10, 0:20 each, `__MACOSX` "Archive-generated metadata", `readme.txt` "Descriptive file, not a chapter", cover found; "3 audio files imported"; "Track 1 of 3"; auto-advance 1 → 2 at +20.5 s, 2 → 3 at +40.8 s (≈ 20 s tracks: gap ≈ 0.3 s); track 3 plays |
| `Spoken Book.zip` (M4A) | **Pass** — 3 × 0:07, imported, auto-advance at +8.0 s and +15.6 s, track 3 plays |
| `Unsafe.zip` | **Pass** — "This archive contains unsafe file paths, so it was not opened." |

Follow-up (not spec 026): update the two Desktop ZIP E2E specs to the dropdown Import menu, and make the fixture
compare real paths and force the English UI.
