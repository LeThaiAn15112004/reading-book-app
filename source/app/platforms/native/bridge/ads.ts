/**
 * The WebView side of the host service `ads` (spec 023, `specs/023-mobile-ads/contracts/host-ads-service.md`): typed
 * calls and the host event `ads`, on this page load's host client (set by `createMobileApi`). Every call answers a
 * state, never throws: without a host channel, or on an older host without the service, ads are simply unavailable.
 */
import type { AdsEvent, AdsStatus, BannerPlacement, ConsentState, PreloadState, ShowResult } from '../host/ads-types'
import { UNKNOWN_CONSENT } from '../host/ads-types'
import type { HostClient } from './host-client'

let client: HostClient | null = null
const listeners = new Set<(event: AdsEvent) => void>()
let unsubscribe: (() => void) | null = null

function isAdsEvent(value: unknown): value is AdsEvent {
  const kind = (value as { kind?: unknown } | null)?.kind
  return kind === 'banner' || kind === 'interstitial' || kind === 'consent'
}

/** Installed by `createMobileApi` with this page load's client (a reload replaces the subscription). */
export function setAdsHost(next: HostClient | null): void {
  unsubscribe?.()
  unsubscribe = null
  client = next
  if (next) {
    unsubscribe = next.onEvent('ads', (payload) => {
      if (!isAdsEvent(payload)) return
      for (const listener of [...listeners]) listener(payload)
    })
  }
}

const UNAVAILABLE_STATUS: AdsStatus = {
  available: { banner: false, interstitial: false },
  reason: 'platform',
  development: false,
  policy: {},
  consent: { ...UNKNOWN_CONSENT },
}

async function call<T>(method: string, args: unknown, fallback: T, timeoutMs?: number): Promise<T> {
  if (!client) return fallback
  try {
    return await client.call<T>('ads', method, args, timeoutMs === undefined ? undefined : { timeoutMs })
  } catch {
    return fallback
  }
}

export const adsBridge = {
  status: () => call<AdsStatus>('status', {}, UNAVAILABLE_STATUS),
  // The consent form waits for the reader's answer: no timeout.
  prepare: () => call<ConsentState>('prepare', {}, { ...UNKNOWN_CONSENT }, 0),
  setBanner(placement: BannerPlacement): void {
    void call('setBanner', placement, { applied: false })
  },
  preloadInterstitial: async (): Promise<PreloadState> => (await call<{ state: PreloadState }>('preloadInterstitial', {}, { state: 'unavailable' })).state,
  // Resolves when the ad closes: no timeout.
  showInterstitial: () => call<ShowResult>('showInterstitial', {}, { shown: false, reason: 'unavailable' }, 0),
  showPrivacyOptions: () => call<ConsentState>('showPrivacyOptions', {}, { ...UNKNOWN_CONSENT }, 0),
  onEvent(listener: (event: AdsEvent) => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}
