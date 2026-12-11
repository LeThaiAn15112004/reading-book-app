# Contract — error reporting

- Renderer → Main: `app:reportError` (`AppChannels.reportError`), payload `CaughtErrorDto` (data-model), fire-and-forget,
  Main validates (sizes, enum) and appends to the log. Phone: `app.reportError` host service, same DTO.
- Main → renderer: `app:recovered` after an automatic reload, so the renderer shows the "recovered" toast.
- Renderer → Main: `app:relaunch` — Main flushes the session (`requestSessionFlush`) then `app.relaunch()` + `app.exit(0)`
  through the `isQuitting` path. Phone: `app.restart` host service → remounts the WebView with a fresh boot (a user
  action, not a crash: does not touch the recovery counter).
- Phone: errors while in background are queued in `errorReporter` and flushed (one toast max) on `readmate:foreground`.
- No other process, file or host receives errors. No network.
- Native call ordering rule: a native SDK call that throws on its own thread (ads `setAppMuted` before `initialize`) is
  out of JS reach; such calls MUST be ordered / feature-guarded at the call site. Audited files: `host/ads-service.ts`,
  `host/read-aloud-service.ts`, `host/audio-service.ts`, `host/local-server.ts`.
