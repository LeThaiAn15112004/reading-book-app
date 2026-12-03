# Feature Specification: 022 — Audiobooks on the phone

**Feature Branch**: `022-mobile-audiobooks` (work stays on `anle-dev`)

**Created**: 2026-12-03

**Status**: Planned (plan.md and tasks.md written; analysed 2026-12-03)

**Input**: User description: "Audiobooks on the phone (Mobile host, Android first). A phone user can import single-file
audiobooks (the same formats Desktop accepts; AIFF refused), see them in the Library, open them in a phone audiobook
player that reuses the shared player and core rules (chapters read from the file, Notes, Book / Chapter timeline scope,
skip lengths, sleep timer, playback speed), keep listening with the screen off or the app in the background (lock-screen /
notification controls, headphone buttons, pausing for a call or another app's audio), and resume from the saved position.
Out of scope: multi-track ZIP audiobooks, transcription, the floating mini-player window, Desktop-to-phone sync, iOS.
Desktop behaviour must not change."

## Scope

Today the phone has audiobooks switched off on purpose (first release of spec 008): the feature is unavailable on the
Mobile host, the phone's file picker offers only EPUB, PDF, TXT and Markdown, every book opens in the phone text reader,
and every audio operation of the phone bridge answers "not available on this platform". This spec turns audiobooks on for
the phone, for **single-file** audiobooks only.

| In scope | Out of scope (stays unavailable on the phone) |
|---|---|
| Importing one audio file as one audiobook (MP3, M4A, M4B, AAC, WAV, FLAC, OGG, Opus) | Audiobook ZIP import / multi-track audiobooks |
| Library entries, covers, duration, "continue listening" | Audiobook transcription (spec 004) |
| The phone player: play / pause, timeline, skip, speed, chapters, Book / Chapter scope, sleep timer | The floating mini-player window, keyboard shortcuts (spec 018) |
| Listening with the screen off / in the background, system media controls, headphones, interruptions | Syncing progress or Notes between Desktop and the phone |
| Saving and restoring the listening position | iOS (the iOS app is not built yet) |
| Audio Notes (add, edit, delete, jump, search / filter) | Streaming from cloud or URL sources |

**Key decision this spec settles**: listening must continue with the screen off and with the app in the background, as
in any audiobook or podcast app. Audio played by the app's web interface cannot guarantee that on Android (the system may
suspend it), so **playback is owned by the phone host itself**, and the player screen drives it and mirrors its state.
The player screen, its rules and its stores stay the shared ones (no copy of Desktop logic); the plan decides how the
playback engine is reached.

## Clarifications

### Session 2026-12-03

- Q: When the reader leaves the player while a book is playing, what does the phone show and do? → A: Playback
  continues; a compact "Now playing" bar (cover, title, play / pause; tap to reopen the player) sits above the tab bar on
  Library, Collections and More; it is hidden in the phone text reader, where only the system controls remain (FR-017).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Add an audiobook and listen to it (Priority: P1)

The reader taps "+" in the phone Library, picks an audiobook file from the phone, and sees it appear in the Library with
its cover, title, author and length. Tapping it opens the phone audiobook player; they press play, move along the
timeline, skip back and forward, change the speed and pick a chapter. When they come back later, it starts where they
stopped.

**Why this priority**: without importing and playing there is no feature; this slice alone already lets someone listen to
an audiobook on the phone while the app is open.

**Independent Test**: on a reference Android phone, import an MP3 with chapter marks and an M4B; both appear in the
Library with cover, title, author and duration; open each, play, seek, skip, change speed, open a chapter; close the app,
reopen the book: playback resumes at the last heard position.

**Acceptance Scenarios**:

1. **Given** the Library is open, **When** the reader taps "+" and picks an MP3 file, **Then** the import runs in the
   import queue with progress (spec 016) and the book appears in the Library marked as an audiobook, with the cover from
   the file (or the generated placeholder), title / author from its tags (else the file name) and its duration.
