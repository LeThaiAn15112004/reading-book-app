/**
 * Spec 023 T009 (research R18): the committed ad configuration. THE GATE: `enabled` stays `false` in the repository
 * until the release gate of specs/023-mobile-ads/quickstart.md is passed; turning ads on is one reviewed commit that
 * edits this test and the file together.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const file = path.join(__dirname, '..', 'ads', 'ads.config.json')

describe('ads.config.json', () => {
  const config = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>

  it('ads stay off until the release gate in specs/023-mobile-ads/quickstart.md', () => {
    expect(config.enabled, 'ads stay off until the release gate in specs/023-mobile-ads/quickstart.md').toBe(false)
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
