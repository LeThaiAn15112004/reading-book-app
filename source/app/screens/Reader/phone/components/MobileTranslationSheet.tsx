import { findTranslationLanguage, modelPercent, phoneTranslationRoute, type ModelStatus } from '@core'
import { defaultFeatures } from '@core/config'
import type { TranslationErrorCode } from '../../../../bridge'
import { useBackClose } from '../../../../hooks/app/useBackClose'
import { getFormat, useT } from '../../../../i18n'
import { LanguageCombobox } from '../../components/translation/LanguageCombobox'
import { useTranslationStore, type TranslationDownloadPrompt } from '../../logic/translation/translationStore'
import { MobileReaderIcon } from './MobileReaderIcons'

const button =
  'focus-ring inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-lib-border bg-lib-bg-mid/40 px-4 text-[14px] font-semibold text-lib-text-strong active:bg-lib-hint disabled:opacity-40'
const primary =
  'focus-ring inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-lib-accent px-4 text-[14px] font-semibold text-white active:opacity-90'
const iconButton =
  'focus-ring flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-lib-text-strong active:bg-lib-hint'

/**
 * The phone's Translate sheet (spec 020-7, `contracts/phone-translate-ui.md` §2), layer `translate`: a bottom sheet at
 * most 55 % of the screen with NO backdrop — the page above it stays readable, scrollable and selectable, so a new
 * selection (Translate tool, or the selection bar's Translate) re-translates in place. Everything it shows and does is
 * the shared `useTranslationStore` (the computer's popover store), with the phone-only steps `needs-download` /
 * `downloading-model` / `computer-only`. Back or ✕ closes it, which stops a running translation (FR-018h); a confirmed
 * download goes on (FR-018e).
 */