2. **Given** an imported audiobook, **When** the reader opens it, **Then** the phone audiobook player opens (not the text
   reader), through the same opening / error screen as every other book (spec 017).
3. **Given** the player is open, **When** the reader plays, drags the timeline, taps skip back / forward, chooses a speed,
   **Then** each takes effect at once, with the skip lengths and speed choices of the listening preferences Desktop uses.
4. **Given** the file carries chapter marks, **When** the reader opens the chapter list and taps a chapter, **Then**
   playback moves to its start; switching the timeline to "Chapter" shows only that chapter's span. A file without valid
   chapter marks shows no chapters (never guessed).
5. **Given** the reader listened up to 1 h 12 min and left, **When** they open the book again, **Then** the player is
   ready at 1 h 12 min (minus the rewind-on-resume setting, if on) and the Library shows its progress.
6. **Given** the reader picks an AIFF file, or a file whose content is not a supported audio format whatever its
   extension, **When** the import checks it, **Then** it is refused with a plain message naming the reason, and nothing
   is added or left in storage.

---

### User Story 2 - Keep listening with the screen off (Priority: P1)

The reader starts a chapter, locks the phone and puts it in a pocket. Listening continues. From the lock screen and the
notification shade they pause, resume and skip; their headphone buttons do the same. A phone call pauses the book and it
carries on after the call; unplugging the headphones pauses it instead of playing out loud. A sleep timer stops it while
they fall asleep, and the position is kept even if the system closes the app overnight.

**Why this priority**: an audiobook that stops when the screen turns off is not usable; this is what people expect from
every listening app and the reason this feature needs its own playback on the phone.

**Independent Test**: start playback, lock the screen for 60 minutes: playback is continuous; use the lock-screen and
notification controls and a Bluetooth headset's buttons; receive a call; disconnect the headset; set a 15-minute sleep
timer with the screen off; force-stop the app from system settings and reopen the book.

**Acceptance Scenarios**:

1. **Given** an audiobook is playing, **When** the screen turns off or the reader switches to another app, **Then**
   playback continues without a gap until the reader pauses it, the book ends or the sleep timer fires.
2. **Given** an audiobook is playing or paused, **When** the reader looks at the lock screen or the notification shade,
   **Then** they see the cover, the book title, the current chapter (when there are chapters) and the position, with
   play / pause, skip back and skip forward that act at once.
3. **Given** wired or Bluetooth headphones with media buttons, **When** the reader presses play / pause, next or previous,
   **Then** playback toggles, skips forward or skips back by the reader's skip lengths.
4. **Given** an audiobook is playing, **When** a call comes in or another app starts playing audio, **Then** the book
   pauses; **When** the call ends (a temporary interruption), **Then** it resumes by itself only if it was playing before;
   after another app took the audio for good, it stays paused.
5. **Given** an audiobook is playing through headphones, **When** they are unplugged or the Bluetooth connection drops,
   **Then** playback pauses and never continues on the loudspeaker by itself.
6. **Given** a sleep timer of N minutes or "end of chapter", **When** it fires with the screen off, **Then** playback
   pauses and the position is saved.
7. **Given** playback ran in the background, **When** the system closes the app or the phone restarts, **Then** reopening
   the book resumes within 5 seconds of the last heard position (not counting the rewind-on-resume setting, which is
   applied on top as in US1 scenario 5).

---

### User Story 3 - Notes while listening (Priority: P2)

At a passage they want to keep, the reader adds a Note at the current second, optionally with a few words. Notes appear
as marks on the timeline and in the Notes list, where the reader can search them, filter them by chapter, edit or delete
them, and tap one to jump back to it.

**Why this priority**: Notes make an audiobook something you can study and return to, but listening itself (US1, US2)
comes first.

**Independent Test**: add three Notes (one with text), see them on the timeline and in the list, filter by chapter, search
a word, edit one, delete one, jump to one; close and reopen: the Notes are still there.

**Acceptance Scenarios**:

