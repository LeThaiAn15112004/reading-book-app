import { useId, useMemo } from 'react'
import { PLAYBACK_RATES, SKIP_LENGTHS, chapterIndexAt, filterAudioNotes, formatPlaybackTime, isAudioNoteFilterActive, resolveBookmarkTarget } from '@core'
import { useT } from '../../../../i18n'
import { MobileSheet, MobileSheetRow } from '../../../Reader/phone/components/MobileSheet'
import { selectCanAddNote, useAudioPlayerStore } from '../../logic/audioPlayerStore'
import { useAudioNoteFilterStore, noteChapterOf } from '../../logic/audioNoteFilterStore'
import { useNoteMenuStore } from '../../logic/audioNoteMenuStore'
import { useListeningPrefsStore } from '../../logic/listeningPrefsStore'
import { usePhoneAudioSheetStore } from '../logic/phoneAudioSheetStore'

/** A check mark for the current row (decorative: the row's `aria-current` / `aria-checked` says it). */
function Check() {
  return (
    <svg viewBox="0 0 24 24" className="mr-4 size-5 shrink-0 text-lib-accent" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  )
}

/**
 * Spec 022 (T041): the chapter list — the current chapter marked, a tap starts that chapter. A file without (trusted)
 * chapters shows "No chapters"; chapters are never guessed (`normalizeChapters` decided, all or nothing).
 */
export function PhoneChaptersSheet() {
  const t = useT()
  const close = usePhoneAudioSheetStore((s) => s.close)
  const chapters = useAudioPlayerStore((s) => s.chapters)
  const status = useAudioPlayerStore((s) => s.chapterStatus)
  const current = useAudioPlayerStore((s) => chapterIndexAt(s.chapters, s.positionSeconds))
  const goToChapter = useAudioPlayerStore((s) => s.goToChapter)
  return (
    <MobileSheet title={t('audiobook.player.phone.chaptersSheet')} onClose={close}>
      {status === 'ok' && chapters.length > 0 ? (
        <ul className="m-0 list-none p-0" data-phone-audio-chapters>
          {chapters.map((chapter, index) => (
            <li key={chapter.id}>
              <MobileSheetRow
                active={index === current}
                onSelect={() => {
                  goToChapter(chapter.id)
                  close()
                }}
                trailing={index === current ? <Check /> : null}
              >
                <span
                  className="flex min-w-0 items-baseline justify-between gap-3"
                  aria-label={t('audiobook.player.phone.chapterRow', { title: chapter.title, time: formatPlaybackTime(chapter.startSeconds) })}
                >
                  <span className={`min-w-0 truncate ${index === current ? 'font-semibold text-lib-text-strong' : ''}`} aria-hidden>
                    {chapter.title}
                  </span>
                  <span className="shrink-0 text-[13px] text-lib-muted tabular-nums" aria-hidden>
                    {formatPlaybackTime(chapter.startSeconds)}
                  </span>
                </span>
              </MobileSheetRow>
            </li>
          ))}
        </ul>
      ) : status === 'pending-duration' ? (
        <p className="m-0 px-4 py-6 text-[14px] text-lib-muted" role="status">
          {t('audiobook.player.phone.chaptersLoading')}
        </p>
      ) : (
        <div className="flex flex-col gap-1 px-4 py-6">
          <p className="m-0 text-[15px] font-semibold text-lib-text-strong">{t('audiobook.player.phone.noChapters')}</p>
          <p className="m-0 text-[14px] leading-snug text-lib-muted">{t('audiobook.player.phone.noChaptersHint')}</p>
        </div>
      )}
    </MobileSheet>
  )
}

