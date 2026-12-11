# Contract: store products

| Store | Product | Plans | Price (base) |
|---|---|---|---|
| Google Play | subscription `readmate.android.premium` | base plans `monthly` (P1M, auto-renew), `yearly` (P1Y, auto-renew) | US$2.99 / US$19.99 |
| Microsoft Store | two subscription add-ons, product ids `readmate_windows_premium_monthly` / `readmate_windows_premium_yearly` (Store IDs in `config/premium-products.ts`) | 1 month / 1 year | same |
| Mac App Store | subscription group `ReadMate Premium` (shared by iOS and macOS, universal purchase): `readmate.apple.monthly.ios`, `readmate.apple.yearly.ios` (`readmate.apple.premium.*` are burnt: created by mistake as in-app purchases) (same group → upgrade/downgrade by Apple rules) | | same |

- Local prices: each console's automatic equivalents; per-country overrides allowed (e.g. VN).
- No free trial in v1 (can be added as a store offer without app change; UI shows it only if the offer reports one).
- Grace period: enabled in Play (7 days) and App Store (16 days); Microsoft per its defaults.
- Ids are placeholders (`"xxx"`) until the consoles exist; a placeholder id ⇒ adapter `unavailable` (like spec 023).
