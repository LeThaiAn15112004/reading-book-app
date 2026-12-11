# Feature Specification: 027 — Audiobooks on iPhone

**Feature Branch**: `027-ios-audiobooks`

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "iOS audiobooks: bring the phone audiobook features already shipped on Android (spec 022
single-file audiobooks on the phone, spec 026 audiobook ZIP import with multi-chapter playback) to the iOS app. Today the
iOS side of the native module `audio-player` is a stub where every function throws NOT_AVAILABLE_ON_PLATFORM, and the
`zip-extract` module has no iOS code at all, so on iOS audiobooks and ZIP import report 'not available'. Goal: on iPhone,
a user can import a single audio file and an audiobook ZIP (preview, choose tracks, background import, cover), play it
with the same shared WebView UI as Android (play/pause, seek, skip back/forward, speed, chapters, sleep timer, Notes,
position saved and restored, auto-advance between chapters with a short gap), keep listening in the background and
control it from the lock screen / Control Center / headphones, with the same safety rules (unsafe ZIP paths refused, size
limits, cancel leaves nothing). The shared UI, core rules and Android behaviour must not change; iOS reuses the same
host-service contracts and bridge. Out of scope: transcription, Desktop changes, CarPlay, iPad-specific layout."

## Scope

Specs 022 and 026 delivered audiobooks on the **Android** phone and left iOS out on purpose ("the iOS app is not built
yet", 022; FR-023 of 026). The iOS app now builds and runs (development builds on the iOS Simulator; background audio is
already declared), but every audiobook operation of its playback engine answers "not available on this platform" and it
has no ZIP extractor. Worse, the shared interface currently treats audiobooks as available on every phone, so an iPhone
user can reach audiobook screens that then fail.

This spec brings the **same** phone audiobook experience to iPhone. It adds no new behaviour: what the reader can do,
the rules, the messages and the limits are those of specs 022 and 026 as they work on Android today. Only the iPhone's
own playback engine, background behaviour and ZIP unpacking are new.

| In scope (iPhone) | Out of scope |
|---|---|
| Single-file audiobooks: import, Library, player, chapters, speed, skip, sleep timer, Notes, progress (spec 022) | Transcription, mini-player window, keyboard shortcuts (as on Android) |
| Listening with the screen locked / app in background; lock screen, Control Center, headphones; interruptions | CarPlay, Apple Watch, AirPlay-specific controls beyond what the system gives for free |
| Audiobook ZIP: preview, choose tracks, background import, cover, multi-chapter playback (spec 026) | iPad-specific layout (iPad runs the phone layout as today) |
| Removing audiobooks, start-up cleanup | Any change to Desktop or to Android behaviour |
| Reporting audiobooks as unavailable on iPhone until this feature passes its checks | Syncing progress or Notes between devices |

## Clarifications

### Session 2026-12-11

- Q: Is a physical iPhone available for the device checks? → A: No — Simulator only. The feature is built and checked
  on the iOS Simulator; criteria that need real hardware are recorded as "not verified" and the feature is NOT offered to
  iPhone users (FR-002 gate stays closed in release builds) until they pass on a physical iPhone.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Add a single audiobook on iPhone and listen to it (Priority: P1)

The reader taps "+" in the Library on their iPhone, picks an audio file from Files, and sees it in the Library with
cover, title, author and length. They open it, play, drag the timeline, skip, change speed, pick a chapter. Later it
resumes where they stopped.

**Why this priority**: without this there is no audiobook on iPhone at all; it is the smallest slice that gives value.

**Independent Test**: on an iPhone, import an MP3 with chapter marks and an M4B; both appear with cover, title,
author, duration; play, seek, skip, change speed, open a chapter; close the app, reopen the book: it resumes.

**Acceptance Scenarios**:

1. **Given** the Library on iPhone, **When** the reader picks an MP3 from Files, **Then** it imports in the import queue
   with progress and appears marked as an audiobook with cover (or placeholder), title / author from its tags (else the
   file name) and duration — exactly as on Android.
