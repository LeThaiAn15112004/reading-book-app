/**
 * The phone's Read Aloud session (spec 020-6, `specs/020-phone-reader-tools/020-6-read-aloud/contracts/phone-read-aloud-ui.md`)
 * as a store factory. Why a Mobile-only store (research R13): the computer speaks sentence by sentence from the WebView
 * (`readAloudStore` + `webSpeechEngine`); the phone hands a NATIVE queue whole sections ahead of time so reading goes on
 * while the WebView is suspended, and follows its events. The two share the core rules (`app-models/phone-read-aloud.ts`)
 * and the EPUB renderer api, not the store.
 *
 * Everything the session touches comes in through `PhoneReadAloudDeps` (the engine, the audiobook, texts, the speed
 * preference) and `PhoneReadAloudContext` (the open book and its renderer), so the Mobile suite runs it on the real engine
 * and host service over a fake native queue. `phoneReadAloudStore.ts` wires the real ones.
 *
 * Every async step carries the `token` it started with; `stop()`, `ended`, a book change and a restart after the reader
 * moved bump it, so late answers of an older attempt change nothing.
 *
 * A page turned (or a jump made) by the reader restarts reading from the first visible sentence of the new place,
 * keeping play / pause (`userNavigated`, scenario 3, research R10). The reading surface reports only the reader's own
 * moves: the page turns made by `setReadAloudCursor` go through the renderer, never through the surface.
 */
import { create } from 'zustand'
import {
  READ_ALOUD_LOOKAHEAD_CHARS,
  READ_ALOUD_RATES,
  READ_ALOUD_MAX_EMPTY_SECTIONS,
  itemsFromSection,
  lookaheadNeed,
  nextReadAloudRate,
  parseReadAloudItemKey,
  readAloudReducer,
  restartAfterNavigation,
  snapReadAloudRate,
  voiceDecision,
  type ReadAloudCursor,
  type ReadAloudItem,
  type ReadAloudNativeEvent,
  type ReadAloudPauseReason,
  type ReadAloudPhoneStatus,
  type ReadAloudRate,
  type ReadAloudSectionInput,
  type ReadAloudSessionState,
  type ReadAloudSnapshot,
} from '@core'
import type { ReadAloudBatch, ReadAloudEngine, ReadAloudEngineInfo } from '../../../../platforms/readAloudEngine-types'

/** Contract host-read-aloud.md `StartArgs`: an item's text is 1–1 000 characters (segments are ≤ 250 today). */
const MAX_ITEM_CHARS = 1000
/** Well under the contract's 2 000 items per call. */
const MAX_ITEMS_PER_BATCH = 500
const MAX_CHAPTER_TITLE_CHARS = 200
const MAX_METADATA_CHARS = 500
const LANG_TAG = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/

/** What the session needs of the EPUB renderer api (`EpubRendererApi` fits it). Spine indexes are REAL (no cover). */
export interface ReadAloudEpubApi {
  getReadAloudSegments: (mode: 'fromPosition') => ReadAloudSectionInput | null
  getReadAloudSectionAt?: (spineIndex: number) => Promise<ReadAloudSectionInput | null>
  setReadAloudCursor: (cursor: ReadAloudCursor | null) => Promise<void>
  /** Index-aligned with the displayed spine: a synthetic cover is an empty href at 0. */
  getSpineHrefs: () => string[]
}

/** The open EPUB, set by the reading surface; null when no EPUB is open. */
export interface PhoneReadAloudContext {
  bookId: string
  title: string
  author?: string
  hasCover: boolean
  epubApi: () => ReadAloudEpubApi | null
  /** The book's own name for a REAL spine index (`logic/readerPlace.ts`), or null. */
  chapterTitleFor: (spineIndex: number) => string | null
  toast: (text: string) => void
}

export type PhoneReadAloudText =
  | 'play'
  | 'pause'
  | 'stop'
  | 'speed'
  | 'voiceFallback'
  | 'noEngine'
  | 'unavailable'
  | 'endOfBook'
  | 'stopped'
  | 'nothingHere'

