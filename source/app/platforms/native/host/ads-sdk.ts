/**
 * Spec 023 (contracts/host-ads-service.md, research R1 / R2 / R12): the ONE file that loads the ad packages —
 * `react-native-google-mobile-ads` (banner, interstitial, Google's consent tool UMP), `expo-tracking-transparency`
 * (the iPhone tracking prompt) and `expo-network` (the offline check).
 *
 * Every package is loaded with a guarded `require` inside `createAdsSdk()`, NEVER a static `import`: in Expo Go the ad
 * module is absent and importing it throws, which would crash the whole app. Without it `createAdsSdk()` returns `null`
 * and the service answers `reason: 'platform'`. Only types are imported statically (`import type` is erased).
 *
 * No rule lives here: what may be asked and when is `ads-service.ts`'s; this is a thin, fakeable port.
 */
import type { ComponentType } from 'react'
import type { BannerAdProps } from 'react-native-google-mobile-ads'

export type SdkConsentStatus = 'UNKNOWN' | 'REQUIRED' | 'NOT_REQUIRED' | 'OBTAINED'

export interface SdkConsentInfo {
  status: SdkConsentStatus
  canRequestAds: boolean
  privacyOptionsRequirementStatus: 'UNKNOWN' | 'REQUIRED' | 'NOT_REQUIRED'
}

export type SdkTrackingStatus = 'not_applicable' | 'not_determined' | 'granted' | 'denied'

export type NetworkReachability = 'online' | 'offline'

/** One interstitial ad: load once, show once. */
export interface SdkInterstitial {
  load(): void
  show(): Promise<void>
  onLoaded(listener: () => void): void
  onError(listener: () => void): void
  onClosed(listener: () => void): void
  destroy(): void
}

export interface AdsSdk {
  consent: {
    requestInfoUpdate(options: { debugGeography?: 'eea' | 'not_eea'; testDeviceIdentifiers?: string[] }): Promise<SdkConsentInfo>
    loadAndShowConsentFormIfRequired(): Promise<SdkConsentInfo>
    getConsentInfo(): Promise<SdkConsentInfo>
    showPrivacyOptionsForm(): Promise<SdkConsentInfo>
    getUserChoices(): Promise<{ selectPersonalisedAds: boolean }>
  }
  setRequestConfiguration(config: {
    maxAdContentRating: 'G'
    tagForChildDirectedTreatment: false
    tagForUnderAgeOfConsent: false
  }): Promise<void>
  setAppMuted(muted: boolean): void
  initialize(): Promise<void>
  /** The ONLY request option ever passed is `requestNonPersonalizedAdsOnly` (FR-024). */
  createInterstitial(unitId: string, options: { requestNonPersonalizedAdsOnly: boolean }): SdkInterstitial
  testIds: { banner: string; interstitial: string }
  networkState(): Promise<NetworkReachability>
  onNetworkChange(listener: (state: NetworkReachability) => void): () => void
  trackingStatus(): Promise<SdkTrackingStatus>
  requestTracking(): Promise<SdkTrackingStatus>
  /** The banner component and its sizes, handed to the overlay so nothing else imports the package. */
  BannerAd: ComponentType<BannerAdProps> | null
  BannerAdSize: { BANNER: string }
}

/**
 * `isConnected === false` or `isInternetReachable === false` → offline. `null` / `undefined` ("not known yet", common
 * right after start) counts as online: a request that then fails is handled by the retry wait (research R12).
 */
export function reachabilityOf(state: { isConnected?: boolean | null; isInternetReachable?: boolean | null } | null | undefined): NetworkReachability {
  if (!state) return 'online'
  return state.isConnected === false || state.isInternetReachable === false ? 'offline' : 'online'
}

type GoogleMobileAdsModule = typeof import('react-native-google-mobile-ads')
type NetworkModule = typeof import('expo-network')
type TrackingModule = typeof import('expo-tracking-transparency')

function load<T>(get: () => T): T | null {
  try {
    return get() ?? null
  } catch {
    return null
  }
}

function trackingOf(status: string | undefined): SdkTrackingStatus {
  if (status === 'granted') return 'granted'
  if (status === 'denied') return 'denied'
  return 'not_determined'
}

/**
 * The real SDK, or `null` when the ad module is not in this build (Expo Go). `platform` decides whether the tracking
 * prompt exists (iOS only).
 */
