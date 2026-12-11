# Tasks: 024 — Global error handling

**Input**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md
**Tests**: core rules and phone host get vitest tests (project convention: unit tests in `source/core/tests` and
`source/app/platforms/native/tests`); Desktop is checked by `spike:errors:main` + quickstart.

## Phase 1: Setup

- [x] T001 Create folder `source/core/src/errors/` with `index.ts` and export it from `source/core/src/index.ts`
- [x] T002 [P] Create i18n area `errors` in `source/core/src/i18n/catalogue/en/errors.ts` and `source/core/src/i18n/catalogue/vi/errors.ts`, registered in both catalogue `index.ts` (keys: toast, inline, page, startup, recovering, recovered, details, copy, actions retry/back/library/reopenBook/restart/wait/reload/quit, advice texts; VI per `specs/012-app-ui-i18n/contracts/glossary.md`, no "bạn")
- [x] T003 [P] Create `source/app/components/errors/` folder and add the new Main files to `source/scripts/desktop-main-changes.json`

## Phase 2: Foundational (blocks every story)

- [x] T004 [P] `CaughtError` type, layer enum, `sanitizeCode` (≤ 24 chars `[A-Za-z0-9_-]`, never message / path) in `source/core/src/errors/caught-error.ts` + `source/core/tests/errors/caught-error.test.ts`
- [x] T005 [P] `NoticeDedupe` (key layer+place+code, 10 000 ms) in `source/core/src/errors/notice-dedupe.ts` + `source/core/tests/errors/notice-dedupe.test.ts`
- [x] T006 [P] `adviceFor(place, route, retryCount)` → `{ titleKey, bodyKey, actions }` (no `library` on `/library`; after 2 retries `retry` not first) in `source/core/src/errors/error-advice.ts` + `source/core/tests/errors/error-advice.test.ts`
- [x] T007 [P] Bounded log ring (max 200, JSON line codec) in `source/core/src/errors/error-log.ts` + `source/core/tests/errors/error-log.test.ts`
- [x] T008 Extend `source/app/hooks/app/appToastStore.ts` with `durationMs` (default 4000) and optional `action { labelKey, run }`; render ✕ and the action in `source/app/components/chrome/AppToast.tsx` (position: bottom of window on Desktop, above the tab bar on phone via `phone.css`)
- [x] T009 Add channel `reportError` to `AppChannels` in `source/app/platforms/electron/ipc/channels.ts`, `CaughtErrorDto` in `ipc/api-types.ts`, preload exposure in `preload.ts`, Main handler validating + appending in `ipc/app.ipc.ts`, writer `source/app/platforms/electron/errors/error-log-file.ts` (`{userData}/logs/errors.jsonl`)
- [ ] T010 (partial: phone bridge keeps the log in memory (200) + logcat; host file not built yet) Bridge `reportError` in `source/app/bridge/app.ts`; phone side `source/app/platforms/native/bridge/app.ts` → host service `app.reportError` in `source/app/platforms/native/host/app-service.ts` writing `source/app/platforms/native/host/error-log-file.ts`
- [x] T011 `errorReporter.report(error)` (sanitise → log through bridge → dedupe → toast when `userStarted`) in `source/app/hooks/app/errorReporter.ts`
- [x] T012 Dev fault switch `window.__readmateFault(name)` behind `VITE_READMATE_FAULTS` in `source/app/hooks/app/faultSwitch.ts` (contracts/fault-switch.md); tree-shaken otherwise

**Checkpoint**: core rules tested; reporting pipeline exists on both hosts.

## Phase 3: User Story 1 — A broken part of the screen does not take the app down (P1) 🎯 MVP

**Independent test**: quickstart 1–2.

