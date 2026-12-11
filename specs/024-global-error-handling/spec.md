# Feature Specification: 024 — No crash, no blank screen: catch every error, keep the reader somewhere usable

**Feature Branch**: `024-global-error-handling`

**Created**: 2026-12-10

**Status**: Draft

**Input**: User description: "Global exception handling across the whole app (Desktop Electron Main + renderer, Mobile
Expo host + WebView): no error should crash the app or leave a blank/red screen; instead catch it, keep the user in a
usable place (redirect to a safe screen such as Library or the previous screen), show a friendly error message in the
UI language (EN/VI) and suggest what to do next (retry, go back, reopen the book, restart the app, check the file...).
Scope only: catching, redirecting, notifying + advice. No crash reporting to servers, no telemetry."

## Scope

Today errors are caught only where someone expected them (IPC handlers, file / SQLite work, imports, PDF sync…). An
error anywhere else is not caught by anything: a failure while drawing a screen leaves a blank window, a failed task
nobody waits for disappears silently or (on the phone, in development builds) shows a full red screen, and a failure in a
native module on the phone can stop the app (example: the ads SDK refusing a call made before it was ready).

This spec adds the LAST line of defence on every layer the reader can see or depend on:

| # | Layer | What can go wrong today |
|---|---|---|
| L1 | The interface (screens, dialogs, panels, reader surfaces) on both hosts | an error while drawing → blank window / white WebView |
| L2 | Background work in the interface (stores, timers, event handlers, unawaited tasks) | error lost silently, or the action looks like it did nothing |
| L3 | Desktop's main process | an uncaught error ends the process or leaves the window unresponsive |
| L4 | The phone host around the WebView (native services, native modules, the WebView itself) | red screen, app closes, WebView goes white after its process dies |

**In scope**: catching, keeping the reader on a usable screen (or moving them to one), telling them in plain words in the
app's language what happened and what they can do next.
**Out of scope**: sending error reports anywhere (no crash reporter, no telemetry, nothing leaves the device); fixing the
individual bugs that cause errors; changing the existing, already-specified error flows (spec 017 book opening, spec 021
offline, import queue results…) — they keep their own messages, this spec only covers what falls through them.

## Clarifications

### Session 2026-12-10

- Q: Where and in what form is the notice for a failed background action (L2) shown? → A: A toast in the app's existing toast style — bottom of the window on Desktop, just above the tab bar on the phone; disappears by itself after ~6 s, has ✕ and at most one action button (e.g. "Try again").
- Q: What does a failed screen or panel (L1) look like? → A: Two sizes, current theme colours: a compact inline box in place of a failed panel / dialog / card (icon, one sentence, "Try again"); a centred page for a failed screen (title, 1–2 sentences of advice, primary "Try again", secondary "Go back" / "Go to Library").
- Q: On the phone, how do the full-screen error page and Android Back behave? → A: The page fills the content area with the bottom tab bar still visible; Android Back = "Go back" (previous screen, or the Library when there is none); buttons stacked full-width, primary on top.
- Q: Is there a "Details" toggle, and what does it show? → A: Yes, only on error pages and inline error boxes (never on toasts); collapsed by default; shows the error code and time with a "Copy" button.
- Q: What does the reader see after the phone reloads the WebView, or when Desktop cannot continue? → A: Phone: a short "Recovering…" screen, then the Library or the open book, plus a toast "The app was recovered, your data is safe". Desktop: a system dialog in the app's language with "Restart" (default) and "Quit".
- Q: When is Desktop's background process considered unable to continue (FR-009)? → A: It keeps running except when (1) the database connection is lost, (2) the main window is broken and cannot be recreated, or (3) 5 or more uncaught errors occur within 1 minute.
- Q: How does Desktop handle a crashed or hung window (FR-010)? → A: A crashed drawing process is reloaded once automatically to the Library with a "recovered" toast; a second crash within 2 minutes shows a dialog "Reload" / "Quit"; a window unresponsive for more than 10 s asks "Wait" / "Reload".
- Q: On the phone, is a failing native feature turned off for the session, and is the reader told (FR-011)? → A: Reader-started features (read aloud, audio, files…) show a toast and can be retried; after 3 failures in a row the feature is off until the app is reopened and its button shows the reason with "Restart the app". A broken local server is treated as a dead WebView ("Recovering…"). Ads are turned off silently for the session.
- Q: What if the phone's WebView dies again and again (FR-012)? → A: At most 2 automatic recoveries within 2 minutes; the 3rd stops on the start-up error page with "Try again" and the advice "Close other apps or restart the phone"; if the WebView died while a book was open, the recovery after that goes to the Library instead of reopening the book.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A broken part of the screen does not take the whole app down (Priority: P1)

