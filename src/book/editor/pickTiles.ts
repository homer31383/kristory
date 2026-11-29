import { useMemo } from 'react'
import type { Book, BookItem } from '../../types'
import type { LayoutId } from '../catalog'
import { withItem, type ItemView } from '../model'
import { paginate, type BookPage } from '../paginate'
import type { useTextFitter } from '../fit'
import { DEFAULT_CHOICE, stagePick, type PickFields, type PickTarget } from '../layoutChoice'
import { applySizes } from '../sizes'

/**
 * Thumbnails for layout picks (the Fewer and More slots rows, and the All
 * templates gallery): the target page with each layout and the default
 * choice, laid out with the item alone, so they are quick. Each thumbnail
 * takes the page's side and number as it prints now (`page`), so the
 * binding margin and the page number match. `force` lists layouts this
 * page cannot take: they are drawn on the page as it is, for a look only.
 * Worked out only when `layouts` or the page's data change.
 */
export function usePickTiles({
  layouts,
  force = [],
  fields,
  pages,
  page,
  target,
  ids,
  view,
  book,
  fit,
}: {
  layouts: LayoutId[]
  force?: LayoutId[]
  fields: PickFields
  pages: BookPage[]
  page: BookPage | undefined
  target: PickTarget
  ids: string[]
  view: ItemView
  book: Book
  fit: ReturnType<typeof useTextFitter>
}): Map<LayoutId, BookPage | null> {
  // The arrays are new on every render of the panel, their contents are not: key on the contents.
  const key = `${layouts.join(',')}|${force.join(',')}`
  const idsKey = ids.join(',')
  const { photo_ids, hero_photo_id, layout_override, page_layouts, photo_sizes } = fields
  const { seg, page: at } = target
  return useMemo(() => {
    const [want, forced] = key.split('|').map((s) => s.split(',').filter(Boolean) as LayoutId[])
    const f: PickFields = { photo_ids, hero_photo_id, layout_override, page_layouts, photo_sizes }
    const t: PickTarget = { seg, page: at }
    const list = idsKey ? idsKey.split(',') : []
    const out = new Map<LayoutId, BookPage | null>()
    const placed = (p: BookPage): BookPage => (page ? { ...p, side: page.side, number: page.number } : p)
    for (const layout of want) {
      const staged = stagePick(f, pages, t, list, layout, DEFAULT_CHOICE)
      // The item as the panel shows it: view.item leaves out crops and photo sizes, the fields bring them back.
      const item: BookItem = { ...view.item, ...staged, included: true }
      const own = paginate(book, [withItem(view, item)], null, fit).pages
      const found = list.length > 0 ? own.find((p) => p.photoIds.includes(list[0])) : undefined
      // A later page's pick is counted against the new pages only on Apply; the thumbnail shows it in place.
      out.set(layout, found ? placed(found.layout === layout ? found : applySizes({ ...found, layout, sizes: null, emptySlots: null }, item.photo_sizes, fit?.room)) : null)
    }
    for (const layout of forced) out.set(layout, page ? applySizes({ ...page, layout, sizes: null, emptySlots: null }, photo_sizes, fit?.room) : null)
    return out
  }, [key, photo_ids, hero_photo_id, layout_override, page_layouts, photo_sizes, pages, page, seg, at, idsKey, view, book, fit])
}
