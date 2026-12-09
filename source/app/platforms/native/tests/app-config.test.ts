/**
 * Spec 023 T010 / T049 (contracts/ads-config.md): the root `app.config.js` run on the real `app.json`. It adds the ad
 * plugin (sample app ids when empty or malformed), the tracking plugin, the `vi` locale and `extra.ads`, and leaves
 * everything else as it was.
 */
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '../../../../..')
const require = createRequire(import.meta.url)

type Plugin = string | [string, Record<string, unknown>?]
type ExpoConfig = { plugins: Plugin[]; locales?: Record<string, unknown>; extra?: Record<string, unknown>; [k: string]: unknown }
type AdsConfig = Record<string, unknown>
const appConfig = require(path.join(root, 'app.config.js')) as ((args: { config: ExpoConfig }) => ExpoConfig) & {
  withAds: (config: ExpoConfig, ads?: AdsConfig) => ExpoConfig
  readAdsConfig: (file?: string) => AdsConfig
  TRACKING_PURPOSE_EN: string
  SK_AD_NETWORK_ITEMS: string[]
}

const appJson = () => (JSON.parse(readFileSync(path.join(root, 'app.json'), 'utf8')) as { expo: ExpoConfig }).expo
const pluginName = (p: Plugin) => (Array.isArray(p) ? p[0] : p)
const adsPlugin = (c: ExpoConfig) => c.plugins.find((p) => pluginName(p) === 'react-native-google-mobile-ads') as [string, Record<string, unknown>]

const ANDROID_APP = 'ca-app-pub-1234567890123456~1234567890'
const IOS_APP = 'ca-app-pub-6543210987654321~0987654321'
const UNIT = 'ca-app-pub-1234567890123456/1111111111'

/** Same normalisation as `readAdsConfig`, for an in-memory config. */
function adsOf(raw: Record<string, unknown>): AdsConfig {
  const fs = require('node:fs') as typeof import('node:fs')
  const os = require('node:os') as typeof import('node:os')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-config-'))
  const file = path.join(dir, 'ads.config.json')
  fs.writeFileSync(file, JSON.stringify(raw))
  try {
    return appConfig.readAdsConfig(file)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

describe('app.config.js', () => {
  it('keeps every existing plugin, in order, then adds the two ad plugins', () => {
    const input = appJson()
    const out = appConfig({ config: appJson() })
    expect(out.plugins.slice(0, input.plugins.length)).toEqual(input.plugins)
    expect(out.plugins.slice(input.plugins.length).map(pluginName)).toEqual(['react-native-google-mobile-ads', 'expo-tracking-transparency'])
  })

  it('leaves every other key of app.json untouched', () => {
    const input = appJson()
    const out = appConfig({ config: appJson() })
    for (const key of Object.keys(input)) {
      if (key === 'plugins' || key === 'extra' || key === 'locales') continue
      expect(out[key], key).toEqual(input[key])
    }
  })

  it('empty or malformed ids → Google sample app ids and appIdIsSample', () => {
    for (const ids of [
      { appId: '', bannerId: '', interstitialId: '' },
      { appId: 'xxx', bannerId: 'xxx', interstitialId: 'xxx' },
      { appId: 'ca-app-pub-123~456', bannerId: 'ca-app-pub-1234567890123456~1111111111', interstitialId: 7 },
    ]) {
      const out = appConfig.withAds(appJson(), adsOf({ enabled: false, android: ids, ios: ids, policy: {}, debug: {} }))
      const [, options] = adsPlugin(out)
      expect(options.androidAppId).toBe('ca-app-pub-3940256099942544~3347511713')
      expect(options.iosAppId).toBe('ca-app-pub-3940256099942544~1458002511')
      const ads = out.extra!.ads as Record<string, unknown>
      expect(ads.appIdIsSample).toEqual({ android: true, ios: true })
      expect(ads.android).toEqual({ appId: '', bannerId: '', interstitialId: '' })
    }
  })

  it('real ids pass through; unit ids must be ca-app-pub-<16>/<10>', () => {
    const out = appConfig.withAds(
      appJson(),
      adsOf({ enabled: true, android: { appId: ANDROID_APP, bannerId: UNIT, interstitialId: 'bad' }, ios: { appId: IOS_APP, bannerId: '', interstitialId: '' } }),
    )
    const [, options] = adsPlugin(out)
    expect(options.androidAppId).toBe(ANDROID_APP)
    expect(options.iosAppId).toBe(IOS_APP)
    const ads = out.extra!.ads as Record<string, Record<string, unknown>>
    expect(ads.android).toEqual({ appId: ANDROID_APP, bannerId: UNIT, interstitialId: '' })
    expect(ads.appIdIsSample).toEqual({ android: false, ios: false })
  })

  it('the ad plugin keeps measurement quiet until initialize and lists SKAdNetwork ids (iOS)', () => {
    const [, options] = adsPlugin(appConfig({ config: appJson() }))
    expect(options.delayAppMeasurementInit).toBe(true)
    expect(options.skAdNetworkItems).toEqual(appConfig.SK_AD_NETWORK_ITEMS)
    expect(appConfig.SK_AD_NETWORK_ITEMS).toContain('cstr6suwn9.skadnetwork')
    for (const id of appConfig.SK_AD_NETWORK_ITEMS) expect(id).toMatch(/^[a-z0-9]+\.skadnetwork$/)
  })

  it('the tracking plugin carries the English purpose string', () => {
    const out = appConfig({ config: appJson() })
    const tracking = out.plugins.find((p) => pluginName(p) === 'expo-tracking-transparency') as [string, Record<string, unknown>]
    expect(tracking[1].userTrackingPermission).toBe(appConfig.TRACKING_PURPOSE_EN)
    expect(appConfig.TRACKING_PURPOSE_EN).toMatch(/advertising identifier/)
  })

  it('the top-level locales map points vi at the ads locale file (not ios.locales)', () => {
    const out = appConfig({ config: appJson() })
    expect(out.locales).toEqual({ vi: './source/app/platforms/native/ads/locales/vi.json' })
    expect((out.ios as Record<string, unknown>).locales).toBeUndefined()
    const merged = appConfig({ config: { ...appJson(), locales: { fr: './fr.json' } } })
    expect(merged.locales).toEqual({ fr: './fr.json', vi: './source/app/platforms/native/ads/locales/vi.json' })
  })

  it('extra.ads holds enabled, android, ios, policy, debug and appIdIsSample', () => {
    const out = appConfig({ config: appJson() })
    const ads = out.extra!.ads as Record<string, unknown>
    expect(Object.keys(ads).sort()).toEqual(['android', 'appIdIsSample', 'debug', 'enabled', 'ios', 'policy'])
    const committed = JSON.parse(readFileSync(path.join(root, 'source/app/platforms/native/ads/ads.config.json'), 'utf8')) as { enabled: unknown }
    expect(ads.enabled).toBe(committed.enabled === true)
    const dbg = appConfig.withAds(appJson(), adsOf({ enabled: true, debug: { geography: 'eea' }, policy: { thresholdUsedDays: 1 } })).extra!.ads as Record<string, unknown>
    expect(dbg.debug).toEqual({ geography: 'eea' })
    expect(dbg.policy).toEqual({ thresholdUsedDays: 1 })
    const odd = appConfig.withAds(appJson(), adsOf({ enabled: 'yes', debug: { geography: 'mars' }, policy: [] })).extra!.ads as Record<string, unknown>
    expect(odd).toMatchObject({ enabled: false, debug: {}, policy: {} })
  })
})