The reader is using the app and one part of the interface fails while drawing (a panel, a dialog, a reader view, a whole
screen). Instead of a blank window or a red screen, they see the rest of the app still working and, in place of the
broken part, a short message in their language with what they can do: try again, go back, or go to the Library.

**Why this priority**: a blank or red screen is the worst experience the app can give — the reader cannot do anything and
usually believes their data is gone. Containing it is the core of this feature.

**Independent Test**: make a single panel, then a whole screen, fail on purpose (development switch); check that the
rest of the app stays usable, the message appears in EN and VI, and each offered action works.

**Acceptance Scenarios**:

1. **Given** the Reader is open, **When** a side panel (e.g. Notes, Table of contents) fails to draw, **Then** only that
   panel is replaced by an error message with "Try again", the book stays open and readable.
2. **Given** any screen, **When** the whole screen fails to draw, **Then** the reader sees an error page with "Try again",
   "Go back" and "Go to Library", the app's navigation stays available, and nothing is blank.
3. **Given** the error page is shown, **When** the reader presses "Try again" and the cause is gone, **Then** the screen
   is drawn normally without restarting the app.
4. **Given** "Try again" fails a second time in a row, **Then** the message changes to suggest going to the Library or
   restarting the app, and "Try again" is not offered in a loop.
5. **Given** the reader was reading a book, **When** the Reader screen fails, **Then** the reading position saved before
   the failure is kept and reopening the book returns to it.

---

### User Story 2 - An action that fails says so and suggests what to do (Priority: P1)

The reader triggers an action (save a setting, add to a collection, export, delete, open a file…) and something
unexpected fails in the background where no specific message exists. Instead of nothing happening, a short notice
tells them the action did not complete and what they can try.

**Why this priority**: silent failures make the reader repeat actions, lose trust and lose work; it is the second most
common way an error hurts the experience.

**Independent Test**: make an action's background work fail on purpose; check that a notice appears once, in the app's
language, with advice, and that the app stays usable.

**Acceptance Scenarios**:

1. **Given** any screen, **When** background work started by the reader fails without its own message, **Then** a
   non-blocking notice says the action could not be completed and gives one piece of advice (try again / check the file
   / restart the app).
2. **Given** the same failure happens many times in a short time, **Then** the reader sees one notice, not a stack of
   them.
3. **Given** a failure in work the reader did not start (a background refresh), **Then** no notice interrupts them unless
   what they are looking at is now wrong or incomplete.
4. **Given** an existing flow already shows its own error (book opening, import, offline), **Then** no second, generic
   notice is shown for the same failure.

---

### User Story 3 - The Desktop app never just disappears (Priority: P2)

On the computer, an unexpected error in the part of the app that runs behind the window (file access, database, tray,
reminders, sync) does not close the app or freeze the window. The reader is told something went wrong in plain words,
work in progress is saved, and if the app truly cannot continue it says so and offers to restart.

**Why this priority**: rarer than interface errors but more damaging — an app that vanishes can lose the last reading
session and unsaved edits.

**Independent Test**: trigger an unexpected error in the background process on purpose; check the window stays
responsive, the notice appears, and in the "cannot continue" case the restart choice works and the reading session is
saved.

**Acceptance Scenarios**:

1. **Given** the app is running, **When** an unexpected error happens in the background process and the app can continue,
   **Then** the window stays responsive and the reader sees a notice only if something they asked for failed.
2. **Given** the app cannot continue safely, **Then** the reading session and pending edits are saved first, and the
   reader sees a dialog in their language explaining it and offering "Restart" (the default button) or "Quit".
3. **Given** the window's own drawing process stops (crashes or hangs), **Then** the app shows a message with "Reload"
   instead of a frozen or white window, and reloading returns to a safe screen.

---

### User Story 4 - The phone app never shows a red screen or closes on an error (Priority: P2)

On the phone, an error in a native part (ads, read aloud, audio, files, the local server) or in the WebView's own
process does not close the app or show a developer error screen. The feature concerned stops quietly or with a short
notice, and the rest of the app keeps working.

**Why this priority**: the phone is where the reported crash happened (ads SDK); a closed app on a phone is lost
reading time and a bad store review.

**Independent Test**: make a native service call fail on purpose and kill the WebView process; check the app stays open,
the notice / reload appears, and the reader lands on a usable screen.

