/**
 * Spec 016 (research R1): the renderer's developer step timer, shared by both hosts.
 *
 * Asks the host once whether timing is on (Desktop `READMATE_TIMING=1`, phone dev build + `readmate.devTiming`); until
 * the answer arrives, and whenever it is "off", every call is a no-op. Finished steps go to `appApi.recordTiming`.
 */
import {
  createStepTimer,
  type ResponsivenessStep,
  type StepMark,
  type StepTimer,
  type TimingContext,
  type TimingFlow,
  type TimingStep,
} from '@core'
import { appApi } from '../../bridge/app'
import { isMobileHost } from '../../platforms/host'

let timer: StepTimer | null = null
let asked = false

function currentTimer(): StepTimer | null {
  if (!asked) {
    asked = true
    void appApi.getTimingEnabled().then((enabled) => {
      timer = createStepTimer({
        enabled,
        host: isMobileHost() ? 'phone' : 'desktop',
        sink: (t) => void appApi.recordTiming(t),
      })
    })
  }
  return timer
}

const NOOP_MARK: StepMark = { end: () => undefined }

/** Starts a step; `end()` records it (no-op while timing is off or not known yet). */
export function startStep(flow: TimingFlow, step: TimingStep, ctx: TimingContext): StepMark {
  const t = currentTimer()
  return t?.enabled ? t.start(flow, step, ctx) : NOOP_MARK
}

/** Records a step measured elsewhere (e.g. durations returned by the phone host). */
export function recordStep(flow: TimingFlow, step: TimingStep, ctx: TimingContext, ms: number): void {
  const t = currentTimer()
  if (t?.enabled) t.record(flow, step, ctx, ms)
}

/**
 * Spec 020-7 (research R13): the developer label of the responsiveness lines — `localStorage['readmate.devTimingLabel']`
 * (`baseline`, `translate`, `download`, `load`), default `baseline`. A label that is not a short lowercase token is
 * replaced by `baseline`, so a line can never carry anything else.
 */
export function devTimingLabel(): string {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('readmate.devTimingLabel') : null
    return raw && /^[a-z0-9-]{1,24}$/.test(raw) ? raw : 'baseline'
  } catch {
    return 'baseline'
  }
}

/** Spec 020-7: starts a responsiveness step (`page-turn`, `route-change`, `translate`); a no-op while timing is off. */
export function startResponsiveness(step: ResponsivenessStep): StepMark {
  const t = currentTimer()
  return t?.enabled ? t.start('responsiveness', step, { label: devTimingLabel() }) : NOOP_MARK
}

/** Asks the host now, so the answer is known before the first import / open. */
export function primeStepTimer(): void {
  currentTimer()
}
