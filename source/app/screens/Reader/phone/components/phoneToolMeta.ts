import type { MessageKey, PhoneToolGroup, PhoneToolId } from '@core'
import type { MobileReaderIconName } from './MobileReaderIcons'

/**
 * Labels and icons of the phone tools (spec 020-1). Names reuse the computer toolbar's keys (`reader.chrome.tools.*`,
 * `reader.chrome.groups.*`) so a tool is called the same on both hosts.
 */
export const TOOL_LABEL: Record<PhoneToolId, MessageKey> = {
  edit: 'reader.chrome.tools.edit',
  search: 'reader.chrome.tools.search',
  // Spec 020-6: the phone names the action itself ("Read aloud"); the computer's toolbar button is "Audio".
  speech: 'reader.phone.readAloud.start',
  translate: 'reader.chrome.tools.translate',
  highlight: 'reader.chrome.tools.highlight',
  underline: 'reader.chrome.tools.underline',
  squiggly: 'reader.chrome.tools.squiggly',
  strikethrough: 'reader.chrome.tools.strikethrough',
  replace: 'reader.chrome.tools.replace',
  insert: 'reader.chrome.tools.insert',
  pen: 'reader.chrome.tools.pen',
  shape: 'reader.chrome.tools.shape',
  eraser: 'reader.chrome.tools.eraser',
  typewriter: 'reader.chrome.tools.typewriter',
  wordCount: 'reader.chrome.tools.wordCount',
}

export const GROUP_LABEL: Record<PhoneToolGroup, MessageKey> = {
  navigate: 'reader.chrome.groups.navigate',
  mark: 'reader.chrome.groups.annotation',
  draw: 'reader.chrome.groups.freehand',
  tools: 'reader.chrome.groups.tools',
}

/** Tools without an icon of their own yet use the wrench; each sub-feature adds its tool's icon when it ships. */
export function toolIcon(id: PhoneToolId): MobileReaderIconName {
  switch (id) {
    // Spec 020-9: Edit (TXT) — the pencil.
    case 'edit':
      return 'edit'
    case 'highlight':
      return 'highlight'
    case 'underline':
      return 'underline'
    case 'strikethrough':
      return 'strike'
    case 'squiggly':
      return 'squiggly'
    case 'replace':
      return 'replace'
    case 'insert':
      return 'insert'
    case 'pen':
      return 'pen'
    case 'eraser':
      return 'eraser'
    case 'shape':
      return 'shape'
    case 'typewriter':
      return 'typewriter'
    case 'speech':
      return 'speech'
    case 'translate':
      return 'translate'
    case 'search':
      return 'search'
    case 'wordCount':
      return 'wordCount'
    default:
      return 'tools'
  }
}