**Acceptance Scenarios**:

1. **Given** a native feature fails (e.g. ads cannot initialise), **Then** that feature is turned off for the session,
   the app stays open, and — for an optional feature like ads — the reader is not shown any message.
2. **Given** the WebView's process is killed or crashes, **Then** the host reloads the interface and returns the reader
   to the Library (or the book they had open, at its saved position), with a short notice.
3. **Given** a release build, **Then** no developer error screen (red / yellow box) can ever be shown to the reader.

---

### Edge Cases

- An error happens while the error message itself is being shown → a plain, minimal fallback message (no further
  styling, no animation) is shown instead; never a loop.
- An error happens on the Library screen (the usual safe place) → its error page offers "Try again" and "Restart the
  app", never "Go to Library".
- Errors repeat endlessly (e.g. every frame) → caught once, shown once; the failing part stays replaced until the reader
  acts.
- An error during app start (before any screen exists) → a minimal start-up error page in the app's language with
  "Try again" and advice, not a blank window.
- An error while the reader is editing (TXT, typewriter note) → unsaved text is kept where the existing save loop allows,
  and the message says whether the latest change was saved.
- The app language is not known yet (very early failure) → the message uses the system language rule, else English.
- The error message contains user data (book title, file path) → never shown raw; messages name the action, not
  internal details; technical details are only available behind a "Details" toggle that shows no file paths.
- Errors on the phone while the app is in the background → nothing is shown until the reader returns, and then only if
  something they are looking at is affected.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every screen, dialog and panel of the interface (both hosts) MUST be contained so that an error while
  drawing it replaces only that part with an error message; the app's navigation MUST stay usable.
- **FR-002**: The smallest sensible part MUST be replaced: a failing side panel, dialog or card replaces only itself; a
  failing reading surface replaces the reading area but keeps the Reader's top bar (Back); a failing screen replaces
  the screen. A replaced panel / dialog / card shows a compact inline box (icon, one sentence, "Try again"); a replaced
  screen shows a centred error page (title, 1–2 sentences of advice, primary "Try again", secondary "Go back" / "Go to
  Library"). Both use the current theme's colours. On the phone the error page fills the content area with the bottom
  tab bar still visible, its buttons are stacked full-width with the primary on top, and Android Back acts as "Go back"
  (previous screen, or the Library when there is none).
- **FR-003**: Every error message MUST state, in the app's interface language (English or Vietnamese, following spec
  012's catalogue and glossary), (a) what could not be done in plain words and (b) at least one concrete thing the reader
  can do next.
- **FR-004**: Error messages MUST offer the actions that make sense for the place: "Try again" (redraw / redo the action),
  "Go back" (previous screen), "Go to Library" (safe screen), "Reopen the book", "Restart the app"; never an action that
  leads back to the same failing place.
- **FR-005**: After two failed "Try again" in a row for the same part, the message MUST stop offering "Try again" first
  and suggest going to the Library or restarting the app.
- **FR-006**: Errors from background work that nothing else handled MUST be caught on both hosts; if the work was started
  by the reader, a single non-blocking notice with advice MUST be shown as a toast in the app's existing toast style (bottom of the window on Desktop, just above the tab bar on the phone), closing by itself after about 6 seconds, with a ✕ and at most one action button; otherwise it MUST be recorded locally only.
- **FR-007**: Identical errors within a short window (default 10 seconds) MUST produce at most one notice.
- **FR-008**: Errors already handled by an existing flow (spec 016 import queue, 017 book opening, 021 offline, any
  result carrying its own error code) MUST NOT produce an additional generic notice.
- **FR-009**: On Desktop, an uncaught error in the background process MUST NOT end the app when it can continue; when it
  cannot, (only when the database connection is lost, the main window is broken and cannot be recreated, or 5 or
  more uncaught errors occur within 1 minute) the app MUST first save the reading session and pending edits (same flush as quitting), then show a dialog in
  the app's language with "Restart" (the
  default button) and "Quit", as a system dialog.
- **FR-010**: On Desktop, if the window's drawing process crashes or stops responding, the first crash MUST be reloaded
  automatically to the Library with a "recovered" toast; a second crash within 2 minutes MUST show a dialog "Reload" /
  "Quit" instead (never an automatic reload loop); a window unresponsive for more than 10 seconds MUST ask "Wait" /
  "Reload". A reload always returns to a safe screen.
