/**
 * Spec 020-7 T049: the phone's More → Storage list order — ready models first, then the download line in its order,
 * then failed ones (Retry); a plain `missing` model is not listed.
 */
import type { ModelStatus } from '@core'
import { describe, expect, it } from 'vitest'
import { orderModels } from '@app/screens/Settings/phone/logic/translationModelsStore'

const m = (modelId: string, state: ModelStatus['state'], extra: Partial<ModelStatus> = {}): ModelStatus => ({
  modelId,
  state,
  totalBytes: 100,
  doneBytes: 0,
  ...extra,
})

describe('translation models list (phone Storage)', () => {
  it('orders ready → line (by position) → failed, and hides a plain missing model', () => {
    const ordered = orderModels([
      m('failed', 'missing', { failed: { reason: 'hash_mismatch' } }),
      m('second', 'waiting', { linePosition: 1 }),
      m('gone', 'missing'),
      m('ready', 'ready'),
      m('first', 'downloading', { linePosition: 0 }),
    ])
    expect(ordered.map((s) => s.modelId)).toEqual(['ready', 'first', 'second', 'failed'])
  })
})
