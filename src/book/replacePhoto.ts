import type { BookCombine, BookItem, BookPageColor, BookPageSize, BookPhotoSize, BookPhotoSlot, BookReplacedPhoto } from '../types'
import { heroIdFor } from './model'
import type { BookPage, Pagination } from './paginate'
import type { PageLayoutState } from './pageLayouts'
import { lockPatch, lockState, slotsInPageOrder } from './lock'

/**
 * "Replace photo" and "Swap with another photo on this page" in the edit
 * panel, the pure part. Both work on one placement of the book layer
 * (book_items); the journal is never written and no photo is deleted.
 *
 * Replace: the slot keeps everything about where it prints (page, part,
 * full page, bleed mark, Keep my order, a left-out page) and takes the new
 * photo with that photo's own values: no crop (the default, or its faces),
 * no caption, no time set by hand, Show time following the book. The old
 * photo and its own crop, caption and times are kept on the slot as
 * `replaced`, so the Left out area lists it with Put back; it is in no slot,
 * so a book photo is back in the photo tray. Photo sizes and page colors
 * keyed by the page's photos follow the new id, so the page keeps them.
 *
 * Swap: two photos printed on the same page exchange places; each keeps its
 * own crop, caption and times, the bleed marks stay with the places. On an
 * arranged page (053) the printed order is stored first and kept (Keep my
 * order), so the two photos change places on the page as printed.
 */

export type ReplaceFields = Pick<BookItem, 'photo_ids' | 'photo_sizes' | 'page_colors' | 'page_sizes'>

export type ReplaceResult = { ok: true; patch: Partial<BookItem> } | { ok: false; reason: string }

/** A photo's own values on its slot, for `replaced`. */
function ownValues(s: BookPhotoSlot): BookReplacedPhoto {
  const out: BookReplacedPhoto = { photo_id: s.photo_id }
  if (s.focal_x != null) out.focal_x = s.focal_x
  if (s.focal_y != null) out.focal_y = s.focal_y
  if (s.zoom != null) out.zoom = s.zoom
  if (s.caption) out.caption = s.caption
  if (typeof s.show_time === 'boolean') out.show_time = s.show_time
  if (s.time) out.time = s.time
  // Rotate and Straighten belong to the photo: a replacement starts unturned, Put back restores them.
  if (s.rotate) out.rotate = s.rotate
  if (s.straighten) out.straighten = s.straighten
  return out
}

/** Where the slot prints, without the photo's own values. */
function placeOnly(s: BookPhotoSlot, photoId: string): BookPhotoSlot {
  const out: BookPhotoSlot = { photo_id: photoId }
  if (s.page != null) out.page = s.page
  if (s.full) out.full = true
  if (s.seg) out.seg = s.seg
  if (s.bleed) out.bleed = true
  if (s.off) out.off = true
  if (s.out) out.out = true
  if (s.keep_order) out.keep_order = true
  return out
}

const renameIn = (ids: string[] | undefined, from: string, to: string) => (ids ? ids.map((id) => (id === from ? to : id)) : ids)
const exchangeIn = (ids: string[] | undefined, a: string, b: string) => (ids ? ids.map((id) => (id === a ? b : id === b ? a : id)) : ids)

function sizesWith(list: BookPhotoSize[] | null | undefined, fn: (ids: string[]) => string[]): BookPhotoSize[] {
  return (list ?? []).map((r) => ({ ...r, photos: fn(r.photos) }))
}
function colorsWith(list: BookPageColor[] | null | undefined, fn: (ids: string[]) => string[]): BookPageColor[] {
  return (list ?? []).map((r) => (r.photos ? { ...r, photos: fn(r.photos) } : r))
}
function textSizesWith(list: BookPageSize[] | null | undefined, fn: (ids: string[]) => string[]): BookPageSize[] {
  return (list ?? []).map((r) => (r.photos ? { ...r, photos: fn(r.photos) } : r))
}

/**
 * The item's fields with `oldId` replaced by `newId` in its slot. Refused
 * when the old photo does not print on a page here, or the new photo is
 * already one of this item's photos (Swap, or Put back under Photos, does that).
 */