- **FR-011**: On the phone, an error in a native feature MUST NOT close the app. A feature the reader started (read
  aloud, audio, files…) MUST show a toast and stay retryable; after 3 failures in a row it MUST be turned off until the
  app is reopened, its button showing the reason and "Restart the app". A failure of the local file server MUST be
  handled as a dead WebView (FR-012). Optional features (ads) MUST be turned off for the session without any message.
- **FR-012**: On the phone, if the WebView's process dies or the interface stops loading, the host MUST reload it and
  bring the reader back to the Library or to the open book at its saved position: a short "Recovering…" screen first,
  then a toast saying the app was recovered and the data is safe. At most 2 automatic recoveries within 2 minutes; the
  3rd MUST stop on the start-up error page (FR-018) with "Try again" and the advice to close other apps or restart the
  phone. If the WebView died while a book was open, the next recovery MUST go to the Library, not reopen that book.
- **FR-013**: A release build MUST never show a developer error screen (red / yellow box) or a raw stack trace.
- **FR-014**: Messages MUST NOT show file paths, raw error text or internal names by default; error pages and inline
  error boxes (never toasts) MUST have a "Details" toggle, collapsed by default, showing only a short error code and the
  time with a "Copy" button — never a path or user content.
- **FR-015**: Errors MUST be recorded only on the device (a bounded local log, oldest entries dropped); nothing is sent
  over the network.
- **FR-016**: Data already saved MUST never be lost because of a caught error. When the Reader (or a text being edited:
  TXT, typewriter note) fails, the app MUST try to save the latest change first, and the message MUST say whether it was
  saved or could not be saved.
- **FR-017**: A failure of the error display itself MUST fall back to a minimal plain message and never loop.
- **FR-018**: Errors during app start-up MUST show a start-up error page with "Try again" and advice instead of a blank
  window, on both hosts.
- **FR-019**: Every new message and button text MUST exist in both English and Vietnamese (the release gate of spec 012
  applies).
- **FR-021**: "Restart the app" MUST actually restart the app on both hosts (Desktop relaunches the process, the phone
  reloads its interface from a fresh start), after the same save as quitting.
- **FR-022**: Error pages, inline error boxes and the start-up page MUST be announced to assistive technology as an
  alert, move keyboard focus to their primary action, and show the app's keyboard focus ring.
- **FR-023**: Errors that happen while the phone app is in the background MUST be held and shown (at most one notice)
  when the reader returns, only if they started the action or what is on screen is affected.
- **FR-020**: A development-only switch MUST allow making each layer (L1–L4) fail on purpose, to check this spec; it MUST
  be absent from release builds.

### Key Entities

- **Caught error**: what failed (layer L1–L4, place), whether the reader started it, a short code, the time; never
  user content or paths.
- **Error message**: the text shown to the reader (what failed + advice) and the list of actions offered for that place.
- **Local error log**: a bounded list of caught errors kept on the device for diagnosis, never sent anywhere.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every forced failure of the development switch (L1–L4, both hosts), the app stays open and usable in
  100 % of runs: no blank window, no white WebView, no red screen, no app exit.
- **SC-002**: In 100 % of those runs, the reader sees a message in the current interface language (checked in English and
  Vietnamese) that names what failed and gives at least one action.
- **SC-003**: From any contained error, the reader can reach a working screen (Library or the previous screen) in one tap
  / click.
- **SC-004**: After a forced Desktop background-process failure that cannot continue, the reopened book returns to the
  position it had before the failure (0 lost reading positions in the test set).
- **SC-005**: Repeating the same failure 20 times within 10 seconds shows exactly one notice.
- **SC-006**: No network request is made by the error handling in any run (checked with the network monitor).
- **SC-007**: No existing error flow (book opening, import, offline) shows a duplicate generic notice in its own tests.

## Assumptions

- "Safe screen" means the Library hub on both hosts; on the Library itself the fallback is "Try again" / "Restart".
- The default duplicate-notice window is 10 seconds; the local log keeps the most recent 200 entries.
- Ads (spec 023) and other optional features fail silently, as they bring no value the reader asked for.
- Existing error-specific flows (specs 016, 017, 021, import results) keep their wording and are not reworked.
- The fix of individual bugs found while testing (such as the ads SDK call order) is separate work.
- Some native SDKs throw on their own thread (e.g. the ads SDK called in the wrong order); such errors cannot be caught
  by the app's code and are prevented by ordering / guarding each such call where it is made — US4 scenario 1 covers
  failures the app CAN observe (a rejected call, an error event).
- The phone covers Android first (iOS is not built yet); iOS follows the same rules when it is built.
