import { useState } from 'react'
import { useBackClose } from '../../../../hooks/app/useBackClose'
import { useFormat, useT } from '../../../../i18n'

/**
 * Spec 020-6 (T026, scenario 2): the phone has no voice for the book's language. Nothing is spoken until the reader
 * chooses: open the phone's voice settings (the dialog stays; back in the app with the voice installed, reading starts
 * by itself), read with the default voice (remembered for this book), or Cancel. Back = Cancel.
 */
export function MobileReadAloudVoiceDialog({
  lang,
  onOpenSettings,
  onDefaultVoice,
  onCancel,
}: {
  lang: string
  onOpenSettings: () => Promise<boolean>
  onDefaultVoice: () => void
  onCancel: () => void
}) {
  const t = useT()
  const format = useFormat()
  const [busy, setBusy] = useState(false)
  useBackClose(true, onCancel)
  const language = format.languageName(lang, lang)

  const openSettings = () => {
    if (busy) return
    setBusy(true)
    void onOpenSettings().finally(() => setBusy(false))
  }

  return (
    <div className="fixed inset-0 z-[600] flex items-center justify-center p-6" role="presentation">
      <button type="button" aria-label={t('reader.phone.tools.cancel')} className="absolute inset-0 bg-black/50" onClick={onCancel} />
      <section
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="phone-read-aloud-voice-title"
        className="relative w-full max-w-[360px] rounded-2xl border border-lib-border bg-lib-surface-strong p-5 text-lib-text shadow-2xl"
      >
        <h2 id="phone-read-aloud-voice-title" className="m-0 mb-4 text-[16px] font-semibold text-lib-text-strong">
          {t('reader.phone.readAloud.noVoice.title', { language })}
        </h2>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={openSettings}
            disabled={busy}
            aria-busy={busy || undefined}
            className="focus-ring min-h-[48px] rounded-xl bg-lib-accent px-4 text-[14px] font-semibold text-lib-on-accent disabled:opacity-60"
          >
            {t('reader.phone.readAloud.noVoice.settings')}
          </button>
          <button
            type="button"
            onClick={onDefaultVoice}
            className="focus-ring min-h-[48px] rounded-xl border border-lib-border px-4 text-[14px] font-semibold text-lib-text-strong"
          >
            {t('reader.phone.readAloud.noVoice.default')}
          </button>
          <button type="button" onClick={onCancel} className="focus-ring min-h-[48px] rounded-xl px-4 text-[14px] font-semibold text-lib-muted">
            {t('reader.phone.tools.cancel')}
          </button>
        </div>
      </section>
    </div>
  )
}
