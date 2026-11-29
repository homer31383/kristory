import type { BookPhotoSlot } from '../types'
import { segOf, sortBySeg } from './breaks'
import type { BookPage } from './paginate'
import { isPlacedByHand, leftOutGroups, materialize, movePhoto, normalize, onSlots, pageOf } from './photoPages'

/**
 * "Remove from this page" in the edit panel, the pure part: where the
 * selected photo goes and the item's new photo_ids. Only book_items changes;
 * the journal is never written and the book never deletes a photo.
 *
 * - Keep with this entry (`off`): the photo stays on the item, marked `off`,
 *   and does not print. Its `page` and `seg` keep where it was (see
 *   normalize() in photoPages.ts), so Put back returns it there.
 * - Next page: the start of this item's next page in the same part (044),
 *   or a new photo page after this one.
 * - Out of the book (`out`): off the item. A book photo is back in the
 *   book's photo tray, a journal photo with its day's photos; Add photos
 *   lists it again. ("Leave out of the book" is the same: the book never
 *   deletes a photo.)
 *
 * Every change works on the photo's own part, placed by hand from where its
 * photos print now (materialize()), so the other photos stay where they are
 * and a page's automatic layout is chosen again for the photos left on it.
 * A photo page (a custom page with no title or words) left with no photo is
 * `emptied`: the caller deletes it after the change, as for a move.
 */

export type RemoveDest = 'off' | 'next' | 'out'

export type RemoveResult =
  | { ok: true; slots: BookPhotoSlot[]; emptied: boolean }
  | { ok: false; reason: string }

/** The photo's part, placed by hand, and how to put changed slots back among the item's others. */
function inPart(slots: BookPhotoSlot[], pages: BookPage[], seg: number) {
  const mine = slots.filter((s) => segOf(s) === seg)
  const others = slots.filter((s) => segOf(s) !== seg)
  const partPages = pages.filter((p) => (p.seg ?? 0) === seg)
  const placed = materialize(mine, partPages)
  // Pages left out of the book (050) are passed over.
  return { placed, skip: leftOutGroups(placed, partPages), put: (next: BookPhotoSlot[]) => sortBySeg([...others, ...next]) }
}

const same = (a: BookPhotoSlot[], b: BookPhotoSlot[]) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The item's photo_ids with `photoId` taken off its page and sent to `dest`.
 * `pages` are the item's pages in order (itemPages()), `seg` the photo's
 * part, `photoPage` whether the item is a photo page (isPhotoPage()),
 * `partWords` the words of that part (with none, an empty first page is
 * not printed).
 */
export function removeFromPage(
  slots: BookPhotoSlot[],
  pages: BookPage[],
  photoId: string,
  dest: RemoveDest,
  { seg = 0, photoPage = false, partWords = 1 }: { seg?: number; photoPage?: boolean; partWords?: number } = {},
): RemoveResult {
  const slot = slots.find((s) => s.photo_id === photoId)
  if (!slot || slot.off) return { ok: false, reason: 'This photo is not on a page.' }
  if (!pages.some((p) => p.photoIds.includes(photoId))) return { ok: false, reason: 'This photo is not on a page (the entry is skipped).' }
  const { placed, skip, put } = inPart(slots, pages, seg)
  const lastOne = onSlots(slots).length === 1
  if (dest === 'off') {
    if (photoPage && lastOne) return { ok: false, reason: "It is this photo page's only photo, and a photo page with no photo is deleted." }
    return { ok: true, slots: put(normalize(placed.map((s) => (s.photo_id === photoId ? { ...s, off: true } : s)))), emptied: false }
  }
  if (dest === 'out') {
    return { ok: true, slots: put(normalize(placed.filter((s) => s.photo_id !== photoId))), emptied: photoPage && lastOne }
  }
  // Alone on the last page with photos (or on a first page that does not print without them): nothing would change.
  const k = placed.find((s) => s.photo_id === photoId)?.page ?? 0
  const printed = onSlots(placed).filter((s) => !skip.has(pageOf(s)))
  const alone = printed.filter((s) => (s.page ?? 0) === k).length === 1 && !printed.some((s) => (s.page ?? 0) > k)
  const moved = movePhoto(placed, photoId, 1, true, skip)
  if (!moved || (alone && (k > 0 || partWords === 0)) || same(moved, normalize(placed))) {
    return { ok: false, reason: 'It is already alone on the last page of this entry.' }
  }
  return { ok: true, slots: put(moved), emptied: false }
}

/** The photo kept off the page back where it was (its page, or that page made again). */
export function putBack(slots: BookPhotoSlot[], photoId: string): BookPhotoSlot[] {
  const slot = slots.find((s) => s.photo_id === photoId)
  if (!slot?.off) return slots
  const seg = segOf(slot)
  const back = slots.map((s) => {
    if (s.photo_id !== photoId) return s
    const rest = { ...s }
    delete rest.off
    return rest
  })
  const mine = back.filter((s) => segOf(s) === seg)
  // An automatic part stays automatic: the photo takes its old place in the order.
  if (!isPlacedByHand(mine)) return back
  return sortBySeg([...back.filter((s) => segOf(s) !== seg), ...normalize(mine)])
}

/** The photo to select after `photoId` leaves its page: the next one on that page, else the one before, else the item's first. */
export function nextSelection(after: BookPhotoSlot[], pages: BookPage[], photoId: string): string | null {
  const page = pages.find((p) => p.photoIds.includes(photoId))
  const printed = new Set(onSlots(after).map((s) => s.photo_id))
  if (page) {
    const k = page.photoIds.indexOf(photoId)
    const near = [...page.photoIds.slice(k + 1), ...page.photoIds.slice(0, k).reverse()].find((id) => printed.has(id))
    if (near) return near
  }
  return onSlots(after).find((s) => s.photo_id !== photoId)?.photo_id ?? null
}
