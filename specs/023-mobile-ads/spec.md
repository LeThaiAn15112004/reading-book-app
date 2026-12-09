# Feature Specification: 023 — Ads on the phone app (banner + interstitial, Android and iOS)

**Feature Branch**: `023-mobile-ads` (work stays on `anle-dev`)

**Created**: 2026-12-03

**Status**: Implemented — closed 2026-12-09 (accepted by the user after running it on an Android phone)

**Input**: User description: "Mobile ads on the phone app (Android and iOS): banner ads and interstitial ads through
Google AdMob, drawn by the native host, never inside the WebView. Banner in the reserved 320 × 50 slot above the phone tab
bar; never in the Reader, while a book opens, in the audiobook player or over the Now playing bar; space reserved so the
layout never jumps. Interstitial only at natural breaks, never at launch / while opening, reading or listening, with a
frequency cap and none in the first sessions. Free tier shows ads only after a usage threshold; the tier may be a stub.
Consent (GDPR) before any ad request, iOS tracking prompt, privacy policy / store privacy forms updated; non-personalised
ads when consent is refused. App and ad unit ids from configuration, Android and iOS separate, test ids in development;
the iOS key comes later and iOS is tested later on a Mac, so iOS must build from configuration without blocking Android.
No ads on Desktop. A failed or missing ad shows nothing and never blocks the UI; offline means no ads."

## Scope

This spec turns the empty, development-only banner slot of spec 013 (FR-022 / FR-023) into a real ad placement and adds
one full-screen ad format, on the phone app only. It **supersedes spec 013 FR-023** ("the app MUST NOT show advertising,
load an ad provider, or ask for ad-related consent") for builds where ads are switched on (FR-001); FR-022 (the slot's
place) stays.

| Format | Where it may appear | Where it never appears |
|---|---|---|
| Banner (320 × 50 dp) | The reserved slot above the tab bar on the Library hub, the collections list and a collection's page | Reader (every format), the book-opening screen, the audiobook player, More / Settings, any dialog or sheet, Desktop |
| Interstitial (full screen) | Right after the reader leaves a book or the audiobook player back to a top-level screen (FR-012) | App launch / return from background, while a book opens, while reading or listening, while an audiobook plays anywhere, Desktop |

Out of scope: paid tiers and purchases ("Remove ads", Premium, Special) — only a stub entitlement that is always "Free"
(FR-019); rewarded ads, app-open ads, native ads inside lists; ads on Desktop (FR-002); any ad drawn by the shared
interface itself (FR-003).

## Clarifications

### Session 2026-12-03

- Q: Where is the banner placed — on which screens and where on the screen? → A: Fixed directly above the tab bar (not
  scrolling with content) on the Library hub and the Collections screen only; with an audiobook session the Now playing
  bar stays next to the tab bar and the banner sits above it, 8 dp apart; no banner on More, in the Reader, on the
  book-opening screen (even a long open) or in the player (FR-006, FR-009).
- Q: How long after installing does a new reader start seeing ads? → A: Once the app has been used on 3 different local
  calendar days AND 3 days have passed since its first launch on the device (FR-017).

### Session 2026-12-04

- Q: How wide is the banner on phones wider than 320 dp? → A: Always the standard 320 × 50 dp banner (dp, not px),
  centred; the slot spans the full width at 50 dp high with the theme's slot background on both sides — the ad is never
  stretched, scaled or replaced by an adaptive size; narrower than 320 dp → no banner, slot keeps its height (FR-006,
  FR-007).
- Q: Is the banner shown while the Library is in select mode (long press)? → A: No — the bulk actions take the slot's
  place for the whole select mode and the banner comes back when it ends; an ad never sits next to the bulk actions
  (FR-008).
- Q: On the Collections tab, which pages show the banner? → A: Both the collections list and a single collection's page
  (its books); the full-screen "Add books" picker never shows one (FR-006, FR-008).
- Q: Is the banner shown anywhere on the More (Settings) tab? → A: No — neither the section list nor any section page:
  section pages put destructive buttons (Reset App Settings, Clear data) and sliders right above the slot, "Privacy & ad
  choices" lives there, the slide-in page transitions would make the banner flicker, and More gets few, short visits
  (FR-006).
