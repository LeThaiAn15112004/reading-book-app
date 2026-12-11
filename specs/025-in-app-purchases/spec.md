# Feature Specification: In-App Purchases (Readmate Premium)

**Feature Branch**: `025-in-app-purchases`

**Created**: 2026-12-10

**Status**: Draft

**Input**: User description: "In-app purchases (IAP) for Readmate on both Desktop (Windows Store / macOS App Store / direct download) and Mobile (Android Google Play, later iOS App Store): a premium entitlement (remove ads, unlock premium features) bought once or by subscription, restore purchases, entitlement shared through core rules so both hosts gate features the same way, offline-first verification, integrates with spec 023 ads (entitlement `free` → premium hides ads)."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Buy Premium on the phone and lose the ads (Priority: P1)

A reader using the free Android app opens More → Premium, sees what Premium includes and its price in their local currency, buys it through the store's own payment sheet, and from that moment sees no banner and no interstitial ad anywhere in the app.

**Why this priority**: The phone is the only place ads exist today (spec 023); removing them for a fee is the first and simplest revenue path and the smallest slice that proves the whole purchase chain.

**Independent Test**: On a test device with a store test account, buy Premium; ads disappear without restarting, and stay gone after a restart with the network off.

**Acceptance Scenarios**:

1. **Given** a free user on the Library hub with a banner showing, **When** the purchase completes, **Then** the banner is removed within 2 seconds and no interstitial is ever offered afterwards.
2. **Given** the Premium screen, **When** the user compares plans, **Then** both Monthly and Yearly are shown with the store's localized price and the yearly saving.
3. **Given** the user cancels the store payment sheet, **When** they return to the app, **Then** nothing changes, no error is shown, and they remain free.
4. **Given** the payment is pending (e.g. cash / delayed payment method), **When** the user returns, **Then** the app shows "Purchase pending" and grants Premium only once the store confirms it.
5. **Given** a subscribed user, **When** they open the app offline for up to 30 days, **Then** Premium stays active.

---

### User Story 2 - Restore Premium on a new device or reinstall (Priority: P1)

A reader who already bought Premium reinstalls the app or signs into a new device with the same store account, taps "Restore purchases", and gets Premium back without paying again.

**Why this priority**: Stores require restore; without it a paid user loses what they paid for.

**Independent Test**: Buy on device A, wipe app data, tap Restore → Premium active.

**Acceptance Scenarios**:

1. **Given** a store account owning Premium, **When** the app starts for the first time, **Then** ownership is detected automatically without the user tapping anything.
2. **Given** a store account that owns nothing, **When** the user taps Restore, **Then** the app says no purchase was found for this account and stays free.

---

### User Story 3 - Premium on the computer (Priority: P2)

A reader using the Desktop app (installed from the Microsoft Store or the Mac App Store) opens Settings → Premium and buys or restores Premium through that store. Premium features gated by the entitlement unlock the same way as on the phone.

**Why this priority**: The desktop has no ads, so value there comes from premium features; it needs the same rules but is not needed for the first release on the phone.

**Independent Test**: In the store's sandbox/test mode, buy on the packaged Desktop app; a gated feature becomes available; restart offline keeps it.

**Acceptance Scenarios**:

1. **Given** a Desktop build installed outside any store (direct download / dev build), **When** the user opens Premium, **Then** the screen explains that purchases are only available in the store version and offers no buy button.
2. **Given** Premium bought on the Desktop store, **When** a gated feature is opened, **Then** it works without any further prompt.

---

### User Story 4 - Subscription lifecycle (Priority: P2)

