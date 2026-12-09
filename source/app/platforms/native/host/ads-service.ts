/**
 * Spec 023 (contracts/host-ads-service.md, data-model.md "Host retry state"): the host service `ads` and the HARD
 * limits the host enforces whatever the page asks:
 *   - no SDK call at all while the switch is off or the module is absent (Expo Go);
 *   - no request before the consent tool says `canRequestAds` (SC-004), and none while offline;
 *   - the retry wait per format: 60 s, doubling up to 30 min, reset by a success, not consumed while offline;
 *   - development builds only ever pass Google's test ids;
 *   - hide-first: every hide unmounts at once and raises `minSeq`, so a late `visible` message is ignored;
 *   - a hidden banner is UNMOUNTED (no refresh, no impression);
 *   - no interstitial while the native audio player plays or the app is not active;
 *   - no targeting: a request carries only `requestNonPersonalizedAdsOnly` (FR-024).
 *
 * The host imports no core (spec 008 OD-1): the rules (threshold, cap, natural break) run in the WebView. Failures are
 * states, never SDK error texts, and nothing here throws except `INVALID_ARGUMENT` for a malformed request.
 */
import type { AdsSdk, NetworkReachability, SdkConsentInfo, SdkInterstitial } from './ads-sdk'
import {
  UNKNOWN_CONSENT,
  type AdsEvent,
  type AdsExtra,
  type AdsReason,
  type AdsStatus,
  type BannerOverlayState,
  type ConsentState,
  type PreloadState,
  type Rect,
  type ShowResult,
} from './ads-types'
import { HostServiceError } from './protocol'

/** The banner's fixed width; a narrower slot stays empty (FR-006a). */
export const BANNER_MIN_WIDTH = 320
/** A loaded interstitial older than this is dropped and loaded again (AdMob ads expire after one hour). */
export const INTERSTITIAL_MAX_AGE_MS = 55 * 60_000

const RETRY_FIRST_DEFAULT = 60_000
const RETRY_MAX_DEFAULT = 30 * 60_000

export interface AdsServiceOptions {
  sdk: AdsSdk | null
  /** `extra.ads` written by `app.config.js` (validated again here). */
  extra: unknown
  platform: 'android' | 'ios'
  /** `__DEV__`: test ids only, debug geography allowed. */
  development: boolean
  /** Whether the app is active when the service starts. */
  isAppActive?: () => boolean
  /** Spec 022: the native audio player is playing. */
  isAudioPlaying: () => boolean
  emit: (event: AdsEvent) => void
  now?: () => number
  setTimer?: (run: () => void, ms: number) => unknown
  clearTimer?: (timer: unknown) => void
  /** Development only: devices registered as UMP test devices. */
  testDeviceIdentifiers?: string[]
}

interface RetryState {
  failures: number
  nextTryAt: number | null
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const str = (value: unknown) => (typeof value === 'string' ? value : '')

/** Re-validates `extra.ads` (the host never trusts a value it did not check). */
export function parseAdsExtra(raw: unknown): AdsExtra {
  const o = isObject(raw) ? raw : {}
  const ids = (p: unknown) => {
    const x = isObject(p) ? p : {}
    return { appId: str(x.appId), bannerId: str(x.bannerId), interstitialId: str(x.interstitialId) }
  }
  const android = ids(o.android)
  const ios = ids(o.ios)
  const sample = isObject(o.appIdIsSample) ? o.appIdIsSample : {}
  const debug = isObject(o.debug) ? o.debug : {}
  return {
    enabled: o.enabled === true,
    android,
    ios,
    policy: isObject(o.policy) ? o.policy : {},
    debug: debug.geography === 'eea' || debug.geography === 'not_eea' ? { geography: debug.geography } : {},
    appIdIsSample: {
      android: sample.android === false ? android.appId === '' : true,
      ios: sample.ios === false ? ios.appId === '' : true,
    },
  }
}

function retryLimit(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback
}

function finiteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function rectArg(raw: unknown): Rect {
  if (!isObject(raw)) throw new HostServiceError('INVALID_ARGUMENT', 'rect is required when visible')
  const { x, y, width, height } = raw
  if (!finiteNonNegative(x) || !finiteNonNegative(y) || !finiteNonNegative(width) || !finiteNonNegative(height)) {
    throw new HostServiceError('INVALID_ARGUMENT', 'rect must be finite numbers ≥ 0')
  }
  if (height < 49 || height > 51) throw new HostServiceError('INVALID_ARGUMENT', 'rect.height must be 50 ± 1')
  return { x, y, width, height }
}

function sameRect(a: Rect | null, b: Rect | null): boolean {
  return a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)
}

