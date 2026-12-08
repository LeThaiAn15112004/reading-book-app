import { describe, expect, it } from 'vitest'
import {
  autoMarkStep,
  fixDialogStillNeeded,
  isDrawTool,
  isEditTool,
  longPressAction,
  rowTapAction,
  runToolFix,
  isMarkTool,
  isModeTool,
  PHONE_TOOL_GROUPS,
  PHONE_TOOLS,
  phoneTool,
  toolsForFormat,
  toolsForFormatIn,
  type PhoneSurfaceFormat,
  type PhoneToolDef,
  type ToolAvailability,
} from '../../src/app-models/phone-reader-tools.js'

const FORMATS: readonly PhoneSurfaceFormat[] = ['epub', 'pdf', 'txt', 'md']
/** The catalogue with every tool shipped — what the panel shows once 020-2 … 020-9 have all landed. */
const ALL_SHIPPED: readonly PhoneToolDef[] = PHONE_TOOLS.map((tool) => ({ ...tool, shippedOnPhone: true }))
const ids = (groups: ReturnType<typeof toolsForFormat>) => groups.map((g) => ({ group: g.group, tools: g.tools.map((t) => t.def.id) }))

describe('phone tool catalogue (spec 020-1)', () => {
  it('never contains the tools left out for good, nor the normal mode or the Appearance sheet (FR-022)', () => {
    const catalogue = PHONE_TOOLS.map((t) => t.id as string)
    for (const id of ['hand', 'fileAttachment', 'snapshot', 'select', 'settings']) expect(catalogue).not.toContain(id)
  })

  it('has unique ids and only known groups', () => {
    const catalogue = PHONE_TOOLS.map((t) => t.id)
    expect(new Set(catalogue).size).toBe(catalogue.length)
    for (const tool of PHONE_TOOLS) expect(PHONE_TOOL_GROUPS).toContain(tool.group)
  })

  it('ships Edit (spec 020-9), Search and Word count (spec 020-5), Read Aloud (spec 020-6), the six Mark text tools (spec 020-2), Freehand, Shapes and the Eraser (spec 020-3)', () => {
    expect(PHONE_TOOLS.filter((t) => t.shippedOnPhone).map((t) => t.id)).toEqual([
      'edit',
      'search',
      'speech',
      'translate',
      'highlight',
      'underline',
      'squiggly',
      'strikethrough',
      'replace',
      'insert',
      'pen',
      'shape',
      'eraser',
      'typewriter',
      'wordCount',
    ])
  })

  it('makes Search and Word count actions on every format, without options (spec 020-5)', () => {
    for (const id of ['search', 'wordCount'] as const) {
      expect(phoneTool(id)).toMatchObject({ kind: 'action', hasOptions: false, shippedOnPhone: true, formats: ['epub', 'pdf', 'txt', 'md'] })
    }
  })

  it('gives options to the six Mark text tools (their colour, FR-003d), Freehand, Shapes, the Eraser (spec 020-3) and the Typewriter (020-4) and no other tool', () => {
    for (const tool of PHONE_TOOLS) expect(tool.hasOptions).toBe(tool.kind === 'mark' || ['pen', 'shape', 'eraser', 'typewriter'].includes(tool.id))
    expect(PHONE_TOOLS.filter((t) => t.kind === 'mark').map((t) => t.id)).toEqual([
      'highlight',
      'underline',
      'squiggly',
      'strikethrough',
      'replace',
      'insert',
    ])
  })
})