- Q: How long must the reader stay in a book (or the audiobook player) before leaving it counts as a natural break for an
  interstitial? → A: At least 5 minutes of foreground time (screen on, app in front) in that book; counting screen
  changes ("1 ad every N navigations") is rejected — it fires while the reader is tapping around, not at a break; the
  20-minute / 4-per-day cap stays (FR-012, FR-014).
- Q: May interstitials be video, or only static image / text? → A: Both; video starts muted; how soon a video can be
  closed is decided by the ad network, so the spec promises no duration (FR-015).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A banner in the Library without disturbing reading (Priority: P1)

A reader who has used the app for a few days opens the phone Library. Below the books, just above the tab bar, a small
banner ad appears in a space that was already there; nothing on the screen moves when the ad arrives or when it fails.
Opening a book, the ad is gone — the Reader, the opening screen and the audiobook player never show one. Going back to the
Library, the banner is there again.

**Why this priority**: The banner is the main, least intrusive source of revenue and the slot already exists; it can ship
alone and proves the whole chain (consent, configuration, host drawing, hiding rules).

**Independent Test**: On an Android development build with test ids and the usage threshold passed, open the Library →
a test banner shows in the slot; open a book, the opening screen, the audiobook player, More, a sheet → no banner; turn on
airplane mode → the slot shows nothing and the screen does not jump.

**Acceptance Scenarios**:

1. **Given** the threshold has passed and consent is settled, **When** the reader opens the Library hub, **Then** a banner
   is shown, 320 × 50 dp and centred, inside the reserved 50 dp slot above the tab bar and the books list above it neither
   moves nor is covered.
2. **Given** a banner is showing, **When** the reader opens a book (any format), **Then** the banner disappears before the
   opening screen is visible and does not return until a screen of FR-006 is shown again.
3. **Given** a banner is showing, **When** a sheet, dialog, menu or the keyboard opens over the Library, **Then** the
   banner is hidden (or covered by the layer, never drawn on top of it) and comes back when the layer closes.
4. **Given** a banner is showing, **When** the reader long-presses a book to enter select mode, **Then** the banner is
   hidden and the bulk actions take its place; **When** select mode ends, **Then** the banner is shown again.
5. **Given** no network or the ad cannot be loaded, **When** the Library is shown, **Then** the slot shows nothing (no
   placeholder, no error, no retry spinner) and the layout is the same as with an ad.
6. **Given** an audiobook session exists, **When** the Library shows both the Now playing bar and the banner, **Then** they
   never overlap and both keep their full tap areas.

---

### User Story 2 - Consent and tracking choices are asked before any ad (Priority: P1)

A reader in a region where consent is required (EEA, UK, Switzerland) reaches the point where ads would start. Before any
ad is requested, the app shows the consent form; whatever the reader chooses, they continue to the Library. On iPhone, the
system "Allow tracking" prompt is shown after consent. A reader who refuses still uses every feature; they see only
non-personalised ads. The choice can be changed later from More.

**Why this priority**: Showing ads without a valid consent is a legal and store-policy blocker; it must ship with (or
before) the first ad.

**Independent Test**: With the consent debug geography set to EEA, launch a fresh install past the threshold → the consent
form appears on the Library before any ad request; refuse → only non-personalised ads are requested; More → "Privacy &
ad choices" reopens the form.

**Acceptance Scenarios**:

1. **Given** consent is required and not yet given, **When** ads would start, **Then** no ad is requested until the reader
   has answered the consent form.
2. **Given** the reader refuses personalised ads, **When** ads load, **Then** only non-personalised ads are requested and
   nothing else in the app changes.
3. **Given** an iPhone and consent settled, **When** ads start for the first time, **Then** the system tracking prompt is
   shown once; a refusal means ads without the advertising identifier.
4. **Given** consent is required, **When** the reader opens More → "Privacy & ad choices", **Then** the consent form opens
   and a new choice applies to the next ad request.
5. **Given** consent is not required in the reader's region, **When** ads start, **Then** no consent form is shown.

