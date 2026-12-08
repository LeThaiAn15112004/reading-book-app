/**
 * The phone reader's tool catalogue (spec 020-1, `specs/020-phone-reader-tools/020-1-tools-entry/contracts/phone-tools.md`):
 * which of the computer's reading tools the phone offers, per format, grouped like the computer's toolbar, and whether
 * each one can run right now. Pure: the reading surface reports availability, the Tools sheet renders the listing.
 *
 * A tool appears on the phone when its sub-feature (020-2 … 020-9) ships: flip its `shippedOnPhone` here. Tools left out
 * for good (Hand, File Attachment, Snapshot — the phone's own screenshot does that — and Export PDF / Relink, which are
 * not tools) are not in the catalogue at all (parent spec FR-022); "Select" is the phone's normal reading mode and Reading settings stay in the Appearance sheet.
 */
import type { MessageKey } from '../i18n/translate.js'
import type { Params } from '../i18n/types.js'

/** The formats the phone reader opens (the app's `SurfaceFormat`, kept here so core never imports the app). */
export type PhoneSurfaceFormat = 'epub' | 'pdf' | 'txt' | 'md'

/** The computer's tool id spelling, so labels (`reader.chrome.tools.<id>`) and icons line up with the toolbar. */
export type PhoneToolId =
  | 'edit'
  | 'search'
  | 'speech'
  | 'translate'
  | 'highlight'
  | 'underline'
  | 'squiggly'
  | 'strikethrough'
  | 'replace'
  | 'insert'
  | 'pen'
  | 'shape'
  | 'eraser'
  | 'typewriter'
  | 'wordCount'

/** The computer's Navigate · Annotation · Freehand · Tools groups, in toolbar order. */
export type PhoneToolGroup = 'navigate' | 'mark' | 'draw' | 'tools'

/**
 * What a touch on the page does while the tool is active:
 * - `mark`: a finished text selection is marked at once in the tool's style (FR-003a);
 * - `draw`: one finger draws, a two-finger swipe turns the page (FR-003b);
 * - `action`: the tool's own panel decides;
 * - `mode`: a finished text selection runs the tool at once, with no selection bar (spec 020-7: Translate);
 * - `edit`: the text box takes touches and the keyboard — a tap places the caret, a selection shows only the system's
 *   editing menu (no selection bar, no Mark text tool) and the page never turns or toggles the bars (spec 020-9: Edit).
 */
export type PhoneToolKind = 'mark' | 'draw' | 'action' | 'mode' | 'edit'

export interface PhoneToolDef {
  id: PhoneToolId
  group: PhoneToolGroup
  formats: readonly PhoneSurfaceFormat[]
  /** Listed on the phone at all; flipped by the tool's sub-feature when it ships. */
  shippedOnPhone: boolean
  kind: PhoneToolKind
  /** A long-press on its row / the chip (or a tap on the chip's name) opens its options sheet (FR-003c). */
  hasOptions: boolean
}

/** Whether a listed tool can run right now (FR-002). Absent = ready. */
export type ToolAvailability =
  | { status: 'ready' }
  | {
      status: 'unavailable'
      reasonKey: MessageKey
      reasonParams?: Params
      /** Present when the phone can remove the cause (download a model, install a voice); resolves true once fixed. */
      fix?: { labelKey: MessageKey; run: () => Promise<boolean> }
    }

export interface ToolListing {
  def: PhoneToolDef
  availability: ToolAvailability
}

export interface ToolListingGroup {
  group: PhoneToolGroup
  tools: ToolListing[]
}

export const PHONE_TOOL_GROUPS: readonly PhoneToolGroup[] = ['navigate', 'mark', 'draw', 'tools']

const ALL: readonly PhoneSurfaceFormat[] = ['epub', 'pdf', 'txt', 'md']
const PDF: readonly PhoneSurfaceFormat[] = ['pdf']