2. **Given** an imported audiobook, **When** the reader opens it, **Then** the phone audiobook player opens through the
   shared opening / error screen.
3. **Given** the player, **When** the reader plays, drags, skips, changes speed, **Then** each takes effect at once with
   the same skip lengths and speed choices as on Android.
4. **Given** a file with valid chapter marks, **When** the reader picks a chapter, **Then** playback moves to it; a file
   without valid marks shows no chapters.
5. **Given** the reader stopped at 1 h 12 min, **When** they reopen the book (also after the app was closed), **Then** it
   is ready at 1 h 12 min (minus rewind-on-resume, if on).
6. **Given** a file the iPhone cannot play (AIFF, or a format not yet verified on iPhone), **When** it is picked,
   **Then** it is refused at import with a plain reason and nothing is left behind — never imported and then found
   unplayable.

---

### User Story 2 - Keep listening with the iPhone locked (Priority: P1)

The reader starts a book and locks the iPhone. Listening continues. From the lock screen, Control Center and headphone
buttons they pause, resume and skip. A call pauses the book and it carries on afterwards; removing AirPods or unplugging
headphones pauses it instead of playing aloud. A sleep timer stops it overnight, and the position is kept even if iOS
closes the app.

**Why this priority**: an audiobook that stops when the screen locks is not usable.

**Independent Test** *(physical iPhone — on the Simulator only background playback with the app in the background,
the sleep timer and termination are checked; the rest is recorded "not verified on hardware")*: start playback, lock for 60 minutes; use lock screen, Control Center and
AirPods / wired headphone controls; receive a call; take out the AirPods; set a 15-minute sleep timer with the screen
locked; swipe the app away and reopen the book.

**Acceptance Scenarios**:

1. **Given** a book is playing, **When** the iPhone locks or the reader switches app, **Then** playback continues without
   a gap until paused, the book ends or the sleep timer fires.
2. **Given** a session exists, **When** the reader looks at the lock screen or Control Center, **Then** they see the
   cover, book title, current chapter (when any) and position, with play / pause, skip back and skip forward that act at
   once; dragging the system position bar seeks.
3. **Given** headphones with controls (AirPods, wired, Bluetooth), **When** the reader uses play / pause, next or
   previous, **Then** playback toggles or skips by the reader's skip lengths (single-file) — or moves chapter where the
   Android player does so for multi-chapter books.
4. **Given** playback, **When** a call or another app's audio interrupts, **Then** the book pauses; it resumes by itself
   after a temporary interruption only if it was playing before and the system says it may resume.
5. **Given** playback through headphones, **When** they are removed or disconnected, **Then** playback pauses and never
   continues on the loudspeaker by itself.
6. **Given** a sleep timer (minutes or end of chapter), **When** it fires with the screen locked, **Then** playback pauses
   and the position is saved.
7. **Given** playback in the background, **When** iOS terminates the app or the iPhone restarts, **Then** reopening the
   book resumes within 5 seconds of the last heard position.

---

### User Story 3 - Listen to a multi-chapter audiobook on iPhone (Priority: P2)

A multi-chapter audiobook (one file per chapter) plays chapter after chapter by itself, lets the reader jump to the
previous / next chapter (in the app and from the system controls), and resumes in the right chapter at the right second.

**Why this priority**: needed before ZIP import is useful on iPhone; testable with a fixture book.

**Independent Test**: put a 3-chapter book into the iPhone library with a test fixture, listen across a chapter boundary
with the screen locked, leave, reopen.

**Acceptance Scenarios**:

1. **Given** a multi-chapter audiobook, **When** opened the first time, **Then** chapter 1 plays from 0 s and the chapter
   list shows every chapter in order with title and length.
2. **Given** chapter 2 is playing (also with the screen locked), **When** it ends, **Then** chapter 3 starts by itself
   with a gap under 1 second.
3. **Given** the reader stopped at 1:23 in chapter 2, **When** they reopen the book, **Then** it resumes in chapter 2 at
   1:23.
4. **Given** playback, **When** the reader uses previous / next chapter in the app or the system controls, **Then** the
   previous / next chapter plays.

