/**
 * The native banner over the WebView (spec 023 US1, `contracts/ads-host-service.md` "Banner overlay", research R6).
 *
 * The page reserves an empty 50 dp slot and tells the host its rectangle; the host service decides whether a banner is
 * mounted now (consent, availability, keyboard, background, hide-first sequence numbers). This view only follows that
 * decision: while `mounted` it draws ONE `BannerAd` at the slot's place, otherwise it renders nothing at all (unmounted,
 * never a transparent banner).
 *
 * It imports nothing from `react-native-google-mobile-ads`: the component comes from the `AdsSdk` port (`ads-sdk.ts`),
 * which is `null` in Expo Go, and then this view renders nothing.
 */
import { useEffect, useState } from 'react'
import { Keyboard, Platform, StyleSheet, Text, View } from 'react-native'

import type { AdsServiceHandle } from './ads-service'
import type { BannerOverlayState } from './ads-types'

/** The banner's fixed height (IAB 320 × 50). */
export const BANNER_HEIGHT = 50

export interface AdBannerOverlayProps {
  ads: AdsServiceHandle
  /** Where the WebView's top-left corner is inside the root view (the safe-area insets). */
  origin: { x: number; y: number }
}

export function AdBannerOverlay({ ads, origin }: AdBannerOverlayProps) {
  const [state, setState] = useState<BannerOverlayState>(() => ads.current())

  useEffect(() => ads.subscribeBanner(setState), [ads])

  // The keyboard covers the bottom of the screen: no banner while it is up (FR-010).
  useEffect(() => {
    const ios = Platform.OS === 'ios'
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => ads.setKeyboardShown(true))
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => ads.setKeyboardShown(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [ads])

  const BannerAd = ads.sdk?.BannerAd ?? null
  if (!state.mounted || !state.rect || !BannerAd || !ads.sdk || state.unitId === '') return null
  const { rect } = state
  return (
    <View
      pointerEvents="box-none"
      style={[styles.slot, { left: origin.x + rect.x, top: origin.y + rect.y, width: rect.width, height: BANNER_HEIGHT }]}
    >
      <BannerAd
        unitId={state.unitId}
        size={ads.sdk.BannerAdSize.BANNER}
        requestOptions={{ requestNonPersonalizedAdsOnly: state.nonPersonalised }}
        onAdLoaded={() => ads.reportBanner('loaded')}
        onAdFailedToLoad={() => ads.reportBanner('failed')}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  slot: { position: 'absolute', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
})

/**
 * Development-only M0 harness (spec 023 T022; `EXPO_PUBLIC_ADS_M0=1` in a development build). It checks on a device that
 * the SDK loads a test banner and a test interstitial, with Google's test ids, before any product code relies on it.
 * Never reached in a release build: the caller gates it on `__DEV__`.
 */
export function AdsM0Harness({ ads, bottom }: { ads: AdsServiceHandle; bottom: number }) {
  const sdk = ads.sdk
  const [report, setReport] = useState<string[]>([])

  useEffect(() => {
    if (!sdk) return
    const log = (line: string) => setReport((lines) => [...lines, `${new Date().toISOString().slice(11, 19)} ${line}`])
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const interstitial = sdk.createInterstitial(sdk.testIds.interstitial, { requestNonPersonalizedAdsOnly: true })
    void (async () => {
      try {
        const info = await sdk.consent.requestInfoUpdate({})
        log(`consent info: ${info.status}, canRequestAds ${String(info.canRequestAds)}`)
        const after = await sdk.consent.loadAndShowConsentFormIfRequired()
        log(`consent after form: ${after.status}`)
        await sdk.initialize()
        log('SDK initialised')
      } catch (error) {
        log(`prepare failed: ${String(error)}`)
      }
      if (cancelled) return
      interstitial.onLoaded(() => log('interstitial loaded'))
      interstitial.onError(() => log('interstitial failed'))
      interstitial.onClosed(() => log('interstitial closed'))
      interstitial.load()
      timer = setTimeout(() => {
        void interstitial.show().then(
          () => log('interstitial shown'),
          (error: unknown) => log(`interstitial show failed: ${String(error)}`),
        )
      }, 10_000)
    })()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      interstitial.destroy()
    }
  }, [sdk])

  if (!sdk || !sdk.BannerAd) return null
  const BannerAd = sdk.BannerAd
  return (
    <View pointerEvents="box-none" style={[m0.wrap, { bottom }]}>
      <BannerAd
        unitId={sdk.testIds.banner}
        size={sdk.BannerAdSize.BANNER}
        requestOptions={{ requestNonPersonalizedAdsOnly: true }}
        onAdLoaded={() => setReport((lines) => [...lines, 'banner loaded'])}
        onAdFailedToLoad={(error: unknown) => setReport((lines) => [...lines, `banner failed: ${String(error)}`])}
      />
      <View style={m0.log}>
        {/* Development harness only: plain lines for the person running M0. */}
        {report.slice(-6).map((line, i) => (
          <Text key={i} style={m0.line}>
            {line}
          </Text>
        ))}
      </View>
    </View>
  )
}


const m0 = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  log: { backgroundColor: 'rgba(0,0,0,0.7)', padding: 4, alignSelf: 'stretch' },
  line: { color: '#fff', fontSize: 10 },
})
