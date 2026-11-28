import { isPlacedByHand, onSlots, pageOf } from './photoPages'
import type { Book, BookItem, BookPhotoSlot } from '../types'
import { DAY_SORT_SPAN, draftItem, heroIdFor, isBookPhotoId, keyBetween, type BookEntry } from './model'
import { sectionPlainText } from './text'

/**
 * "Add journal entries", the pure part: what to insert, update and delete to
 * put hand-picked journal entries into a book. Only book_items change; the
 * journal is never written.
 *
 * Placement is sort_key alone: an entry sits at dateSortKey(day), the start
 * of its day's span, so it comes before the custom pages of that day (an
 * import's photo pages sit later in the span through keyForDate). A custom
 * item that sits exactly on that key is moved just after it.
 */

/** A custom page that is only book photos: no title, no words (what an import makes). */
export function isPhotoOnlyPage(item: BookItem): boolean {
  return (
    item.kind === 'custom' &&
    item.custom_style === 'page' &&
    !item.custom_title?.trim() &&
    !sectionPlainText(item.custom_body).trim() &&
    item.photo_ids.length > 0 &&
    item.photo_ids.every((s) => isBookPhotoId(s.photo_id))
  )
}

/** Photo-only custom pages dated to a day, in book order. */
export function photoPagesOn(items: BookItem[], day: string): BookItem[] {
  return items.filter((i) => i.custom_date === day && isPhotoOnlyPage(i)).sort((a, b) => a.sort_key - b.sort_key)
}

export type NewEntryRow = ReturnType<typeof draftItem> & { added_by_hand: true; included: true }

export interface AddPlan {
  /** New rows, one per entry not yet in the book. */
  inserts: NewEntryRow[]
  /** Rows already in the book (skipped, or hidden outside its range): included and kept by hand. */
  updates: { id: string; patch: Partial<BookItem> }[]
  /** Custom items moved off an entry's exact key. */
  moves: { id: string; sort_key: number }[]
  /** Photo-only pages whose photos move into an entry, per entry id; deleted once that entry's row is saved. */
  emptied: Map<string, string[]>
}

/**
 * The entry's photos plus the moved ones (crops kept). The moved photos'
 * page placement (Import's photos per page) is dropped: an automatic entry
 * stays automatic, and an entry placed by hand gets them on a new photo page
 * after its own. A new book's import adds its photos to entries the same way.
 */
export function appendPhotoSlots(base: BookPhotoSlot[], extra: BookPhotoSlot[]): BookPhotoSlot[] {
  const have = new Set(base.map((s) => s.photo_id))
  const next = isPlacedByHand(base) ? Math.max(...onSlots(base).map(pageOf)) + 1 : null
  const moved = extra
    .filter((s) => !have.has(s.photo_id))
    .map(({ page: _page, full: _full, ...slot }) => (next === null ? slot : { ...slot, page: next }))
  return [...base, ...moved]
}

/**
 * The plan for adding `entries`. `moveDays` lists the days whose photo-only
 * custom pages should move into the entry's page.
 */
export function planAddEntries(book: Book, items: BookItem[], entries: BookEntry[], moveDays: Set<string>, userId: string | null): AddPlan {
  const byEntry = new Map(items.filter((i) => i.entry_id).map((i) => [i.entry_id!, i]))
  const plan: AddPlan = { inserts: [], updates: [], moves: [], emptied: new Map() }
  const keys = new Set(items.map((i) => i.sort_key))
  const gone = new Set<string>()

  for (const e of entries) {
    const pages = moveDays.has(e.entry_date) ? photoPagesOn(items, e.entry_date) : []
    const extra = pages.flatMap((p) => p.photo_ids)
    if (pages.length) {
      plan.emptied.set(e.id, pages.map((p) => p.id))
      for (const p of pages) gone.add(p.id)
    }
    const existing = byEntry.get(e.id)
    if (existing) {
      const patch: Partial<BookItem> = { included: true, added_by_hand: true, updated_by: userId }
      if (extra.length) {
        patch.photo_ids = appendPhotoSlots(existing.photo_ids, extra)
        patch.hero_photo_id = heroIdFor(patch.photo_ids)
      }
      plan.updates.push({ id: existing.id, patch })
      continue
    }
    const d = draftItem(e, book, userId)
    const photo_ids = appendPhotoSlots(d.photo_ids, extra)
    plan.inserts.push({ ...d, included: true, added_by_hand: true, photo_ids, hero_photo_id: heroIdFor(photo_ids) })
    keys.add(d.sort_key)
  }

  // A custom item on exactly an entry's key would tie with it: move it just after.
  for (const row of plan.inserts) {
    const lo = row.sort_key
    for (const it of items) {
      if (it.kind !== 'custom' || it.sort_key !== lo || gone.has(it.id)) continue
      const above = [...keys].filter((k) => k > lo).sort((a, b) => a - b)[0] ?? lo + DAY_SORT_SPAN
      const key = keyBetween(lo, Math.min(above, lo + DAY_SORT_SPAN))
      if (key === null) continue
      plan.moves.push({ id: it.id, sort_key: key })
      keys.add(key)
    }
  }
  return plan
}

