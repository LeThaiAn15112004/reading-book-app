import { describe, expect, it } from 'vitest'
import { EN_CATALOGUE } from '../../src/i18n/catalogue/en/index'
import { VI_CATALOGUE } from '../../src/i18n/registry'

/**
 * Spec 021 SC-007 / FR-016 (research R12): every text about a missing connection
 *
 * - never says "error" / "failed" (en) or "lỗi" / "thất bại" (vi);
 * - has three parts in order — what can't be done now — it needs an internet connection — what will happen / what to
 *   do — separated by " — ", except short forms: keys ending in `Label` / `Short` (parts 1–2 or one plain line) and
 *   `Detail` (part 3 alone);
 * - offers the reassurance ("books still open as usual") only in the queue card and the cloud panel;
 * - exists in both languages with the same keys.
 *
 * Covers area `network` and the network part of Main's quit confirmation (`main.messages.import.quitConfirm.network*`).
 */

type Tree = { readonly [key: string]: unknown }

const BANNED = /\berror\b|\bfailed\b|lỗi|thất bại/i
const SEPARATOR = ' — '

/** Every string with its dotted path; a plural `{ one, other }` is reported under its own key for each form. */
function leaves(tree: unknown, prefix: string): Array<{ path: string; key: string; text: string }> {
  if (typeof tree === 'string') {
    const parts = prefix.split('.')
    // For a plural form the meaningful key is its parent (`lost.one` → `lost`).
    const last = parts[parts.length - 1]!
    const key = last === 'one' || last === 'other' ? parts[parts.length - 2]! : last
    return [{ path: prefix, key, text: tree }]
  }
  if (typeof tree !== 'object' || tree === null) return []
  return Object.entries(tree as Tree).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k))
}

function offlineTexts(catalogue: Tree): Array<{ path: string; key: string; text: string }> {
  const network = leaves(catalogue['network'], 'network')
  const quit = (catalogue['main.messages'] as Tree | undefined)?.['import'] as Tree | undefined
  const quitConfirm = (quit?.['quitConfirm'] ?? {}) as Tree
  const quitNetwork = Object.entries(quitConfirm)
    .filter(([k]) => k.startsWith('network'))
    .flatMap(([k, v]) => leaves(v, `main.messages.import.quitConfirm.${k}`))
  return [...network, ...quitNetwork]
}

const isShort = (key: string): boolean => /(Label|Short|Detail)$/.test(key)

const LANGUAGES = [
  ['en', EN_CATALOGUE as unknown as Tree],
  ['vi', VI_CATALOGUE as unknown as Tree],
] as const

describe('offline wording (spec 021 SC-007)', () => {
  for (const [lang, catalogue] of LANGUAGES) {
    const texts = offlineTexts(catalogue)

    it(`${lang}: the area exists and has texts`, () => {
      expect(texts.length).toBeGreaterThan(10)
    })

    it(`${lang}: no "error" / "failed" / "lỗi" / "thất bại"`, () => {
      const bad = texts.filter((t) => BANNED.test(t.text)).map((t) => `${t.path}: ${t.text}`)
      expect(bad).toEqual([])
    })

    it(`${lang}: every full message has three parts separated by " — "`, () => {
      const bad = texts
        .filter((t) => !isShort(t.key))
        .filter((t) => t.text.split(SEPARATOR).length !== 3 || t.text.split(SEPARATOR).some((p) => p.trim() === ''))
        .map((t) => `${t.path}: ${t.text}`)
      expect(bad).toEqual([])
    })

    it(`${lang}: the reassurance appears only in the queue card and the cloud panel`, () => {
      const places = texts.filter((t) => /reassurance/i.test(t.key)).map((t) => t.path)
      expect(places.length).toBeGreaterThan(0)
      for (const p of places) {
        expect(p.startsWith('network.queue.') || p.startsWith('network.cloud.panel.')).toBe(true)
      }
    })
  }

  it('en and vi have the same keys (plural forms folded: Vietnamese has only `other`)', () => {
    const keys = (c: Tree): string[] =>
      [...new Set(offlineTexts(c).map((t) => t.path.replace(/\.(one|other)$/, '')))].sort()
    expect(keys(VI_CATALOGUE as unknown as Tree)).toEqual(keys(EN_CATALOGUE as unknown as Tree))
  })
})