export function replaceInItem(f: ReplaceFields, oldId: string, newId: string): ReplaceResult {
  if (oldId === newId) return { ok: false, reason: 'That is the photo already in this spot.' }
  const slot = f.photo_ids.find((s) => s.photo_id === oldId)
  if (!slot || slot.off) return { ok: false, reason: 'This photo is not on a page.' }
  const there = f.photo_ids.find((s) => s.photo_id === newId)
  if (there) return { ok: false, reason: there.off ? 'Kept off the page in this entry: use Put back under Photos.' : 'Already in this entry: use Swap to change places.' }
  const next = f.photo_ids.map((s) => (s.photo_id === oldId ? { ...placeOnly(s, newId), replaced: ownValues(s) } : s))
  const rename = (ids: string[]) => renameIn(ids, oldId, newId)!
  const patch: Partial<BookItem> = { photo_ids: next, hero_photo_id: heroIdFor(next) }
  if ((f.photo_sizes ?? []).some((r) => r.photos.includes(oldId))) patch.photo_sizes = sizesWith(f.photo_sizes, rename)
  if ((f.page_colors ?? []).some((r) => r.photos?.includes(oldId))) patch.page_colors = colorsWith(f.page_colors, rename)
  if ((f.page_sizes ?? []).some((r) => r.photos?.includes(oldId))) patch.page_sizes = textSizesWith(f.page_sizes, rename)
  return { ok: true, patch }
}

/**
 * Put back a replaced photo (the Left out area): the slot holding `newId`
 * takes its `replaced` photo again with that photo's own crop, caption and
 * times; `newId` leaves the item (a book photo back in the tray). Null when
 * there is nothing to put back, or the old photo is on this item again.
 */
export function putBackReplaced(f: ReplaceFields, newId: string): Partial<BookItem> | null {
  const slot = f.photo_ids.find((s) => s.photo_id === newId)
  const old = slot?.replaced
  if (!slot || !old || f.photo_ids.some((s) => s.photo_id === old.photo_id)) return null
  const { photo_id, ...values } = old
  const next = f.photo_ids.map((s) => (s === slot ? { ...placeOnly(s, photo_id), ...values } : s))
  const rename = (ids: string[]) => renameIn(ids, newId, photo_id)!
  const patch: Partial<BookItem> = { photo_ids: next, hero_photo_id: heroIdFor(next) }
  if ((f.photo_sizes ?? []).some((r) => r.photos.includes(newId))) patch.photo_sizes = sizesWith(f.photo_sizes, rename)
  if ((f.page_colors ?? []).some((r) => r.photos?.includes(newId))) patch.page_colors = colorsWith(f.page_colors, rename)
  if ((f.page_sizes ?? []).some((r) => r.photos?.includes(newId))) patch.page_sizes = textSizesWith(f.page_sizes, rename)
  return patch
}

/** Why two photos cannot swap, or null when they can (both printed on `page`, of the same item). */
export function swapProblem(page: BookPage | undefined, aId: string, bId: string, sameItem: boolean): string | null {
  if (aId === bId) return 'Tap another photo on this page.'
  if (!page || !page.photoIds.includes(aId)) return 'The selected photo is not on a page.'
  if (!page.photoIds.includes(bId)) return 'That photo is on another page. Swap works with a photo on the same page.'
  if (!sameItem) return "That photo belongs to another day. A combined page keeps each day's photos with its day."
  return null
}

/**
 * The item's fields with photos `aId` and `bId`, both printed on `page`,
 * changing places. Their own values go with them; the slot keys that say
 * where a photo prints (page, part, full, bleed) stay with the place.
 */
export function swapInItem(f: ReplaceFields, page: BookPage, aId: string, bId: string): ReplaceResult {
  const problem = swapProblem(page, aId, bId, f.photo_ids.some((s) => s.photo_id === bId))
  if (problem) return { ok: false, reason: problem }
  // An arranged page prints another order than the stored one: store the printed order, then keep it.
  const arranged = page.arrange === 'arranged'
  const base = arranged ? slotsInPageOrder({ photo_ids: f.photo_ids } as BookItem, page) : f.photo_ids
  const ia = base.findIndex((s) => s.photo_id === aId)
  const ib = base.findIndex((s) => s.photo_id === bId)
  if (ia < 0 || ib < 0) return { ok: false, reason: 'This photo is not on a page.' }
  const a = base[ia]
  const b = base[ib]
  // A photo's own values (crop, caption, times, replaced): everything but where the slot prints.
  const PLACE = new Set(['photo_id', 'page', 'full', 'seg', 'bleed', 'off', 'out', 'keep_order'])
  const own = (s: BookPhotoSlot): Partial<BookPhotoSlot> => Object.fromEntries(Object.entries(s).filter(([k]) => !PLACE.has(k)))
  const on = new Set(page.photoIds)
  let next = base.map((s, i) => (i === ia ? { ...placeOnly(a, bId), ...own(b) } : i === ib ? { ...placeOnly(b, aId), ...own(a) } : s))
  if (arranged) next = next.map((s) => (on.has(s.photo_id) ? { ...s, keep_order: true } : s))
  const swap = (ids: string[]) => exchangeIn(ids, aId, bId)!
  const patch: Partial<BookItem> = { photo_ids: next, hero_photo_id: heroIdFor(next) }
  if ((f.photo_sizes ?? []).some((r) => r.photos.includes(aId) && r.photos.includes(bId))) {
    patch.photo_sizes = (f.photo_sizes ?? []).map((r) => (r.photos.includes(aId) && r.photos.includes(bId) ? { ...r, photos: swap(r.photos) } : r))
  }
  return { ok: true, patch }
}

