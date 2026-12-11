/**
 * Spec 023 T011 / T025 / T034 / T040 / T049: the host `ads` service on a fake SDK — availability, consent before any
 * request, offline, the retry wait, hide-first with sequence numbers, test ids in development, the interstitial, the
 * iPhone tracking prompt, privacy options and no targeting (contracts/host-ads-service.md).
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { createAdsService, type AdsServiceOptions } from '../host/ads-service'
import type { AdsEvent, BannerOverlayState } from '../host/ads-types'
import { FakeAdsSdk, TEST_BANNER, TEST_INTERSTITIAL } from './fake-ads-sdk'

const ANDROID = {
  appId: 'ca-app-pub-1234567890123456~1234567890',
  bannerId: 'ca-app-pub-1234567890123456/1111111111',
  interstitialId: 'ca-app-pub-1234567890123456/2222222222',
}
const EMPTY = { appId: '', bannerId: '', interstitialId: '' }
const extraOf = (over: Record<string, unknown> = {}) => ({
  enabled: true,
  android: ANDROID,
  ios: EMPTY,
  policy: {},
  debug: {},
  appIdIsSample: { android: false, ios: true },
  ...over,
})
const RECT = { x: 0, y: 600, width: 360, height: 50 }

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

describe('host ads service', () => {
  let sdk: FakeAdsSdk
  let events: AdsEvent[]
  let clock: number
  let timers: { run: () => void; at: number }[]
  let audioPlaying: boolean
  let overlay: BannerOverlayState

  const make = (over: Partial<AdsServiceOptions> = {}) => {
    const created = createAdsService({
      sdk,
      extra: extraOf(),
      platform: 'android',
      development: false,
      isAudioPlaying: () => audioPlaying,
      emit: (e) => events.push(e),
      now: () => clock,
      setTimer: (run, ms) => {
        const t = { run, at: clock + ms }
        timers.push(t)
        return t
      },
      clearTimer: (t) => {
        timers = timers.filter((x) => x !== t)
      },
      ...over,
    })
    created.handle.subscribeBanner((s) => {
      overlay = s
    })
    return created
  }

  const advance = (ms: number) => {
    clock += ms
    const due = timers.filter((t) => t.at <= clock)
    timers = timers.filter((t) => t.at > clock)
    for (const t of due) t.run()
  }

  beforeEach(() => {
    sdk = new FakeAdsSdk()
    events = []
    clock = 1_000_000
    timers = []
    audioPlaying = false
  })

  describe('status', () => {
    it('answers the reason per configuration, with no side effect', () => {
      expect(make().service.status()).toMatchObject({ reason: 'ok', available: { banner: true, interstitial: true } })
      expect(make({ extra: extraOf({ enabled: false }) }).service.status()).toMatchObject({ reason: 'switch_off', available: { banner: false, interstitial: false } })
      expect(make({ extra: extraOf({ android: EMPTY, appIdIsSample: { android: true, ios: true } }) }).service.status()).toMatchObject({ reason: 'no_ids' })
      expect(make({ sdk: null }).service.status()).toMatchObject({ reason: 'platform', available: { banner: false, interstitial: false } })
      expect(sdk.calls).toEqual([])
    })

    it('per format: a missing interstitial id leaves the banner available', () => {
      const s = make({ extra: extraOf({ android: { ...ANDROID, interstitialId: '' } }) }).service.status()
      expect(s).toMatchObject({ reason: 'ok', available: { banner: true, interstitial: false } })
    })

    it('a sample app id in release → nothing available', () => {
      const s = make({ extra: extraOf({ appIdIsSample: { android: true, ios: true } }) }).service.status()
      expect(s).toMatchObject({ reason: 'no_ids', available: { banner: false, interstitial: false } })
    })

    it('development: available with empty ids, and only the test ids reach the SDK', async () => {
      const { service, handle } = make({ development: true, extra: extraOf({ android: EMPTY, appIdIsSample: { android: true, ios: true } }) })
      expect(service.status()).toMatchObject({ reason: 'ok', development: true, available: { banner: true, interstitial: true } })
      await service.prepare()
      service.setBanner({ seq: 1, visible: true, rect: RECT })
      expect(overlay).toMatchObject({ mounted: true, unitId: TEST_BANNER })
      await service.preloadInterstitial()
      expect(sdk.interstitials[0]!.unitId).toBe(TEST_INTERSTITIAL)
      handle.dispose()
    })

    it('development with real ids still uses the test ids', async () => {
      const { service } = make({ development: true })
      await service.prepare()
      service.setBanner({ seq: 1, visible: true, rect: RECT })
      expect(overlay.unitId).toBe(TEST_BANNER)
    })

    it('passes the raw policy overrides', () => {
      expect(make({ extra: extraOf({ policy: { thresholdUsedDays: 1 } }) }).service.status().policy).toEqual({ thresholdUsedDays: 1 })
    })
  })

  describe('prepare', () => {
    it('runs consent, then configuration, initialize, then mute, in order', async () => {
      const { service } = make()
      const consent = await service.prepare()
      expect(sdk.calls).toEqual([
        'requestInfoUpdate',
        'loadAndShowConsentFormIfRequired',
        'setRequestConfiguration',
        'initialize',
        'setAppMuted:true',
      ])
      expect(sdk.requestConfigurations).toEqual([{ maxAdContentRating: 'G', tagForChildDirectedTreatment: false, tagForUnderAgeOfConsent: false }])
      expect(consent).toMatchObject({ status: 'not_required', canRequestAds: true, personalised: true, tracking: 'not_applicable' })
    })

    it('does not initialise without canRequestAds', async () => {
      sdk.info = { status: 'REQUIRED', canRequestAds: false, privacyOptionsRequirementStatus: 'REQUIRED' }
      const { service } = make()
      const consent = await service.prepare()
      expect(sdk.calls).not.toContain('initialize')
      expect(consent.canRequestAds).toBe(false)
    })

    it('offline → no SDK call', async () => {
      sdk.network = 'offline'
      const { service } = make()
      await service.prepare()
      expect(sdk.calls).toEqual([])
    })

    it('switch off or no module → no SDK call', async () => {
      await make({ extra: extraOf({ enabled: false }) }).service.prepare()
      expect(sdk.calls).toEqual([])
      await expect(make({ sdk: null }).service.prepare()).resolves.toMatchObject({ canRequestAds: false })
    })

    it('a thrown SDK error is answered as a state', async () => {
      sdk.requestInfoFails = true
      sdk.info = { status: 'UNKNOWN', canRequestAds: false, privacyOptionsRequirementStatus: 'UNKNOWN' }
      const { service } = make()
      await expect(service.prepare()).resolves.toMatchObject({ canRequestAds: false })
      sdk.requestInfoFails = false
      sdk.initializeFails = true
      sdk.info = { status: 'NOT_REQUIRED', canRequestAds: true, privacyOptionsRequirementStatus: 'NOT_REQUIRED' }
      await expect(service.prepare()).resolves.toMatchObject({ canRequestAds: true })
    })

    it('runs one at a time', async () => {
      const { service } = make()
      const [a, b] = [service.prepare(), service.prepare()]
      expect(a).toBe(b)
      await a
      expect(sdk.calls.filter((c) => c === 'requestInfoUpdate')).toHaveLength(1)
    })
  })

  describe('setBanner', () => {
    it('validates its arguments', async () => {
      const { service } = make()
      for (const bad of [
        null,
        {},
        { seq: -1, visible: false },
        { seq: 1.5, visible: false },
        { seq: 1, visible: 'yes' },
        { seq: 1, visible: true },
        { seq: 1, visible: true, rect: { ...RECT, x: Number.NaN } },
        { seq: 1, visible: true, rect: { ...RECT, y: -1 } },
        { seq: 1, visible: true, rect: { ...RECT, width: Number.POSITIVE_INFINITY } },
        { seq: 1, visible: true, rect: { ...RECT, height: 48 } },
        { seq: 1, visible: true, rect: { ...RECT, height: 52 } },
      ]) {
        expect(() => service.setBanner(bad)).toThrow(expect.objectContaining({ code: 'INVALID_ARGUMENT' }))
      }
      expect(service.setBanner({ seq: 1, visible: true, rect: { ...RECT, height: 49 } })).toEqual({ applied: true })
    })

    it('mounts after consent; a hide raises minSeq so older messages are ignored', async () => {
      const { service } = make()
      service.setBanner({ seq: 1, visible: true, rect: RECT })
      expect(overlay.mounted).toBe(false) // no canRequestAds yet
      await service.prepare()
      expect(overlay).toMatchObject({ mounted: true, rect: RECT, nonPersonalised: false })
      expect(service.setBanner({ seq: 3, visible: false })).toEqual({ applied: true })
      expect(overlay.mounted).toBe(false)
      expect(service.setBanner({ seq: 2, visible: true, rect: RECT })).toEqual({ applied: false })
      expect(service.setBanner({ seq: 3, visible: true, rect: RECT })).toEqual({ applied: false })
      expect(overlay.mounted).toBe(false)
      expect(service.setBanner({ seq: 4, visible: true, rect: RECT })).toEqual({ applied: true })
      expect(overlay.mounted).toBe(true)
      expect(events).toContainEqual({ kind: 'banner', state: 'hidden' })
    })

    it('narrower than 320, offline, no consent, inactive app or keyboard → nothing mounted, remembered', async () => {
      const { service, handle } = make()
      await service.prepare()
      service.setBanner({ seq: 1, visible: true, rect: { ...RECT, width: 319 } })
      expect(overlay.mounted).toBe(false)
      service.setBanner({ seq: 2, visible: true, rect: RECT })
      expect(overlay.mounted).toBe(true)

      sdk.setNetwork('offline')
      expect(overlay.mounted).toBe(false)
      sdk.setNetwork('online')
      expect(overlay.mounted).toBe(true)

      handle.setAppActive(false)
      expect(overlay.mounted).toBe(false)
      handle.setAppActive(true)
      expect(overlay.mounted).toBe(true)

      handle.setKeyboardShown(true)
      expect(overlay.mounted).toBe(false)
      handle.setKeyboardShown(false)
      expect(overlay.mounted).toBe(true)
    })

    it('starts offline → mounts when the network returns (T025)', async () => {
      const { service } = make()
      await service.prepare()
      sdk.setNetwork('offline')
      service.setBanner({ seq: 1, visible: true, rect: RECT })
      expect(overlay.mounted).toBe(false)
      sdk.setNetwork('online')
      expect(overlay.mounted).toBe(true)
    })

    it('hideForNavigation unmounts and makes a late visible message stale (T025)', async () => {
      const { service, handle } = make()
      await service.prepare()
      service.setBanner({ seq: 5, visible: true, rect: RECT })
      expect(overlay.mounted).toBe(true)
      handle.hideForNavigation()
      expect(overlay.mounted).toBe(false)
      expect(service.setBanner({ seq: 5, visible: true, rect: RECT })).toEqual({ applied: false })
      expect(overlay.mounted).toBe(false)
      expect(service.setBanner({ seq: 6, visible: true, rect: RECT })).toEqual({ applied: true })
      expect(overlay.mounted).toBe(true)
    })

    it('a navigation hide tells the page even when nothing was mounted yet, so it can declare the slot again', async () => {
      const { service, handle } = make()
      service.setBanner({ seq: 1, visible: true, rect: RECT }) // waiting for consent: not mounted
      events = []
      handle.hideForNavigation()
      expect(events).toEqual([{ kind: 'banner', state: 'hidden' }])
      events = []
      handle.hideForNavigation() // nothing requested any more: silent
      expect(events).toEqual([])
      await service.prepare()
      service.setBanner({ seq: 2, visible: true, rect: RECT })
      expect(overlay.mounted).toBe(true)
    })

    it('keyboard / background release re-mounts only the latest request, and a newer hide cancels it (T025)', async () => {
      const { service, handle } = make()
      await service.prepare()
      service.setBanner({ seq: 1, visible: true, rect: RECT })
      handle.setKeyboardShown(true)
      // A message sent before the keyboard and delivered late is stale.
      expect(service.setBanner({ seq: 1, visible: true, rect: { ...RECT, y: 10 } })).toEqual({ applied: false })
      service.setBanner({ seq: 2, visible: true, rect: { ...RECT, y: 20 } })
      expect(overlay.mounted).toBe(false)
      handle.setKeyboardShown(false)
      expect(overlay).toMatchObject({ mounted: true, rect: { ...RECT, y: 20 } })

      handle.setAppActive(false)
      service.setBanner({ seq: 3, visible: false })
      handle.setAppActive(true)
      expect(overlay.mounted).toBe(false)
    })

    it('a failed banner starts the retry wait: 60 s, 120 s … capped at 30 min; success resets (T011 / T025)', async () => {
      const { service, handle } = make()
      await service.prepare()
      service.setBanner({ seq: 1, visible: true, rect: RECT })
      const waits: number[] = []
      for (let i = 0; i < 7; i++) {
        handle.reportBanner('failed')
        expect(overlay.mounted).toBe(false)
        const due = timers[timers.length - 1]!.at - clock
        waits.push(due)
        advance(due - 1)
        expect(overlay.mounted).toBe(false)
        advance(1)
        expect(overlay.mounted).toBe(true)
      }
      expect(waits).toEqual([60_000, 120_000, 240_000, 480_000, 960_000, 1_800_000, 1_800_000])
      handle.reportBanner('loaded')
      handle.reportBanner('failed')
      expect(timers[timers.length - 1]!.at - clock).toBe(60_000)
      expect(events).toContainEqual({ kind: 'banner', state: 'loaded' })
      expect(events).toContainEqual({ kind: 'banner', state: 'failed' })
    })

    it('offline does not consume the wait', async () => {
      const { service, handle } = make()
      await service.prepare()
      service.setBanner({ seq: 1, visible: true, rect: RECT })
      sdk.setNetwork('offline')
      advance(10 * 60_000)
      sdk.setNetwork('online')
      handle.reportBanner('failed')
      expect(timers[timers.length - 1]!.at - clock).toBe(60_000)
    })

    it('no targeting: personalised → only requestNonPersonalizedAdsOnly false; refused or unknown → true', async () => {
      const a = make()
      await a.service.prepare()
      a.service.setBanner({ seq: 1, visible: true, rect: RECT })
      expect(overlay.nonPersonalised).toBe(false)
      await a.service.preloadInterstitial()
      expect(sdk.interstitials[0]!.options).toEqual({ requestNonPersonalizedAdsOnly: false })

      sdk = new FakeAdsSdk()
      sdk.info = { status: 'OBTAINED', canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' }
      sdk.personalised = false
      const b = make()
      await b.service.prepare()
      b.service.setBanner({ seq: 1, visible: true, rect: RECT })
      expect(overlay.nonPersonalised).toBe(true)
      await b.service.preloadInterstitial()
      expect(sdk.interstitials[0]!.options).toEqual({ requestNonPersonalizedAdsOnly: true })
    })
  })

  describe('consent (US2, T034)', () => {
    it('iOS: the tracking prompt only when not determined, after the form, once', async () => {
      sdk.tracking = 'not_determined'
      const { service } = make({ platform: 'ios', extra: extraOf({ ios: ANDROID, appIdIsSample: { android: true, ios: false } }) })
      const consent = await service.prepare()
      const form = sdk.calls.indexOf('loadAndShowConsentFormIfRequired')
      const ask = sdk.calls.indexOf('requestTracking')
      expect(form).toBeGreaterThanOrEqual(0)
      expect(ask).toBeGreaterThan(form)
      expect(ask).toBeLessThan(sdk.calls.indexOf('initialize'))
      expect(consent.tracking).toBe('granted')
      sdk.tracking = 'not_determined'
      await service.prepare()
      expect(sdk.calls.filter((c) => c === 'requestTracking')).toHaveLength(1)
    })

    it('iOS: an answered prompt is never asked again', async () => {
      sdk.tracking = 'denied'
      const { service } = make({ platform: 'ios', extra: extraOf({ ios: ANDROID, appIdIsSample: { android: true, ios: false } }) })
      expect((await service.prepare()).tracking).toBe('denied')
      expect(sdk.calls).not.toContain('requestTracking')
    })

    it('Android: never asks for tracking', async () => {
      sdk.tracking = 'not_determined'
      await make().service.prepare()
      expect(sdk.calls).not.toContain('requestTracking')
      expect(sdk.calls).not.toContain('trackingStatus')
    })

    it('personalised comes from the user choices', async () => {
      sdk.info = { status: 'OBTAINED', canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' }
      sdk.personalised = false
      expect((await make().service.prepare()).personalised).toBe(false)
      sdk.personalised = true
      expect((await make().service.prepare()).personalised).toBe(true)
    })

    it('privacy options: only when required', async () => {
      const a = make()
      await a.service.prepare()
      await a.service.showPrivacyOptions()
      expect(sdk.calls).not.toContain('showPrivacyOptionsForm')

      sdk = new FakeAdsSdk()
      sdk.info = { status: 'OBTAINED', canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' }
      sdk.afterPrivacyForm = { status: 'OBTAINED', canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' }
      const b = make()
      await b.service.prepare()
      sdk.personalised = false
      const after = await b.service.showPrivacyOptions()
      expect(sdk.calls).toContain('showPrivacyOptionsForm')
      expect(after.personalised).toBe(false)
    })

    it('debug geography and test devices only in development', async () => {
      await make({ extra: extraOf({ debug: { geography: 'eea' } }), testDeviceIdentifiers: ['DEV'] }).service.prepare()
      expect(sdk.requestInfoOptions[0]).toEqual({})
      sdk = new FakeAdsSdk()
      await make({ development: true, extra: extraOf({ debug: { geography: 'eea' } }), testDeviceIdentifiers: ['DEV'] }).service.prepare()
      expect(sdk.requestInfoOptions[0]).toEqual({ debugGeography: 'eea', testDeviceIdentifiers: ['DEV'] })
    })

    it('a consent form that fails to load leaves canRequestAds false and makes no request', async () => {
      sdk.info = { status: 'REQUIRED', canRequestAds: false, privacyOptionsRequirementStatus: 'UNKNOWN' }
      sdk.formFails = true
      const { service } = make()
      const consent = await service.prepare()
      expect(consent.canRequestAds).toBe(false)
      service.setBanner({ seq: 1, visible: true, rect: RECT })
      expect(overlay.mounted).toBe(false)
      expect(await service.preloadInterstitial()).toEqual({ state: 'unavailable' })
      expect(sdk.requests).toEqual([])
    })

    it('every consent change emits a consent event', async () => {
      sdk.info = { status: 'REQUIRED', canRequestAds: false, privacyOptionsRequirementStatus: 'REQUIRED' }
      sdk.afterForm = { status: 'OBTAINED', canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' }
      await make().service.prepare()
      const consentEvents = events.filter((e) => e.kind === 'consent')
      expect(consentEvents).toHaveLength(1)
      expect(consentEvents[0]).toMatchObject({ consent: { status: 'obtained', canRequestAds: true, privacyOptionsRequired: true } })
    })
  })

  describe('interstitial (US3, T040)', () => {
    const ready = async () => {
      const created = make()
      await created.service.prepare()
      expect(await created.service.preloadInterstitial()).toEqual({ state: 'loading' })
      sdk.interstitials[0]!.fire('loaded')
      return created
    }

    it('preload answers ready / loading / waiting / offline / unavailable', async () => {
      expect(await make({ extra: extraOf({ android: { ...ANDROID, interstitialId: '' } }) }).service.preloadInterstitial()).toEqual({ state: 'unavailable' })
      const { service } = make()
      expect(await service.preloadInterstitial()).toEqual({ state: 'unavailable' }) // before consent / init
      await service.prepare()
      sdk.network = 'offline'
      expect(await service.preloadInterstitial()).toEqual({ state: 'offline' })
      sdk.network = 'online'
      expect(await service.preloadInterstitial()).toEqual({ state: 'loading' })
      expect(await service.preloadInterstitial()).toEqual({ state: 'loading' })
      sdk.interstitials[0]!.fire('error')
      expect(await service.preloadInterstitial()).toEqual({ state: 'waiting' })
      advance(60_000)
      expect(await service.preloadInterstitial()).toEqual({ state: 'loading' })
      sdk.interstitials[1]!.fire('loaded')
      expect(await service.preloadInterstitial()).toEqual({ state: 'ready' })
      expect(sdk.interstitials).toHaveLength(2)
      expect(events).toContainEqual({ kind: 'interstitial', state: 'failed' })
      expect(events).toContainEqual({ kind: 'interstitial', state: 'ready' })
    })

    it('an ad loaded more than 55 min ago is dropped and loaded again', async () => {
      const { service } = await ready()
      advance(54 * 60_000)
      expect(await service.preloadInterstitial()).toEqual({ state: 'ready' })
      advance(2 * 60_000)
      expect(await service.preloadInterstitial()).toEqual({ state: 'loading' })
      expect(sdk.interstitials[0]!.destroyed).toBe(true)
      expect(sdk.interstitials).toHaveLength(2)
    })

    it('show is refused at once: not loaded, audio, background, unavailable', async () => {
      expect(await make({ extra: extraOf({ enabled: false }) }).service.showInterstitial()).toEqual({ shown: false, reason: 'unavailable' })
      const fresh = make()
      await fresh.service.prepare()
      expect(await fresh.service.showInterstitial()).toEqual({ shown: false, reason: 'not_loaded' })

      const { service, handle } = await ready()
      audioPlaying = true
      expect(await service.showInterstitial()).toEqual({ shown: false, reason: 'audio' })
      audioPlaying = false
      handle.setAppActive(false)
      expect(await service.showInterstitial()).toEqual({ shown: false, reason: 'background' })
      expect(sdk.interstitials[0]!.shows).toBe(0)
    })

    it('hides the banner, shows the ad and answers shown on close; the banner returns', async () => {
      const { service } = await ready()
      service.setBanner({ seq: 1, visible: true, rect: RECT })
      expect(overlay.mounted).toBe(true)
      const result = service.showInterstitial()
      await flush()
      expect(overlay.mounted).toBe(false)
      expect(sdk.interstitials[0]!.shows).toBe(1)
      sdk.interstitials[0]!.fire('closed')
      await expect(result).resolves.toEqual({ shown: true })
      expect(events).toContainEqual({ kind: 'interstitial', state: 'closed' })
      expect(overlay.mounted).toBe(true)
      // Consumed: the next show has nothing loaded.
      expect(await service.showInterstitial()).toEqual({ shown: false, reason: 'not_loaded' })
    })

    it('a show failure answers not_loaded', async () => {
      const { service } = await ready()
      sdk.interstitials[0]!.showFails = true
      await expect(service.showInterstitial()).resolves.toEqual({ shown: false, reason: 'not_loaded' })
    })
  })

  describe('iOS without its ids (US5, T049)', () => {
    const iosEmpty = extraOf({ ios: EMPTY, appIdIsSample: { android: false, ios: true } })

    it('release → no_ids; development → test ids', async () => {
      expect(make({ platform: 'ios', extra: iosEmpty }).service.status()).toMatchObject({ reason: 'no_ids', available: { banner: false, interstitial: false } })
      const dev = make({ platform: 'ios', extra: iosEmpty, development: true })
      expect(dev.service.status()).toMatchObject({ reason: 'ok', available: { banner: true, interstitial: true } })
      await dev.service.prepare()
      dev.service.setBanner({ seq: 1, visible: true, rect: RECT })
      expect(overlay.unitId).toBe(TEST_BANNER)
    })

    it('Android availability is unaffected by empty iOS ids', () => {
      expect(make({ platform: 'android', extra: iosEmpty }).service.status()).toMatchObject({ reason: 'ok', available: { banner: true, interstitial: true } })
    })
  })
})
