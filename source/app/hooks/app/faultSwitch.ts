import { create } from 'zustand'

/**
 * Spec 024 (FR-020, contracts/fault-switch.md): development-only way to make each layer fail on purpose.
 * `window.__readmateFault('l1:panel' | 'l1:screen' | 'startup' | 'clear')` in the console. Armed faults stay armed until
 * `clear`, so "Try again" fails again (FR-005 can be checked). Absent from release builds (`FAULTS` is a build-time
 * constant: false → the bundler drops the code).
 */
export const FAULTS = import.meta.env.DEV || import.meta.env.VITE_READMATE_FAULTS === '1'

export type FaultName = 'l1:panel' | 'l1:screen' | 'startup'
const STARTUP_KEY = 'readmate.fault.startup'

export const useFaultStore = create<{ armed: ReadonlySet<FaultName> }>()(() => ({ armed: new Set() }))

export function installFaultSwitch(): void {
  if (!FAULTS) return
  ;(window as unknown as { __readmateFault?: (name: FaultName | 'clear') => void }).__readmateFault = (name) => {
    if (name === 'clear') {
      useFaultStore.setState({ armed: new Set() })
      return
    }
    if (name === 'startup') {
      localStorage.setItem(STARTUP_KEY, '1')
      window.location.reload()
      return
    }
    useFaultStore.setState((s) => ({ armed: new Set([...s.armed, name]) }))
  }
}

/** Read once per start: `__readmateFault('startup')` was called before this reload (consumed, so the next start works). */
const startupFault: boolean = (() => {
  if (!FAULTS) return false
  try {
    if (localStorage.getItem(STARTUP_KEY) !== '1') return false
    localStorage.removeItem(STARTUP_KEY)
    return true
  } catch {
    return false
  }
})()

/** Renders nothing; throws while drawing when this start was asked to fail. */
export function StartupFaultProbe() {
  if (startupFault) throw new Error('readmate fault: startup')
  return null
}

/** Renders nothing; throws while drawing when its fault is armed. */
export function FaultProbe({ fault }: { fault: Exclude<FaultName, 'startup'> }) {
  const armed = useFaultStore((s) => (FAULTS ? s.armed.has(fault) : false))
  if (armed) throw new Error(`readmate fault: ${fault}`)
  return null
}
