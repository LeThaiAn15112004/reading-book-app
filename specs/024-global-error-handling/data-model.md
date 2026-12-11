# Data model — 024 (in memory + local log; no SQLite)

## CaughtError
| Field | Type | Rule |
|---|---|---|
| layer | 'L1' \| 'L2' \| 'L3' \| 'L4' | required |
| place | string id (route / panel / service), e.g. `reader.sidebar.notes` | no user data |
| code | string ≤ 24 chars, `[A-Za-z0-9_-]` | sanitised; never the raw message |
| userStarted | boolean | L2 notice only when true |
| at | epoch ms | |
| fatal | boolean | L3 only |

## ErrorAdvice (derived, `error-advice.ts`)
`{ titleKey, bodyKey, actions: ('retry'|'back'|'library'|'reopenBook'|'restart')[] }`
- on `/library`: never `library` (offers `retry`, `restart`)
- `retryCount >= 2`: `retry` removed from first place, `library`/`restart` primary (FR-005)

## Counters
- NoticeDedupe: key `layer+place+code`, window 10 000 ms
- CrashLoop: Main 5 / 60 000 ms; Desktop renderer 2 / 120 000 ms; phone WebView 3rd within 120 000 ms → stop
- FeatureFailures: per family, 3 consecutive → `off` until restart; a success resets

## ErrorLog
Ring of max 200 `CaughtError` JSON lines; oldest dropped.
