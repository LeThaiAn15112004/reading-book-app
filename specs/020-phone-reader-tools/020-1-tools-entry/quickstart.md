# Quickstart: validating 020-1 — Tools entry

## Automated checks (repository root)

```bash
npm run sdk:test                 # incl. tests/app-models/phone-reader-tools|phone-reader-chrome|reader-gesture
npm run mobile:typecheck:web     # WebView side (the phone reader)
npm run typecheck                # Desktop must still compile unchanged (parent FR-017)
npm run lint                     # incl. readmate/no-ui-literals for the new components
npm run check:boundaries         # core stays pure
```

Expected: all green; the new core tests cover the guarantees listed in
[contracts/phone-tools.md](contracts/phone-tools.md).

## Device pass (Android, `npm run android`)

Have one EPUB, one PDF, one TXT and one Markdown book imported.

| # | Steps | Expected | Spec |
|---|---|---|---|
| 1 | Open each book → tap the bars → tap **Tools** | Sheet lists one group "Mark text": Highlight, Underline, Strikethrough; no Draw group; never Hand / File Attachment | Sc. 1, 2, 6 |
| 2 | Select text, then tap Tools | Selection is dropped, sheet opens | Edge case |
| 3 | Pick **Highlight** | Sheet closes at once; chip "Highlight ✕" at top centre | FR-003, FR-003c, SC-001 |
| 4 | Select a passage, then another | Each is highlighted at once in the current colour; no selection bar | Sc. 7, FR-003a |
| 5 | Wait 4 s (bars hide) | Chip stays visible at the top, not over the left selection column | FR-003 |
| 6 | Tap ✕ on the chip | Normal reading; selecting text shows the selection bar again; swipe turns pages | Sc. 3 |
| 7 | Open Tools, press Android Back | Sheet closes, book stays open | Sc. 4, SC-006 |
| 8 | Pick Underline, leave the book, open it again | Normal reading, no chip | Sc. 5, FR-005 |
| 9 | Switch the app to Vietnamese | All Tools texts in Vietnamese | Parent FR-015 |
| 10 | TalkBack on: Tools button, rows, chip ✕ | Names read; the active row announced as checked | Parent FR-016 |
| 11 | Highlight on → long-press the chip → pick another colour → Back → select text | Options sheet with the colour picker; Back keeps Highlight on; the text is highlighted in the new colour; the selection bar's colour button (after ✕) shows the same colour | Sc. 10, FR-003c, FR-003d |
| 12 | Open Tools → long-press Underline | Underline becomes active, the Tools panel closes and its colour options open | Sc. 11 |

Draw-tool page turns (scenario 8, FR-003b), Pen's options sheet (scenario 9) and "Fix it" (FR-002) are covered by
the core tests here and by the device passes of 020-3, 020-6 and 020-7, which ship the first tools that use them.
