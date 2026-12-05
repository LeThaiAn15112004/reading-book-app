/**
 * The EPUB documents whose text is indexed and counted (spec 020-5, FR-006d, research R5): the spine in order,
 * without items marked `linear="no"`, the navigation document (`properties="nav"`, also when it is in the spine), the
 * NCX and anything that is not an (X)HTML document. A linear title page stays. Both hosts read EPUB text only through
 * this list.
 *
 * `spineIndex` is the item's index in the FULL spine: it is the `chapterIndex` of the text's locations, the same index
 * the reader uses (`spine:n`).
 */
import type { OpfPackage } from './opf.js'

export interface EpubReadingOrderItem {
  spineIndex: number
  /** ZIP path of the content document. */
  path: string
}

const HTML_MEDIA_TYPES = new Set(['application/xhtml+xml', 'text/html'])

export function epubReadingOrder(pkg: OpfPackage): EpubReadingOrderItem[] {
  const byId = new Map(pkg.manifest.map((item) => [item.id, item]))
  const order: EpubReadingOrderItem[] = []
  pkg.spine.forEach((itemref, spineIndex) => {
    if (!itemref.linear || !itemref.path) return
    const item = byId.get(itemref.idref)
    if (!item || !HTML_MEDIA_TYPES.has(item.mediaType) || item.properties.includes('nav')) return
    if (item.path === pkg.navPath || item.path === pkg.ncxPath) return
    order.push({ spineIndex, path: itemref.path })
  })
  return order
}
