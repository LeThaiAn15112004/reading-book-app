# Feature Specification: 020-7 — Translate a selection on the phone

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-7)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-014 – FR-017 and the FR-023 trial apply.

**Created**: 2026-12-01

**Status**: Draft

**Depends on**: 020-1 (Tools panel; Translate is also offered from the selection bar).

**Device trial first (FR-023)**: the computer's translation model must run on the phone and meet SC-009 without the app
being closed for lack of memory. If not: an on-device translation engine of the phone is used — still nothing leaves the
phone — with that engine's own language list.

**Input**: split of 020, Story 5 (Translate); clarification 2026-11-30 (computer's language pairs, on-demand models).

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
4. **Given** a model is on the phone, **When** the reader removes it from the app's storage settings, **Then** its space
   is freed and the next use asks to download again.

### Edge Cases

- The phone is offline and the pair's model is not downloaded: the panel says a download is needed when online.
- The download is interrupted: it can be resumed or retried; a partial model is never used.
- Not enough free storage for the model: the app says so before downloading.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-018**: Translation MUST run on the phone itself: no book text is sent off the phone; a language model is
  downloaded only after the reader confirms a prompt that states its size, and can be removed again.
- **FR-018a**: The phone MUST offer the same translation language pairs as the computer; each pair's model is
  downloaded the first time that pair is used (after the FR-018 prompt), never ahead of time. Under the FR-023
  Translate fallback, the pairs are those the fallback engine offers on the phone, and the computer's list is no longer
  required.
- **FR-018b**: A hand-picked source language MUST be remembered per book, as on the computer.

### Key Entities

- **Translation model**: one language pair's model on the phone (state: not downloaded / downloading / ready), with its
  size; removable.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-009**: With the English ↔ Vietnamese model already on the phone, a selected passage of up to 500 characters is
  translated within 5 seconds, with the phone offline (reference pair; the other pairs are checked to work, not timed).

## Assumptions

- Downloads come from the same pinned source as the computer's models.
- The trial result is recorded with the feature (parent SC-011).