export type AdsService = ReturnType<typeof createAdsService>

export function createAdsService(options: AdsServiceOptions) {
  const { sdk, platform, development, emit } = options
  const extra = parseAdsExtra(options.extra)
  const now = options.now ?? (() => Date.now())
  const setTimer = options.setTimer ?? ((run: () => void, ms: number) => setTimeout(run, ms))
  const clearTimer = options.clearTimer ?? ((timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>))
  const retryFirstMs = retryLimit(extra.policy.retryFirstMs, 30_000, 10 * 60_000, RETRY_FIRST_DEFAULT)
  const retryMaxMs = retryLimit(extra.policy.retryMaxMs, 60_000, 120 * 60_000, RETRY_MAX_DEFAULT)

  // ─── availability ────────────────────────────────────────────────────────────────────────────────────────────────
  const ids = extra[platform]
  const sample = extra.appIdIsSample[platform]
  let reason: AdsReason
  let available: { banner: boolean; interstitial: boolean }
  if (!extra.enabled) {
    reason = 'switch_off'
    available = { banner: false, interstitial: false }
  } else if (!sdk) {
    reason = 'platform'
    available = { banner: false, interstitial: false }
  } else if (development) {
    reason = 'ok'
    available = { banner: true, interstitial: true }
  } else {
    available = { banner: !sample && ids.bannerId !== '', interstitial: !sample && ids.interstitialId !== '' }
    reason = available.banner || available.interstitial ? 'ok' : 'no_ids'
  }
  const anyAvailable = available.banner || available.interstitial
  const unitIds = {
    banner: development && sdk ? sdk.testIds.banner : ids.bannerId,
    interstitial: development && sdk ? sdk.testIds.interstitial : ids.interstitialId,
  }

  // ─── consent ─────────────────────────────────────────────────────────────────────────────────────────────────────
  let consent: ConsentState = { ...UNKNOWN_CONSENT, tracking: platform === 'ios' ? 'not_determined' : 'not_applicable' }
  let preparing: Promise<ConsentState> | null = null
  let initialized = false
  let trackingAsked = false

  function setConsent(next: ConsentState) {
    const changed = (Object.keys(next) as (keyof ConsentState)[]).some((k) => next[k] !== consent[k])
    consent = next
    if (changed) emit({ kind: 'consent', consent: { ...consent } })
    evaluateBanner()
  }

  async function personalisedFrom(info: SdkConsentInfo): Promise<boolean | null> {
    if (!sdk) return null
    if (info.status === 'NOT_REQUIRED') return true
    try {
      return (await sdk.consent.getUserChoices()).selectPersonalisedAds
    } catch {
      return null
    }
  }

  async function consentFrom(info: SdkConsentInfo, tracking: ConsentState['tracking']): Promise<ConsentState> {
    const status = info.status.toLowerCase() as ConsentState['status']
    return {
      status,
      canRequestAds: info.canRequestAds,
      personalised: info.canRequestAds ? await personalisedFrom(info) : null,
      privacyOptionsRequired: info.privacyOptionsRequirementStatus === 'REQUIRED',
      tracking,
    }
  }

  // ─── network ─────────────────────────────────────────────────────────────────────────────────────────────────────
  let online: NetworkReachability = 'online'
  async function freshNetwork(): Promise<NetworkReachability> {
    if (!sdk) return online
    try {
      online = await sdk.networkState()
    } catch {
      // keep the last known state
    }
    return online
  }
  const offNetwork =
    sdk && anyAvailable
      ? sdk.onNetworkChange((state) => {
          online = state
          evaluateBanner()
        })
      : () => {}

  // ─── banner ──────────────────────────────────────────────────────────────────────────────────────────────────────
  let minSeq = -1
  let lastSeq = -1
  /** The latest visible request not cancelled by a hide. */
  let requested: { seq: number; rect: Rect } | null = null
  let appActive = options.isAppActive ? options.isAppActive() : true
  let keyboardShown = false
  let interstitialShowing = false
  const bannerRetry: RetryState = { failures: 0, nextTryAt: null }
  let bannerRetryTimer: unknown = null
  let overlay: BannerOverlayState = { mounted: false, unitId: unitIds.banner, rect: null, nonPersonalised: true }
  const bannerListeners = new Set<(state: BannerOverlayState) => void>()

  function publish(next: BannerOverlayState) {
    const changed =
      next.mounted !== overlay.mounted ||
      next.unitId !== overlay.unitId ||
      next.nonPersonalised !== overlay.nonPersonalised ||
      !sameRect(next.rect, overlay.rect)
    const wasMounted = overlay.mounted
    overlay = next
    if (!changed) return
    for (const listener of [...bannerListeners]) listener(overlay)
    if (wasMounted && !next.mounted) emit({ kind: 'banner', state: 'hidden' })
  }

  function unmount() {
    if (overlay.mounted) publish({ ...overlay, mounted: false })
  }

  function waiting(retry: RetryState): boolean {
    return retry.nextTryAt !== null && now() < retry.nextTryAt
  }

  function evaluateBanner() {
    const r = requested
    const allowed =
      r !== null &&
      available.banner &&
      consent.canRequestAds &&
      appActive &&
      !keyboardShown &&
      !interstitialShowing &&
      online === 'online' &&
      !waiting(bannerRetry) &&
      r.rect.width >= BANNER_MIN_WIDTH
    if (!allowed || !r) {
      unmount()
      return
    }
    publish({ mounted: true, unitId: unitIds.banner, rect: r.rect, nonPersonalised: consent.personalised !== true })
  }

  function failRetry(retry: RetryState): number {
    retry.failures += 1
    const wait = Math.min(retryFirstMs * 2 ** (retry.failures - 1), retryMaxMs)
    retry.nextTryAt = now() + wait
    return wait
  }

  function resetRetry(retry: RetryState) {
    retry.failures = 0
    retry.nextTryAt = null
  }

  /** Every hide: unmount now; anything at or below the last `seq` seen is stale from here on. */
  function raiseMinSeq() {
    minSeq = Math.max(minSeq, lastSeq)
  }

  function interstitialRetryWait(): boolean {
    return waiting(interstitialRetry)
  }

  // ─── interstitial ────────────────────────────────────────────────────────────────────────────────────────────────
  const interstitialRetry: RetryState = { failures: 0, nextTryAt: null }
  let interstitial: { ad: SdkInterstitial; status: 'loading' | 'ready'; loadedAt: number } | null = null
  let closeWaiter: ((result: ShowResult) => void) | null = null

  function dropInterstitial() {
    interstitial?.ad.destroy()
    interstitial = null
  }

  function startInterstitialLoad(): PreloadState {
    if (!sdk) return 'unavailable'
    let ad: SdkInterstitial
    try {
      ad = sdk.createInterstitial(unitIds.interstitial, { requestNonPersonalizedAdsOnly: consent.personalised !== true })
    } catch {
      failRetry(interstitialRetry)
      return 'waiting'
    }
    const entry = { ad, status: 'loading' as 'loading' | 'ready', loadedAt: 0 }
    interstitial = entry
    ad.onLoaded(() => {
      if (interstitial !== entry) return
      entry.status = 'ready'
      entry.loadedAt = now()
      resetRetry(interstitialRetry)
      emit({ kind: 'interstitial', state: 'ready' })
    })
    ad.onError(() => {
      if (interstitial !== entry) return
      if (closeWaiter) {
        // Failed while showing: the call answers "not loaded".
        const resolve = closeWaiter
        closeWaiter = null
        interstitialShowing = false
        dropInterstitial()
        evaluateBanner()
        resolve({ shown: false, reason: 'not_loaded' })
        return
      }
      dropInterstitial()
      failRetry(interstitialRetry)
      emit({ kind: 'interstitial', state: 'failed' })
    })
    ad.onClosed(() => {
      if (interstitial !== entry) return
      dropInterstitial()
      interstitialShowing = false
      emit({ kind: 'interstitial', state: 'closed' })
      evaluateBanner()
      const resolve = closeWaiter
      closeWaiter = null
      resolve?.({ shown: true })
    })
    try {
      ad.load()
    } catch {
      dropInterstitial()
      failRetry(interstitialRetry)
      return 'waiting'
    }
    return 'loading'
  }

  // ─── the service ─────────────────────────────────────────────────────────────────────────────────────────────────
  const service = {
    /** No side effect: no SDK call, no network, no form. */
    status(): AdsStatus {
      return { available: { ...available }, reason, development, policy: { ...extra.policy }, consent: { ...consent } }
    },

    /** Consent (UMP → ATT on iPhone) and SDK start; at most one run at a time; never throws. */
    prepare(): Promise<ConsentState> {
      if (!sdk || !anyAvailable) return Promise.resolve({ ...consent })
      if (preparing) return preparing
      const run = (async (): Promise<ConsentState> => {
        if ((await freshNetwork()) === 'offline') return { ...consent }
        let info: SdkConsentInfo | null = null
        try {
          info = await sdk.consent.requestInfoUpdate({
            ...(development && extra.debug.geography ? { debugGeography: extra.debug.geography } : {}),
            ...(development && options.testDeviceIdentifiers?.length ? { testDeviceIdentifiers: options.testDeviceIdentifiers } : {}),
          })
          info = await sdk.consent.loadAndShowConsentFormIfRequired()
        } catch {
          // A form that failed to load: whatever UMP reports now (canRequestAds false on a first run).
          try {
            info = await sdk.consent.getConsentInfo()
          } catch {
            info = null
          }
        }
        let tracking = consent.tracking
        if (platform === 'ios') {
          try {
            tracking = await sdk.trackingStatus()
            if (tracking === 'not_determined' && !trackingAsked) {
              trackingAsked = true
              tracking = await sdk.requestTracking()
            }
          } catch {
            // the prompt is optional; ads simply go without the identifier
          }
        }
        if (info) setConsent(await consentFrom(info, tracking))
        else setConsent({ ...consent, tracking })
        if (consent.canRequestAds && !initialized) {
          try {
            await sdk.setRequestConfiguration({ maxAdContentRating: 'G', tagForChildDirectedTreatment: false, tagForUnderAgeOfConsent: false })
            // Mute only AFTER initialize: the Android SDK throws "MobileAds.initialize() must be called prior to
            // setting app muted state" on its own thread, where this try/catch cannot catch it (red screen / crash).
            await sdk.initialize()
            sdk.setAppMuted(true)
            initialized = true
          } catch {
            // the next prepare tries again
          }
          evaluateBanner()
        }
        return { ...consent }
      })()
      preparing = run.finally(() => {
        preparing = null
      })
      return preparing
    },

    setBanner(raw: unknown): { applied: boolean } {
      if (!isObject(raw)) throw new HostServiceError('INVALID_ARGUMENT', 'setBanner expects an object')
      const { seq, visible } = raw
      if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) throw new HostServiceError('INVALID_ARGUMENT', 'seq must be an integer ≥ 0')
      if (typeof visible !== 'boolean') throw new HostServiceError('INVALID_ARGUMENT', 'visible must be a boolean')
      const rect = visible ? rectArg(raw.rect) : null
      if (seq <= minSeq) return { applied: false }
      lastSeq = Math.max(lastSeq, seq)
      if (!visible) {
        minSeq = seq
        requested = null
        unmount()
        return { applied: true }
      }
      requested = { seq, rect: rect! }
      evaluateBanner()
      return { applied: true }
    },

    async preloadInterstitial(): Promise<{ state: PreloadState }> {
      if (!sdk || !available.interstitial || !consent.canRequestAds || !initialized) return { state: 'unavailable' }
      if (interstitial?.status === 'ready') {
        if (now() - interstitial.loadedAt < INTERSTITIAL_MAX_AGE_MS) return { state: 'ready' }
        dropInterstitial()
      }
      if (interstitial?.status === 'loading') return { state: 'loading' }
      if (interstitialRetryWait()) return { state: 'waiting' }
      if ((await freshNetwork()) === 'offline') return { state: 'offline' }
      if (interstitial) return { state: interstitial.status === 'ready' ? 'ready' : 'loading' }
      return { state: startInterstitialLoad() }
    },

    async showInterstitial(): Promise<ShowResult> {
      if (!sdk || !available.interstitial) return { shown: false, reason: 'unavailable' }
      if (!appActive) return { shown: false, reason: 'background' }
      if (options.isAudioPlaying()) return { shown: false, reason: 'audio' }
      const entry = interstitial
      if (!entry || entry.status !== 'ready' || closeWaiter) return { shown: false, reason: 'not_loaded' }
      if (now() - entry.loadedAt >= INTERSTITIAL_MAX_AGE_MS) {
        dropInterstitial()
        return { shown: false, reason: 'not_loaded' }
      }
      interstitialShowing = true
      evaluateBanner()
      const closed = new Promise<ShowResult>((resolve) => {
        closeWaiter = resolve
      })
      try {
        await entry.ad.show()
      } catch {
        if (closeWaiter) {
          closeWaiter = null
          interstitialShowing = false
          dropInterstitial()
          evaluateBanner()
          return { shown: false, reason: 'not_loaded' }
        }
      }
      return closed
    },

    async showPrivacyOptions(): Promise<ConsentState> {
      if (!sdk || !anyAvailable || !consent.privacyOptionsRequired) return { ...consent }
      try {
        const info = await sdk.consent.showPrivacyOptionsForm()
        setConsent(await consentFrom(info, consent.tracking))
      } catch {
        // the form could not be shown: nothing changes
      }
      return { ...consent }
    },
  }

  // ─── the route's handle ──────────────────────────────────────────────────────────────────────────────────────────
  const handle = {
    /** The SDK (its `BannerAd`), or null where there is none (Expo Go): the overlay then renders nothing. */
    sdk,
    subscribeBanner(listener: (state: BannerOverlayState) => void): () => void {
      bannerListeners.add(listener)
      listener(overlay)
      return () => bannerListeners.delete(listener)
    },
    /**
     * Every WebView navigation and WebView remount: hide now, forget the request. The page is told (`banner hidden`,
     * mounted or not yet) so it can declare the slot again with a newer `seq` once its screen settles: this native
     * event may arrive AFTER the page's own re-show, which it then makes stale.
     */
    hideForNavigation() {
      const pending = requested !== null && !overlay.mounted // a mounted banner says `hidden` itself (publish)
      raiseMinSeq()
      requested = null
      unmount()
      if (pending) emit({ kind: 'banner', state: 'hidden' })
    },
    setKeyboardShown(shown: boolean) {
      if (shown === keyboardShown) return
      keyboardShown = shown
      if (shown) raiseMinSeq()
      evaluateBanner()
    },
    setAppActive(active: boolean) {
      if (active === appActive) return
      appActive = active
      if (!active) raiseMinSeq()
      evaluateBanner()
    },
    reportBanner(event: 'loaded' | 'failed') {
      if (event === 'loaded') {
        resetRetry(bannerRetry)
        emit({ kind: 'banner', state: 'loaded' })
        return
      }
      const wait = failRetry(bannerRetry)
      emit({ kind: 'banner', state: 'failed' })
      evaluateBanner()
      if (bannerRetryTimer !== null) clearTimer(bannerRetryTimer)
      bannerRetryTimer = setTimer(() => {
        bannerRetryTimer = null
        evaluateBanner()
      }, wait)
    },
    current(): BannerOverlayState {
      return overlay
    },
    dispose() {
      offNetwork()
      if (bannerRetryTimer !== null) clearTimer(bannerRetryTimer)
      dropInterstitial()
      bannerListeners.clear()
    },
  }

  return { service, handle }
}

export type AdsServiceHandle = ReturnType<typeof createAdsService>['handle']
