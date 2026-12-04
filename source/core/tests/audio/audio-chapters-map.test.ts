import { describe, expect, it } from 'vitest'
import { mapParsedChapters } from '../../src/audio/audio-chapters-map'

/** Inputs are plain objects shaped like `music-metadata`'s `format.chapters` (core never imports the parser). */
describe('mapParsedChapters', () => {
  it('ID3 CHAP / CTOC: start and end already in seconds', () => {
    expect(
      mapParsedChapters([
        { id: 'chp0', title: 'Opening', start: 0, end: 61.5 },
        { id: 'chp1', title: 'Two', start: 61.5, end: 300 },
      ]),
    ).toEqual([
      { id: 'chp0', title: 'Opening', startSeconds: 0, endSeconds: 61.5 },
      { id: 'chp1', title: 'Two', startSeconds: 61.5, endSeconds: 300 },
    ])
  })

  it('MP4 chpl: start in timeScale units, end left open for normalizeChapters', () => {
    expect(
      mapParsedChapters([
        { title: 'A', start: 0, timeScale: 1000 },
        { title: 'B', start: 90_500, timeScale: 1000 },
        { title: 'C', start: 441_000 * 10, timeScale: 44_100 },
      ]),
    ).toEqual([
      { id: 'ch-1', title: 'A', startSeconds: 0 },
      { id: 'ch-2', title: 'B', startSeconds: 90.5 },
      { id: 'ch-3', title: 'C', startSeconds: 100 },
    ])
  })

  it('a missing / empty id gets a position id; a missing title is an empty string; a bad timeScale counts as 1', () => {
    expect(
      mapParsedChapters([
        { id: '', start: 5, timeScale: 0 },
        { id: 7, title: 42, start: 10, timeScale: -3, end: 20 },
      ]),
    ).toEqual([
      { id: 'ch-1', title: '', startSeconds: 5 },
      { id: 'ch-2', title: '', startSeconds: 10, endSeconds: 20 },
    ])
  })

  it('end is converted with the same timeScale', () => {
    expect(mapParsedChapters([{ id: 'x', title: 't', start: 2000, end: 4000, timeScale: 1000 }])).toEqual([
      { id: 'x', title: 't', startSeconds: 2, endSeconds: 4 },
    ])
  })

  it('no chapters → []', () => {
    expect(mapParsedChapters(undefined)).toEqual([])
    expect(mapParsedChapters(null)).toEqual([])
    expect(mapParsedChapters([])).toEqual([])
  })
})