/** Non-mark tools that have an options sheet (spec 020-3; the Typewriter's = the defaults of new notes, spec 020-4). */
const TOOLS_WITH_OPTIONS: readonly PhoneToolId[] = ['pen', 'shape', 'eraser', 'typewriter']

function tool(
  id: PhoneToolId,
  group: PhoneToolGroup,
  formats: readonly PhoneSurfaceFormat[],
  kind: PhoneToolKind,
  shippedOnPhone = false,
): PhoneToolDef {
  // The Mark text tools' one option is their colour (FR-003d); other tools add options with their sub-feature
  // (spec 020-3: Freehand, Shapes and the Eraser).
  return { id, group, formats, shippedOnPhone, kind, hasOptions: kind === 'mark' || TOOLS_WITH_OPTIONS.includes(id) }
}

/**
 * The parent spec's tool inventory, rows with a ✓ in its "020" column; order inside a group = the computer's toolbar
 * order. Shipped today: Search and Word count (020-5), Edit (020-9, TXT), Read Aloud (020-6, every text format), Translate (020-7), the six Mark text tools (spec 019 + 020-2),
 * Freehand, Shapes and the Eraser (020-3) and the Typewriter (020-4).
 */
export const PHONE_TOOLS: readonly PhoneToolDef[] = [
  // Spec 020-9 R6: Edit is an active tool — while it is on, the text box takes touches and the keyboard.
  tool('edit', 'navigate', ['txt'], 'edit', true),
  // Spec 020-5: Search is an action — a tap opens the search sheet; it never becomes the active tool.
  tool('search', 'navigate', ALL, 'action', true),
  // Spec 020-6: Read Aloud is an action — a tap starts / stops reading; it never becomes the active tool (FR-019e).
  // Every text format (clarification 2026-12-06), through the renderer contract `renderers/readAloud.ts`.
  tool('speech', 'navigate', ['epub', 'pdf', 'txt', 'md'], 'action', true),
  // Spec 020-7 FR-018d: Translate is an active tool — each finished selection is translated at once.
  tool('translate', 'navigate', ALL, 'mode', true),
  tool('highlight', 'mark', ALL, 'mark', true),
  tool('underline', 'mark', ALL, 'mark', true),
  tool('squiggly', 'mark', ALL, 'mark', true),
  tool('strikethrough', 'mark', ALL, 'mark', true),
  tool('replace', 'mark', ALL, 'mark', true),
  tool('insert', 'mark', ALL, 'mark', true),
  tool('pen', 'draw', PDF, 'draw', true),
  tool('shape', 'draw', PDF, 'draw', true),
  tool('eraser', 'draw', PDF, 'draw', true),
  tool('typewriter', 'draw', PDF, 'draw', true),
  // Spec 020-5: Word count is an action — a tap opens its sheet.
  tool('wordCount', 'tools', ALL, 'action', true),
]

const READY: ToolAvailability = { status: 'ready' }

/** `toolsForFormat` over any catalogue (tests list tools that have not shipped yet). */
export function toolsForFormatIn(
  catalogue: readonly PhoneToolDef[],
  format: PhoneSurfaceFormat,
  availability: Partial<Record<PhoneToolId, ToolAvailability>> = {},
): ToolListingGroup[] {
  const groups: ToolListingGroup[] = []
  for (const group of PHONE_TOOL_GROUPS) {
    const tools = catalogue
      .filter((def) => def.group === group && def.shippedOnPhone && def.formats.includes(format))
      .map((def) => ({ def, availability: availability[def.id] ?? READY }))
    if (tools.length > 0) groups.push({ group, tools })
  }
  return groups
}

/** What the Tools sheet lists for the open book: shipped tools of this format, by group; empty groups left out. */
export function toolsForFormat(
  format: PhoneSurfaceFormat,
  availability?: Partial<Record<PhoneToolId, ToolAvailability>>,
): ToolListingGroup[] {
  return toolsForFormatIn(PHONE_TOOLS, format, availability)
}

const BY_ID = new Map(PHONE_TOOLS.map((def) => [def.id, def]))