1. **Given** playback is at 23:41, **When** the reader adds a Note, **Then** a Note at 23:41 (with its chapter) appears
   in the list and as a mark on the timeline, and the text can be added at once or later.
2. **Given** several Notes, **When** the reader types in the Notes search or picks a chapter filter, **Then** only the
   matching Notes are listed, with the same rules as Desktop.
3. **Given** a Note, **When** the reader taps it, **Then** playback moves to its second; **When** they edit or delete it,
   **Then** the list and the timeline change together.
4. **Given** a book already has 500 Notes, **When** the reader tries to add another, **Then** the app says the limit is
   reached and nothing is lost.

---

### User Story 4 - Keep listening while using the rest of the app (Priority: P3)

While a book is playing, the reader goes back to the Library, browses collections or opens a text book, and listening goes
on. They can see what is playing and pause it, and return to the player in one tap.

**Why this priority**: useful and expected, but the player alone (US1 – US3) already delivers the core value.

**Independent Test**: start playback, go back to the Library, open Collections and More, open an EPUB: playback continues,
the "Now playing" bar is above the tab bar on Library, Collections and More and absent in the text reader, pause / resume
works from it, one tap returns to the player.

**Acceptance Scenarios**:

1. **Given** an audiobook is playing, **When** the reader leaves the player for the Library, Collections or More,
   **Then** playback continues and a "Now playing" bar with the cover, title and play / pause sits above the tab bar,
   without covering any content.
2. **Given** the "Now playing" bar is shown, **When** the reader taps it outside its button, **Then** the player opens at
   the current position; **When** they tap play / pause, **Then** playback toggles and the system controls follow.
3. **Given** an audiobook is playing, **When** the reader opens a text book, **Then** playback continues, no bar is shown
   in the text reader, and the lock-screen / notification controls still work.
4. **Given** a book is playing, **When** the reader opens a different audiobook, **Then** the first one's position is saved
   and the new one takes over the single listening session.
5. **Given** the playing audiobook, **When** the reader removes it from the Library, **Then** playback stops, the system
   controls disappear and the book's copy, cover, progress and Notes are removed.

---

### Edge Cases

- **Large files**: an audiobook of 1–2 GB must import (copied, never read whole into memory) and play; before copying,
  the import checks free space and refuses with the amount needed when it does not fit.
- **Same file twice**: importing a file whose content is already in the Library follows the existing duplicate handling.
- **Damaged or truncated file**: a file whose duration cannot be read, or which fails to start playing, is refused at
  import; a file that becomes unreadable later shows the opening error screen with its actions (spec 017).
- **Formats the phone cannot play**: a container or codec that the phone's player cannot decode is refused at import
  with its reason; it is never imported and then found unplayable.
- **Chapter marks that do not fit the real duration**: no chapters are shown (the all-or-nothing rule of Desktop).
- **Very long books** (over 24 h): the timeline, times and progress stay correct.
- **Speed and pitch**: changing speed keeps the voice's pitch natural.
- **Paused for a long time**: when the reader leaves playback paused, the system controls can be dismissed by swiping
  them away; doing so ends the session with the position saved.
- **Notification permission refused** (recent Android versions ask for it): playback in the background still works; if
  the system then hides the controls, the player explains where to turn them on. The app never blocks listening on it.
- **The app language changes** while a book is playing: the system controls' labels follow the new language; book
  titles, chapter names and Note texts are never translated.
- **Opening the book while its import is still running**: not possible; the Library placeholder is not openable until the
  import has finished (spec 016).
- **Ads**: no ad is ever shown in the player, on the now-playing control or in the system controls.

## Requirements *(mandatory)*

### Functional Requirements

**Availability and import**

- **FR-001**: Audiobooks MUST be available on the Android phone app; every Desktop behaviour MUST stay exactly as it is.
- **FR-002**: The phone import MUST accept the audio formats Desktop accepts (MP3, M4A, M4B, AAC, WAV, FLAC, OGG, Opus),
  judged by the file's content (container AND codec), not only by its extension; AIFF MUST be refused with its reason.