/** Phone Notes list reuses Desktop's filters, note actions, persistence and jump behavior. */
export function PhoneNotesSheet() {
  const t = useT()
  const close = usePhoneAudioSheetStore((s) => s.close)
  const notes = useAudioPlayerStore((s) => s.notes)
  const chapters = useAudioPlayerStore((s) => s.chapterStatus === 'ok' ? s.chapters : [])
  const duration = useAudioPlayerStore((s) => s.durationSeconds)
  const tracks = useAudioPlayerStore((s) => s.tracks)
  const unavailable = useAudioPlayerStore((s) => s.notesUnavailable)
  const canAdd = useAudioPlayerStore(selectCanAddNote)
  const addNote = useAudioPlayerStore((s) => s.addNote)
  const goToNote = useAudioPlayerStore((s) => s.goToNote)
  const openFor = useNoteMenuStore((s) => s.openFor)
  const query = useAudioNoteFilterStore((s) => s.query)
  const chapterId = useAudioNoteFilterStore((s) => s.chapterId)
  const filterStore = useAudioNoteFilterStore.getState
  const chapterOf = useMemo(() => noteChapterOf(chapters, duration), [chapters, duration])
  const shown = useMemo(() => filterAudioNotes(notes, { query, chapterId }, chapters, tracks, chapterOf), [notes, query, chapterId, chapters, tracks, chapterOf])
  const active = isAudioNoteFilterActive({ query, chapterId })

  return <>
    <MobileSheet title={t('audiobook.player.sidebar.notes')} onClose={close} actions={(
      <button type="button" disabled={!canAdd || unavailable} onClick={(e) => {
        const id = addNote()
        if (id) openFor(id, e.currentTarget, 'edit')
      }} className="focus-ring min-h-[44px] rounded-lg px-3 text-sm font-semibold text-lib-accent disabled:opacity-40">{t('audiobook.player.sidebar.addNote')}</button>
    )}>
      <div className="flex flex-col gap-3 p-4">
        {unavailable ? <p className="m-0 text-sm text-lib-muted">{t('audiobook.player.sidebar.notesUnavailable')}</p> : null}
        <input type="search" aria-label={t('audiobook.player.sidebar.searchLabel')} placeholder={t('audiobook.player.sidebar.searchPlaceholder')} value={query}
          onChange={(e) => filterStore().setQuery(e.target.value)} className="focus-ring min-h-[44px] w-full rounded-lg border border-lib-border bg-lib-input px-3 text-sm text-lib-text" />
        {chapters.length > 0 && tracks.length === 0 ? <select aria-label={t('audiobook.player.sidebar.chapterFilter')} value={chapterId ?? ''}
          onChange={(e) => filterStore().setChapterId(e.target.value || null)} className="focus-ring min-h-[44px] w-full rounded-lg border border-lib-border bg-lib-input px-3 text-sm text-lib-text">
          <option value="">{t('audiobook.player.sidebar.allChapters')}</option>{chapters.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select> : null}
        {!unavailable && shown.length === 0 ? <p className="m-0 py-3 text-sm text-lib-muted">{active ? t('audiobook.player.sidebar.noMatch') : t('audiobook.player.sidebar.empty')}</p> : null}
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {shown.map((note) => {
            const at = note.trackId ? note.positionSeconds : resolveBookmarkTarget(note, chapters, duration)
            const track = note.trackId ? tracks.find((item) => item.id === note.trackId) : undefined
            const chapter = chapters[chapterIndexAt(chapters, at)]
            return <li key={note.id} className="flex items-start gap-2 rounded-xl border border-lib-border-soft bg-lib-surface p-3">
              <button type="button" onClick={() => goToNote(note.id)} className="focus-ring min-w-0 flex-1 rounded text-left">
                <span className="inline-flex rounded-full bg-lib-accent/15 px-2 py-1 text-xs font-bold tabular-nums text-lib-accent">{formatPlaybackTime(at)}</span>
                {track ? <span className="ml-2 text-xs text-lib-muted">{track.title}</span> : chapter ? <span className="ml-2 text-xs text-lib-muted">{chapter.title}</span> : null}
                <span className={`mt-2 block whitespace-pre-wrap break-words text-sm ${note.note ? 'text-lib-text' : 'italic text-lib-muted'}`}>{note.note || t('audiobook.player.sidebar.noText')}</span>
              </button>
              <button type="button" aria-label={t('audiobook.player.sidebar.noteActionsFor', { time: formatPlaybackTime(at) })} onClick={(e) => openFor(note.id, e.currentTarget)}
                className="focus-ring flex size-11 shrink-0 items-center justify-center rounded-full text-lg text-lib-muted active:bg-lib-hint">⋮</button>
            </li>
          })}
        </ul>
      </div>
    </MobileSheet>
  </>
}

/** Spec 022 (T041): playback speed — core `PLAYBACK_RATES`, the current one marked (a rate outside them is listed too). */
export function PhoneSpeedSheet() {
  const t = useT()
  const close = usePhoneAudioSheetStore((s) => s.close)
  const rate = useAudioPlayerStore((s) => s.playbackRate)
  const setRate = useAudioPlayerStore((s) => s.setRate)
  const rates = PLAYBACK_RATES.includes(rate) ? PLAYBACK_RATES : [...PLAYBACK_RATES, rate].sort((a, b) => a - b)
  return (
    <MobileSheet title={t('audiobook.player.phone.speedSheet')} onClose={close}>
      <div role="radiogroup" aria-label={t('audiobook.player.phone.speedSheet')}>
        {rates.map((r) => (
          <div key={r} className={`flex min-h-[48px] items-center border-b border-lib-border/60 ${r === rate ? 'bg-lib-hint' : ''}`}>
            <button
              type="button"
              role="radio"
              aria-checked={r === rate}
              className="focus-ring min-h-[48px] min-w-0 flex-1 px-4 py-2 text-left text-[15px] text-lib-text tabular-nums active:bg-lib-hint"
              onClick={() => {
                setRate(r)
                close()
              }}
            >
              {t('audiobook.player.phone.rate', { rate: String(r) })}
            </button>
            {r === rate ? <Check /> : null}
          </div>
        ))}
      </div>
    </MobileSheet>
  )
}

/** One choice row of segmented buttons (skip lengths), each ≥ 48 dp. */
function LengthChoice({ label, value, onChange }: { label: string; value: number; onChange: (n: (typeof SKIP_LENGTHS)[number]) => void }) {
  const t = useT()
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <span id={id} className="text-[13px] font-semibold text-lib-muted">
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={id} className="flex flex-wrap gap-2">
        {SKIP_LENGTHS.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={n === value}
            className={`focus-ring min-h-[48px] min-w-[56px] rounded-full border px-3 text-[14px] font-medium tabular-nums ${
              n === value ? 'border-lib-accent bg-lib-accent text-lib-on-accent' : 'border-lib-border bg-lib-surface text-lib-text active:bg-lib-hint'
            }`}
            onClick={() => onChange(n)}
          >
            {t('audiobook.player.phone.seconds', { seconds: n })}
          </button>
        ))}
      </div>
    </div>
  )
}

