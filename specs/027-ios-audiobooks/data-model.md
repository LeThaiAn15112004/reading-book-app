# Data model: 027 — Audiobooks on iPhone

No database migration and no new stored field. The iPhone stores every audiobook record in the shapes of specs 022 /
026 (Mobile schema in `platforms/native/db/`, same statements on both phones). What changes is configuration and two
native-side files that already exist on Android.

## Per-platform phone format status (core, changed)

`PHONE_AUDIO_PLAYBACK_STATUS` in `source/core/src/audio/audio-formats.ts` becomes keyed by phone platform:

| Key | Values | Rule |
|---|---|---|
| `android` | today's table, unchanged | Android behaviour identical (SC-009) |
| `ios` | `verified` \| `pending` \| `unsupported` per format key (`mp3 m4a m4b aac wav flac ogg opus`) | starts `pending` for mp3, m4a, m4b, aac, wav, flac; `unsupported` for ogg, opus (research R6). `verified` only after a real file imported, played, paused, resumed and seeked on iPhone; Simulator runs may set it, recorded in `device-results.md` |

`phoneAudioPlaybackStatus(format, platform)` and `phoneImportableAudioFormats({ allowPending, platform })` take the
platform; `unsupported` is never importable (not even in development builds). AIFF stays out of both tables.

## iPhone feature switch (core, new)

`features.iosAudiobooksEnabled: boolean` in `source/core/src/config/features.ts` — committed `false` (gate test
`source/core/tests/config/ios-audiobooks-gate.test.ts`). Effective availability on a phone:

| Platform | Audiobooks (single-file) | Audiobook ZIP |
|---|---|---|
| Android | on (unchanged) | `audiobookZipImportEnabled` (unchanged) |
| iOS | `iosAudiobooksEnabled` OR development build | the iOS audiobook value AND `audiobookZipImportEnabled` |

## Playback checkpoint file (iOS side, same format)

`{Documents}/audio-checkpoint.json` — identical JSON to Android's `CheckpointWriter` (spec 022 data-model "Playback
checkpoint" + spec 026 `trackFile`): one entry per book `{ bookId, positionSeconds, durationSeconds|null,
playbackRate, updatedAt (ISO, strictly increasing per write), trackFile|null }`; atomic replace; unreadable → empty.
Removed per entry by `ackCheckpoint(bookId, updatedAt)` only when `updatedAt` matches.

## Native session (iOS, in memory)

| Field | Meaning |
|---|---|
| `sessionId` | new UUID per `open` that is not an attach |
| `bookId`, `trackFile?` | what is loaded; same pair → attach |
| `state` | `opening` \| `ready` \| `playing` \| `paused` \| `ended` \| `error` (names as Android `stateName()`) |
| `skipBackSeconds`, `skipForwardSeconds`, `chapters`, `metadata`, `trackNav { hasPrevious, hasNext }` | from `open` / `setSessionInfo` |
| `sleep` | `off` \| `at(epochMs)` \| `position(seconds)` |
| `wasPlayingBeforeInterruption` | R2 resume rule |
| `suspendedForReadAloud` | R2 |

Transitions are those of the Android controller; `sessionEnded.reason` ∈ `closed | replaced | dismissed | removed`
(`dismissed` is not produced on iOS: the system has no swipe-away of Now Playing for a paused app).

## Files on disk (unchanged layout)

`{Documents}/books/{bookId}/file` (single-file), `{Documents}/books/{bookId}/tracks/{position}-{id8}.{ext}` +
`.partial` marker (multi-chapter), `{Documents}/zip-import/{sessionId}/…` (staged ZIP, probe prefixes),
`{Documents}/staging/…` (one-track path). Covers where the phone keeps them today. `expo-file-system`'s
`Paths.document` is the same folder the Swift modules resolve with `FileManager.default.urls(for: .documentDirectory)`.