---

### User Story 4 - Import an audiobook ZIP on iPhone (Priority: P2)

The reader picks a ZIP of audio files from Files. The same preview as on Android and the computer appears (tracks in
natural order, ignored files with reasons, cover candidates); they untick tracks, choose a cover and tap Import. The
dialog closes, the import runs in the background with progress and Cancel, and at the end they can open the new
audiobook.

**Why this priority**: completes parity with Android; depends on story 3 for playback.

**Independent Test**: pick the same fixture ZIPs used on Android (`Test Book MP3.zip`, `Spoken Book.zip`, `Unsafe.zip`)
and check the preview, the import, the refusal and that cancel leaves nothing.

**Acceptance Scenarios**:

1. **Given** a ZIP with `1.mp3`, `2.mp3`, `10.mp3`, `cover.jpg`, `__MACOSX/` junk and a `.txt`, **When** it is picked,
   **Then** the preview lists 1, 2, 10, proposes `cover.jpg` and marks the junk and text as ignored with a reason.
2. **Given** a ZIP with an unsafe entry path, too many entries or too large, **When** it is picked, **Then** it is
   refused with the same message as on Android.
3. **Given** two or more selected tracks, **When** Import completes, **Then** one audiobook exists with the selected
   tracks as chapters in preview order, the ZIP name as title and the chosen cover; one selected track imports as an
   ordinary single-file audiobook.
4. **Given** an import running, **When** the reader cancels before saving starts, **Then** no book and no file remain.
5. **Given** the app is sent to the background during an import and iOS suspends or terminates it, **When** the app is
   opened again, **Then** no half book appears, leftovers are removed and the reader is told the import did not finish
   (they can start it again).
6. **Given** the same ZIP was already imported, **When** it is imported again, **Then** the reader is told it is already
   in the library.

---

### User Story 5 - Notes and removal on iPhone (Priority: P3)

The reader adds, edits, deletes, searches and jumps to Notes in single-file and multi-chapter audiobooks (grouped by
chapter for multi-chapter books), and can remove an audiobook, which frees its storage.

**Why this priority**: parity, but listening (stories 1–4) comes first.

**Independent Test**: add Notes in two chapters, reopen, jump across chapters; remove the book and check storage.

**Acceptance Scenarios**:

1. **Given** playback at 23:41, **When** the reader adds a Note, **Then** it appears in the list and on the timeline.
2. **Given** Notes in chapters 1 and 3, **When** the reader taps the chapter-3 Note while in chapter 1, **Then** chapter 3
   plays from that exact second.
3. **Given** an audiobook (playing or not), **When** the reader removes it, **Then** playback stops if it was this book,
   the system controls disappear, and its files, cover, progress and Notes are gone.

---

### Edge Cases

- **Formats iPhone cannot decode**: a format that does not play on iPhone (for example OGG / Opus in an OGG container) is
  refused at import on iPhone with a reason, even though Android accepts it; no transcoding.
- **Large files**: a 1–2 GB audiobook or ZIP track imports without the app's memory growing with file size and without
  iOS closing the app; free space is checked first.
- **App moved to the background during an import**: iOS gives the app little time in the background; an import that is
  stopped is cleaned up and reported at next launch (same rule as Android, story 4 scenario 5).
- **Files picked from iCloud Drive that are not downloaded**: the import waits for or refuses the file with a clear
  "not available offline" message; never imports an empty file.
- **Silent switch / low-power mode**: audiobooks keep playing with the ring / silent switch on silent, like other
  listening apps.
- **Another app's audio**: starting the book stops other audio (it is the main audio of the phone while playing).
- **Language change while playing**: book titles, chapter names and Note texts are never translated.
- **Ads**: no ad in the player, the now-playing bar or the system controls.
- **Audiobooks before this feature passes**: on an iPhone build where it has not passed its checks, audiobook entries are
  not offered at all (no screen that then fails).

## Requirements *(mandatory)*

### Functional Requirements

**Availability**

