/** Loads the versioned contract fixtures (spec 008, T036). Node only: used by vitest and by Desktop's spike. */
import { readFileSync, readdirSync } from 'node:fs'
import type { AudioContractFixture } from './audio-contract-runner.js'
import type { ContractFixture } from './contract-runner.js'

export const CONTRACT_VERSION = 1

const dir = new URL(`./fixtures/v${CONTRACT_VERSION}/`, import.meta.url)

export function loadContractFixtures(): ContractFixture[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as ContractFixture)
}

/** Spec 022 T014: the audiobook progress / Notes fixtures (`fixtures/audio-v1/`), run by `audio-contract-runner.ts`. */
export function loadAudioContractFixtures(): AudioContractFixture[] {
  const audioDir = new URL(`./fixtures/audio-v${CONTRACT_VERSION}/`, import.meta.url)
  return readdirSync(audioDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(new URL(f, audioDir), 'utf8')) as AudioContractFixture)
}
