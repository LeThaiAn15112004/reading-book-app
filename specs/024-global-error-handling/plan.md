# Implementation Plan: 024 — Global error handling

**Branch**: `024-global-error-handling` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/024-global-error-handling/spec.md`

## Summary

Add a last line of defence on the four layers of spec 024 without touching the already-specified error flows:
core pure rules (`source/core/src/errors/`: error classification, dedupe window, retry counter, crash-loop counters,
bounded local log) drive thin host pieces — React error boundaries (L1), renderer global handlers feeding the existing
`appToastStore` (L2), Main `process` / `webContents` handlers + a system dialog (L3), and the phone host's global JS
handler, native-feature failure counter and capped WebView recovery (L4). All new texts in the i18n catalogue (EN/VI).
Nothing leaves the device.

## Technical Context

**Language/Version**: TypeScript 5 (strict), React 19, Electron (Main + Preload), React Native / Expo (host)

**Primary Dependencies**: react-router-dom (HashRouter), zustand, react-native-webview; no new package

**Storage**: local error log — Desktop `{userData}/logs/errors.jsonl` (Main writes, renderer sends through one new
channel), phone host `{documents}/logs/errors.jsonl`; both capped at 200 entries. No SQLite change, no migration.

**Testing**: vitest — core `source/core/tests/errors/*`, Mobile `source/app/platforms/native/tests/*`; Desktop has no
runner → new spike `spike:errors:main` + the dev fault switch for manual runs (quickstart)

**Target Platform**: Desktop Windows/macOS/Linux; Android phone (iOS same rules when built)

**Project Type**: desktop-app + mobile host around a shared WebView UI

**Performance Goals**: error boundary fallback paints in the same frame; no cost on the happy path (handlers are
event listeners only)

**Constraints**: accessibility — error UI uses `role="alert"`, focus on the primary action, `focus-ring` utility; no network (SC-006); no file paths / user content in messages or log (FR-014); release builds never
show RN red/yellow boxes (FR-013); core stays pure (R1–R3)

**Scale/Scope**: 4 routes, ~15 sidebar panels / dialogs to wrap, 1 Main process, 1 phone host

## Constitution Check

`.specify/memory/constitution.md` is the unfilled template — no ratified gates. Project rules from `CLAUDE.md` are
used instead and all pass:

- Core purity (R1–R3): new rules in `source/core/src/errors/` use no Node/DOM globals, only relative imports. ✅
- Platform adapters (R7, R9, R12): renderer reaches Main only through `api.electron.ts` / bridge; phone through the
  native adapter. ✅
- IPC four-place rule: three new channels — `app:reportError` (renderer → Main), `app:recovered` (Main → renderer),
  `app:relaunch` (renderer → Main) — each added to channels.ts, app.ipc.ts, preload.ts,
  api-types.ts, bridge, and the Mobile api (`unavailable` not allowed: phone host implements `app.reportError`). ✅
- i18n (spec 012): every text in `catalogue/{en,vi}/errors.ts`; glossary respected; release gate unchanged. ✅
- Main-process change approval: new Main files listed in `source/scripts/desktop-main-changes.json`. ✅
- E2E stays manual-only. ✅

## Project Structure

### Documentation (this feature)

```text
specs/024-global-error-handling/
├── plan.md  research.md  data-model.md  quickstart.md
├── contracts/  error-ui.md  error-reporting.md  fault-switch.md
└── tasks.md
```

### Source Code (repository root)

```text
source/core/src/errors/                 # pure rules (new)
├── caught-error.ts      # CaughtError type, codes, layer, sanitise
├── error-advice.ts      # place → message key + actions (FR-003/004/005)
├── notice-dedupe.ts     # 10 s window (FR-007)
├── crash-loop.ts        # Desktop renderer 2 min / phone WebView 2-in-2-min / Main 5-in-1-min counters
├── feature-failures.ts  # phone: 3 in a row → off for the session (FR-011)
├── error-log.ts         # bounded 200 ring, JSON line codec
└── index.ts
source/core/src/i18n/catalogue/{en,vi}/errors.ts   # new area
source/core/tests/errors/*.test.ts

source/app/components/errors/           # shared UI (new)
├── ErrorBoundary.tsx    # size: 'inline' | 'page'; reset on route change
├── InlineErrorBox.tsx  ErrorPage.tsx  ErrorDetails.tsx  MinimalErrorFallback.tsx  StartupErrorPage.tsx
source/app/hooks/app/
├── errorReporter.ts     # report(), global window handlers, dedupe → appToastStore
├── appToastStore.ts     # + duration + optional action
└── faultSwitch.ts       # dev only (VITE_READMATE_FAULTS)
source/app/components/chrome/AppToast.tsx          # ✕ + action button
source/app/App.tsx  main.tsx                        # page boundaries per route, startup boundary
source/app/screens/Reader/...                       # inline boundaries on sidebar panels, reading surface

source/app/platforms/electron/errors/   # Main (new)
├── main-error-guard.ts  # uncaughtException / unhandledRejection, fatal decision, dialog
├── window-guard.ts      # render-process-gone / unresponsive / responsive
└── error-log-file.ts
source/app/platforms/electron/ipc/app.ipc.ts  channels.ts  preload.ts  api-types.ts
source/app/bridge/app.ts

source/app/platforms/native/host/
├── error-guard.ts       # ErrorUtils.setGlobalHandler, release: no red box
├── error-log-file.ts
├── feature-guard.ts     # wraps native service calls, 3-strike off
└── app-service.ts       # + app.restart, app.reportError
source/app/platforms/native/routes/index.tsx     # capped recovery + "Recovering…" + startup page
source/app/platforms/native/bridge/app.ts        # reportError
source/app/platforms/native/tests/error-guard.test.ts  feature-guard.test.ts  webview-recovery.test.ts
```

**Structure Decision**: rules in core (testable with vitest), thin adapters per host, one shared UI folder.

## Complexity Tracking

None.
