# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

Local-first reading app ("reading-book-app"). MVP focus is the **desktop app** (Electron + Vite + React +
TypeScript); shared platform-agnostic logic lives in the **core** (`source/core`, the former `book-reader-sdk`, described in `docs/software/core.md`; the
docs below still say "SDK" for it). The **mobile app** (Expo + React Native) is a thin host around a WebView that runs
the SAME React UI as Desktop with a Mobile `window.api` (spec 008, see "Mobile app" below); Android is in progress, iOS
is not built yet.
Product/UX rationale lives in `docs/reading-habbit/`; the authoritative architecture and data-model spec is
`docs/software/SDS.md` (Vietnamese) — read it before making structural changes, since this file only summarizes it.
Feature write-ups live in `docs/change_plan/` and `docs/implementation_plan/`.

## Repository structure

One project, one `package.json` and one `node_modules` at the repository root (spec 009: no npm workspaces, no
`source/apps`, no `source/packages`). Expo's `app.json`, `babel.config.js`, `metro.config.js`, `tsconfig*.json`,
`vite.config.ts` (Desktop), `vite.native.config.ts` (Mobile WebView), `electron-builder.json5` and `eslint.config.mjs`
all sit at the root.

```
source/
├── core/                    # platform-agnostic core (was book-reader-sdk) — imported as `@core`
│   ├── src/                 # domain, domain-ports, ports, services (use cases), stores, cfi, epub, annotations,
│   │                        #   persistence codecs, text, pagination, app-models, config/ (formats, theme tokens,
│   │                        #   feature flags, OAuth config), db/ (SQL driver ports, statements, migrations)…
│   └── tests/               # vitest unit + integration tests
├── app/                     # everything the user sees and the two hosts — imported as `@app/*`
│   ├── screens/ components/ hooks/ bridge/ theme/ styles/ utils/ shortcuts/   # the shared React UI
│   ├── App.tsx main.tsx index.html …
│   └── platforms/
│       ├── <concern>.electron.ts / <concern>.native.ts   # platform adapters: host, longPress, api, storage, window
│       ├── electron/        # Desktop host: Main + Preload, ipc/, persistence/, adapters/, host-adapters/, …
│       └── native/          # Mobile host: Expo (host/, routes/, services/, modules/) + WebView side (bridge/, stores/, db/)
└── scripts/                 # check:boundaries, check-platform-adapters, check-build-split, check-desktop-baseline …
```

There is no `packages/domain`, `packages/shared`, `packages/config` or `book-reader-sdk` any more: they were folded into
`source/core` (config lives in `source/core/src/config`).

**Platform adapters** (`source/app/platforms/`, contracts in `specs/009-single-project-monorepo/contracts/`): the UI
imports a concern WITHOUT its suffix (`import { api } from '@app/platforms/api'`); Vite (`resolve.extensions`) and
TypeScript (`moduleSuffixes` in `tsconfig.electron.json` / `tsconfig.native.json`) pick `api.electron.ts` or
`api.native.ts` for the host being built. Both files export the same names. Importing a suffixed file from outside
`platforms/` is rule R12. `api.electron.ts` is the only file that reads `window.api` (R9).

Inside the Desktop host, `source/app/platforms/electron/` (build output `dist/`, `dist-electron/`, `release/` also lives
there, so Main's `APP_ROOT` logic is unchanged):

```
main.ts / preload.ts
ipc/              # channel constants + per-feature handlers (registered in ipc/index.ts)
persistence/      # better-sqlite3 db + numbered .sql migrations + sqlite-*-store.ts (SQL driver adapter)
adapters/         # DocumentImporter implementations per file format + URL fetcher
host-adapters/    # Node-side cloud providers, translation engine (imported only by this host)
files/            # book-path validation (managed/referenced), URL·cloud copy, relink, cover:// protocol
signature/        # PDF signature verification (status only)
background/       # System Tray + Run in Background prefs, isQuitting flag, close/hide decision, Start at Login
notifications/ reminders/  # Main-owned notification prefs; Reading Reminder worker (local time, SQLite)
prefs/            # atomic JSON prefs files under {userData} (Main-owned preferences)
chunking/ search/ # book text → FTS chunks; full-text search queries
storage/ updates/ # Settings → Storage (sizes, cleanup); update checks
translation/ wordcount/  # on-device translation worker + models; word-count stats
security/ oauth/  # token-vault.ts (cloud OAuth token storage); OAuth flow
config/ theme/    # OAuth config loading, native titlebar theming
spikes/ e2e/ scripts/ resources/ assets/ public/   # standalone checks, Playwright, packaging inputs
```

The shared UI (the renderer) in `source/app/`:

```
screens/          # Library, Reader, Settings, Splash, AudioBook — each with components/ + logic/ (zustand stores, hooks)
hooks/            # app/ library/ reader/ — hooks + stores shared across screens
components/       # reader/ (renderers/ per format, chrome/, interaction/, pageturn/, tts/), chrome/, import/ …
bridge/           # thin typed wrappers around the `api` adapter (one per IPC feature)
theme/ styles/ utils/ shortcuts/
```

## Commands

Everything runs from the **repository root** (`npm install` once). Desktop and Mobile have no folder of their own to `cd`
into: scripts do it for you.

- `npm run dev` — Desktop (Vite + Electron dev server); `npm run dev:mobile` — builds the WebView UI then `expo start`;
  `npm run dev:all` — both via `concurrently`.
- `npm run check` — the whole gate: single-install, typecheck (core, core tests, Desktop, e2e, Mobile host, Mobile
  WebView), lint, tests (core + Mobile), boundaries, platform-adapters, builds, build-split. Keep it green before pushing.
- `npm run typecheck`, `npm run lint` (`desktop:lint` = ESLint on `source/app` with `--max-warnings 0`, plus `mobile:lint`).
- `npm run build` — Desktop renderer + Main bundles (`vite build`); `npm run package` — also runs `electron-builder`
  (output in `source/app/platforms/electron/release/<version>/`), framed by two checks: `check:package-deps` (the
  `node_modules` allowlist in `electron-builder.json5` = Main's Vite externals + their runtime deps from `npm ls`; after a
  dependency change run `node source/scripts/desktop-package-deps.mjs --write`) and `check:desktop-package` (`app.asar`
  has no `react-native` / `expo` / `platforms/native`, and has Main's entry and externals). The package keeps the
  pre-009 identity through `extraMetadata` (name `reading-book-desktop` → same userData, version `0.0.0`);
  `npm run preview` — preview the built renderer.
- Desktop spikes (standalone node scripts under `source/app/platforms/electron/spikes/`, not part of the app build; the
  `spike:*` scripts run from that folder):
  `spike:epub:fixture`, `spike:epub:eval`, `spike:overlay:cfi`, `spike:session:roundtrip`, `spike:theme:contrast`,
  `spike:signature:status` (signature-status checks; fixtures via `spike:signature:fixtures`, needs `openssl`),
  `spike:settings:reset` (Reset App Settings checks against the real renderer stores),
  `spike:settings:notifications` (Enable Notifications toggle + permission flow),
  `spike:settings:background` (tray / close-to-hide / quit flag / login item, Main modules with a stubbed `electron`),
  `spike:settings:reminders` (Reading Reminder rules at UTC+7, SQLite on the real schema, minute-aligned worker),
  `spike:reader:toolbar` (capability-driven Reader toolbar: per-surface tools, fold order, handler wiring),
  `spike:pdf:annotations` (PDF text annotations: real `overlay:*` IPC + SQLite store on the migrated schema),
  `spike:pdf:embedded` (embedded PDF annotation import: real pdf.js scan → SQLite ledger),
  `spike:pdf:live` (live sync: watcher on real temp files, `/NM` reader, sync service, SQLite),
  `spike:pdf:export` (incremental writer + export flow, pdf.js read-back), `spike:pdf:two-way` (two-way coordinator on
  real files), `spike:pdf:compat-kit -- <dir> [--samples <dir>]` (manual cross-reader test kit, incl. `attachments/` for file attachments),
  `spike:txt:main` (TXT reader, Main side: codec, edited copy, `txt:*` IPC, SQLite incl. migration 025, on real temp files),
  `spike:txt:store` (the real renderer TXT store against the real Main service: save loop, failures, switching books),
  `spike:audio:main` (audiobook MP3, Main side: importer, `rb-audio` stream handler Range/416/path checks, 512 MB streaming, progress),
  `spike:pdf:attachments` (PDF embedded attachments: real pdf.js on generated PDFs, Main service on temp files, the real renderer store; OS opener / save dialog mocked; incl. `rm-<uuid>` ids),
  `spike:pdf:attachment-memory` (file attachments: M0 memory matrix in a worker with the app's heap limit + SC-004 / SC-005 timings; `-- --quick`, `-- --sc`),
  `spike:pdf:attachment-write` (file attachments, Main side on real temp files: attach, size refusals, unwritable PDFs, injected ENOSPC / EIO / EPERM, verify failure, file changed meanwhile, move / delete, live sync, hostile PDFs; picker stubbed),
  `spike:pdf:attachment-store` (the real renderer `pageAttachmentsStore` + `pdfHighlightsStore` against the real Main operations: create, cancel, refusals, signed PDF, move + undo / redo, delete, book switch),
  `spike:audio:store` (the real renderer audio player store with a scriptable `Audio`),
  `spike:audio:zip` (audiobook ZIP import preview, Main side: bounded ZIP reader, path/size safety, inspect → confirm on synthetic ZIPs),
  `spike:audio:zip-import` (the real ZIP import stage: extract/validate/hash/place + one SQLite transaction, duplicates, one-track path, rollback, cancel, `.partial` sweep, remove audiobook),
  `spike:audio:zip-store` (the renderer ZIP import store: "Import" closes the dialog and runs a background job — spinner entry, progress, result panel, cancel, retry),
  `spike:audio:chapters` (`persistImportedAudiobook` / `listAudioChapters` atomicity on the migrated schema),
  `spike:pdf:shapes` (Shape tools: rows in the shared annotation table, written as standard Square/Circle/Line (+arrow end), real sync + files),
  `spike:pdf:shape-store` (the real renderer annotation / history / prefs stores for shapes against Main IPC + SQLite),
  `spike:pdf:graphics` (graphic objects inside a PDF — Square/Circle/Ink/Line/FreeText made by other readers: real scan, resize/colour/delete as one incremental update, read-back verified),
  `spike:audio:migration` (migration 026 on a populated DB with the real better-sqlite3 + FTS5; re-launches itself with the app's
  Electron binary in `ELECTRON_RUN_AS_NODE` mode — no window — because better-sqlite3 is built for Electron's ABI),
  `spike:transcription:main` (audiobook transcription, Main side on the migrated schema with fake decoder / speech / library: queue, watchdog, cancel / resume / recovery after a real process kill, search, export, speech-model removal),
  `spike:transcription:store` (the real renderer transcript store + the real audio player store against the real service),
  `spike:transcription:sidebar` (the text reader's sidebar is unchanged by the Transcript tab),
  `spike:transcription:ffmpeg` (the real bundled FFmpeg: every imported format decoded with the app argv, missing / changed / un-loadable binary; env vars in its header),
  `spike:transcription:smoke` (the real Whisper process and model: load offline, abort, kill, recovery; criterion 4 is a documented non-blocking limitation),
  `spike:annotations:main` (annotation import / export, Main side: the real export and import services on the real stores and migrated schema, stubbed dialog / file read / PDF scan — round trip per format, rollback, stale preview, target choice, different editions, readable copy),
  `spike:annotations:store` (the real renderer annotation-transfer store against the real Main services: preview → confirm, refusals, target choice, reload of the open book),
  `spike:translation:source` (remembered translation source per book: real `translation:*SourceLanguage` handlers + overlay store on the migrated schema, both reading-state saves keep it, refusals, removed with the book),
  `spike:collections:main` (spec 015: the real `SqliteLibraryStore` collection methods on the migrated schema — bulk add order / skips / rollback, remove → sortOrder → add restores the order, 50-book timing),
  `spike:annotations:perf` (SC-001 / SC-004 figures on the real better-sqlite3: re-launches itself with the app's Electron binary in `ELECTRON_RUN_AS_NODE` mode; fails when a figure is over its limit),
  `spike:import:timing` (spec 016: the `READMATE_TIMING=1` log as a per-step table, `--label baseline|after`, fails on any field that could name a book), `spike:import:parity` (new import pipeline vs `spikes/import/fixtures/baseline-rows.json`), `spike:import:queue` (the real `importQueueStore` with a fake host), `spike:import:cleanup` (cancelled / failed imports + startup sweep leave nothing, SC-006),
  `spike:open:limits` (spec 017: the real `readerOpeningStore` with a fake clock — 20 s per step of foreground time, 3 s saved-position fallback, leaving, stale tokens, one retry, timing lines), `spike:open:content` (spec 017: the real Main read of a book on temp files — PDF-only SHA-256, no extra copy, `file_changed` by size, retryable / offline codes),
  `spike:search:index` (spec 020-5: migration 031 on a populated 030 database, the real chunk worker on an EPUB / PDF / TXT / MD on the real better-sqlite3 — trigram candidates + exact matcher, the ordered scan for queries under 3 characters, delete cascade; re-launches itself with the app's Electron binary in `ELECTRON_RUN_AS_NODE` mode), `spike:wordcount:rule` (spec 020-5: words per language and per chapter range from the index on a mixed EPUB, Markdown sections at each heading),
  `spike:network:main` (spec 021: the guarded fetch on a local server — 15 s without a response, 30 s without data, one real-time run, `-- --quick` skips it —, the reachability check, the connectivity monitor with a fake clock, URL fetcher verdicts and temp cleanup, a speech-model download cut mid-way, the translation-model cleanup, the startup sweep, `importQueue:save` validation), `spike:network:queue` (spec 021: the real `importQueueStore` + notice store with a fake host and fake connectivity — local jobs pass waiting network ones, 3 attempts, Try again, quit suspend, restore, unlinked cloud account)

Core (`source/core`): `npm run sdk:typecheck`, `npm run sdk:typecheck:tests`, `npm run sdk:test` (vitest; a single file:
`cd source/core && npx vitest run tests/text/chunk-text.test.ts`), `npm run sdk:test:watch`. There is no separate core
build any more: the apps consume its source through the `@core` alias.

Mobile app (`source/app/platforms/native`, see its `README.md`): `npm run build:web` (WebView UI → `web-dist/`, gitignored,
then copied into the local-server module), `npm run dev:web` (watch), `npm run dev:mobile` (Expo Go, development only),
`npm run android` (builds the WebView UI, then the native build with the local server — `expo run:android` alone packages whatever UI is already in `ui-assets/web-ui`), `npm run android:trial` (the same with the device trial pages `/spike/translation`, `/spike/book-index`, `/spike/typewriter`, `/spike/txt-edit` — `build-web.mjs --trials`, `VITE_READMATE_TRIALS=1`; never for a release), `mobile:typecheck` (Expo host: root `tsconfig.json`),
`mobile:typecheck:web` (WebView side: `tsconfig.native.json`), `mobile:test` (vitest: host services, bridge, stores,
contract fixtures), `mobile:lint` (the native folder keeps its own Expo ESLint config).

Checks: `npm run check:boundaries` (dependency rules R1–R3, R5–R9, R11, R12 of spec 009 — see "Dependency rules" below —
with negative tests), `npm run check:platform-adapters`, `npm run check:build-split` (no `.native` module in the Desktop
bundle and no `.electron` module in the WebView bundle), `npm run check:desktop-baseline` (Desktop's recorded baseline
checks: 25 of them, including that every Main-process file change since the base commit is approved in
`source/scripts/desktop-main-changes.json`).

**CI** (`.github/workflows/ci.yml`, every push and PR, Ubuntu, `npm ci` at the root): runs the same typecheck / lint /
test / boundaries steps as `npm run check`. Keep `npm run check` green locally before pushing.

**E2E is manual-only.** Desktop E2E (`npm run e2e` / `e2e:only`, Playwright driving the built Electron app) runs on a
throw-away `userData` folder and, by default, in **hidden mode**: the window is rendered off-screen (Electron offscreen
rendering, `E2E_HIDDEN` in `platforms/electron/main.ts`) and never shown, so a run does not take over the desktop or steal focus.
Set `READMATE_E2E_SHOW=1` to watch it in a real window (`spike:e2e:launch` is always a visible window and grabs focus).
Nothing in `dev`, Vite/HMR, git hooks or CI runs it, and an agent must not run it after edits or as routine
verification — only when the user asks or the task is E2E itself. Default checks: `typecheck`, `lint`,
`e2e:typecheck` (compile only), `npm run sdk:test`, `npm run build`. `.claude/settings.local.json` lists the E2E
commands under `permissions.ask` so they always prompt.

**Unit tests live in `source/core/tests`** (vitest, `node` environment, files under `tests/**/*.test.ts` mirroring
`src/`, importing from `../../src/...`; `tests/integration/reader-flow.test.ts` drives the public API end-to-end on
`createInMemoryStorage()` — update it when the core API changes) and in the Mobile WebView side
(`source/app/platforms/native/tests`, `npm run mobile:test`). The Desktop UI and Main have no test runner — their
checks are the standalone spike scripts above.

## Architecture

The system is **Layered** (Presentation → Application → Domain → Infrastructure) with **Ports & Adapters** at the
format/AI/sync boundaries, running across Electron's Main/Preload/Renderer processes. Full rationale, layer diagrams,
and the ERD are in `docs/software/SDS.md` §2–3.

### Dependency rules (spec 009, `specs/009-single-project-monorepo/contracts/dependency-rules.md`)

`source/core/src` must never import `electron`, `better-sqlite3`, `expo-sqlite`, Node/DOM APIs, React or any format
engine (`epubjs`, PDF libs, etc.). Its tsconfig (`tsconfig.core.json`: `lib: ES2022`, `types: []`) makes a Node/DOM
**global** a compile error (R1), but NOT a package import: those are caught by `npm run check:boundaries` (R2: only
relative paths inside `src` and `zustand/vanilla`; R3: never the app, so no `@app` import and no path out of `src`).
Format engines and Node/DB drivers exist only inside `source/app/platforms/electron/**`, `components/reader/renderers`
and (Mobile) `platforms/native/**`. Screens/components never touch SQL or `fs` directly; they call a use case or the
`api` adapter.

| Rule | What it enforces |
|---|---|
| R1–R3 | core: no Node/DOM globals, only `zustand/vanilla` + relative imports, never imports the app |
| R5 | area graph is acyclic: app → core, never core → app |
| R6 | the SQL driver adapters (`electron/persistence/sql-driver.ts`, `native/bridge/host-sql-driver.ts`) implement the core ports `SyncSqlDriver` / `AsyncSqlDriver` |
| R7 | `platforms/electron/**` + `*.electron.*` and `platforms/native/**` + `*.native.*` never import each other (type-only is allowed) |
| R8 | Mobile code and the WebView bundle contain no `electron`, `better-sqlite3` or Desktop host code (exception: `pdf-sync/pdf-font-embed.ts`, `exceptions.json`) |
| R9 | only `platforms/api.electron.ts` touches `window.api` (ESLint) |
| R11 | `platforms/electron/host-adapters/**` is imported only from the Desktop side (one listed exception in `exceptions.json`) |
| R12 | no import of `*.electron` / `*.native` outside `source/app/platforms` (ESLint + script) |

R4 (SDK `dist/` self-contained) is retired: there is no SDK build. R10 (supported WebViews) is a manual device check.
Exceptions need an entry in `source/scripts/boundaries/exceptions.json` with a reason.

| Layer | Where |
|---|---|
| Presentation | `source/app/screens`, `components`, `hooks` |
| Application (use cases + stores) | `source/core/src/services/*`, `source/core/src/stores/*` |
| Domain (models + ports) | `source/core/src/domain/*`, `domain-ports/*` (domain ports), `ports/*` (host I/O ports), `db/driver.ts` (SQL ports) |
| Infrastructure | Desktop: `source/app/platforms/electron/**` (incl. `host-adapters/`); Mobile: `source/app/platforms/native/**` |

### IPC (Main ↔ Renderer)

The renderer never gets raw filesystem paths or talks to SQLite directly — everything crosses through
`window.api`, assembled in four places that must stay in sync:

1. `platforms/electron/ipc/channels.ts` — channel name constants grouped by feature (`AppChannels` (incl. `setUiLanguage`), `LibraryChannels`,
   `ImportChannels`, `CloudChannels`, `OverlayChannels`, `BookIndexChannels`, `SearchChannels`, `UpdateChannels`,
   `StorageChannels`, `TranslationChannels`, `WordCountChannels`, `NotificationChannels` (incl. reminders),
   `BackgroundChannels`). Preload may only invoke channels listed here.
2. `platforms/electron/ipc/<feature>.ipc.ts` — the Main-side handler, registered via `registerAllIpcHandlers()` in
   `platforms/electron/ipc/index.ts`.
3. `platforms/electron/preload.ts` — exposes the channel through `contextBridge`, typed by the `DesktopApi` interface in
   `platforms/electron/ipc/api-types.ts`.
4. `bridge/<feature>.ts` — thin typed wrapper the renderer actually imports (re-exported from `bridge/index.ts`).

DTOs in `api-types.ts` (suffixed `Dto`) are separate, structured-clone-safe plain objects — domain model instances
(`source/core/src/domain`) never cross the IPC boundary directly.

### Document format adapters

Each supported format (epub, pdf, txt, md) is a `DocumentImporter` implementation in
`platforms/electron/adapters/<fmt>.adapter.ts` (TXT's importer is still the filename stub; its text is read by `platforms/electron/txt/`), registered by `DocumentFormat` enum key in
`platforms/electron/adapters/importer-registry.ts`. Adding a format means: new adapter file + registry entry, a matching
renderer under `components/reader/renderers/<fmt>/`, and a `SUPPORTED_FORMATS` entry in `source/core/src/config/formats.ts`.
Domain/port code only ever deals with `DocumentImporter` / `DocumentRenderer` / `Location` — never format specifics.

### Persistence & the read-only/overlay invariant

`better-sqlite3`, schema versioned as numbered SQL files in `platforms/electron/persistence/migrations/` (currently
001–031: books, genres, comments, collections, reading sessions, notes/annotations, reading status, cloud
provenance, FTS chunks, signature status, embedded PDF annotation ledger, two-way sync base/conflict + write-back,
TXT edited-copy revisions, `books.file_format` accepts `mp3` and the other audio formats, `book_audio_chapters` for multi-chapter audiobooks, `audio_transcripts` + passages + FTS and the last job's scope), run through `migrate.ts`. `sqlite-library-store.ts` and
`sqlite-overlay-store.ts` implement the domain's `LibraryStore`/`CollectionStore`/`OverlayStore` ports.

**Signature status (verification only):** `books.metadata_json.signatureStatus` (`unsigned|valid|invalid|unsupported`;
absent = not checked) is the single source of truth — the app detects whether a book is signed, it never signs.
PDF signatures are verified in `platforms/electron/signature/`; EPUB and other formats report `unsupported`. A cached result
is reused only while the file's current SHA-256 equals `signatureCheckedSha256`. Annotations are not signatures and
`books.sha256` is a fingerprint, not a signature. See `docs/change_plan/book_signature_status.md`.

**PDF text annotations** (highlight/underline/strikethrough/note) are `notes` rows like EPUB highlights: a
`page-rect` locator (1-based page, `chapterIndex` = 0-based page, like PDF bookmarks) plus
`note_json.pdfAnnotation` (0-based `pageIndex`, rects normalized 0–1 to the displayed page box). Only
`source/core/src/app-models/pdf-highlight.ts` converts page ↔ pageIndex; Main re-validates the payload. The
SDK `persistence/sql-notes.ts` JSON layout differs from Main's and is not compatible yet. See
`docs/implementation_plan/pdf_text_annotations.md`.

**Embedded PDF annotations** (Foxit/Acrobat markup + sticky notes inside the file) are synced into ordinary `notes`
rows through the `pdf_embedded_annotations` ledger (migration 023) — on open and live while the PDF is open:
`overlay:watchPdfEmbeddedAnnotations` starts a per-window session in Main (`platforms/electron/pdf-sync/`: `StableFileWatcher`
on the file's folder + stat poll, debounce + stability check, `%%EOF`/SHA-256 guards, one long-lived pdf.js scan
worker — a worker per scan crashed Electron Main) and results come back as `overlay:pdfEmbeddedAnnotationsChanged`.
Identity is `/NM` (read from raw PDF objects by `pdf-raw-objects.ts`; PDF.js doesn't expose it), else subtype + page
+ rounded geometry. Deletions only after a `complete` scan; never touches app-made rows; app edits win. Logic lives
in `source/core/src/app-models/pdf-embedded-annotations.ts`. See `docs/implementation_plan/pdf_embedded_annotation_import.md`
and `pdf_embedded_annotation_live_sync.md`.

**Writing annotations into PDFs** — `platforms/electron/pdf-sync/pdf-incremental-writer.ts` appends ONE incremental update
(original bytes untouched; encrypted / unparseable trailers refused) and every write is read back with pdf.js.
Export (More → "Export PDF with annotations…", `overlay:exportAnnotatedPdf`) writes a NEW file chosen in a Main-owned
save dialog. Two-way sync (`planTwoWaySync` in the SDK, run by the same per-window coordinator) is **always on —
there is no write-back switch**: annotations are written into the book's own file after a per-write check
(`pdf-write-eligibility.ts`: user-owned file, writable, not encrypted, not signed unless the user confirms, unchanged
since read); a file that fails it is never written and the data stays pending in SQLite. Three-way merge per field
from `base_json`, conflicts frozen in `conflict_json` until the user picks; `books.sha256` is kept in step with the
file. See `pdf_annotation_export.md`, `pdf_annotation_two_way_sync.md`, `pdf_annotation_reader_compatibility.md`.

**Shape tools** (rectangle / ellipse / line / arrow): first-class annotation rows — a new `HighlightStyleKind` in the same `notes` table, Notes list and
`pdfHighlightsStore` history; geometry in `pdfAnnotation.rects[0]` + `pdfAnnotation.shape`, opacity in `colorHex` (`#RRGGBBAA`). They reach the file through the
always-on two-way sync as standard `/Square` `/Circle` `/Line` (`readmate:<id>` `/NM`); shapes from other readers are NOT imported (they are graphic objects).
See `docs/implementation_plan/pdf_shape_tools.md`.

**Typewriter note** (PDF text box with rich text; `source/core/src/typewriter/`, `platforms/electron/pdf-sync/typewriter-pdf.ts`, `components/reader/renderers/pdf/PdfTypewriter*.tsx`, `screens/Reader/logic/pdfTypewriter/`; spec `specs/005-typewriter-note/`, map in `docs/implementation_plan/pdf_typewriter.md`): another `HighlightStyleKind` (`typewriter`) in the same `notes` table, Notes list and `pdfHighlightsStore` history — **no migration, no new IPC channel**. Plain text is `notes.note` (untrimmed, NFC, ≤ 10 000 chars), the box `pdfAnnotation.rects[0]`, the rich text `pdfAnnotation.typewriter` (`base` + sparse `runs` + paragraph `align`, offsets into the text). `layoutTypewriter` (SDK) is the single layout used by the page, the editor and the PDF appearance stream; the editor is a model-authoritative `contenteditable` (edits intercepted in `beforeinput`, IME applied on `compositionend`). It reaches the file through the always-on two-way sync as a `/FreeText` (`readmate:<id>` `/NM`) whose appearance stream is drawn in subset-embedded Noto fonts from `assets/fonts/typewriter/` (in-repo TrueType reader `pdf-font-embed.ts`, no package; the folder is listed in `electron-builder.json5` `files`). The file contributes only text and box back; the rich-text document is app-authoritative and a different text in the file is a conflict. A note that cannot be drawn (`unsupported_characters` / `font_unavailable` / `does_not_fit`) or a file that cannot be written (`file_not_writable`) stays in the app marked "Not in the file" with the reason and never blocks other annotations of the same write. UI: right-sidebar `typewriter` panel (right-click the tool = defaults of NEW notes in `readmate.pdfTypewriterPrefs.v1`; right-click a note = that note). Spikes: `spike:pdf:typewriter`, `spike:pdf:typewriter-store`, `spike:pdf:typewriter-font`, `spike:pdf:typewriter-perf`; E2E `pdf-typewriter*.spec.ts`.

**TXT reader** (`components/reader/renderers/txt/`, state in `screens/Reader/logic/txtDocument/`): an editable plain-text surface
— a `<textarea>` over a same-metrics backdrop that paints annotation marks. Offsets are UTF-16 indices into the canonical
text (BOM stripped, `\n` line breaks; `source/core/src/txt/`). TXT markup is a `notes` row with
`note_json.txtAnnotation = { startOffset, endOffset }` + the quote in `locatorExtended.text`; an edit that touches an
annotation's text removes it, one entirely before moves it, one entirely after leaves it
(`planAnnotationEdit`). The user's file is only ever read: edits are saved as an app-owned UTF-8 copy
`{userData}/txt-edits/{bookId}/r{revision}.txt` + one `txt_documents` row, and `txt:commit` writes text revision and
annotation rows in ONE transaction (`SqliteTxtStore.commit`); TXT rows are never written through `overlay:saveHighlight`.
Reading position is a `text-offset` `Location` in `reading_state_json`. Text above `TXT_EDIT_MAX_CHARS` opens read-only.
See `docs/implementation_plan/txt_reader.md`.

**Audiobooks (MP3 only)** (`platforms/electron/audio/`, `platforms/electron/adapters/mp3.adapter.ts`, `screens/AudioBook/`, core `src/audio/`): an `mp3`
book is imported like any referenced file (tags/cover via `music-metadata`), is never read through `library:openBookContent`
(it returns an empty buffer after the path check, which doubles as the player's preflight) and never enters chunking / FTS / word
count / cover generation. `/reader/:bookId` is dispatched by `screens/ReaderRoute.tsx` (format → `AudioBookScreen` or the
unchanged `ReaderScreen`). The `<audio>` element streams from `rb-audio://local/{bookId}`; `createAudioStreamHandler` answers
single `Range` requests with `206` + `Content-Range` (`416` past EOF) from an `fs.createReadStream` — a plain `200` makes Chromium's
seeking fail, and `net.fetch(file://)` does not produce proper `206`s, so do not "simplify" it. Listening progress is seconds in
`reading_state_json.audioProgress` (merge-patched by `overlay:saveAudioProgress`, audio books only; `percent` mirrors it), never a
`Location`. The player has ONE canonical position (`currentTime`); the Book / Chapter scope only changes how the timeline is derived from it (SDK `timelineView` / `absoluteFromScoped`). Chapters are read from the file itself (ID3 `CHAP`/`CTOC` via `audio:getChapters`) and validated against the real duration (`normalizeChapters`: all-or-nothing); none → no chapters, never a guess. Audio **Notes** (the UI word; storage keeps the key `audioBookmarks`, channels `audio:*Bookmarks`) are a marked position in seconds + optional text + chapter ref, not the EPUB/PDF bookmark model; ONE list in `audioPlayerStore.notes` feeds both the sidebar and the timeline markers, and every entry point opens the same `AudioNoteMenu` via `audioNoteMenuStore`. The chapters panel is on the LEFT (resizable, slide-over below 960 px). Other audio formats (M4A, M4B, AAC, WAV, FLAC, OGG, Opus) are imported by the same `audio.adapter.ts` (container AND codec checked, not just the extension; migration 027) and streamed with an app-owned MIME, and SDK `audioPlaybackStatus` marks each `verified` only after a real encoder-made file played, paused, resumed and seeked in the app's Chromium (hidden-window probe; `READMATE_AUDIO_PACK=<dir> npm run spike:audio:main` imports and streams real files too). AIFF/`.aif` is recognised but refused at import (the bundled Chromium cannot decode it; no transcoding). ZIP-of-MP3 is NOT supported; see `docs/implementation_plan/audiobook_implementation_plan.md`. `music-metadata` is `external` in `vite.config.ts`: bundled, its CommonJS deps make the Main bundle throw at load (the app would not start).

**Audiobook ZIP import (multi-chapter; behind `features.audiobookZipImportEnabled`, off until the player supports multi-track playback)** (`platforms/electron/zip-import/`, `platforms/electron/ipc/zip-import.ipc.ts`, `components/import/AudiobookZipImportDialog.tsx`, core `src/audio/audio-zip-import.ts`): Import → "Audiobook ZIP" picks a `.zip` in a Main-owned dialog (the ordinary "Add file" dialog also offers `.zip` while the flag is on: `import:fromFile` holds the picked path in Main via `picked-zip.ts` and answers `audiobook_zip`, and the renderer then calls `zipImport:inspectPicked`); `ZipImportService` reads only the central directory (own bounded reader, no `jszip`: limits in `ZIP_IMPORT_LIMITS`, unsafe/duplicate paths reject the archive), probes each audio entry with the importer's own `probeAudioFile`, and returns a preview (tree, natural-ordered tracks, ranked covers) addressed by entry ids — the renderer never sees a path. `zipImport:confirm` (pressing Import closes the preview dialog at once; the import runs as a background `job` in `zipImportStore` — the "Audiobook ZIP" entry shows a spinner + count, `AudiobookZipJobPanel` shows progress / Cancel, then the list of imported audio files with "Open audiobook"; the rest of the app stays usable) re-validates the selection and the archive, then calls `ZipAudiobookImporter`; `createZipAudiobookImporter` (`zip-audiobook-importer.ts`) then imports: ONE selected track goes through the ordinary single-file `importDownloadedFile` (the preview cover is not applied); two or more become one `books` row (title = ZIP name; `file_path` = chapter 0, `file_format` = chapter 0's format as a routing marker only; `sha256` = hash of the ordered track hashes) plus ordered `book_audio_chapters` rows, files flat in `{books}/{uuid}/{position}-{id8}.{ext}`, written under a `.partial` marker and committed in one transaction. Multi-chapter books are removed with `library:removeAudiobook` (folder, rows, cover; `removeBook`/`deleteBookFile` refuse them). `audioProgressPatch` with a `trackId` deletes `percent`/`durationSeconds`/`chapterId` with explicit `null`s (merge-patch keeps omitted keys). Multi-track playback (Stage B1; the flag stays off until B2 also passes the release gate): `rb-audio://local/{bookId}/{trackId}` streams one chapter (MIME and extension from the CHAPTER's format, `audio-lookup.ts`), `audio:getTracks` lists id/title/duration only, and the player store (`audioPlayerStore.ts`) plays one track at a time on a NEW `Audio` element per track (listeners of the retired element are removed and every handler drops events whose element is no longer current), with `switching` separate from the screen-level `status` (which stays `ready`). Progress is `trackId` + the position inside the track; Main refuses a multi-track progress save without its own `trackId` and a single-file one with a `trackId`. **Notes for multi-track books** (`specs/001-multi-track-audiobook-notes`) reuse the same `audioBookmarks` array and `audio:*Bookmarks` channels with one extra field, `trackId`, and `positionSeconds` = seconds inside that track: `SqliteAudioStore` accepts a multi-track save only if EVERY Note names a track of THAT book and the raw list has at most 500 entries (refused whole otherwise; single-file keeps its silent truncation and refuses a `trackId`), reads partition the raw array before the cap, and stored entries with a missing/foreign `trackId` are never returned but are carried over on every save (partitioned before sanitizing); a failed read makes Notes unavailable in the store (never an empty list that a save could write back). In the player store a Note jump to another track reopens it on the exact second (clamp only, not `resolveRestorePosition`) and, if the target cannot be played, falls back to the origin track paused via `pendingJump` (bound to the `trackSwitch` token; every other `openTrack` clears it, the target's `loadedmetadata` clears it, no second fallback). The multi-track Notes tab groups Notes by track (`specs/002-notes-grouped-by-track`): SDK `groupNotesByTrack` gives one row per track that has Notes (a closed row renders only its header, an open one the usual `NoteCard`s); which rows are open lives in `audioNoteGroupsStore` (session-only, outside React so closing the sidebar keeps it, cleared when the player's `bookId` changes; the playing track's row is opened once the first time the tab is shown; adding a Note opens its row through `audioPlayerStore.lastAddedNote`; a track change never opens or closes a row). Single-file Notes stay a flat list. Auto-advance, previous/next track and sleep end-of-track are built; percent / totals for multi books are not (Stage C). See `audiobook_multi_track_playback_b.md`. See `docs/implementation_plan/audiobook_zip_import_preview.md` and `audiobook_multi_chapter_import.md`.

**Audiobook transcription** (`platforms/electron/transcription/`, `platforms/electron/ipc/transcription.ipc.ts`, `screens/AudioBook/` Transcript tab, core `src/transcription/`; spec `specs/004-audiobook-transcription/`, map in `docs/implementation_plan/audiobook_transcription.md`): speech-to-text of an audiobook **on the device only** — audio is never sent anywhere; the only download is a speech model, after an explicit button press, pinned by commit + SHA-256 (`transcription-models.ts`) and re-hashed on load. Audio is decoded by **our own LGPL FFmpeg spawned with an argv array and hash-checked — never `ffmpeg-static`, never a system `ffmpeg`** (win32-x64 built + bundled via electron-builder `extraResources` → `{resources}/ffmpeg/win32-x64/`, hash in `platforms/electron/transcription/ffmpeg-artifacts.json`, `afterPack` re-checks it; macOS/Linux not built → decoder unavailable; see `docs/implementation_plan/ffmpeg_packaging.md`). Whisper runs in a **separate OS process** (`speech-process-host.ts`), never a worker thread (terminating a thread inside ONNX Runtime crashes the app), with a watchdog (a request can never hang; a user cancel always ends `ABORTED`). **Per-window commit**: each 30 s window writes its passages and its covered interval in ONE transaction (`commitWindow`), so cancel / failure / quit / crash keep finished text and a transcript is `complete` only when the requested scope is covered; `recoverInterrupted()` runs at startup before the IPC handlers (job → `partial`/`failed` + `INTERRUPTED`, never restarted by itself; **Resume** = `start` again, covered intervals skipped, stored `scope_json`). The Transcript panel is a **read-only consumer of the player store**: the active passage is derived from `audioPlayerStore` and "play from here" is its `goToPosition` (same path as a Note jump). The renderer never gets a path (export's save dialog and file write are Main's). Removing a book cancels its transcription first (`cancelTranscriptionOfBook`); Settings → Storage lists and removes downloaded speech models (refused while a transcription runs). Checks: `spike:transcription:main|store|sidebar|smoke` (smoke criterion 4, host heartbeat ≤ 500 ms, is a documented non-blocking limitation under CPU saturation, research R13).

**Audiobook transcription (spec 004; behind `features.audiobookTranscriptionEnabled`, default `false` until the own-build FFmpeg is integrated)**: OFF hides the Transcribe entry and Transcript tab in `AudioBookScreen` and makes Main's `transcription:start` / `transcription:downloadModel` answer `FEATURE_DISABLED` before validation, any model download or any job (service option `isEnabled`, wired in `transcription-runtime.ts`); the decoder is also probed before any download (`DECODE_FAILED`). Release gate: `source/core/tests/config/audiobook-transcription-gate.test.ts`. See `docs/implementation_plan/audiobook_transcription.md`.

**Audiobook player on Desktop (spec 018, `specs/018-audiobook-desktop-ui-polish/`, map in `docs/implementation_plan/audiobook_desktop_player.md`)**: the module-level `audioPlayerStore` IS the listening session — on Desktop (`AppFeature 'miniPlayer'`) `AudioBookScreen` no longer disposes it on unmount; it ends only through `endAudioSession()` (mini bar / floating ✕, `load()` of another book, removing the playing book, closing its open-book tab, quit flush). Every surface drives that one store: the in-app `components/audio/MiniPlayerBar.tsx` (mounted once in `App.tsx`, content padded by its height; in the text reader it sits above the footer and `readerChromeBottomInset(…, miniPlayerHeight)` keeps text clear in paginated AND scroll view), the floating always-on-top window (`platforms/electron/mini-player/`: Main relays a validated, throttled `MiniPlayerStateDto` + commands over `MiniPlayerChannels`; same renderer bundle with `?window=mini-player`, which `main.tsx` mounts as `MiniPlayerWindowRoot` INSTEAD of `App`; the same preload with `--readmate-window=mini-player` exposes ONLY `window.miniPlayerWindow`, read only by the `platforms/miniPlayerWindow.*` adapter; position + `autoOpen` in `{userData}/mini-player-prefs.json`; it opens by itself on minimise / hide-to-tray, closes on restore only if it opened by itself, never outlives the main window), the tray's Play / Pause entry, `navigator.mediaSession` (`mediaSessionBridge.ts`; `rb-cover` answers CORS so the cover can be drawn into a canvas) and the player's shortcuts (context `audiobook` = `/reader` while `shortcutScreenStore.readerKind === 'audio'`; Space / [ / ] and Shift+navigation keys are bare-capable; arrow keys stay with a focused slider / radio group / menu / separator). Read Aloud pauses a playing audiobook. Skip lengths, rewind on resume and mute are renderer prefs (`readmate.audioListeningPrefs.v1`, core `audio/listening-prefs.ts`, read through `skipLengths.ts` by every surface); Notes search / chapter filter is core `app-models/audio-note-filter.ts` + session-only `audioNoteFilterStore`. Warning colours are the theme tokens `--lib-warning-*`; keyboard focus uses the `focus-ring` utility. Checks: `spike:audio:mini-player`, `spike:settings:shortcuts`, `spike:theme:contrast`, `spike:settings:reset`, SDK `tests/audio/listening-prefs.test.ts`, `tests/app-models/audio-note-filter.test.ts`.

**Annotation import / export** (EPUB, PDF, TXT, Markdown — never audiobooks; core `src/annotation-transfer/`, `platforms/electron/annotation-transfer/` + `platforms/electron/ipc/annotation-transfer.ipc.ts`, renderer `screens/Reader/logic/annotationTransferStore.ts` + `annotationReload.ts`, `components/annotation-transfer/ImportPreviewDialog.tsx`; spec `specs/006-annotation-import-export/`, map in `docs/implementation_plan/annotation_import_export.md`): moves a book's annotations as data, by hand, through a Main-owned dialog — external sync / cloud / other apps' formats are NOT part of it, and the book file is never written by it (for a PDF the always-on two-way sync may append the imported annotations afterwards, as it does for any app-made one). Two files: the restorable `<title>.readmate-notes.json` (UTF-8 JSON, `fileVersion` 1, header = book title / author / format / `books.sha256` / PDF `pageCount` / TXT `contentSha256`; each annotation is the stored `note_json` projected verbatim: `type`, `locator`, `selectionText`, `note`, `colorHex`, `pdfAnnotation` / `txtAnnotation` / `mdAnnotation`, `origin` app|file and, for annotations read from a PDF, the sync-ledger `sourceKeys`) and the readable `<title>.md` (quotes and comments by chapter / page / section; not importable — the importer decides by CONTENT, not by extension). No migration, no new table. **Import** = `annotationTransfer:pickFile` (Main opens the dialog, parses, identifies the file's book by `sha256` then title + author + format, resolves the target's book file — missing → `file_unavailable` — and plans: add / already there / not placed; a PDF target is also scanned so annotations another reader put in the file are not duplicated) → optional `setTarget` (REQUIRED when the file belongs to another book than the one the import started from, or to none in the library: `requiresChoice`, `confirm` answers `target_not_confirmed` until the user chooses) → `confirm`: ONE **synchronous** `BEGIN IMMEDIATE` … `COMMIT` over the shared better-sqlite3 connection (no `await` inside: another handler's writes would land in it and be rolled back with it) that first re-validates the preview (book fingerprint, TXT revision / content hash, the set of existing content keys; any change → rollback + `stale_preview`) and then calls `SqliteOverlayStore.writeHighlight` per annotation — never `SqliteTxtStore.commit` (it opens its own transaction and cannot nest) and never `overlay:saveHighlight` / `txt:commit`. Duplicates are recognised by a CONTENT key (`contentKeyOf`: type + location + quote + comment + geometry rounded to 4 decimals), never by SQLite ids; a source id is reused only when no row anywhere has it (`writeHighlight` upserts by id across books). Placement (`decidePlacement`): identical bytes → stored locations; a PDF that is the same document (same title / author, page counts known on both sides and equal) → by page and rectangle, never searched; a TXT that is not the text it was made on → each annotation re-anchored by its quote (`anchorByQuote`: exactly once, or singled out by its stored before / after text); Markdown and EPUB of another edition, and everything else → reported "not placed", never guessed. `modified` time cannot be restored (`writeHighlight` stamps now), `created` is. After a committed import the Reader reloads the open book (`createAnnotationReloader`: `loadHighlights` of the EPUB / PDF / Markdown stores; TXT flushes its save loop, then `load`), never after a rollback. Export reads SQLite only (works when the book file moved) and writes with `writeFileSafely`. Entry points: Reader More menu, Library book menu, Library top bar ("Import annotations file…", with a same-format book picker). EPUB readable-copy headings are `Chapter N` (no TOC-title reader exists in SDK or Main). Checks: SDK `tests/annotation-transfer/*`, `spike:annotations:main|store|perf`.

**Translate in every text format** (spec 011, `specs/011-translate-all-text-formats/`, map in `docs/implementation_plan/translation_all_formats.md`): the toolbar Translate mode works in EPUB, PDF, TXT and Markdown — each renderer gets `translateModeActive` + a selection-finished callback decided where an armed markup tool is decided; TXT is read-only and ignores undo / redo while the mode is on. PDF selections carry the document's `/Lang`. A hand-picked source language (incl. Swap) is remembered per book in `books.reading_state_json.translationSourceLang` (`translation:getSourceLanguage` / `setSourceLanguage`, `json_patch`; `overwriteSessionState` carries it over; no migration); the start order is core `resolveTranslationSource`: remembered → selection language → `en`. Desktop only (Mobile keeps `translate` excluded).

**Background import (spec 016)** (`specs/016-faster-background-import/`, map in `docs/implementation_plan/faster_background_import.md`): imports run in a renderer queue shared by both hosts (core `app-models/import-queue.ts` + `hooks/library/importQueueStore.ts`, one job at a time, "Saving" not cancellable), shown by `ImportQueueCard` (pill + card above every route, an elapsed-seconds counter for steps without a percentage, result pill) and Library placeholders ("All books" only). "Add file" picks up to 50 files (`import:pickFiles` → pick ids held in Main `ipc/picked-files.ts`; phone `files.pick { multiple }`), each run by `import:runJob` / `cancelJob`; URL and ZIP jobs join the same queue. An import hashes the file ONCE (`fingerprintAndCheck` → importer `import(path, { known })`, `file_changed` when the file changed before saving), reads EPUB details through the core ranged ZIP reader (`zip/ranged-zip.ts`), and checks a PDF's signature AFTER saving (`signature/signature-queue.ts`). Covers are drawn from `library:getCoverSource` / `library:readBookRange` (≤ 1 MiB ranges, never the whole book) and patch one entry of `libraryBooksStore`. Desktop asks before quitting with imports pending (`background/quit-guard.ts`) and sweeps leftovers at startup (`files/import-sweep.ts`); the phone copies / hashes natively (`File.copy()` + `File.digest`) and keeps its unfinished jobs in `import-queue.json`. Background work waits for the opening book's first page (`hooks/reader/readerOpeningStore.ts`, Main `perf/reader-opening-gate.ts`, ≤ 10 s). Developer timing: `READMATE_TIMING=1` → `{userData}/logs/timing.jsonl`. No migration.

**Reliable book opening (spec 017)** (`specs/017-reliable-book-opening/`, map in `docs/implementation_plan/reliable_book_opening.md`): one opening = core `app-models/book-opening.ts` (steps `content → prepare → position → firstPage`, forward only; 20 s of FOREGROUND time per step → `took_too_long`; the saved position has 3 s and then opens at the chapter start with a note, never an error; one automatic retry of a passing read; `actionsFor` decides the error's buttons per cause and host) held by `hooks/reader/readerOpeningStore.ts` (token per attempt, injected clock + foreground source — `visibilitychange` / the phone's `lifecycle` re-dispatched as `readmate:foreground`; leaving or failing aborts its signal and releases the 016 gate at once). `components/reader/ReaderOpeningScreen.tsx` is the ONE waiting / error screen (every format, both hosts, audiobook preflight), over the renderer host while it mounts underneath; Back / Esc at every moment. Main reads a book once in `files/read-book-bytes.ts` (SHA-256 for PDF only — the live sync's `servedBookSha256`; the Buffer's own ArrayBuffer; `file_changed` only on a size change; cloud placeholder → `not_available_offline`); EPUB pagination / char counts start on idle after the first page; cover drawing, the chunk worker and the phone host's copy / hash loops (`app.setReaderOpening`) wait while a book opens. Import: picks no longer expire (`import:releasePicks`, ≤ 500 held), "file changed" is judged by content (re-hash on an mtime-only change), phone messages come from `getT()`. No migration.

**Working offline (spec 021)** (`specs/021-offline-network-handling/`, map in `docs/implementation_plan/offline_network_handling.md`; Desktop only): ONE connectivity state, owned by Main — core `app-models/connectivity.ts` (pure reducer: shown = raw after 2 s steady; reason `os-signal` | `network-failure`; 30 s re-checks only while the OS says online) run by `platforms/electron/network/connectivity-monitor.ts` (`net.isOnline()` poll, `resolveFailure` = the reachability check decides `offline` vs `refused server_unreachable`, `startEarlyCheck` 10 s into a request without headers). The reachability check (`network/reachability-check.ts`) is a bare `HEAD` to the two `CONNECTIVITY_CHECK_URLS` (`credentials: 'omit'`, `no-store`, no header / query / body, 5 s) — never add data to it. Channels `connectivity:get` / `changed` / `reportFailure`; the `DesktopApi.connectivity` group is OPTIONAL (absent in the mini-player window and on the phone, which stay "online"); renderer mirror `hooks/app/connectivityStore.ts` (`useIsOnline` / `getIsOnline`). Every download goes through `network/guarded-fetch.ts` (no `electron` import; 15 s without headers → `no-response`, 30 s without data while a read waits → `connection-lost`, thrown as core's `NetworkFailureError`; HTTP statuses pass through): URL import, cloud downloads, speech models, translation models (`env.fetch`). URL / cloud imports are queue jobs (`addCloud`: no token, no path; Dropbox path as `remoteRef`): offline they show "Waiting for connection" and local files pass them (`nextToRun(queue, { online })`), `pump()` reruns on every connectivity change, a started download that drops counts an attempt (3 → `connection_dropped`, Try again resets), Desktop keeps them in `{userData}/import-queue.json` (`importQueue:load` / `save`, Main validates job by job, ≤ 200), a confirmed quit SUSPENDS the queue (`suspendForQuit`: local jobs cancelled, the running network job back to waiting without an attempt, snapshot saved before "nothing running"), and a restored cloud job of an unlinked provider fails `cloud_account_unlinked` (check registered via `registerLinkedProviderCheck`, R11). A missing translation pair / speech model is refused offline before anything starts (`MODEL_DOWNLOAD_OFFLINE` / `NETWORK_UNAVAILABLE`); a download that loses the connection leaves nothing (speech `.partial-*` removed; translation `models/<org>/<name>` removed by `translation-model-cleanup.ts` once the worker can be released, hidden from Storage meanwhile); the startup sweep also removes `rb-import-*` temp files, `.partial-*` and `models/**/*.tmp.*`. Try again of those, and of an online-only book (`bookOpening.isActionEnabled`), is disabled offline, enables by itself, and starts only on the tap. One notice per shown change only while URL / cloud imports run or wait (`connectivityNoticeStore` + `ConnectivityNotice`). Every text in `i18n/catalogue/*/network.ts`, three parts ("can't now — needs an internet connection — what happens"), never "error" / "failed" / "lỗi" / "thất bại" (`tests/i18n/offline-wording.test.ts`). Nothing else (reading, marks, notes, settings…) shows a network message (FR-001). Checks: core tests above, `spike:network:main|queue`. No migration.

**Collections screen** (spec 015, `specs/015-collections-screen-redesign/`; UI in `screens/Library/components/collections/`, pure
derivations in core `app-models/collection-view.ts`): Desktop shows a card grid, the phone a one-column list of compact rows; each
collection's Edit / Delete live in ONE `CollectionItemMenu` (⋮ button, right-click on Desktop, long-press on the phone) — never
hover-only buttons. Cards show the covers of the first three books (`collectionCoverSlots` + `BookCover`). The collection page has
"Add books" (header + empty state) → `AddBooksPicker` (Desktop dialog / phone full-screen page; state in `addBooksPickerStore`)
backed by `library:addBooksToCollection` (ONE transaction, 1–2 000 ids, `{ ok, added, skipped }` — unknown / repeated / already
present ids are skipped, a failure adds nothing). Removing a book from a collection (page or the book menu's collection toggle,
`menuitemcheckbox`) is immediate with "Undo" in the toast: `removeBookFromCollection` returns the link's `sortOrder` and
`addBookToCollection(collectionId, bookId, sortOrder?)` puts it back there (integer 0…2^31-1, else refused). Both hosts implement
the same three methods. Grid / List of collection pages is `collectionView` in `libraryBrowseStore` (reset with the Library
prefs). Modal layers use `hooks/app/useDialogFocus` (focus trap + return) and `useBackClose` (phone Back). No migration.

**Library select mode** (both hosts; rules in core `app-models/library-selection.ts`, state in
`screens/Library/logic/librarySelectionStore.ts`): Desktop enters it with the toolbar's "Select" button (`sticky`: stays
open with nothing picked; `DesktopSelectionBar` replaces the toolbar, Done / Esc leaves; grid cards toggle, table rows get a
checkbox), the phone with a long press on a grid cover / list row (`PhoneSelectionBar` + `PhoneSelectionActions` in place
of the banner slot; unpicking the last book or Back leaves). Bulk Favorite / Add to collection (`BulkCollectionChooser`,
one `addBooksToCollection` call) / Remove (confirmation, one call per book, one list reload) live in `useLibraryScreen`.
The selection keeps only the books shown. The phone tab bar is Library · Collections · More (no Reading tab).

**App interface language** (spec 012, `specs/012-app-ui-i18n/`, map in `docs/implementation_plan/app_i18n.md`): the UI is English or Vietnamese (Settings → Appearance → App Language: System Default / English / Tiếng Việt; `system` follows `navigator.languages` in the renderer and `app.getPreferredSystemLanguages()` in Main by the same core rule, no locale → English). Every interface text lives in `source/core/src/i18n/catalogue/{en,vi}/<area>.ts` (`en` is the reference; `vi` must have the same shape — TypeScript fails otherwise); use `useT()` in React, `getT()` in stores / helpers, `tMain(…)` in Main (`platforms/electron/i18n/main-translate.ts`, never at module level), `useFormat()` / `getFormat()` for dates, numbers, sizes, durations; plurals are `{ one, other }` objects with a `count` param. User data (titles, notes, file names, book text) is never translated — pass it as a param. The ESLint rule `readmate/no-ui-literals` rejects literal UI text in `.tsx` (`// i18n-ignore: <reason>` for non-interface text); a `/* i18n-pending: <area> */` first line or a `pendingArea(…)` catalogue entry exempts work in progress, and the release gate `source/core/tests/i18n/i18n-release-gate.test.ts` fails while any is left (`npm run i18n:inventory` lists the remaining literals). The renderer sends the preference to Main through `app:setUiLanguage`; Main keeps a mirror in `{userData}/ui-language.json` so the tray, reminder notifications, Main-owned dialogs and the readable `.md` export follow it before / without the renderer (`spike:i18n:main`). New IPC results carry a code + params and the renderer translates them. Vietnamese wording follows `specs/012-app-ui-i18n/contracts/glossary.md` (no "bạn"; checked by `tests/i18n/glossary-anchors.test.ts`).

**PDF attachments** (Attachment sidebar tab, PDF only — capability `attachments`): files embedded in the PDF (`/EmbeddedFiles`
and page `FileAttachment` annotations) are listed lazily (`attachments:list`) and opened by double-click → confirmation →
`attachments:open`. The renderer sends only `bookId` + `attachmentId`; Main re-reads the PDF, finds the attachment in those
bytes (scan worker, kinds `attachments-list` / `attachment-extract`), enforces 100 MB on the extracted data, applies the SDK
policy (`source/core/src/attachments/`: sanitised names, prohibited / extension-less / disguised executables are
blocked) and opens a Main-owned temp copy with `shell.openPath` — never a shell command. Blocked files offer a separate
`attachments:saveAs`. Attachments are not imported into the Library; internal opening is not built. See
`docs/implementation_plan/pdf_attachments.md`.

**PDF file attachments (create / move / delete)** (File Attachment tool, PDF only — capability `fileAttachments`; spec `specs/007-pdf-file-attachment/`, map in `docs/implementation_plan/pdf_file_attachment.md`): a click on a page with the tool → `attachments:create { bookId, pageIndex, point }`; Main checks the PDF can be written BEFORE opening its own picker (unwritable → refused, no picker; signed → the existing signed-PDF confirmation, then the same request again), stages the picked file in `{userData}/attachment-staging/` (`stageAttachmentSource`: size checked on `stat` before the file is read — 100 MB per file `ATTACHMENT_MAX_BYTES`, PDF + file ≤ `ATTACH_COMBINED_MAX_BYTES` 300 MB from the M0 memory gate; content hashed; a file that changes while read → `source_changed`), plans ONE incremental update in the scan worker (`planAttachmentAppend`: Flate EmbeddedFile with indirect `/Length` + `/Params`, Filespec `/F` + `/UF`, FileAttachment `/NM readmate:<rowId>` with its own paperclip appearance, page `/Annots`; never `/Names /EmbeddedFiles`) and streams it (`writeAttachmentUpdate`: original bytes → segments → deflate(staged) → xref) into a temp file beside the PDF that is read back by pdf.js (`attachment-verify`), the target re-checked unchanged, then renamed — the content is never held whole by the writer, and any failure leaves the PDF byte-identical. Only then is the `notes` row written (style kind `attachment`, `pdfAnnotation.attachment = { name, sizeBytes, sha256, modifiedAt? }`). `attachments:change { op: 'move' | 'delete' }` (`changePdfAttachment`, worker kind `attachment-change`): a move rewrites the annotation with the SAME object number keeping `/FS` (and `/Popup /IRT /RT /StructParent /OC`), a delete removes it from `/Annots` — the embedded bytes stay in the earlier revision, so the PDF never gets smaller (the delete dialog says so); then ONE transaction (`commitAttachmentChange`). Every file operation runs in the live sync's per-book slot (`runFileOperation`). Attachment rows are **file-authoritative** in the sync (moved / deleted in another reader → the row follows; never a two-way file op) and are refused by `overlay:saveHighlight` / `deleteHighlight` and by annotation import; the restorable annotations file leaves them out, the readable `.md` lists them (`📎 name (size), page n`), Export PDF keeps them (already in the copied bytes). Open / Save As of a Readmate-made one use the id `rm-<rowId>` (resolved by `/NM` in fresh bytes, stable across moves); other readers' page attachments arrive with each sync event as `pageAttachments` (open / save only) and Readmate draws every icon itself. Renderer: `pageAttachmentsStore` (selection, details / menu / open / blocked / delete / signed dialogs in `PageAttachmentDialogs.tsx`, drag-to-move with undo / redo — only a move is in the history —, the tool disabled with the reason when the PDF is known to be unwritable). No migration; the two new channels are `attachments:create` / `attachments:change`. Foxit / Acrobat compatibility is NOT claimed until `docs/implementation_plan/pdf_file_attachment_compat.md` has results. Checks: `spike:pdf:attachment-memory|write|store`, `spike:pdf:attachments`, `spike:pdf:export` (scenario 14), SDK `tests/attachments/*`.

Per-book reading state (position, percent, and that book's font/size/line-height/align/layout/margin overrides)
lives in `books.reading_state_json`, written via `overlay:saveSessionState`.

Core invariant: **the book file is never mutated** — except that Readmate appends annotation updates (incremental
updates, original bytes untouched) to a referenced PDF the user owns, automatically and without a switch (see above).
Every other format and every app-owned copy stays read-only. All highlights/notes/bookmarks/session state live in
separate SQLite "overlay" tables / columns keyed by `bookId`.

**Reference-based library:** a book picked from the user's filesystem is *not* copied — `books.file_path` is the
user's own absolute path (`referenced`). Only URL/cloud downloads (no lasting file on disk) and books imported
before this change live as app-owned copies under `{userData}/books/{uuid}/` (`managed`). The kind is derived from
the path (`bookFileStorage` in `platforms/electron/files/sandbox.ts`), not stored. Rules that follow:
- Never delete a referenced book's file or its folder; `removeManagedBookDir` refuses anything that isn't
  `{sandbox}/{uuid}/file`. "Delete file" is only offered for `managed` books.
- Read book files through `resolveBookFile` (validates path + format extension, follows symlinks, distinguishes
  `missing_file` from `path_denied`); never write next to a book file. Covers go to `{userData}/covers/`.
- A moved file is recoverable: `library:relinkBook` opens a native dialog in Main and re-attaches the book only if
  the file's SHA-256 equals `books.sha256`. The renderer only ever passes a `bookId`, never a path.
- Import sources: local file → reference in place (hash → duplicate check → metadata → persist, never copied);
  URL / cloud → temp download → hash → duplicate check → `copyIntoBooksSandbox` → metadata → persist → temp removed.
  Full write-up: `docs/change_plan/file_centric_import_architecture.md`.

**Book text index, Search and Word count (spec 020-5)** (`specs/020-phone-reader-tools/020-5-search-word-count/`, map in `docs/implementation_plan/book_index.md`): ONE word rule in core `text/words/` (both hosts count the same); FTS5 `trigram` candidates + the exact core matcher (`search/book-search.ts`), an ordered scan in windows under 3 characters; `book_index_state` per book (migrations 031 / Mobile 002); the phone indexer in `platforms/native/indexing/` (foreground only, ≤ 64 MB by construction, `memoryLow` host event pauses it). No new IPC channel: `searchBook` gains `scanFrom` / `index` / `notSearched` / `scan`, `wordCount:getStats` an optional chapter `range` (+ `byLanguage`, `chapter`, `notCounted`). Search works in EPUB / PDF / TXT / Markdown; on the phone Search and Word count are Tools actions (`MobileSearchSheet` + `MobileSearchMatchBar`, `MobileWordCountSheet`).

### App preferences (renderer localStorage)

Application-level preferences are **not** in SQLite (migration 005 dropped `app_settings`) and do not cross IPC:
each renderer zustand store owns its own `localStorage` key and defaults — e.g. Appearance
(`theme/appAppearance.ts`, `DEFAULT_APP_APPEARANCE`), Library sort/layout
(`screens/Library/logic/libraryBrowseStore.ts`, `DEFAULT_LIBRARY_BROWSE_PREFS`), global reading defaults
(`readmate.globalReadingPrefs.v1`, `DEFAULT_GLOBAL_READING_PREFS` in the SDK). Settings → Advanced → Reset App
Settings calls each store's `reset()` via `screens/Settings/logic/resetAppSettings.ts`; a new resettable group adds a
line to `APP_SETTINGS_RESETTERS` (resetters may be async). See `docs/implementation_plan/reset_app_settings.md`.

Exceptions owned by **Main** (JSON files under `{userData}` via `platforms/electron/prefs/json-prefs-file.ts`; the renderer
stores only mirror them over IPC): **Background / System Tray** (`background-prefs.json`, defaults in
`platforms/electron/background/background-prefs.ts`) because the tray and the window's close button need them before / without
the renderer; **Notifications + Reading Reminders** (`notification-prefs.json`, `DEFAULT_NOTIFICATION_PREFS` in
`platforms/electron/notifications/notification-prefs.ts`) because the reminder worker runs in Main; **Start at Login** is the OS
login item itself. Reminder rules use LOCAL time only and query SQLite through the shared connection; see
`docs/implementation_plan/reading_reminders_start_at_login.md`. Every quit path must go through the `isQuitting` flag (`platforms/electron/background/background-mode.ts`, raised by
`before-quit`, `quitApp()` and OS shutdown hooks); the close handler in `main.ts` follows `decideWindowClose()` and
always flushes the reading session before closing *or* hiding. See `docs/implementation_plan/background_system_tray.md`.

### Location model

A reading position is a polymorphic `Location` (CFI for EPUB, page-rect for PDF, text-offset for others), converted
via the `LocationCodec` port per format. Renderer/UI code for a given format is the only place allowed to know its
concrete location representation.

### Cloud sources

`platforms/electron/ipc/cloud.ipc.ts` handles OAuth-based linking for Google Drive / Dropbox / OneDrive
(`CloudProviderDto`), using the provider clients in `platforms/electron/host-adapters/services/*`. Tokens are stored
via `platforms/electron/security/token-vault.ts`, never exposed to the renderer; the renderer only receives short-lived access
tokens, opaque `rb-cover://` cover URLs, and binary payloads (`OpenBookContentResult`) — never real filesystem paths.
OAuth config files (`cloud-oauth-secrets.json`, `client_secret_*.json`) live in `source/core/src/config/` and must never
reach a bundle (`check:boundaries` FR-033). The Store package (spec 010 KL-1) carries the public client values in
`app.asar/package.json` `readmateCloudOAuth` (`source/scripts/store/cloud-public-ids.cjs`): the Dropbox app key, the Entra ID
client ID and the Google "Desktop app" client ID + secret (public by Google's installed-app policy; FR-033 allows that
one secret only in `release/**/app.asar`). The Dropbox app secret is never embedded.

### Path aliases

Three aliases, defined in the root `tsconfig.json` (Expo host), `tsconfig.electron.json`, `tsconfig.native.json`, the
e2e tsconfig, `vite.config.ts` (Desktop; duplicated for the Electron main-process build), `vite.native.config.ts`
(Mobile WebView) and the Mobile `vitest.config.ts` — keep them in sync:
- `@core` → `source/core/src/index.ts`; `@core/*` → `source/core/src/*` (e.g. `@core/config`). The apps consume core
  source, not a built bundle.
- `@app/*` → `source/app/*`.
- `@/*` (Expo host only, `babel.config.js` + `tsconfig.json`) → `source/app/platforms/native/*`.
The old `@reading-book/book-reader-sdk` / `@reading-book/config` names no longer exist. The WebView build swaps
`pdfjs-dist` for its legacy build (OD-4) and puts `.native.*` files first in `resolve.extensions`; the React Native host
imports none of the core in the first release (OD-1).
### Mobile app (spec 008; `specs/008-shared-core-architecture/`, map in `docs/implementation_plan/mobile_webview.md`)

The Mobile host lives in `source/app/platforms/native/` (Expo config at the repo root). It is a React Native host
(`routes/index.tsx` is the Expo Router entry, `host/*`, `services/*`) around a `react-native-webview`. The WebView loads
the Vite build of `main.ts` (`vite.native.config.ts`, Vite root = the native folder, output `web-dist/`): `main.ts` sets
`window.__READMATE_HOST__ = 'mobile'`, builds the Mobile `api` through the `api.native.ts` adapter
(`create-api.ts` → `bridge/*`, typed as Desktop's `Window['api']`, so TypeScript fails if a group is missing), then
imports the shared UI's `@app/main` unchanged. **No Desktop file is copied into Mobile.**
- **Bridge** (`contracts/mobile-bridge.md`): groups `app`, `library`, `overlay`, `import`, `txt.open`, `bookIndex` / `search` / `wordCount` (spec 020-5)
  (read-only) on SQLite stores in `stores/*` (own Mobile schema in `db/`, statements and codecs shared from
  `source/core/src/db/`, tested against Desktop's contract fixtures in `source/core/tests/contracts/`); everything else
  answers `NOT_AVAILABLE_ON_PLATFORM` (`unavailable.ts`). Every call is counted in `window.__readmateBridgeLog`.
  `overlay` creates text marks (incl. Replace / Insert), PDF shapes and PDF freehand Ink (`listInk` / `saveInk` /
  `deleteInk`, spec 020-3) with Main's validation; only the PDF file sync is absent (the phone never writes into a PDF).
- **Host services** (`contracts/host-services.md`): small JSON messages only (`sql.*`, `files.*`, `app.*`), dispatched
  by `host/rpc.ts`; no service accepts a path or writes to an imported book. Books are **copied** into app storage
  (`books/{uuid}/file`), never referenced.
- **Bytes** (`decisions/local-file-server.md`): the native module `modules/local-server/` (Kotlin + Swift, autolinked
  from `source/app/platforms/native/modules` via `expo.autolinking.nativeModulesDir`) serves the UI and book bytes /
  covers on `127.0.0.1` with a per-launch token, `Range` → `206` / `416`, `Cache-Control: no-store`. In Expo Go
  (development only) the UI comes from Metro and books from `files.readChunk` (≤ 20 MB).
- **Phone UI in the shared UI** (`contracts/phone-ui.md`): `source/app/platforms/host.*` (`isMobileHost()`,
  `isFeatureAvailable()`; Electron never sets the signal, so Desktop is unchanged), `source/app/styles/phone.css` (rules
  under `[data-mobile-host]`), `components/chrome/PhoneNav.tsx` instead of the titlebar / menubar, `longPress.*`, and
  capabilities removed only on the Mobile host. The Reader is separate: `ReaderRoute` lazy-loads
  `screens/Reader/phone/MobileReaderScreen.tsx` on the Mobile host only, which runs the same core hooks as Desktop
  (`screens/Reader/logic/reader-core/`: `useReaderCore`, `useReaderAnnotations`, pure derivations) — never copy logic
  into it, and add no Mobile-only store without writing the reason in `contracts/phone-ui.md`.
- **Phone reader (spec 019, `specs/019-mobile-reader-redesign/`, map in `docs/implementation_plan/phone_reader.md`)**:
  `MobileReaderScreen` only composes ONE reading surface (`phone/logic/useReadingSurface.tsx` — the only per-format
  branch in `screens/Reader/phone/**`) and ONE chrome store (`phone/logic/phoneReaderChromeStore.ts`, rules in core
  `app-models/phone-reader-chrome.ts`). Every layer registers `useBackClose` (Back closes the innermost first); bars
  open hidden, fade, auto-hide after 4 s; Page view EPUB / PDF turn by swipe / edge tap through core
  `app-models/reader-gesture.ts` (EPUB frames forward pointers via `EpubRenderer.onPagePointer`, PDF `tapZones={false}`);
  PDF has Page / Scroll per book (`book.prefs.viewMode`); chapter names come from the book (`logic/readerPlace.ts`, also
  Desktop bookmark labels; `FAKE_CHAPTERS` is demo-only); one-step marking; TXT marks saved through the phone
  `txt.commit` (one host transaction; text revisions too since spec 020-9). Never pass stand-in callbacks to the shared renderers.
  **Tools entry (spec 020-1, `specs/020-phone-reader-tools/020-1-tools-entry/`)**: the bottom bar's Tools button opens
  `MobileToolsSheet`, listing core `app-models/phone-reader-tools.ts` (`PHONE_TOOLS`: a tool shows only when
  `shippedOnPhone` AND its format matches — a 020 sub-feature ships its tool by flipping that flag; Hand / File
  Attachment are never in it). The active tool is `activeTool` in the SAME chrome reducer (reset on `open-book`, no
  second store), shown by `MobileActiveToolChip` at the top centre (✕ = normal reading; long-press / its name = its
  options sheet, `toolOptions.tsx`). A Mark text tool marks each finished selection at once (`useReadingSurface`, no
  selection bar); its option is the colour — ONE current colour per format (`surface.setMarkColor` = the format store's
  `lastUsedColorHex`), shared with the selection bar (a left vertical column; one hex picker, `MobileHexColorPicker`).
  A Draw tool takes the one-finger touch: `oneFingerTurnsAllowed` / `twoFingerTurnsAllowed` + core
  `recognizeTwoFingerSwipe` (a pinch is never a turn). A tool that cannot run now reports `unavailable` (+ optional
  `fix`) in `surface.tools.availability` → `MobileToolFixDialog`.
  **More text marks (spec 020-2, `specs/020-phone-reader-tools/020-2-more-text-marks/`)**: all six Mark text tools ship
  (core `app-models/phone-text-marks.ts`); the selection bar groups Underline / Squiggly / Strikethrough behind ONE
  line-style button and has Replace / Insert, which ask for their text FIRST in `MobileMarkTextBar` (layer `markText`,
  above the keyboard) and then make the mark from a snapshot of the selection in ONE save (optional trailing `note` on
  the four shared stores' create — the computer never passes it); Insert is the computer's row per format (caret in
  PDF / Markdown via `beginInsert` + `commitInsert`, range in EPUB / TXT), always `#ec407a`.
  **Drawing (spec 020-3, `specs/020-phone-reader-tools/020-3-pdf-drawing/`)**: on PDF the phone draws exactly what the
  computer draws (Freehand 4 styles, Stroke / Partial Eraser, Shapes; select to move / resize / restyle / delete) through
  the computer's `PdfRenderer` props and stores, with the ONE PDF undo history (`pdfUndoRouter`) as Undo / Redo next to the
  chip; other apps' graphic objects are view-only. Touch-only additions: two fingers read by `usePhonePageGestures` (core
  `classifyTwoFingerMove`; the second finger cancels the stroke via `PdfRendererApi.cancelGesture`), a 24 px edge band
  for the system Back gesture, `coarseHandles` + `isSelectionAt` for dragging a selection; map in
  `docs/implementation_plan/phone_reader.md` "Drawing (spec 020-3)".
  **Typewriter (spec 020-4, `specs/020-phone-reader-tools/020-4-typewriter/`)**: the computer's Typewriter on PDF (its
  model, renderer, `typewriterEditorStore`, `pdfTypewriterPrefsStore`, `pdfHighlightsStore` actions — never copied), with
  per-range formatting from ONE format row above the keyboard (B · I · U · S · colour · size · alignment · "Aa"), layer
  `typewriterEdit` (tap / Back / Done commit), the input mode picked by the keyboard trial (`typewriterInputMode.ts`:
  `field` = an IME-proof textarea until in-place typing passes on Gboard / Samsung) and never written into the PDF
  (the Mobile store accepts the kind with Main's rule); map in `phone_reader.md` "Typewriter (spec 020-4)".
  **Translate (spec 020-7, `specs/020-phone-reader-tools/020-7-translate/`)**: the computer's models on the phone, on
  the device only — transformers.js web + ONNX Runtime WASM (one thread, q8) in a WebView module worker
  (`platforms/native/translation/`), model files downloaded by the host service `translationModels.*`
  (`host/translation-models-service.ts`) and served by the loopback route `/models/{token}/…`; the shared
  `translationStore` asks before any download (`needs-download`), the sheet is the layer `translate`
  (`MobileTranslationSheet`), Translate is an active tool and a selection-bar button, More → Storage lists the models
  (`PhoneStorageSettings`). Rules not to "simplify": remote models stay OFF in the worker (`allowRemoteModels = false`,
  `local_files_only`); a file is hashed against the pinned manifest before it leaves `models/.partial/` and a model is
  `ready` only when every file verified; only the head of the download line downloads; on the computer a model download
  outlives the panel through Main's model watchers (FR-018i — the worker parks a loading model, never disposes it).
  Scripts: `translation:manifest` (regenerates core `config/translation-model-manifest.ts`, never in CI),
  `spike:translation:main`, `spike:translation:responsiveness`. The multilingual model stays off on the phone until
  the device trial passes (gate `source/core/tests/config/phone-multilingual-translation-gate.test.ts`). Map in
  `phone_reader.md` "Translate (spec 020-7)".
- **Read Aloud (spec 020-6, `specs/020-phone-reader-tools/020-6-read-aloud/`, map in `phone_reader.md` "Read Aloud")**:
  a native Android TTS queue in `modules/audio-player` (`ReadAloudController`, media session + notification with speed ·
  play / pause · stop), host service `readAloud.*` and event `readAloud`, adapter `@app/platforms/readAloudEngine`
  (`null` on the computer); core `app-models/phone-read-aloud.ts`, `phoneReadAloudStore` (Mobile-only, reason in
  `contracts/phone-ui.md`), `MobileReadAloudStrip` + `MobileReadAloudVoiceDialog`. A Tools action, never the active
  tool. Every text format through ONE renderer contract `components/reader/renderers/readAloud.ts` (EPUB spine item,
  PDF page, TXT block, Markdown piece; CSS Custom Highlight, nothing stored) — so the computer's Read Aloud also gained
  PDF / TXT / Markdown, EPUB unchanged.
- **TXT editing (spec 020-9, `specs/020-phone-reader-tools/020-9-txt-edit/`, map in `phone_reader.md` "TXT editing")**:
  Tools → Edit (`PHONE_TOOLS` kind `edit`, TXT only) is an active tool with the chrome layer `txtEdit`; the computer's
  `txtDocumentStore` / `useReaderTxt` / `TxtRenderer` do the editing (no Mobile-only store; chip Undo / Redo +
  `MobileTxtSaveLine`, Android's own selection toolbar via `nativeEditMenu`; ✕ or Back with the keyboard closed leaves
  Edit and flushes). Each revision is a file `books/{bookId}/edits/r{n}.txt` written only by the host service
  `txtCopies.*` (`write` / `read` / `prune`; paths built by the host) + one `txt_documents` row (mobile migration
  `003_txt_documents.sql`); the original `books/{bookId}/file` is never written. Editable up to
  `PHONE_TXT_EDIT_MAX_CHARS` (core `txt/txt-text.ts`, gate `tests/config/phone-txt-edit-limit-gate.test.ts`; set by the
  device trial `/spike/txt-edit`). Rules not to "simplify": the copy is written BEFORE the transaction (a crash leaves
  only a stray file, never a row naming a missing one); the revision check (CAS) is in the bridge inside
  `ctx.writes.run` (a `sql.transaction` batch cannot read; the one write queue makes it safe); the phone never relies
  on `ON DELETE CASCADE` (`sql.transaction` runs without `foreign_keys`) — `removeBook` deletes the `txt_documents` row
  explicitly. After a text commit older copies are pruned and the book's index is reset; the indexer reads the edited
  copy when intact (`readTxtEditedCopy`).
- **Phone audiobooks (spec 022, `specs/022-mobile-audiobooks/`, map in `docs/implementation_plan/mobile_audiobooks.md`)**:
  single-file audiobooks only (no ZIP / multi-track, no transcription, no mini player: feature gates
  `audiobookZipImport` / `audiobookTranscription` / `miniPlayer` unavailable on the phone, `audiobooks` available).
  Playback is NATIVE — a Media3 `ExoPlayer` in a `MediaSessionService` (`modules/audio-player`, Kotlin; tests
  `cd android && ./gradlew :audio-player:testDebugUnitTest`) reading `books/{uuid}/file` itself: no audio byte and no
  path crosses `postMessage`. The shared `audioPlayerStore` is unchanged in behaviour and drives it through the platform
  adapter `@app/platforms/audioElement` (`createAudioElement` = `new Audio()` on Desktop, `NativeAudioElement` over the
  host service `audio.*` + event `audio` on the phone; optional hooks `setSleep` / `onSleepFired` / `onSessionEnded`
  exist only on the native element). Rules not to "simplify": the native player writes a position checkpoint
  (`{documents}/audio-checkpoint.json`) because the WebView may be suspended for hours — the bridge reconciles it into
  SQLite at start-up, on foreground and before `getAudioProgress` (newer only, ack by `updatedAt`, single-flight); the
  sleep timer runs natively; `audio.open` of the running book ATTACHES (no restart) and `attachNativeSession` re-adopts a
  session after a WebView reload; `files.removeBook` ends the native session of that book first (`closeIfBook`).
  Formats: core `PHONE_AUDIO_PLAYBACK_STATUS` — a format is offered in a release build only once `verified` on the
  reference phones (development builds also offer `pending` ones). UI: `screens/AudioBook/phone/MobileAudioBookScreen.tsx`
  (lazy in `ReaderRoute`) + sheets (`phoneAudioSheetStore`, reason in `contracts/phone-ui.md`), Notes via the shared
  `NoteCard` / `audioNoteMenuStore` (`PhoneNoteMenuSheet`; the 501st Note refused by the phone screen),
  `components/audio/PhoneNowPlayingBar.tsx` in the layout flow above `PhoneNav` (Library / More only). Checks:
  `mobile:test` (`audio-*.test.ts`), `spike:audio:store` (Desktop unchanged).
- **Mobile Library (spec 013, `specs/013-mobile-library-screen/`)**: on the Mobile host `LibraryScreen` lazy-loads
  `screens/Library/phone/MobileLibraryHub.tsx` instead of `LibraryHub` (same props, stores and hooks): search header
  with a "+" (Add file), filter chips incl. `recent` (opened books, most recently read first; rules in core
  `app-models/library-phone.ts`), a Continue Reading carousel with "Read again" (`library.restartBook` on both hosts:
  status `reading`, position back to the start, one transaction), Grid / List (the stored `table` layout is the phone
  List) and the book menu as `PhoneBookSheet`. `PhoneNav` is a bottom tab bar rendered after the content in `App.tsx`;
  `AdSlot` (320 × 50, above it, Library hub only) renders only in development builds — no ad SDK, nothing in release.
  The desktop Library is unchanged.
- **Mobile Settings = "More" (spec 014, `specs/014-mobile-settings-layout/`)**: the Settings nav entry is labelled
  "More" / "Khác" on both hosts (`chrome.nav.settings`, `settings.title`). Route `/settings/:section?`: on the Mobile
  host `SettingsScreen` lazy-loads `screens/Settings/phone/MobileSettingsScreen.tsx` — `/settings` is the section list,
  `/settings/:section` one section as its own page (slide in / out, instant under reduced motion; state in
  `phoneSettingsNavStore`), so Android Back (`history.back()`) returns to the list; Desktop ignores the param and keeps its
  sidebar. Section dialogs use `useBackClose` (`hooks/app/`, zustand `backCloseStore`) so Back closes them first.
  Phone standards for the shared building blocks are CSS hooks in `phone.css` scoped to `.phone-settings`
  (`settings-switch-row` / `settings-switch`, `settings-action`, `data-tone="danger" | "danger-filled"`,
  `settings-choice-row`; token `--lib-danger`). Feature `uiDensity` is unavailable on the phone (Density hidden, sizes
  fixed). About shows the installed version (`updatesStore` → `getAppInfo`) and only rows with a real destination
  (`@core/config` `app-links.ts`: Privacy Policy URL); the phone's Updates card opens the store (`storePageUrl(platform)`).
- **Phone ads (spec 023, `specs/023-mobile-ads/`, map in `docs/implementation_plan/mobile_ads.md`)**: Google AdMob on the
  phone only — a 320 × 50 banner in a reserved 50 dp slot (`components/ads/PhoneAdSlot.tsx`, 8 dp above and below,
  `--lib-slot-bg`) on the Library hub, the collections list and a collection's page, and at most one interstitial at a
  natural break (leaving a book the Back way for the Library, after enough reading). **Switch**:
  `platforms/native/ads/ads.config.json` `enabled` — `true` with the real AdMob ids since 2026-12-09 (user decision, 023
  closed); the gate test `native/tests/ads-config.test.ts` requires the switch on, real ids (no sample ids), `policy: {}`
  and `debug: {}` in commits (shortened thresholds / debug geography for a device run stay local). Invalid ids → the root
  `app.config.js` uses Google's sample app ids and a release build has no ads (`no_ids`); a development build always
  uses test unit ids. Layers: core pure rules `src/ads/` (usage record
  `readmate.adUsage.v1` — NOT an app setting, Reset App Settings never touches it; threshold, banner visibility,
  `interstitialDecision`, entitlement `free`) + `config/ads.ts` → renderer `hooks/app/adsStore.ts` (zustand) +
  `adBreakTracker.ts` + `useAdBlocker` → adapter `platforms/ads.{native,electron}.ts` (Desktop: no-op, reason
  `platform`) → bridge `native/bridge/ads.ts` → host service `native/host/ads-service.ts` (`ads.*`, event `ads`) →
  `host/ads-sdk.ts` (the ONLY file that loads the packages, guarded `require`; `null` in Expo Go) +
  `host/AdBannerOverlay.tsx` (native banner drawn over the WebView at the slot's rectangle). Rules not to
  "simplify": **hide-first** — the store hides synchronously (`setBanner({ seq, visible: false })`) on a route change
  (history wrapper), a new back-close layer, select mode, an opening, a blocker, BEFORE the next screen paints, and
  declares again on the next frame with a higher `seq`; the host ignores any `seq` ≤ its last hide and also hides on
  every WebView navigation / remount, background and keyboard; a hidden banner is **unmounted**, never transparent;
  **threshold first** (3 days of use over ≥ 3 calendar days by default): before it only `status()` is called — no
  consent form, no request; consent (UMP) only on the Library hub with nothing open; **no targeting** — the only request
  option is `requestNonPersonalizedAdsOnly`, nothing about books ever reaches the host (`showInterstitial()` takes no
  argument); the interstitial waits for the Reader's save (`lastSessionFlush()`, ≤ 3 s, else no ad); never on launch /
  return from background / while audio or Read Aloud plays / after a failed opening or a removed book. The host imports
  no `@core`; ad packages only in `platforms/native/{host,routes}/**` (boundaries **R13**); `check:build-split` and
  `check:desktop-package` fail on any ad reference in the Desktop bundle / `app.asar`. More → Privacy shows
  "Privacy & ad choices" only when the consent tool requires it. Checks: SDK `tests/ads/*`, `mobile:test`
  (`ads-service`, `ads-config`, `app-config`), the build checks, device runs M0–M14 in
  `specs/023-mobile-ads/m0-results.md`; `EXPO_PUBLIC_ADS_M0=1` (development build) turns on the M0 harness.
- **Dependency rules** are enforced by `source/scripts/boundaries/` (`npm run check:boundaries`); `check:build-split`
  proves the two bundles share no host code.
### AI port

`AiProvider` is a port in `source/core/src/domain-ports`; only `NoOpAiProvider` exists — an intentionally
unimplemented stub for a later phase, not missing code. (`ExternalLibraryConnector` also ships a
`NoOpExternalLibraryConnector` default; real cloud access goes through the host adapters above.)