export function MobileTranslationSheet({ onClose }: { onClose: () => void }) {
  const t = useT()
  const popover = useTranslationStore((s) => s.popover)
  const status = useTranslationStore((s) => s.status)
  const sourceLang = useTranslationStore((s) => s.sourceLang)
  const targetLang = useTranslationStore((s) => s.targetLang)
  const recentTargets = useTranslationStore((s) => s.recentTargets)
  const result = useTranslationStore((s) => s.result)
  const error = useTranslationStore((s) => s.error)
  const progress = useTranslationStore((s) => s.progress)
  const download = useTranslationStore((s) => s.download)
  const modelState = useTranslationStore((s) => s.modelState)
  const speaking = useTranslationStore((s) => s.speaking)
  useBackClose(true, onClose)
  if (!popover) return null

  const store = useTranslationStore.getState()
  const pair = t('reader.tools.translate.pairName', {
    source: findTranslationLanguage(sourceLang)?.name ?? sourceLang,
    target: findTranslationLanguage(targetLang)?.name ?? targetLang,
  })
  // FR-018c: a target the phone cannot translate into from this source is listed, disabled, with the reason.
  const computerOnly = (code: string) =>
    code !== sourceLang &&
    phoneTranslationRoute(sourceLang, code, { multilingualAllowed: defaultFeatures.phoneMultilingualTranslation }).kind === 'computer-only'
      ? t('reader.phone.translate.computerOnly')
      : null

  return (
    <section
      role="dialog"
      aria-label={t('reader.phone.translate.sheet')}
      className="fixed inset-x-0 bottom-0 z-[340] flex max-h-[55dvh] flex-col rounded-t-2xl border border-lib-border bg-lib-surface-strong text-lib-text shadow-2xl"
      style={{ paddingBottom: 'var(--app-safe-bottom, env(safe-area-inset-bottom))' }}
    >
      <header className="flex items-center gap-1 px-2 pt-2">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <LanguageCombobox label={t('reader.tools.translate.from')} value={sourceLang} onChange={store.setSourceLang} />
          <button type="button" className={iconButton} onClick={store.swapLanguages} aria-label={t('reader.tools.translate.swap')}>
            <MobileReaderIcon name="swap" size={20} />
          </button>
          <LanguageCombobox
            label={t('reader.tools.translate.to')}
            value={targetLang}
            onChange={store.setTargetLang}
            recentCodes={recentTargets}
            align="right"
            disabledReason={computerOnly}
          />
        </div>
        <button type="button" className={iconButton} onClick={onClose} aria-label={t('reader.phone.translate.close')}>
          <MobileReaderIcon name="close" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-4">
        <p className="m-0 line-clamp-2 text-[13px] text-lib-muted" aria-label={t('reader.phone.translate.source')}>
          {popover.sourceText}
        </p>
        <div className="mt-3" aria-live="polite" aria-busy={status === 'translating' || status === 'loading-model'}>
          {status === 'translating' || status === 'loading-model' ? (
            <p className="m-0 flex items-center gap-2 text-[14px] font-semibold">
              <span aria-hidden className="inline-block size-4 animate-spin rounded-full border-2 border-lib-border border-t-lib-accent" />
              {status === 'loading-model' && progress?.downloading ? t('reader.tools.translate.downloadingModel') : null}
              {status === 'loading-model' && !progress?.downloading ? t('reader.tools.translate.loadingModel') : null}
              {status === 'translating' ? t('reader.tools.translate.translatingTo', { language: findTranslationLanguage(targetLang)?.name ?? targetLang }) : null}
            </p>
          ) : null}

          {status === 'done' && result !== null ? (
            <>
              <p className="m-0 text-[16px] leading-relaxed whitespace-pre-wrap text-lib-text-strong select-text">{result}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={button} onClick={store.copyResult}>
                  <MobileReaderIcon name="copy" size={18} />
                  {t('reader.tools.translate.copy')}
                </button>
                <button type="button" className={button} onClick={store.toggleSpeak} aria-pressed={speaking}>
                  <MobileReaderIcon name="speech" size={18} />
                  {speaking ? t('reader.tools.translate.stop') : t('reader.tools.translate.listen')}
                </button>
              </div>
            </>
          ) : null}

          {status === 'needs-download' && download ? <DownloadPrompt pair={pair} prompt={download} /> : null}

          {status === 'downloading-model' && modelState ? <DownloadLine pair={pair} status={modelState} /> : null}

          {status === 'computer-only' ? <p className="m-0 text-[14px]">{t('reader.phone.translate.computerOnly')}</p> : null}

          {status === 'error' && error ? (
            <div className="flex flex-col items-start gap-3">
              <p className="m-0 text-[14px]" role="alert">
                {errorText(error.code, error.message, t)}
              </p>
              <button type="button" className={button} onClick={store.retry}>
                {t('reader.phone.translate.retry')}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}

function DownloadPrompt({ pair, prompt }: { pair: string; prompt: TranslationDownloadPrompt }) {
  const t = useT()
  const size = getFormat().bytes(prompt.sizeBytes)
  const store = useTranslationStore.getState()
  const reason = prompt.failed ? failureReason(prompt.failed, t) : null
  if (prompt.offline) {
    return <p className="m-0 text-[14px]">{t('reader.phone.translate.offline', { pair, size })}</p>
  }
  return (
    <div className="flex flex-col gap-3">
      {reason ? (
        <p className="m-0 text-[14px]" role="alert">
          {t('reader.phone.translate.downloadFailed', { pair })} {reason}
        </p>
      ) : null}
      <p className="m-0 text-[14px]">{t('reader.phone.translate.prompt', { pair, size })}</p>
      {prompt.cellular ? <p className="m-0 text-[13px] font-semibold text-lib-muted">{t('reader.phone.translate.mobileData')}</p> : null}
      {prompt.noSpace ? (
        <p className="m-0 text-[14px]" role="alert">
          {t('reader.phone.translate.noSpace', { free: getFormat().bytes(prompt.noSpace.freeBytes), size })}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primary} onClick={() => void store.confirmDownload()}>
            {reason ? t('reader.phone.translate.retry') : t('reader.phone.translate.download')}
          </button>
          <button type="button" className={button} onClick={store.close}>
            {t('reader.phone.translate.notNow')}
          </button>
        </div>
      )}
    </div>
  )
}

function DownloadLine({ pair, status }: { pair: string; status: ModelStatus }) {
  const t = useT()
  const percent = modelPercent(status)
  const text =
    status.state === 'waiting'
      ? t('reader.phone.translate.waiting', { pair })
      : status.state === 'paused'
        ? t(status.pausedBecause === 'offline' ? 'reader.phone.translate.pausedOffline' : 'reader.phone.translate.pausedBackground', { pair })
        : t('reader.phone.translate.progress', { pair, percent })
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[14px] font-semibold">{text}</p>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-lib-bg-mid"
        role="progressbar"
        aria-label={t('reader.tools.translate.modelDownload')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className="h-full rounded-full bg-lib-accent" style={{ width: `${Math.max(2, percent)}%` }} />
      </div>
      <div>
        <button type="button" className={button} onClick={() => void useTranslationStore.getState().cancelDownload()}>
          {t('reader.phone.translate.cancel')}
        </button>
      </div>
    </div>
  )
}

type T = ReturnType<typeof useT>

function failureReason(reason: NonNullable<TranslationDownloadPrompt['failed']>, t: T): string {
  switch (reason) {
    case 'hash_mismatch':
      return t('settings.storage.translationModels.reasons.hashMismatch')
    case 'http_4xx':
      return t('settings.storage.translationModels.reasons.http4xx')
    case 'no_space':
      return t('settings.storage.translationModels.reasons.noSpace')
  }
}

function errorText(code: TranslationErrorCode, message: string, t: T): string {
  switch (code) {
    case 'NETWORK_UNAVAILABLE':
      return t('reader.tools.translate.errors.network')
    case 'MODEL_LOAD_FAILED':
      return t('reader.tools.translate.errors.modelLoad')
    case 'UNSUPPORTED_LANGUAGE':
      return t('reader.tools.translate.errors.unsupported')
    case 'SAME_LANGUAGE':
      return t('reader.tools.translate.errors.sameLanguage')
    case 'INVALID_ARGUMENT':
      return message
    case 'WORKER_FAILED':
      return t('reader.tools.translate.errors.worker')
    default:
      return t('reader.tools.translate.errors.generic')
  }
}
