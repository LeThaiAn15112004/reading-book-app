/**
 * The audio contract fixtures (spec 022, T014) agree with the core rules both hosts store through: a fixture the
 * core would reshape is not what Desktop writes. (Desktop's real stores: `npm run spike:contract:fixtures`.)
 */
import { describe, expect, it } from 'vitest'
import { MAX_AUDIO_BOOKMARKS, audioProgressPatch, parseAudioProgress, sanitizeAudioBookmarks, sanitizeAudioProgressInput } from '../../src/index.js'
import { AUDIO_CONTRACT } from './audio-contract.js'
import { canonical } from './contract-runner.js'

describe('audio contract fixtures v1', () => {
  it('the Notes cap is the core one', () => {
    expect(AUDIO_CONTRACT.notes.max).toBe(MAX_AUDIO_BOOKMARKS)
  })

  it('the Notes read back is exactly what core sanitizing gives', () => {
    expect(canonical(sanitizeAudioBookmarks(AUDIO_CONTRACT.notes.save))).toBe(canonical(AUDIO_CONTRACT.notes.read))
  })

  for (const step of AUDIO_CONTRACT.progress) {
    it(`${step.kind}: accepted by input validation iff the fixture says ok (single-file book)`, () => {
      const input = sanitizeAudioProgressInput(step.input)
      const accepted = input !== undefined && input.trackId === undefined
      expect(accepted).toBe(step.ok)
    })
    if (step.ok && 'record' in step) {
      it(`${step.kind}: the stored audioProgress reads back as the record`, () => {
        const stored = { ...step.stored.audioProgress, updatedAt: '2026-01-01T00:00:00.000Z' }
        const parsed = parseAudioProgress({ audioProgress: stored })
        expect(canonical({ ...parsed, updatedAt: '<timestamp>' })).toBe(canonical(step.record))
      })
    }
  }

  it('the first save writes exactly the patch core builds', () => {
    const first = AUDIO_CONTRACT.progress[0]
    const patch = audioProgressPatch(sanitizeAudioProgressInput(first.input)!, '<timestamp>')
    expect(canonical(patch)).toBe(canonical({ audioProgress: first.stored.audioProgress, percent: first.stored.percent }))
  })
})
