import { describe, expect, it } from 'vitest'
import {
  isDrawTool,
  isMarkTool,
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
    for (const id of ['hand', 'fileAttachment', 'select', 'settings']) expect(catalogue).not.toContain(id)
  })

  it('has unique ids and only known groups', () => {
    const catalogue = PHONE_TOOLS.map((t) => t.id)
    expect(new Set(catalogue).size).toBe(catalogue.length)
    for (const tool of PHONE_TOOLS) expect(PHONE_TOOL_GROUPS).toContain(tool.group)
  })

  it('ships only Highlight, Underline and Strikethrough today', () => {
    expect(PHONE_TOOLS.filter((t) => t.shippedOnPhone).map((t) => t.id)).toEqual(['highlight', 'underline', 'strikethrough'])
  })

  it('gives the six Mark text tools options (their colour, FR-003d) and no other tool', () => {
    for (const tool of PHONE_TOOLS) expect(tool.hasOptions).toBe(tool.kind === 'mark')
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
  it('lists exactly the Mark text group in every format with today’s flags', () => {
    for (const format of FORMATS) {
      expect(ids(toolsForFormat(format))).toEqual([{ group: 'mark', tools: ['highlight', 'underline', 'strikethrough'] }])
      for (const tool of toolsForFormat(format)[0]!.tools) expect(tool.def.hasOptions).toBe(true)
    }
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
      { group: 'navigate', tools: ['search', 'translate'] },
      { group: 'mark', tools: ['highlight', 'underline', 'squiggly', 'strikethrough', 'replace', 'insert'] },
      { group: 'draw', tools: ['pen', 'shape', 'eraser', 'typewriter'] },
      { group: 'tools', tools: ['snapshot', 'wordCount'] },
    ])
    expect(ids(toolsForFormatIn(ALL_SHIPPED, 'epub'))[0]).toEqual({ group: 'navigate', tools: ['search', 'speech', 'translate'] })
    expect(ids(toolsForFormatIn(ALL_SHIPPED, 'txt'))[0]).toEqual({ group: 'navigate', tools: ['edit', 'search', 'translate'] })
  })

  it('keeps an unavailable tool listed, with its availability; absent availability means ready (FR-002)', () => {
    const unavailable: ToolAvailability = {
      status: 'unavailable',
      reasonKey: 'reader.phone.tools.title',
      fix: { labelKey: 'reader.phone.tools.open', run: async () => true },
    }
    const groups = toolsForFormat('epub', { underline: unavailable })
    const tools = groups[0]!.tools
    expect(tools.map((t) => t.def.id)).toEqual(['highlight', 'underline', 'strikethrough'])
    expect(tools[0]!.availability).toEqual({ status: 'ready' })
    expect(tools[1]!.availability).toBe(unavailable)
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