- **FR-001**: Audiobooks (single-file and, with the ZIP-import switch on, multi-chapter / ZIP) MUST be available on
  iPhone with the behaviour, rules, messages and limits of specs 022 and 026 as they work on Android.
- **FR-002**: Until a part of this feature has passed its iPhone checks, that part MUST be reported as unavailable on
  iPhone *before* the reader can reach it (no audiobook entry, no Audiobook ZIP entry, audio files not offered in the
  picker); Android availability MUST NOT change.
- **FR-003**: Desktop and Android behaviour MUST stay exactly as they are; the shared interface, its stores and core rules
  MUST be reused unchanged on iPhone (no iPhone copy of them).

**Import (single file)**

- **FR-004**: A format MUST be accepted on iPhone only after a real file of it has played, paused, resumed and seeked on
  iPhone; formats not verified (or not playable) on iPhone MUST be refused at import with a plain reason, judged by
  content (container AND codec), not extension. AIFF stays refused.
- **FR-005**: Import MUST copy the file into the app's own storage, use the shared import queue (progress, cancel,
  result), check free space first and leave nothing behind on failure or cancel.

**Player and background listening**

- **FR-006**: The iPhone player MUST offer the same controls as the Android player (play / pause, timeline, skip, speed,
  chapters, Book / Chapter scope, sleep timer, rewind-on-resume, mute) through the shared player screen.
- **FR-007**: Playback MUST continue with the screen locked and the app in the background until paused, the book ends,
  the sleep timer fires or the session ends.
- **FR-008**: The lock screen and Control Center MUST show cover, book title, current chapter (when any) and position,
  with play / pause, skip back, skip forward and seeking; headphone controls MUST act as on Android.
- **FR-009**: Interruptions MUST follow the Android rules: pause on call / other audio, resume only after a temporary
  interruption if it was playing, pause when headphones are removed or disconnected and never continue on the loudspeaker
  by itself.
- **FR-010**: The listening position MUST be saved at least every 5 seconds while playing and at once on pause, seek,
  chapter change, speed change, end of book, sleep timer and when the app goes to the background, so that at most 5
  seconds are lost if iOS terminates the app.
- **FR-011**: There MUST be at most one listening session; the "Now playing" bar and session rules of spec 022 apply.

**Multi-chapter playback**

- **FR-012**: Multi-chapter audiobooks MUST play one chapter at a time in stored order with auto-advance (also with the
  screen locked), previous / next chapter in the app and the system controls, and progress stored as chapter + position
  inside the chapter (same refusals as Android and the computer).

**Audiobook ZIP import**

- **FR-013**: Audiobook ZIP import on iPhone MUST answer the same requests with the same result shapes and error codes as
  on Android, so the shared preview, job panel and messages work unchanged.
- **FR-014**: The ZIP MUST be treated as untrusted with the shared rule set (limits, path safety, duplicate names,
  classification, natural ordering, cover ranking, selection validation); every malicious-archive fixture refused on
  Android MUST be refused identically on iPhone.
- **FR-015**: The picked ZIP MUST be copied into app storage when picked and that copy removed when the preview closes,
  the session expires or the import ends; unpacking MUST happen entry by entry, never passing audio through the interface
  layer, each chapter checked (size, integrity) and fingerprinted, the book and its chapters saved in one atomic write
  under an "unfinished" marker.
- **FR-016**: At start-up the iPhone app MUST remove unfinished import folders without a book record and temporary import
  data, and tell the reader about an import that did not finish.

**Notes and removal**

- **FR-017**: Audio Notes MUST work on iPhone for single-file and multi-chapter audiobooks with the existing rules (at
  most 500 per book, chapter reference, grouped by chapter, cross-chapter jump).
- **FR-018**: Removing an audiobook MUST end its session if playing and delete its files, folder, cover, progress and
  Notes.

**Verification and release**

- **FR-021**: With only the Simulator available, every criterion MUST be marked in the results as "verified on
  Simulator", or "not verified on hardware"; while any P1 criterion is "not verified on hardware", release builds MUST
  keep audiobooks unavailable on iPhone (FR-002) and only development builds may turn them on for testing.

