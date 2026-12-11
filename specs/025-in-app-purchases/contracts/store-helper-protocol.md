# Contract: Main ↔ store helper (Desktop)

- Binary: `{resources}/store-helper/win32-x64/readmate-store-helper.exe` (MSIX) or
  `Contents/Helpers/ReadmateStoreHelper` (Mac App Store). SHA-256 in `store-helper-artifacts.json`; Main re-hashes
  before the first spawn; mismatch → `HELPER_INVALID`, purchases unavailable, app otherwise normal.
- Spawned with an argv array, no shell; one process for the app's life, restarted at most 3 times per hour; every
  request has a 60 s watchdog (purchase UI: 10 min).
- JSON lines on stdin/stdout, UTF-8, one object per line; stderr is logged, never parsed.

Request `{ id, op, args }`, response `{ id, ok, result | error: { code, message } }`, events `{ event, data }`.

| op | args | result |
|---|---|---|
| `hello` | `{}` | `{ helperVersion, store: 'microsoft' \| 'apple', available: boolean }` |
| `offers` | `{ productIds: string[] }` | `[{ productId, formattedPrice, priceMicros, currency, period }]` |
| `entitlements` | `{ productIds }` | `[{ productId, active, inGrace, expiresAt }]` (offline-capable) |
| `purchase` | `{ productId, window: string }` (HWND as decimal / NSWindow number) | `{ status: 'purchased' \| 'pending' \| 'cancelled' \| 'already_owned' \| 'not_allowed' }` |
| `restore` | `{ productIds }` | same as `entitlements` |
| `manage` | `{}` | `{ opened: boolean }` |

Event `entitlementsChanged` (Apple `Transaction.updates`; Microsoft `OfflineLicensesChanged`) → Main re-derives.
No token, receipt or account id is ever printed by the helper.
