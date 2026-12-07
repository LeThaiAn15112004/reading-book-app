# Feature Specification: 020-7 — Translate a selection on the phone

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-7)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-014 – FR-017 and the FR-023 trial apply.

**Created**: 2026-12-01

**Status**: Implemented (2026-12-07) — device trials D0 / D1 / T1 / T2 / M1 / P1 pending (tasks T002, T018, T025, T039, T052 – T054)

**Depends on**: 020-1 (Tools panel; Translate is also offered from the selection bar).

**Device trial first (FR-023)**: the computer's translation model must run on the phone and meet SC-009 without the app
being closed for lack of memory. If not: an on-device translation engine of the phone is used — still nothing leaves the
phone — with that engine's own language list. The computer's large multilingual model (the one used for every pair
without a dedicated pair model) is tried separately on the same phone (FR-018c); its result only decides whether those
pairs are offered.

**Input**: split of 020, Story 5 (Translate); clarification 2026-11-30 (computer's language pairs, on-demand models).

## Clarifications

### Session 2026-12-06

- Q: On the phone, are the language pairs the computer translates with its large multilingual model (600 MB+
  download, over 1 GB of memory) offered? → A: B — the multilingual model gets its own trial on a real mid-range
  phone; if it passes (the app is never closed for lack of memory), the phone offers every pair the computer does; if
  it fails, the phone offers only the pairs with a dedicated pair model and shows the others as available on the
  computer only.
- Q: What does picking Translate in the Tools panel do on the phone? → A: A — Translate becomes the active tool
  (chip at the top, ✕ turns it off); while it is on, every finished selection is translated at once and no selection
  bar is shown, like the computer's Translate mode and the phone's Mark text tools. When it is off, the selection bar
  still offers Translate.
- Q: May a translation model be downloaded over mobile data (no Wi-Fi)? → A: B — yes; when the phone is on mobile
  data, the download prompt also says so next to the size, and the reader may still download.
- Q: What happens to a model download when the reader leaves the app (another app, screen off)? → A: B — it pauses
  while the app is in the background and resumes by itself from where it stopped when the reader comes back, also
  after the system closed the app and it was opened again; nothing already downloaded is fetched again.
- Q: Once the reader has closed the translation panel and moved on, where do they see the download's progress and
  cancel it? → A: B — in the translation panel and in More → Storage (percentage + Cancel); when it finishes, a short
  message "model ready" appears on whatever screen the reader is on. No bar that stays on every screen.
- Q: While one model is downloading, what happens when the reader picks another pair that needs a download? → A: A —
  one download at a time: after the reader confirms, the second model waits in line ("Waiting" in More → Storage, with
  Cancel) and starts by itself when the first one is done.
- Q: What measure shows that a model download does not slow reading down? → A: B — on a mid-range phone, during the
  largest model's download: page turns, opening another book and moving between Library / Collections / More take at
  most 20% longer than without a download, and no single one stalls for more than 0.5 s.
- Q: How does the reader get rid of translation models they no longer need? → A: More → Storage lists the models
  downloaded on the phone (language pair, size, total) and the reader removes any of them whenever they want, after a
  confirmation; the app never removes one by itself (FR-018g).
- Q: Can the reader keep using the app while a translation runs, on the phone and on the computer? → A: Yes, on both:
  nothing but the translation panel waits for it (FR-018h, SC-009b, same measure as downloads); the computer's
  Translate is fixed in 020-7 if it does not meet this (exception to parent FR-017, noted there).
- Q: On the computer, beyond not freezing, how far does a model download change? → A: B — the computer stays usable
  during a download (SC-009a on the computer too), and closing the panel, making another selection or closing the
  book no longer stops the download; reopening the panel shows its progress, and a short "model ready" message
  appears when it finishes. No download line and no progress in Settings → Storage on the computer.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Translate selected text (Priority: P1)

The reader selects text in an EPUB, PDF, TXT or Markdown book and picks Translate; a panel shows the translation with the
source and target languages, without leaving the page. Translation happens on the phone.

**Why this priority**: the only story of this sub-feature.

**Independent Test**: with the English ↔ Vietnamese model downloaded and the phone offline, translate a 500-character
English passage: the translation appears within 5 seconds.

**Acceptance Scenarios**:

1. **Given** text is selected, **When** the reader picks Translate, **Then** a panel shows the translation with source and
   target languages, without leaving the page.
2. **Given** a language pair has never been used on this phone, **When** the reader picks it, **Then** the app says how
   large the download is and asks before downloading; declining leaves the tool disabled with the reason, and nothing is
   sent anywhere.
3. **Given** the reader changes the source language by hand (or swaps), **When** the book is reopened, **Then** that source
   language is used again for this book, as on the computer.
4. **Given** a model is on the phone, **When** the reader removes it from More → Storage and confirms, **Then** its
   space is freed, the total shown drops by its size, and the next use of that pair asks to download again.
5. **Given** the reader picked Translate in the Tools panel, **When** they finish a selection, **Then** the panel shows
   its translation at once, with no selection bar; picking another selection translates that one; ✕ on the tool chip
   returns to normal reading, where the selection bar offers Translate again.
6. **Given** a model download is running, **When** the reader closes the translation panel, keeps reading, closes the
   book and opens another one or goes to the Library, **Then** every one of those works as usual (no waiting screen,
   no blocked button) and the download keeps going until it finishes or the reader cancels it.
7. **Given** a model download is running and the reader is in the Library, **When** they open More → Storage,
   **Then** the model is listed with its percentage and a Cancel button; **when** the download finishes, **then** a
   short message says the model is ready, without leaving the Library.
8. **Given** a translation is running (on the phone or on the computer), **When** the reader turns pages, closes the
   panel or goes to the Library, **Then** each step responds at once (SC-009b), with no waiting screen.
9. **Given** a model is downloading on the computer, **When** the reader closes the translation panel and keeps
   reading, **Then** the download goes on, the app responds as usual, reopening the panel shows the progress, and a
   short "model ready" message appears when it finishes.

### Edge Cases

- The phone is offline and the pair's model is not downloaded: the panel says a download is needed when online.
- The download is interrupted: it can be resumed or retried; a partial model is never used.
- The reader removes a model while a translation is running with it: as on the computer, the removal is refused with
  "a translation is running, try again in a moment"; nothing is deleted.
- The connection is lost during a download: the download pauses, like in the background, and resumes by itself when
  the phone is online again; the line does not move on.
- A download fails for good (the downloaded file does not match its pinned check, or the source refuses it): that
  model goes back to "not downloaded" with the reason and a Retry; nothing of it is kept; the next model in line starts.
- The reader leaves the app during a download: it pauses; back in the app it resumes from where it stopped. If the
  system closed the app meanwhile, the download resumes on the next launch, without the reader confirming again.
- Not enough free storage for the model: the app says so before downloading.
- The phone is on mobile data: the download prompt states the size and that mobile data will be used; the reader
  decides. If the connection changes from Wi-Fi to mobile data during a download, the download continues.
- The multilingual-model trial failed (FR-018c): a pair that would need that model is listed but cannot be picked; it
  says it is available on the computer only. Nothing is downloaded for it.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-018**: Translation MUST run on the phone itself: no book text is sent off the phone; a language model is
  downloaded only after the reader confirms a prompt that states its size, and can be removed again. When the phone is
  on mobile data (no Wi-Fi) the prompt also says so; the download is still allowed. There is no Wi-Fi-only setting.
- **FR-018a**: The phone MUST offer the same translation language pairs as the computer; each pair's model is
  downloaded the first time that pair is used (after the FR-018 prompt), never ahead of time. Under the FR-023
  Translate fallback, the pairs are those the fallback engine offers on the phone, and the computer's list is no longer
  required. The pairs the computer serves with its large multilingual model are offered only if FR-018c passes.
- **FR-018c**: The computer's large multilingual model MUST be tried on a real mid-range Android phone (same phone as
  the FR-023 trial): it passes when a passage of up to 500 characters is translated with it and the app is never closed
  for lack of memory. Passed → the phone offers every pair the computer offers. Failed → the phone offers only the pairs
  that have a dedicated pair model; every other pair is shown but cannot be picked, with the reason "available on the
  computer only". The result is recorded with the feature, like the FR-023 trial.