**Privacy and text**

- **FR-019**: Nothing about audio, positions or Notes leaves the iPhone; no permission is asked beyond what background
  playback and picking files need.
- **FR-020**: No new interface text is expected; any text that has to be added MUST exist in English and Vietnamese.

### Key Entities

- **Audiobook / chapter / listening progress / Audio Note / listening session**: as defined in specs 022 and 026 — this
  feature adds no new data and no new fields; the iPhone stores them in the same shape as Android.
- **Per-platform availability**: whether audiobooks and ZIP import are offered on this phone platform (Android: yes;
  iPhone: only once checked).
- **ZIP preview session / import job / unfinished-import marker**: as in spec 026.

## Success Criteria *(mandatory)*

### Measurable Outcomes

Criteria marked *(hardware)* can only be met on a physical iPhone; until one is available they are recorded as
"not verified on hardware" (FR-021). The others are checked on the iOS Simulator.

- **SC-001** *(hardware for the memory part)*: On an iPhone, a 300 MB MP3 picked from Files can be played within 60 seconds of picking it, and a
  1.5 GB M4B imports without iOS closing the app.
- **SC-002** *(hardware)*: With the iPhone locked, playback runs 60 minutes without a gap in 10 out of 10 runs, and a 15-minute sleep
  timer pauses it within 5 seconds of its time.
- **SC-003** *(hardware)*: After iOS terminates the app or the iPhone restarts during playback, reopening resumes within 5 seconds of
  the last heard position in 10 out of 10 runs.
- **SC-004** *(hardware)*: Lock screen, Control Center and headphone controls take effect within 1 second; an incoming call pauses
  within 1 second and playback resumes within 2 seconds after it; removing headphones never produces sound from the
  loudspeaker.
- **SC-005**: Chapter-to-chapter auto-advance gap is under 1 second with the app in the background (Simulator); also with
  the screen locked *(hardware)*.
- **SC-006**: Picking a ZIP of 20 MP3 chapters (≈ 500 MB) shows the preview in under 10 seconds; it imports in under 2
  minutes with the app usable meanwhile.
- **SC-007**: 100 % of cancel / failure / termination tests leave no library entry and no leftover files after the next
  launch; every malicious-archive fixture is refused exactly as on Android.
- **SC-008**: Every format offered on iPhone plays, pauses, resumes and seeks; 0 audiobooks can be imported on iPhone and
  then fail to play.
- **SC-009**: Android and Desktop pass all their existing audiobook and ZIP-import checks unchanged.
- **SC-010**: On an iPhone build where this feature is not yet switched on, 0 audiobook screens are reachable.

## Assumptions

- Device checks run on the iOS Simulator only (no physical iPhone is available). The Simulator can check import, the
  player, chapters, auto-advance, progress, Notes, ZIP preview / import / refusals, cleanup, app termination by the
  system (simulated) and background audio with the app in the background; it CANNOT reliably check lock-screen /
  Control Center behaviour, headphone and Bluetooth controls, calls, removing headphones, the silent switch, long
  screen-locked runs, memory on a real device or a phone restart. Those parts of SC-001–SC-004 are recorded as
  "not verified on hardware" in the results file, and FR-021 applies.
- Minimum iOS version is the app's current one (iOS 18.2); iPhone only, iPad uses the phone layout.
- Formats: MP3, M4A, M4B, AAC, WAV and FLAC are expected to play on iPhone; OGG and Opus-in-OGG are expected NOT to and
  will be refused on iPhone unless a check proves otherwise (FR-004). No transcoding.
- The iPhone keeps copying books into app storage (spec 008); the ZIP copy rule of spec 026 applies.
- The ZIP-import feature switch stays off in committed code until it passes on both phones; this spec does not turn it on.
- Shared host-service contracts and the bridge stay as they are; if iOS needs a contract change, Android must keep
  answering identically.
- Delivery in phases: A availability gate (FR-002) + single-file playback and background (stories 1, 2), B multi-chapter
  playback (story 3), C ZIP preview and import (story 4), D Notes and removal (story 5).
