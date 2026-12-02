# Quickstart: validating 020-4 — Typewriter on the phone

## Automated checks (repository root)

```bash
npm run sdk:test            # incl. typewriter-phone (scrollToRevealCaret, diffTextEdit, nextTypewriterAlign), tools, chrome
npm run mobile:test         # incl. typewriter saves with Main's rule (store + bridge)
npm run mobile:typecheck:web
npm run typecheck           # the computer still compiles: renderer additions are optional
npm run lint
npm run check:boundaries
```

## Device trial FIRST (parent FR-023, research R2) — Android, Gboard and Samsung Keyboard

| # | Steps | Pass when |
|---|---|---|
| T1 | Dev build debug page: type the 20 scripted notes (Vietnamese Telex and VNI, backspace inside and after words, a correction mid-word, a predictive suggestion, paste) in place on the page | 20 / 20 saved texts equal the expected text (SC-401) |
| T2 | Same with the fallback text field | 20 / 20 (it must pass: it is the fallback) |

Record the result (passed / fallback used) in `spec.md` (parent SC-011) before building on it.

## Device pass (one PDF)

| # | Steps | Expected | Spec |
|---|---|---|---|
| 1 | Tools → Draw group → Typewriter; tap the page; type "Ghi chú quan trọng"; tap outside | Box at the tap, keyboard open, box above it; saved; chip shows Typewriter | US1 sc. 1 – 3, clarification 1 |
| 2 | Drag a box; type 3 lines; keep typing to the bottom | Box of the dragged size; grows; never cut off | US1 sc. 1, 4 |
| 3 | Tap near the bottom of the page | Page moves so the box and caret stay above the format row and keyboard | US1 sc. 2, SC-404 |
| 4 | Select "quan trọng" → B → colour red; caret at end → I → type " nhé"; Align → centre | Only the range bold red; " nhé" italic; paragraph centred; keyboard never closes for B / I / U / S / Align | US2, SC-403 |
| 5 | "Aa" → pick another family; a family without italic | Applied; italic disabled with the reason | US2 sc. 5 |
| 6 | Size so large the text would leave the page | Refused with the computer's message | US2 sc. 6 |
| 7 | Tools off; tap a note; drag its body; drag a handle; tap again / Edit; Delete; Undo ×3 | Selected (handles ≥ 44 pt, panel Edit · Properties · Delete); moved; resized; editing; removed; restored step by step | US3 |
| 8 | Properties of a note → size 18 | Whole box 18 pt; defaults unchanged | US3, US4 |
| 9 | Typewriter options → 18 pt blue italic; new note; restart app | New note uses them; kept after restart; Reset App Settings restores the default | US4 |
| 10 | Two fingers while Typewriter is on; a press at the screen edge | Zoom / pan / turn, no box; edge press creates nothing | FR-008 |
| 11 | Back while typing; Back on a selected note | Commits the note; deselects | US1 sc. 3, US3 sc. 1 |
| 12 | Notes list | Notes listed with page and text; tap jumps and selects | US3 sc. 5 |
| 13 | Same notes made on the computer; screenshots side by side | Identical look (10 notes, all styles / alignments) | SC-402 |
| 14 | Rotate while typing; emoji keyboard open | Box stays, text and caret kept, box above the keyboard | Edge cases |
| 15 | Close and reopen the book; compare the PDF's SHA-256 | Every note back with its styling; file unchanged | SC-005, FR-009a |
| 16 | Vietnamese UI; TalkBack on the format row, panel, handles | All texts Vietnamese; every control named, toggles announce on / off | FR-009b |
