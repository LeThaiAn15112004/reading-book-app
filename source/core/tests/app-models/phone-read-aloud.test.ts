import { describe, expect, it } from 'vitest'
import {
  initialReadAloudSession,
  itemsFromSection,
  lookaheadNeed,
  nextReadAloudRate,
  parseReadAloudItemKey,
  READ_ALOUD_LOOKAHEAD_CHARS,
  READ_ALOUD_RATES,
  readAloudItemKey,
  readAloudReducer,
  restartAfterNavigation,
  snapReadAloudRate,
  voiceDecision,
  type ReadAloudSessionState,
} from '../../src/app-models/phone-read-aloud.js'

const playing = (over: Partial<ReadAloudSessionState> = {}): ReadAloudSessionState => ({
  ...initialReadAloudSession(),
  status: 'playing',
  sessionId: 's1',
  ...over,
})

describe('read-aloud item keys (spec 020-6, data-model ReadAloudItem)', () => {
  it('encodes and decodes "<spineIndex>:<segmentIndex>"', () => {
    expect(readAloudItemKey(3, 12)).toBe('3:12')
    expect(parseReadAloudItemKey('3:12')).toEqual({ spineIndex: 3, index: 12 })
    expect(parseReadAloudItemKey('0:0')).toEqual({ spineIndex: 0, index: 0 })
  })

  it('refuses malformed keys', () => {
    for (const bad of ['3', 'a:1', '-1:2', '123456:1', '1:1234567', '1:2:3', '', ' 1:2']) {
      expect(parseReadAloudItemKey(bad)).toBeNull()
    }
  })
})

describe('itemsFromSection', () => {
  it('drops empty / non-speakable segments and keeps the original segment index in the key', () => {
    const section = { spineIndex: 2, lang: 'en', segments: ['A.', '', 'B.'], startIndex: 1, endIndex: 3 }
    expect(itemsFromSection(section, 1)).toEqual([{ key: '2:2', text: 'B.' }])
  })

  it('starts at the section start by default and stops at endIndex', () => {
    const section = { spineIndex: 0, lang: 'en', segments: ['One.', '…', 'Two.', 'Three.'], startIndex: 0, endIndex: 3 }
    expect(itemsFromSection(section)).toEqual([
      { key: '0:0', text: 'One.' },
      { key: '0:2', text: 'Two.' },
    ])
  })
})

describe('lookaheadNeed', () => {
  it('asks for what is missing up to the look-ahead, never a negative amount', () => {
    expect(READ_ALOUD_LOOKAHEAD_CHARS).toBe(20000)
    expect(lookaheadNeed(0)).toBe(20000)
    expect(lookaheadNeed(15000)).toBe(5000)
    expect(lookaheadNeed(25000)).toBe(0)
  })
})

describe('speed steps (FR-019d)', () => {
  it('are the computer steps', () => {
    expect([...READ_ALOUD_RATES]).toEqual([0.75, 1, 1.25, 1.5, 2])
  })

  it('cycle 0.75 → 1 → 1.25 → 1.5 → 2 → 0.75', () => {
    expect(nextReadAloudRate(0.75)).toBe(1)
    expect(nextReadAloudRate(1)).toBe(1.25)
    expect(nextReadAloudRate(1.25)).toBe(1.5)
    expect(nextReadAloudRate(1.5)).toBe(2)
    expect(nextReadAloudRate(2)).toBe(0.75)
  })

  it('snap an off-step value to the nearest step first', () => {
    expect(snapReadAloudRate(1.1)).toBe(1)
    expect(nextReadAloudRate(1.1)).toBe(1.25)
    expect(snapReadAloudRate(9)).toBe(2)
    expect(snapReadAloudRate(Number.NaN)).toBe(1)
  })
})

describe('voiceDecision (FR-019)', () => {
  it('speaks with a voice, asks without one, and honours "Read with the default voice"', () => {
    expect(voiceDecision('available', false)).toBe('speak')
    expect(voiceDecision('available', true)).toBe('speak')
    expect(voiceDecision('missingData', false)).toBe('ask')
    expect(voiceDecision('notSupported', false)).toBe('ask')
    expect(voiceDecision('notSupported', true)).toBe('speakDefault')
  })
})

describe('readAloudReducer', () => {
  it('itemStarted of the current session moves the cursor', () => {
    const next = readAloudReducer(playing(), { sessionId: 's1', type: 'itemStarted', key: '4:7' })
    expect(next.cursor).toEqual({ spineIndex: 4, index: 7 })
  })

  it('ignores events of another session (same object back)', () => {
    const state = playing()
    expect(readAloudReducer(state, { sessionId: 'other', type: 'itemStarted', key: '1:1' })).toBe(state)
    expect(readAloudReducer(state, { sessionId: 'other', type: 'ended', reason: 'stopped' })).toBe(state)
    const idle = initialReadAloudSession()
    expect(readAloudReducer(idle, { sessionId: 's1', type: 'state', status: 'playing', pauseReason: null })).toBe(idle)
  })

  it('takes the status and pause reason from a state event', () => {
    const next = readAloudReducer(playing(), { sessionId: 's1', type: 'state', status: 'paused', pauseReason: 'focusLost' })
    expect(next.status).toBe('paused')
    expect(next.pauseReason).toBe('focusLost')
  })

  it('ended leaves the session idle with no cursor', () => {
    const next = readAloudReducer(playing({ cursor: { spineIndex: 1, index: 2 } }), { sessionId: 's1', type: 'ended', reason: 'endOfBook' })
    expect(next).toEqual({ ...initialReadAloudSession() })
  })

  it('a malformed key and the informational events change nothing', () => {
    const state = playing()
    expect(readAloudReducer(state, { sessionId: 's1', type: 'itemStarted', key: 'x' })).toBe(state)
    expect(readAloudReducer(state, { sessionId: 's1', type: 'needText', queuedChars: 5 })).toBe(state)
    expect(readAloudReducer(state, { sessionId: 's1', type: 'voiceFallback', lang: 'vi' })).toBe(state)
  })
})

describe('restartAfterNavigation (scenario 3)', () => {
  it('restarts keeping play / pause, and does nothing while idle', () => {
    expect(restartAfterNavigation('playing')).toBe('restart-playing')
    expect(restartAfterNavigation('starting')).toBe('restart-playing')
    expect(restartAfterNavigation('paused')).toBe('restart-paused')
    expect(restartAfterNavigation('idle')).toBe('none')
    expect(restartAfterNavigation('askingVoice')).toBe('none')
  })
})
