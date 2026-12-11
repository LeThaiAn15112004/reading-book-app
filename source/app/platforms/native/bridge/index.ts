/**
 * The Mobile `window.api` (spec 008, T063; `contracts/mobile-bridge.md`): Desktop's `DesktopApi`, from the type
 * Desktop's UI already sees (`Window['api']`, declared in `electron/electron-env.d.ts`, so no import from
 * `electron/` is needed). The implemented groups are written method by method, so TypeScript fails when Desktop adds
 * a method that Mobile does not answer; the groups the first release does not have are `unavailableGroup`s.
 *
 * Start-up order: migrate the database, then sweep `staging/` and orphan book folders, then hand out the API.
 */
import type { BootValues } from '../host/protocol'
import { MOBILE_MIGRATIONS, migrate, type Migration } from '../db/migrate'
import { MobileLibraryStore } from '../stores/library-store'
import { MobileOverlayStore } from '../stores/overlay-store'
import { createAppGroup } from './app'
import { createBookContentSource } from './book-content'
import { createBookIndexGroup, createMobileBookIndexer } from './book-index'
import type { BridgeContext } from './context'
import { createHostClient, createWriteQueue, readBootValues, type HostClient, type HostTransport } from './host-client'
import { createHostSqlDriver } from './host-sql-driver'
import { createImportGroup } from './import'
import { createImportQueueGroup } from './import-queue'
import { createAudioGroup } from './audio'
import { setAllowPendingAudioFormats, setPhoneAudioPlatform } from './import-audio'
import { setPhonePlatformFeatures } from '@app/platforms/host'
import { createLibraryGroup } from './library'
import { setNativeAudioHost } from './native-audio-element'
import { createZipImportGroup, noteInterruptedZipImports } from './zip-import'
import { createZipAudiobookImporter } from './zip-audiobook-import'
import type { PhoneImportGroup } from './import'
import { features } from '@core/config'
import { setReadAloudHost } from './read-aloud-engine'
import { setAdsHost } from './ads'
import { setPurchasesHost } from './purchases'
import { createOverlayGroup } from './overlay'
import { createSearchGroup } from './search'
import { createWordCountGroup } from './word-count'
import { createTranslationGroup, getTranslationRuntime, type TranslationGroupOptions } from './translation'
import { setTranslationModelsHost } from './translation-models'
import { createTxtGroup } from './txt'
import { setUnavailableReporter, unavailableGroup } from './unavailable'

export type DesktopApi = Window['api']

export interface MobileApiOptions {
  client: HostClient
  boot: BootValues
  newId?: () => string
  fetchImpl?: typeof fetch
  /** Spec 020-5: false keeps queued books waiting for `bookIndex.ensure` (the bridge test suite). Default true. */
  autoIndex?: boolean
  /** Spec 020-7: the translation worker (a fake in the bridge tests). */
  translation?: TranslationGroupOptions
  /** Spec 027: whether this is a development build (iPhone audiobooks are on there). Default `boot.development` / DEV. */
  developmentBuild?: boolean
}