- **FR-003**: A format MUST be offered on the phone only after a real file of it has been verified to play, pause, resume
  and seek on the reference phones; until then a release build MUST refuse that format at import with a plain reason.
  Development builds only MAY accept a not-yet-verified format, so that the verification itself can be carried out;
  this never reaches a release build.
- **FR-004**: An imported audiobook MUST be copied into the app's own storage like every other phone book, never
  modified, and found as a duplicate by its content.
- **FR-005**: Audiobook imports MUST run in the shared import queue (progress, cancel, result) and MUST leave nothing
  behind when they fail or are cancelled; free space MUST be checked before the copy starts.
- **FR-006**: The import MUST read the title, author, cover and duration from the file, falling back to the file name for
  the title and to the generated cover.

**Library and opening**

- **FR-007**: The phone Library MUST show audiobooks with an audiobook marker and their duration, include them in its
  filters and in "Continue reading" with their listening progress, and offer the same book menu actions that apply to
  audiobooks on Desktop (remove, collections, favorite, details).
- **FR-008**: Opening an audiobook on the phone MUST open the phone audiobook player through the shared opening / error
  screen (spec 017); text books MUST keep opening in the phone reader.

**The player**

- **FR-009**: The phone player MUST offer play / pause, a draggable timeline with elapsed and remaining time, skip back /
  forward with the reader's skip lengths, playback speed with Desktop's choices, the chapter list, the Book / Chapter
  timeline scope, a sleep timer (minutes or end of chapter) and the rewind-on-resume and mute preferences, all with touch
  targets of at least 48 dp.
- **FR-010**: The player MUST keep ONE current position per book and apply the same rules as Desktop for chapters,
  restoring the position, the timeline scope and listening preferences (the shared rules, not a phone copy of them).
- **FR-011**: The listening position MUST be saved on the phone at least every 5 seconds while playing (only when it
  moved) and at once on pause, seek, chapter change, speed change and end of book, including while the screen is off or
  the app is in the background, so that at most 5 seconds of listening are lost if the app is closed or killed.

**Background listening and system controls**

- **FR-012**: Playback MUST continue with the screen off, with the app in the background and while other apps are used,
  until the reader pauses it, the book ends, the sleep timer fires or the session ends (FR-018).
- **FR-013**: While a session exists, the lock screen and the notification shade MUST show the cover, the book title, the
  current chapter (when there are chapters) and the position, with play / pause, skip back and skip forward.
- **FR-014**: Headphone and Bluetooth media buttons MUST control playback: play / pause, and next / previous as skip
  forward / skip back.
- **FR-015**: Playback MUST pause when a call starts or another app takes the audio; it MUST resume by itself after a
  temporary interruption only if it was playing before; it MUST pause when headphones are unplugged or a Bluetooth audio
  device disconnects and MUST NOT then continue on the loudspeaker by itself.
- **FR-016**: The sleep timer MUST fire with the screen off and with the app in the background, then pause playback and
  save the position.

**Session**

- **FR-017**: When the reader leaves the player while a session exists, playback MUST continue, and a compact
  "Now playing" bar MUST appear just above the tab bar on the Library, Collections and More screens, showing the cover,
  the book title and a play / pause button (touch targets of at least 48 dp); tapping the bar outside the button MUST
  reopen the player. The bar MUST NOT appear in the phone text reader (the system controls stay available there), MUST
  never cover content (the screens make room for it) and MUST stay clearly separated from the development-only ad slot.
- **FR-018**: There MUST be at most ONE listening session at a time; it MUST end, with the position saved and the system
  controls removed, when the reader opens another audiobook (which takes over), removes the playing book, or dismisses
  the paused session from the system controls.
- **FR-019**: Removing an audiobook MUST delete its app copy, cover, listening progress and Notes; if it is the book of
  the listening session, that session ends first as FR-018 says.

**Notes**

