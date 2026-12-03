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

## Clarifications

### Session 2026-12-03

- Q: When the connection is lost or comes back, does the app tell the reader on its own, and when? → A: A short
  self-dismissing notice, ONLY when a URL / cloud import is running or waiting (a model download reports in its own
  panel, never in the notice); it names what is affected and what happens next; nothing is shown while no such import
  exists (FR-015).
- Q: Offline, what does choosing a cloud entry (Google Drive / Dropbox / OneDrive) in the Import menu do? → A: It is
  disabled with "Needs an internet connection to see your files on <provider>"; "From URL" stays usable and queues; a file
  picked from a list that was loaded before the connection dropped still joins the queue as waiting (FR-003, FR-006).
- Q: On Desktop, are imports waiting for the connection kept after quitting and relaunching? → A: Yes — only the request
  (URL / cloud file reference) is kept, never partial data; on relaunch they are back in the queue as "Waiting for
  connection" and start by themselves once online, like the phone's queue (FR-013).
- Q: When a network operation fails for lack of response while the OS still says "online", does the whole app treat itself
  as offline? → A: Yes — one real network failure switches the app-wide state to offline (labels shown, new jobs queue at
  once, no further 15 s waits); the app re-checks about every 30 s and on every OS network change, and returns to online
  as soon as a check succeeds (FR-002).
- Q: Do all offline messages follow one wording pattern, and which parts does it have? → A: Yes — three short parts: what
  cannot be done now → the gentle reason (needs an internet connection) → what will happen / what to do; never the words
  "error" / "failed" for a missing connection; the reassurance "your books still open as usual" only in the import queue
  and the cloud account panel (FR-016).
- Q: When a URL / cloud job is "Waiting for connection" ahead of a local-file job in the one-at-a-time import queue, does
  the local-file job run while offline? → A: Yes — a waiting job holds no place: jobs behind it that need no network run at
  once; when the connection returns, the waiting jobs run in their original order among themselves (FR-006).
- Q: Offline, is the "Try again" of a translation / speech model download disabled until the connection is back, like
  the online-only book's "Try again" (FR-010)? → A: Yes — disabled with a short note while offline, enabled by itself
  within 5 s of the connection returning; the download starts only on the reader's tap (FR-008).
- Q: How many automatic attempts does a URL / cloud import get after lost connections, and does a manual "Try again"
  reset the count? → A: At most 3 download attempts in total (the first + 2 automatic retries); only an attempt that
  actually started downloading counts (waiting does not); a manual "Try again" resets the count to 0 (FR-006).
- Q: Where do the cloud import entries live? → A: The Import control becomes one "Import" button with a dropdown on every
  width, listing Add file, From URL, Audiobook ZIP (when its flag is on) and Google Drive / Dropbox / OneDrive; a cloud
  entry opens that provider's Cloud Sources panel (FR-003).
- Q: Does one failed request switch the app offline even when the internet works? → A: No — the failure is first
  confirmed by a short check to hosts the app already uses; only when that also fails is the app offline; otherwise only
  that server is "not responding", a refusal that is never retried by itself (FR-002, FR-005).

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