/**
 * A change (replace or swap, `run`) with the page's layout kept: when the
 * page's layout is automatic and the change would give it another (the new
 * photo's shape, or a new order on a photo template), the layout it prints
 * now is kept as picked (Lock's patch, lock.ts) and the change made on that.
 * `paginateWith` lays out the whole book with the item changed; `findId` is
 * a photo of the page after the change.
 */
export function keepingLayout(
  item: BookItem,
  page: BookPage | undefined,
  state: PageLayoutState | undefined,
  paginateWith: (item: BookItem) => Pick<Pagination, 'allByItem'> | null,
  run: (f: BookItem) => ReplaceResult,
  findId: string,
): ReplaceResult & { pinned?: boolean } {
  const first = run(item)
  if (!first.ok || !page) return first
  const lock = lockState(page, item, state)
  if (!lock.can || lock.locked) return first
  const trial = paginateWith({ ...item, ...first.patch })
  const after = (trial?.allByItem.get(item.id) ?? []).find((p) => p.photoIds.includes(findId))
  if (!after || after.layout === page.layout) return first
  const pin = lockPatch(item, page, state)
  const second = run({ ...item, ...pin })
  return second.ok ? { ok: true, patch: { ...pin, ...second.patch }, pinned: true } : second
}

/** A combined group's photos picked by hand (051) with `oldId` of `itemId` replaced by `newId`; null when none names it. */
export function combineAfterReplace(combine: BookCombine | null | undefined, itemId: string, oldId: string, newId: string): BookCombine | null {
  if (!combine?.photos?.some((p) => p.item === itemId && p.photo === oldId)) return null
  return { ...combine, photos: combine.photos.map((p) => (p.item === itemId && p.photo === oldId ? { ...p, photo: newId } : p)) }
}

/** One replaced photo the Left out area lists: the old photo is on no page of the book now. */
export interface ReplacedEntry {
  itemId: string
  /** The photo in the slot now. */
  photoId: string
  old: BookReplacedPhoto
}

/** Every slot of the book holding a replacement whose old photo is in no slot of any item. */
export function replacedPhotos(items: Pick<BookItem, 'id' | 'photo_ids'>[]): ReplacedEntry[] {
  const used = new Set(items.flatMap((i) => (i.photo_ids ?? []).map((s) => s.photo_id)))
  const out: ReplacedEntry[] = []
  for (const i of items) {
    for (const s of i.photo_ids ?? []) {
      if (s.replaced && !used.has(s.replaced.photo_id)) out.push({ itemId: i.id, photoId: s.photo_id, old: s.replaced })
    }
  }
  return out
}

/** The line shown after a replace: what happened, and what the audience tags do. */
export function replaceSummary({
  oldTags,
  newTags,
  book,
  elsewhere,
}: {
  /** Audience names the old photo is tagged for. */
  oldTags: string[]
  /** Audience names the new photo is tagged for already. */
  newTags: string[]
  /** The old photo is a book photo (back in the tray) or a journal photo. */
  book: boolean
  /** The new photo also prints on another page. */
  elsewhere: boolean
}): string {
  const parts = [`Photo replaced; the old one is ${book ? 'in the photo tray' : 'back with its day in the journal'} and in Left out.`]
  if (oldTags.length) {
    parts.push(
      newTags.length
        ? `Its tags (${oldTags.join(', ')}) do not carry over: the new photo keeps its own (${newTags.join(', ')}).`
        : `Its tags (${oldTags.join(', ')}) do not carry over: the new photo is untagged, for everyone.`,
    )
  } else if (newTags.length) parts.push(`The new photo keeps its own tags (${newTags.join(', ')}).`)
  if (elsewhere) parts.push('It also prints on another page.')
  return parts.join(' ')
}