---

### User Story 3 - A full-screen ad only at a natural break (Priority: P2)

A reader finishes a reading session and goes back from the book to the Library. Occasionally — never more often than the
cap — a full-screen ad shows at that moment; it can be closed and the reader lands on the Library they were going to,
with their position already saved. It never appears while they read, while a book opens, when the app starts or comes
back from the background, or while an audiobook plays.

**Why this priority**: Higher revenue per view but the most intrusive; it depends on US1 / US2 and can be added after the
banner ships.

**Independent Test**: With test ids, the threshold passed and the cap's clock shortened in a development build: read a
book for the minimum time, go back → a test interstitial shows; close it → Library; go back again at once → no
interstitial; start an audiobook and leave the player → no interstitial.

**Acceptance Scenarios**:

1. **Given** the reader spent at least the minimum time in a book and the cap allows it, **When** they leave the book to a
   top-level screen, **Then** an interstitial may be shown after the reading position is saved.
2. **Given** an interstitial was shown, **When** the reader closes it, **Then** they see the screen they were going to, in
   the same state, and nothing they did is lost.
3. **Given** an interstitial was shown less than the cap's interval ago, **When** the reader leaves another book, **Then**
   no interstitial is shown.
4. **Given** an audiobook is playing (in the player, the Now playing bar or in the background), **When** the reader leaves
   any screen, **Then** no interstitial is shown.
5. **Given** the next interstitial is not loaded yet, **When** a natural break happens, **Then** the reader is not kept
   waiting: the break is skipped and nothing is shown.

---

### User Story 4 - New readers see no ads for their first days (Priority: P2)

A person installs the app and starts reading. For the first days of use they see no ads at all and are asked for no ad
consent; ads (and the consent form when required) start only after the usage threshold.

**Why this priority**: Protects the first impression and retention (README: "banner ads after a usage time threshold");
cheap to build once US1 exists.

**Independent Test**: Fresh install → no banner, no consent form, no ad request for the threshold period (shortened in a
development build); after it → US2 then US1 happen.

**Acceptance Scenarios**:

1. **Given** a fresh install, **When** the reader uses the app during the threshold period, **Then** no ad is requested
   or shown and no consent form or tracking prompt appears.
2. **Given** the threshold has just passed, **When** the reader next opens the Library, **Then** consent (if required) is
   asked, then banners start.
3. **Given** the device clock is moved back, **When** the threshold is checked, **Then** it never restarts from zero and
   never makes ads start earlier than real usage allows.

---

### User Story 5 - The iOS build works before its ad key exists (Priority: P3)

The developer builds the iOS app before the iOS ad ids are available, and later tests on a Mac. The iOS app builds and
runs with no live ads; development builds show Google's test ads; adding the real iOS ids to the configuration later is
enough — no code change. Android release builds are never blocked by the missing iOS ids.

**Why this priority**: Needed so Android can ship first while iOS catches up; no reader-facing value on its own.

**Independent Test**: Build Android release with Android ids and iOS ids empty → succeeds with live Android ads; build iOS
with empty ids → app runs, no ad requested in release, test ads in development.

**Acceptance Scenarios**:

1. **Given** the iOS ids are missing, **When** an iOS release build is made, **Then** it builds and runs with ads off and
   no error is shown to the reader.
2. **Given** the iOS ids are added to the configuration, **When** iOS is rebuilt, **Then** live ads work with no source
   change.
3. **Given** any development build, **When** ads are requested, **Then** only Google's test ids are used, whatever ids
   the configuration holds.

### Edge Cases

