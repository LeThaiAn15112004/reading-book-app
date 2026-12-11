# Contract — development fault switch (FR-020)

`VITE_READMATE_FAULTS=1` (renderer) / `READMATE_FAULTS=1` (Main) / `EXPO_PUBLIC_READMATE_FAULTS=1` (phone host).
Absent → the code is removed by the bundler (`check:build-split`-style grep in `check:desktop-package`).
Faults: `l1:panel`, `l1:screen`, `l2:action`, `l2:background`, `l3:main`, `l3:main-burst`, `l3:renderer-crash`,
`l3:hang`, `l4:feature`, `l4:webview-kill`, `startup`. Triggered from `window.__readmateFault(name)` (dev only) and
Main `READMATE_FAULT_AT_START=<name>`.
