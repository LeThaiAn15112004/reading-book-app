# Network spikes (spec 021)

Standalone checks for working without a network connection. They are not part of the app build; run them from the
repository root with `npm run spike:network:<name>`. Both exit 1 on any failed scenario. Timings use shortened limits
passed through options and injected clocks, plus one real-time run with the default 15 s limit.

| Script | Scenarios |
|---|---|
| `run-network-main.mjs` (`spike:network:main`) | Guarded fetch against a local `127.0.0.1` server: no headers → `no-response` at 15 s; headers then silence → `connection-lost`; socket destroyed mid-body → `connection-lost`; closed port → `unreachable`; a 404 passes through; a caller abort → `cancelled`. Reachability check verdicts (all fail → false, any HTTP response → true). The connectivity monitor with a fake `net.isOnline` / check / clock (2 s steadiness, 30 s re-checks, OS offline → no check). The URL fetcher: dead connection → `offline` and the app flips offline; reachable → `server_unreachable`; HTML page → `not_direct_file`; 404 → `http_status` with a translated message. Speech-model download cut mid-way → `NETWORK_UNAVAILABLE`, no `.partial-*` and no model folder; translation partial-model cleanup; startup sweep (`rb-import-*` older than 1 h, `.partial-*`, `models/**/*.tmp.*`); `importQueue:save` validation. |
| `run-network-queue.mjs` (`spike:network:queue`) | The real `importQueueStore` with a fake host and fake connectivity: offline, a local pick runs past a waiting URL job; online → the URL job starts on the next pump; three started `offline` results → `connection_dropped`, Try again resets the attempts; unstarted attempts never fail a job; quit suspend puts the running network job back to waiting and saves the snapshot; restore keeps the order; a restored cloud job of an unlinked provider → `cloud_account_unlinked`; one notice per shown change only when network jobs exist. |
