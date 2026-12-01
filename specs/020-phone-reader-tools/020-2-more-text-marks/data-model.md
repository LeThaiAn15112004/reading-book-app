# Data model: 020-2 — Squiggly, Replace, Insert on the phone

No new stored data. The marks are the existing `notes` rows the computer writes; this feature only makes the phone
create three more `styleKind`s. Everything else below is session-only.

## Mark kinds (core `app-models/phone-text-marks.ts`)

| Group | Kinds | Rule |
|---|---|---|
| Line kinds | `highlight` · `underline` · `squiggly` · `strikethrough` | made in one step; the mark panel switches freely among them (FR-011a) |
| Text kinds | `replace` · `insert` | made only with their text (FR-011b); keep their kind for life (FR-011a) |

## Stored row per new kind (unchanged schema — `notes` + `note_json`)

| Kind | Where it sits | `note` | Colour |
|---|---|---|---|
| `squiggly` | the selection (EPUB CFI range / PDF page rects / MD points / TXT offsets) | — (optional, like any mark) | current mark colour |
| `replace` | the selection | the replacement text, **required, non-empty after trimming the ends** | current mark colour |
| `insert` — PDF | a caret box at the END of the selection's last line (`pdfAnnotation.caret: true`, one rect) | the inserted text, required | `#ec407a` |
| `insert` — Markdown | the collapsed point at the selection's end (`before` / `after` = the text around it) | the inserted text, required | `#ec407a` |
| `insert` — EPUB / TXT | the selection (range; drawn as a dashed underline, as the computer draws it) | the inserted text, required | `#ec407a` |

`insertShapeFor(format)`: `pdf`, `md` → `'caret'`; `epub`, `txt` → `'range'`.

## Mark text (FR-011b)

`normalizeMarkText(text)`: leading / trailing whitespace removed, inner text untouched; `null` when nothing is left
(→ no mark). The same rule decides whether Done is enabled.

## Pending text mark (session-only)

```text
PendingTextMark { kind: 'replace' | 'insert', snapshot: <the format's pending selection>, colorHex }
```

Taken when the input bar opens; read once by Done; dropped by Cancel / Back / a tap on the page / leaving the book.

## Chrome additions (core `phone-reader-chrome.ts`)

| Addition | Rule |
|---|---|
| layer `'markText'` | the input bar; Back / tap-middle close it (= Cancel); while open: no selection bar, no tool chip |

### State transitions

```text
selection bar ──Replace / Insert──▶ [markText] ──Done (text)──▶ mark made, normal reading (or next selection with the tool)
[markText] ──Cancel / Back / empty Done──▶ no mark; selection bar back (bar flow) / tool still active (tool flow)
selection bar ──line style──▶ [line popover] ──Underline / Squiggly / Strikethrough──▶ mark made
[line popover] ──Back──▶ selection bar
```

## Tools catalogue change (core `phone-reader-tools.ts`)

`squiggly`, `replace`, `insert`: `shippedOnPhone: true` (kind `mark`, `hasOptions: true` — the colour). Every format now
lists `mark: [highlight, underline, squiggly, strikethrough, replace, insert]`.
