/**
 * The phone reader's icons (spec 019, FR-016, research R12): inline SVG in the app's icon style (24 × 24 viewBox,
 * stroke 1.8, round caps — as `PhoneNav` / `LibraryIcons`). Always `aria-hidden`: the button around an icon carries
 * the accessible name. No text glyph is used as an icon in the phone reader.
 */
import type { ReactNode } from 'react'

export type MobileReaderIconName =
  | 'back'
  | 'bookmark'
  | 'bookmarkFilled'
  | 'contents'
  | 'notes'
  | 'appearance'
  | 'previous'
  | 'next'
  | 'zoomIn'
  | 'zoomOut'
  | 'fit'
  | 'check'
  | 'underline'
  | 'strike'
  | 'note'
  | 'copy'
  | 'close'
  | 'delete'
  | 'minus'
  | 'plus'
  | 'edit'
  | 'tools'
  | 'highlight'
  | 'squiggly'
  | 'replace'
  | 'insert'
  | 'pen'
  | 'eraser'
  | 'shape'
  | 'undo'
  | 'redo'
  | 'typewriter'
  | 'bold'
  | 'italic'
  | 'underlineText'
  | 'strikeText'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight'
  | 'alignJustify'
  | 'textSize'
  | 'formatMore'
  | 'speech'
  | 'translate'
  | 'swap'
  | 'play'
  | 'pause'
  | 'search'
  | 'wordCount'

