/** Spec 023: a scriptable fake of the `AdsSdk` port (`host/ads-sdk.ts`) that records every call in order. */
import type { AdsSdk, NetworkReachability, SdkConsentInfo, SdkInterstitial, SdkTrackingStatus } from '../host/ads-sdk'

export const TEST_BANNER = 'test-banner-unit'
export const TEST_INTERSTITIAL = 'test-interstitial-unit'

export class FakeInterstitial implements SdkInterstitial {
  loaded = false
  destroyed = false
  loads = 0
  shows = 0
  showFails = false
  private listeners = { loaded: [] as (() => void)[], error: [] as (() => void)[], closed: [] as (() => void)[] }
  constructor(
    readonly unitId: string,
    readonly options: Record<string, unknown>,
  ) {}
  load() {
    this.loads += 1
  }
  async show() {
    this.shows += 1
    if (this.showFails) throw new Error('show failed')
  }
  onLoaded(l: () => void) {
    this.listeners.loaded.push(l)
  }
  onError(l: () => void) {
    this.listeners.error.push(l)
  }
  onClosed(l: () => void) {
    this.listeners.closed.push(l)
  }
  destroy() {
    this.destroyed = true
  }
  fire(kind: 'loaded' | 'error' | 'closed') {
    if (kind === 'loaded') this.loaded = true
    for (const l of this.listeners[kind]) l()
  }
}

export class FakeAdsSdk implements AdsSdk {
  calls: string[] = []
  requestInfoOptions: unknown[] = []
  requestConfigurations: unknown[] = []
  info: SdkConsentInfo = { status: 'NOT_REQUIRED', canRequestAds: true, privacyOptionsRequirementStatus: 'NOT_REQUIRED' }
  /** What the consent form leaves behind (defaults to `info`). */
  afterForm: SdkConsentInfo | null = null
  afterPrivacyForm: SdkConsentInfo | null = null
  formFails = false
  requestInfoFails = false
  initializeFails = false
  personalised = true
  network: NetworkReachability = 'online'
  tracking: SdkTrackingStatus = 'not_applicable'
  trackingAnswer: SdkTrackingStatus = 'granted'
  interstitials: FakeInterstitial[] = []
  private networkListeners = new Set<(state: NetworkReachability) => void>()

  consent = {
    requestInfoUpdate: async (options: { debugGeography?: 'eea' | 'not_eea'; testDeviceIdentifiers?: string[] }) => {
      this.calls.push('requestInfoUpdate')
      this.requestInfoOptions.push(options)
      if (this.requestInfoFails) throw new Error('offline')
      return { ...this.info }
    },
    loadAndShowConsentFormIfRequired: async () => {
      this.calls.push('loadAndShowConsentFormIfRequired')
      if (this.formFails) throw new Error('form failed')
      if (this.afterForm) this.info = { ...this.afterForm }
      return { ...this.info }
    },
    getConsentInfo: async () => {
      this.calls.push('getConsentInfo')
      return { ...this.info }
    },
    showPrivacyOptionsForm: async () => {
      this.calls.push('showPrivacyOptionsForm')
      if (this.afterPrivacyForm) this.info = { ...this.afterPrivacyForm }
      return { ...this.info }
    },
    getUserChoices: async () => {
      this.calls.push('getUserChoices')
      return { selectPersonalisedAds: this.personalised }
    },
  }

  async setRequestConfiguration(config: unknown) {
    this.calls.push('setRequestConfiguration')
    this.requestConfigurations.push(config)
  }
  /** Set once `initialize()` succeeded; the real Android SDK refuses `setAppMuted` before that. */
  initialized = false
  setAppMuted(muted: boolean) {
    this.calls.push(`setAppMuted:${muted}`)
    if (!this.initialized) throw new Error('MobileAds.initialize() must be called prior to setting app muted state.')
  }
  async initialize() {
    this.calls.push('initialize')
    if (this.initializeFails) throw new Error('init failed')
    this.initialized = true
  }
  createInterstitial(unitId: string, options: { requestNonPersonalizedAdsOnly: boolean }) {
    this.calls.push('createInterstitial')
    const ad = new FakeInterstitial(unitId, options)
    this.interstitials.push(ad)
    return ad
  }
  testIds = { banner: TEST_BANNER, interstitial: TEST_INTERSTITIAL }
  async networkState() {
    return this.network
  }
  onNetworkChange(listener: (state: NetworkReachability) => void) {
    this.networkListeners.add(listener)
    return () => this.networkListeners.delete(listener)
  }
  setNetwork(state: NetworkReachability) {
    this.network = state
    for (const l of this.networkListeners) l(state)
  }
  async trackingStatus() {
    this.calls.push('trackingStatus')
    return this.tracking
  }
  async requestTracking() {
    this.calls.push('requestTracking')
    this.tracking = this.trackingAnswer
    return this.tracking
  }
  BannerAd = null
  BannerAdSize = { BANNER: 'BANNER' }

  /** SDK calls other than reads of the fake's own state. */
  get requests(): string[] {
    return this.calls.filter((c) => c === 'createInterstitial' || c === 'initialize')
  }
}