- **Offline / slow network**: no ad request is made while the app knows it is offline (spec 021's connectivity state on
  the phone, or the operating system's signal); the slot stays empty with the same height; an ad that does not load within
  a short time is dropped silently; nothing retries in a tight loop.
- **Ad fails to load or the ad network refuses (no fill, invalid id, account limited)**: nothing is shown, the reader is not
  told, the next try waits (FR-016).
- **Consent form cannot be loaded** (offline, error): no ads are requested in a consent-required region until it succeeds
  at a later Library visit; the app is fully usable meanwhile.
- **Split screen, pop-up windows, very narrow screens** (less than 320 dp wide; the phone app is locked to portrait,
  `app.json` `orientation`, so a size change comes from split screen or display size, not rotation): the banner is not shown rather than clipped or
  scaled (both would alter the ad); the slot keeps its height. Wider screens and tablets keep the same
  320 × 50 dp banner centred (FR-006a).
- **Large system font / display size**: the slot's height does not depend on the font; the tab bar and content are never
  covered.
- **Reader taps Back on Android while an interstitial is open**: the interstitial closes as the platform allows and the
  reader ends where they were going; Back never leaves the app because of an ad.
- **App sent to the background while an interstitial shows**: on return the interstitial is gone or closable and no new one
  is shown (return from background never shows one).
- **The book-opening screen** never shows a banner, however long the open takes: it has no app content of its own (the
  ad network does not allow ads on screens without content, such as loading screens) and it disappears the moment the
  book is ready, which would move or remove the ad under the reader's finger (FR-006, FR-009).
- **The reader opens a book from a notification / reminder / deep link**: no interstitial before the book; the banner is
  never visible in front of the opening screen.
- **The reader removes the book they were reading, or the book fails to open**: no interstitial on that way back (a failed
  or abandoned open is not a natural break).
- **An ad wants to play sound** while an audiobook or Read Aloud plays: interstitials are not shown then (FR-013); video
  interstitials start muted at any time (FR-015a); banner ads never play sound.
- **A tap on an ad** opens the ad's destination outside the app (browser / store); coming back the reader is where they
  were.
- **Dark theme**: the slot's background and separation follow the app theme; the ad's own content is the ad network's.
- **Desktop window narrow enough to look like a phone**: still no ads (Desktop never has ads).

## Requirements *(mandatory)*

### Functional Requirements

**General**

- **FR-001**: Ads MUST be controlled by ONE switch in the app's configuration, off by default until this spec's release
  checks pass; when off, the phone app MUST behave exactly as spec 013 FR-023 (no ad provider started, no consent asked,
  empty zero-height slot in user builds).
- **FR-002**: The Desktop app MUST never show ads, ask for ad consent or contain the ad provider; a check MUST prove the
  Desktop package contains no ad code.
- **FR-003**: Ads MUST be drawn by the phone's native host, never by the shared interface (no ad web code, script or
  frame inside the app's web view); the shared interface only reserves the space and says where it is and whether an ad
  may be shown.
- **FR-004**: A failed, missing, slow or refused ad MUST never block, delay or change any other part of the app: the
  Library MUST show its books without waiting for ads, and every reading, import and listening function MUST work the
  same with ads off, offline, or refused.
- **FR-005**: No ad request MUST be made while the app is offline, before the usage threshold (FR-017), or before
  consent is settled where it is required (FR-020).

**Banner**

- **FR-006**: The banner MUST appear only in the reserved slot, fixed directly above the tab bar (it does not
  scroll with the content), on the Library hub, the collections list and a single collection's page (its books); when the Now playing bar is shown, that bar
  stays next to the tab bar and the slot sits directly above it. On every other screen (Reader of every format, the
  book-opening screen however long the open takes, audiobook player, More / Settings — its section list and every
  section page —, the full-screen
  "Add books" picker of a collection, import queue card when expanded) the banner MUST NOT be visible.
- **FR-006a**: The banner MUST be the ad network's standard 320 × 50 dp size (density-independent pixels, not physical
  pixels) on every phone, centred horizontally in a slot that spans the full available width (inside the safe areas) and
  is exactly 50 dp high; the space on either side MUST show the slot's theme background. The ad MUST never be stretched,
  scaled, clipped or swapped for an adaptive or larger size. Where the available width is less than 320 dp, no banner is
  requested and the slot stays empty at the same height.
- **FR-007**: While ads are on and allowed, the slot MUST keep its full height whether an ad is loaded, loading or failed,
  so that the content above it never moves; content MUST be padded so nothing scrolls under the slot or the tab bar.