- **FR-018b**: A hand-picked source language MUST be remembered per book, as on the computer.
- **FR-018d**: Translate MUST be offered in two places: (1) the selection bar, which translates the current selection;
  (2) the Tools panel, where picking it makes Translate the active tool (shown by the tool chip, ended by its ✕ or by
  picking another tool) — while it is active, each finished selection is translated at once without a selection bar,
  as the computer's Translate mode does. Opening another book ends it, like every active tool.
- **FR-018e**: A model download MUST NOT hold the reader up: once the reader confirms it, the download runs in the
  background and the whole app stays usable — turning pages, marking, searching, closing the book, opening another
  book, the Library, Collections and More. Leaving the page, the book or the screen that started it never cancels it;
  only the reader's own Cancel (or removing the model) does. Translate itself waits for its model; nothing else does.
  While the app is in the background the download pauses (it shows no system notification and does not run outside the app); when the app
  is in front again — also after the system closed it and it was opened again — it resumes by itself from where it
  stopped, without fetching again what is already on the phone.
  Only one model downloads at a time: a model confirmed while another is downloading waits in line, in the order
  confirmed, and starts by itself when the one before it finishes, fails or is cancelled. A waiting model can be
  cancelled; cancelling never touches the others. The line survives the app being closed, like a paused download.
