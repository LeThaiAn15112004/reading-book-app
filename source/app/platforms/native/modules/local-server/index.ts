import { requireOptionalNativeModule, type EventSubscription } from 'expo'

type LocalServerNative = {
  /**
   * Serves the bundled UI on 127.0.0.1, plus `/books/{uuid}` and `/covers/{uuid}` from `documentDirUri` behind the
   * per-launch `token` (`?t=`). Idempotent; rejects when the port is taken. `devUiRoot` is iOS only (development
   * builds on the Simulator): the Mac folder to serve the UI from; Android does not accept a third argument.
   */
  start(port: number, documentDirUri: string, devUiRoot?: string): Promise<{ baseUrl: string; token: string }>
  stop(): Promise<void>
  isRunning(): boolean
  /** Spec 020-5 (R10, Android): memory is running low while the app is in the foreground. */
  addListener(event: 'memoryLow', listener: (event: { level: number }) => void): EventSubscription
}

/**
 * `null` when the running binary does not carry the module: Expo Go, or a native build made before the module (or
 * before an SDK upgrade) — `npm run android` rebuilds it. Callers decide what to do; loading never throws.
 */
export default requireOptionalNativeModule<LocalServerNative>('LocalServer')
