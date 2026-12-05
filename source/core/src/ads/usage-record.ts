/**
 * Spec 023 (data-model.md "AdUsageRecord", research R10): the phone's usage record — the threshold before any ad
 * (FR-017), the day banners really started (FR-018), foreground time and the interstitial cap (FR-014), and the slot
 * hint read before the first paint (FR-007, SC-002).
 *
 * Pure: `now` (ms epoch) and `today` (the LOCAL day, `YYYY-MM-DD`) are passed in. Every transition returns the SAME
 * object when nothing changed, so a caller can save only on change. Whatever goes wrong (a clock moved back, a damaged
 * stored value, cleared storage) can only ever make ads start later, never earlier.
 */
import type { AdPolicy } from '../config/ads.js'

export const AD_USAGE_STORAGE_KEY = 'readmate.adUsage.v1'

/** The longest foreground time one tick may add (a tick is ~30 s; a longer gap means the app was asleep). */
export const MAX_FOREGROUND_TICK_MS = 60_000

export interface AdUsageRecord {
  v: 1
  /** Local day of the first launch seen. Set once. */
  firstLaunchDay: string
  /** Distinct local days with a foreground (≥ 1). */
  usedDayCount: number
  /** The last counted day. */
  lastUsedDay: string
  /** The highest clock value ever seen (clock-backwards guard). */
  maxSeenAt: number
  /** The day the first banner actually loaded; the FR-018 wait starts here. */
  bannersStartedDay: string | null
  /** Total foreground time while the record existed. */
  foregroundMs: number
  /** `foregroundMs` when the last interstitial closed. */
  lastInterstitialAtForegroundMs: number | null
  /** Daily cap counter: the day it counts and its count (reset when the local day differs). */
  interstitialDay: string | null
  interstitialsToday: number
  /** Whether the slot was reserved the last time `status()` answered. */
  slotReservedHint: boolean
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/** A real calendar day written `YYYY-MM-DD`. */
export function isAdDay(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const m = DAY_RE.exec(value)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = new Date(Date.UTC(y, mo - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d
}

function dayNumber(day: string): number {
  const m = DAY_RE.exec(day)
  if (!m) return 0
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000)
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from)
}

/** The later of two days. */
export function laterDay(a: string, b: string): string {
  return daysBetween(a, b) > 0 ? b : a
}

/**
 * The latest day the record has seen: `today`, unless the clock was moved back, in which case the last counted day
 * (the day of the highest clock value seen). Elapsed days are measured to here, so a clock moved back never shortens
 * anything (FR-017).
 */
export function effectiveToday(record: AdUsageRecord, today: string): string {
  return laterDay(today, record.lastUsedDay)
}

export function createUsageRecord(now: number, today: string): AdUsageRecord {
  return {
    v: 1,
    firstLaunchDay: today,
    usedDayCount: 1,
    lastUsedDay: today,
    maxSeenAt: Number.isFinite(now) && now > 0 ? now : 0,
    bannersStartedDay: null,
    foregroundMs: 0,
    lastInterstitialAtForegroundMs: null,
    interstitialDay: null,
    interstitialsToday: 0,
    slotReservedHint: false,
  }
}

/**
 * The app came to the foreground (start, or return from the background). A clock moved back (`now < maxSeenAt`)
 * counts nothing and changes nothing; otherwise a new local day is counted once and `maxSeenAt` moves forward.
 */
export function onForeground(record: AdUsageRecord, now: number, today: string): AdUsageRecord {
  if (!Number.isFinite(now) || now < record.maxSeenAt || !isAdDay(today)) return record
  const newDay = daysBetween(record.lastUsedDay, today) > 0
  if (!newDay && now === record.maxSeenAt) return record
  return {
    ...record,
    maxSeenAt: now,
    ...(newDay ? { usedDayCount: record.usedDayCount + 1, lastUsedDay: today } : {}),
  }
}

/** Adds one tick of foreground time, clamped to 0 … 60 s. */
export function addForegroundTime(record: AdUsageRecord, ms: number): AdUsageRecord {
  const add = Number.isFinite(ms) ? Math.round(Math.min(Math.max(ms, 0), MAX_FOREGROUND_TICK_MS)) : 0
  if (add === 0) return record
  return { ...record, foregroundMs: record.foregroundMs + add }
}

/** FR-017: enough distinct days used AND enough days since the first launch. */
export function thresholdPassed(record: AdUsageRecord, policy: AdPolicy, today: string): boolean {
  if (record.usedDayCount < policy.thresholdUsedDays) return false
  return daysBetween(record.firstLaunchDay, effectiveToday(record, today)) >= policy.thresholdElapsedDays
}

/** FR-018: the day the first banner really loaded. Set once. */
export function markBannersStarted(record: AdUsageRecord, today: string): AdUsageRecord {
  if (record.bannersStartedDay !== null || !isAdDay(today)) return record
  return { ...record, bannersStartedDay: today }
}

export function setSlotReservedHint(record: AdUsageRecord, reserved: boolean): AdUsageRecord {
  if (record.slotReservedHint === reserved) return record
  return { ...record, slotReservedHint: reserved }
}

/** An interstitial closed: one more on today's counter, and the gap restarts at the current foreground time. */
export function onInterstitialShown(record: AdUsageRecord, today: string): AdUsageRecord {
  const sameDay = record.interstitialDay === today
  return {
    ...record,
    interstitialDay: today,
    interstitialsToday: sameDay ? record.interstitialsToday + 1 : 1,
    lastInterstitialAtForegroundMs: record.foregroundMs,
  }
}

/** Interstitials already counted on `today` (0 when the counter belongs to another day). */
export function interstitialsOn(record: AdUsageRecord, today: string): number {
  return record.interstitialDay === today ? record.interstitialsToday : 0
}

/** A count that blocks any further interstitial today, whatever the policy (a damaged counter → safest). */
const DAMAGED_COUNT = 1_000

function nonNegativeInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
}