export function createMobileApi(options: MobileApiOptions): { api: DesktopApi; ctx: BridgeContext } {
  const { client, boot } = options
  const db = createHostSqlDriver(client)
  const library = new MobileLibraryStore(db)
  const content = createBookContentSource(client, boot, options.fetchImpl)
  const writes = createWriteQueue()
  const overlay = new MobileOverlayStore(db)
  const ctx: BridgeContext = {
    client,
    boot,
    db,
    library,
    overlay,
    content,
    writes,
    newId: options.newId ?? (() => globalThis.crypto.randomUUID()),
    bookIndexer: createMobileBookIndexer({ client, db, library, overlay, content, writes }, { autoRun: options.autoIndex ?? true }),
    txtSessions: new Map(),
  }
  // Spec 022: the audiobook player's element talks to the native player through this page load's host client.
  // Spec 026: a chapter of a multi-chapter audiobook is opened by its file name, read here from this book's chapter rows.
  setNativeAudioHost(client, async (bookId, trackId) => (await library.getAudioChapter(bookId, trackId))?.fileName ?? null)
  // Spec 020-6: the phone's native read-aloud queue, on the same client.
  setReadAloudHost(client)
  // Spec 023: the phone's ads (`ads.*` host service), on the same client.
  setAdsHost(client)
  // Spec 025: in-app purchases (`purchases.*` host service): App Store on iPhone, Google Play on Android.
  setPurchasesHost(client, boot.platform === 'ios' ? 'apple' : 'play')
  // Spec 020-7: the phone's translation models (`translationModels.*` host service), on the same client.
  setTranslationModelsHost(client)
  // Spec 027 (research R8): audiobooks on this phone — always on Android; on iPhone only when switched on
  // (`features.iosAudiobooksEnabled`, committed off until a physical-iPhone run, FR-021) or in a development build. Set
  // before the shared UI is shown, so no audiobook entry point appears where they are off.
  const developmentBuild = options.developmentBuild ?? (boot.development === true || Boolean(import.meta.env?.DEV))
  const audiobooksHere = boot.platform === 'android' || features.iosAudiobooksEnabled || developmentBuild
  const zipImportHere = audiobooksHere && features.audiobookZipImportEnabled
  setPhonePlatformFeatures({ platform: boot.platform, audiobooks: audiobooksHere, audiobookZipImport: zipImportHere })
  setPhoneAudioPlatform({ platform: boot.platform, audiobooks: audiobooksHere })
  // Spec 022 (research R8) + 027: a native development build offers formats still `pending` (the device checks). Only
  // ever raised here: a release build keeps the default (`false` outside vitest).
  if (boot.development === true) setAllowPendingAudioFormats(true)
  // Spec 026: the ZIP import stage hands one chosen track to the ordinary single-file import (built just below).
  let phoneImport: PhoneImportGroup | null = null
  const zipImport = createZipImportGroup(ctx, {
    importer: (request) => createZipAudiobookImporter(ctx, { importStaged: (input) => phoneImport!.importStaged(input) })(request),
  })
  phoneImport = createImportGroup(ctx, zipImportHere ? zipImport : null)
  const api = {
    ...createAppGroup(ctx),
    library: createLibraryGroup(ctx),
    import: phoneImport,
    importQueue: createImportQueueGroup(ctx),
    overlay: createOverlayGroup(ctx),
    txt: createTxtGroup(ctx),
    graphics: unavailableGroup<DesktopApi['graphics']>('graphics'),
    attachments: unavailableGroup<DesktopApi['attachments']>('attachments'),
    annotationTransfer: unavailableGroup<DesktopApi['annotationTransfer']>('annotationTransfer'),
    // Spec 026: the audiobook ZIP import, only while the feature switch is on (Desktop registers its handlers the same way).
    zipImport: zipImportHere ? zipImport : unavailableGroup<DesktopApi['zipImport']>('zipImport'),
    audio: audiobooksHere ? createAudioGroup(ctx) : unavailableGroup<DesktopApi['audio']>('audio'),
    bookIndex: createBookIndexGroup(ctx.bookIndexer),
    search: createSearchGroup(ctx, ctx.bookIndexer),
    wordCount: createWordCountGroup(ctx, ctx.bookIndexer),
    cloud: unavailableGroup<DesktopApi['cloud']>('cloud'),
    notifications: unavailableGroup<DesktopApi['notifications']>('notifications'),
    background: unavailableGroup<DesktopApi['background']>('background'),
    miniPlayer: unavailableGroup<DesktopApi['miniPlayer']>('miniPlayer'),
    updates: unavailableGroup<DesktopApi['updates']>('updates'),
    storage: unavailableGroup<DesktopApi['storage']>('storage'),
    // Spec 020-7: on-device translation in a WebView worker, with the models the host downloaded.
    translation: createTranslationGroup(ctx, options.translation),
    transcription: unavailableGroup<DesktopApi['transcription']>('transcription'),
  } satisfies DesktopApi
  return { api, ctx }
}

