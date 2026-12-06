# Data model: 020-6 — Read Aloud (every text format)

There is no SQLite change and no migration. Read Aloud stores only one preference (the speed); everything else lives
for the session.

## ReadAloudItem (WebView → native)

One spoken unit: one segment of core `segmentSectionText`, as the computer speaks it.

| Field | Type | Rule |
|---|---|---|
| `key` | string | `"<section>:<segmentIndex>"`, both non-negative integers (`^\d{1,5}:\d{1,6}$`); unique in a session. The section is the read-aloud section of research R16: EPUB spine item, PDF page (0-based), TXT block, Markdown piece |
| `text` | string | 1–1 000 characters (segments are ≤ 250 today); has a letter or digit |

The items of one batch share `lang` (the section's language, BCP-47, ≤ 35 characters) and `chapterTitle` (≤ 200
characters, or none). A batch is one or more whole sections; the first batch may start mid-section, at the first visible
sentence.

## ReadAloudSession (native, one at a time)

| Field | Type | Notes |
|---|---|---|
| `sessionId` | UUID | set by native at `start`; events of another id are dropped by the WebView |
| `bookId` | UUID | the open book; used for the notification's cover |
| `status` | `starting` · `playing` · `paused` · `ended` | see the state diagram below |
| `pauseReason` | `user` · `focusLost` · `ducked` · `noisy` · `waitingForText` · `engine` · none | why it is paused; only `ducked` resumes by itself |
| `currentKey` | string or none | the item being spoken or the item to resume |
| `wordOffset` | integer ≥ 0 | start of the last word reached in `currentKey`'s text (R5) |
| `rate` | one of 0.75, 1, 1.25, 1.5, 2 | |
| `voice` | `language` · `default` | `default` = the engine's default voice (the user's choice, R6) |
| `queuedChars` | integer | characters queued after the current item; at most 200 000 |
| `endOfBook` | boolean | the last section has been queued |
| `metadata` | `{ title, author?, chapterTitle?, hasCover }` | notification / lock screen |

Limits: the session holds at most 200 000 characters ahead. Appending more is refused (`INVALID_ARGUMENT`), and the
WebView never sends that much (look-ahead 20 000).

### State transitions

```text
idle ──start──▶ starting ──engine ready + first item──▶ playing
playing ──pause (strip / notification / headset)──▶ paused[user]
playing ──focus loss / call / other app's music──▶ paused[focusLost]   (no automatic resume)
playing ──short sound asking for lower volume──▶ paused[ducked] ──focus back, still ducked──▶ playing
playing ──headphones unplugged──▶ paused[noisy]
playing ──queue empty, not endOfBook──▶ paused[waitingForText] ──append──▶ playing
paused ──resume──▶ playing          (from currentKey at wordOffset)
playing ──last item done, endOfBook──▶ ended[endOfBook]
any ──stop (strip ✕ / notification ✕ / book closed / swipe paused notification)──▶ ended[stopped|dismissed]
any ──engine error──▶ ended[error]
any ──another start (another book)──▶ ended[replaced] (old) + starting (new)
```

`ended` is final: the WebView clears its state and the strip, and native removes the session and its notification.

## PhoneReadAloudState (WebView, zustand `phoneReadAloudStore`)

| Field | Type | Notes |
|---|---|---|
| `status` | `ReadAloudPhoneStatus` = `idle` · `checkingVoice` · `askingVoice` · `starting` · `playing` · `paused` | the strip shows for `starting` / `playing` / `paused` only |
| `sessionId` | string or null | |
| `bookId` | string or null | ends Read Aloud when the open book changes |
| `cursor` | `{ spineIndex, index }` or null | last item started (from `itemStarted` or `readAloud.state()`) |
| `queuedUntil` | `{ spineIndex, index }` or null | the last item sent to native |
| `endOfBookQueued` | boolean | |
| `rate` | step | persisted (below) |
| `defaultVoiceLangs` | set of languages | "Read with the default voice" chosen this session (R6) |
| `warnedLangs` | set of languages | toast once per language |
| `askingLang` | string or null | the language shown in the voice dialog |

## Preference (WebView `localStorage`)

| Key | Value | Default | Reset |
|---|---|---|---|
| `readmate.phoneReadAloudPrefs.v1` | `{ rate: number }`, snapped to the nearest step | `{ rate: 1 }` | one line in `APP_SETTINGS_RESETTERS` (`resetAppSettings.ts`) |

Desktop's `reading-book.readAloud.prefs` is not read or written on the phone. They are separate apps on separate
devices.

## Core rules (pure, `app-models/phone-read-aloud.ts`)

| Function | In → out |
|---|---|
| `readAloudItemKey(spine, index)` / `parseReadAloudItemKey(key)` | encode / decode; `null` for a malformed key |
| `itemsFromSection(section, from)` | `ReadAloudSection` + start index → items (empty segments dropped) |
| `lookaheadNeed(queuedChars)` | how many more characters to queue (`READ_ALOUD_LOOKAHEAD_CHARS` − queued, ≥ 0) |
| `nextReadAloudRate(rate)` | the next step of `READ_ALOUD_RATES`, wrapping; an off-step value snaps first |
| `voiceDecision(check, defaultChosen)` | `speak` · `speakDefault` · `ask` |
| `readAloudReducer(state, event)` | status / cursor from native events, stale `sessionId` ignored |
| `restartAfterNavigation(status)` | `restart-playing` · `restart-paused` · `none` (idle) |

| `readAloudBlocks(text, maxChars = 8_000)` | TXT: `{ start, end }[]` UTF-16 ranges of whole paragraphs, each ≤ `maxChars` unless one paragraph is longer; they cover every non-blank paragraph in order (research R16) |

Constants: `READ_ALOUD_RATES = [0.75, 1, 1.25, 1.5, 2]` (moved from the Desktop store, which re-exports it),
`READ_ALOUD_LOOKAHEAD_CHARS = 20_000`, `READ_ALOUD_LOW_WATER_CHARS = 10_000`, `READ_ALOUD_MAX_EMPTY_SECTIONS = 5` (as
Desktop: image-only sections skipped before giving up).

## Read-aloud section per format (research R16)

| Format | Section | Index | Language |
|---|---|---|---|
| EPUB | spine item | real spine index (no synthetic cover) | the section's `lang` / `xml:lang`, else the book's |
| PDF | page | 0-based page index | document `/Lang`, else recognised from the page text |
| TXT | `readAloudBlocks` range | block index | recognised from the block text |
| Markdown | `splitMdSource` piece (`data-md-seg`) | piece index | recognised from the piece text |

The language rule is spec 020-5's core rule: declared, then the book's, then recognised. It is reduced by the phone
session to a tag the host accepts (`speechLang`). Nothing of this is stored.
