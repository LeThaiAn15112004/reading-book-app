import { create } from 'zustand'
import {
  findTranslationLanguage,
  modelDisplayName,
  normalizeTranslationLanguage,
  resolveTranslationRoute,
  resolveTranslationSource,
  type TtsEngine,
} from '@core'
import { translationApi, type TranslationErrorCode, type TranslationProgress } from '../../../../bridge'
import { createWebSpeechEngine } from '../../../../components/reader/tts/webSpeechEngine'
import { useReadAloudStore } from '../readAloud/readAloudStore'
import { clampPanelSize, type PanelPosition, type PanelSize } from '../floatingPanel/panelGeometry'
import { getT } from '../../../../i18n'
import { useAppToastStore } from '../../../../hooks/app/appToastStore'
import { startResponsiveness } from '../../../../hooks/app/stepTimer'

export type TranslationStatus = 'idle' | 'loading-model' | 'translating' | 'done' | 'error'

export type TranslationLoadProgressState = {
  /** 0–100 over all model files, or null until the engine reports a total. */
  percent: number | null
  loadedBytes: number | null
  totalBytes: number | null
  /** True once bytes actually come over the network (vs. a load from the local cache). */
  downloading: boolean
}

export type TranslationPopoverState = {
  sourceText: string
}

const PREFS_STORAGE_KEY = 'reading-book.translation.prefs'
const PANEL_POSITION_STORAGE_KEY = 'reading-book.translationPanelPosition'
const PANEL_SIZE_STORAGE_KEY = 'reading-book.translationPanelSize'

/** Remembers where/how big the user last dragged/resized the panel — same convention as the
 *  search/word-count panels' `panelPosition`/`panelSize`. */
function readStoredPanelPosition(): PanelPosition | null {
  try {
    const raw = localStorage.getItem(PANEL_POSITION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PanelPosition> | null
    if (typeof parsed?.top === 'number' && typeof parsed.left === 'number') {
      return { top: parsed.top, left: parsed.left }
    }
    return null
  } catch {
    return null
  }
}

function writeStoredPanelPosition(position: PanelPosition | null): void {
  try {
    if (position) localStorage.setItem(PANEL_POSITION_STORAGE_KEY, JSON.stringify(position))
    else localStorage.removeItem(PANEL_POSITION_STORAGE_KEY)
  } catch {
    /* ignore quota / private mode */
  }
}

function readStoredPanelSize(): PanelSize | null {
  try {
    const raw = localStorage.getItem(PANEL_SIZE_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PanelSize> | null
    if (typeof parsed?.width === 'number' && typeof parsed.height === 'number') {
      return clampPanelSize({ width: parsed.width, height: parsed.height })
    }
    return null
  } catch {
    return null
  }
}

function writeStoredPanelSize(size: PanelSize | null): void {
  try {
    if (size) localStorage.setItem(PANEL_SIZE_STORAGE_KEY, JSON.stringify(size))
    else localStorage.removeItem(PANEL_SIZE_STORAGE_KEY)
  } catch {
    /* ignore quota / private mode */
  }
}
const MAX_RECENT = 4
const FALLBACK_SOURCE = 'en'

type StoredPrefs = { targetLang: string; recentTargets: string[] }

/** The UI language when it isn't English (most books are), otherwise Vietnamese. */
function defaultTarget(): string {
  const ui = normalizeTranslationLanguage(navigator.language)
  return ui && ui !== 'en' ? ui : 'vi'
}

function readStoredPrefs(): StoredPrefs {
  try {
    const parsed = JSON.parse(localStorage.getItem(PREFS_STORAGE_KEY) ?? 'null') as Partial<StoredPrefs> | null
    const targetLang =
      typeof parsed?.targetLang === 'string' && findTranslationLanguage(parsed.targetLang)
        ? parsed.targetLang
        : defaultTarget()
    const recentTargets = Array.isArray(parsed?.recentTargets)
      ? parsed.recentTargets.filter((code): code is string => typeof code === 'string' && !!findTranslationLanguage(code))
      : []
    return { targetLang, recentTargets: recentTargets.slice(0, MAX_RECENT) }
  } catch {
    return { targetLang: defaultTarget(), recentTargets: [] }
  }
}

function writeStoredPrefs(prefs: StoredPrefs): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    /* ignore quota / private mode */
  }
}

/** A target that differs from `source` — the saved one when possible. */
function targetFor(source: string, preferred: string): string {
  if (preferred !== source) return preferred
  return source === 'en' ? 'vi' : 'en'
}

