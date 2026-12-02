# Feature Specification: 021 — Working without a network connection

**Feature Branch**: `021-offline-network-handling` (work stays on `anle-dev`)

**Created**: 2026-12-02

**Status**: Draft

**Input**: User description: "Of the app's network operations, leave out the ones that only send the user somewhere else
(opening a link in the browser). For every operation that REQUIRES the network, decide what happens when there is no
connection."

## Scope

Readmate is local-first: reading, marking, drawing, notes, bookmarks, search, word count, read aloud with the system's
voices, the library, collections, reminders and annotation import / export never need the network, and must keep
working exactly as they do (FR-001). This spec covers ONLY the operations that cannot complete without it:

| # | Operation | Host today | What needs the network |
|---|---|---|---|
| N1 | Import a book from a URL | Desktop | downloading the file |
| N2 | Cloud sources (Google Drive, Dropbox, OneDrive): link an account, browse, import a book | Desktop | sign-in, the provider's file list, the download |
| N3 | Translate: the first use of a language pair | Desktop | the one-time download of that pair's translation model (translating itself is on the device) |
| N4 | Audiobook transcription: the speech model | Desktop (feature flag off) | the one-time download of the speech model (transcribing itself is on the device) |
| N5 | Open a book whose file is a cloud placeholder (an "online-only" file of OneDrive / Dropbox / Google Drive for desktop) | Desktop | the operating system fetching the file (spec 017 already answers `not_available_offline`) |

Out of scope: opening a link (in a book, About, Privacy Policy, the store page) in the system browser — it is handed to
the browser, which shows its own offline page; the phone's local file server on `127.0.0.1` (never leaves the device);
the development-only Metro connection. The phone has no N1 – N5 today (they answer `NOT_AVAILABLE_ON_PLATFORM`); when one
of them ships on the phone it follows this spec (FR-014).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Know before trying, never wait for nothing (Priority: P1)

Without a connection, every action that needs the network says so where the reader would start it — the Import menu's
"From URL" and cloud entries, the cloud account panel, Translate before its first download, the speech-model download —
and says what still works. Nothing spins for long against a dead connection.

**Why this priority**: the most common offline harm is confusion — an action that hangs or fails with a technical
message. Labelling and fast, plain failures fix that for every network operation at once.

**Independent Test**: turn the connection off; open the Import menu, the cloud panel, Translate on a language pair never
used, Settings → Storage speech models: each shows the offline explanation without starting anything; turn the
connection on: each is available again within 5 s, without restarting the app.

**Acceptance Scenarios**:

1. **Given** the computer is offline, **When** the reader opens the Import menu, **Then** "From URL" and each cloud entry
   stay visible but are marked "Needs an internet connection" (text, not colour only); choosing one explains that the
   book will be added once the connection is back (Story 2) — they are never silently hidden.
2. **Given** the computer is offline, **When** the reader selects text and picks Translate for a language pair whose model
   is not on the device, **Then** the panel says the pair needs a one-time download that requires an internet connection,
   with "Try again"; no download is started. A pair already downloaded translates as usual.
3. **Given** the computer is offline, **When** the reader opens the cloud account panel, **Then** linked accounts stay
   listed as linked (never signed out) with "You're offline — files can't be listed"; "Link an account" is disabled with
   the same reason.
4. **Given** the app believed it was online but the connection is actually dead (captive portal, broken DNS), **When** a
   network action starts, **Then** it fails within 15 s of no response with the same offline explanation, never a
   technical error text.
5. **Given** the connection comes back, **When** the reader is on any of these places, **Then** the offline marks go away
   by themselves within 5 s (no reload, no restart).

---

### User Story 2 - Imports wait for the connection instead of failing (Priority: P1)

A URL or cloud import requested while offline, or interrupted by a lost connection, waits in the import queue as
"Waiting for connection" and starts by itself when the connection returns. Nothing half-downloaded is ever kept.

**Why this priority**: imports are the only network operations that produce a book; losing the request (or leaving a
broken file) is the costliest failure.

