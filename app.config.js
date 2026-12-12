/**
 * Spec 023 (contracts/ads-config.md): Expo reads this file with `app.json`'s `expo` object as `config`. It adds what the
 * phone's ads need at BUILD time and leaves every other key of `app.json` untouched:
 *   - the `react-native-google-mobile-ads` plugin with the AdMob app ids (an empty or malformed id → Google's public
 *     sample app id, so the SDK finds an id at start and never crashes; that platform's ads then stay off);
 *   - `extra.ads` for the host (`host/ads-service.ts`).
 * The ids and the switch live in `source/app/platforms/native/ads/ads.config.json` (committed with `enabled: false`).
 */
const fs = require('node:fs')
const path = require('node:path')

const ADS_CONFIG_PATH = path.join(__dirname, 'source/app/platforms/native/ads/ads.config.json')

/** Google's public sample app ids (documented in the AdMob quick start). */
const SAMPLE_APP_IDS = {
  android: 'ca-app-pub-3940256099942544~3347511713',
  ios: 'ca-app-pub-3940256099942544~1458002511',
}

const APP_ID_RE = /^ca-app-pub-\d{16}~\d{10}$/
const UNIT_ID_RE = /^ca-app-pub-\d{16}\/\d{10}$/

/** Google's recommended SKAdNetwork identifiers for AdMob (refresh from Google's iOS docs before an iOS release). */
const SK_AD_NETWORK_ITEMS = [
  'cstr6suwn9.skadnetwork', '4fzdc2evr5.skadnetwork', '2fnua5tdw4.skadnetwork', 'ydx93a7ass.skadnetwork',
  'p78axxw29g.skadnetwork', 'v72qych5uu.skadnetwork', 'ludvb6z3bs.skadnetwork', 'cp8zw746q7.skadnetwork',
  '3sh42y64q3.skadnetwork', 'c6k4g5qg8m.skadnetwork', 's39g8k73mm.skadnetwork', 'wg4vff78zm.skadnetwork',
  '3qy4746246.skadnetwork', 'f38h382jlk.skadnetwork', 'hs6bdukanm.skadnetwork', 'mlmmfzh3r3.skadnetwork',
  'v4nxqhlyqp.skadnetwork', 'wzmmz9fp6w.skadnetwork', 'su67r6k2v3.skadnetwork', 'yclnxrl5pm.skadnetwork',
  't38b2kh725.skadnetwork', '7ug5zh24hu.skadnetwork', 'gta9lk7p23.skadnetwork', 'vutu7akeur.skadnetwork',
  'y5ghdn5j9k.skadnetwork', 'v9wttpbfk9.skadnetwork', 'n38lu8286q.skadnetwork', '47vhws6wlr.skadnetwork',
  'kbd757ywx3.skadnetwork', '9t245vhmpl.skadnetwork', 'a2p9lx4jpn.skadnetwork', '22mmun2rn5.skadnetwork',
  '44jx6755aq.skadnetwork', 'k674qkevps.skadnetwork', '4468km3ulz.skadnetwork', '2u9pt9hc89.skadnetwork',
  '8s468mfl3y.skadnetwork', 'klf5c3l5u5.skadnetwork', 'ppxm28t8ap.skadnetwork', 'kbmxgpxpgc.skadnetwork',
  'uw77j35x4d.skadnetwork', '578prtvx9j.skadnetwork', '4dzt52r2t5.skadnetwork', 'tl55sbb4fm.skadnetwork',
  'c3frkrj4fj.skadnetwork', 'e5fvkxwrpn.skadnetwork', '8c4e2ghe7u.skadnetwork', '3rd42ekr43.skadnetwork',
  '97r2b46745.skadnetwork', '3qcr597p9d.skadnetwork',
]

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function idOrEmpty(value, re) {
  return typeof value === 'string' && re.test(value.trim()) ? value.trim() : ''
}

function platformIds(raw) {
  const o = isObject(raw) ? raw : {}
  return {
    appId: idOrEmpty(o.appId, APP_ID_RE),
    bannerId: idOrEmpty(o.bannerId, UNIT_ID_RE),
    interstitialId: idOrEmpty(o.interstitialId, UNIT_ID_RE),
  }
}

/** Reads and validates `ads.config.json`; a missing or unreadable file means ads off with no ids. */
function readAdsConfig(file = ADS_CONFIG_PATH) {
  let raw = {}
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    raw = {}
  }
  if (!isObject(raw)) raw = {}
  const debug = isObject(raw.debug) ? raw.debug : {}
  return {
    enabled: raw.enabled === true,
    android: platformIds(raw.android),
    ios: platformIds(raw.ios),
    policy: isObject(raw.policy) ? raw.policy : {},
    debug: debug.geography === 'eea' || debug.geography === 'not_eea' ? { geography: debug.geography } : {},
  }
}

function withAds(config, ads = readAdsConfig()) {
  const appIdIsSample = { android: ads.android.appId === '', ios: ads.ios.appId === '' }
  const plugins = Array.isArray(config.plugins) ? [...config.plugins] : []
  plugins.push([
    'react-native-google-mobile-ads',
    {
      androidAppId: ads.android.appId || SAMPLE_APP_IDS.android,
      iosAppId: ads.ios.appId || SAMPLE_APP_IDS.ios,
      delayAppMeasurementInit: true,
      skAdNetworkItems: SK_AD_NETWORK_ITEMS,
    },
  ])
  return {
    ...config,
    plugins,
    extra: {
      ...(isObject(config.extra) ? config.extra : {}),
      ads: { ...ads, appIdIsSample },
    },
  }
}

/**
 * A new iOS build number on every `expo prebuild` (UTC YYYYMMDDHHmm), so an upload to App Store Connect never repeats
 * one. It overrides `ios.buildNumber` of app.json; the marketing version stays `expo.version`.
 */
function withBuildNumber(config, now = new Date()) {
  const buildNumber = now.toISOString().replace(/\D/g, '').slice(0, 12)
  return { ...config, ios: { ...(isObject(config.ios) ? config.ios : {}), buildNumber } }
}

module.exports = ({ config }) => withBuildNumber(withAds(config))
module.exports.withAds = withAds
module.exports.readAdsConfig = readAdsConfig
module.exports.SAMPLE_APP_IDS = SAMPLE_APP_IDS
module.exports.SK_AD_NETWORK_ITEMS = SK_AD_NETWORK_ITEMS