describe('toolsForFormat', () => {
  it('lists Search, the Mark text group and Word count in every format, Read Aloud in every text format (spec 020-6) and on PDF the shipped Draw tools (spec 020-3 / 020-4), with today’s flags', () => {
    const mark = { group: 'mark', tools: ['highlight', 'underline', 'squiggly', 'strikethrough', 'replace', 'insert'] }
    for (const format of FORMATS) {
      const navigateTools = format === 'txt' ? ['edit', 'search', 'speech', 'translate'] : ['search', 'speech', 'translate']
      const navigate = [{ group: 'navigate', tools: navigateTools }]
      const draw = format === 'pdf' ? [{ group: 'draw', tools: ['pen', 'shape', 'eraser', 'typewriter'] }] : []
      expect(ids(toolsForFormat(format))).toEqual([...navigate, mark, ...draw, { group: 'tools', tools: ['wordCount'] }])
      for (const group of toolsForFormat(format)) {
        for (const tool of group.tools) expect(tool.def.hasOptions).toBe(!['search', 'speech', 'translate', 'edit', 'wordCount'].includes(tool.def.id))
      }
    }
  })

  it('offers Read Aloud in every text format, as an action without options that never becomes the active tool (FR-019a, FR-019e)', () => {
    expect(phoneTool('speech').formats).toEqual(['epub', 'pdf', 'txt', 'md'])
    for (const format of ['epub', 'pdf', 'txt', 'md'] as const) {
      expect(toolsForFormat(format).flatMap((g) => g.tools.map((t) => t.def.id))).toContain('speech')
    }
    expect(phoneTool('speech').kind).toBe('action')
    expect(phoneTool('speech').hasOptions).toBe(false)
    expect(isMarkTool('speech')).toBe(false)
    expect(isDrawTool('speech')).toBe(false)
  })

  it('never lists a PDF-only tool for EPUB, TXT or Markdown (scenario 2)', () => {
    for (const format of ['epub', 'txt', 'md'] as const) {
      const listed = toolsForFormatIn(ALL_SHIPPED, format).flatMap((g) => g.tools.map((t) => t.def.id))
      for (const id of ['pen', 'shape', 'eraser', 'typewriter']) expect(listed).not.toContain(id)
      expect(toolsForFormatIn(ALL_SHIPPED, format).some((g) => g.group === 'draw')).toBe(false)
    }
  })

  it('lists a tool only when it is shipped and its format matches; an empty group is left out', () => {
    const onlyPen = PHONE_TOOLS.map((t) => ({ ...t, shippedOnPhone: t.id === 'pen' }))
    expect(ids(toolsForFormatIn(onlyPen, 'pdf'))).toEqual([{ group: 'draw', tools: ['pen'] }])
    expect(toolsForFormatIn(onlyPen, 'epub')).toEqual([])
  })

  it('keeps catalogue order (the computer’s toolbar order) for groups and tools', () => {
    expect(ids(toolsForFormatIn(ALL_SHIPPED, 'pdf'))).toEqual([
      { group: 'navigate', tools: ['search', 'speech', 'translate'] },
      { group: 'mark', tools: ['highlight', 'underline', 'squiggly', 'strikethrough', 'replace', 'insert'] },
      { group: 'draw', tools: ['pen', 'shape', 'eraser', 'typewriter'] },
      { group: 'tools', tools: ['wordCount'] },
    ])
    expect(ids(toolsForFormatIn(ALL_SHIPPED, 'epub'))[0]).toEqual({ group: 'navigate', tools: ['search', 'speech', 'translate'] })
    expect(ids(toolsForFormatIn(ALL_SHIPPED, 'txt'))[0]).toEqual({ group: 'navigate', tools: ['edit', 'search', 'speech', 'translate'] })
  })

  it('keeps an unavailable tool listed, with its availability; absent availability means ready (FR-002)', () => {
    const unavailable: ToolAvailability = {
      status: 'unavailable',
      reasonKey: 'reader.phone.tools.title',
      fix: { labelKey: 'reader.phone.tools.open', run: async () => true },
    }
    const groups = toolsForFormat('epub', { underline: unavailable })
    const tools = groups.find((g) => g.group === 'mark')!.tools
    expect(tools.map((t) => t.def.id)).toEqual(['highlight', 'underline', 'squiggly', 'strikethrough', 'replace', 'insert'])
    expect(tools[0]!.availability).toEqual({ status: 'ready' })
    expect(tools[1]!.availability).toBe(unavailable)
  })
})

describe('Edit as an active tool (spec 020-9 R6)', () => {
  it('is kind edit, shipped, TXT only, in Navigate, without options', () => {
    const edit = phoneTool('edit')
    expect(edit).toEqual({ id: 'edit', group: 'navigate', formats: ['txt'], shippedOnPhone: true, kind: 'edit', hasOptions: false })
    expect(isEditTool('edit')).toBe(true)
    for (const id of ['translate', 'highlight', 'pen', 'speech', 'wordCount'] as const) expect(isEditTool(id)).toBe(false)
    expect(isEditTool(null)).toBe(false)
    expect(isMarkTool('edit')).toBe(false)
    expect(isDrawTool('edit')).toBe(false)
    expect(isModeTool('edit')).toBe(false)
  })

  it('is listed for a TXT book and never for EPUB, PDF or Markdown', () => {
    expect(toolsForFormat('txt').flatMap((g) => g.tools.map((t) => t.def.id))).toContain('edit')
    for (const format of ['epub', 'pdf', 'md'] as const) {
      expect(toolsForFormat(format).flatMap((g) => g.tools.map((t) => t.def.id))).not.toContain('edit')
    }
  })

  it('a tap on its row picks it (it becomes the active tool); a long-press anywhere opens no options', () => {
    expect(rowTapAction({ status: 'ready' })).toBe('pick')
    expect(longPressAction('row', 'edit')).toBe('pick')
    expect(longPressAction('chip', 'edit')).toBe('none')
  })
})

describe('tool kinds', () => {
  it('tells Mark text and Draw tools apart; null is neither', () => {
    expect(isMarkTool('highlight')).toBe(true)
    expect(isMarkTool('pen')).toBe(false)
    expect(isDrawTool('pen')).toBe(true)
    expect(isDrawTool('typewriter')).toBe(true)
    expect(isDrawTool('highlight')).toBe(false)
    expect(isMarkTool(null)).toBe(false)
    expect(isDrawTool(null)).toBe(false)
    expect(phoneTool('wordCount').kind).toBe('action')
  })
})