- **FR-018f**: A running or waiting download MUST show its progress (percentage, or "Waiting") and a Cancel button in the translation panel and
  in More → Storage; there is no bar kept on every screen. When it finishes, a short message names the model as ready,
  on whatever screen the reader is on, and Translate can use it at once. More → Storage, not offered on the phone
  today, MUST be offered by this sub-feature at least with the translation models: each with its state (not
  downloaded / waiting / downloading with percentage / paused / ready), its size, Cancel while downloading and Remove when ready.
- **FR-018g**: The reader MUST be able to remove any downloaded translation model themselves from More → Storage, to
  free space they do not need, as on the computer: the list shows every model on the phone with its language pair and
  size, and the total space all models take; Remove asks for confirmation (naming the model and the space it frees),
  then deletes the model entirely — nothing of it stays on the phone — and the freed space and the new total are shown
  at once. Removing a model never touches books, marks, notes or the remembered source languages. The app never
  removes a model by itself.
- **FR-018h**: A running translation (and the loading of its model) MUST NOT hold the reader up, on the phone AND on
  the computer: while it runs, the reader can turn pages, scroll, select, mark, close the panel, close the book, open
  another one and move to any other screen; no screen or button waits for it, and only the translation panel shows that
  it is working. As on the computer, a translation that is no longer wanted — the panel is closed, another selection
  is made, the language is changed or the book is closed — is stopped at once, so it does not keep the phone busy, and
  its result is never shown. This is the one place where 020-7 may change the computer (an exception to parent FR-017): if the
  computer app does not meet SC-009b, it is fixed as part of this sub-feature, without changing what its Translate
  does or shows.
- **FR-018i**: On the computer, a model download MUST NOT hold the reader up either: the app stays usable while it
  runs (SC-009a, measured on the computer too); closing the translation panel, making another selection, changing the
  language or closing the book stops the translation that was waiting for it (FR-018h) but NOT the download, which
  goes on until the model is ready; reopening the panel for that pair shows its progress; when it finishes, a short
  "model ready" message appears on whatever screen the reader is on. Nothing else of the computer's download changes:
  no download line, no progress or Cancel in Settings → Storage, no resume after the app is closed. Second part of the
  020-7 exception to parent FR-017.

### Key Entities

- **Translation model**: one language pair's model, or the multilingual model shared by every pair without one, on the
  phone (state: not downloaded / waiting in line / downloading with percentage / paused while the app is in the
  background / ready), with its size and the bytes already downloaded; removable when ready, cancellable while waiting,
  downloading or paused. Downloads form one line, in the order the reader confirmed them. The multilingual model exists on the
  phone only if FR-018c passed.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-009**: With the English ↔ Vietnamese model already on the phone, a selected passage of up to 500 characters is
  translated within 5 seconds, with the phone offline (reference pair; the other pairs are checked to work, not timed).
- **SC-009a**: On the FR-023 trial phone (and, for FR-018i, on the computer — a mid-range Windows laptop, with the
  multilingual model), while the largest model the phone offers is downloading (the multilingual
  model if FR-018c passed, else the largest pair model), turning 20 pages, opening another book and moving between
  Library, Collections and More each take at most 20% longer (median) than the same steps with no download running,
  and no single step stalls for more than 0.5 s. Measured on the same book and the same steps, with and without the
  download.
- **SC-009b**: While a 500-character passage is being translated (and, separately, while its model is being loaded
  into memory for the first time), the same steps as SC-009a — turning 20 pages, opening another book, moving between
  the main screens — take at most 20% longer (median) than with no translation running, and no single step stalls for
  more than 0.5 s. Checked on the FR-023 trial phone AND on the computer (a mid-range Windows laptop), with the
  English ↔ Vietnamese model.

## Assumptions

- Downloads come from the same pinned source as the computer's models.
- The trial result is recorded with the feature (parent SC-011), and so is the FR-018c result.
