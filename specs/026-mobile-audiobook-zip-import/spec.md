# Feature Specification: Audiobook ZIP import on the phone

**Feature Branch**: `026-mobile-audiobook-zip-import`

**Created**: 2026-12-10

**Status**: Draft

**Input**: User description: "Audiobook ZIP import on the Mobile host (Android first), including multi-track audiobook playback on the phone." (full text and audit: side-session note `mobile-zip-import-audit.md`)

## Clarifications

### Session 2026-12-10

- Q: What should happen to a running ZIP import when the reader leaves the app? → A: It runs only while the app is open; if Android stops it in the background it is cleaned up and the reader is told at next start that it did not finish (they can start it again).
- Q: Should the phone copy the picked ZIP into app storage for the preview, or read it in place? → A: Copy it into app storage when picked; delete the copy when the preview closes or the import ends.
- Q: Should audio Notes also be switched on for single-file audiobooks on the phone? → A: Yes — Notes for both single-file and multi-chapter audiobooks (phase D).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Listen to a multi-chapter audiobook on the phone (Priority: P1)

A reader has an audiobook made of several audio files (one per chapter) in their phone library. They open it, it plays the first chapter, moves to the next chapter by itself at the end of each one, lets them jump to the previous / next chapter, and when they come back later it resumes in the same chapter at the same second.

**Why this priority**: Without it an imported ZIP audiobook cannot be played, so import would be worthless. It is also testable on its own with a book created by a test fixture.

**Independent Test**: Put a multi-chapter book (3 short MP3 chapters) into the phone library with a test fixture, open it, listen across a chapter boundary, leave, reopen.

**Acceptance Scenarios**:

1. **Given** a multi-chapter audiobook in the library, **When** the reader opens it the first time, **Then** chapter 1 plays from 0 s and the chapter list shows every chapter in order with its title and length.
2. **Given** chapter 2 is playing, **When** it reaches its end, **Then** chapter 3 starts on its own without user action.
3. **Given** the reader stopped at 1:23 in chapter 2, **When** they reopen the book (also after restarting the app), **Then** it resumes in chapter 2 at 1:23.
4. **Given** playback in chapter 2, **When** the reader taps previous / next chapter (in the app or the lock-screen / notification controls), **Then** the previous / next chapter plays.
5. **Given** a single-file audiobook, **When** it is played, **Then** it behaves exactly as today.

---

### User Story 2 - Preview an audiobook ZIP on the phone (Priority: P2)

A reader picks a ZIP of audio files (from "Add file" or Import → Audiobook ZIP). The app shows the same preview the computer shows: the archive's folders and files, the audio tracks in natural order (1, 2, 10 — not 1, 10, 2), which files are ignored or unsupported and why, the candidate covers, and warnings about ordering. The reader can untick tracks and pick a cover.

**Why this priority**: The preview is the decision point; it is useful and testable before anything is written.

**Independent Test**: Pick a prepared ZIP (tracks `1.mp3`, `2.mp3`, `10.mp3`, `cover.jpg`, `__MACOSX/` junk, a `.txt`) and check the preview contents; cancel and check nothing was added to the library or left in app storage.

**Acceptance Scenarios**:

1. **Given** the prepared ZIP, **When** it is picked, **Then** the preview lists the tracks as 1, 2, 10, proposes `cover.jpg`, marks the junk and text files as ignored with a reason.
2. **Given** a ZIP containing an entry path that leaves the archive (e.g. `../x.mp3`), **When** it is picked, **Then** the whole archive is refused with a clear message and no preview is shown.
3. **Given** a ZIP over the size / entry-count limits, **When** it is picked, **Then** it is refused with the limit in the message.
4. **Given** a preview is open, **When** the reader cancels, **Then** nothing is imported and temporary data is removed.
5. **Given** a corrupt or password-protected track, **When** the preview is shown, **Then** that track is marked unsupported with the reason and cannot be selected.

---

### User Story 3 - Import the ZIP as one audiobook (Priority: P2)

From the preview the reader taps Import. The dialog closes at once; the import runs in the background with progress (chapters done / total) and a Cancel button, the rest of the app stays usable, and at the end the reader can open the new audiobook.

**Why this priority**: Completes the user's goal (stories 1 + 2 together deliver it end to end).

**Independent Test**: Import the prepared ZIP with two or more tracks selected; one new audiobook appears with the ZIP's name as title, the chosen cover, the chapters in order; it plays (story 1).

**Acceptance Scenarios**:

