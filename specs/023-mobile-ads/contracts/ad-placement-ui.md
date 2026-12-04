# Contract: ad placement in the shared UI (phone)

The shared UI never imports ad code. It reaches the host only through the platform adapter `@app/platforms/ads`:
- `ads.native.ts`: host client calls `ads.*` and subscriptions to the `ads` host event;
- `ads.electron.ts`: every method answers "not available" and does nothing. It imports nothing ad-related.

## Adapter (`platforms/ads-types.ts`)

```ts
interface AdsAdapter {
  status(): Promise<AdsStatus>
  prepare(): Promise<ConsentState>
  setBanner(placement: { seq: number; visible: boolean; rect?: Rect }): void   // fire-and-forget
  preloadInterstitial(): Promise<PreloadState>
  showInterstitial(): Promise<{ shown: boolean; reason?: string }>
  showPrivacyOptions(): Promise<ConsentState>
  onEvent(listener: (event: AdsEvent) => void): () => void
}
```

## `adsStore` (`hooks/app/adsStore.ts`, zustand, phone only)

**Before the first paint**: the usage record is read synchronously from the storage adapter when the module loads, so
`slotReserved` starts from `record.slotReservedHint`. The first Library paint already has (or has not) the slot, and
nothing moves when `status()` answers, except when the answer differs from the hint, which happens only when the switch,
the ids or the threshold changed (FR-007, SC-002).

**Starts** after `app.uiReady` (never on the Library's first paint path, SC-003):
1. `status()`;
2. `onForeground`;
3. resolve the policy;
4. recompute `bannerSlotReserved` and store it as `slotReservedHint`.

**Holds**:
- `status` and `consent`;
- `record` and `policy`;
- `slotReserved`;
- `blockers`;
- `seq`;
- the measured slot rectangle;
- the current screen kind (`libraryHub | collectionsList | collectionPage | other`), set by the screens.

**Hide-first**: subscriptions outside React send `setBanner({ seq: ++seq, visible: false })` synchronously when any of
these happens:
- the router location changes;
- `useBackCloseStore.stack` grows;
- `blockers` rises above 0;
- library select mode starts;
- `readerOpeningStore` starts an opening.

After the change settles (next animation frame), the store recomputes core `bannerVisible(...)`. If it is true, it
sends `{ seq: ++seq, visible: true, rect }`.

**Threshold**: while on the Library hub, it calls `prepare()` once per app start when the threshold has passed and the
entitlement allows ads. On the first `{ kind: 'banner', state: 'loaded' }` event it records `markBannersStarted`: the
FR-018 wait starts on the day a banner was really shown, not when the threshold passed.

**Foreground**: on `readmate:foreground` / `lifecycle`, it runs `onForeground` and adds the foreground time.

`useAdBlocker(active: boolean)` is called by layers that are not in `useBackCloseStore`: menus, toasts and the expanded
import queue card.

## Slot (`components/ads/PhoneAdSlot.tsx`)

| State | Rendering |
|---|---|
| `slotReserved` false, user build | nothing, height 0 (spec 013 FR-023 behaviour) |
| `slotReserved` false, development | the existing dashed development placeholder (`import.meta.env.DEV`, not in the catalogue, aria-hidden) |
| `slotReserved` true | an empty `div`, full width, exactly 50 dp high, background `--lib-slot-bg` (theme), `margin-top: 8px` from the content above AND `margin-bottom: 8px` to whatever is below (the Now playing bar or the tab bar), always; `aria-hidden` (the native ad carries its own accessibility) |

Behaviour of the slot:
- It sits **outside** the scroll container, so it never scrolls (spec 013 FR-024).
- It measures itself with `ResizeObserver` + `resize` / `orientationchange` and stores the rectangle.
- Mounting it sets the store's screen kind; unmounting sets `other` (and so hides first).

### Placement per screen (FR-006, clarifications 2026-12-03 / 2026-12-04)

| Screen / state | Slot | Banner |
|---|---|---|
| Library hub (`MobileLibraryHub`) | bottom, outside the scroll container (where `AdSlot` is today) | yes |
| Library hub in select mode | `PhoneSelectionActions` in its place (unchanged) | no |
| Collections list (`CollectionsHub`, phone) | bottom, outside the scroll container | yes |
| A collection's page (its books) | bottom, outside the scroll container | yes |
| "Add books" picker (full-screen page) | none (a back-close layer) | no |
| Reader (every format), `ReaderOpeningScreen`, audiobook player | none | no |
| More / Settings list and every section page | none | no |
| Any sheet, dialog, menu, toast, keyboard, expanded import card | covers the screen; the store hides first | no |

**Bottom order** on the slot screens, top to bottom: content, 8 dp gap, the slot (50 dp), 8 dp gap, then the Now
playing bar (spec 022 US4, when present), then the tab bar. Without a Now playing bar the lower 8 dp gap is between the
slot and the tab bar: the banner never touches another tap target (FR-009).

The App frame already pads the content by the mini player's reserved height. The slot is the last child of the screen
content, so it sits above that padding. Spec 022's bar keeps its place next to the tab bar.

## Natural break (`hooks/app/adBreakTracker.ts`)

- **Starts** when an opening reaches `firstPage` (`readerOpeningStore`), or when the phone audiobook player screen
  mounts. It counts foreground ms only.
- **On leaving** `/reader/:bookId`:
  1. It determines `leftBy`: `removed` if the book was removed, `failed` if `firstPage` was never reached, else
     `back`.
  2. It determines `destination`: `top-level` for `/library` (hub, collections, collection page).
  3. It awaits the Reader's session flush. There are two ways out of the Reader:
     - the Reader's own back action, `useReaderSessionBridge.leaveToLibrary`
       (`screens/Reader/logic/hooks/useReaderSessionBridge.ts`), already awaits `flushSession()` before `navigate`;
     - Android Back (`history.back()`) and every other route change, where the save runs when the Reader unmounts.
       That save's promise is exposed as `lastSessionFlush()` beside `flushSession`, without changing what is saved,
       and the tracker awaits it (at most 3 s; past that it skips the break, never shows early).
  4. It calls core `interstitialDecision`.
  5. On `show`, it calls `showInterstitial()`, and on `{ shown: true }` it applies `onInterstitialShown`.
- **Never** while `audioPlayerStore` is playing or Read Aloud speaks; these are passed into the decision. Read Aloud's
  state lives inside the `useReadAloud` hook (`screens/Reader/logic/hooks/useReadAloud.ts`), which code outside React
  cannot read, so the tracker reads `window.speechSynthesis?.speaking` (the phone engine is
  `components/reader/tts/webSpeechEngine.ts`, Web Speech).
- **On the Library**: when `shouldPreload(...)`, it calls `preloadInterstitial()`, at most once per Library visit.

## More → "Privacy & ad choices" (FR-022)

- **Shown when**: the Privacy section (`screens/Settings/components/privacy/PrivacySettings.tsx`, reached from More)
  shows one action row, `t('ads.privacyChoices.title')` with its hint, only while `status.reason === 'ok'` AND
  `consent.privacyOptionsRequired`. The section list itself is unchanged.
- **Tap**: `showPrivacyOptions()`, then the store updates `consent`.
- It is not shown on Desktop: the adapter reports not available.

## Text (FR-027)

New catalogue area `ads` (en / vi): `privacyChoices.title`, `privacyChoices.hint`. No literal UI text. The development
placeholder stays the one documented exception.
