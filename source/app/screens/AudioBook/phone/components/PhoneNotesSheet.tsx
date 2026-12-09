import { useEffect, useMemo, useRef, useState } from 'react'
import { MAX_NOTE_CHARS, chapterIndexAt, filterAudioNotes, formatPlaybackTime, isAudioNoteFilterActive, resolveBookmarkTarget, type AudioBookmark } from '@core'
import { useT } from '../../../../i18n'
import { MobileSheet } from '../../../Reader/phone/components/MobileSheet'
import { NoteCard } from '../../components/AudioNoteCard'
import { noteChapterOf, useAudioNoteFilterStore } from '../../logic/audioNoteFilterStore'
import { useNoteMenuStore } from '../../logic/audioNoteMenuStore'
import { useAudioPlayerStore } from '../../logic/audioPlayerStore'
import { usePhoneAudioSheetStore } from '../logic/phoneAudioSheetStore'

/**
 * Spec 022 (T063): the audiobook's Notes on the phone — search and chapter filter (core `filterAudioNotes` + the
 * session-only `audioNoteFilterStore`, as on Desktop), the shared `NoteCard`s (tap → jump, ⋮ → the Note menu), a flat
 * list (single-file books only: no track groups). Edit / delete go through the shared `useNoteMenuStore`, drawn as a
 * phone sheet by `PhoneNoteMenuSheet` (its own Back layer, above this one).
 */
export function PhoneNotesSheet() {
  const t = useT()
  const close = usePhoneAudioSheetStore((s) => s.close)
  const notes = useAudioPlayerStore((s) => s.notes)
  const chapters = useAudioPlayerStore((s) => s.chapters)
  const status = useAudioPlayerStore((s) => s.chapterStatus)
  const duration = useAudioPlayerStore((s) => s.durationSeconds)
  const tracks = useAudioPlayerStore((s) => s.tracks)
  const query = useAudioNoteFilterStore((s) => s.query)
  const chapterId = useAudioNoteFilterStore((s) => s.chapterId)
  const hiddenNoteId = useAudioNoteFilterStore((s) => s.hiddenNoteId)
  const filter = useAudioNoteFilterStore.getState
  const known = useMemo(() => (status === 'ok' ? chapters : []), [status, chapters])
  const chapterOf = useMemo(() => noteChapterOf(known, duration), [known, duration])
  const shown = useMemo(() => filterAudioNotes(notes, { query, chapterId }, known, tracks, chapterOf), [notes, query, chapterId, known, tracks, chapterOf])
  const active = isAudioNoteFilterActive({ query, chapterId })

  const card = (n: AudioBookmark) => {
    const at = resolveBookmarkTarget(n, known, duration)
    return <NoteCard key={n.id} note={n} at={at} chapterTitle={known[chapterIndexAt(known, at)]?.title} />
  }

  return (
    <MobileSheet title={t('audiobook.player.phone.notesSheet')} onClose={close} maxHeight="85%">
      <div className="phone-audio-notes flex flex-col gap-3 px-4 py-3" data-phone-audio-notes>
        {notes.length === 0 ? (
          <p className="m-0 py-4 text-[14px] leading-relaxed text-lib-muted">{t('audiobook.player.phone.notesEmpty')}</p>
        ) : (
          <>
            <label className="sr-only" htmlFor="phone-audio-notes-search">
              {t('audiobook.player.sidebar.searchLabel')}
            </label>
            <input
              id="phone-audio-notes-search"
              type="search"
              className="focus-ring min-h-[48px] w-full rounded-xl border border-lib-border bg-lib-input px-3 text-[15px] text-lib-text placeholder:text-lib-faint"
              placeholder={t('audiobook.player.sidebar.searchPlaceholder')}
              value={query}
              onChange={(e) => filter().setQuery(e.target.value)}
            />
            {known.length > 0 ? (
              <>
                <label className="sr-only" htmlFor="phone-audio-notes-chapter">
                  {t('audiobook.player.sidebar.chapterFilter')}
                </label>
                <select
                  id="phone-audio-notes-chapter"
                  className="focus-ring min-h-[48px] w-full rounded-xl border border-lib-border bg-lib-input px-3 text-[15px] text-lib-text"
                  value={chapterId ?? ''}
                  onChange={(e) => filter().setChapterId(e.target.value || null)}
                >
                  <option value="">{t('audiobook.player.sidebar.allChapters')}</option>
                  {known.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </>
            ) : null}
            {active ? (
              <p role="status" className="m-0 flex min-h-[48px] items-center justify-between gap-2 text-[13px] text-lib-muted">
                <span>{t('audiobook.player.sidebar.matchCount', { count: shown.length, total: notes.length })}</span>
                <button type="button" className="focus-ring min-h-[48px] rounded-lg px-3 font-semibold text-lib-accent" onClick={() => filter().clear()}>
                  {t('audiobook.player.sidebar.clearFilter')}
                </button>
              </p>
            ) : null}
            {hiddenNoteId && active ? (
              <p className="m-0 flex items-center justify-between gap-2 rounded-xl border border-lib-border px-3 py-1 text-[13px] text-lib-text">
                <span>{t('audiobook.player.sidebar.hiddenNew')}</span>
                <button type="button" className="focus-ring min-h-[48px] rounded-lg px-3 font-semibold text-lib-accent" onClick={() => filter().clear()}>
                  {t('audiobook.player.sidebar.showHidden')}
                </button>
              </p>
            ) : null}
            {shown.length === 0 ? (
              <p className="m-0 py-4 text-[14px] text-lib-muted">{t('audiobook.player.sidebar.noMatch')}</p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t('audiobook.player.phone.notes')}>
                {shown.map(card)}
              </ul>
            )}
          </>
        )}
      </div>
    </MobileSheet>
  )
}

