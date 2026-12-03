# Data Model: 022 — Audiobooks on the phone

No SQLite migration. The Mobile baseline (`core/src/db/mobile/migrations/001_baseline.sql`) already accepts every audio
`file_format` (`mp3`, `m4a`, `m4b`, `aac`, `wav`, `flac`, `ogg`, `opus`); the phone has no `book_audio_chapters` table,
so every phone audiobook is single-file.

## Audiobook (a `books` row)

| Field | Source on the phone | Rule |
|---|---|---|
| `file_format` | file extension, confirmed by container + codec (core `audio-probe.ts`) | only formats whose **phone** status is `verified` (research R8) |
| `file_path` | `books/{uuid}/file` (app copy) | never referenced; removed with the book |
| `title` | tag title, else file name without extension | user data, never translated |
| authors | tag artists / artist | same as Desktop's importer |
| `description` | `Album: {album}` when the tag has one | same as Desktop |
| genres | tag genres (≤ 8) | same as Desktop |
| `sha256` | native digest of the copy | duplicate check |
| cover | embedded picture → PNG ≤ 4 MB via `files.writeCover`, else the generated cover | the picture (JPEG or PNG) is drawn into a canvas in the WebView and exported as PNG; a PNG over 4 MB after conversion, or a picture that does not decode, → no stored cover (generated one) |
| `metadata_json.durationSeconds` | native probe | **new optional key**; > 0 and finite, else absent; Desktop ignores it |

## Listening progress (`reading_state_json.audioProgress`) — unchanged shape

`{ positionSeconds, durationSeconds?, playbackRate, scope?, chapterId?, updatedAt }`, merged with core
`audioProgressPatch` through core `updateAudioProgress` (restricted to audio rows in SQL). `trackId` is always refused on
the phone (no multi-track books). `percent` mirrors it, as on Desktop.

Library summary for audio rows (`lastReadAt`, progress) comes from core `audioSessionSummaryFromState` (research R13),
on the phone only. "Read again" on an audio row also sets `audioProgress.positionSeconds` to 0 in the same transaction.

## Audio Note (`reading_state_json.audioBookmarks`) — unchanged shape

`AudioBookmarkDto` without `trackId`; read / save with core `readAudioBookmarks` / `planAudioBookmarksSave` with
`owned = null` and core `patchAudioBookmarks`; at most 500 (`MAX_AUDIO_BOOKMARKS`).

## Chapter (not stored)

Read from the file on each open (`bridge/audio.ts getChapters`, ranged parse, core mapping), validated against the real
duration by `normalizeChapters` in the store: all or nothing.

## Playback checkpoint (native file, research R3)

`{documents}/audio-checkpoint.json`, written only by the native module, read and acknowledged by the WebView:

```json
{ "v": 1, "entries": [ { "bookId": "uuid", "positionSeconds": 4312.4, "durationSeconds": 51200.2,
  "playbackRate": 1.25, "updatedAt": "2026-12-03T21:14:05.120Z" } ] }
```

Rules: one entry per book (latest wins); written atomically; an entry is removed only by `audio.ackCheckpoint` with the
same `updatedAt`; reconciliation saves an entry only if it is newer than the stored `audioProgress.updatedAt`; an entry
for a book that no longer exists is acknowledged and dropped.

## Listening session (native, in memory)

| Field | Meaning |
|---|---|
| `sessionId` | new UUID on every `audio.open`; events carry it; the WebView drops other ids |
| `bookId` | the one audiobook loaded |
| `state` | see below |
| `positionSeconds`, `durationSeconds`, `playbackRate`, `volume`, `muted` | mirrored to the store |
| `skipBackSeconds`, `skipForwardSeconds` | from listening preferences; used by notification and headset |
| `metadata` | title, author, cover flag, chapters `[ { startSeconds, title } ]` |
| `sleep` | `off` / `at(epochMs)` / `position(seconds)` |

```text
            audio.open
   none ───────────────▶ opening ──(prepared)──▶ ready(paused) ◀──────────────┐
    ▲                       │                      │   ▲   play                │ pause / focus loss /
    │                    (error)                   ▼   │                       │ noisy / sleepFired
    │                       ▼                    playing ───────────────────────┘
    │                     error                    │ (end of file)
    │                                              ▼
    │                                            ended ──(seek / play)──▶ playing
    │  audio.close / another audio.open / notification swiped away (paused) / book removed
    └──────────────────────────────── sessionEnded (checkpoint written first)
```

Only one session exists at a time (FR-018). A transient focus loss (call) goes `playing → paused(transient) → playing`
by itself (R6).

## Phone playback status (core, research R8)

`PHONE_AUDIO_PLAYBACK_STATUS: Record<audioFormat, 'verified' | 'pending'>`, all `pending` until the device verification
task; the phone's import extensions = text formats + audio formats whose phone status is `verified`.
