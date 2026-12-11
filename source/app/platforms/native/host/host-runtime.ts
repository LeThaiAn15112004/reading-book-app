/**
 * The host's service table (spec 008, M4; spec 022 `audio`; spec 020-6 `readAloud`): `sql`, `files`, `app`, `audio`,
 * `readAloud`, `ads` (spec 023), `translationModels` (spec 020-7), `txtCopies` (spec 020-9), behind one RPC dispatcher whose only accepted origin is the UI page's (`resolveUiSource()`, T091).
 * `files.readChunk` / `files.readCover` exist only in Expo Go.
 */
import Constants from 'expo-constants'
import * as Network from 'expo-network'
import { AppState, Linking, Platform } from 'react-native'

import { createAdsSdk } from './ads-sdk'
import { createAdsService, type AdsServiceHandle } from './ads-service'
import { createPurchasesService } from './purchases-service'
import { createPurchasesSdk } from './purchases-sdk'
import type { AdsEvent } from './ads-types'
import { createAppService, type SystemBarColors } from './app-service'
import { createNativeAudioPlayerPort } from './audio-player-port'
import { createAudioService } from './audio-service'
import { createExpoHostFs, openAppendAppFile } from './expo-host-fs'
import { openExpoSqliteEngine } from './expo-sqlite-engine'
import { createFileService } from './file-service'
import { createNativeReadAloudPort } from './read-aloud-port'
import { createReadAloudService } from './read-aloud-service'
import { createReaderOpeningGate } from './reader-opening-gate'
import { createImportQueueService, createPickStore, snapshotPickIds } from './import-queue-file'
import { HostServiceError, RPC_VERSION, type BootValues, type HostEvent, type HostEventName, type RpcResponse } from './protocol'
import { createRpcDispatcher, type ServiceTable } from './rpc'
import { createSqlService, type SqlEngine } from './sql-service'
import { createTranslationModelsService, type NetworkSource } from './translation-models-service'
import { createTxtCopiesService } from './txt-copies-service'
import { createNativeZipPorts } from './zip-ports'
import { createZipService } from './zip-service'
import type { PickedDocument } from './file-service'
import type { UiSource } from './ui-source'

export interface HostRuntime {
  boot: BootValues
  handleMessage(raw: string, pageUrl: string | undefined): Promise<RpcResponse | null>
  /** Spec 023: the banner overlay and the hide-first hooks of `routes/index.tsx`. */
  ads: AdsServiceHandle
}

const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

