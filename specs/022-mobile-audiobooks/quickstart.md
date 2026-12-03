# Quickstart: validating 022 — Audiobooks on the phone

## Automated (from the repository root)

| Command | Proves |
|---|---|
| `npm run sdk:test` | core: probe acceptance, chapter mapping, phone playback status, `durationSeconds` key |
| `npm run mobile:test` | host `audio` service (fake player port), `NativeAudioElement` event contract, bridge `audio` group, audio progress, checkpoint reconciliation, audio import |
| `cd android && ./gradlew :audio-player:testDebugUnitTest` | Kotlin: sleep timer, checkpoint writer, skip mapping |
| `npm run spike:audio:store`, `npm run spike:audio:main` | Desktop player and Main unchanged (SC-007) |
| `npm run check`, `npm run check:desktop-baseline` | whole gate; Desktop baseline incl. the approved Main change |

## Reference phones

Chosen and recorded by task T006 before any device check (spec Assumptions). Every device result names the phone it
was measured on.

| Role | Model | Android version | Recorded on |
|---|---|---|---|
| Recent mid-range | (T006) | (T006) | (T006) |
| Older lower-end | (T006) | (T006) | (T006) |

## Device (both reference phones, `npm run android`)

| # | Steps | Expected |
|---|---|---|
| D1 | Import a 300 MB MP3 with chapters and a 1.5 GB M4B | playable ≤ 60 s after picking; cover, title, author, duration; chapters listed (SC-001) |
| D2 | Per format: encoder-made file → play, pause, resume, seek | all pass → flip its phone status to `verified` (FR-003, SC-006) |
| D3 | Play, lock the screen 60 min | no gap, 10 / 10 runs (SC-002) |
| D4 | Lock-screen, notification, Bluetooth buttons | act ≤ 1 s; next / previous = skip (SC-004) |
| D5 | Incoming call; unplug headphones; another app plays | pause ≤ 1 s, resume ≤ 2 s after the call; never loudspeaker (SC-005) |
| D6 | 15-min sleep timer, screen off | pauses within 5 s of its time (SC-002) |
| D7 | Force-stop during playback / restart phone, reopen | resumes within 5 s of the last heard second (SC-003) |
| D8 | Leave the player; Library / Collections / More; open an EPUB | Now playing bar where FR-017 says, absent in the reader |
| D9 | Notes: add, search, filter, edit, delete, jump, reopen | persisted (US3) |
| D10 | Notification permission off | playback continues in the background (R7) |