1. **Given** two or more selected tracks, **When** Import completes, **Then** exactly one library entry exists with all selected tracks as chapters in preview order.
2. **Given** exactly one selected track, **When** Import completes, **Then** it is imported as an ordinary single-file audiobook (as on the computer).
3. **Given** an import running, **When** the reader taps Cancel before saving starts, **Then** no book is added and no file is left behind.
4. **Given** the same ZIP was already imported, **When** it is imported again, **Then** the reader is told it is already in the library and can open the existing book.
5. **Given** not enough free space for the selected tracks, **When** Import is pressed, **Then** it is refused before writing with a message saying so.
6. **Given** the app is killed during an import, **When** it starts again, **Then** no half-imported book appears and leftover files are removed.
7. **Given** the reader's original ZIP was changed or deleted after the preview opened, **When** Import is pressed, **Then** the import uses the app's own copy taken at pick time and succeeds; if that copy is missing or no longer matches the preview, the import is refused and the reader is asked to pick the file again.

---

### User Story 4 - Notes and removal for multi-chapter audiobooks (Priority: P3)

The reader can add Notes (a marked moment with optional text) in any chapter, sees them grouped by chapter, jumps to one in another chapter, and can remove the whole audiobook from the library.

**Why this priority**: Parity with the computer; not needed to listen.

**Independent Test**: Add a Note in chapter 1 and one in chapter 3, reopen the book, jump from chapter 1 to the chapter-3 Note; remove the book and check its files are gone.

**Acceptance Scenarios**:

1. **Given** Notes in chapters 1 and 3, **When** the Notes tab is opened, **Then** they are grouped by chapter.
2. **Given** chapter 1 is playing, **When** the reader taps the chapter-3 Note, **Then** chapter 3 plays from that exact second.
3. **Given** a multi-chapter audiobook, **When** the reader removes it, **Then** its chapters, cover, Notes and listening progress are all gone and storage is freed.
4. **Given** a single-file audiobook on the phone, **When** the reader adds a Note, **Then** it works too (Notes are currently not available on the phone at all).

### Edge Cases

- ZIP with no playable audio → refused ("no audio tracks").
- ZIP with one huge track near the per-track limit (2 GB) → imported without the app's memory growing with the track size.
- Unicode / Vietnamese file names, nested folders, duplicate names differing only by case → ordering stable, duplicates refuse the archive (as on the computer).
- Tracks of mixed formats (MP3 + M4A) → allowed when each is playable; each chapter plays with its own format.
- App sent to background during import → the import keeps running only as long as the system lets the app run; if it is stopped, it is cleaned up at next start and the reader is told it did not finish (never a half book).
- A chapter file missing from app storage at playback time → that chapter reports an error, the player stays usable.
- Phone storage fills up during extraction → import fails cleanly, nothing left behind.
- Picker returns a cloud placeholder that cannot be read → clear "not available offline" style message.

## Requirements *(mandatory)*

### Functional Requirements

**Playback (story 1)**
- **FR-001**: The phone MUST play multi-chapter audiobooks one chapter at a time, in the stored order, with auto-advance at a chapter's end.
- **FR-002**: The phone MUST list a multi-chapter audiobook's chapters (title, duration) to the player, as the computer does.
- **FR-003**: Listening progress MUST be stored as chapter + position inside the chapter and restored on open; a progress save for a multi-chapter book without a chapter, or for a single-file book with one, MUST be refused (same rule as the computer).
- **FR-004**: Previous / next chapter MUST work from the in-app player and from the system media controls (notification / lock screen).
- **FR-005**: Single-file audiobook behaviour on the phone and all computer behaviour MUST stay unchanged.

**Preview (story 2)**
- **FR-006**: "Audiobook ZIP" import on the phone MUST answer the same requests with the same result shapes and error codes as the computer, so the shared import screens work unchanged.
- **FR-007**: The ZIP MUST be treated as untrusted: the same limits as the computer (entries, path depth / length, total and per-track size, cover size, directory size), path-safety rules (no absolute, traversal, drive-letter, backslash, control-character paths; case-insensitive duplicates) and the same classification, natural ordering, cover ranking and selection validation, from ONE shared rule set used by both apps.
- **FR-008**: Each candidate track MUST be checked to be really playable (container and codec), not judged by its extension; covers MUST be checked by their bytes.
- **FR-009**: The ZIP's file location MUST never be exposed to the shared UI; the UI only holds a preview session id and entry ids.
- **FR-010**: Inspecting a ZIP MUST NOT read whole tracks into the app's UI memory; only bounded reads are allowed.
- **FR-011**: Choosing a ZIP in the ordinary "Add file" picker MUST open the same preview while the ZIP-import feature is enabled.