/** A labelled on / off switch row (the phone's `settings-switch-row` look), ≥ 48 dp. */
function SwitchRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (next: boolean) => void }) {
  const hintId = useId()
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={hint ? hintId : undefined}
        className="focus-ring flex min-h-[48px] w-full items-center justify-between gap-4 rounded-lg text-left text-[15px] text-lib-text"
        onClick={() => onChange(!checked)}
      >
        <span>{label}</span>
        <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors motion-reduce:transition-none ${checked ? 'bg-lib-accent' : 'bg-lib-border'}`} aria-hidden>
          <span
            className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-[left] motion-reduce:transition-none ${checked ? 'left-[22px]' : 'left-0.5'}`}
          />
        </span>
      </button>
      {hint ? (
        <p id={hintId} className="m-0 text-[13px] leading-snug text-lib-muted">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

/**
 * Spec 022 (T041): listening options — skip lengths, rewind on resume and mute, the SAME `listeningPrefsStore` (and the
 * player's mute) as Desktop, so every surface agrees (spec 018 FR-028).
 */
export function PhoneListeningOptionsSheet() {
  const t = useT()
  const close = usePhoneAudioSheetStore((s) => s.close)
  const skipBack = useListeningPrefsStore((s) => s.skipBackSeconds)
  const skipForward = useListeningPrefsStore((s) => s.skipForwardSeconds)
  const autoRewind = useListeningPrefsStore((s) => s.autoRewind)
  const setPrefs = useListeningPrefsStore((s) => s.set)
  const muted = useAudioPlayerStore((s) => s.muted)
  const toggleMute = useAudioPlayerStore((s) => s.toggleMute)
  return (
    <MobileSheet title={t('audiobook.player.phone.optionsSheet')} onClose={close}>
      <div className="flex flex-col gap-5 px-4 py-4">
        <LengthChoice label={t('audiobook.player.phone.skipBackLength')} value={skipBack} onChange={(n) => setPrefs({ skipBackSeconds: n })} />
        <LengthChoice label={t('audiobook.player.phone.skipForwardLength')} value={skipForward} onChange={(n) => setPrefs({ skipForwardSeconds: n })} />
        <SwitchRow
          label={t('audiobook.player.phone.rewindOnResume')}
          hint={t('audiobook.player.phone.rewindOnResumeHint')}
          checked={autoRewind}
          onChange={(next) => setPrefs({ autoRewind: next })}
        />
        <SwitchRow label={t('audiobook.player.phone.mute')} checked={muted} onChange={() => toggleMute()} />
      </div>
    </MobileSheet>
  )
}
