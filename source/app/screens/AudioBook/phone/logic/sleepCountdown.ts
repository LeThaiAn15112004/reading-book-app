import { useEffect, useState } from 'react'
import { formatPlaybackTime } from '@core'
import { useT } from '../../../../i18n'
import { useAudioPlayerStore } from '../../logic/audioPlayerStore'

/** Seconds left of a minutes timer, ticking once a second; `null` without one. */
export function useSleepSecondsLeft(): number | null {
  const endsAt = useAudioPlayerStore((s) => s.sleepEndsAt)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (endsAt === null) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [endsAt])
  if (endsAt === null) return null
  return Math.max(0, Math.ceil((endsAt - now) / 1000))
}

/** What the Sleep button shows: the countdown, "End of chapter", or nothing (its plain label). */
export function useSleepButtonValue(): string | undefined {
  const t = useT()
  const sleep = useAudioPlayerStore((s) => s.sleep)
  const left = useSleepSecondsLeft()
  if (sleep.kind === 'minutes' && left !== null) return t('audiobook.player.phone.sleepLeft', { time: formatPlaybackTime(left) })
  if (sleep.kind === 'chapter') return t('audiobook.player.phone.sleepAtChapterEnd')
  return undefined
}
