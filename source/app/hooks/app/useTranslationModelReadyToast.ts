import { useEffect } from 'react'
import { translationModels } from '../../platforms/translationModels'
import { announcePhoneModelReady } from '../../screens/Reader/logic/translation/translationStore'

/**
 * Spec 020-7 (T051, FR-018f / FR-018g): on the phone, a model download that finishes is announced on whatever screen is
 * showing ("{model} is ready", app-wide toast) — unless the open Translate sheet is the one waiting for it (it translates
 * instead). Only a change INTO `ready` from the download line counts: the first event of a model already ready says
 * nothing. `announceOnce` keeps one message per model when the shared store sees the same `ready`. Mounted once in
 * `App.tsx`; does nothing on the computer (`translationModels` is null there — Main's progress events announce instead).
 */
export function useTranslationModelReadyToast(): void {
  useEffect(() => {
    if (!translationModels) return
    const inLine = new Set<string>()
    return translationModels.onChange((status) => {
      if (status.state === 'waiting' || status.state === 'downloading' || status.state === 'paused') {
        inLine.add(status.modelId)
        return
      }
      const wasInLine = inLine.delete(status.modelId)
      if (status.state === 'ready' && wasInLine) announcePhoneModelReady(status.modelId)
    })
  }, [])
}
