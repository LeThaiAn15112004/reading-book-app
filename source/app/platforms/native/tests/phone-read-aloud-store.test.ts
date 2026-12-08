/**
 * Spec 020-6 US1 (T020 / T027): the phone's Read Aloud session (`screens/Reader/phone/logic/phoneReadAloudSession.ts`)
 * on the REAL WebView engine (`bridge/read-aloud-engine.ts`), the REAL host `readAloud` service and a fake native queue,
 * with a scripted renderer read-aloud surface (`ReadAloudSurfaceApi`: EPUB-like, PDF-like and TXT-like books). Covers start from the first visible sentence (current section only, SC-008), the
 * look-ahead in chunks, the end of the book, the voice dialog, play / pause / speed / stop, native events, resync after
 * the app comes back and after a WebView reload, and every refusal path.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { ReadAloudCursor } from '@core'
import type { ReadAloudSection, ReadAloudSurfaceApi } from '../../../components/reader/renderers/readAloud'
import { createHostClient, type HostTransport } from '../bridge/host-client'
import { createReadAloudEngine } from '../bridge/read-aloud-engine'
import { RPC_VERSION } from '../host/protocol'
import { createReadAloudService, type ReadAloudBatch, type ReadAloudStartArgs } from '../host/read-aloud-service'
import { createRpcDispatcher } from '../host/rpc'
import {
  createPhoneReadAloudStore,
  speechLang,
  takeChunk,
  type PhoneReadAloudDeps,
} from '../../../screens/Reader/phone/logic/phoneReadAloudSession'
import { FakeReadAloudPort } from './fake-read-aloud-port'

const ORIGIN = 'http://192.168.1.20:8081'
const BOOK = '11111111-1111-4111-8111-111111111111'
const OTHER_BOOK = '22222222-2222-4222-8222-222222222222'

/** A sentence of exactly `chars` characters (letters, so it is speakable). */
const sentence = (chars: number, n = 0) => `S${n} ${'word '.repeat(chars)}`.slice(0, chars)
const sectionOf = (count: number, chars: number, lang = 'en') => ({ lang, segments: Array.from({ length: count }, (_, i) => sentence(chars, i)) })
const EMPTY = { lang: 'en', segments: ['   ', '***'] }

/** A PDF page without text: the renderer answers an empty section (contract read-aloud-surface.md). */
const NO_TEXT = { lang: '', segments: [] as string[] }

class FakeBook implements ReadAloudSurfaceApi {
  cursorCalls: (ReadAloudCursor | null)[] = []
  loaded: number[] = []
  current = { spineIndex: 0, startIndex: 0 }
  nextCalls = 0
  constructor(public sections: { lang: string; segments: string[] }[]) {}

  getReadAloudSegments(): ReadAloudSection | null {
    const s = this.sections[this.current.spineIndex]
    if (!s) return null
    return { spineIndex: this.current.spineIndex, lang: s.lang, segments: [...s.segments], startIndex: this.current.startIndex, endIndex: s.segments.length }
  }

  async getReadAloudSectionAt(spineIndex: number): Promise<ReadAloudSection | null> {
    this.loaded.push(spineIndex)
    const s = this.sections[spineIndex]
    return s ? { spineIndex, lang: s.lang, segments: [...s.segments], startIndex: 0, endIndex: s.segments.length } : null
  }

  async setReadAloudCursor(cursor: ReadAloudCursor | null) {
    this.cursorCalls.push(cursor)
  }

  getReadAloudSectionCount() {
    return this.sections.length
  }

  async nextReadAloudSection() {
    this.nextCalls += 1
  }

  isReadAloudCursorVisible() {
    return true
  }
}