/**
 * Migration + startup sweep (`data-model.md`: staging emptied, book folders without a row removed). `migrations` is
 * for the tests only (`tests/migrate-without-fts.ts`: node:sqlite has no FTS5).
 */
export async function prepareMobileStorage(ctx: BridgeContext, migrations: readonly Migration[] = MOBILE_MIGRATIONS): Promise<void> {
  await migrate(ctx.db, migrations)
  const knownBookIds = await ctx.library.allBookIds()
  const swept = await ctx.client.call<{ interruptedImports?: number }>('files', 'sweep', { knownBookIds })
  // Spec 026 (FR-012): ZIP imports the system stopped; the Library shows one notice.
  noteInterruptedZipImports(swept?.interruptedImports ?? 0)
}

export interface BridgeCallLog {
  calls: Record<string, number>
  notAvailable: Record<string, number>
}

/**
 * T064: counts every bridge call by `group.method`, and every not-available method reached. In the WebView the log is
 * `window.__readmateBridgeLog` (read it from the remote debugger after a journey run).
 */
export function withCallLog(api: DesktopApi, log: BridgeCallLog = { calls: {}, notAvailable: {} }): DesktopApi {
  setUnavailableReporter((method) => {
    log.notAvailable[method] = (log.notAvailable[method] ?? 0) + 1
    console.warn(`[bridge] NOT_AVAILABLE_ON_PLATFORM reached: ${method}`)
  })
  const count = (name: string) => {
    log.calls[name] = (log.calls[name] ?? 0) + 1
  }
  const wrap = <T extends object>(target: T, prefix: string): T =>
    new Proxy(target, {
      get(obj, key, receiver) {
        const value = Reflect.get(obj, key, receiver)
        if (typeof key !== 'string') return value
        if (typeof value === 'function') {
          return (...args: unknown[]) => {
            count(prefix + key)
            return (value as (...a: unknown[]) => unknown).apply(obj, args)
          }
        }
        if (value && typeof value === 'object') return wrap(value as object, `${prefix}${key}.`)
        return value
      },
    })
  return wrap(api, '')
}

/** Everything `main.ts` needs: transport → client → boot values → API → storage ready. */
export async function startMobileBridge(transport: HostTransport): Promise<{ api: DesktopApi; log: BridgeCallLog }> {
  const client = createHostClient(transport)
  const boot = await readBootValues(client)
  const { api, ctx } = createMobileApi({ client, boot })
  await prepareMobileStorage(ctx)
  // Spec 020-5 (contract §4): only books still `building` or built under an old rule are picked up at start-up; a
  // book never indexed waits until it is first opened (`bookIndex.ensure`).
  void ctx.bookIndexer.resumeAtStartup().catch((error: unknown) => console.warn('[bridge] book index resume failed', error))
  // Spec 020-5 (T021): the book index trial page (`/spike/book-index`, development builds only) runs its SQL checks
  // through the real Mobile SQL driver. Never set in a release build.
  // Trial builds only: development, or `npm run android:trial` (`VITE_READMATE_TRIALS=1`, see `App.tsx`).
  const trials = import.meta.env.DEV || import.meta.env.VITE_READMATE_TRIALS === '1'
  if (trials) (window as Window & { __readmateDevSql?: unknown }).__readmateDevSql = ctx.db
  // Spec 020-7 (T038): the translation trial page (`/spike/translation`) unloads the model through the real worker.
  if (trials) (window as Window & { __readmateDevTranslation?: unknown }).__readmateDevTranslation = getTranslationRuntime()
  const log: BridgeCallLog = { calls: {}, notAvailable: {} }
  return { api: withCallLog(api, log), log }
}
