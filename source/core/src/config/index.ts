export {
  SUPPORTED_FORMATS,
  SUPPORTED_EXTENSIONS,
  resolveFormatFromExtension,
  isSupportedExtension,
} from './formats.js';
export type { FormatDescriptor } from './formats.js';

export { THEME_TOKENS, getThemeTokens } from './theme.js';
export type { ThemeTokenName, ThemeTokens } from './theme.js';

export { defaultFeatures, features } from './features.js';
export type { FeatureFlags } from './features.js';

export {
  GOOGLE_BOOK_SYNC_SCOPES,
  parseGoogleOAuthClientConfig,
} from './google-oauth.js';
export type {
  GoogleOAuthClientConfig,
  GoogleOAuthClientType,
} from './google-oauth.js';

export {
  OAUTH_CUSTOM_SCHEME,
  OAUTH_CALLBACK_PATH,
  OAUTH_REDIRECT_URI,
  GOOGLE_OAUTH_LOOPBACK_HOST,
  GOOGLE_OAUTH_LOOPBACK_PORT,
  GOOGLE_OAUTH_LOOPBACK_CALLBACK_PATH,
  GOOGLE_OAUTH_LOOPBACK_REDIRECT_URI,
} from './oauth-redirect.js';

export { PRIVACY_POLICY_URL, PLAY_STORE_URL, APP_STORE_URL, storePageUrl } from './app-links.js';

// Spec 021: working without a network connection
export {
  CONNECTIVITY_CHECK_URLS,
  MAX_DOWNLOAD_ATTEMPTS,
  MAX_KEPT_NETWORK_JOBS,
  NO_DATA_LIMIT_MS,
  NO_RESPONSE_LIMIT_MS,
  NOTICE_DISMISS_MS,
  OS_POLL_MS,
  REACHABILITY_START_AFTER_MS,
  REACHABILITY_TIMEOUT_MS,
  RECHECK_INTERVAL_MS,
  STEADY_MS,
} from './network.js';

// Spec 023: ads on the phone app (default policy numbers; no provider name, no id)
export { DEFAULT_AD_POLICY } from './ads.js';
export type { AdPolicy } from './ads.js';
