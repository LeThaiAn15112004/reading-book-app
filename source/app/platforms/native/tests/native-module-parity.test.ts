/**
 * Spec 027 (T015): the iOS and Android sides of each native module expose the SAME JS face — function names and event
 * names — so the bridge / host services never branch per platform. Read from the sources (no native build needed).
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const modules = fileURLToPath(new URL('../modules/', import.meta.url))

function face(path: string): { functions: string[]; events: string[] } {
  const src = readFileSync(path, 'utf8')
  const functions = [...src.matchAll(/\b(?:Async)?Function\(\s*"([A-Za-z0-9_]+)"/g)].map((m) => m[1]!)
  const events = [...src.matchAll(/\bEvents\(([^)]*)\)/g)].flatMap((m) => [...m[1]!.matchAll(/"([^"]+)"/g)].map((e) => e[1]!))
  return { functions: [...new Set(functions)].sort(), events: [...new Set(events)].sort() }
}

const PAIRS: { name: string; android: string; ios: string }[] = [
  { name: 'ReadmateAudioPlayer', android: 'audio-player/android/src/main/java/expo/modules/readmate/audioplayer/AudioPlayerModule.kt', ios: 'audio-player/ios/AudioPlayerModule.swift' },
  { name: 'ReadmateReadAloud', android: 'audio-player/android/src/main/java/expo/modules/readmate/audioplayer/ReadAloudModule.kt', ios: 'audio-player/ios/ReadAloudModule.swift' },
  { name: 'ReadmateZipExtract', android: 'zip-extract/android/src/main/java/expo/modules/readmate/zipextract/ZipExtractModule.kt', ios: 'zip-extract/ios/ZipExtractModule.swift' },
]

describe('native module parity (Android ↔ iOS)', () => {
  for (const pair of PAIRS) {
    it(`${pair.name}: same functions and events`, () => {
      const ios = `${modules}${pair.ios}`
      expect(existsSync(ios), `${pair.ios} exists`).toBe(true)
      const a = face(`${modules}${pair.android}`)
      const i = face(ios)
      expect(a.functions.length).toBeGreaterThan(0)
      expect(i.functions).toEqual(a.functions)
      expect(i.events).toEqual(a.events)
    })
  }
})