export function createHostRuntime(
  source: UiSource,
  emit: (event: HostEvent) => void,
  onSystemBars?: (colors: SystemBarColors) => void,
  onUiReady?: () => void,
): HostRuntime {
  const devChunks = source.baseUrl === null
  const platform: BootValues['platform'] = Platform.OS === 'ios' ? 'ios' : 'android'
  const boot: BootValues = {
    v: RPC_VERSION,
    platform,
    osVersion: String(Platform.Version),
    appVersion: Constants.expoConfig?.version ?? '0.0.0',
    baseUrl: source.baseUrl,
    token: source.token,
    devChunks,
    development: __DEV__,
  }
  const send = (event: HostEventName, payload: unknown) => emit({ v: RPC_VERSION, event, payload })

  let engine: Promise<SqlEngine> | undefined
  const sqlEngine = () => (engine ??= openExpoSqliteEngine())
  const lazySql: SqlEngine = {
    all: async (sql, params) => (await sqlEngine()).all(sql, params),
    run: async (sql, params) => (await sqlEngine()).run(sql, params),
    exclusiveTransaction: async (task) => (await sqlEngine()).exclusiveTransaction(task),
  }

  const hostFs = createExpoHostFs()
  // Spec 016 (FR-013b, contracts/phone-host.md): picks of the saved queue survive a relaunch; any other pick is
  // forgotten (and its cache copy removed) before the WebView loads.
  const pickStore = createPickStore(hostFs)
  const keptPicks = snapshotPickIds(hostFs)
  const startupPicks = {
    load: () => {
      const map = pickStore.load()
      let dropped = false
      for (const [id, doc] of map) {
        if (keptPicks.has(id)) continue
        map.delete(id)
        hostFs.discardUri(doc.uri)
        dropped = true
      }
      if (dropped) pickStore.save(map)
      return map
    },
    save: pickStore.save,
  }
  const importQueue = createImportQueueService(hostFs)
  const openingGate = createReaderOpeningGate()
  // Spec 022: the native audiobook player; its events reach the WebView as the host event `audio`.
  const audioPort = createNativeAudioPlayerPort()
  // Spec 023 (research R13): the host refuses an interstitial while native audio plays — the audiobook player
  // (spec 022) or the read-aloud queue (spec 020-6) — whatever the page decided. Kept from their own events.
  let audiobookPlaying = false
  let readAloudPlaying = false
  const ads = createAdsService({
    sdk: createAdsSdk(platform),
    extra: Constants.expoConfig?.extra?.ads,
    platform,
    development: __DEV__,
    isAudioPlaying: () => audiobookPlaying || readAloudPlaying,
    emit: (payload: AdsEvent) => send('ads', payload),
  })

  // Spec 020-7: translation model files, served to the WebView worker by the local server's `/models/` route — so
  // they exist only with that server (not in Expo Go, where every method answers NOT_AVAILABLE_ON_PLATFORM).
  const translationModels = devChunks ? null : createTranslationModels(hostFs, (payload) => send('translationModels', payload))
  const noModels = () => {
    throw new HostServiceError('NOT_AVAILABLE_ON_PLATFORM', 'translation models need the local server')
  }

  // Spec 026: the audiobook ZIP import takes a picked ZIP from the file service's pick list (host-internal, not an RPC).
  let takePick: (pickId: string) => PickedDocument | undefined = () => undefined
  const zipPorts = createNativeZipPorts()

  // Spec 025: in-app purchases (StoreKit 2 / Play Billing); evidence only, the WebView derives the entitlement.
  const purchases = createPurchasesService({
    sdk: createPurchasesSdk(),
    platform: platform === 'ios' ? 'ios' : 'android',
    emit: (payload) => send('purchases', payload),
  })

  const services: ServiceTable = {
    sql: createSqlService(lazySql),
    audio: createAudioService({
      port: audioPort,
      emit: (payload) => {
        if (payload.type === 'state') audiobookPlaying = payload.state === 'playing'
        else if (payload.type === 'ended' || payload.type === 'error' || payload.type === 'sessionEnded') audiobookPlaying = false
        send('audio', payload)
      },
    }),
    // Spec 020-6: the native speech queue; its events reach the WebView as the host event `readAloud`.
    readAloud: createReadAloudService({
      port: createNativeReadAloudPort(),
      emit: (payload) => {
        if (payload.type === 'state') readAloudPlaying = payload.status === 'playing'
        else if (payload.type === 'ended') readAloudPlaying = false
        send('readAloud', payload)
      },
    }),
    // Spec 023: the phone's ads; every hard limit is the service's (contracts/host-ads-service.md).
    ads: {
      status: () => ads.service.status(),
      prepare: () => ads.service.prepare(),
      setBanner: (args) => ads.service.setBanner(args),
      preloadInterstitial: () => ads.service.preloadInterstitial(),
      showInterstitial: () => ads.service.showInterstitial(),
      showPrivacyOptions: () => ads.service.showPrivacyOptions(),
    },
    purchases: {
      status: (args) => purchases.status(args),
      offers: (args) => purchases.offers(args),
      buy: (args) => purchases.buy(args),
      restore: (args) => purchases.restore(args),
      manage: () => purchases.manage(),
    },
    importQueue: { load: () => importQueue.load(), save: (args) => importQueue.save(args) },
    translationModels: translationModels
      ? {
          list: () => translationModels.list(),
          status: (args) => translationModels.status(args),
          download: (args) => translationModels.download(args),
          cancel: (args) => translationModels.cancel(args),
          remove: (args) => translationModels.remove(args),
          networkInfo: () => translationModels.networkInfo(),
          storageInfo: () => translationModels.storageInfo(),
        }
      : { list: noModels, status: noModels, download: noModels, cancel: noModels, remove: noModels, networkInfo: noModels, storageInfo: noModels },
    // Spec 020-9: the edited copy of a TXT book (`books/{id}/edits/r{n}.txt`), written atomically and hashed.
    txtCopies: createTxtCopiesService(hostFs),
    files: createFileService({
      fs: hostFs,
      pickStore: startupPicks,
      devChunks,
      emitProgress: (payload) => send('importProgress', payload),
      yieldToEvents: nextTick,
      whenNotOpening: () => openingGate.whenNotOpening(),
      exposePicks: (take) => {
        takePick = take
      },
    }),
    zip: createZipService({
      fs: hostFs,
      extract: zipPorts.extract,
      probe: zipPorts.probe,
      takePick: (pickId) => takePick(pickId),
      emitProgress: (payload) => send('zipProgress', payload),
    }),
    app: {
      ...createAppService({
        info: { version: boot.appVersion, platform, osVersion: boot.osVersion },
        openUrl: (url) => Linking.openURL(url),
        onSystemBars,
        onReaderOpening: (opening) => openingGate.set(opening),
        onUiReady,
      }),
      /** Android fallback when the injected boot object did not arrive (`contracts/host-services.md`). */
      boot: () => boot,
    },
  }

  const dispatcher = createRpcDispatcher({
    services,
    allowedOrigin: source.origin,
    onInternalError: (error, at) => console.warn(`[host] ${at.service}.${at.method} failed`, error),
  })
  return { boot, handleMessage: dispatcher.handle, ads: ads.handle }
}

function networkState(state: Network.NetworkState): { connected: boolean; cellular: boolean } {
  return {
    connected: state.isConnected === true && state.isInternetReachable !== false,
    cellular: state.type === Network.NetworkStateType.CELLULAR,
  }
}

/** Spec 020-7 (T032 / T040): the model service on the device's file system, `fetch`, `expo-network` and `AppState`. */
function createTranslationModels(hostFs: ReturnType<typeof createExpoHostFs>, emit: Parameters<typeof createTranslationModelsService>[0]['emit']) {
  const network: NetworkSource = {
    info: async () => networkState(await Network.getNetworkStateAsync()),
    onChange: (listener) => {
      const subscription = Network.addNetworkStateListener((state) => listener(networkState(state).connected))
      return () => subscription.remove()
    },
  }
  const service = createTranslationModelsService({
    fs: { ...hostFs, openAppend: openAppendAppFile },
    fetch: (url, init) => fetch(url, { headers: init.headers, signal: init.signal }),
    network,
    lifecycle: {
      onChange: (listener) => {
        const subscription = AppState.addEventListener('change', (state) => {
          if (state === 'background') listener('background')
          else if (state === 'active') listener('active')
        })
        return () => subscription.remove()
      },
    },
    emit,
    yieldToEvents: nextTick,
  })
  // A confirmed line survives the app being closed (FR-018e): its head resumes without a new prompt.
  service.start()
  return service
}

/** JavaScript that hands one JSON message to the bridge's receiver; the JSON travels as a string literal. */
export function deliveryScript(receiver: string, message: unknown): string {
  return `window.${receiver}&&window.${receiver}(${JSON.stringify(JSON.stringify(message))});true;`
}