/** A request that failed with one of these failed because its model could not be loaded. */
const LOAD_FAILURE_CODES: ReadonlySet<TranslationErrorCode> = new Set<TranslationErrorCode>([
  'MODEL_LOAD_FAILED',
  'NETWORK_UNAVAILABLE',
  'WORKER_FAILED',
])

function withoutLoad(
  loads: Record<string, TranslationLoadProgressState>,
  modelId: string,
): Record<string, TranslationLoadProgressState> {
  if (!(modelId in loads)) return loads
  const next = { ...loads }
  delete next[modelId]
  return next
}

let ttsEngine: TtsEngine | null = null
function tts(): TtsEngine {
  ttsEngine ??= createWebSpeechEngine()
  return ttsEngine
}

type TranslationContext = {
  setToast: (message: string | null) => void
}

type TranslationState = TranslationContext & {
  /** Toolbar "Translate" mode: every finished selection opens the popover. */
  mode: boolean
  popover: TranslationPopoverState | null
  sourceLang: string
  /**
   * The user picked the source by hand (now or in an earlier session — remembered per book, spec 011 FR-007a) — stop
   * overwriting it from each selection's `lang`.
   */
  sourceLocked: boolean
  /** The open book: where a hand-picked source is remembered. */
  bookId: string | null
  targetLang: string
  recentTargets: string[]
  status: TranslationStatus
  progress: TranslationLoadProgressState | null
  /** The route needs the large multilingual model (worth warning about before a big download). */
  multilingual: boolean
  result: string | null
  error: { code: TranslationErrorCode; message: string } | null
  /** Id of the in-flight request; results for any other id are stale and dropped. */
  requestId: string | null
  /** The model of the current request's route (null when none runs): its load is what the panel shows. */
  routeModelId: string | null
  /**
   * Spec 020-7 FR-018i / FR-018e: every model load in progress, fed by EVERY progress event whatever its request — a
   * download goes on after the panel closed, and reopening Translate for the same pair shows it. Removed on `ready`.
   */
  modelLoads: Record<string, TranslationLoadProgressState>
  speaking: boolean
  /** Where the user last dragged the panel to — null = default (centered). Not a per-book value
   *  (a layout preference), so `resetForNewBook` leaves it. */
  panelPosition: PanelPosition | null
  /** True while the header drag handle is being dragged — drives the grabbing cursor. */
  panelDragging: boolean
  /** User-resized panel size — null = default CSS size. Not per-book, like `panelPosition`. */
  panelSize: PanelSize | null
  /** True while a resize handle is being dragged — drives the resize cursor. */
  panelResizing: boolean

  setContext: (context: TranslationContext) => void
  setMode: (on: boolean) => void
  /** Opens the popover for a selection regardless of mode (context menu "Translate"). */
  openForSelection: (info: TranslationSelection) => void
  close: () => void
  setSourceLang: (code: string) => void
  setTargetLang: (code: string) => void
  swapLanguages: () => void
  retry: () => void
  copyResult: () => void
  toggleSpeak: () => void
  handleProgress: (progress: TranslationProgress) => void
  /**
   * Per-book reset: closes the popover, drops the previous book's source, then loads the source remembered for
   * `bookId` (none → the selection's language / the default, as before).
   */
  resetForNewBook: (bookId: string | undefined) => void
  setPanelPosition: (position: PanelPosition | null) => void
  setPanelDragging: (dragging: boolean) => void
  setPanelSize: (size: PanelSize | null) => void
  setPanelResizing: (resizing: boolean) => void
}

/** What the popover needs from a selection — an EPUB or a PDF selection both provide it. */
export type TranslationSelection = { text: string; lang: string }

const stored = readStoredPrefs()

/**
 * Selection → translation popover. Owns the popover's state and the request lifecycle (one
 * request at a time; switching language or selection cancels the previous one in the worker).
 * `useReaderTranslation` is the thin React adapter: context sync, the IPC progress subscription,
 * and cleanup on book change / unmount.
 */