**Import (story 3)**
- **FR-012**: Import MUST run as the shared background job (progress chapters done / total, Cancel until saving starts, result with "Open audiobook"). It runs only while the app process is alive; no background service or notification is added. An import the system stopped MUST be reported at the next start as not finished, with a way to start it again.
- **FR-013**: Chapter files MUST be copied into the app's own storage and unpacked entry by entry without passing the audio through the UI layer.
- **FR-014**: Each chapter MUST be checked after unpacking (size and integrity) and fingerprinted; the book's fingerprint is derived from the ordered chapter fingerprints (computer rule) and drives duplicate detection.
- **FR-015**: The book and all its chapter records MUST be saved in ONE atomic database write; files are written under an "unfinished" marker that is removed only after that write.
- **FR-016**: At start-up the phone MUST remove unfinished import folders that have no book record and any temporary import data.
- **FR-017**: Free space MUST be checked before copying the ZIP (its size) and again before writing chapters (selected tracks' size); failure, cancel or kill MUST leave no book record and no files.
- **FR-017a**: The picked ZIP MUST be copied into app storage when picked and that copy deleted when the preview is closed or discarded, the session expires, or the import ends (success, failure or cancel).
- **FR-018**: The app's copy of the ZIP MUST be re-validated at Import (present, unchanged since preview, same selected entries); otherwise refused with "archive changed". Changes to the reader's original file after picking do not matter.
- **FR-019**: One selected track MUST be imported through the ordinary single-file audiobook import.
- **FR-020**: Title = ZIP name without extension; cover = the chosen cover, else none (the first track's embedded picture may be used when the archive had no cover candidates, as on the computer).

**Notes and removal (story 4)**
- **FR-021**: Audio Notes MUST be available on the phone for single-file and multi-chapter audiobooks, with the computer's rules (chapter reference per Note, at most 500 per book, invalid saves refused whole, grouped by chapter).
- **FR-022**: Removing a multi-chapter audiobook MUST delete its chapter files, folder, cover and all its records; the ordinary remove of a single-file book is unchanged.

**Scope**
- **FR-023**: Android only in this feature; iOS keeps "not available" answers for ZIP import and multi-chapter playback. *(Spec 027 brings the same import and playback to iPhone, behind `features.iosAudiobooksEnabled`.)*
- **FR-024**: The feature stays behind the existing ZIP-import feature switch; with it off, the phone behaves as today.

### Key Entities

- **Multi-chapter audiobook**: one library book; title, cover, fingerprint, listening progress (chapter + seconds), Notes.
- **Audiobook chapter (track)**: belongs to one book; position, title, format, duration, size, fingerprint, stored file in app storage.
- **ZIP preview session**: short-lived (≈30 min); the app's own copy of the picked archive, its entry list and the proposed preview; addressed by an opaque id.
- **Import job**: one background job: selected entries, cover, progress, cancel state, result.
- **Unfinished import marker**: identifies a book folder whose database write has not happened yet.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On an Android device, picking a ZIP of 20 MP3 chapters (≈ 500 MB) shows the preview in under 10 s.
- **SC-002**: The same ZIP imports to one playable audiobook in under 2 minutes on a mid-range phone, with the app usable meanwhile.
- **SC-003**: Memory used by the app during inspection and import does not grow with track size (a 2 GB track imports on a device with 4 GB RAM).
- **SC-004**: 100 % of cancel / failure / kill tests leave no library entry and no leftover files after the next start.
- **SC-005**: Chapter-to-chapter auto-advance gap under 1 s; resume lands within 1 s of the saved position in the right chapter.
- **SC-006**: Every malicious-archive fixture used for the computer (traversal, absolute path, duplicates, too many entries, too large) is refused identically on the phone.
- **SC-007**: No change in the computer's ZIP-import and audiobook checks (their existing spikes and tests stay green).

## Assumptions

- The ZIP-import feature switch stays off in committed code until this feature passes its device checks; local testing turns it on.
- The phone keeps copying books into app storage (spec 008); the picked ZIP is copied into app storage for the preview and removed after the session (FR-017a).
- Multi-chapter playback on the computer (stage B1/B2) defines the expected behaviour; phone "Book" totals / percent for multi-chapter books are out of scope as on the computer (stage C).
- Transcription, mini-player window and other computer-only audio features stay out of scope on the phone.
- Delivery in phases: A playback (story 1), B preview (story 2), C import (story 3), D Notes / removal / sweep (story 4).