- **FR-020**: The phone player MUST offer Audio Notes as on Desktop for single-file audiobooks: add at the current second
  with optional text, edit, delete, jump, search and chapter filter, shown in the Notes list and on the timeline, at most
  500 per book; they MUST be stored in the same shape as Desktop's single-file Notes so the same validation rules apply.

**Text, privacy and out-of-scope features**

- **FR-021**: Every new interface text (player, import messages, system controls' labels) MUST exist in English and
  Vietnamese and follow the app language; user data (titles, authors, chapter names, Note texts) MUST never be
  translated.
- **FR-022**: Audiobook ZIP import, transcription, the floating mini-player window and keyboard shortcuts MUST stay
  unavailable on the phone and MUST NOT appear in its interface.
- **FR-023**: Listening MUST never send audio, positions or Notes off the phone, and MUST NOT require any permission other
  than those background playback needs on Android; refusing the notification permission MUST NOT stop playback.

### Key Entities *(include if feature involves data)*

- **Audiobook**: a Library book whose format is an audio format; one file copied into the app's storage, with title,
  author, cover, duration and the content fingerprint used for duplicates.
- **Chapter**: a named span of the audiobook read from the file's own chapter marks; present only when all marks fit the
  real duration.
- **Listening progress**: the book's current position in seconds (and the derived percent), the last chapter, and when it
  was saved; one per audiobook.
- **Audio Note**: a marked second of an audiobook with optional text and its chapter; at most 500 per book; the same
  shape as Desktop's single-file Notes.
- **Listening session**: the one audiobook currently loaded for playback, its playing / paused state, speed and sleep
  timer; shown by the player, the system controls and FR-017; ends as FR-018 says.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On the mid-range reference phone, a 300 MB MP3 picked in the Library can be played within 60 seconds of
  picking it, and a 1.5 GB M4B imports without the app being closed by the system.
- **SC-002**: With the screen off, playback runs for 60 minutes without a gap in 10 out of 10 runs on each reference
  phone, and a 15-minute sleep timer pauses it within 5 seconds of its time.
- **SC-003**: After the app is force-stopped or the phone restarts during playback, reopening the book resumes within 5
  seconds of the last heard position (not counting the rewind-on-resume setting) in 10 out of 10 runs.
- **SC-004**: Play / pause and skip from the lock screen, the notification and a Bluetooth headset take effect within 1
  second.
- **SC-005**: An incoming call pauses playback within 1 second and, when the call ends, playback resumes by itself within
  2 seconds; unplugging headphones never produces sound from the loudspeaker.
- **SC-006**: Every format offered on the phone plays, pauses, resumes and seeks on both reference phones; 0 audiobooks
  can be imported that then cannot play.
- **SC-007**: Desktop behaves exactly as before: every existing Desktop check and audiobook check passes unchanged, and
  the Desktop app ships nothing of the phone's playback.
- **SC-008**: A first-time user can import an audiobook and start listening without help in under 1 minute in 4 out of 5
  moderated tries.

## Assumptions

- Android only; the iOS app does not exist yet and will follow this spec when it is built.
- Two reference phones: one recent mid-range Android phone and one older, lower-end Android phone supported by the app;
  their exact models and Android versions are recorded in [quickstart.md](./quickstart.md) before any device check.
- Playback lives in the phone host (background-capable media playback with a media session), and the shared player
  screen drives and mirrors it; how the two talk is decided in the plan. The audio is played from the app's own copy of
  the file, never streamed from elsewhere.
- Chapters are read from the file the way Desktop reads them (and M4B chapter marks where the reading supports them);
  files without readable marks simply have no chapters.
- Desktop's single-file Notes rules (500 per book, validation) and listening preferences (skip lengths, rewind on resume,
  mute) apply unchanged on the phone; the preferences are the phone's own, not synced.
- Desktop and phone libraries stay separate; nothing is synced (out of scope).
- Import reuses the existing phone import queue, copy and hashing (spec 016) and the duplicate handling.
- The existing development-only ad slot stays limited to the Library hub; no ad appears in anything this spec adds.
