import { describe, expect, it } from 'vitest'
import { mapParsedChapters } from '../../src/audio/audio-chapters-map'

/** Spec 022 T008: the parser-chapters → raw chapter mapping moved from Desktop's `audio-chapters.ts`, unchanged. */
describe('mapParsedChapters', () => {
  it('keeps ID3 CHAP chapters in seconds (no time scale), with their ids, titles and ends', () => {
    expect(
      mapParsedChapters([
        { id: 'chp0', title: 'Opening', start: 0, end: 61.5 },
        { id: 'chp1', title: 'Two', start: 61.5, end: 140 },
      ]),
    ).toEqual([
      { id: 'chp0', title: 'Opening', startSeconds: 0, endSeconds: 61.5 },
      { id: 'chp1', title: 'Two', startSeconds: 61.5, endSeconds: 140 },
    ])
  })

  it('converts MP4 chpl starts from timeScale units and leaves the end open', () => {
    expect(
      mapParsedChapters([
        { title: 'A', start: 0, timeScale: 1000 },
        { title: 'B', start: 90_500, timeScale: 1000 },
      ]),
    ).toEqual([
      { id: 'ch-1', title: 'A', startSeconds: 0 },
      { id: 'ch-2', title: 'B', startSeconds: 90.5 },
    ])
  })

  it('treats a missing / zero / negative time scale as 1, a missing title as empty and an empty id as generated', () => {
    expect(mapParsedChapters([{ id: '', start: 12, timeScale: 0 }, { id: 7, title: 9, start: 30, timeScale: -5 }])).toEqual([
      { id: 'ch-1', title: '', startSeconds: 12 },
      { id: 'ch-2', title: '', startSeconds: 30 },
    ])
  })

  it('applies the time scale to the end as well', () => {
    expect(mapParsedChapters([{ id: 'x', title: 'X', start: 2000, end: 5000, timeScale: 1000 }])).toEqual([
      { id: 'x', title: 'X', startSeconds: 2, endSeconds: 5 },
    ])
  })

  it('returns [] for no chapters (never a guess)', () => {
    expect(mapParsedChapters(undefined)).toEqual([])
    expect(mapParsedChapters([])).toEqual([])
  })
})