export function createAdsSdk(platform: 'android' | 'ios'): AdsSdk | null {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- guarded: the module is absent in Expo Go
  const gma = load(() => require('react-native-google-mobile-ads') as GoogleMobileAdsModule)
  if (!gma || typeof gma.MobileAds !== 'function' || !gma.AdsConsent) return null
  // Touch the native module once: in a build without it this throws here, not later inside a request.
  const mobileAds = load(() => gma.MobileAds())
  if (!mobileAds) return null
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- guarded like the ad module
  const network = load(() => require('expo-network') as NetworkModule)
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- iOS only, guarded like the ad module
  const tracking = platform === 'ios' ? load(() => require('expo-tracking-transparency') as TrackingModule) : null

  const { AdsConsent, AdsConsentDebugGeography, AdEventType, InterstitialAd, MaxAdContentRating, TestIds } = gma
  const info = (i: { status: unknown; canRequestAds: boolean; privacyOptionsRequirementStatus: unknown }): SdkConsentInfo => ({
    status: (['UNKNOWN', 'REQUIRED', 'NOT_REQUIRED', 'OBTAINED'].includes(String(i.status)) ? String(i.status) : 'UNKNOWN') as SdkConsentStatus,
    canRequestAds: i.canRequestAds === true,
    privacyOptionsRequirementStatus: (['UNKNOWN', 'REQUIRED', 'NOT_REQUIRED'].includes(String(i.privacyOptionsRequirementStatus))
      ? String(i.privacyOptionsRequirementStatus)
      : 'UNKNOWN') as SdkConsentInfo['privacyOptionsRequirementStatus'],
  })

  return {
    consent: {
      requestInfoUpdate: async ({ debugGeography, testDeviceIdentifiers }) =>
        info(
          await AdsConsent.requestInfoUpdate({
            ...(debugGeography
              ? { debugGeography: debugGeography === 'eea' ? AdsConsentDebugGeography.EEA : AdsConsentDebugGeography.NOT_EEA }
              : {}),
            ...(testDeviceIdentifiers?.length ? { testDeviceIdentifiers } : {}),
          }),
        ),
      loadAndShowConsentFormIfRequired: async () => info(await AdsConsent.loadAndShowConsentFormIfRequired()),
      getConsentInfo: async () => info(await AdsConsent.getConsentInfo()),
      showPrivacyOptionsForm: async () => info(await AdsConsent.showPrivacyOptionsForm()),
      getUserChoices: async () => ({ selectPersonalisedAds: (await AdsConsent.getUserChoices()).selectPersonalisedAds === true }),
    },
    async setRequestConfiguration(config) {
      await mobileAds.setRequestConfiguration({
        maxAdContentRating: MaxAdContentRating.G,
        tagForChildDirectedTreatment: config.tagForChildDirectedTreatment,
        tagForUnderAgeOfConsent: config.tagForUnderAgeOfConsent,
      })
    },
    setAppMuted: (muted) => mobileAds.setAppMuted(muted),
    async initialize() {
      await mobileAds.initialize()
    },
    createInterstitial(unitId, options) {
      const ad = InterstitialAd.createForAdRequest(unitId, { requestNonPersonalizedAdsOnly: options.requestNonPersonalizedAdsOnly })
      const offs: (() => void)[] = []
      const on = (type: (typeof AdEventType)[keyof typeof AdEventType], listener: () => void) => {
        const off = ad.addAdEventListener(type as never, (() => listener()) as never) as unknown
        if (typeof off === 'function') offs.push(off as () => void)
      }
      return {
        load: () => ad.load(),
        show: () => ad.show(),
        onLoaded: (listener) => on(AdEventType.LOADED, listener),
        onError: (listener) => on(AdEventType.ERROR, listener),
        onClosed: (listener) => on(AdEventType.CLOSED, listener),
        destroy() {
          for (const off of offs.splice(0)) off()
          try {
            ad.removeAllListeners()
          } catch {
            // already gone
          }
        },
      }
    },
    testIds: { banner: TestIds.BANNER, interstitial: TestIds.INTERSTITIAL },
    async networkState() {
      if (!network) return 'online'
      try {
        return reachabilityOf(await network.getNetworkStateAsync())
      } catch {
        return 'online'
      }
    },
    onNetworkChange(listener) {
      if (!network) return () => {}
      try {
        const subscription = network.addNetworkStateListener((state) => listener(reachabilityOf(state)))
        return () => subscription.remove()
      } catch {
        return () => {}
      }
    },
    async trackingStatus() {
      if (!tracking) return 'not_applicable'
      try {
        return trackingOf((await tracking.getTrackingPermissionsAsync()).status)
      } catch {
        return 'not_applicable'
      }
    },
    async requestTracking() {
      if (!tracking) return 'not_applicable'
      try {
        return trackingOf((await tracking.requestTrackingPermissionsAsync()).status)
      } catch {
        return 'not_applicable'
      }
    },
    BannerAd: (gma.BannerAd as unknown as ComponentType<BannerAdProps>) ?? null,
    BannerAdSize: { BANNER: gma.BannerAdSize.BANNER },
  }
}