describe('Tools UI decisions (FR-002 / FR-003c)', () => {
  const ready: ToolAvailability = { status: 'ready' }
  const noFix: ToolAvailability = { status: 'unavailable', reasonKey: 'reader.phone.tools.title' }
  const withFix = (run: () => Promise<boolean>): ToolAvailability => ({
    status: 'unavailable',
    reasonKey: 'reader.phone.tools.title',
    fix: { labelKey: 'reader.phone.tools.open', run },
  })

  it('a tap on a row picks a ready tool, asks to fix a fixable one, and does nothing otherwise (U5 / U6)', () => {
    expect(rowTapAction(ready)).toBe('pick')
    expect(rowTapAction(withFix(async () => true))).toBe('fix')
    expect(rowTapAction(noFix)).toBe('none')
  })

  it('a long-press on a row picks the tool and opens its options when it has some (U8)', () => {
    expect(longPressAction('row', 'highlight')).toBe('pick-with-options')
    expect(longPressAction('row', 'wordCount')).toBe('pick')
    expect(longPressAction('row', 'highlight', noFix)).toBe('none')
    expect(longPressAction('row', 'highlight', withFix(async () => true))).toBe('none')
  })

  it('a long-press on the chip opens the options only when the tool has some (U8)', () => {
    expect(longPressAction('chip', 'underline')).toBe('open-options')
    expect(longPressAction('chip', 'pen')).toBe('open-options')
    expect(longPressAction('chip', 'typewriter')).toBe('open-options')
    expect(longPressAction('chip', 'wordCount')).toBe('none')
  })

  it('runToolFix: fixed only when the fix resolves true; false, a throw, a rejection or no fix are failures (U7)', async () => {
    await expect(runToolFix(withFix(async () => true))).resolves.toBe('fixed')
    await expect(runToolFix(withFix(async () => false))).resolves.toBe('failed')
    await expect(
      runToolFix(
        withFix(() => {
          throw new Error('boom')
        }),
      ),
    ).resolves.toBe('failed')
    await expect(runToolFix(withFix(() => Promise.reject(new Error('offline'))))).resolves.toBe('failed')
    await expect(runToolFix(noFix)).resolves.toBe('failed')
    await expect(runToolFix(ready)).resolves.toBe('failed')
    await expect(runToolFix(undefined)).resolves.toBe('failed')
  })

  it('the "Fix it" dialog is needed only while its tool is unavailable with a fix (stuck-layer fix)', () => {
    expect(fixDialogStillNeeded(withFix(async () => true))).toBe(true)
    expect(fixDialogStillNeeded(ready)).toBe(false)
    expect(fixDialogStillNeeded(noFix)).toBe(false)
    expect(fixDialogStillNeeded(undefined)).toBe(false)
  })
})

describe('autoMarkStep — each selection marked once (FR-003a, U14)', () => {
  it('marks a new selection while a Mark text tool is active', () => {
    expect(autoMarkStep(null, 'pdf|word', true)).toEqual({ mark: true, markedKey: 'pdf|word' })
  })

  it('never marks the same pending selection twice (a re-render)', () => {
    const first = autoMarkStep(null, 'pdf|word', true)
    expect(autoMarkStep(first.markedKey, 'pdf|word', true)).toEqual({ mark: false, markedKey: 'pdf|word' })
  })

  it('marks the same words again once the selection has cleared in between (H4)', () => {
    const first = autoMarkStep(null, 'pdf|word', true)
    const cleared = autoMarkStep(first.markedKey, null, true)
    expect(cleared).toEqual({ mark: false, markedKey: null })
    expect(autoMarkStep(cleared.markedKey, 'pdf|word', true).mark).toBe(true)
  })

  it('marks nothing without a Mark text tool, and a different selection is marked', () => {
    expect(autoMarkStep(null, 'pdf|word', false)).toEqual({ mark: false, markedKey: null })
    expect(autoMarkStep('pdf|word', 'pdf|other', true)).toEqual({ mark: true, markedKey: 'pdf|other' })
  })
})

describe('Translate as a mode tool (spec 020-7 FR-018d)', () => {
  it('is a shipped `mode` tool in every text format, without options', () => {
    const translate = phoneTool('translate')
    expect(translate.kind).toBe('mode')
    expect(translate.shippedOnPhone).toBe(true)
    expect(translate.formats).toEqual(['epub', 'pdf', 'txt', 'md'])
    expect(translate.hasOptions).toBe(false)
  })

  it('is a mode tool, never a Mark text or a Draw tool', () => {
    expect(isModeTool('translate')).toBe(true)
    expect(isMarkTool('translate')).toBe(false)
    expect(isDrawTool('translate')).toBe(false)
    expect(isModeTool('highlight')).toBe(false)
    expect(isModeTool('speech')).toBe(false)
    expect(isModeTool(null)).toBe(false)
  })

  it('a long-press on its row is a plain pick; on the chip it does nothing', () => {
    expect(longPressAction('row', 'translate')).toBe('pick')
    expect(longPressAction('chip', 'translate')).toBe('none')
  })
})
