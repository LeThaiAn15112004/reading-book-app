# Contract: Premium UI

Mockup approved 2026-12-10 (conversation). Strings in `catalogue/{en,vi}/premium.ts`; Vietnamese per glossary.

## Entry points (FR-016) — only these open `PremiumScreen`

| Entry | Host | Placement |
|---|---|---|
| More card "Readmate Premium" | phone | first item of `/settings` list; route `/settings/premium` (spec 014 page) |
| Settings section "Premium" | Desktop | first sidebar section; app menu "Upgrade to Premium…" |
| `PremiumGateSheet` → "See Premium" | both | from any gated control (bottom sheet phone, small dialog Desktop; `useDialogFocus`, `useBackClose`) |
| "Remove ads" link | phone | next to (outside) `PhoneAdSlot`, only while a banner slot is reserved |
| after-interstitial line | phone | once per 7 days (core `prompt-placement`) |

Never on launch / resume / opening / reading / listening / before the 023 threshold (FR-017). Flag off or adapter
`unavailable` on Desktop non-store builds → Settings section shows only the explanation (FR-009); phone hides the card.

## PremiumScreen

Hero (icon, title, lead) → status card when subscribed (`data-state="premium|grace|pending"`, renewal date, "Manage
subscription") → benefits from `PREMIUM_FEATURES` → plan radiogroup (Yearly preselected, saving badge computed from
the two offers; hidden when subscribed) → CTA "Subscribe yearly/monthly" → legal block (auto-renew, Restore, Terms,
Privacy). Pending: CTA disabled with "Purchase pending". Prices only from offers; offers missing → "Prices unavailable,
try again" + Retry.

## PremiumGateSheet

Feature icon + "X is a Premium feature" + one-line value + compact plans + "See Premium" + "Not now". Closing returns
focus to the control that opened it.

## CSS hooks (`styles/premium.css`, `--lib-*` tokens only)

`.premium`, `.premium-hero`, `.premium-benefits`, `.premium-plans`, `.premium-plan[aria-checked]`,
`.premium-plan__badge`, `.premium-cta`, `.premium-legal`, `.premium-status[data-state]`, phone `.premium-footer`
(sticky, safe-area) and `.phone-settings .premium-card`. Added to `spike:theme:contrast`.

## Gated controls

Stay visible and enabled for free users (no dead controls, FR-012b); activating one opens the sheet. Existing premium
content stays readable, movable, deletable and exportable after Premium ends (FR-008).
