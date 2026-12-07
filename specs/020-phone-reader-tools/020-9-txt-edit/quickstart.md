# Quickstart: 020-9 — validation guide

**Spec**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Contracts**: [mobile-txt-edit.md](contracts/mobile-txt-edit.md),
[phone-txt-edit-ui.md](contracts/phone-txt-edit-ui.md)

## Prerequisites

- `npm install` at the root.
- **Phone**: the parent's trial phone (the mid-range Android phone of 020-4 / 020-6 / 020-7) with Gboard; Samsung
  Keyboard on a Samsung phone if one is at hand (K1).
- A trial build: `npm run android:trial` (the trial pages are not in `npm run android` builds).
- Test files (keep them in the test notes, never in the repo):
  - a Vietnamese UTF-8 TXT of ~20 000 characters with CRLF line breaks and a BOM;
  - a Windows-1252 TXT;
  - a TXT of ~150 000 characters (above the default limit).

## Automated checks (every increment)

```text
npm run sdk:test                 # edit-limit gate, tools catalogue (edit), chrome reducer (txtEdit)
npm run mobile:test              # txt-copies-service, txt-bridge, contract fixtures, migration 003
npm run typecheck && npm run lint
npm run check:boundaries && npm run check:platform-adapters && npm run check:build-split
npm run build                    # Desktop
npm run spike:txt:main && npm run spike:txt:store && npm run spike:reader:toolbar   # the computer unchanged
```

Expected: all green. `spike:txt:*` must give the same results as before 020-9.

## T1 — Typing speed → the phone's edit limit (FIRST, FR-021b / SC-010a)

1. Trial build. From the computer: `chrome://inspect` → the app's WebView → Console →
   `location.hash = '#/spike/txt-edit'`.
2. For each size (50 000 / 100 000 / 200 000 / 400 000 characters):
   1. Press "Generate".
   2. Press "Run 30 inserts": the page prints the median and p95 (input → second frame).
   3. Type one sentence by hand with Gboard, including Vietnamese Telex, and note whether it lags.
3. If the 100 000 size fails, repeat it with "Backdrop deferral at 30 000" on (research R7).
4. Pass rule: the limit is the largest size whose p95 ≤ 100 ms and whose hand typing does not visibly lag.
5. Record the device, Android / WebView versions, the four medians / p95s and the chosen limit in § Results. Set
   `PHONE_TXT_EDIT_MAX_CHARS` in the same commit (the gate test checks the Results line).

## E1 — Editing pass (after increments 2 – 4)

1. **Entry**: open the 20 000-character TXT → Tools → Edit. The chip shows "Edit" with Undo / Redo, the keyboard
   opens at the reading position, and the save line says "Saved".
2. **Type** (Acceptance 1): type a line. The line says "Unsaved changes" → "Saving…" → "Saved" within ~1 s of
   stopping.
3. **Marks follow the edit** (Acceptance 2): with marks before, inside and after the edit point, type inside one,
   before one and after one. The mark you typed inside is removed, the one after the edit point moved with the text,
   and the one before it is unchanged.
4. **Undo / Redo** (Acceptance 3): Undo three times, then Redo twice. The text and the removed mark come back
   together, and the keyboard stays open.
5. **Selection** (Acceptance 5): select a word in Edit. Only the system toolbar shows (Cut / Copy / Paste). Cut, then
   paste elsewhere. Leave Edit and select a word: the mark bar shows.
6. **Back** (Acceptance 4): the first Back closes the keyboard, the second leaves Edit (save line gone, chip gone,
   taps toggle the bars again), and the third leaves the book.
7. **Reopen** (SC-010): reopen the book. Every change is there and the reading position is kept. Check the original
   file is byte-identical: `adb shell run-as com.anle.readmate sha256sum files/books/<id>/file` before and after.
8. **Background**: type, then press Home at once (within 0.5 s). Force-stop the app from Settings, then open the book:
   the last typed text is there.
9. **Too long**: open the 150 000-character TXT. Tools → Edit is disabled, with the reason naming the limit.
10. **Save failure**: fill the phone's storage (leave < 1 MB) and type. The line shows "Couldn't save · Retry". Free
    space and tap Retry: "Saved".
11. **Search after an edit**: type a new unusual word and leave Edit. Searching for it finds it (after the index
    rebuilds); word count changes.
12. **Remove the book**: Library → remove it. `adb shell run-as com.anle.readmate ls files/books/<id>` → gone.

## K1 — Keyboards

On Gboard (and Samsung Keyboard if available):
- Vietnamese Telex in the middle of a word;
- backspace across a line break;
- a prediction tap;
- a paste of 2 000 characters.

The text on screen equals what was typed, and the caret never jumps after a save.

## Results (fill in)

| Check | Device | Date | Result | Notes |
|---|---|---|---|---|
| T1 (limit: ____ characters) | | | | |
| E1 | | | | |
| K1 | | | | |
