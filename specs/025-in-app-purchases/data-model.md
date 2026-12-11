# Data model: 025 — In-app purchases

No SQLite table, no migration. All shapes are plain JSON; core types live in `source/core/src/premium/`.

## Product (`config/premium-products.ts`, static) + ProductOffer (from the store, runtime)

| Field | Type | Notes |
|---|---|---|
| `plan` | `'monthly' \| 'yearly'` | the only two plans (FR-013) |
| `store` | `'play' \| 'microsoft' \| 'apple'` | |
| `storeProductId` | string | Play: `readmate_premium` + base plan id; Microsoft: add-on Store ID; Apple: `readmate.premium.monthly/yearly` |
| `price` (offer) | `{ formatted: string; micros: number; currency: string }` | from the store, never hard-coded in UI |
| `period` (offer) | `'P1M' \| 'P1Y'` | |

Validation: offers whose plan/period do not match the static table are dropped (never shown).

## StoreEvidence (host → core, per check)

| Field | Type | Notes |
|---|---|---|
| `kind` | `'owned' \| 'pending' \| 'none' \| 'unavailable' \| 'error'` | `unavailable` = no store on this build/device (FR-009) |
| `store` | as above | |
| `plan` | plan or null | |
| `inGrace` | boolean | store reports billing retry / grace |
| `expiresAt` | ISO or null | when the store gives it (Microsoft, Apple); Play: null |
| `acknowledged` | boolean | must be `true` before `owned` is reported (R8) |

Never contains purchase tokens, receipts or order ids (they stay in Main / host).

## EntitlementRecord (persisted: Desktop `{userData}/premium-entitlement.json`, phone host `premium-entitlement.json`)

| Field | Type | Notes |
|---|---|---|
| `version` | `1` | |
| `state` | `'free' \| 'pending' \| 'premium' \| 'grace'` | last derived |
| `store`, `plan` | | of the owning purchase |
| `lastVerifiedAt` | ISO | last store answer |
| `offlineValidUntil` | ISO | `lastVerifiedAt + 30 d`; only a store answer extends it |
| `maxSeenAt` | ISO | clock-rollback guard (R6) |
| `proof` | opaque (host only) | Play `originalJson` + `signature`; re-verified on load; absent on Desktop (store keeps its own license) |

Not part of Reset App Settings (FR-010). Deleted entirely never by the app except on `none` from the store.

## EntitlementState (core output → renderer / Main / host)

`{ state, reason, store?, plan?, renewsOrExpiresAt?, offline: boolean }`

`reason` ∈ `purchased | restored | pending | grace | expired | refunded | offline_expired | unavailable |
feature_off`.

### Transitions

```
free ──buy/restore owned──▶ premium ──store none──▶ free (reason expired|refunded)
free ──buy pending──▶ pending ──store owned──▶ premium
                              └─store none──▶ free
premium ──store inGrace──▶ grace ──store owned──▶ premium
                                 └─store none──▶ free
premium|grace ──no store answer past offlineValidUntil──▶ free (offline_expired) ──store owned──▶ premium
any ──flag off / no store──▶ free (feature_off | unavailable), nothing gated when feature_off
```

## PremiumFeature (catalogue, FR-012)

`'noAds' | 'translation' | 'transcription' | 'pdfAdvancedTools' | 'readAloudExtras' | 'miniPlayer' |
'readingStats'` → minimum state `premium | grace`. `featureAllowed(f, s)`: true when the flag is off, or `s` is
`premium`/`grace`.

## PromptRecord (renderer storage `readmate.premiumPrompt.v1`)

`{ lastAfterInterstitialPromptAt: ISO | null }` — only for the 7-day cooldown (FR-016d). Not an app setting.