**Independent Test**: offline, ask to import a URL: the queue shows it waiting; connect: it downloads and the book
appears. Start a large URL import, cut the connection half-way: the job waits; reconnect: it starts again from the
beginning and finishes; the library contains the book once, and no leftover file remains.

**Acceptance Scenarios**:

1. **Given** offline, **When** the reader asks to import a URL or a cloud file, **Then** the job joins the import queue
   (spec 016) as "Waiting for connection", with Cancel; it is not an error.
2. **Given** a waiting job, **When** the connection returns, **Then** the job starts within 5 s, in queue order, without
   any action from the reader.
3. **Given** a download in progress, **When** the connection is lost (or no data arrives for 30 s), **Then** the partial
   download is removed, the job returns to "Waiting for connection" and is retried from the beginning when the connection
   is back — at most 3 automatic attempts; after the third it is "Failed — connection lost" with "Try again" and
   "Remove".
4. **Given** waiting jobs, **When** the reader quits the app, **Then** the quit confirmation of spec 016 counts them as
   pending, and (Desktop) they are NOT kept for the next launch: the reader is told they will be dropped.
5. **Given** a server answers with an error (not found, forbidden, too large, not a book), **Then** the job fails with
   that reason at once — it is never treated as "offline" and never retried automatically.

---

### User Story 3 - Downloads of models survive a lost connection (Priority: P2)

The one-time downloads (translation pair, speech model) behave like imports: refused with a clear reason when offline,
cleaned up when interrupted, restartable with one tap; the feature works without the network once the model is on the
device.

**Why this priority**: less frequent than imports, and nothing is lost if they fail, but a half-downloaded model must
never be used or kept.

**Independent Test**: start a translation-model download, cut the connection: the panel says the download stopped
because the connection was lost, with "Try again"; no partial model remains (Settings → Storage shows none); reconnect and
try again: it downloads and translates; disconnect again: translation of that pair still works.

**Acceptance Scenarios**:

1. **Given** a model download in progress, **When** the connection is lost, **Then** the download stops, partial files are
   removed, and the panel offers "Try again" (no automatic retry — the reader is waiting in front of it).
2. **Given** a model is fully on the device, **When** offline, **Then** its feature works with no network message
   (translation, transcription).
3. **Given** the speech-model download (transcription), **When** it fails for lack of network, **Then** no transcription
   job is created and the existing `DECODE_FAILED` / `FEATURE_DISABLED` rules are unchanged.

---

### User Story 4 - Online-only book files (Priority: P3)

A book whose file is a cloud placeholder cannot be opened offline (the operating system cannot fetch it). The reader is
told so where it matters, and can open it as soon as the connection is back.

**Why this priority**: the opening screen of spec 017 already explains it; this story adds only the retry once the
connection is back and the library hint.

**Independent Test**: with a OneDrive "online-only" PDF in the library and the computer offline, open it: the opening
screen explains the file is not available offline; reconnect: "Try again" opens it.

**Acceptance Scenarios**:

1. **Given** offline and a placeholder book, **When** the reader opens it, **Then** spec 017's `not_available_offline`
   screen is shown, with "Try again" enabled only once the connection is back (and a short note while it is not).
2. **Given** the opening screen is showing that error, **When** the connection returns, **Then** "Try again" becomes
   available by itself within 5 s; the book is not opened without the reader's tap.

---

### Edge Cases

- Connection flaps (on / off / on within seconds): waiting jobs start at most once per return; a job never runs twice at
  the same time; marks appear / disappear without flicker (a change must last 2 s before it is shown).
- Online by the system's signal but nothing reachable (captive portal, VPN down, DNS broken): handled by the 15 s
  no-response limit (Story 1 sc. 4) and the 30 s no-data limit (Story 2 sc. 3).
- A cloud token expires while offline: refreshing it fails for lack of network — the account stays linked and is refreshed
  at the next online use; only a refusal from the provider (revoked access) signs it out.
- Metered / slow connection: not treated as offline; downloads show progress as today.
- The reader cancels a waiting job: it is removed at once; nothing was downloaded.
- The same URL / cloud file is queued twice while offline: the duplicate check of the import pipeline still applies when
  the jobs run (the second ends as "Already in your library").
