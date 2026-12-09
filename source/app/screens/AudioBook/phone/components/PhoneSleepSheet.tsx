import { chapterIndexAt, formatPlaybackTime } from '@core'
import { useT } from '../../../../i18n'
import { MobileSheet } from '../../../Reader/phone/components/MobileSheet'
import { SLEEP_MINUTES, useAudioPlayerStore, type SleepOption } from '../../logic/audioPlayerStore'
import { usePhoneAudioSheetStore } from '../logic/phoneAudioSheetStore'
import { useSleepSecondsLeft } from '../logic/sleepCountdown'

function Check() {
  return (
    <svg viewBox="0 0 24 24" className="mr-4 size-5 shrink-0 text-lib-accent" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  )
}

/**
 * Spec 022 (T055): the sleep timer — Off, Desktop's minute choices (`SLEEP_MINUTES`) and End of chapter (disabled without
 * chapters), with the countdown. On the phone the store hands the timer to the native player (research R4), so it fires
 * with the screen off; this sheet only chooses the option.
 */
export function PhoneSleepSheet() {
  const t = useT()
  const close = usePhoneAudioSheetStore((s) => s.close)
  const sleep = useAudioPlayerStore((s) => s.sleep)
  const setSleep = useAudioPlayerStore((s) => s.setSleep)
  const hasChapter = useAudioPlayerStore((s) => s.chapterStatus === 'ok' && chapterIndexAt(s.chapters, s.positionSeconds) >= 0)
  const left = useSleepSecondsLeft()

  const options: { key: string; option: SleepOption; label: string; active: boolean; disabled?: boolean; hint?: string }[] = [
    { key: 'off', option: { kind: 'off' }, label: t('audiobook.player.phone.sleepOff'), active: sleep.kind === 'off' },
    ...SLEEP_MINUTES.map((minutes) => ({
      key: `m${minutes}`,
      option: { kind: 'minutes', minutes } as SleepOption,
      label: t('audiobook.player.phone.sleepMinutes', { minutes }),
      active: sleep.kind === 'minutes' && sleep.minutes === minutes,
    })),
    {
      key: 'chapter',
      option: { kind: 'chapter' },
      label: t('audiobook.player.phone.sleepEndOfChapter'),
      active: sleep.kind === 'chapter',
      disabled: !hasChapter,
      hint: hasChapter ? undefined : t('audiobook.player.phone.sleepNeedsChapters'),
    },
  ]

  return (
    <MobileSheet title={t('audiobook.player.phone.sleepSheet')} onClose={close}>
      {sleep.kind === 'minutes' && left !== null ? (
        <p className="m-0 px-4 pt-3 text-[15px] font-semibold text-lib-text-strong tabular-nums" role="timer" aria-live="off">
          {t('audiobook.player.phone.sleepLeft', { time: formatPlaybackTime(left) })}
        </p>
      ) : null}
      <p className="m-0 px-4 pt-2 pb-2 text-[13px] leading-snug text-lib-muted">{t('audiobook.player.phone.sleepHint')}</p>
      <div role="radiogroup" aria-label={t('audiobook.player.phone.sleepSheet')} data-phone-audio-sleep>
        {options.map((o) => (
          <div key={o.key} className={`flex min-h-[48px] items-center border-b border-lib-border/60 ${o.active ? 'bg-lib-hint' : ''}`}>
            <button
              type="button"
              role="radio"
              aria-checked={o.active}
              disabled={o.disabled}
              className="focus-ring flex min-h-[48px] min-w-0 flex-1 flex-col items-start justify-center px-4 py-2 text-left text-[15px] text-lib-text active:bg-lib-hint disabled:opacity-45"
              onClick={() => {
                setSleep(o.option)
                close()
              }}
            >
              <span>{o.label}</span>
              {o.hint ? <span className="text-[12px] text-lib-muted">{o.hint}</span> : null}
            </button>
            {o.active ? <Check /> : null}
          </div>
        ))}
      </div>
    </MobileSheet>
  )
}
