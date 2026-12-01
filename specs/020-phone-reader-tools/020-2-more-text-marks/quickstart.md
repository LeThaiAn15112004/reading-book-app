# Quickstart: validating 020-2 — Squiggly, Replace, Insert

## Automated checks (repository root)

```bash
npm run sdk:test                 # incl. tests/app-models/phone-text-marks, phone-reader-tools, phone-reader-chrome
npm run mobile:typecheck:web
npm run typecheck                # the computer still compiles: the store arguments are optional
npm run lint
npm run check:boundaries
```

## Device pass (Android, `npm run android`)

One EPUB, one PDF, one TXT and one Markdown book.

| # | Steps (in each format) | Expected | Spec |
|---|---|---|---|
| 1 | Select a sentence → line-style button → Squiggly | Wavy underline in the current colour; popover closed; 2 taps | Sc. 1, 4, SC-201 |
| 2 | Select → Replace → type "new words" → Done | Struck-through (dashed) text; the Notes list shows it with "new words" | Sc. 2 |
| 3 | Select → Insert → type "added" → Done | PDF / Markdown: pink caret at the end of the selection; EPUB / TXT: pink dashed underline; note "added"; the current colour is unchanged (next Highlight uses it) | Sc. 3, FR-011d |
| 4 | Select → Replace → Cancel; again → Back; again → only spaces → Done | No mark each time; selection bar back | Sc. 6 |
| 5 | With the input bar open | The bar sits just above the keyboard, nothing hidden | Edge case |
| 6 | Tap the Squiggly mark → switch to Strikethrough; tap the Replace mark | Kind switches; the Replace panel shows its text, colour, Delete and no kind switch; emptying the text and closing keeps the old text | Sc. 5, FR-011a |
| 7 | Tools → Replace; select a passage → type → Done; select another → Cancel | Bar opens at once each time; first marked, second not; Replace stays on | Sc. 7, FR-011c |
| 8 | Tools → Squiggly; select two passages | Both marked at once | FR-011c |
| 9 | Close and reopen each book | Every new mark is there, same place | SC-005 |
| 10 | Make the same three marks on the computer in the same formats and compare (screenshots) | Same look and Notes-list entry per kind and format | FR-010 |
| 11 | Vietnamese UI; TalkBack on the column and the input bar | All new texts in Vietnamese; every control named | FR-015, FR-016 |