- **FR-008**: The banner MUST never cover or be drawn above a sheet, dialog, menu, toast, the keyboard, the import queue
  card or the Now playing bar; when such a layer opens over its screen, the banner MUST be hidden until the layer closes.
  The same holds for the Library select mode: while it lasts, its bulk actions take the slot's place (spec 013) and the
  banner MUST be hidden; when select mode ends the banner comes back in the slot.
- **FR-009**: The slot MUST keep at least 8 dp of space from the tab bar, the Now playing bar and any other tap target,
  and the banner MUST never move under the reader's finger (no position change while visible).
- **FR-010**: The banner MUST follow the slot's position as the screen changes (orientation, safe areas, system bars) and
  MUST be removed at once when the reader leaves the screen — never visible over the next screen during a transition.
- **FR-011**: A banner MUST be refreshed no more often than the ad network's minimum and MUST stop refreshing while its
  screen is not visible or the app is in the background.

**Interstitial**

- **FR-012**: An interstitial MAY be shown only at a natural break: the reader leaves a book (any text format) or the
  audiobook player back to a top-level screen after at least 5 minutes of foreground time in it (screen on and the app in
  front; time with the screen off or the app in the background does not count), and only AFTER the reading or listening
  position has been saved. Interstitials MUST NOT be triggered by counting screen changes, taps or tab switches.
- **FR-013**: An interstitial MUST NOT be shown: at app launch or on return from the background; while a book opens or is
  open; while an audiobook plays anywhere or Read Aloud speaks; after a failed or abandoned open; when the way back was
  caused by removing the book; when a sheet, dialog or the keyboard is open.
- **FR-014**: Interstitials MUST be capped: at most one per 20 minutes of app use and at most 4 per calendar day (local
  time), and none before the wait of FR-018; these values and the minimum time of FR-012 MUST be configurable without
  code changes.
- **FR-015**: An interstitial MUST be shown only if it is already loaded at the natural break; the app MUST NOT wait for
  one. Closing it MUST land the reader on the screen they were going to, in the same state.

**Loading and failures**

- **FR-015a**: Interstitials MAY be static (image / text) or video. A video interstitial MUST start muted (the reader
  may unmute it in the ad); the app MUST NOT promise or enforce how soon an ad can be closed — that is the ad network's
  choice.
- **FR-016**: After a failed load, the next attempt for the same format MUST wait at least 60 s, doubling up to 30 minutes
  on repeated failures, and MUST be skipped while offline; a success resets the wait.

**Usage threshold and tiers**

- **FR-017**: Ads MUST start only after the usage threshold: the app has been used (brought to the foreground) on at
  least 3 different local calendar days AND at least 3 days have passed since its first launch on this device. The first-launch date MUST be stored once and a clock
  moved backwards MUST never restart or shorten the threshold.
- **FR-018**: Interstitials MUST additionally wait 7 days after banners first started on this device.
- **FR-019**: Which ads a reader sees MUST be decided by one entitlement value per device: `free` (banners + interstitials
  per this spec), `premium` (no banner on the Library hub or Collections, no interstitial after leaving a book) and
  `special` (no ads, no consent form). Here "Collections" means the collections list and a collection's page (FR-006).
  In this release the value MUST always be `free`; no purchase exists.

**Consent and privacy**

- **FR-020**: Before the first ad request on a device, and at every app start before further requests, the app MUST
  check whether consent is required for the reader's region; where it is, the consent form MUST be shown (on the Library
  hub, never over the Reader, the opening screen or the player) and its answer applied; refused personalisation MUST mean
  non-personalised ads only.
- **FR-021**: On iPhone the system tracking prompt MUST be shown at most once, after the consent step, with a short
  explanation text in the language iOS uses for the app (English or Vietnamese — iOS chooses it, so it cannot follow the
  in-app App Language setting of spec 012); a refusal MUST mean ads without the advertising identifier.
- **FR-022**: More MUST offer "Privacy & ad choices" while ads are on and consent is required in the reader's region,
  reopening the consent form; a changed choice MUST apply to the next ad request.
- **FR-023**: Ad requests MUST be limited to general-audience content (no mature content) and MUST NOT be marked as
  directed at children.
