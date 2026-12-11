import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopApi, MiniPlayerWindowApi } from './ipc/api-types'
import {
  AnnotationTransferChannels,
  AppChannels,
  BackgroundChannels,
  BookIndexChannels,
  CloudChannels,
  ConnectivityChannels,
  ImportChannels,
  ImportQueueChannels,
  LibraryChannels,
  MiniPlayerChannels,
  NotificationChannels,
  AttachmentChannels,
  GraphicsChannels,
  AudioChannels,
  OverlayChannels,
  PurchaseChannels,
  SearchChannels,
  StorageChannels,
  TranscriptionChannels,
  TranslationChannels,
  TxtChannels,
  UpdateChannels,
  WordCountChannels,
  ZipImportChannels,
} from './ipc/channels'

/** Subscribe to a Main → renderer event; returns the unsubscribe function. */
function subscribe<T>(channel: string, handler: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => {
    handler(payload)
  }
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api: DesktopApi = {
  ping: () => ipcRenderer.invoke(AppChannels.ping),
  // Spec 021: the connectivity state owned by Main (main window only; the mini-player window gets no `api`).
  connectivity: {
    get: () => ipcRenderer.invoke(ConnectivityChannels.get),
    onChanged: (handler) => subscribe(ConnectivityChannels.changed, handler),
    reportFailure: (kind) => ipcRenderer.invoke(ConnectivityChannels.reportFailure, { kind }),
  },
  // Spec 025: in-app purchases owned by Main (the Mac App Store build sells; every other build answers "unavailable").
  purchases: {
    store: () => ipcRenderer.invoke(PurchaseChannels.store),
    status: (productIds) => ipcRenderer.invoke(PurchaseChannels.status, { productIds }),
    offers: (productIds) => ipcRenderer.invoke(PurchaseChannels.offers, { productIds }),
    buy: (productIds, productId) => ipcRenderer.invoke(PurchaseChannels.buy, { productIds, productId }),
    restore: (productIds) => ipcRenderer.invoke(PurchaseChannels.restore, { productIds }),
    manage: () => ipcRenderer.invoke(PurchaseChannels.manage),
    onChanged: (handler) => subscribe(PurchaseChannels.changed, () => handler()),
  },
  getAppInfo: () => ipcRenderer.invoke(AppChannels.getAppInfo),
  getGoogleOAuthConfig: () =>
    ipcRenderer.invoke(AppChannels.getGoogleOAuthConfig),
  setChromeTheme: (theme) =>
    ipcRenderer.invoke(AppChannels.setChromeTheme, theme),
  setUiLanguage: (preference) =>
    ipcRenderer.invoke(AppChannels.setUiLanguage, preference),
  getFullscreen: () => ipcRenderer.invoke(AppChannels.getFullscreen),
  setFullscreen: (value) =>
    ipcRenderer.invoke(AppChannels.setFullscreen, value),
  toggleFullscreen: () => ipcRenderer.invoke(AppChannels.toggleFullscreen),
  onFullscreenChanged: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, fullscreen: boolean) => {
      handler(Boolean(fullscreen))
    }
    ipcRenderer.on(AppChannels.fullscreenChanged, listener)
    return () => {
      ipcRenderer.removeListener(AppChannels.fullscreenChanged, listener)
    }
  },
  onRequestFlushSession: (handler) => {
    const listener = (): void => {
      void Promise.resolve()
        .then(() => handler())
        .catch(() => {})
        .finally(() => {
          ipcRenderer.send(AppChannels.flushSessionDone)
        })
    }
    ipcRenderer.on(AppChannels.requestFlushSession, listener)
    return () => {
      ipcRenderer.removeListener(AppChannels.requestFlushSession, listener)
    }
  },
  captureSnapshot: (region) => ipcRenderer.invoke(AppChannels.captureSnapshot, region),
  openExternalLink: (url) => ipcRenderer.invoke(AppChannels.openExternalLink, url),
  getTimingEnabled: () => ipcRenderer.invoke(AppChannels.getTimingEnabled),
  recordTiming: (line) => ipcRenderer.invoke(AppChannels.recordTiming, line),
  reportError: (error) => ipcRenderer.invoke(AppChannels.reportError, error),
  relaunch: () => ipcRenderer.invoke(AppChannels.relaunch),
  setReaderOpening: (input) => ipcRenderer.invoke(AppChannels.setReaderOpening, input),
  library: {
    listBooks: () => ipcRenderer.invoke(LibraryChannels.listBooks),
    getBook: (id) => ipcRenderer.invoke(LibraryChannels.getBook, id),
    openBookContent: (id) => ipcRenderer.invoke(LibraryChannels.openBookContent, id),
    markAsReading: (id) => ipcRenderer.invoke(LibraryChannels.markAsReading, id),
    markAsCompleted: (id) =>
      ipcRenderer.invoke(LibraryChannels.markAsCompleted, id),
    restartBook: (id) => ipcRenderer.invoke(LibraryChannels.restartBook, id),
    setGeneratedCover: (id, png) =>
      ipcRenderer.invoke(LibraryChannels.setGeneratedCover, id, png),
    getCoverSource: (id) => ipcRenderer.invoke(LibraryChannels.getCoverSource, id),
    readBookRange: (input) => ipcRenderer.invoke(LibraryChannels.readBookRange, input),
    setFavorite: (id, value) =>
      ipcRenderer.invoke(LibraryChannels.setFavorite, id, value),
    updateMetadata: (input) =>
      ipcRenderer.invoke(LibraryChannels.updateMetadata, input),
    showInFolder: (id) => ipcRenderer.invoke(LibraryChannels.showInFolder, id),
    copyFilePath: (id) => ipcRenderer.invoke(LibraryChannels.copyFilePath, id),
    removeBook: (id) => ipcRenderer.invoke(LibraryChannels.removeBook, id),
    deleteBookFile: (id) =>
      ipcRenderer.invoke(LibraryChannels.deleteBookFile, id),
    removeAudiobook: (id) => ipcRenderer.invoke(LibraryChannels.removeAudiobook, id),
    relinkBook: (id) => ipcRenderer.invoke(LibraryChannels.relinkBook, id),
    checkSignature: (id) => ipcRenderer.invoke(LibraryChannels.checkSignature, id),
    listCollections: () => ipcRenderer.invoke(LibraryChannels.listCollections),
    createCollection: (input) =>
      ipcRenderer.invoke(LibraryChannels.createCollection, input),
    updateCollection: (id, input) =>
      ipcRenderer.invoke(LibraryChannels.updateCollection, id, input),
    deleteCollection: (id) =>
      ipcRenderer.invoke(LibraryChannels.deleteCollection, id),
    addBookToCollection: (collectionId, bookId, sortOrder) =>
      ipcRenderer.invoke(
        LibraryChannels.addBookToCollection,
        collectionId,
        bookId,
        sortOrder,
      ),
    addBooksToCollection: (collectionId, bookIds) =>
      ipcRenderer.invoke(LibraryChannels.addBooksToCollection, collectionId, bookIds),
    removeBookFromCollection: (collectionId, bookId) =>
      ipcRenderer.invoke(
        LibraryChannels.removeBookFromCollection,
        collectionId,
        bookId,
      ),
  },
  import: {
    fromFile: () => ipcRenderer.invoke(ImportChannels.fromFile),
    fromUrl: (url) => ipcRenderer.invoke(ImportChannels.fromUrl, url),
    cancel: () => ipcRenderer.invoke(ImportChannels.cancel),
    onProgress: (handler) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        progress: Parameters<typeof handler>[0],
      ) => {
        handler(progress)
      }
      ipcRenderer.on(ImportChannels.progress, listener)
      return () => {
        ipcRenderer.removeListener(ImportChannels.progress, listener)
      }
    },
    pickFiles: () => ipcRenderer.invoke(ImportChannels.pickFiles),
    runJob: (input) => ipcRenderer.invoke(ImportChannels.runJob, input),
    cancelJob: (input) => ipcRenderer.invoke(ImportChannels.cancelJob, input),
    releasePicks: (input) => ipcRenderer.invoke(ImportChannels.releasePicks, input),
    reportActivity: (input) => ipcRenderer.invoke(ImportChannels.reportActivity, input),
    onCancelAll: (handler) => {
      const listener = (): void => handler()
      ipcRenderer.on(ImportChannels.cancelAll, listener)
      return () => {
        ipcRenderer.removeListener(ImportChannels.cancelAll, listener)
      }
    },
  },
  // Spec 021 (FR-013): the URL / cloud import jobs kept across launches (the phone has the same group).
  importQueue: {
    load: () => ipcRenderer.invoke(ImportQueueChannels.load),
    save: (snapshot) => ipcRenderer.invoke(ImportQueueChannels.save, snapshot),
  },
  attachments: {
    list: (bookId) => ipcRenderer.invoke(AttachmentChannels.list, bookId),
    open: (input) => ipcRenderer.invoke(AttachmentChannels.open, input),
    saveAs: (input) => ipcRenderer.invoke(AttachmentChannels.saveAs, input),
    create: (input) => ipcRenderer.invoke(AttachmentChannels.create, input),
    change: (input) => ipcRenderer.invoke(AttachmentChannels.change, input),
  },
  graphics: {
    list: (bookId) => ipcRenderer.invoke(GraphicsChannels.list, bookId),
    apply: (input) => ipcRenderer.invoke(GraphicsChannels.apply, input),
  },
  annotationTransfer: {
    count: (bookId) => ipcRenderer.invoke(AnnotationTransferChannels.count, bookId),
    exportRestore: (bookId) => ipcRenderer.invoke(AnnotationTransferChannels.exportRestore, bookId),
    exportReadable: (bookId) => ipcRenderer.invoke(AnnotationTransferChannels.exportReadable, bookId),
    pickFile: (input) => ipcRenderer.invoke(AnnotationTransferChannels.pickFile, input),
    setTarget: (sessionId, bookId) => ipcRenderer.invoke(AnnotationTransferChannels.setTarget, sessionId, bookId),
    confirm: (sessionId) => ipcRenderer.invoke(AnnotationTransferChannels.confirm, sessionId),
    discard: (sessionId) => ipcRenderer.invoke(AnnotationTransferChannels.discard, sessionId),
    cancel: (sessionId) => ipcRenderer.invoke(AnnotationTransferChannels.cancel, sessionId),
    onProgress: (handler) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: Parameters<typeof handler>[0]) => {
        handler(progress)
      }
      ipcRenderer.on(AnnotationTransferChannels.progress, listener)
      return () => {
        ipcRenderer.removeListener(AnnotationTransferChannels.progress, listener)
      }
    },
  },
  zipImport: {
    pick: () => ipcRenderer.invoke(ZipImportChannels.pick),
    inspectPicked: () => ipcRenderer.invoke(ZipImportChannels.inspectPicked),
    coverPreview: (input) => ipcRenderer.invoke(ZipImportChannels.coverPreview, input),
    confirm: (input) => ipcRenderer.invoke(ZipImportChannels.confirm, input),
    discard: (sessionId) => ipcRenderer.invoke(ZipImportChannels.discard, sessionId),
    cancelInspect: () => ipcRenderer.invoke(ZipImportChannels.cancelInspect),
    cancelImport: () => ipcRenderer.invoke(ZipImportChannels.cancelImport),
    onProgress: (handler) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: Parameters<typeof handler>[0]) => {
        handler(progress)
      }
      ipcRenderer.on(ZipImportChannels.progress, listener)
      return () => {
        ipcRenderer.removeListener(ZipImportChannels.progress, listener)
      }
    },
    onInspecting: (handler) => {
      const listener = (_event: Electron.IpcRendererEvent, info: Parameters<typeof handler>[0]) => {
        handler(info)
      }
      ipcRenderer.on(ZipImportChannels.inspecting, listener)
      return () => {
        ipcRenderer.removeListener(ZipImportChannels.inspecting, listener)
      }
    },
  },
  audio: {
    getChapters: (bookId) => ipcRenderer.invoke(AudioChannels.getChapters, bookId),
    getTracks: (bookId) => ipcRenderer.invoke(AudioChannels.getTracks, bookId),
    getBookmarks: (bookId) => ipcRenderer.invoke(AudioChannels.getBookmarks, bookId),
    saveBookmarks: (input) => ipcRenderer.invoke(AudioChannels.saveBookmarks, input),
  },
  overlay: {
    getSessionState: (bookId) =>
      ipcRenderer.invoke(OverlayChannels.getSessionState, bookId),
    saveSessionState: (input) =>
      ipcRenderer.invoke(OverlayChannels.saveSessionState, input),
    getAudioProgress: (bookId) =>
      ipcRenderer.invoke(OverlayChannels.getAudioProgress, bookId),
    saveAudioProgress: (input) =>
      ipcRenderer.invoke(OverlayChannels.saveAudioProgress, input),
    listBookmarks: (bookId) =>
      ipcRenderer.invoke(OverlayChannels.listBookmarks, bookId),
    saveBookmark: (input) =>
      ipcRenderer.invoke(OverlayChannels.saveBookmark, input),
    deleteBookmark: (input) =>
      ipcRenderer.invoke(OverlayChannels.deleteBookmark, input),
    listHighlights: (bookId) =>
      ipcRenderer.invoke(OverlayChannels.listHighlights, bookId),
    saveHighlight: (input) =>
      ipcRenderer.invoke(OverlayChannels.saveHighlight, input),
    deleteHighlight: (input) =>
      ipcRenderer.invoke(OverlayChannels.deleteHighlight, input),
    listInk: (bookId) => ipcRenderer.invoke(OverlayChannels.listInk, bookId),
    saveInk: (input) => ipcRenderer.invoke(OverlayChannels.saveInk, input),
    deleteInk: (input) => ipcRenderer.invoke(OverlayChannels.deleteInk, input),
    watchPdfEmbeddedAnnotations: (bookId) =>
      ipcRenderer.invoke(OverlayChannels.watchPdfEmbeddedAnnotations, bookId),
    unwatchPdfEmbeddedAnnotations: (bookId) =>
      ipcRenderer.invoke(OverlayChannels.unwatchPdfEmbeddedAnnotations, bookId),
    onPdfEmbeddedAnnotationsChanged: (handler) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        payload: Parameters<typeof handler>[0],
      ) => {
        handler(payload)
      }
      ipcRenderer.on(OverlayChannels.pdfEmbeddedAnnotationsChanged, listener)
      return () => {
        ipcRenderer.removeListener(OverlayChannels.pdfEmbeddedAnnotationsChanged, listener)
      }
    },
    exportAnnotatedPdf: (bookId, options) =>
      ipcRenderer.invoke(OverlayChannels.exportAnnotatedPdf, bookId, options),
    confirmSignedPdfWrite: (bookId) => ipcRenderer.invoke(OverlayChannels.confirmSignedPdfWrite, bookId),
    listPdfAnnotationConflicts: (bookId) =>
      ipcRenderer.invoke(OverlayChannels.listPdfAnnotationConflicts, bookId),
    resolvePdfAnnotationConflict: (bookId, noteId, choice) =>
      ipcRenderer.invoke(OverlayChannels.resolvePdfAnnotationConflict, bookId, noteId, choice),
  },
  bookIndex: {
    ensure: (bookId) => ipcRenderer.invoke(BookIndexChannels.ensure, bookId),
    onStatus: (handler) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        status: Parameters<typeof handler>[0],
      ) => {
        handler(status)
      }
      ipcRenderer.on(BookIndexChannels.status, listener)
      return () => {
        ipcRenderer.removeListener(BookIndexChannels.status, listener)
      }
    },
  },
  search: {
    searchBook: (request) => ipcRenderer.invoke(SearchChannels.searchBook, request),
  },
  wordCount: {
    getStats: (bookId, range) => ipcRenderer.invoke(WordCountChannels.getStats, bookId, range),
  },
  txt: {
    open: (bookId) => ipcRenderer.invoke(TxtChannels.open, bookId),
    commit: (input) => ipcRenderer.invoke(TxtChannels.commit, input),
  },
  notifications: {
    getSupport: () => ipcRenderer.invoke(NotificationChannels.getSupport),
    getPrefs: () => ipcRenderer.invoke(NotificationChannels.getPrefs),
    setEnabled: (enabled) => ipcRenderer.invoke(NotificationChannels.setEnabled, enabled),
    setReminder: (patch) => ipcRenderer.invoke(NotificationChannels.setReminder, patch),
    resetPrefs: () => ipcRenderer.invoke(NotificationChannels.resetPrefs),
    sendTestReminder: () => ipcRenderer.invoke(NotificationChannels.sendTestReminder),
    onOpenBook: (handler) => {
      const listener = (_event: Electron.IpcRendererEvent, target: Parameters<typeof handler>[0]) => {
        handler(target)
      }
      ipcRenderer.on(NotificationChannels.openBook, listener)
      return () => {
        ipcRenderer.removeListener(NotificationChannels.openBook, listener)
      }
    },
  },
  miniPlayer: {
    publishState: (state) => ipcRenderer.send(MiniPlayerChannels.publishState, state),
    open: () => ipcRenderer.invoke(MiniPlayerChannels.open),
    getPrefs: () => ipcRenderer.invoke(MiniPlayerChannels.getPrefs),
    setPrefs: (patch) => ipcRenderer.invoke(MiniPlayerChannels.setPrefs, patch),
    onCommand: (handler) => subscribe(MiniPlayerChannels.command, handler),
    onWindowChanged: (handler) => subscribe(MiniPlayerChannels.windowChanged, handler),
  },
  background: {
    getPrefs: () => ipcRenderer.invoke(BackgroundChannels.getPrefs),
    setPrefs: (patch) => ipcRenderer.invoke(BackgroundChannels.setPrefs, patch),
    resetPrefs: () => ipcRenderer.invoke(BackgroundChannels.resetPrefs),
    getStartAtLogin: () => ipcRenderer.invoke(BackgroundChannels.getStartAtLogin),
    setStartAtLogin: (enabled) => ipcRenderer.invoke(BackgroundChannels.setStartAtLogin, enabled),
    openStartupSettings: () => ipcRenderer.invoke(BackgroundChannels.openStartupSettings),
    quit: () => ipcRenderer.invoke(BackgroundChannels.quit),
  },
  updates: {
    check: () => ipcRenderer.invoke(UpdateChannels.check),
  },
  storage: {
    getUsage: () => ipcRenderer.invoke(StorageChannels.getUsage),
    clearCache: () => ipcRenderer.invoke(StorageChannels.clearCache),
    removeTranslationModel: (modelId) =>
      ipcRenderer.invoke(StorageChannels.removeTranslationModel, modelId),
    removeSpeechModel: (modelId) => ipcRenderer.invoke(StorageChannels.removeSpeechModel, modelId),
    openBooksFolder: () => ipcRenderer.invoke(StorageChannels.openBooksFolder),
  },
  translation: {
    translate: (request) => ipcRenderer.invoke(TranslationChannels.translate, request),
    cancel: (requestId) => ipcRenderer.invoke(TranslationChannels.cancel, requestId),
    onProgress: (handler) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        progress: Parameters<typeof handler>[0],
      ) => {
        handler(progress)
      }
      ipcRenderer.on(TranslationChannels.progress, listener)
      return () => {
        ipcRenderer.removeListener(TranslationChannels.progress, listener)
      }
    },
    getSourceLanguage: (bookId) => ipcRenderer.invoke(TranslationChannels.getSourceLanguage, bookId),
    setSourceLanguage: (input) => ipcRenderer.invoke(TranslationChannels.setSourceLanguage, input),
  },
  transcription: {
    getInfo: (bookId, appLanguage) => ipcRenderer.invoke(TranscriptionChannels.getInfo, bookId, appLanguage),
    start: (request) => ipcRenderer.invoke(TranscriptionChannels.start, request),
    cancel: (jobId) => ipcRenderer.invoke(TranscriptionChannels.cancel, jobId),
    downloadModel: (modelId) => ipcRenderer.invoke(TranscriptionChannels.downloadModel, modelId),
    getPassages: (request) => ipcRenderer.invoke(TranscriptionChannels.getPassages, request),
    search: (bookId, query, limit) => ipcRenderer.invoke(TranscriptionChannels.search, bookId, query, limit),
    export: (bookId, options) => ipcRenderer.invoke(TranscriptionChannels.export, bookId, options),
    delete: (bookId) => ipcRenderer.invoke(TranscriptionChannels.delete, bookId),
    onProgress: (handler) => subscribe(TranscriptionChannels.progress, handler),
    onPassagesAdded: (handler) => subscribe(TranscriptionChannels.passagesAdded, handler),
    onModelProgress: (handler) => subscribe(TranscriptionChannels.modelProgress, handler),
  },
  cloud: {
    connect: (provider) => ipcRenderer.invoke(CloudChannels.connect, provider),
    disconnect: (provider) => ipcRenderer.invoke(CloudChannels.disconnect, provider),
    getAccessToken: (provider) =>
      ipcRenderer.invoke(CloudChannels.getAccessToken, provider),
    downloadAndImport: (provider, entry) =>
      ipcRenderer.invoke(CloudChannels.downloadAndImport, provider, entry),
    cancelDownload: (externalId) =>
      ipcRenderer.invoke(CloudChannels.cancelDownload, externalId),
    getProviderAvailability: () => ipcRenderer.invoke(CloudChannels.getProviderAvailability),
    onDownloadProgress: (handler) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        progress: Parameters<typeof handler>[0],
      ) => {
        handler(progress)
      }
      ipcRenderer.on(CloudChannels.downloadProgress, listener)
      return () => {
        ipcRenderer.removeListener(CloudChannels.downloadProgress, listener)
      }
    },
  },
}

/**
 * Spec 018 (research R4): the floating mini player window loads the same preload with this argument and gets ONLY
 * `window.miniPlayerWindow` — no `window.api`, so nothing of the main window's API is reachable from it.
 */
const MINI_PLAYER_WINDOW_ARG = '--readmate-window=mini-player'

const miniPlayerWindow: MiniPlayerWindowApi = {
  onState: (handler) => {
    const unsubscribe = subscribe(MiniPlayerChannels.state, handler)
    void ipcRenderer.invoke(MiniPlayerChannels.getState).then(handler)
    return unsubscribe
  },
  command: (command) => ipcRenderer.send(MiniPlayerChannels.windowCommand, command),
  returnToApp: () => ipcRenderer.send(MiniPlayerChannels.returnToApp),
  close: () => ipcRenderer.send(MiniPlayerChannels.closeWindow),
  minimize: () => ipcRenderer.send(MiniPlayerChannels.minimizeWindow),
}

if (process.argv.includes(MINI_PLAYER_WINDOW_ARG)) {
  contextBridge.exposeInMainWorld('miniPlayerWindow', miniPlayerWindow)
} else {
  contextBridge.exposeInMainWorld('api', api)
}