- [x] T013 [US1] `ErrorBoundary` class (`size: 'inline' | 'page'`, `place`, retry counter, reports L1 via `errorReporter`) in `source/app/components/errors/ErrorBoundary.tsx`
- [x] T014 [P] [US1] `InlineErrorBox` (icon, one sentence, Try again, Details; `role="alert"`, focus on Try again, `focus-ring`) in `source/app/components/errors/InlineErrorBox.tsx`
- [x] T015 [P] [US1] `ErrorPage` (title, advice, primary Try again, Go back / Go to Library / Reopen the book (navigate `/reader/:bookId` of the open book) / Restart the app (`bridge/app.ts` `relaunch`) from `adviceFor`; `role="alert"`, focus on the primary action, `focus-ring`; phone: stacked full-width, tab bar visible, `useBackClose` = Go back) in `source/app/components/errors/ErrorPage.tsx`
- [x] T016 [P] [US1] `ErrorDetails` (collapsed; code + local time via `useFormat`; Copy) in `source/app/components/errors/ErrorDetails.tsx`
- [x] T017 [P] [US1] `MinimalErrorFallback` (plain text, Reload, no theme) used when the fallback itself throws, in `source/app/components/errors/MinimalErrorFallback.tsx`
- [x] T018 [US1] Wrap each route element in a page `ErrorBoundary` keyed by `location.pathname` in `source/app/App.tsx`
- [x] T019 [US1] Wrap each tab panel rendered by `source/app/screens/Reader/components/sidebar/TocSidebar.tsx` (TOC, Notes, Bookmarks, Search, Transcript) and `AttachmentsPanel.tsx` / `PageLayoutPanel.tsx` with inline boundaries
- [x] T020 [US1] Wrap the reading surface (keep the top bar with Back) in `source/app/screens/Reader/ReaderScreen.tsx` and `source/app/screens/Reader/phone/MobileReaderScreen.tsx`; flush the reading session AND pending edits (`txtDocumentStore` save loop, `typewriterEditorStore` commit) before showing the fallback, then show "latest change saved" / "could not be saved" (FR-016)
- [ ] T021 (partial: Settings sections wrapped; Library / AudioBook rely on their route boundary) [US1] Wrap dialog hosts / cards (Library cards, Collections cards, Settings sections, `AudioBookScreen` panels) with inline boundaries in `source/app/screens/Library/`, `source/app/screens/Settings/`, `source/app/screens/AudioBook/`
- [x] T022 [US1] `StartupErrorPage` + top-level boundary around `<App/>` in `source/app/main.tsx` (language from stored pref, else system rule, else English)
- [x] T023 [US1] Faults `l1:panel`, `l1:screen`, `startup` wired in `faultSwitch.ts`

## Phase 4: User Story 2 — A failed action says so (P1)

**Independent test**: quickstart 3.

- [ ] T024 [US2] Install `window` `error` / `unhandledrejection` listeners + input-recency tracker (`userStarted` = pointerdown/keydown within 2 s) in `source/app/hooks/app/errorReporter.ts`, called from `source/app/main.tsx`
- [ ] T025 [US2] Error toast: 6 s, ✕, advice text, at most one action (Try again only when the source provided a retry) in `errorReporter.ts`
- [ ] T026 [US2] Audit existing flows (import queue, `readerOpeningStore`, connectivity notice, annotation transfer): pass criterion = no promise in them is left without `await` or `.catch`; add the missing `.catch`, so no duplicate generic toast (FR-008); list the checked files in `docs/implementation_plan/global_error_handling.md`
- [ ] T027 [US2] Faults `l2:action`, `l2:background`

- [ ] T027a [US2] Phone background: queue reports while hidden, flush at most one toast on `readmate:foreground` (FR-023) in `source/app/hooks/app/errorReporter.ts`
- [ ] T027b [US2] Channel `app:relaunch` (channels.ts, api-types.ts, preload.ts, `ipc/app.ipc.ts`: `requestSessionFlush` → `app.relaunch()` + `app.exit(0)` via `isQuitting`) + `relaunch()` in `source/app/bridge/app.ts`; phone `app.restart` in `source/app/platforms/native/host/app-service.ts` + `native/bridge/app.ts` (fresh WebView boot, not counted as a crash) (FR-021)

## Phase 5: User Story 3 — Desktop never disappears (P2)

**Independent test**: quickstart 4.