/**
 * Spec 022 (T063 / T064): the shared Note menu (`useNoteMenuStore`: menu → edit / confirm delete), drawn as a phone
 * sheet. Opened from a `NoteCard`'s ⋮, a timeline marker or "Add Note" (straight to the text, with "Later"). Mounted
 * once by the player; it is the innermost Back layer while open. A Note deleted from anywhere closes it.
 */
export function PhoneNoteMenuSheet() {
  const open = useNoteMenuStore((s) => s.open)
  const note = useAudioPlayerStore((s) => (open ? s.notes.find((n) => n.id === open.noteId) : undefined))
  const close = useNoteMenuStore((s) => s.close)
  useEffect(() => {
    if (open && !note) close()
  }, [open, note, close])
  if (!open || !note) return null
  return <NoteMenuBody key={`${note.id}:${open.mode}`} note={note} mode={open.mode} />
}

function NoteMenuBody({ note, mode }: { note: AudioBookmark; mode: 'menu' | 'edit' | 'confirm-delete' }) {
  const t = useT()
  const { setMode, close } = useNoteMenuStore.getState()
  const goToNote = useAudioPlayerStore((s) => s.goToNote)
  const updateNote = useAudioPlayerStore((s) => s.updateNote)
  const removeNote = useAudioPlayerStore((s) => s.removeNote)
  const [draft, setDraft] = useState(note.note ?? '')
  const textRef = useRef<HTMLTextAreaElement>(null)
  const time = formatPlaybackTime(note.positionSeconds)
  const title = t('audiobook.player.phone.noteActions', { time })
  const row = 'focus-ring flex min-h-[48px] w-full items-center border-b border-lib-border/60 px-4 text-left text-[15px] text-lib-text active:bg-lib-hint'
  const button = 'focus-ring min-h-[48px] min-w-[88px] rounded-xl border px-4 text-[15px] font-semibold'

  useEffect(() => {
    if (mode !== 'edit') return
    const el = textRef.current
    el?.focus()
    el?.setSelectionRange(el.value.length, el.value.length)
  }, [mode])

  return (
    <MobileSheet title={title} onClose={close} maxHeight="70%">
      {mode === 'menu' ? (
        <div role="menu" aria-label={title} data-phone-audio-note-menu>
          <button type="button" role="menuitem" className={row} onClick={() => setMode('edit')}>
            {note.note ? t('audiobook.player.noteMenu.edit') : t('audiobook.player.noteMenu.add')}
          </button>
          <button
            type="button"
            role="menuitem"
            className={row}
            onClick={() => {
              goToNote(note.id)
              close()
            }}
          >
            {t('audiobook.player.noteMenu.seek')}
          </button>
          <button type="button" role="menuitem" className={`${row} text-[var(--lib-danger,#e11d48)]`} onClick={() => setMode('confirm-delete')}>
            {t('audiobook.player.noteMenu.delete')}
          </button>
        </div>
      ) : mode === 'edit' ? (
        <form
          className="flex flex-col gap-3 px-4 py-3"
          onSubmit={(e) => {
            e.preventDefault()
            updateNote(note.id, draft)
            close()
          }}
        >
          <label className="text-[13px] font-semibold text-lib-muted" htmlFor="phone-audio-note-text">
            {t('audiobook.player.phone.noteText')}
          </label>
          <textarea
            id="phone-audio-note-text"
            ref={textRef}
            value={draft}
            maxLength={MAX_NOTE_CHARS}
            rows={4}
            placeholder={t('audiobook.player.noteMenu.placeholder')}
            className="w-full resize-none rounded-xl border border-lib-border bg-lib-input p-3 text-[15px] text-lib-text outline-none focus:border-lib-accent-ring"
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <button type="button" className={`${button} border-lib-border text-lib-text`} onClick={close}>
              {t('audiobook.player.phone.later')}
            </button>
            <button type="submit" className={`${button} border-lib-accent bg-lib-accent text-lib-on-accent`}>
              {t('audiobook.player.phone.saveNote')}
            </button>
          </div>
        </form>
      ) : (
        <div role="alertdialog" aria-label={t('audiobook.player.noteMenu.delete')} className="flex flex-col gap-3 px-4 py-3">
          <p className="m-0 text-[15px] text-lib-text">{t('audiobook.player.noteMenu.confirmDelete', { time })}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className={`${button} border-lib-border text-lib-text`} onClick={close}>
              {t('common.actions.cancel')}
            </button>
            <button
              type="button"
              className={`${button} border-transparent bg-[var(--lib-danger,#e11d48)] text-white`}
              onClick={() => {
                removeNote(note.id)
                close()
              }}
            >
              {t('common.actions.delete')}
            </button>
          </div>
        </div>
      )}
    </MobileSheet>
  )
}
