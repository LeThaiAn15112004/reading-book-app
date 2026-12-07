import { useEffect, useId, useState } from 'react'
import { modelDisplayName, modelPercent, type ModelFailureReason, type ModelStatus } from '@core'
import { useBackClose } from '../../../hooks/app/useBackClose'
import { getFormat, useT } from '../../../i18n'
import { SettingsCard } from '../components/layout/SettingsCard'
import { useTranslationModelsStore } from './logic/translationModelsStore'

const action =
  'settings-action inline-flex h-9 shrink-0 cursor-pointer items-center rounded-lg border border-lib-border bg-transparent px-4 text-[13px] font-semibold text-lib-text-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lib-accent disabled:opacity-40'

const REASON_KEY = {
  hash_mismatch: 'settings.storage.translationModels.reasons.hashMismatch',
  http_4xx: 'settings.storage.translationModels.reasons.http4xx',
  no_space: 'settings.storage.translationModels.reasons.noSpace',
} as const satisfies Record<ModelFailureReason, string>

/**
 * Phone More → Storage (spec 020-7 FR-018f / FR-018g, `contracts/phone-translate-ui.md` §3): ONE card, "Translation
 * models" — the total, a row per model the host lists (Ready / Waiting / percent / Paused / Failed) with Remove / Cancel /
 * Retry, and Remove behind a confirmation. The computer's `StorageSettings` is not used on the phone.
 */
export function PhoneStorageSettings() {
  const t = useT()
  const fmt = getFormat()
  const models = useTranslationModelsStore((s) => s.models)
  const totalReadyBytes = useTranslationModelsStore((s) => s.totalReadyBytes)
  const loaded = useTranslationModelsStore((s) => s.loaded)
  const removing = useTranslationModelsStore((s) => s.removing)
  const error = useTranslationModelsStore((s) => s.error)
  const [confirming, setConfirming] = useState<ModelStatus | null>(null)

  useEffect(() => {
    const store = useTranslationModelsStore.getState()
    void store.load()
    return store.subscribe()
  }, [])

  const name = (modelId: string) => {
    const ref = modelDisplayName(modelId)
    return t(ref.key, ref.params)
  }
  const readyCount = models.filter((m) => m.state === 'ready').length
  const store = useTranslationModelsStore.getState()

  return (
    <div className="flex flex-col gap-4">
      <SettingsCard title={t('settings.storage.translationModels.title')}>
        {readyCount > 0 ? (
          <p className="m-0 mb-3 text-[13px] text-lib-muted">
            {t('settings.storage.translationModels.total', { count: readyCount, size: fmt.bytes(totalReadyBytes) })}
          </p>
        ) : null}
        {error ? (
          <p className="m-0 mb-3 text-[13px] text-lib-text-strong" role="alert">
            {t(error)}
          </p>
        ) : null}
        {loaded && models.length === 0 ? (
          <p className="m-0 text-[13px] leading-relaxed text-lib-muted">{t('settings.storage.translationModels.empty')}</p>
        ) : null}
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-live="polite">
          {models.map((model) => {
            const label = name(model.modelId)
            return (
              <li key={model.modelId} className="flex items-center gap-3 rounded-lg border border-lib-border-soft px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[14px] font-semibold text-lib-text-strong">{label}</p>
                  <p className="m-0 text-[12px] text-lib-muted">
                    {fmt.bytes(model.totalBytes)} · {stateText(model, t)}
                  </p>
                </div>
                {model.state === 'ready' ? (
                  <button
                    type="button"
                    data-tone="danger"
                    className={action}
                    disabled={removing !== null}
                    onClick={() => setConfirming(model)}
                    aria-label={t('settings.storage.translationModels.removeAria', { name: label })}
                  >
                    {t('settings.storage.translationModels.remove')}
                  </button>
                ) : model.state === 'missing' ? (
                  <button
                    type="button"
                    className={action}
                    onClick={() => void store.retry(model.modelId)}
                    aria-label={t('settings.storage.translationModels.retryAria', { name: label })}
                  >
                    {t('settings.storage.translationModels.retry')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={action}
                    onClick={() => void store.cancel(model.modelId)}
                    aria-label={t('settings.storage.translationModels.cancelAria', { name: label })}
                  >
                    {t('settings.storage.translationModels.cancel')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </SettingsCard>

      {confirming ? (
        <RemoveDialog
          name={name(confirming.modelId)}
          size={fmt.bytes(confirming.totalBytes)}
          onCancel={() => setConfirming(null)}
          onRemove={() => {
            const id = confirming.modelId
            setConfirming(null)
            void store.remove(id)
          }}
        />
      ) : null}
    </div>
  )
}

function stateText(model: ModelStatus, t: ReturnType<typeof useT>): string {
  switch (model.state) {
    case 'ready':
      return t('settings.storage.translationModels.ready')
    case 'waiting':
      return t('settings.storage.translationModels.waiting')
    case 'downloading':
      return t('settings.storage.translationModels.percent', { percent: modelPercent(model) })
    case 'paused':
      return t('settings.storage.translationModels.paused')
    case 'missing':
      return t('settings.storage.translationModels.failed', {
        reason: model.failed ? t(REASON_KEY[model.failed.reason]) : '',
      })
  }
}

function RemoveDialog({ name, size, onCancel, onRemove }: { name: string; size: string; onCancel: () => void; onRemove: () => void }) {
  const t = useT()
  const titleId = useId()
  const descId = useId()
  // Phone: system Back closes the dialog first (spec 014 FR-005).
  useBackClose(true, onCancel)
  return (
    <div className="fixed inset-0 z-[310] flex items-center justify-center bg-lib-bg-deep/65 p-4 backdrop-blur-sm" onClick={onCancel}>
      <div
        className="w-full max-w-[440px] rounded-xl border border-lib-border bg-lib-surface-strong p-5 shadow-xl"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="m-0 text-base font-semibold text-lib-text-strong">
          {t('settings.storage.translationModels.confirmTitle', { name })}
        </h2>
        <p id={descId} className="m-0 mt-2 text-[13px] leading-relaxed text-lib-muted">
          {t('settings.storage.translationModels.confirmBody', { size })}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={action} onClick={onCancel}>
            {t('settings.storage.translationModels.confirmCancel')}
          </button>
          <button type="button" data-tone="danger-filled" className={action} onClick={onRemove}>
            {t('settings.storage.translationModels.confirmRemove')}
          </button>
        </div>
      </div>
    </div>
  )
}