- [ ] T028 [P] [US3] Crash-loop counters (Main 5/60 s, renderer 2/120 s) in `source/core/src/errors/crash-loop.ts` + `source/core/tests/errors/crash-loop.test.ts`
- [ ] T029 [US3] `main-error-guard.ts`: `uncaughtException` / `unhandledRejection` → log → fatal decision (DB closed, window not recreatable, 5 in 60 s) → `requestSessionFlush` → `dialog.showMessageBoxSync` (`tMain`, Restart default / Quit) → `app.relaunch()`+`app.exit()` or quit via `isQuitting` in `source/app/platforms/electron/errors/main-error-guard.ts`; install first thing in `main.ts`
- [ ] T030 [US3] `window-guard.ts`: `render-process-gone` → reload `#/library` + send `app:recovered` (1st), dialog Reload / Quit (2nd within 120 s); `unresponsive` 10 s timer → Wait / Reload; `responsive` cancels — in `source/app/platforms/electron/errors/window-guard.ts`, attached to every BrowserWindow (incl. mini player) in `main.ts`
- [ ] T031 [US3] Renderer listens to `app:recovered` and shows the "recovered" toast (`bridge/app.ts`, `errorReporter.ts`)
- [ ] T032 [US3] Main dialog texts in `source/app/platforms/electron/i18n/` catalogue use (`main-messages.ts` area, EN/VI)
- [ ] T033 [US3] Spike `spike:errors:main` (stubbed `electron`: fatal decision, flush-then-dialog order, reload counter, unresponsive timer) in `source/app/platforms/electron/spikes/errors/` + script in `package.json`
- [ ] T034 [US3] Faults `l3:main`, `l3:main-burst`, `l3:renderer-crash`, `l3:hang` (Main reads `READMATE_FAULTS`)

## Phase 6: User Story 4 — The phone never shows a red screen (P2)

**Independent test**: quickstart 5.

- [ ] T035 [P] [US4] Feature failure counter (3 in a row → off; success resets) in `source/core/src/errors/feature-failures.ts` + `source/core/tests/errors/feature-failures.test.ts`
- [ ] T036 [US4] `host/error-guard.ts`: `ErrorUtils.setGlobalHandler` (log, never rethrow in release), `LogBox.ignoreAllLogs()` in release; installed in `source/app/platforms/native/routes/_layout.tsx` + `source/app/platforms/native/tests/error-guard.test.ts`
- [ ] T037 [US4] `host/feature-guard.ts` wrapping `host/rpc.ts` dispatch per family (readAloud, audio, files, translationModels → error event to WebView for toast / off state; ads → silent off) + `source/app/platforms/native/tests/feature-guard.test.ts`
- [ ] T038 [US4] WebView side: feature `off` state shows its reason + "Restart the app" on the tool button (`isFeatureAvailable` reason in `source/app/platforms/host.native.ts`)
- [ ] T039 [US4] Capped recovery in `source/app/platforms/native/routes/index.tsx`: replace bare `setGeneration` with counter (2 within 120 s), "Recovering…" overlay until ui-ready, died-in-book flag → boot to `#/library`, 3rd → native start-up error page with advice; local-server failure takes the same path + `source/app/platforms/native/tests/webview-recovery.test.ts`
- [ ] T040 [US4] Recovered toast after reload (host sends `app.recovered` event → `errorReporter`)
- [ ] T040a [US4] Audit native calls that can throw on a native thread (order / guard each call; ads already fixed): `source/app/platforms/native/host/ads-service.ts`, `read-aloud-service.ts`, `audio-service.ts`, `local-server.ts`; record findings in `docs/implementation_plan/global_error_handling.md`
- [ ] T041 [US4] Faults `l4:feature`, `l4:webview-kill` behind `EXPO_PUBLIC_READMATE_FAULTS`

## Phase 7: Polish

- [ ] T041a [P] Boundaries check: no `fetch` / `XMLHttpRequest` / `net` import in `source/core/src/errors/`, `components/errors/`, `hooks/app/errorReporter.ts`, `platforms/electron/errors/`, `platforms/native/host/error-*` (SC-006) in `source/scripts/boundaries/`
- [ ] T042 [P] `check:desktop-package` / `check:build-split`: fail if fault switch code is in a release bundle
- [ ] T043 [P] Map `docs/implementation_plan/global_error_handling.md` + section in `CLAUDE.md`
- [ ] T044 Run `npm run check` and quickstart 1–6 in EN and VI; record results in `specs/024-global-error-handling/quickstart.md`

## Dependencies

Setup → Foundational → US1 and US2 (independent, both need T008/T011) → US3, US4 (independent; US3 uses T009, US4 uses T010) → Polish.

## Parallel examples

- Foundational: T004, T005, T006, T007 together.
- US1: T014, T015, T016, T017 together after T013.
- US3 T028 with US4 T035.

## Strategy

MVP = Phases 1–3 (no blank screen anywhere). Then US2, then US3 / US4 in either order.
