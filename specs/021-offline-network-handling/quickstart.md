# Quickstart: validating 021 — Working without a network connection

## Automated (from the repository root)

| Command | Proves |
|---|---|
| `npm run sdk:test` | core: connectivity reducer (2 s steadiness, 30 s re-checks, OS offline stops checks), failure classification, queue (local jobs pass waiting ones, attempts, `connection-lost`, retry reset, snapshot `attempts`, restored running network job), notice text, `isActionEnabled`, offline wording test (SC-007) |
| `npm run spike:network:main` | guarded fetch against a local server (no response → 15 s, stall → 30 s, reset, 404, HTML), reachability check verdicts, monitor with a fake `net.isOnline`, URL fetcher + speech-model cleanup (no temp, no `.partial-*`), startup sweep, `importQueue:save` validation |
| `npm run spike:network:queue` | the real `importQueueStore` with a fake host + fake connectivity: waiting network job, local job runs past it, 3 attempts, Try again resets, quit suspend keeps the network job, restore after relaunch, unlinked cloud account |
| `npm run spike:import:cleanup`, `spike:import:queue`, `spike:open:limits` | spec 016 / 017 behaviour unchanged |
| `npm run check`, `npm run check:desktop-baseline` | whole gate; Main changes approved in `desktop-main-changes.json` |

Timings in the spikes use injected clocks where the code allows it. The guarded-fetch spike uses shortened limits
through its options, plus one real-time 15 s run.

## Manual (Desktop, `npm run dev` or a packaged build)

Turn the connection off with Wi-Fi / Ethernet off ("offline") or with a hosts-file black hole for every host plus the
OS still online ("dead connection").

| # | Steps | Expected |
|---|---|---|
| M0 | Online: click the Import button (top bar and empty state, wide and narrow window) | one dropdown: Add file, From URL, Audiobook ZIP (when on), Google Drive / Dropbox / OneDrive; a cloud entry opens that provider's Cloud Sources panel; keyboard-only works (arrows, Enter, Esc returns focus) |
| M1 | Offline: open the Import dropdown, Cloud Sources, Translate on a never-used pair, Transcribe / Settings → Storage | every entry shows the offline explanation within 1 s; nothing spins (SC-001); cloud entries disabled; From URL usable |
| M2 | Offline: add a URL, then "Add file" a local EPUB | URL job "Waiting for connection"; the EPUB is added at once (clarification 1) |
| M3 | Connect | the URL job starts within 5 s; book appears once (SC-003); one "Back online — adding 1 book" notice |
| M4 | Start a 90 MB URL import, cut the connection half-way | partial temp removed, job back to waiting; reconnect → restarts from 0 and finishes; library has one copy (SC-002) |
| M5 | Dead connection: start a URL import | ends within ≈ 15 s as "waiting", app shows offline everywhere; no second 15 s wait for the next job; restore the hosts file → back online within ≈ 30 s by itself |
| M6 | Mistyped domain while online | fails at once as "couldn't reach this server"; app stays online; job not retried by itself |
| M7 | Waiting jobs, Quit, relaunch offline then online | quit dialog says they continue next time; relaunch shows them waiting in order; online → they run |
| M8 | Linked OneDrive, offline 7 days (or clock moved + offline) | still linked, "You're offline — files can't be listed"; online → Sync now works without re-linking (SC-005) |
| M9 | Offline, translate a downloaded pair | translates, no message (Story 3 sc. 2) |
| M10 | Download a translation pair, cut the connection | "download stopped" + Try again (disabled while offline); Settings → Storage shows no partial model; reconnect → Try again downloads |
| M11 | OneDrive online-only PDF, offline, open | spec 017 screen, Try again disabled with the note; reconnect → enabled within 5 s; opens only on tap |
| M12 | Only reading (no import / download), toggle Wi-Fi | nothing is shown (FR-015, SC-004) |
| M13 | Screen reader (NVDA) during M3 / M11 | changes announced politely, focus never moves (FR-011) |
| M14 | Switch to Tiếng Việt, repeat M1 / M2 / M10 | every text in Vietnamese, glossary terms, no "lỗi" / "thất bại" for the connection |