export interface PhoneReadAloudDeps {
  /** `null` = no native queue (the Desktop build of the adapter). */
  engine: ReadAloudEngine | null
  /** Read Aloud and an audiobook never speak at once (spec 018 FR-024): pause a playing one. */
  pauseAudiobook: () => void
  text: (key: PhoneReadAloudText, params?: Record<string, string>) => string
  /** The language's name in the app language (`{language}` of the texts). */
  languageName: (lang: string) => string
  loadRate: () => number
  saveRate: (rate: ReadAloudRate) => void
  /** A speed as the strip shows it (`1.25×`, locale digits); the notification's speed labels use it. */
  formatRate?: (rate: ReadAloudRate) => string
  /** Research R2 switch: false = the page follows the spoken sentence but it is not marked. */
  markSentence: boolean
  devLog?: (message: string, detail?: unknown) => void
}

/** Whether the phone can speak at all (the Tools row's availability). */
export type ReadAloudEngineState = 'unknown' | 'ready' | 'noEngine' | 'missing'

export interface PhoneReadAloudState {
  status: ReadAloudPhoneStatus
  sessionId: string | null
  pauseReason: ReadAloudPauseReason | null
  cursor: ReadAloudCursor | null
  rate: ReadAloudRate
  /** The language the voice dialog asks about (status `askingVoice`). */
  askingLang: string | null
  /** "Read with the default voice" chosen this session, per language; cleared when the book changes. */
  defaultVoiceLangs: readonly string[]
  /** Languages already told "no voice: default voice used". */
  warnedLangs: readonly string[]
  /** The last section of the book has been queued. */
  endOfBookQueued: boolean
  engineState: ReadAloudEngineState

  setContext: (context: PhoneReadAloudContext | null) => void
  /** Reads from the first visible sentence; does nothing unless idle. */
  start: () => Promise<void>
  stop: () => void
  togglePlayPause: () => void
  cycleRate: () => void
  chooseDefaultVoice: () => void
  cancelVoice: () => void
  openVoiceSettings: () => Promise<boolean>
  /** Asks the native side whether a TTS engine is there (also warms it up, SC-008). */
  checkEngine: () => Promise<ReadAloudEngineState>
  /** The reader moved (turn, slider, contents, bookmark, mark, a settled scroll off the sentence): restart from there. */
  userNavigated: () => void
  /** The native session as it is now (the foreground resync, research R9); another book's → idle. */
  resync: (snapshot: ReadAloudSnapshot | null) => void
}

/** A section's language as a BCP-47 tag the host accepts (`en_US` → `en-US`); anything unusable → `fallback`. */
export function speechLang(raw: string, fallback = 'en'): string {
  const tag = raw.trim().replace(/_/g, '-')
  if (tag.length <= 35 && LANG_TAG.test(tag)) return tag
  const primary = tag.split('-')[0] ?? ''
  return /^[A-Za-z]{2,8}$/.test(primary) ? primary : fallback
}

/** The book's real spine length: `getSpineHrefs` adds an empty href at 0 for a synthetic cover. */
export function realSpineLength(api: ReadAloudEpubApi): number {
  const hrefs = api.getSpineHrefs()
  return hrefs.length > 0 && hrefs[0] === '' ? hrefs.length - 1 : hrefs.length
}

/** Items from the start of `items` until `wantChars` are covered (at least one item, at most `MAX_ITEMS_PER_BATCH`). */
export function takeChunk(items: readonly ReadAloudItem[], wantChars: number): { chunk: ReadAloudItem[]; chars: number } {
  const chunk: ReadAloudItem[] = []
  let chars = 0
  for (const item of items) {
    if (chunk.length >= MAX_ITEMS_PER_BATCH || (chunk.length > 0 && chars >= wantChars)) break
    const text = item.text.length > MAX_ITEM_CHARS ? item.text.slice(0, MAX_ITEM_CHARS) : item.text
    chunk.push({ key: item.key, text })
    chars += text.length
  }
  return { chunk, chars }
}

function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : undefined
}

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text
}

/** Where reading found text: a section and its speakable items from `from`. */
interface Found {
  section: ReadAloudSectionInput
  items: ReadAloudItem[]
}