- Offline at launch: the app starts and opens books as usual; no network check delays the start.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Everything outside N1 – N5 MUST work identically with and without a connection and MUST show no network
  message.
- **FR-002**: The app MUST keep ONE connectivity state per host (online / offline), from the operating system's signal,
  updated on change; it is a hint for labels and waiting, never the only proof — an actual network failure counts too.
- **FR-003**: While offline, each N1 – N4 entry point MUST stay visible and be labelled with the reason ("Needs an internet
  connection") and, where the action cannot be deferred, be disabled; nothing may be hidden for being offline.
- **FR-004**: A network operation MUST fail with the offline explanation after 15 s without any response, and a download
  MUST count as interrupted after 30 s without receiving data.
- **FR-005**: Failures MUST be told apart and worded for the reader: no connection / connection lost; the server refused
  or did not find it (with the reason); the file is not a supported book. Technical error text is never shown.
- **FR-006**: URL and cloud imports requested or interrupted while offline MUST wait in the import queue as "Waiting for
  connection", start automatically within 5 s of the connection returning (queue order, one at a time), and be retried at
  most 3 times automatically after a lost connection; then they fail with "Try again" and "Remove".
- **FR-007**: An interrupted download (book or model) MUST leave nothing behind: no partial file, no library row, no model
  folder; a retry starts from the beginning.
- **FR-008**: Model downloads (N3, N4) MUST NOT start while offline, MUST stop and clean up on a lost connection, and MUST
  offer "Try again" without retrying by themselves; a model on the device MUST work offline.
- **FR-009**: A linked cloud account MUST NOT be signed out because a token refresh failed for lack of network.
- **FR-010**: The `not_available_offline` opening error (spec 017) MUST enable its "Try again" only while online and
  update by itself when the connection returns; the book is opened only on the reader's tap.
- **FR-011**: Labels and status changes MUST be announced politely to screen readers (no focus move), carry text or an
  icon besides colour, and every control MUST be at least 44 × 44 pt on the phone.
- **FR-012**: All new texts MUST exist in English and Vietnamese (spec 012), following the Vietnamese glossary.
- **FR-013**: Waiting jobs MUST be counted by the quit confirmation (spec 016); on Desktop they are not kept across
  launches, and the confirmation says so.
- **FR-014**: When an N1 – N5 operation ships on the phone, it MUST follow FR-002 – FR-013 with the phone's own
  connectivity signal.

### Key Entities

- **Connectivity state**: online / offline per host, with when it last changed; read by every N1 – N5 entry point.
- **Import job (spec 016) — new state**: `waiting-for-connection`, with the number of automatic attempts made (0 – 3).
- **Network failure kind**: `offline` (no connection / lost), `timeout`, `refused` (with the server's reason), `not-a-book`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Offline, 100 % of N1 – N4 entry points show the offline explanation before or within 1 s of being chosen;
  none shows a spinner for more than 15 s.
- **SC-002**: After any lost connection (book or model download), 0 partial files, 0 library rows and 0 model folders
  are left behind (checked by the cleanup tests).
- **SC-003**: Waiting imports start within 5 s after the connection returns, and each import ends with exactly one book in
  the library.
- **SC-004**: Reading, marking, drawing, notes, library and settings show no network message and behave the same
  offline (regression pass of the reading flows with the connection off).
- **SC-005**: A linked cloud account is still linked after the app has run offline for 7 days.
- **SC-006**: In a usability check, 9 of 10 readers who hit an offline action can say what to do next (wait / connect /
  try again) without help.

## Assumptions

- The operating system's online / offline signal is available on both hosts; it is trusted only as a hint (FR-002).
- Waiting jobs are not persisted across Desktop launches (spec 016 keeps unfinished jobs only on the phone); persisting
  them is left for later.
- Download resume (continuing a partial download) is not offered: a retry starts from the beginning, which keeps the
  "nothing half-downloaded" rule simple.
- Read aloud uses the operating system's voices; a voice the system streams from the network is the system's matter, and
  a failed utterance is already reported by the read-aloud error path.
- No global "You're offline" banner: reading does not need the network, so the state is shown only where an action needs
  it.
