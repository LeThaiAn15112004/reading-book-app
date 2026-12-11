import { create } from 'zustand'
import {
  AD_USAGE_STORAGE_KEY,
  DEFAULT_AD_POLICY,
  addForegroundTime,
  bannerSlotReserved,
  bannerVisible,
  createUsageRecord,
  entitlementAllows,
  isAdSlotScreen,
  markBannersStarted,
  onForeground,
  onInterstitialShown,
  parseUsageRecord,
  resolveAdPolicy,
  serializeUsageRecord,
  setSlotReservedHint,
  shouldPreload,
  thresholdPassed,
  type AdPolicy,
  type AdScreen,
  type AdUsageRecord,
} from '@core'
import { ads, NO_CONSENT, type AdsEvent, type AdsStatus, type ConsentState, type Rect } from '../../platforms/ads'
import { isMobileHost } from '../../platforms/host'
import { useLibrarySelectionStore } from '../../screens/Library/logic/librarySelectionStore'
import { useReaderOpeningStore } from '../reader/readerOpeningStore'
import { useBackCloseStore } from './backCloseStore'
import { currentAdsEntitlement, usePremiumStore } from './premiumStore'

/**
 * Phone ads (spec 023, `specs/023-mobile-ads/contracts/ad-placement-ui.md`). Mobile-only store — reason (spec 008
 * `contracts/phone-ui.md`): the computer has no ads; on Desktop `start()` returns at once and the adapter is a no-op.
 *
 * It decides, with the pure core rules, WHETHER the 50 dp slot is reserved and WHETHER a banner may show in it now, and
 * tells the host where the slot is. The host draws the native banner over the WebView and enforces its own hard limits.
 *
 * Rules that must not be "simplified":
 *   - **Before the first paint** the usage record is read synchronously, so the first Library paint already has (or has
 *     not) the slot; nothing moves when `status()` answers (FR-007, SC-002).
 *   - **Threshold first** (FR-017 / FR-005): while the threshold has not passed, the only adapter call is `status()` —
 *     no `prepare`, no `setBanner`, no preload, no show. The record lives under `readmate.adUsage.v1` and is NOT an app
 *     setting: Reset App Settings never touches it (a reset would otherwise restart the threshold).
 *   - **Hide-first** (FR-008 / FR-010, research R4): subscriptions OUTSIDE React send `setBanner({ visible: false })`
 *     synchronously on a route change, a new back-close layer, select mode, an opening book or a blocker, i.e. before
 *     the next screen paints. The banner is declared again only on the next animation frame, with a newer `seq`.
 *   - **Consent on the Library hub only** (T037): `prepare()` runs only while the hub is the screen, with no layer open
 *     and no book opening, so the consent form is always shown over the hub. If a book starts opening while the form is
 *     up, the opening simply waits under it: the form is modal and on top.
 */

type AdsState = {
  started: boolean
  status: AdsStatus | null
  consent: ConsentState
  record: AdUsageRecord
  policy: AdPolicy
  /** The slot takes its 50 dp (FR-007). */
  slotReserved: boolean
  /** Layers outside back-close (menus, toasts, the expanded import card). */
  blockers: number
  screen: AdScreen
  slotRect: Rect | null
  start: () => Promise<void>
  setScreen: (screen: AdScreen) => void
  setSlotRect: (rect: Rect | null) => void
  addBlocker: () => void
  removeBlocker: () => void
  requestBannerUpdate: () => void
  showPrivacyOptions: () => Promise<void>
  /** The interstitial closed (from `adBreakTracker`): count it for the gap and the daily cap. */
  noteInterstitialShown: () => void
}