const IDLE = {
  status: 'idle' as ReadAloudPhoneStatus,
  sessionId: null,
  pauseReason: null,
  cursor: null,
  askingLang: null,
  endOfBookQueued: false,
}

export function createPhoneReadAloudStore(deps: PhoneReadAloudDeps) {
  const { engine } = deps
  const log = (message: string, detail?: unknown) => deps.devLog?.(message, detail)
  const formatRate = deps.formatRate ?? ((rate: ReadAloudRate) => `${rate}×`)

  let context: PhoneReadAloudContext | null = null
  let token = 0
  /** True while `engine.start` is answering: events of the new session may arrive before its id. */
  let starting = false
  /** The rest of a loaded section not sent yet, and the next section to load. */
  let pending: { section: ReadAloudSectionInput; from: number } | null = null
  let nextSpine = 0
  let spineLength = 0
  /** No section after what is queued has text: a drained queue is the end of the book. */
  let noMoreText = false
  /** The lookahead starts once the first word is heard (SC-008: nothing else is loaded before it). */
  let lookaheadStarted = false
  let startQueuedChars = 0
  /** `pending` / `nextSpine` describe the native queue (false after adopting a session this page did not start). */
  let pointersKnown = false
  let filling = false
  let refillAfter: number | null = null
  /** A start waiting for the voice dialog. */
  let pendingStart: Found | null = null
  /** The reader moved while the session was starting: restart from the new place once it has an id. */
  let navigatedWhileStarting = false
  /** Research R4 guard: how many sentences each queued section had, and the last one checked against its live page. */
  const queuedCounts = new Map<number, number>()
  let checkedSpine: number | null = null

  const resetPointers = () => {
    pending = null
    nextSpine = 0
    noMoreText = false
    lookaheadStarted = false
    startQueuedChars = 0
    pointersKnown = false
    refillAfter = null
    pendingStart = null
    navigatedWhileStarting = false
    queuedCounts.clear()
    checkedSpine = null
  }

  const store = create<PhoneReadAloudState>()((set, get) => {
    const api = () => context?.epubApi() ?? null
    const toast = (key: PhoneReadAloudText, params?: Record<string, string>) => context?.toast(deps.text(key, params))

    const showCursor = (cursor: ReadAloudCursor | null) => {
      const epub = api()
      if (!epub) return
      const run = epub.setReadAloudCursor(cursor)
      const settled = cursor && !deps.markSentence ? run.then(() => epub.setReadAloudCursor(null)) : run
      settled.catch((error: unknown) => log('read aloud: cursor', error))
    }

    /** Back to idle here (the native session is ended separately, if at all). */
    const resetLocal = () => {
      token += 1
      starting = false
      resetPointers()
      set({ ...IDLE })
      showCursor(null)
    }

    const batchFor = (section: ReadAloudSectionInput, items: ReadAloudItem[], endOfBook: boolean): ReadAloudBatch => {
      queuedCounts.set(section.spineIndex, section.segments.length)
      const title = context?.chapterTitleFor(section.spineIndex)
      const batch: ReadAloudBatch = { items, lang: speechLang(section.lang), endOfBook }
      if (title) batch.chapterTitle = clip(title, MAX_CHAPTER_TITLE_CHARS)
      return batch
    }

    /** Sends `found`'s first chunk: sets `pending` / `nextSpine`; answers the chunk and whether it ends the book. */
    const placeChunk = (found: Found, wantChars: number) => {
      const { chunk, chars } = takeChunk(found.items, wantChars)
      const sectionDone = chunk.length === found.items.length
      const lastIndex = parseReadAloudItemKey(chunk[chunk.length - 1]!.key)?.index ?? found.section.endIndex
      nextSpine = found.section.spineIndex + 1
      pending = sectionDone ? null : { section: found.section, from: lastIndex + 1 }
      const last = sectionDone && nextSpine >= spineLength
      return { chunk, chars, last }
    }

    /** Reached the end with nothing more to say: the session ends here, as at the end of the book. */
    const finishAtEnd = () => {
      const hadSession = get().sessionId !== null
      resetLocal()
      toast('endOfBook')
      if (hadSession && engine) void engine.stop().catch(() => undefined)
    }

    /** Appends whole sections (chunked) until the look-ahead is covered or the book ends. */
    const fill = async (queued: number): Promise<void> => {
      if (!engine || !pointersKnown) return
      if (filling) {
        refillAfter = queued
        return
      }
      const my = token
      filling = true
      try {
        let need = lookaheadNeed(queued)
        while (need > 0 && my === token && !get().endOfBookQueued) {
          if (!pending) {
            const epub = api()
            if (nextSpine >= spineLength || !epub?.getReadAloudSectionAt) {
              noMoreText = true
              break
            }
            const spine = nextSpine
            nextSpine += 1
            const section = await epub.getReadAloudSectionAt(spine)
            if (my !== token) return
            if (!section) {
              noMoreText = true
              break
            }
            pending = { section, from: section.startIndex }
          }
          const items = itemsFromSection(pending.section, pending.from)
          if (items.length === 0) {
            // A section with nothing to say (an image, a separator) is skipped.
            pending = null
            continue
          }
          const section = pending.section
          const placed = placeChunk({ section, items }, need)
          const remaining = await engine.append(batchFor(section, placed.chunk, placed.last))
          if (my !== token) return
          if (placed.last) {
            noMoreText = true
            set({ endOfBookQueued: true })
          }
          need = lookaheadNeed(remaining)
        }
      } catch (error) {
        // A session that ended meanwhile (NO_SESSION) is reported by its `ended` event.
        log('read aloud: append', error)
      } finally {
        filling = false
      }
      if (my !== token) return
      if (refillAfter !== null) {
        const again = refillAfter
        refillAfter = null
        void fill(again)
        return
      }
      const s = get()
      if (noMoreText && !pending && s.status === 'paused' && s.pauseReason === 'waitingForText') finishAtEnd()
    }

    /** From the first visible sentence, the first section with text (empty ones skipped, Desktop's limit). */
    const firstSectionWithText = async (epub: ReadAloudEpubApi, my: number): Promise<Found | null> => {
      let section = epub.getReadAloudSegments('fromPosition')
      let empties = 0
      while (section) {
        const items = itemsFromSection(section, section.startIndex)
        if (items.length > 0) return { section, items }
        empties += 1
        const next = section.spineIndex + 1
        if (empties >= READ_ALOUD_MAX_EMPTY_SECTIONS || next >= spineLength || !epub.getReadAloudSectionAt) return null
        section = await epub.getReadAloudSectionAt(next)
        if (my !== token) return null
      }
      return null
    }

    const failStart = (error: unknown) => {
      const code = errorCode(error)
      log('read aloud: start failed', error)
      resetLocal()
      if (code === 'ENGINE_UNAVAILABLE') {
        set({ engineState: 'noEngine' })
        toast('noEngine')
      } else if (code === 'NOT_AVAILABLE_ON_PLATFORM' || code === 'UNKNOWN_METHOD') {
        set({ engineState: 'missing' })
        toast('unavailable')
      } else toast('stopped')
    }

    const begin = async (found: Found, voice: 'language' | 'default', my: number) => {
      const ctx = context
      if (!engine || !ctx || my !== token) return
      set({ status: 'starting', askingLang: null })
      const placed = placeChunk(found, READ_ALOUD_LOOKAHEAD_CHARS)
      startQueuedChars = placed.chars - (placed.chunk[0]?.text.length ?? 0)
      pointersKnown = true
      starting = true
      let sessionId: string
      try {
        sessionId = await engine.start({
          ...batchFor(found.section, placed.chunk, placed.last),
          bookId: ctx.bookId,
          voice,
          rate: get().rate,
          metadata: {
            title: clip(ctx.title.trim(), MAX_METADATA_CHARS) || ctx.bookId,
            ...(ctx.author?.trim() ? { author: clip(ctx.author.trim(), MAX_METADATA_CHARS) } : {}),
            hasCover: ctx.hasCover,
          },
          labels: {
            play: deps.text('play'),
            pause: deps.text('pause'),
            stop: deps.text('stop'),
            speed: READ_ALOUD_RATES.map((step) => deps.text('speed', { rate: formatRate(step) })),
          },
        })
      } catch (error) {
        starting = false
        if (my === token) failStart(error)
        return
      }
      starting = false
      if (my !== token) {
        // Stopped (or the book closed) while it was starting: end the session that just began.
        void engine.stop().catch(() => undefined)
        return
      }
      if (placed.last) {
        noMoreText = true
        set({ endOfBookQueued: true })
      }
      if (get().sessionId === null) set({ sessionId })
      if (navigatedWhileStarting) {
        navigatedWhileStarting = false
        void restartFromView(true)
        return
      }
      // The first word may already have been heard (its event came with the answer).
      if (get().status === 'playing' && !lookaheadStarted) {
        lookaheadStarted = true
        void fill(startQueuedChars)
      }
    }

    /** After a WebView reload the native session goes on, but what it holds is unknown: requeue from its sentence. */
    const adoptSession = async (snapshot: ReadAloudSnapshot, cursor: ReadAloudCursor | null) => {
      pointersKnown = true
      lookaheadStarted = true
      if (snapshot.endOfBook) {
        noMoreText = true
        set({ endOfBookQueued: true })
        return
      }
      const epub = api()
      if (!engine || !cursor || !epub?.getReadAloudSectionAt) return
      const my = token
      spineLength = realSpineLength(epub)
      const section = await epub.getReadAloudSectionAt(cursor.spineIndex)
      if (my !== token || !section) return
      const items = itemsFromSection(section, cursor.index)
      if (items.length === 0) return
      const placed = placeChunk({ section, items }, READ_ALOUD_LOOKAHEAD_CHARS)
      const play = snapshot.status !== 'paused' || snapshot.pauseReason === 'waitingForText'
      try {
        const queued = await engine.restart(batchFor(section, placed.chunk, placed.last), play)
        if (my !== token) return
        if (placed.last) {
          noMoreText = true
          set({ endOfBookQueued: true })
        }
        void fill(queued)
      } catch (error) {
        log('read aloud: adopt', error)
      }
    }

    /** Whether native should go on speaking after a restart: playing, starting, or paused only to wait for text. */
    const keepsPlaying = (): boolean => {
      const s = get()
      return restartAfterNavigation(s.status) === 'restart-playing' || (s.status === 'paused' && s.pauseReason === 'waitingForText')
    }

    /** Flushes the native queue and reads from the first visible sentence (same session, same voice). */
    const restartFromView = async (play: boolean): Promise<void> => {
      const epub = api()
      if (!engine || !epub || get().sessionId === null) return
      token += 1
      const my = token
      resetPointers()
      spineLength = realSpineLength(epub)
      set({ cursor: null, endOfBookQueued: false })
      showCursor(null)
      try {
        const found = await firstSectionWithText(epub, my)
        if (my !== token) return
        if (!found) {
          get().stop()
          toast('nothingHere')
          return
        }
        const placed = placeChunk(found, READ_ALOUD_LOOKAHEAD_CHARS)
        pointersKnown = true
        lookaheadStarted = true
        const queued = await engine.restart(batchFor(found.section, placed.chunk, placed.last), play)
        if (my !== token) return
        if (placed.last) {
          noMoreText = true
          set({ endOfBookQueued: true })
        }
        void fill(queued)
      } catch (error) {
        // A session that ended meanwhile (NO_SESSION) is reported by its `ended` event.
        log('read aloud: restart', error)
      }
    }

    /**
     * Research R4 guard: the sentences were counted on the section's text when it was queued (possibly off-DOM); once the
     * section is the displayed one, its live count must match, or the index would mark the wrong sentence. Checked once
     * per section, on the first sentence started while it is displayed.
     */
    const liveCountDiffers = (cursor: ReadAloudCursor): boolean => {
      if (checkedSpine === cursor.spineIndex) return false
      const expected = queuedCounts.get(cursor.spineIndex)
      const epub = api()
      if (expected === undefined || !epub) return false
      const shown = epub.getReadAloudSegments('fromPosition')
      // Not displayed yet: the cursor turns to it, and a later sentence checks it.
      if (!shown || shown.spineIndex !== cursor.spineIndex) return false
      checkedSpine = cursor.spineIndex
      return shown.segments.length !== expected
    }

    const onEvent = (event: ReadAloudNativeEvent) => {
      // The engine delivers events of its current session only; one that arrives while `start` is answering is ours.
      if (get().sessionId === null && starting && get().status === 'starting') set({ sessionId: event.sessionId })
      const s = get()
      if (s.sessionId === null || event.sessionId !== s.sessionId) return
      const before: ReadAloudSessionState = { status: s.status, sessionId: s.sessionId, cursor: s.cursor, pauseReason: s.pauseReason }
      const after = readAloudReducer(before, event)
      switch (event.type) {
        case 'itemStarted':
          if (after.cursor) {
            if (liveCountDiffers(after.cursor)) {
              log('read aloud: the displayed section has another sentence count; restarting from the page', after.cursor)
              void restartFromView(keepsPlaying())
              return
            }
            set({ cursor: after.cursor })
            showCursor(after.cursor)
          }
          return
        case 'state':
          set({ status: after.status, pauseReason: after.pauseReason })
          if (after.status === 'playing' && !lookaheadStarted && !starting) {
            lookaheadStarted = true
            void fill(startQueuedChars)
          } else if (after.status === 'paused' && after.pauseReason === 'waitingForText') {
            if (noMoreText && !pending) finishAtEnd()
            else void fill(0)
          }
          return
        case 'needText':
          void fill(event.queuedChars)
          return
        case 'rate': {
          // The notification's speed button (native already speaks at it): show it and remember it, as the strip does.
          const rate = snapReadAloudRate(event.rate)
          if (rate !== s.rate) {
            set({ rate })
            deps.saveRate(rate)
          }
          return
        }
        case 'voiceFallback': {
          const lang = event.lang
          if (s.warnedLangs.includes(lang)) return
          set({ warnedLangs: [...s.warnedLangs, lang] })
          toast('voiceFallback', { language: deps.languageName(lang) })
          return
        }
        case 'ended':
          resetLocal()
          if (event.reason === 'endOfBook') toast('endOfBook')
          else if (event.reason === 'error') {
            log('read aloud: engine error', event.code)
            toast('stopped')
          }
          return
      }
    }

    const recheckVoice = async () => {
      const s = get()
      const lang = s.askingLang
      if (!engine || s.status !== 'askingVoice' || !lang || !pendingStart) return
      const my = token
      try {
        const check = await engine.checkVoice(lang)
        if (my !== token || get().status !== 'askingVoice' || check !== 'available' || !pendingStart) return
        const found = pendingStart
        pendingStart = null
        await begin(found, 'language', my)
      } catch (error) {
        log('read aloud: voice recheck', error)
      }
    }

    const onResync = (snapshot: ReadAloudSnapshot | null) => {
      const s = get()
      if (s.status === 'askingVoice') {
        void recheckVoice()
        return
      }
      if (s.engineState === 'noEngine') void get().checkEngine()
      if (!context || starting || s.status === 'checkingVoice') return
      if (!snapshot || snapshot.bookId !== context.bookId) {
        // The session ended while the app was away (or it is another book's): nothing of it is shown here.
        if (s.sessionId !== null) resetLocal()
        return
      }
      const cursor = snapshot.currentKey ? parseReadAloudItemKey(snapshot.currentKey) : null
      const adopted = s.sessionId !== snapshot.sessionId
      // The speed may have been changed from the notification while the app was away (its `rate` event missed).
      const rate = snapReadAloudRate(snapshot.rate)
      if (rate !== s.rate) deps.saveRate(rate)
      set({
        sessionId: snapshot.sessionId,
        status: snapshot.status,
        pauseReason: snapshot.status === 'paused' ? snapshot.pauseReason : null,
        cursor,
        rate,
      })
      if (cursor) showCursor(cursor)
      if (adopted) {
        token += 1
        resetPointers()
        void adoptSession(snapshot, cursor)
      }
    }

    if (engine) {
      engine.onEvent(onEvent)
      engine.onResync(onResync)
    }

    return {
      ...IDLE,
      rate: snapReadAloudRate(deps.loadRate()),
      defaultVoiceLangs: [],
      warnedLangs: [],
      engineState: engine ? 'unknown' : 'missing',

      setContext: (next) => {
        const previous = context
        context = next
        const changed = !next || (previous !== null && previous.bookId !== next.bookId)
        if (!changed) return
        if (get().status !== 'idle') get().stop()
        pendingStart = null
        set({ defaultVoiceLangs: [], warnedLangs: [] })
      },

      start: async () => {
        const ctx = context
        if (!engine) {
          ctx?.toast(deps.text('unavailable'))
          return
        }
        const epub = ctx?.epubApi()
        if (!ctx || !epub || get().status !== 'idle') return
        deps.pauseAudiobook()
        token += 1
        const my = token
        resetPointers()
        spineLength = realSpineLength(epub)
        set({ ...IDLE, status: 'checkingVoice' })
        try {
          const found = await firstSectionWithText(epub, my)
          if (my !== token) return
          if (!found) {
            resetLocal()
            toast('nothingHere')
            return
          }
          const lang = speechLang(found.section.lang)
          const check = await engine.checkVoice(lang)
          if (my !== token) return
          const decision = voiceDecision(check, get().defaultVoiceLangs.includes(lang))
          if (decision === 'ask') {
            pendingStart = found
            set({ status: 'askingVoice', askingLang: lang })
            return
          }
          await begin(found, decision === 'speak' ? 'language' : 'default', my)
        } catch (error) {
          if (my === token) failStart(error)
        }
      },

      stop: () => {
        const hadSession = get().sessionId !== null
        resetLocal()
        if (hadSession && engine) void engine.stop().catch(() => undefined)
      },

      togglePlayPause: () => {
        const s = get()
        if (!engine || s.sessionId === null) return
        if (s.status === 'playing' || s.status === 'starting') {
          engine.pause().catch((error: unknown) => log('read aloud: pause', error))
          return
        }
        if (s.status !== 'paused') return
        deps.pauseAudiobook()
        if (s.pauseReason === 'waitingForText') {
          // The queue ran dry: more text resumes it by itself (native), or the book is over.
          if (noMoreText && !pending) finishAtEnd()
          else void fill(0)
          return
        }
        engine.resume().catch((error: unknown) => log('read aloud: resume', error))
      },

      cycleRate: () => {
        const rate = nextReadAloudRate(get().rate)
        set({ rate })
        deps.saveRate(rate)
        if (engine && get().sessionId !== null) engine.setRate(rate).catch((error: unknown) => log('read aloud: rate', error))
      },

      chooseDefaultVoice: () => {
        const s = get()
        const found = pendingStart
        if (s.status !== 'askingVoice' || !found || !s.askingLang) return
        pendingStart = null
        if (!s.defaultVoiceLangs.includes(s.askingLang)) set({ defaultVoiceLangs: [...s.defaultVoiceLangs, s.askingLang] })
        void begin(found, 'default', token)
      },

      cancelVoice: () => {
        if (get().status !== 'askingVoice') return
        resetLocal()
      },

      openVoiceSettings: async () => {
        if (!engine) return false
        try {
          return await engine.openVoiceSettings()
        } catch (error) {
          log('read aloud: voice settings', error)
          return false
        }
      },

      checkEngine: async () => {
        if (!engine) {
          set({ engineState: 'missing' })
          return 'missing'
        }
        let info: ReadAloudEngineInfo
        try {
          info = await engine.engine()
        } catch {
          info = { available: false, missingModule: false }
        }
        const state: ReadAloudEngineState = info.missingModule ? 'missing' : info.available ? 'ready' : 'noEngine'
        set({ engineState: state })
        return state
      },

      userNavigated: () => {
        const s = get()
        // Still finding the first sentence or waiting for `start`'s answer: restart once the session has its id.
        if (s.status === 'checkingVoice' || (s.status === 'starting' && s.sessionId === null)) {
          navigatedWhileStarting = true
          return
        }
        if (s.sessionId === null || restartAfterNavigation(s.status) === 'none') return
        void restartFromView(keepsPlaying())
      },

      resync: (snapshot) => onResync(snapshot),
    }
  })

  return store
}

export type PhoneReadAloudStore = ReturnType<typeof createPhoneReadAloudStore>
