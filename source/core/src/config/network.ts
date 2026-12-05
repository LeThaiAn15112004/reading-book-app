/**
 * Spec 021 (research R1–R4, R10): the limits of working without a network connection, in one place.
 *
 * Every number here comes from the spec: 15 s without a response and 30 s without data end a download (FR-004), the
 * app re-checks about every 30 s while it is offline because of a failure (FR-002), a change must hold for 2 s before
 * it is shown (edge case "flaps"), and a URL / cloud import gets at most 3 download attempts (FR-006).
 */

/** No response headers for this long → the request has failed (`no-response`, FR-004). */
export const NO_RESPONSE_LIMIT_MS = 15_000
/** No body data for this long during a download → the connection was lost (`connection-lost`, FR-004). */
export const NO_DATA_LIMIT_MS = 30_000
/** Re-check interval while offline because of a network failure and the OS still says online (FR-002). */
export const RECHECK_INTERVAL_MS = 30_000
/** A connectivity change is shown only after it has held this long (edge case "flaps"). */
export const STEADY_MS = 2_000
/** One reachability check gives up after this long (FR-002: a short check). */
export const REACHABILITY_TIMEOUT_MS = 5_000
/** A request still without headers after this long starts its reachability check early, so the verdict is ready at 15 s. */
export const REACHABILITY_START_AFTER_MS = 10_000
/** Download attempts of one URL / cloud import, the first included (FR-006, clarification 3). */
export const MAX_DOWNLOAD_ATTEMPTS = 3
/** How often Main reads the operating system's online signal (a local call, no traffic). */
export const OS_POLL_MS = 2_000
/** The connection notice closes itself after this long (FR-015). */
export const NOTICE_DISMISS_MS = 6_000
/** The most URL / cloud jobs Desktop keeps across launches (FR-013). */
export const MAX_KEPT_NETWORK_JOBS = 200

/**
 * The reachability check's endpoints (FR-002, research R2): hosts the app already contacts for its own features
 * (translation models, OneDrive). The check is a bare `HEAD` — no credentials, no headers, no query, no body — so it
 * carries no user, book or account data. Any HTTP response means "the internet is reachable".
 */
export const CONNECTIVITY_CHECK_URLS = ['https://huggingface.co/', 'https://graph.microsoft.com/'] as const
