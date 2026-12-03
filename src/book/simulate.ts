import type { Book, BookItem } from '../types'
import { buildItemView, customEntry, type BookEntry, type BookMilestone, type BookPhoto, type ItemView } from './model'
import { paginate, type FitFn, type Pagination } from './paginate'

/**
 * The book laid out from a list of items, existing or not yet written (a
 * new photo page), the same way useBookPagination does it: a custom item
 * reads a stand-in entry, an entry item its journal entry; views in
 * sort_key order. Used by "Place new photos on their days" to preview the
 * book before anything is written, and by its tests.
 */
export interface SimulateParts {
  book: Book
  entryById: Map<string, BookEntry>
  photoById: Map<string, BookPhoto>
  milestoneByEntry: Map<string, BookMilestone>
  bookTrip: Parameters<typeof paginate>[2]
  fit: FitFn | null
}

export function viewsFor(parts: SimulateParts, items: BookItem[]): ItemView[] {
  const views: ItemView[] = []
  for (const item of items) {
    const entry = item.kind === 'custom' ? customEntry(item) : item.entry_id ? parts.entryById.get(item.entry_id) : undefined
    if (entry) views.push(buildItemView(item, entry, parts.book, parts.photoById, parts.milestoneByEntry))
  }
  views.sort((a, b) => a.item.sort_key - b.item.sort_key || a.entry.entry_date.localeCompare(b.entry.entry_date))
  return views
}

export function paginateItems(parts: SimulateParts, items: BookItem[]): Pagination {
  return paginate(parts.book, viewsFor(parts, items), parts.bookTrip, parts.fit)
}