const settle = async (rounds = 40) => {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

interface Page {
  store: ReturnType<typeof createPhoneReadAloudStore>
  toasts: string[]
  savedRates: number[]
  audiobookPauses: { count: number }
}

describe('phone Read Aloud session', () => {
  let port: FakeReadAloudPort
  let book: FakeBook
  let receive: (json: string) => void
  let hostEmit: (event: 'readAloud' | 'lifecycle', payload: unknown) => void
  let dispatcher: ReturnType<typeof createRpcDispatcher>

  /** One WebView page load: its own host client, engine and store, on the same host and native queue. */
  const openPage = (overrides: Partial<PhoneReadAloudDeps> = {}, withEngine = true): Page => {
    const transport: HostTransport = {
      post(json) {
        void dispatcher.handle(json, `${ORIGIN}/index.html`).then((response) => response && setTimeout(() => receive(JSON.stringify(response)), 0))
      },
      listen(handler) {
        receive = handler
      },
    }
    const client = createHostClient(transport)
    const toasts: string[] = []
    const savedRates: number[] = []
    const audiobookPauses = { count: 0 }
    const store = createPhoneReadAloudStore({
      engine: withEngine ? createReadAloudEngine(() => client) : null,
      pauseAudiobook: () => {
        audiobookPauses.count += 1
      },
      text: (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key),
      languageName: (lang) => `L(${lang})`,
      loadRate: () => 1,
      saveRate: (rate) => savedRates.push(rate),
      markSentence: true,
      ...overrides,
    })
    store.getState().setContext({
      bookId: BOOK,
      title: 'A Book',
      author: 'Someone',
      hasCover: true,
      readAloudApi: () => book,
      chapterTitleFor: (spine) => `Chapter ${spine}`,
      toast: (text) => toasts.push(text),
    })
    return { store, toasts, savedRates, audiobookPauses }
  }

  beforeEach(() => {
    port = new FakeReadAloudPort()
    receive = () => {}
    hostEmit = (event, payload) => setTimeout(() => receive(JSON.stringify({ v: RPC_VERSION, event, payload })), 0)
    dispatcher = createRpcDispatcher({
      allowedOrigin: ORIGIN,
      services: { readAloud: createReadAloudService({ port, emit: (payload) => hostEmit('readAloud', payload) }) },
    })
    book = new FakeBook([sectionOf(10, 100), sectionOf(50, 200), sectionOf(50, 200)])
    book.current = { spineIndex: 0, startIndex: 3 }
  })

  const calls = (method: string) => port.calls.filter((c) => c.method === method)
  const startArgs = () => calls('start')[0]!.args[0] as ReadAloudStartArgs
  const appended = () => calls('append').map((c) => c.args[1] as ReadAloudBatch)
  const sessionId = () => port.session!.sessionId
  const playing = async () => {
    port.send({ sessionId: sessionId(), type: 'state', status: 'playing', pauseReason: null })
    await settle()
  }

  describe('start', () => {
    it('speaks from the first visible sentence to the end of the CURRENT section only, with the book and labels', async () => {
      const page = openPage()
      await page.store.getState().start()
      expect(startArgs()).toEqual({
        bookId: BOOK,
        voice: 'language',
        rate: 1,
        lang: 'en',
        chapterTitle: 'Chapter 0',
        endOfBook: false,
        items: book.sections[0]!.segments.slice(3).map((text, i) => ({ key: `0:${i + 3}`, text })),
        metadata: { title: 'A Book', author: 'Someone', hasCover: true },
        labels: {
          play: 'play',
          pause: 'pause',
          stop: 'stop',
          speed: ['0.75', '1', '1.25', '1.5', '2'].map((rate) => `speed:{"rate":"${rate}×"}`),
        },
      })
      // SC-008: no other section is loaded before the first word.
      expect(book.loaded).toEqual([])
      expect(page.store.getState()).toMatchObject({ status: 'starting', sessionId: sessionId() })
      expect(page.audiobookPauses.count).toBe(1)
    })

    it('after the first word, appends whole following sections until the look-ahead; the last one ends the book', async () => {
      book.sections[2] = sectionOf(20, 200)
      const page = openPage()
      await page.store.getState().start()
      await playing()
      expect(page.store.getState().status).toBe('playing')
      expect(book.loaded).toEqual([1, 2])
      expect(appended().map((b) => [b.items[0]!.key, b.items.length, b.endOfBook, b.chapterTitle])).toEqual([
        ['1:0', 50, false, 'Chapter 1'],
        ['2:0', 20, true, 'Chapter 2'],
      ])
      expect(page.store.getState().endOfBookQueued).toBe(true)
    })

    it('the look-ahead stops part-way through a section: that is not the end of the book', async () => {
      const page = openPage()
      await page.store.getState().start()
      await playing()
      // 600 queued → 19 400 needed: all of section 1 (10 000), then 47 sentences of section 2 (9 400).
      expect(appended().map((b) => [b.items[0]!.key, b.items.length, b.endOfBook])).toEqual([
        ['1:0', 50, false],
        ['2:0', 47, false],
      ])
      expect(page.store.getState().endOfBookQueued).toBe(false)
      port.send({ sessionId: sessionId(), type: 'needText', queuedChars: 9_000 })
      await settle()
      expect(appended().at(-1)).toMatchObject({ endOfBook: true })
      expect(appended().at(-1)!.items.map((i) => i.key)).toEqual(['2:47', '2:48', '2:49'])
      expect(page.store.getState().endOfBookQueued).toBe(true)
    })

    it('a long section is queued in chunks up to the look-ahead, and needText continues where it stopped', async () => {
      book = new FakeBook([sectionOf(4, 100), sectionOf(300, 200), sectionOf(5, 100)])
      const page = openPage()
      await page.store.getState().start()
      expect(startArgs().items).toHaveLength(4)
      await playing()
      // 300 chars queued after the current sentence → 19 700 more needed → 99 sentences of 200.
      expect(appended().map((b) => [b.items[0]!.key, b.items.length])).toEqual([['1:0', 99]])
      port.send({ sessionId: sessionId(), type: 'needText', queuedChars: 9_000 })
      await settle()
      expect(appended().map((b) => [b.items[0]!.key, b.items.length, b.endOfBook])).toEqual([
        ['1:0', 99, false],
        ['1:99', 55, false],
      ])
      expect(page.store.getState().endOfBookQueued).toBe(false)
    })

    it('a current section bigger than the look-ahead starts with a chunk of it only', async () => {
      book = new FakeBook([sectionOf(400, 200)])
      openPage().store.getState().start()
      await settle()
      expect(startArgs().items).toHaveLength(100)
      expect(startArgs().endOfBook).toBe(false)
    })

    it('with nothing after the first visible sentence, loads sections only until one has text', async () => {
      book = new FakeBook([sectionOf(3, 100), EMPTY, sectionOf(2, 100)])
      book.current = { spineIndex: 0, startIndex: 3 }
      const page = openPage()
      await page.store.getState().start()
      expect(book.loaded).toEqual([1, 2])
      expect(startArgs()).toMatchObject({ endOfBook: true, chapterTitle: 'Chapter 2' })
      expect(startArgs().items.map((i) => i.key)).toEqual(['2:0', '2:1'])
    })

    it('gives up after 5 sections with nothing to say: "Nothing to read here", nothing started', async () => {
      book = new FakeBook([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, sectionOf(2, 100)])
      book.current = { spineIndex: 0, startIndex: 0 }
      const page = openPage()
      await page.store.getState().start()
      expect(book.loaded).toEqual([1, 2, 3, 4])
      expect(calls('start')).toEqual([])
      expect(page.toasts).toEqual(['nothingHere'])
      expect(page.store.getState().status).toBe('idle')
    })

    it('a book with nothing mounted says "Nothing to read here"', async () => {
      book = new FakeBook([])
      const page = openPage()
      await page.store.getState().start()
      expect(page.toasts).toEqual(['nothingHere'])
      expect(calls('start')).toEqual([])
    })

    it('the number of sections is the surface’s own count (an EPUB’s synthetic cover is not one of them)', async () => {
      book = new FakeBook([sectionOf(2, 100), sectionOf(2, 100)])
      book.current = { spineIndex: 1, startIndex: 0 }
      await openPage().store.getState().start()
      expect(startArgs().endOfBook).toBe(true)
    })

    it('does nothing while a session is already on', async () => {
      const page = openPage()
      await page.store.getState().start()
      await page.store.getState().start()
      expect(calls('start')).toHaveLength(1)
    })

    it('sends a usable language tag (en_US → en-US) and clips a long chapter title', async () => {
      book = new FakeBook([{ lang: 'en_US', segments: ['Hello there.'] }])
      book.current = { spineIndex: 0, startIndex: 0 }
      const page = openPage()
      page.store.getState().setContext({
        bookId: BOOK,
        title: 'A Book',
        hasCover: false,
        readAloudApi: () => book,
        chapterTitleFor: () => 'T'.repeat(300),
        toast: (text) => page.toasts.push(text),
      })
      await page.store.getState().start()
      expect(startArgs()).toMatchObject({ lang: 'en-US', metadata: { title: 'A Book', hasCover: false } })
      expect(startArgs().chapterTitle).toHaveLength(200)
      expect(startArgs().metadata).not.toHaveProperty('author')
    })
  })

  describe('while reading', () => {
    it('itemStarted moves the cursor and the page follows (marked)', async () => {
      const page = openPage()
      await page.store.getState().start()
      port.send({ sessionId: sessionId(), type: 'itemStarted', key: '0:5' })
      await settle()
      expect(page.store.getState().cursor).toEqual({ spineIndex: 0, index: 5 })
      expect(book.cursorCalls).toEqual([{ spineIndex: 0, index: 5 }])
    })

    it('under the FR-023 fallback the page follows but the mark is cleared at once', async () => {
      const page = openPage({ markSentence: false })
      await page.store.getState().start()
      port.send({ sessionId: sessionId(), type: 'itemStarted', key: '0:4' })
      await settle()
      expect(book.cursorCalls.slice(-2)).toEqual([{ spineIndex: 0, index: 4 }, null])
    })

    it('voiceFallback is said once per language', async () => {
      const page = openPage()
      await page.store.getState().start()
      for (let i = 0; i < 2; i++) port.send({ sessionId: sessionId(), type: 'voiceFallback', lang: 'fr' })
      await settle()
      expect(page.toasts).toEqual(['voiceFallback:{"language":"L(fr)"}'])
    })

    it('play / pause follow the native state; resuming pauses a playing audiobook again', async () => {
      const page = openPage()
      await page.store.getState().start()
      await playing()
      page.store.getState().togglePlayPause()
      await settle()
      expect(calls('pause')).toHaveLength(1)
      port.send({ sessionId: sessionId(), type: 'state', status: 'paused', pauseReason: 'user' })
      await settle()
      expect(page.store.getState()).toMatchObject({ status: 'paused', pauseReason: 'user' })
      page.store.getState().togglePlayPause()
      await settle()
      expect(calls('resume')).toHaveLength(1)
      expect(page.audiobookPauses.count).toBe(2)
    })

    it('the speed button steps through the speeds, saves the step and applies it at once', async () => {
      const page = openPage()
      await page.store.getState().start()
      page.store.getState().cycleRate()
      await settle()
      expect(page.store.getState().rate).toBe(1.25)
      expect(calls('setRate')[0]!.args).toEqual([sessionId(), 1.25])
      for (let i = 0; i < 3; i++) page.store.getState().cycleRate()
      expect(page.store.getState().rate).toBe(0.75)
      expect(page.savedRates).toEqual([1.25, 1.5, 2, 0.75])
    })

    it("the notification's speed button (rate event): the strip shows the step and it is saved; no setRate back", async () => {
      const page = openPage()
      await page.store.getState().start()
      await playing()
      port.send({ sessionId: sessionId(), type: 'rate', rate: 1.5 })
      await settle()
      expect(page.store.getState().rate).toBe(1.5)
      expect(page.savedRates).toEqual([1.5])
      expect(calls('setRate')).toEqual([])
    })

    it('a speed changed from the notification while away comes back with the resync and is saved', async () => {
      const page = openPage()
      await page.store.getState().start()
      await playing()
      port.session!.rate = 2
      hostEmit('lifecycle', { state: 'active' })
      await settle()
      expect(page.store.getState().rate).toBe(2)
      expect(page.savedRates).toEqual([2])
    })

    it('a stored off-step speed snaps to the nearest step; with no session the speed is only saved', () => {
      const page = openPage({ loadRate: () => 1.1 })
      expect(page.store.getState().rate).toBe(1)
      page.store.getState().cycleRate()
      expect(page.store.getState().rate).toBe(1.25)
      expect(calls('setRate')).toEqual([])
    })

    it('ended endOfBook: idle, the mark cleared, "End of the book"', async () => {
      const page = openPage()
      await page.store.getState().start()
      port.send({ sessionId: sessionId(), type: 'ended', reason: 'endOfBook' })
      await settle()
      expect(page.store.getState()).toMatchObject({ status: 'idle', sessionId: null, cursor: null })
      expect(book.cursorCalls.at(-1)).toBeNull()
      expect(page.toasts).toEqual(['endOfBook'])
    })

    it('ended error says "Reading aloud stopped"; dismissed / replaced end silently', async () => {
      const page = openPage()
      for (const reason of ['error', 'dismissed', 'replaced'] as const) {
        await page.store.getState().start()
        port.send({ sessionId: sessionId(), type: 'ended', reason, code: 'TTS_ERROR' })
        await settle()
        expect(page.store.getState().status).toBe('idle')
      }
      expect(page.toasts).toEqual(['stopped'])
    })

    it('a drained queue with no text left (trailing empty sections) ends as the end of the book', async () => {
      book = new FakeBook([sectionOf(4, 100), EMPTY, EMPTY])
      const page = openPage()
      await page.store.getState().start()
      await playing()
      expect(book.loaded).toEqual([1, 2])
      expect(appended()).toEqual([])
      port.send({ sessionId: sessionId(), type: 'state', status: 'paused', pauseReason: 'waitingForText' })
      await settle()
      expect(page.toasts).toEqual(['endOfBook'])
      expect(calls('stop')).toHaveLength(1)
      expect(page.store.getState().status).toBe('idle')
    })

    it('events of an older session change nothing', async () => {
      const page = openPage()
      await page.store.getState().start()
      port.send({ sessionId: '99999999-9999-4999-8999-999999999999', type: 'itemStarted', key: '0:9' })
      await settle()
      expect(page.store.getState().cursor).toBeNull()
    })

    it('events that come with the start answer are not lost (the look-ahead starts at once)', async () => {
      const page = openPage()
      const original = port.start.bind(port)
      port.start = async (args) => {
        const result = await original(args)
        port.send({ sessionId: result.sessionId, type: 'state', status: 'playing', pauseReason: null })
        port.send({ sessionId: result.sessionId, type: 'itemStarted', key: '0:3' })
        return result
      }
      await page.store.getState().start()
      await settle()
      expect(page.store.getState()).toMatchObject({ status: 'playing', cursor: { spineIndex: 0, index: 3 } })
      expect(book.loaded).toEqual([1, 2])
    })
  })

  describe('every text format through the one surface (Phase 3E, research R15 – R18)', () => {
    it('PDF-like: pages without text are skipped on start and by the look-ahead', async () => {
      book = new FakeBook([NO_TEXT, NO_TEXT, sectionOf(2, 100), NO_TEXT, sectionOf(3, 100)])
      book.current = { spineIndex: 0, startIndex: 0 }
      const page = openPage()
      await page.store.getState().start()
      expect(startArgs().items.map((i) => i.key)).toEqual(['2:0', '2:1'])
      await playing()
      expect(appended().flatMap((b) => b.items.map((i) => i.key))).toEqual(['4:0', '4:1', '4:2'])
      expect(page.store.getState().endOfBookQueued).toBe(true)
    })

    it('PDF-like: more empty pages in a row than the limit from the start → "Nothing to read here", nothing queued', async () => {
      book = new FakeBook([...Array.from({ length: 7 }, () => NO_TEXT), sectionOf(2, 100)])
      book.current = { spineIndex: 0, startIndex: 0 }
      const page = openPage()
      await page.store.getState().start()
      expect(calls('start')).toEqual([])
      expect(page.toasts).toEqual(['nothingHere'])
      expect(page.store.getState().status).toBe('idle')
    })

    it('TXT-like: many small blocks are queued in order with "<block>:<sentence>" keys; the last ends the book', async () => {
      book = new FakeBook(Array.from({ length: 40 }, () => sectionOf(2, 100)))
      book.current = { spineIndex: 0, startIndex: 1 }
      const page = openPage()
      await page.store.getState().start()
      expect(startArgs().items.map((i) => i.key)).toEqual(['0:1'])
      await playing()
      const keys = appended().flatMap((b) => b.items.map((i) => i.key))
      expect(keys).toEqual(Array.from({ length: 39 }, (_, b) => [`${b + 1}:0`, `${b + 1}:1`]).flat())
      expect(appended().at(-1)!.endOfBook).toBe(true)
      expect(page.store.getState().endOfBookQueued).toBe(true)
    })
  })

  describe('stop and book changes', () => {
    it('stop ends the native session, clears the mark and goes idle', async () => {
      const page = openPage()
      await page.store.getState().start()
      page.store.getState().stop()
      await settle()
      expect(calls('stop')).toHaveLength(1)
      expect(port.session).toBeNull()
      expect(page.store.getState().status).toBe('idle')
      expect(book.cursorCalls.at(-1)).toBeNull()
      expect(page.toasts).toEqual([])
    })

    it('stop while the voice is checked: nothing is ever started', async () => {
      let release: () => void = () => {}
      const original = port.checkVoice.bind(port)
      port.checkVoice = async (lang) => {
        await new Promise<void>((resolve) => (release = resolve))
        return original(lang)
      }
      const page = openPage()
      const started = page.store.getState().start()
      await settle()
      expect(page.store.getState().status).toBe('checkingVoice')
      page.store.getState().stop()
      release()
      await started
      await settle()
      expect(calls('start')).toEqual([])
      expect(page.store.getState().status).toBe('idle')
    })

    it('stop while native is starting: the session that just began is ended', async () => {
      let release: () => void = () => {}
      const original = port.start.bind(port)
      port.start = async (args) => {
        await new Promise<void>((resolve) => (release = resolve))
        return original(args)
      }
      const page = openPage()
      const started = page.store.getState().start()
      await settle()
      expect(page.store.getState().status).toBe('starting')
      page.store.getState().stop()
      release()
      await started
      await settle()
      expect(calls('stop')).toHaveLength(1)
      expect(port.session).toBeNull()
      expect(page.store.getState().status).toBe('idle')
    })

    it('another book stops reading; the same book with a new context does not', async () => {
      const page = openPage()
      await page.store.getState().start()
      const ctx = { title: 'A Book', hasCover: false, readAloudApi: () => book, chapterTitleFor: () => null, toast: () => {} }
      page.store.getState().setContext({ bookId: BOOK, ...ctx })
      await settle()
      expect(calls('stop')).toEqual([])
      page.store.getState().setContext({ bookId: OTHER_BOOK, ...ctx })
      await settle()
      expect(calls('stop')).toHaveLength(1)
      expect(page.store.getState().status).toBe('idle')
    })

    it('closing the book (no context) stops reading', async () => {
      const page = openPage()
      await page.store.getState().start()
      page.store.getState().setContext(null)
      await settle()
      expect(calls('stop')).toHaveLength(1)
      await page.store.getState().start()
      expect(calls('start')).toHaveLength(1)
    })
  })

  describe('no voice for the language (scenario 2)', () => {
    beforeEach(() => {
      book = new FakeBook([sectionOf(3, 100, 'vi'), sectionOf(3, 100, 'vi')])
    })

    it('asks first and speaks nothing; Cancel goes back to idle', async () => {
      const page = openPage()
      await page.store.getState().start()
      expect(page.store.getState()).toMatchObject({ status: 'askingVoice', askingLang: 'vi' })
      expect(calls('start')).toEqual([])
      page.store.getState().cancelVoice()
      await settle()
      expect(page.store.getState()).toMatchObject({ status: 'idle', askingLang: null })
      expect(calls('start')).toEqual([])
    })

    it('"Read with the default voice" starts with the default voice and is remembered for the book', async () => {
      const page = openPage()
      await page.store.getState().start()
      page.store.getState().chooseDefaultVoice()
      await settle()
      expect(startArgs()).toMatchObject({ voice: 'default', lang: 'vi' })
      expect(page.store.getState().defaultVoiceLangs).toEqual(['vi'])
      page.store.getState().stop()
      await page.store.getState().start()
      await settle()
      expect(calls('start')).toHaveLength(2)
      expect((calls('start')[1]!.args[0] as ReadAloudStartArgs).voice).toBe('default')
      // Another book forgets the choice.
      page.store.getState().setContext({ bookId: OTHER_BOOK, title: 'B', hasCover: false, readAloudApi: () => book, chapterTitleFor: () => null, toast: () => {} })
      expect(page.store.getState().defaultVoiceLangs).toEqual([])
    })

    it('Open voice settings opens them; back in the app with a voice installed, reading starts', async () => {
      const page = openPage()
      await page.store.getState().start()
      expect(await page.store.getState().openVoiceSettings()).toBe(true)
      expect(page.store.getState().status).toBe('askingVoice')
      port.voices.set('vi', 'available')
      hostEmit('lifecycle', { state: 'active' })
      await settle()
      expect(startArgs()).toMatchObject({ voice: 'language', lang: 'vi' })
    })

    it('back in the app still without the voice: the dialog stays', async () => {
      const page = openPage()
      await page.store.getState().start()
      hostEmit('lifecycle', { state: 'active' })
      await settle()
      expect(page.store.getState().status).toBe('askingVoice')
      expect(calls('start')).toEqual([])
    })
  })

  describe('resync (the app comes back, the WebView reloads)', () => {
    it('a session that ended while away: idle and the mark cleared', async () => {
      const page = openPage()
      await page.store.getState().start()
      await playing()
      port.session = null
      hostEmit('lifecycle', { state: 'active' })
      await settle()
      expect(page.store.getState()).toMatchObject({ status: 'idle', sessionId: null })
      expect(book.cursorCalls.at(-1)).toBeNull()
    })

    it('a session still running: status and cursor from the snapshot, nothing restarted', async () => {
      const page = openPage()
      await page.store.getState().start()
      await playing()
      port.session!.status = 'paused'
      port.session!.pauseReason = 'focusLost'
      port.session!.currentKey = '0:7'
      hostEmit('lifecycle', { state: 'active' })
      await settle()
      expect(page.store.getState()).toMatchObject({ status: 'paused', pauseReason: 'focusLost', cursor: { spineIndex: 0, index: 7 } })
      expect(calls('restart')).toEqual([])
    })

    it('after a WebView reload the running session of this book is adopted and requeued from its sentence', async () => {
      const first = openPage()
      await first.store.getState().start()
      await playing()
      port.session!.status = 'playing'
      port.session!.currentKey = '0:6'
      const second = openPage()
      hostEmit('lifecycle', { state: 'active' })
      await settle()
      expect(second.store.getState()).toMatchObject({ status: 'playing', sessionId: sessionId(), cursor: { spineIndex: 0, index: 6 } })
      const restart = calls('restart')[0]!
      expect((restart.args[1] as ReadAloudBatch).items[0]!.key).toBe('0:6')
      expect(restart.args[2]).toBe(true)
      // The look-ahead goes on from there.
      expect(appended().some((b) => b.items[0]!.key === '1:0')).toBe(true)
    })

    it("another book's session is left alone", async () => {
      const first = openPage()
      await first.store.getState().start()
      port.session!.bookId = OTHER_BOOK
      const second = openPage()
      hostEmit('lifecycle', { state: 'active' })
      await settle()
      expect(second.store.getState().status).toBe('idle')
      expect(calls('restart')).toEqual([])
    })
  })

  describe('a page turned by hand (scenario 3, T033)', () => {
    const restarts = () => calls('restart')
    const restartBatch = (i = 0) => restarts()[i]!.args[1] as ReadAloudBatch

    it('while playing: restarts from the first visible sentence of the new place and keeps playing; look-ahead goes on', async () => {
      const page = openPage()
      await page.store.getState().start()
      await playing()
      port.send({ sessionId: sessionId(), type: 'itemStarted', key: '0:4' })
      await settle()
      book.current = { spineIndex: 1, startIndex: 7 }
      page.store.getState().userNavigated()
      await settle()
      expect(restarts()).toHaveLength(1)
      expect(restartBatch().items[0]!.key).toBe('1:7')
      expect(restarts()[0]!.args[2]).toBe(true)
      // The old mark goes at once; the next itemStarted paints the new sentence.
      expect(book.cursorCalls.at(-1)).toBeNull()
      expect(page.store.getState().cursor).toBeNull()
      expect(appended().some((b) => b.items[0]!.key === '2:0')).toBe(true)
    })

    it('while paused: restarts paused', async () => {
      const page = openPage()
      await page.store.getState().start()
      port.send({ sessionId: sessionId(), type: 'state', status: 'paused', pauseReason: 'user' })
      await settle()
      book.current = { spineIndex: 1, startIndex: 0 }
      page.store.getState().userNavigated()
      await settle()
      expect(restarts()[0]!.args[2]).toBe(false)
    })

    it('a pause that only waits for text counts as playing', async () => {
      // Long enough that the look-ahead does not reach the end (a dry queue with the book queued is its end).
      book = new FakeBook(Array.from({ length: 6 }, () => sectionOf(50, 200)))
      book.current = { spineIndex: 0, startIndex: 3 }
      const page = openPage()
      await page.store.getState().start()
      await playing()
      port.send({ sessionId: sessionId(), type: 'state', status: 'paused', pauseReason: 'waitingForText' })
      await settle()
      expect(page.store.getState()).toMatchObject({ status: 'paused', pauseReason: 'waitingForText' })
      book.current = { spineIndex: 4, startIndex: 0 }
      page.store.getState().userNavigated()
      await settle()
      expect(restartBatch().items[0]!.key).toBe('4:0')
      expect(restarts()[0]!.args[2]).toBe(true)
    })

    it('does nothing while idle or while the voice dialog asks', async () => {
      const page = openPage()
      page.store.getState().userNavigated()
      await settle()
      port.voices.set('en', 'missingData')
      await page.store.getState().start()
      expect(page.store.getState().status).toBe('askingVoice')
      page.store.getState().userNavigated()
      await settle()
      expect(restarts()).toEqual([])
      expect(calls('start')).toEqual([])
    })

    it('a turn while the session is still starting restarts from the new place once it has started', async () => {
      const page = openPage()
      const started = page.store.getState().start()
      book.current = { spineIndex: 2, startIndex: 5 }
      page.store.getState().userNavigated()
      await started
      await settle()
      expect(calls('stop')).toEqual([])
      expect(restarts()).toHaveLength(1)
      expect(restartBatch().items[0]!.key).toBe('2:5')
    })

    it('research R4 guard: a displayed section whose live sentence count differs from the queued one is not painted by index', async () => {
      const page = openPage()
      await page.store.getState().start()
      await playing()
      // The live document of the displayed section splits into one sentence more than the text that was queued.
      book.sections[0]!.segments.push(sentence(40, 99))
      port.send({ sessionId: sessionId(), type: 'itemStarted', key: '0:5' })
      await settle()
      expect(book.cursorCalls).not.toContainEqual({ spineIndex: 0, index: 5 })
      expect(restarts()).toHaveLength(1)
      expect(restartBatch().items[0]!.key).toBe('0:3')
    })

    it('the guard checks a section once it is displayed, and a matching one is painted as usual', async () => {
      const page = openPage()
      await page.store.getState().start()
      await playing()
      port.send({ sessionId: sessionId(), type: 'itemStarted', key: '0:5' })
      port.send({ sessionId: sessionId(), type: 'itemStarted', key: '0:6' })
      // Not displayed yet: painted (the page turns to it), checked on a later sentence.
      port.send({ sessionId: sessionId(), type: 'itemStarted', key: '1:0' })
      await settle()
      expect(book.cursorCalls).toEqual([
        { spineIndex: 0, index: 5 },
        { spineIndex: 0, index: 6 },
        { spineIndex: 1, index: 0 },
      ])
      expect(restarts()).toEqual([])
    })

    it('resync(snapshot) is the same as the foreground resync: cursor + status from it; another book → idle', async () => {
      const page = openPage()
      await page.store.getState().start()
      await playing()
      page.store.getState().resync({ ...port.session!, status: 'paused', pauseReason: 'noisy', currentKey: '0:8' })
      expect(page.store.getState()).toMatchObject({ status: 'paused', pauseReason: 'noisy', cursor: { spineIndex: 0, index: 8 } })
      page.store.getState().resync({ ...port.session!, bookId: OTHER_BOOK })
      expect(page.store.getState().status).toBe('idle')
    })
  })

  describe('engine availability and refusals', () => {
    it('no engine adapter at all (Desktop build): start says it needs the latest app; state missing', async () => {
      const page = openPage({}, false)
      expect(page.store.getState().engineState).toBe('missing')
      await page.store.getState().start()
      expect(page.toasts).toEqual(['unavailable'])
      expect(await page.store.getState().checkEngine()).toBe('missing')
    })

    it('checkEngine: ready / no TTS engine / module missing', async () => {
      const page = openPage()
      expect(await page.store.getState().checkEngine()).toBe('ready')
      port.available = false
      expect(await page.store.getState().checkEngine()).toBe('noEngine')
      port.available = true
      port.failWith = 'NOT_AVAILABLE_ON_PLATFORM'
      expect(await page.store.getState().checkEngine()).toBe('missing')
    })

    it('start refused for no engine: "no text-to-speech engine", idle', async () => {
      port.available = false
      const page = openPage()
      await page.store.getState().start()
      expect(page.toasts).toEqual(['noEngine'])
      expect(page.store.getState()).toMatchObject({ status: 'idle', engineState: 'noEngine' })
    })

    it('a build without the module: "needs the latest version of the app"', async () => {
      port.failWith = 'NOT_AVAILABLE_ON_PLATFORM'
      const page = openPage()
      await page.store.getState().start()
      expect(page.toasts).toEqual(['unavailable'])
      expect(page.store.getState().status).toBe('idle')
    })
  })
})

describe('phone Read Aloud helpers', () => {
  it('speechLang keeps valid tags, mends underscores, falls back on junk', () => {
    expect(speechLang('vi')).toBe('vi')
    expect(speechLang(' en_GB ')).toBe('en-GB')
    expect(speechLang('zh-Hant-TW')).toBe('zh-Hant-TW')
    expect(speechLang('fr-$$$')).toBe('fr')
    expect(speechLang('')).toBe('en')
    expect(speechLang('???', 'de')).toBe('de')
  })

  it('takeChunk covers the wanted characters, at least one item, at most 500, texts ≤ 1 000', () => {
    const items = Array.from({ length: 1000 }, (_, i) => ({ key: `0:${i}`, text: 'x'.repeat(10) }))
    expect(takeChunk(items, 25).chunk).toHaveLength(3)
    expect(takeChunk(items, 0).chunk).toHaveLength(1)
    expect(takeChunk(items, 1_000_000).chunk).toHaveLength(500)
    expect(takeChunk([{ key: '0:0', text: 'y'.repeat(1500) }], 10).chunk[0]!.text).toHaveLength(1000)
  })
})