- **FR-024**: Before ads go live, the published privacy policy, the Google Play data safety form and the App Store
  privacy details MUST state that the ad provider collects device identifiers and usage data for ads; the app MUST send
  the ad provider nothing about the reader's books, notes, files or reading activity.

**Configuration and platforms**

- **FR-025**: The ad app id and the ad unit ids (banner, interstitial) MUST come from configuration, separately for
  Android and iOS; development builds MUST use only the ad network's official test ids.
- **FR-026**: A release build whose platform ids are missing MUST still build and run, with ads off on that platform and
  nothing shown to the reader; a missing iOS id MUST never block an Android build or release.
- **FR-027**: Everything the app itself writes about ads (the "Privacy & ad choices" entry, the tracking explanation, any
  "Ad" label) MUST be in English and Vietnamese like the rest of the interface (spec 012).

### Key Entities

- **Ad switch**: configuration flag, ads on / off for the phone app (FR-001).
- **Ad configuration**: per platform — app id, banner unit id, interstitial unit id; may be empty (FR-025, FR-026).
- **Ad usage record** (per device, local): first-launch date, count of distinct days used, date banners first started,
  time and day-count of the last interstitials, current failure wait per format (FR-014, FR-016 – FR-018).
- **Entitlement**: `free` / `premium` / `special`, always `free` in this release (FR-019).
- **Consent state**: owned by the ad provider's consent tool; the app only reads whether ads may be requested and whether
  they must be non-personalised (FR-020 – FR-022).
- **Ad placement**: a screen's declared slot (position, full width × 50 dp, visible or hidden) that the host follows; the
  banner inside it is always 320 × 50 dp, centred (FR-003, FR-006 – FR-010).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a full manual pass over every phone screen and layer (both platforms when available), an ad is visible
  only in the slot of the Library hub, the collections list and a collection's page, and after a natural break — 0 ads seen in the Reader, the opening screen,
  the audiobook player, More, or over any sheet / dialog / keyboard.
- **SC-002**: When a banner loads, fails or is removed, the content above the slot moves by 0 px.
- **SC-003**: The Library shows its books as fast with ads on as with ads off (no more than 100 ms difference in the
  median of 10 launches on the reference phone).
- **SC-004**: In a consent-required region, 0 ad requests are made before the consent answer (checked with the ad
  provider's debug log on a fresh install).
- **SC-005**: Over 2 hours of scripted use with the cap's real values, never more than one interstitial per 20 minutes
  and never more than 4 per day; 0 interstitials at launch, on return from background or while audio plays.
- **SC-006**: With airplane mode on, every non-network function works as with ads off, and the slot shows nothing.
- **SC-007**: The Desktop package and the Desktop renderer bundle contain 0 references to the ad provider.
- **SC-008**: An iOS build with empty iOS ids and an Android release build with only Android ids both succeed and run.
- **SC-009**: A fresh install shows 0 ads and 0 consent prompts before the usage threshold.

## Assumptions

- The ad network is Google AdMob (banner + interstitial formats) with Google's consent tool (UMP) and, on iPhone, the
  system's App Tracking Transparency prompt; the developer owns the AdMob account and will provide Android ids now and iOS
  ids later.
- iOS is not built yet (spec 008 ios-readiness); this spec only requires that the iOS side builds from configuration and
  can be finished and tested later on a Mac (US5). Android is the first release target.
- The values of the threshold (3 days of use / 3 days since first launch), the interstitial wait (7 days), cap (20 min,
  4 per day) and minimum time in a book (5 min of foreground time, chosen in clarification) are sensible defaults for a reading app and are configurable; they can be
  changed in `/speckit-clarify` without changing the design.
- The collections list and a collection's page keep the same bottom layout as the Library hub (tab bar, optional Now
  playing bar) so the same slot can be reserved there.
- The app is for a general audience (not designed for children); store age ratings stay as they are.
- Purchases (Premium / Special, "Remove ads") are a later feature; the entitlement value exists now so that feature only
  has to set it.
- The developer tests with test ids or registered test devices and never taps live ads of their own app.
- No migration and no Desktop change other than the check of FR-002.
