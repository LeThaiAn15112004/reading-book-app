/**
 * Spec 023 T009 (research R18): the committed ad configuration. THE GATE: ads were turned on by the user's decision on
 * 2026-12-09 (023 closed). The committed file must therefore ship what a release needs: the switch on, the real
 * AdMob ids (never Google's sample / test ids), the default policy (no shortened threshold left from a device run) and
 * no debug geography. Turning ads off again is one reviewed commit that edits this test and the file together.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const file = path.join(__dirname, '..', 'ads', 'ads.config.json')

describe('ads.config.json', () => {
  const config = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>

  it('ads are on in the repository (decision of 2026-12-09, specs/023-mobile-ads/quickstart.md)', () => {
    expect(config.enabled).toBe(true)
  })

  it('ships the real AdMob ids, never the sample / test ones', () => {
    const SAMPLE_PUBLISHER = 'ca-app-pub-3940256099942544'
    for (const platform of ['android', 'ios']) {
      const ids = config[platform] as Record<string, string>
      expect(ids.appId, `${platform}.appId`).toMatch(/^ca-app-pub-\d{16}~\d{10}$/)
      expect(ids.bannerId, `${platform}.bannerId`).toMatch(/^ca-app-pub-\d{16}\/\d{10}$/)
      expect(ids.interstitialId, `${platform}.interstitialId`).toMatch(/^ca-app-pub-\d{16}\/\d{10}$/)
      for (const value of Object.values(ids)) expect(value.startsWith(SAMPLE_PUBLISHER), `${platform}: ${value}`).toBe(false)
    }
  })

  it('keeps the default policy and no debug geography (device-run overrides stay local)', () => {
    expect(config.policy).toEqual({})
    expect(config.debug).toEqual({})
  })

  it('has every key of contracts/ads-config.md', () => {
    expect(Object.keys(config).sort()).toEqual(['android', 'debug', 'enabled', 'ios', 'policy'])
    for (const platform of ['android', 'ios']) {
      const ids = config[platform] as Record<string, unknown>
      expect(Object.keys(ids).sort()).toEqual(['appId', 'bannerId', 'interstitialId'])
      for (const value of Object.values(ids)) expect(typeof value).toBe('string')
    }
    expect(typeof config.policy).toBe('object')
    expect(typeof config.debug).toBe('object')
  })

  it('the Vietnamese tracking purpose string is an iOS Info.plist key', () => {
    const vi = JSON.parse(readFileSync(path.join(__dirname, '..', 'ads', 'locales', 'vi.json'), 'utf8')) as { ios?: Record<string, string> }
    expect(vi.ios?.NSUserTrackingUsageDescription).toMatch(/quảng cáo/)
    expect(vi.ios?.NSUserTrackingUsageDescription).not.toMatch(/\bbạn\b/i)
  })
})
