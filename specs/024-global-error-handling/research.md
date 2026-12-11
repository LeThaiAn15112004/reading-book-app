# Research — 024

## R1 Error boundaries
- Decision: one class component `ErrorBoundary` with `size` prop; page boundary per route keyed by `location.pathname`
  so navigating away resets it; inline boundaries around each sidebar panel, dialog host and the reading surface.
- Rationale: React only catches render errors in class boundaries; keying by path implements "Go back" without
  stale state.
- Alternatives: `react-error-boundary` package (rejected: new dependency for ~60 lines).

## R2 Background errors in the renderer
- Decision: `window` `error` + `unhandledrejection` → `errorReporter.report({ layer: 'L2', userStarted })`;
  `userStarted` = an input event (pointerdown / keydown) happened within 2 s before. Existing flows mark their errors
  handled by catching them (they already do), so nothing reaches the global handler → FR-008 holds by construction.
- Alternatives: wrapping every store action (rejected: too invasive).

## R3 Toast
- Decision: extend `appToastStore` (`durationMs`, optional `action`, ✕) instead of a new toast; errors use 6 s.

## R4 Main process
- Decision: `process.on('uncaughtException' | 'unhandledRejection')` → log + `crash-loop` counter (5 / 60 s) → fatal
  only on threshold, DB `SqliteError` "database is closed / not open", or window recreate failure. Fatal path =
  `requestSessionFlush` (existing) → `dialog.showMessageBoxSync` with `tMain` texts → `app.relaunch()` + `exit` or quit.
- `webContents` `render-process-gone` → reload to `#/library` once; second within 120 s → dialog Reload / Quit.
  `unresponsive` → start 10 s timer → dialog Wait / Reload; `responsive` cancels.

## R5 Phone host
- Decision: `ErrorUtils.setGlobalHandler` in the host entry; in release it logs and never rethrows (no red box);
  `LogBox.ignoreAllLogs()` only in release. Native service calls dispatched by `host/rpc.ts` go through
  `feature-guard` (per service family: readAloud, audio, files, translationModels; ads silent).
- WebView recovery: replace bare `setGeneration` with a guarded path: counter 2 / 120 s, `Recovering…` overlay until
  `ui-ready`, a flag "died while a book was open" (from `lifecycle` route) → boot to `#/library`.
- Native exceptions thrown on native threads (like the ads bug) cannot be caught in JS: each native call site
  that can throw asynchronously must be ordered / guarded at the call site (documented in contracts).

## R6 Log
- Decision: JSON lines `{ t, layer, code, place, host }`, max 200 (rewrite file when > 250). Paths and messages are
  never stored; `code` = error `name` + short hash of the stack's first app frame.