/** The local calendar day of a clock value, `YYYY-MM-DD` (the core takes the day as an input). */
export function localDay(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const FOREGROUND_TICK_MS = 30_000
const FOREGROUND_EVENT = 'readmate:foreground'

function readRecord(now: number): AdUsageRecord {
  const today = localDay(now)
  try {
    return parseUsageRecord(globalThis.localStorage?.getItem(AD_USAGE_STORAGE_KEY) ?? null, now, today)
  } catch {
    return createUsageRecord(now, today)
  }
}

function saveRecord(record: AdUsageRecord): void {
  try {
    globalThis.localStorage?.setItem(AD_USAGE_STORAGE_KEY, serializeUsageRecord(record))
  } catch {
    // storage full or unavailable: the record is kept in memory for this run (only ever delays ads next time)
  }
}

const mobile = isMobileHost()
const initialRecord = mobile ? readRecord(Date.now()) : createUsageRecord(Date.now(), localDay(Date.now()))

/** Per page load: every message gets a higher number; the host ignores anything at or below its last hide. */
let seq = 0
let lastSentVisible = false
let reshowFrame: number | null = null
let prepareStarted = false
let preloadedThisVisit = false
let lastForegroundTick = 0
let foregroundActive = true
const locationListeners = new Set<(from: string, to: string) => void>()

/** The hash route of a URL (`#/reader/abc` → `/reader/abc`), without its query. */
export function routeOf(href: string): string {
  const hash = href.includes('#') ? href.slice(href.indexOf('#') + 1) : ''
  const path = hash.split('?')[0] ?? ''
  return path === '' ? '/' : path
}

/** Books removed in this run (spec 023 FR-013): leaving one is never a natural break. */
const removedBooks = new Set<string>()

/** Called by the Library's remove actions (both hosts; a no-op in effect on Desktop). */
export function noteAdBookRemoved(bookId: string): void {
  removedBooks.add(bookId)
}

export function wasAdBookRemoved(bookId: string): boolean {
  return removedBooks.has(bookId)
}

/** Spec 023: route changes as the hide-first wrapper sees them (synchronously, before React renders). */
export function onAdsLocationChange(listener: (from: string, to: string) => void): () => void {
  locationListeners.add(listener)
  return () => locationListeners.delete(listener)
}

export const useAdsStore = create<AdsState>()((set, get) => {
  /** Saves a changed record at once (every change: FR-017 must survive a kill). */
  const updateRecord = (next: AdUsageRecord) => {
    if (next === get().record) return
    set({ record: next })
    if (mobile) saveRecord(next)
  }

  const passed = () => thresholdPassed(get().record, get().policy, localDay(Date.now()))

  const opening = () => {
    const o = useReaderOpeningStore.getState()
    return o.opening !== null || o.current?.outcome === 'pending'
  }

  /** Recomputes whether the slot is reserved and stores it as the hint for the next first paint. */
  const recomputeReserved = () => {
    const { status } = get()
    if (!status) return
    const reserved = bannerSlotReserved({ available: status.available.banner, thresholdPassed: passed(), entitlement: currentAdsEntitlement() })
    if (reserved !== get().slotReserved) set({ slotReserved: reserved })
    updateRecord(setSlotReservedHint(get().record, reserved))
    if (!reserved && lastSentVisible) sendHide()
  }

  function sendHide() {
    if (!mobile) return
    // Only when a banner may have been declared: before the threshold nothing at all is sent (FR-005 / FR-017).
    if (!get().slotReserved && !lastSentVisible) return
    seq += 1
    lastSentVisible = false
    ads.setBanner({ seq, visible: false })
  }

  /** Hide-first: synchronously now, then declare again (if still allowed) once the change has settled. */
  function hideNow() {
    sendHide()
    scheduleReshow()
  }

  function scheduleReshow() {
    if (!mobile || typeof requestAnimationFrame !== 'function') return
    if (reshowFrame !== null) cancelAnimationFrame(reshowFrame)
    reshowFrame = requestAnimationFrame(() => {
      reshowFrame = null
      get().requestBannerUpdate()
    })
  }

  /** Consent: only on the Library hub, with nothing over it and nothing opening (T037), once per app start. */
  function maybePrepare() {
    const { status, screen } = get()
    if (!mobile || !status || status.reason !== 'ok' || prepareStarted) return
    if (!entitlementAllows(currentAdsEntitlement()).consent || !passed()) return
    if (screen !== 'libraryHub' || useBackCloseStore.getState().stack.length > 0 || opening()) return
    prepareStarted = true
    void ads.prepare().then((consent) => {
      set({ consent })
      // A form that failed (offline, error) is tried again on the next Library visit (research R8).
      if (!consent.canRequestAds && consent.status === 'unknown') prepareStarted = false
      get().requestBannerUpdate()
      maybePreload()
    })
  }

  /** Interstitial preload: on the Library, at most once per visit, only when just the break and the gap could block. */
  function maybePreload() {
    const { status, screen, record, policy, consent } = get()
    if (!mobile || !status || !status.available.interstitial || preloadedThisVisit || !isAdSlotScreen(screen)) return
    if (!shouldPreload(record, policy, localDay(Date.now()), currentAdsEntitlement(), consent.canRequestAds)) return
    preloadedThisVisit = true
    void ads.preloadInterstitial()
  }

  function onAdsEvent(event: AdsEvent) {
    if (event.kind === 'banner' && event.state === 'loaded') {
      // FR-018: the interstitial wait starts on the day a banner was REALLY shown.
      updateRecord(markBannersStarted(get().record, localDay(Date.now())))
    } else if (event.kind === 'banner' && event.state === 'hidden') {
      // The host hid on its own (navigation, keyboard): declare the slot again once things settle, if still allowed.
      lastSentVisible = false
      scheduleReshow()
    } else if (event.kind === 'consent') {
      set({ consent: event.consent })
      get().requestBannerUpdate()
    }
  }

  function onAppForeground() {
    const now = Date.now()
    lastForegroundTick = now
    foregroundActive = true
    const before = passed()
    updateRecord(onForeground(get().record, now, localDay(now)))
    if (passed() !== before) recomputeReserved()
    maybePrepare()
    scheduleReshow()
  }

  function tickForeground() {
    const now = Date.now()
    const visible = typeof document === 'undefined' || document.visibilityState === 'visible'
    if (visible && foregroundActive && lastForegroundTick > 0) updateRecord(addForegroundTime(get().record, now - lastForegroundTick))
    lastForegroundTick = now
  }

  /** Subscriptions outside React: each hides synchronously (hide-first), before React renders the next screen. */
  function installHideFirst() {
    let lastHref = window.location.href
    const onLocation = () => {
      if (window.location.href === lastHref) return
      const from = routeOf(lastHref)
      lastHref = window.location.href
      hideNow()
      const to = routeOf(lastHref)
      if (from !== to) for (const listener of [...locationListeners]) listener(from, to)
    }
    for (const method of ['pushState', 'replaceState'] as const) {
      const original = window.history[method].bind(window.history)
      window.history[method] = ((...args: Parameters<History['pushState']>) => {
        const result = original(...args)
        onLocation()
        return result
      }) as History['pushState']
    }
    window.addEventListener('popstate', onLocation)
    window.addEventListener('hashchange', onLocation)

    useBackCloseStore.subscribe((state, prev) => {
      if (state.stack.length > prev.stack.length) hideNow()
      else if (state.stack.length < prev.stack.length) {
        scheduleReshow()
        maybePrepare()
      }
    })
    useLibrarySelectionStore.subscribe((state, prev) => {
      if (state.active && !prev.active) hideNow()
      else if (!state.active && prev.active) scheduleReshow()
    })
    useReaderOpeningStore.subscribe((state, prev) => {
      const now = state.opening !== null || state.current?.outcome === 'pending'
      const before = prev.opening !== null || prev.current?.outcome === 'pending'
      if (now && !before) hideNow()
      else if (!now && before) scheduleReshow()
    })
  }

  function installForeground() {
    window.addEventListener(FOREGROUND_EVENT, (event) => {
      const active = (event as CustomEvent<{ active?: unknown }>).detail?.active
      if (active === true) onAppForeground()
      else if (active === false) {
        tickForeground()
        foregroundActive = false
        hideNow()
      }
    })
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') onAppForeground()
      else {
        tickForeground()
        foregroundActive = false
      }
    })
    lastForegroundTick = Date.now()
    setInterval(tickForeground, FOREGROUND_TICK_MS)
  }

  return {
    started: false,
    status: null,
    consent: { ...NO_CONSENT },
    record: initialRecord,
    policy: { ...DEFAULT_AD_POLICY },
    slotReserved: mobile && initialRecord.slotReservedHint,
    blockers: 0,
    screen: 'other',
    slotRect: null,

    async start() {
      if (!mobile || get().started) return
      set({ started: true })
      // After the first screen has painted (SC-003): nothing on the Library's first paint path waits for ads.
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      let status: AdsStatus
      try {
        status = await ads.status()
      } catch {
        return
      }
      const now = Date.now()
      set({ status, consent: status.consent, policy: resolveAdPolicy(status.policy) })
      updateRecord(onForeground(get().record, now, localDay(now)))
      recomputeReserved()
      ads.onEvent(onAdsEvent)
      // Spec 025 (research R9): buying Premium hides every ad at once through the same hide-first path.
      usePremiumStore.subscribe((next, prev) => {
        if (next.entitlement.state === prev.entitlement.state) return
        recomputeReserved()
        hideNow()
      })
      installHideFirst()
      installForeground()
      // Spec 023 US3: the natural-break tracker (loaded lazily so Desktop never pulls it in).
      void import('./adBreakTracker').then((m) => m.startAdBreakTracker())
      maybePrepare()
      get().requestBannerUpdate()
      maybePreload()
    },

    setScreen(screen) {
      const prev = get().screen
      if (screen === prev) return
      set({ screen })
      if (!isAdSlotScreen(screen)) {
        hideNow()
        return
      }
      if (!isAdSlotScreen(prev)) {
        // A new Library visit.
        preloadedThisVisit = false
        maybePreload()
      }
      maybePrepare()
      scheduleReshow()
    },

    setSlotRect(rect) {
      const prev = get().slotRect
      const same = prev === rect || (!!prev && !!rect && prev.x === rect.x && prev.y === rect.y && prev.width === rect.width && prev.height === rect.height)
      if (same) return
      set({ slotRect: rect })
      get().requestBannerUpdate()
    },

    addBlocker() {
      const blockers = get().blockers + 1
      set({ blockers })
      if (blockers === 1) hideNow()
    },

    removeBlocker() {
      const blockers = Math.max(0, get().blockers - 1)
      set({ blockers })
      if (blockers === 0) scheduleReshow()
    },

    requestBannerUpdate() {
      if (!mobile) return
      const { slotReserved, consent, screen, blockers, slotRect } = get()
      if (!slotReserved || !passed()) {
        if (lastSentVisible) sendHide()
        return
      }
      const visible =
        slotRect !== null &&
        bannerVisible({
          reserved: slotReserved,
          canRequestAds: consent.canRequestAds,
          screen,
          selecting: useLibrarySelectionStore.getState().active,
          layersOpen: useBackCloseStore.getState().stack.length,
          blockers,
          opening: opening(),
        })
      if (visible && slotRect) {
        seq += 1
        lastSentVisible = true
        ads.setBanner({ seq, visible: true, rect: slotRect })
      } else if (lastSentVisible) {
        sendHide()
      }
    },

    async showPrivacyOptions() {
      if (!mobile) return
      const consent = await ads.showPrivacyOptions()
      set({ consent })
      get().requestBannerUpdate()
    },

    noteInterstitialShown() {
      updateRecord(onInterstitialShown(get().record, localDay(Date.now())))
    },
  }
})