/**
 * Reads a stored record (its JSON text, or the parsed value). A missing record or an unknown version → a fresh record
 * created now. Each damaged field falls back to the value that only delays ads.
 */
export function parseUsageRecord(raw: unknown, now: number, today: string): AdUsageRecord {
  let value: unknown = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      return createUsageRecord(now, today)
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return createUsageRecord(now, today)
  const o = value as Record<string, unknown>
  if (o.v !== 1) return createUsageRecord(now, today)

  const fresh = createUsageRecord(now, today)
  const firstLaunchDay = isAdDay(o.firstLaunchDay) ? o.firstLaunchDay : today
  const maxSeenAt = typeof o.maxSeenAt === 'number' && Number.isFinite(o.maxSeenAt) && o.maxSeenAt >= 0 ? o.maxSeenAt : fresh.maxSeenAt
  const counted = nonNegativeInt(o.usedDayCount)
  const usedDayCount = counted !== null && counted >= 1 ? counted : 1
  // A missing last day → the later of today and the first launch: today's foreground is then not counted again.
  const lastUsedDay = isAdDay(o.lastUsedDay) ? laterDay(o.lastUsedDay, firstLaunchDay) : laterDay(today, firstLaunchDay)
  const bannersStartedDay = isAdDay(o.bannersStartedDay) ? o.bannersStartedDay : null
  const foregroundMs = nonNegativeInt(o.foregroundMs) ?? 0
  let lastInterstitialAtForegroundMs: number | null
  if (o.lastInterstitialAtForegroundMs === null || o.lastInterstitialAtForegroundMs === undefined) {
    lastInterstitialAtForegroundMs = null
  } else {
    const last = nonNegativeInt(o.lastInterstitialAtForegroundMs)
    // Damaged, or later than the total → as if one had just closed (the gap starts again).
    lastInterstitialAtForegroundMs = last === null || last > foregroundMs ? foregroundMs : last
  }
  const interstitialDay = isAdDay(o.interstitialDay) ? o.interstitialDay : o.interstitialDay === null || o.interstitialDay === undefined ? null : today
  const interstitialsToday = interstitialDay === null ? 0 : (nonNegativeInt(o.interstitialsToday) ?? DAMAGED_COUNT)
  return {
    v: 1,
    firstLaunchDay,
    usedDayCount,
    lastUsedDay,
    maxSeenAt,
    bannersStartedDay,
    foregroundMs,
    lastInterstitialAtForegroundMs,
    interstitialDay,
    interstitialsToday,
    slotReservedHint: o.slotReservedHint === true,
  }
}

export function serializeUsageRecord(record: AdUsageRecord): string {
  return JSON.stringify(record)
}