export const useTranslationStore = create<TranslationState>()((set, get) => {
  const stopSpeaking = () => {
    if (!get().speaking) return
    tts().cancel()
    set({ speaking: false })
  }

  const cancelInFlight = () => {
    const { requestId } = get()
    if (requestId) void translationApi.cancel(requestId).catch(() => {})
    set({ requestId: null, routeModelId: null })
  }

  /** A load finished: announce it app-wide unless the open panel is the one waiting for it (FR-018f / FR-018i). */
  const announceReady = (modelId: string, load: TranslationLoadProgressState | undefined) => {
    // A load from the local cache is not a download: nothing to announce.
    if (!load?.downloading) return
    const { popover, routeModelId } = get()
    if (popover && routeModelId === modelId) return
    const t = getT()
    const ref = modelDisplayName(modelId)
    useAppToastStore.getState().announceOnce(`model-ready:${modelId}`, 'reader.tools.translate.modelReady', {
      name: t(ref.key, ref.params),
    })
  }

  const run = async () => {
    const { popover, sourceLang, targetLang } = get()
    if (!popover) return
    cancelInFlight()
    stopSpeaking()

    const route = resolveTranslationRoute(sourceLang, targetLang)
    const requestId = crypto.randomUUID()
    const routeModelId = route?.modelId ?? null
    // FR-018i: a load of this model already running (started by an earlier request) shows at once.
    const running = routeModelId ? get().modelLoads[routeModelId] : undefined
    set({
      requestId,
      routeModelId,
      status: running ? 'loading-model' : 'translating',
      progress: running ?? null,
      result: null,
      error: null,
      multilingual: route?.multilingual ?? false,
    })

    // Spec 020-7 (R13): developer timing of a translation (no-op unless timing is on).
    const timing = startResponsiveness('translate')
    const result = await translationApi
      .translate({ requestId, text: popover.sourceText, sourceLang, targetLang })
      .catch((err: unknown) => ({
        state: 'error' as const,
        code: 'WORKER_FAILED' as const,
        message: err instanceof Error ? err.message : String(err),
      }))
    // Superseded (new selection, language change, close) while this one was running.
    if (get().requestId !== requestId) return
    if (result.state === 'ok') timing.end()
    // The model is in memory (a result), or its load failed: no load of it runs any more.
    if (routeModelId && (result.state === 'ok' || LOAD_FAILURE_CODES.has(result.code))) {
      set({ modelLoads: withoutLoad(get().modelLoads, routeModelId) })
    }
    if (result.state === 'ok') {
      set({ requestId: null, routeModelId: null, status: 'done', result: result.text, progress: null })
    } else {
      set({
        requestId: null,
        routeModelId: null,
        status: 'error',
        error: { code: result.code, message: result.message },
        progress: null,
      })
    }
  }

  const open = (info: TranslationSelection) => {
    const text = info.text.trim()
    if (!text) return
    const sourceLang = resolveTranslationSource({
      remembered: get().sourceLocked ? get().sourceLang : null,
      selectionLang: info.lang,
      fallback: FALLBACK_SOURCE,
    })
    set({
      popover: { sourceText: text },
      sourceLang,
      targetLang: targetFor(sourceLang, readStoredPrefs().targetLang),
    })
    void run()
  }

  /** Remember a hand-picked source for the open book. Best-effort: a failure only means it is not remembered. */
  const rememberSource = (code: string) => {
    const { bookId } = get()
    if (!bookId) return
    translationApi
      .setSourceLanguage(bookId, code)
      .then((result) => {
        if (!result.ok) console.warn(`[translation] source language not remembered (${result.code})`)
      })
      .catch(() => {
        /* not available on this host (Mobile) or Main gone: keep the per-session behaviour */
      })
  }

  return {
    setToast: () => {},
    mode: false,
    popover: null,
    sourceLang: FALLBACK_SOURCE,
    sourceLocked: false,
    bookId: null,
    targetLang: stored.targetLang,
    recentTargets: stored.recentTargets,
    status: 'idle',
    progress: null,
    multilingual: false,
    result: null,
    error: null,
    requestId: null,
    routeModelId: null,
    modelLoads: {},
    speaking: false,
    panelPosition: readStoredPanelPosition(),
    panelDragging: false,
    panelSize: readStoredPanelSize(),
    panelResizing: false,

    setContext: (context) => set(context),

    setMode: (on) => {
      set({ mode: on })
      if (!on) get().close()
    },

    openForSelection: open,

    close: () => {
      cancelInFlight()
      stopSpeaking()
      set({ popover: null, status: 'idle', progress: null, result: null, error: null })
    },

    setSourceLang: (code) => {
      if (!findTranslationLanguage(code) || code === get().sourceLang) return
      set({ sourceLang: code, sourceLocked: true })
      rememberSource(code)
      void run()
    },

    setTargetLang: (code) => {
      if (!findTranslationLanguage(code) || code === get().targetLang) return
      const recentTargets = [code, ...get().recentTargets.filter((c) => c !== code)].slice(0, MAX_RECENT)
      set({ targetLang: code, recentTargets })
      writeStoredPrefs({ targetLang: code, recentTargets })
      void run()
    },

    swapLanguages: () => {
      const { sourceLang, targetLang, result } = get()
      set({ sourceLang: targetLang, targetLang: sourceLang, sourceLocked: true })
      // Swap is a hand choice of the source too (spec 011 FR-007a).
      rememberSource(targetLang)
      // Swapping after a result translates the result back — the useful reading of "swap".
      const popover = get().popover
      if (popover && result) set({ popover: { ...popover, sourceText: result } })
      void run()
    },

    retry: () => {
      void run()
    },

    copyResult: () => {
      const { result, setToast } = get()
      if (!result) return
      navigator.clipboard.writeText(result).then(
        () => setToast(getT()('reader.tools.translate.toast.copied')),
        () => setToast(getT()('reader.tools.translate.toast.copyFailed')),
      )
    },

    toggleSpeak: () => {
      const { result, speaking, targetLang, setToast } = get()
      if (speaking) {
        stopSpeaking()
        return
      }
      if (!result) return
      const engine = tts()
      if (!engine.isSupported()) {
        setToast(getT()('reader.tools.translate.toast.speechUnavailable'))
        return
      }
      // One voice at a time: the book's read-aloud and this share the OS speech engine.
      const readAloud = useReadAloudStore.getState()
      if (readAloud.status !== 'idle') readAloud.stop()
      set({ speaking: true })
      engine.speak(
        { text: result, lang: targetLang, rate: 1, volume: 1 },
        {
          onEnd: () => set({ speaking: false }),
          onError: () => {
            set({ speaking: false })
            setToast(getT()('reader.tools.translate.toast.speechFailed'))
          },
        },
      )
    },

    handleProgress: (progress) => {
      const { modelId } = progress
      const loads = get().modelLoads
      // Shown by the current request when it runs on this model — whichever request started the load (FR-018i).
      const current = get().requestId !== null && (get().routeModelId === modelId || progress.requestId === get().requestId)
      if (progress.status === 'ready') {
        const finished = loads[modelId]
        set({ modelLoads: withoutLoad(loads, modelId) })
        if (current) set({ status: 'translating', progress: null })
        announceReady(modelId, finished)
        return
      }
      const previous = loads[modelId]
      const next: TranslationLoadProgressState = {
        percent: previous?.percent ?? null,
        loadedBytes: previous?.loadedBytes ?? null,
        totalBytes: previous?.totalBytes ?? null,
        downloading: (previous?.downloading ?? false) || progress.status === 'download',
      }
      if (progress.status === 'total') {
        next.percent = progress.progress ?? null
        next.loadedBytes = progress.loadedBytes ?? null
        next.totalBytes = progress.totalBytes ?? null
      }
      set({ modelLoads: { ...loads, [modelId]: next } })
      if (current) set({ status: 'loading-model', progress: next })
    },

    resetForNewBook: (bookId) => {
      get().close()
      set({ sourceLocked: false, sourceLang: FALLBACK_SOURCE, bookId: bookId ?? null })
      if (!bookId) return
      translationApi
        .getSourceLanguage(bookId)
        .then((result) => {
          // Another book opened meanwhile, or the user already picked a source by hand: this answer is stale.
          if (get().bookId !== bookId || get().sourceLocked) return
          if (!result.ok) {
            console.warn(`[translation] remembered source language not read (${result.code})`)
            return
          }
          if (!result.lang || !findTranslationLanguage(result.lang)) return
          const translatedWith = get().popover ? get().sourceLang : null
          set({ sourceLang: result.lang, sourceLocked: true })
          // A selection translated before this answer arrived used the fallback: translate it again.
          if (translatedWith !== null && translatedWith !== result.lang) {
            set({ targetLang: targetFor(result.lang, get().targetLang) })
            void run()
          }
        })
        .catch(() => {
          /* not available on this host (Mobile) or Main gone: keep the per-session behaviour */
        })
    },

    setPanelPosition: (position) => {
      set({ panelPosition: position })
      writeStoredPanelPosition(position)
    },

    setPanelDragging: (dragging) => set({ panelDragging: dragging }),

    setPanelSize: (size) => {
      set({ panelSize: size })
      writeStoredPanelSize(size)
    },

    setPanelResizing: (resizing) => set({ panelResizing: resizing }),
  }
})

let progressStarted = false

/**
 * Spec 020-7 FR-018i / FR-018f: the store follows every model load for the whole app session (not only while a Reader is
 * mounted), so a download that outlives its panel — and its book — is still announced on the Library. Idempotent.
 */
export function startTranslationProgress(): void {
  if (progressStarted) return
  progressStarted = true
  translationApi.onProgress((progress) => useTranslationStore.getState().handleProgress(progress))
}