export function phoneTool(id: PhoneToolId): PhoneToolDef {
  return BY_ID.get(id)!
}

export function isMarkTool(id: PhoneToolId | null): boolean {
  return id !== null && phoneTool(id).kind === 'mark'
}

export function isDrawTool(id: PhoneToolId | null): boolean {
  return id !== null && phoneTool(id).kind === 'draw'
}

/** Spec 020-7: a tool that acts on each finished selection itself (Translate) — no selection bar while it is active. */
export function isModeTool(id: PhoneToolId | null): boolean {
  return id !== null && phoneTool(id).kind === 'mode'
}

/** Spec 020-9: the tool that makes the TXT text box editable (Edit) — no selection bar, no page turn while it is active. */
export function isEditTool(id: PhoneToolId | null): boolean {
  return id !== null && phoneTool(id).kind === 'edit'
}

// ── What a touch on the Tools UI does (spec 020-1 FR-002 / FR-003c) ───────────────────────────────────────────────
// Pure decisions, so the sheet, the chip and the "Fix it" dialog only carry them out.

/** A tap on a tool's row in the Tools panel: pick it, ask to fix it, or nothing (unavailable without a fix). */
export type RowTapAction = 'pick' | 'fix' | 'none'

export function rowTapAction(availability: ToolAvailability): RowTapAction {
  if (availability.status === 'ready') return 'pick'
  return availability.fix ? 'fix' : 'none'
}

/**
 * A long-press, on a tool's row in the Tools panel or on the active-tool chip:
 * - row: a ready tool is picked, and its options open when it has some (else it is a plain pick); not ready → nothing;
 * - chip: its options open when it has some; else nothing.
 */
export type LongPressAction = 'pick' | 'pick-with-options' | 'open-options' | 'none'

export function longPressAction(where: 'row' | 'chip', tool: PhoneToolId, availability: ToolAvailability = { status: 'ready' }): LongPressAction {
  const hasOptions = phoneTool(tool).hasOptions
  if (where === 'chip') return hasOptions ? 'open-options' : 'none'
  if (availability.status !== 'ready') return 'none'
  return hasOptions ? 'pick-with-options' : 'pick'
}

/**
 * Runs a tool's fix for the "Fix it" dialog: `fixed` when it resolved true; `failed` when it resolved false, threw,
 * rejected, or there was nothing to run (the dialog then stays open with its retry message).
 */
export async function runToolFix(availability: ToolAvailability | undefined): Promise<'fixed' | 'failed'> {
  if (!availability || availability.status !== 'unavailable' || !availability.fix) return 'failed'
  try {
    return (await availability.fix.run()) ? 'fixed' : 'failed'
  } catch {
    return 'failed'
  }
}

/**
 * The "Fix it" dialog is only meaningful while its tool is still unavailable WITH a fix: once the tool became ready by
 * other means (or lost its fix), the dialog's layer must close too — an open layer would hide the chip and block page
 * turns with nothing on screen.
 */
export function fixDialogStillNeeded(availability: ToolAvailability | undefined): boolean {
  return availability?.status === 'unavailable' && availability.fix !== undefined
}

// ── A Mark text tool marks each finished selection once (spec 020-1 FR-003a) ────────────────────────────────────

/**
 * Decides, for the pending selection seen now, whether to mark it. `markedKey` is the selection last marked (its
 * identity, e.g. format + text); `pendingKey` the current one (null = no selection). A selection is marked once — a
 * re-render with the same pending selection never marks it twice — and the memory is dropped as soon as the selection
 * clears, so selecting the same words again marks them again.
 */
export function autoMarkStep(
  markedKey: string | null,
  pendingKey: string | null,
  markToolActive: boolean,
): { mark: boolean; markedKey: string | null } {
  if (pendingKey === null) return { mark: false, markedKey: null }
  if (!markToolActive || markedKey === pendingKey) return { mark: false, markedKey }
  return { mark: true, markedKey: pendingKey }
}
