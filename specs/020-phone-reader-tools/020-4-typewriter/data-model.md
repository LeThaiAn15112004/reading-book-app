# Data model: 020-4 — Typewriter note on a PDF page

No new stored data, no migration. The phone writes the computer's Typewriter rows into its own `notes` table; the
editing session, the defaults and the chrome additions below are the computer's stores or session-only.

## Stored row (unchanged — `notes` + `note_json`, style kind `typewriter`)

| Field | Content | Rule (Main's, now also the Mobile store's) |
|---|---|---|
| `note` | the plain text, untrimmed, NFC | `isValidTypewriterText`: non-blank, ≤ 10 000 characters |
| `pdfAnnotation.rects[0]` | the box on its page (normalized) | `isValidTypewriterBox`: inside the page, width ≥ 4 % of the page |
| `pdfAnnotation.typewriter` | `base` style + sparse styled `runs` (offsets into `note`) + paragraph `align` | required for `typewriter`, forbidden for every other kind; checked against `note` by `parsePdfAnnotation` |
| `colorHex` | the base colour | `isTypewriterColor` |

Listed in the Notes list (text + page). Never written into the PDF from the phone (FR-009a).

## Editing session (`typewriterEditorStore`, the computer's, session-only)

`{ editingId | null (new note), pageIndex, box, heightRatio, text, doc, selection, pending, epoch, truncated }` plus its
own typing undo / redo. Ends by commit (tap outside, Back, Done) — one history step — or by discarding an empty new note.

## Defaults (`pdfTypewriterPrefsStore`, `readmate.pdfTypewriterPrefs.v1`)

`{ style: { family, size, color, bold, italic, underline, strike }, align }` — new notes only; reset by Reset App
Settings. The phone WebView keeps its own copy.

## Chrome additions (core `phone-reader-chrome.ts`)

| Addition | Rule |
|---|---|
| layer `typewriterEdit` | open while a session is open; Back / a tap on the page commit it; no swipes |
| selection kind `typewriter` | the drawing selection (020-3) is one of stroke / shape / typewriter note |

## State transitions

```text
Typewriter active ──tap──▶ new session (default width) ──type──▶ … ──tap outside / Back / Done──▶ note saved (1 step)
Typewriter active ──F1 drag──▶ new session (dragged box)      empty new session ──commit──▶ nothing saved
normal reading / Typewriter ──tap note──▶ selected [drawingSelection] ──tap again / Edit──▶ editing session of that note
selected ──drag body / handle──▶ moved / resized (1 step)       selected ──Delete──▶ removed (1 step)
editing ──format row / Aa──▶ style of range / caret (session step)   selected (not editing) ──Properties──▶ whole box (1 step)
```