const PATHS: Record<MobileReaderIconName, ReactNode> = {
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  wordCount: (
    <>
      <path d="M4 6.5h16M4 11h16M4 15.5h9" />
      <path d="M16.5 15.5h3.5M18.25 13.75v3.5" />
    </>
  ),
  back: <path d="M15 5l-7 7 7 7" />,
  bookmark: <path d="M6.5 3.5h11v17l-5.5-4-5.5 4z" />,
  bookmarkFilled: <path d="M6.5 3.5h11v17l-5.5-4-5.5 4z" fill="currentColor" />,
  contents: (
    <>
      <path d="M9 6.5h11M9 12h11M9 17.5h11" />
      <path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" strokeWidth="2.6" />
    </>
  ),
  notes: (
    <>
      <path d="M5 4h14v12l-4 4H5z" />
      <path d="M15 20v-4h4M8.5 9h7M8.5 12.5h4" />
    </>
  ),
  appearance: (
    <>
      <path d="M3.5 19 8.5 6l5 13M5.3 14.5h6.4" />
      <path d="M15.5 19v-5.5a2.75 2.75 0 0 1 5.5 0V19M15.5 16h5.5" />
    </>
  ),
  previous: <path d="M15 5l-7 7 7 7" />,
  next: <path d="M9 5l7 7-7 7" />,
  zoomIn: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m20 20-4.8-4.8M10.5 7.5v6M7.5 10.5h6" />
    </>
  ),
  zoomOut: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m20 20-4.8-4.8M7.5 10.5h6" />
    </>
  ),
  fit: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  underline: <path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14" />,
  strike: <path d="M16.5 6.5A4.5 3.5 0 0 0 12 4c-2.5 0-4.5 1.4-4.5 3.4 0 4.1 9.5 3 9.5 8 0 2-2 3.6-5 3.6a5 4 0 0 1-5-2.6M4 12h16" />,
  note: (
    <>
      <path d="M5 5h14v10H10l-5 4z" />
      <path d="M9 9.5h6" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  delete: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5" />,
  minus: <path d="M5 12h14" />,
  plus: <path d="M12 5v14M5 12h14" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />,
  /**
   * Spec 020-1: the bottom bar's Tools button — an open book with a pen writing on it ("tools for reading"), so it is
   * not mistaken for settings (a gear / wrench).
   */
  tools: (
    <>
      <path d="M2 6c2.9-1.2 5.9-1.2 9 .7v12.6c-3.1-1.9-6.1-1.9-9-.7z" />
      <path d="M11 6.7c3.1-1.9 6.1-1.9 9-.7v5M11 19.3c1.2-.7 2.4-1.2 3.6-1.4" />
      <path d="m14.8 19.6.5-2.9 5.6-5.6a1.5 1.5 0 0 1 2.1 2.1l-5.6 5.6z" />
    </>
  ),
  /** Spec 020-1: Highlight in the Tools panel / chip (a marker over a line). */
  highlight: (
    <>
      <path d="m9 14.5 6.5-9.5 3.5 2.5-6.5 9.5H9z" />
      <path d="M9 14.5 7.5 17h3M4 20.5h16" />
    </>
  ),
  /** Spec 020-2: Squiggly underline (a letter over a wavy line). */
  squiggly: (
    <>
      <path d="M7 3.5v6.5a5 5 0 0 0 10 0V3.5" />
      <path d="M3.5 19.5c1.4-1.6 2.8-1.6 4.2 0s2.8 1.6 4.3 0 2.8-1.6 4.3 0 2.8 1.6 4.2 0" />
    </>
  ),
  /** Spec 020-2: Replace text (a struck-through letter, an arrow to its replacement). */
  replace: (
    <>
      <path d="M3.5 18 8 6l4.5 12M5.2 14h5.6" />
      <path d="M2.5 11.5h12" />
      <path d="M15 19h6M19 17l2 2-2 2" />
    </>
  ),
  /** Spec 020-3: Freehand (a pen over a curve). */
  pen: (
    <>
      <path d="m14.5 4.5 5 5L9 20H4v-5z" />
      <path d="M12.5 6.5l5 5" />
    </>
  ),
  /** Spec 020-3: Eraser. */
  eraser: (
    <>
      <path d="m7 20-3.5-3.5a2 2 0 0 1 0-2.8L13.7 3.5a2 2 0 0 1 2.8 0l4 4a2 2 0 0 1 0 2.8L11 20z" />
      <path d="M8.5 9.5l6 6M11 20h9" />
    </>
  ),
  /** Spec 020-3: Shapes (a square and a circle). */
  shape: (
    <>
      <rect x="3.5" y="3.5" width="10" height="10" rx="1.5" />
      <circle cx="15.5" cy="15.5" r="5" />
    </>
  ),
  /** Spec 020-3: Undo / Redo (curved arrows). */
  undo: (
    <>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </>
  ),
  redo: (
    <>
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </>
  ),
  /** Spec 020-4: the Typewriter tool (a text box with a caret). */
  typewriter: (
    <>
      <path d="M4 5h16v14H4z" />
      <path d="M8 9h6M11 9v7M16.5 12v4" />
    </>
  ),
  /** Spec 020-4: the format row above the keyboard. */
  bold: <path d="M7 4.5h6a3.5 3.5 0 0 1 0 7H7zM7 11.5h7a4 4 0 0 1 0 8H7z" strokeWidth="2.4" />,
  italic: <path d="M10 4.5h8M6 19.5h8M14.5 4.5l-5 15" />,
  underlineText: <path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14" />,
  strikeText: <path d="M16.5 6.5A4.5 3.5 0 0 0 12 4c-2.5 0-4.5 1.4-4.5 3.4 0 4.1 9.5 3 9.5 8 0 2-2 3.6-5 3.6a5 4 0 0 1-5-2.6M4 12h16" />,
  alignLeft: <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  alignCenter: <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  alignRight: <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />,
  alignJustify: <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />,
  textSize: (
    <>
      <path d="M3 19 8 6l5 13M4.8 14.5h6.4" />
      <path d="M15 19l3-8 3 8M15.9 16.5h4.2" />
    </>
  ),
  formatMore: (
    <>
      <path d="M3.5 18 8 6l4.5 12M5.2 14h5.6" />
      <path d="M14.5 13.5a2.5 2.5 0 1 0 5 0v4.5M19.5 13.5a2.5 2.5 0 0 0-5 0" />
    </>
  ),
  /** Spec 020-6: Read Aloud (a speaker with sound waves), and the strip's play / pause. */
  speech: (
    <>
      <path d="M4 9.75h3.4l4.2-3.6a.6.6 0 0 1 1 .46v10.78a.6.6 0 0 1-1 .46l-4.2-3.6H4a.75.75 0 0 1-.75-.75v-3a.75.75 0 0 1 .75-.75Z" />
      <path d="M16 9c1 .9 1 5.1 0 6M18.3 6.7c2.2 2.2 2.2 8.4 0 10.6" />
    </>
  ),
  // Spec 020-7: Translate (two glyphs: "A" and a character).
  translate: (
    <>
      <path d="M4 5h8M8 3.5V5M10.5 5c-.6 3.4-2.8 6.2-6 7.7M6.2 8.3c1 1.7 2.6 3.2 4.6 4.2" />
      <path d="m12 20 3.75-9 3.75 9M13.3 17h4.9" />
    </>
  ),
  swap: <path d="M7 7h12l-3-3M17 17H5l3 3" />,
  play: <path d="M7.5 5.2v13.6a.7.7 0 0 0 1.06.6l11-6.8a.7.7 0 0 0 0-1.2l-11-6.8a.7.7 0 0 0-1.06.6Z" />,
  pause: <path d="M8 5.5v13M16 5.5v13" strokeWidth="2.6" />,
  /** Spec 020-2: Insert text (a caret over the line). */
  insert: (
    <>
      <path d="M7.5 15.5 12 8l4.5 7.5" />
      <path d="M4 20h16M12 4v1" />
    </>
  ),
}

export function MobileReaderIcon({ name, size = 22, className }: { name: MobileReaderIconName; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  )
}
