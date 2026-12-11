# Quickstart — validating 024

Prereq: `npm install`. Checks: `npm run sdk:test -- errors`, `npm run mobile:test`, `npm run typecheck`, `npm run lint`,
`npm run spike:errors:main`.

Manual (dev switch, see contracts/fault-switch.md), each in EN then VI:
1. `VITE_READMATE_FAULTS=1 npm run dev` → open a book → `__readmateFault('l1:panel')` → Notes shows inline box, book
   readable; Try again twice → advice changes (SC-001/002).
2. `l1:screen` on Library and on Reader → error page, one click to a working screen (SC-003).
3. `l2:action` ×20 in 10 s → one toast (SC-005).
4. `READMATE_FAULTS=1` → `l3:main-burst` → book position kept after Restart (SC-004); `l3:renderer-crash` twice →
   reload, then dialog; `l3:hang` → Wait / Reload after 10 s.
5. Phone `npm run android` with `EXPO_PUBLIC_READMATE_FAULTS=1`: `l4:feature` ×3 → feature off with reason;
   `l4:webview-kill` ×3 → Recovering… twice, then start-up error page; release build → no red box.
6. Network monitor open during all runs → no request from error handling (SC-006).
