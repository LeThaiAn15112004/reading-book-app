/**
 * Spec 022: the host client the phone's media elements talk through. Set once by `createMobileApi` (the bridge is built
 * before any UI module runs: `api.native.ts` awaits it), read by `platforms/audioElement.native.ts`.
 */
import type { HostClient } from './host-client'

let current: HostClient | null = null

export function setAudioHostClient(client: HostClient): void {
  current = client
}

export function audioHostClient(): HostClient {
  if (!current) throw new Error('The Mobile bridge is not started: there is no host to play audio with')
  return current
}
