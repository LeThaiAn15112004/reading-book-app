import { describe, expect, it } from 'vitest'
import { parseOpf } from '../../src/epub/opf.js'
import { epubReadingOrder } from '../../src/epub/reading-order.js'

/** FR-006d: the reading order is the linear spine, without the navigation document and the NCX. */
const OPF = `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>T</dc:title></metadata>
  <manifest>
    <item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c1" href="text/c1.xhtml" media-type="application/xhtml+xml"/>
    <item id="notes" href="notes.xhtml" media-type="application/xhtml+xml"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="img" href="cover.jpg" media-type="image/jpeg"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="title"/>
    <itemref idref="nav"/>
    <itemref idref="c1"/>
    <itemref idref="notes" linear="no"/>
    <itemref idref="ncx"/>
    <itemref idref="img"/>
  </spine>
</package>`

describe('epubReadingOrder', () => {
  it('keeps the linear spine documents, with their spine index, without nav, NCX and linear="no"', () => {
    const order = epubReadingOrder(parseOpf(OPF, 'OEBPS/content.opf'))
    expect(order).toEqual([
      { spineIndex: 0, path: 'OEBPS/title.xhtml' },
      { spineIndex: 2, path: 'OEBPS/text/c1.xhtml' },
    ])
  })
})