Premium is a monthly or yearly subscription; the user can see its renewal date, manage / cancel it (the app opens the store's own subscription page), and when it lapses the app returns to free cleanly — no data is lost, only gated features and the ad-free state end.

**Why this priority**: Premium is only sold as a subscription, so renewal, grace and expiry must work from the first release.

**Independent Test**: With a short test subscription, let it expire → app returns to free after the grace period; user data (books, notes, settings) untouched.

**Acceptance Scenarios**:

1. **Given** a subscription in the store's billing grace period, **When** the app runs, **Then** Premium stays active and a non-blocking notice asks the user to fix their payment.
2. **Given** an expired subscription, **When** the user opens content created with a premium feature, **Then** they can still read and export it; they only cannot create new premium-only content.

---

### User Story 5 - Find Premium where it makes sense, never while reading (Priority: P2)

A reader finds Premium from one obvious place (top of More on the phone, top of Settings on the computer), and is offered it at the moment a gated feature is wanted, but is never interrupted by a purchase screen while opening the app, reading or listening.

**Why this priority**: Placement decides whether Premium sells without hurting the reading experience or reviews.

**Independent Test**: Walk every entry point and every forbidden moment on both hosts; the Premium screen opens only from the listed entry points.

**Acceptance Scenarios**:

1. **Given** a free user on the phone, **When** they open More, **Then** a "Readmate Premium" card is the first item and opens the Premium screen; Back returns to the list.
2. **Given** a free user on the computer, **When** they open Settings, **Then** "Premium" is the first section; the app menu also has "Upgrade to Premium…".
3. **Given** a free user, **When** they tap a gated feature, **Then** a short sheet explains it is Premium, shows both plans and "See Premium"; closing it returns to exactly where they were.
4. **Given** a subscribed user, **When** they open the More card / Settings section, **Then** it shows the plan, renewal date and "Manage subscription" instead of buy buttons.
5. **Given** any user, **When** the app launches, a book opens, or reading / listening is in progress, **Then** no Premium screen or prompt appears by itself.

---

### Edge Cases

- Refund or chargeback: Premium is removed at the next successful check; user data is never deleted.
- Purchase completes while the app is closed or killed mid-purchase: the next start finishes (acknowledges) the purchase and grants Premium; no purchase is ever left unacknowledged long enough for the store to auto-refund it.
- Device clock moved forward/back: offline grace is measured so that clock changes cannot extend Premium indefinitely nor revoke it early by more than one day.
- Two devices with the same store account: both get Premium; Android and Desktop do NOT share a purchase (different stores) unless cross-platform accounts are added later.
- Store unavailable (no Play Services, region without billing, Expo Go, dev build): Premium screen shows "Purchases are not available on this device", app works fully as free.
- Family sharing / promo codes / store-issued free trials: treated as ordinary ownership if the store reports it as owned.
- User is a child account or purchases blocked by parental controls: store's own refusal is shown, app stays free.
- A cached Premium record is tampered with locally: it is ignored and the store is asked again when online.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The app MUST define one entitlement, `premium`, with the states `free`, `premium`, `pending`, `grace` (subscription billing problem, still premium), decided by ONE set of shared rules used identically by Desktop and the phone.
- **FR-002**: Every gated feature (including the phone ads of spec 023) MUST ask the shared entitlement rules, never a store directly; the spec 023 entitlement `free` MUST become `premium` and hide all banners and interstitials using spec 023's hide-first behaviour.
- **FR-003**: Users MUST be able to see Premium's benefits and the store-provided localized price before buying, from More (phone) and Settings (Desktop), in English and Vietnamese.
- **FR-004**: Payment MUST happen only in the platform store's own payment UI; the app MUST never collect, see or store payment details.
- **FR-005**: The app MUST grant Premium only after the store confirms the purchase, and MUST acknowledge/finish every confirmed purchase promptly (and again on next start if interrupted).
- **FR-006**: Users MUST be able to restore purchases; ownership MUST also be re-checked automatically at start and when the app returns online.
- **FR-007**: The last verified entitlement MUST be kept locally so Premium works offline for at least 30 days since the last successful check; after that it MUST fall back to free until the next check, with a clear message.
- **FR-008**: Losing Premium (expiry, refund, offline limit) MUST never delete or hide user data; content made with premium features stays readable and exportable.
- **FR-009**: On builds/devices without a supported store, purchase UI MUST be replaced by an explanation, and the rest of the app MUST behave exactly as free.
- **FR-010**: The entitlement record MUST NOT be part of "Reset App Settings" and MUST NOT contain anything about the user's books or reading.
- **FR-011**: Purchases MUST be gated by a feature switch, off by default in every commit until the release gate passes (same pattern as spec 023 ads).
- **FR-012**: Premium is ONE tier (no Basic/Pro levels). It MUST remove all ads (spec 023) and unlock every feature in ONE shared catalogue of premium-gated features; adding/removing an entry MUST NOT need a new product in any store. The v1 catalogue (decided 2026-12-10):
  - **On-device translation** (spec 011 / 020-7).
  - **Audiobook transcription** (spec 004).
  - **Advanced PDF tools**: Typewriter, shapes, freehand drawing, file attachments (create / move / delete). Opening / saving existing attachments stays free.
  - **Read Aloud extras**: sleep timer, speeds outside 0.75×–1.5×, per-book voice / language memory, continuous reading across chapters.
  - **Desktop floating mini player** and its listening options (spec 018).
  - **Reading statistics and reading reminders** (word count, detailed stats, reminders).
- **FR-012a**: These MUST always stay free and MUST NOT be limited by count: import / open / read every format; highlight, underline, strikethrough, notes, bookmarks, reading position; search; library and collections; annotation import / export and data removal; basic Read Aloud (play / pause / stop, sentence highlight, system voice, 0.75×–1.5×, background playback with notification controls); themes, fonts and display settings.
- **FR-012b**: A gated feature used by a free user MUST show a short explanation of Premium with a way to subscribe, never a dead control or an error.
- **FR-013**: Premium MUST be sold as an auto-renewing subscription with exactly two plans for the same single tier: monthly and yearly. Both plans MUST be offered on every supported store, MUST unlock exactly the same things, and MUST use the same price in every store (the nearest store price tier per currency). The yearly plan MUST be shown with its saving versus 12 monthly payments. Switching between monthly and yearly is done through the store's own upgrade/downgrade rules. No one-time lifetime purchase in v1.
- **FR-014**: For Desktop, purchases MUST be supported in the Microsoft Store build (spec 010 MSIX) and the Mac App Store build, each through its own store. Direct-download and development builds offer no purchase (FR-009). Purchases do not transfer between the two desktop stores.
- **FR-015**: Subscription users MUST be able to open the store's own manage/cancel page from the app and see the renewal or expiry date.

- **FR-016**: The Premium screen MUST be ONE shared screen on both hosts, reached only from: (a) the first item of More on the phone / the first Settings section and an app-menu entry on the computer; (b) the sheet shown when a free user taps a gated feature (FR-012b); (c) a small "Remove ads" link next to (never inside) the phone banner slot; (d) at most once per 7 days, a line after an interstitial ad closes.
- **FR-017**: The app MUST NOT show the Premium screen or any purchase prompt by itself on launch, on return from background, during the first use period of spec 023 (before its usage threshold), while a book is opening, or while reading or listening; it MUST NOT appear on builds without a supported store except as the FR-009 explanation.
- **FR-018**: The Premium screen MUST show: the benefit list (from the FR-012 catalogue), the Yearly plan preselected with its saving and the Monthly plan, the subscribe button, the auto-renew / cancel-in-store notice, "Restore purchases", and links to Terms and Privacy Policy.

### Key Entities

- **Product**: a store-sold item (id per store, kind one-time or subscription, localized price/title from the store).
- **Purchase**: a store transaction (product, store, state purchased/pending/refunded, acknowledged flag, purchase/expiry time, store token kept only for verification).
- **Entitlement**: the derived state `free | premium | pending | grace`, source store, last verified time, offline-valid-until.
- **Gated feature**: a named capability with the minimum entitlement it needs.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A user can go from opening the Premium screen to Premium active in under 60 seconds (excluding the store's own payment steps).
- **SC-002**: 100% of confirmed test purchases are acknowledged; zero automatic store refunds caused by the app across the release test matrix.
- **SC-003**: After purchase, no ad request is made and no ad is drawn (verified on the spec 023 device matrix).
- **SC-004**: Restore succeeds on a reinstalled device on the first attempt in 100% of test runs with an owning account.
- **SC-005**: Premium remains active offline for 30 days in a simulated-clock test and ends no more than 1 day after the limit.
- **SC-006**: Losing Premium leaves 100% of user data (books, notes, collections, settings) intact.
- **SC-007**: Desktop and phone give the same entitlement answer for every gated feature for the same entitlement state (shared rules test).

## Assumptions

- Billing on Android uses Google Play; iOS is out of scope until the iOS app ships, but the rules are store-agnostic so it can be added.
- No Readmate user account / server exists; ownership is the store account's. Server-side receipt validation is out of scope for v1; verification relies on the store's signed purchase data checked on the device.
- A Mac App Store build of Desktop does not exist yet; this feature depends on producing one (sandboxed, signed) — that packaging work is a prerequisite, not part of this spec.
- Purchases do not transfer between Android and Desktop (different stores) in v1.
- Pricing model decided 2026-12-10: one tier, sold as a monthly or yearly subscription at one unified price across stores (replaces the earlier one-time purchase decision); base prices decided 2026-12-10: US$2.99 / month and US$19.99 / year (~44% saving), with each store's automatic local-currency equivalents (adjustable per country in the store consoles); multiple tiers are reconsidered only if a feature with ongoing server cost (hosted sync, server AI) is added.
- Prices, taxes, refunds and currency are handled entirely by the stores.
- Spec 023 (ads) and spec 010 (MSIX Store packaging) exist and are reused.
- The UI follows spec 012 i18n rules and Vietnamese glossary.
