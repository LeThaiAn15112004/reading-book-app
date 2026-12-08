# Contract: Read Aloud in the phone reader (020-6, every text format)

This covers what the phone reader shows and how touches map to the phone store `phoneReadAloudStore` (research R11 –
R13). Desktop's toolbar, `ReadAloudMenu` and `readAloudStore` are unchanged (parent FR-017).

## Entry: the Tools panel

- Core `PHONE_TOOLS`: `speech` gets `shippedOnPhone: true`. It stays `kind: 'action'`, with no options, for every text
  format: EPUB, PDF, TXT, Markdown (clarification 2026-12-06). The surface hands the session the mounted renderer's
  `ReadAloudSurfaceApi` ([read-aloud-surface.md](read-aloud-surface.md)), whatever the format.
- **Row tap**: when idle, the panel closes and `start()` runs; when on, the label is "Stop reading aloud" and the tap
  runs `stop()`. A row tap never dispatches `tool-pick`, so `activeTool` is unchanged (FR-019e).
- **Availability** (`surface.tools.availability.speech`):
  - module missing, or no engine adapter at all (`readAloudEngine === null`, the Desktop build of this code) →
    `unavailable`, no fix;
  - no TTS engine → `unavailable` with the fix "Open voice settings";
  - otherwise ready.
  - A missing voice is NOT reported here: it is asked at start (FR-019).

## Start

1. Pause a playing audiobook: the shared audio store's `pause()`.
2. `getReadAloudSegments('fromPosition')` on the surface's read-aloud api gives the section, its language and the
   first visible sentence.
3. `readAloud.checkVoice(lang)`:
   - `available`, or the default voice already chosen for that language this session → go to step 4;
   - otherwise open the voice dialog (layer `readAloudVoice`).
4. Build items from the first visible sentence to the end of the CURRENT section only and call `readAloud.start` at
   once, so no other section is loaded before the first word (SC-008: ≤ 2 s). The strip appears in state `starting`.
   Once `playing` arrives, add the following sections (`getReadAloudSectionAt`) with `readAloud.append` until the
   look-ahead is reached. If the current section has nothing after the first visible sentence, load sections only until
   the first one with text, then start.
5. A section with no speakable text is skipped. After 5 empty sections in a row → toast "Nothing to read here" and stop
   (Desktop's rule).

## Voice dialog (layer `readAloudVoice`, `MobileReadAloudVoiceDialog`)

- **Text**: "No voice for {language} on this phone." The language name comes from `Intl.DisplayNames` in the app
  language.
- **"Open voice settings"**: calls `readAloud.openVoiceSettings()`. The dialog stays open. On the next foreground
  (`lifecycle active`) it checks again; if a voice is now there, the dialog closes and reading starts.
- **"Read with the default voice"**: adds the language to `defaultVoiceLangs`, closes the dialog, and starts with
  `voice: 'default'`.
- **Back / Cancel**: closes the dialog; nothing is spoken.

## Read-aloud strip (`MobileReadAloudStrip`)

- **Shown** while the status is `starting`, `playing` or `paused`.
- **Position**: above the bottom safe area, and above the bottom bar when that is shown. It never auto-hides and is
  not a chrome layer, so swipe turns stay allowed.
- **Space**: it reserves its height through `--phone-read-aloud-inset`, so the marked sentence is never under it.
- **Controls**, each ≥ 44 × 44 pt with an accessible name, in English and Vietnamese:
  - **play / pause** (`aria-pressed` reflects playing). While paused with reason `waitingForText`, a tap appends text
    and resumes;
  - **speed**, showing the current step ("1.25×"). A tap → `nextReadAloudRate` → `readAloud.setRate`, and the step is
    persisted;
  - **✕ "Stop reading aloud"** → `readAloud.stop`. The strip goes and the mark is cleared.
- **Paused by focus or headphones**: it shows the pause state. The reason is not shown; a call simply leaves it paused.
  A short sound of another app (`ducked`) pauses it briefly and native resumes it by itself.

## While reading

- `itemStarted` → `setReadAloudCursor`, so the sentence is marked and the page follows. Under the FR-023 fallback
  (research R2), the page follows but the mark is cleared at once.
- `needText` → append whole sections up to the look-ahead; the last one is marked `endOfBook`.
- `voiceFallback` → a toast once per language ("No voice for {language}: reading with the default voice").
- **User navigation**: a turn, the slider, a TOC / bookmark / mark / search jump, or a settled scroll that leaves the
  spoken sentence off screen calls `userNavigated()`, which runs `readAloud.restart` from the first visible sentence and
  keeps the play / pause state (scenario 3). "Settled" is the format's own signal: EPUB location change, PDF page change
  or scroll rest, TXT / Markdown scroll rest (600 ms).
- **Selecting text, marking, any tool, opening a sheet**: no effect on reading (FR-019e).
- **`lifecycle active` and after a WebView reload**: `readAloud.state()` → cursor to `currentKey`, status from the
  snapshot. If the snapshot belongs to another book, the store stays idle.

## End

- **✕** (strip), **■** or a swipe (notification), closing the book, opening another book, or an audiobook → `stop`.
- `ended { endOfBook }` → toast "End of the book"; the strip goes; the mark is cleared.
- `ended { error }` → toast "Reading aloud stopped" (with the engine code in the dev log only); the strip goes.
- `ended { dismissed | replaced }` → the store goes idle silently.

## Strings (`catalogue/{en,vi}/reader-phone.ts`, `readAloud.*`)

| Key | English |
|---|---|
| `start` | Read aloud |
| `stopRow` | Stop reading aloud |
| `play` / `pause` / `stop` | Play / Pause / Stop reading aloud |
| `speed` | Reading speed {rate} |
| `noVoice.title` | No voice for {language} on this phone |
| `noVoice.settings` | Open voice settings |
| `noVoice.default` | Read with the default voice |
| `voiceFallback` | No voice for {language}: reading with the default voice |
| `noEngine` | This phone has no text-to-speech engine |
| `unavailable` | Read aloud needs the latest version of the app |
| `endOfBook` / `stopped` / `nothingHere` | End of the book / Reading aloud stopped / Nothing to read here |

The Vietnamese wording follows the spec 012 glossary: no "bạn".