1. **Given** the computer is offline, **When** the reader opens the Import menu (the Import button's dropdown, FR-003),
   **Then** "From URL" and each cloud entry stay visible but are marked "Needs an internet connection" (text, not colour
   only) — they are never silently hidden. "From URL" stays usable: the address is entered as usual and the job waits for
   the connection (Story 2). Each cloud entry is disabled with "Needs an internet connection to see your files on
   <provider>" (its file list cannot be fetched; no list from an earlier session is shown).
2. **Given** the computer is offline, **When** the reader selects text and picks Translate for a language pair whose model
   is not on the device, **Then** the panel says the pair needs a one-time download that requires an internet connection,
   with "Try again" disabled until the connection is back (it enables by itself within 5 s); no download is started. A
   pair already downloaded translates as usual.
3. **Given** the computer is offline, **When** the reader opens the cloud account panel, **Then** linked accounts stay
   listed as linked (never signed out) with "You're offline — files can't be listed"; "Link an account" is disabled with
   the same reason.
4. **Given** the app believed it was online but the connection is actually dead (captive portal, broken DNS), **When** a
   network action starts, **Then** it fails within 15 s of no response, never with a technical error text, and a short
   confirmation check (FR-002) decides what it was: if nothing is reachable, it gets the same offline explanation and from
   then on the whole app shows itself offline (labels, new jobs wait) without another 15 s wait, returning to online by
   itself within about 30 s of the connection actually working again; if the internet is reachable and only that server
   is not, it says that server isn't responding (FR-005) and the app stays online.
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

1. **Given** offline, **When** the reader asks to import a URL, or picks a cloud file from a list that was loaded before
   the connection dropped, **Then** the job joins the import queue (spec 016) as "Waiting for connection", with Cancel; it
   is not an error. The cloud file list itself stays on screen as it was, marked "You're offline — this list may be out of
   date", and is not refreshed until the connection is back.
2. **Given** a waiting job, **When** the connection returns, **Then** the job starts within 5 s, in queue order, without
   any action from the reader.
3. **Given** a download in progress, **When** the connection is lost (or no data arrives for 30 s), **Then** the partial
   download is removed, the job returns to "Waiting for connection" and is retried from the beginning when the connection
   is back — at most 3 download attempts in total (the first + 2 automatic retries); after the third it stops waiting and says the book couldn't be added because
   the connection kept dropping (FR-016 wording, no "failed"), with "Try again" and "Remove".
4. **Given** waiting jobs, **When** the reader quits the app, **Then** the quit confirmation of spec 016 counts them as
   pending and says they will continue the next time the app is opened; on relaunch they are back in the queue as
   "Waiting for connection" (in their order) and start by themselves once online.
5. **Given** a server answers with an error (not found, forbidden, too large, not a book), **Then** the job fails with
   that reason at once — it is never treated as "offline" and never retried automatically.
6. **Given** an import is running or waiting, **When** the connection is lost and later returns, **Then** one short notice
   appears at each change ("Connection lost — 1 book will be added when you're back online", then "Back online — adding 1
   book") and dismisses itself; with no URL / cloud import running or waiting, neither change shows anything (FR-015).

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
   removed, and the panel offers "Try again" (no automatic retry — the reader is waiting in front of it), disabled while
   offline and enabled by itself within 5 s of the connection returning.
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
  the same time; marks and the FR-015 notice appear / disappear without flicker (a change must last 2 s before it is
  shown).
- Connection lost while the reader is only reading (no import or download running or waiting): nothing is shown.
- Online by the system's signal but nothing reachable (captive portal, VPN down, DNS broken): handled by the 15 s
  no-response limit (Story 1 sc. 4) and the 30 s no-data limit (Story 2 sc. 3); the first such failure switches the app
  to offline and the 30 s re-check brings it back (FR-002), so the reader waits at most once.
- A cloud token expires while offline: refreshing it fails for lack of network — the account stays linked and is refreshed
  at the next online use; only a refusal from the provider (revoked access) signs it out.
- Metered / slow connection: not treated as offline; downloads show progress as today.
- Offline, a local-file import is added behind a waiting URL job: the local file is imported at once; the URL job keeps
  waiting (FR-006).
- The reader cancels a waiting job: it is removed at once; nothing was downloaded.
- The same URL / cloud file is queued twice while offline: the duplicate check of the import pipeline still applies when
  the jobs run (the second ends as "Already in your library").
- Offline at launch: the app starts and opens books as usual; no network check delays the start.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Everything outside N1 – N5 MUST work identically with and without a connection and MUST show no network
  message.
- **FR-002**: The app MUST keep ONE connectivity state per host (online / offline), from the operating system's signal,
  updated on change; it is a hint for labels and waiting, never the only proof. An actual network failure (no response
  within 15 s, connection lost, host unreachable) MUST be confirmed by one short check (a lightweight request, ≤ 5 s,
  carrying no user, book or account data, sent only to hosts the app already contacts for its own features); when that
  check also reaches nothing, the failure MUST switch the state to offline for the whole app, even while the OS
  says online — every entry point then shows its offline label and new URL / cloud jobs wait at once, with no further 15 s
  wait. While offline-by-failure and the OS says online, the app MUST re-check about every 30 s and on every OS network
  change, with a lightweight request that carries no user, book or account data, and MUST return to online as soon as one
  succeeds (waiting jobs then start, FR-006). An OS "offline" signal stops the re-checks until the OS reports a change.
- **FR-003**: The Library's Import control MUST be ONE "Import" button whose dropdown lists every way to add a book:
  "Add file", "From URL", "Audiobook ZIP" (only while its feature flag is on) and one entry per cloud provider (Google
  Drive, Dropbox, OneDrive; a provider this build does not offer shows the existing "unavailable" label); choosing a cloud
  entry opens that provider's Cloud Sources panel. While offline, each N1 – N4 entry point MUST stay visible and be labelled with the reason ("Needs an internet
  connection") and, where the action cannot be deferred, be disabled; nothing may be hidden for being offline. "From URL"
  is deferrable (it queues); a cloud entry is not (its file list needs the network) and is disabled; the app MUST NOT keep
  or show a cloud file list from an earlier session.
- **FR-004**: A network operation MUST fail with the offline explanation after 15 s without any response, and a download
  MUST count as interrupted after 30 s without receiving data.
- **FR-005**: Failures MUST be told apart and worded for the reader: no connection / connection lost; the server refused,
  did not find it or is not responding while the internet is reachable (with the reason — a refusal, never "offline",
  never retried by itself); the file is not a supported book. Technical error text is never shown.
- **FR-006**: URL and cloud imports requested or interrupted while offline MUST wait in the import queue as "Waiting for
  connection", start automatically within 5 s of the connection returning (queue order, one at a time), and get at most 3
  download attempts in total (the first + 2 automatic retries after a lost connection); only an attempt that actually
  started downloading counts — time spent waiting does not. After the third they stop with "Try again" and "Remove"; a
  manual "Try again" resets the count to 0. A waiting job MUST NOT
  block the queue: a job behind it that needs no network (local file) runs at once; when the connection returns, the
  waiting jobs run in their original order among themselves, still one job at a time overall.
- **FR-007**: An interrupted download (book or model) MUST leave nothing behind: no partial file, no library row, no model
  folder; a retry starts from the beginning.
- **FR-008**: Model downloads (N3, N4) MUST NOT start while offline, MUST stop and clean up on a lost connection, and MUST
  offer "Try again" without retrying by themselves; that "Try again" MUST be disabled (with a short note) while offline and
  enable by itself within 5 s of the connection returning, like FR-010; the download starts only on the reader's tap. A
  model on the device MUST work offline.
- **FR-009**: A linked cloud account MUST NOT be signed out because a token refresh failed for lack of network.
- **FR-010**: The `not_available_offline` opening error (spec 017) MUST enable its "Try again" only while online and
  update by itself when the connection returns; the book is opened only on the reader's tap.
- **FR-011**: Labels and status changes MUST be announced politely to screen readers (no focus move), carry text or an
  icon besides colour, and every control MUST be at least 44 × 44 pt on the phone.
- **FR-012**: All new texts MUST exist in English and Vietnamese (spec 012), following the Vietnamese glossary.
- **FR-013**: Waiting jobs MUST be counted by the quit confirmation (spec 016), which says they will continue at the next
  launch. On both hosts a URL / cloud job that is waiting — or downloading when the app quits — MUST be kept across
  launches as its request only (URL, or provider + account + file reference; never tokens, never partial data; a partial
  download is removed by the startup sweep) with its download-attempt count, and restored in order as "Waiting for
  connection". A restored cloud job whose account is no longer linked fails with "Link your <provider> account again" and
  "Remove"; it is never retried automatically.
- **FR-014**: When an N1 – N5 operation ships on the phone, it MUST follow FR-002 – FR-016 with the phone's own
  connectivity signal.
- **FR-015**: When the connectivity state changes (after the 2 s steadiness rule) while at least one network operation is
  running or waiting — ONLY URL / cloud import jobs count — the app MUST show ONE short self-dismissing notice, announced
  politely (FR-011), that names what is affected and what happens next, e.g. "Connection lost — 2 books will be added when
  you're back online" / "Back online — adding 2 books". With no such operation, NO notice is shown (a reader who is only
  reading is never interrupted). One notice per change, never repeated while the state holds. A model download (N3, N4)
  is never counted in the notice: it shows its own state and reason in its panel (Story 3).
- **FR-016**: Every message about a missing or lost connection (labels, notices, panels, queue states, the quit
  confirmation) MUST follow ONE pattern of three short parts, in this order: (1) what cannot be done now, naming the thing
  ("The English–Vietnamese translation can't be downloaded yet"); (2) the reason, said gently — it needs an internet
  connection — without blaming the reader or the device; (3) what will happen or what to do ("it will continue when you're
  back online" / "Try again"). A short label may carry parts 1 – 2 only when part 3 is shown on choosing it. Words such as
  "error" or "failed" MUST NOT be used for a missing connection (they stay for real refusals, FR-005). The reassurance
  that books still open as usual appears ONLY in the import queue card and the cloud account panel. Vietnamese texts
  follow the spec 012 glossary (no "bạn").

### Key Entities

- **Connectivity state**: online / offline per host, with when it last changed and why it is offline (`os-signal` or
  `network-failure`, the latter re-checked about every 30 s); read by every N1 – N5 entry point.
- **Import job (spec 016) — new state**: `waiting-for-connection`, with the number of download attempts started (0 – 3, reset to 0 by a manual "Try again");
  persisted across launches as its request (URL, or provider + account + file reference) and attempt count, in queue order.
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
- **SC-007**: 100 % of the new offline texts, in English and Vietnamese, have the three parts of FR-016 and none uses
  "error" / "failed" (or "lỗi" / "thất bại") for a missing connection (checked by a catalogue review / test).

## Assumptions

- The operating system's online / offline signal is available on both hosts; it is trusted only as a hint (FR-002).
- Waiting URL / cloud jobs are persisted across Desktop launches as requests only (spec 016 already does this on the
  phone with `import-queue.json`); local-file jobs keep spec 016's behaviour.
- Download resume (continuing a partial download) is not offered: a retry starts from the beginning, which keeps the
  "nothing half-downloaded" rule simple.
- Read aloud uses the operating system's voices; a voice the system streams from the network is the system's matter, and
  a failed utterance is already reported by the read-aloud error path.
- No global "You're offline" banner or permanent indicator: reading does not need the network, so the state is shown only
  where an action needs it, plus the event notice of FR-015 when a running or waiting URL / cloud import is affected.
