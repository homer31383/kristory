import type { Book, BookHiddenRange, BookItem, BookPhotoSize, BookPhotoSlot } from '../types'
import { DEFAULT_FOCAL, DEFAULT_ZOOM, clampZoom, cropOf, type CropValue, type Size } from './crop'
import {
  EMPTY_SLOT_FLAG,
  SIZES_UNUSED_FLAG,
  cropFlag,
  cropLimit,
  dpiFlag,
  hasEmptySpace,
  photoReadings,
  printedSlotInches,
  sizesUnusedOn,
  smallFlag,
  smallestPrinted,
  type BookPage,
  type ItemFlag,
  type PagePhoto,
  type Pagination,
} from './paginate'
import { hashText, resolveHiddenRanges } from './text'

/**
 * Helpers shared by the entry editor and the crops screen. Both keep their
 * changes in a local draft, preview them on the real pages, and save the
 * book_items fields; the journal is never touched.
 */

// ── Crops ────────────────────────────────────────────────────────────────────

/** A slot with a crop applied; default values are left out of the row, and so is the focal point of an auto crop (faces, 052). */
export function withCrop(slot: BookPhotoSlot, crop: CropValue): BookPhotoSlot {
  const out: BookPhotoSlot = placementOf(slot)
  if (!crop.auto && (crop.focalX !== DEFAULT_FOCAL || crop.focalY !== DEFAULT_FOCAL)) {
    out.focal_x = crop.focalX
    out.focal_y = crop.focalY
  }
  if (clampZoom(crop.zoom) !== DEFAULT_ZOOM) out.zoom = clampZoom(crop.zoom)
  return out
}

/** A slot's photo and page placement, without its crop. */
export function placementOf(slot: BookPhotoSlot): BookPhotoSlot {
  const out: BookPhotoSlot = { photo_id: slot.photo_id }
  if (slot.page != null) out.page = slot.page
  if (slot.full) out.full = true
  if (slot.seg) out.seg = slot.seg
  // Captions and times are the photo's, not its crop (Batch C).
  if (slot.caption) out.caption = slot.caption
  if (typeof slot.show_time === 'boolean') out.show_time = slot.show_time
  if (slot.time) out.time = slot.time
  // "Bleed on purpose" (Edge safety) is where the photo prints, not its crop.
  if (slot.bleed) out.bleed = true
  // Kept with the item, off the page (Remove from this page): where it is, not its crop.
  if (slot.off) out.off = true
  // On a page left out of the printed book (050): where it is, not its crop.
  if (slot.out) out.out = true
  // "Keep my order" (053): how its page prints, not its crop.
  if (slot.keep_order) out.keep_order = true
  // Replace photo: the photo this slot held before, for Put back.
  if (slot.replaced) out.replaced = slot.replaced
  // Rotate and Straighten (rotate.ts): a quarter turn changes the photo's shape, so the layout; kept with its place.
  if (slot.rotate) out.rotate = slot.rotate
  if (slot.straighten) out.straighten = slot.straighten
  return out
}

/** The item without crops, so moving a crop does not repaginate the book (page placement stays). */
export function withoutCrops<T extends Pick<BookItem, 'photo_ids'>>(item: T): T {
  return { ...item, photo_ids: item.photo_ids.map(placementOf) }
}

/** A page with the given crops (by photo id) in place of the ones it was paginated with. */
export function applyCrops(page: BookPage, crops: Map<string, CropValue>): BookPage {
  if (!page.photos.some((p) => crops.has(p.photo.id))) return page
  return {
    ...page,
    photos: page.photos.map((p) => {
      const c = crops.get(p.photo.id)
      if (!c) return p
      // No focal point set by hand: the page keeps its faces' default (PagePhoto.face), at the crop's zoom.
      if (c.auto) return { ...p, zoom: clampZoom(c.zoom) }
      const next: PagePhoto = { ...p, focalX: c.focalX, focalY: c.focalY, zoom: clampZoom(c.zoom) }
      delete next.face
      return next
    }),
  }
}

export function cropsOf(slots: BookPhotoSlot[]): Map<string, CropValue> {
  return new Map(slots.map((s) => [s.photo_id, cropOf(s)]))
}

/** The printed size in inches (with bleed) of the photo in slot `index` on a page (less its caption line on light pages). */
export function pageSlotInches(book: Book, page: BookPage, index: number): Size | null {
  return printedSlotInches(book, page, index)
}

/** An item's pages, in order. */
export function itemPages(pagination: Pagination | null, itemId: string): BookPage[] {
  if (!pagination) return []
  return (pagination.pagesByItem.get(itemId) ?? []).map((n) => pagination.pages[n - 1]).filter((p): p is BookPage => !!p)
}

/**
 * An item's flags with DPI and crop loss read from the given pages (which
 * carry the draft's crops), the rest from the pagination. `pages` may hold
 * left-out pages (050): DPI, crop loss and empty space are read from the
 * pages that print, "Photo sizes not used" from them all.
 */
export function itemFlags(book: Book, pagination: Pagination | null, itemId: string, all: BookPage[], sizes?: BookPhotoSize[]): ItemFlag[] {
  const pages = all.filter((p) => !p.leftOut)
  // With the draft's photo sizes (049), "Photo sizes not used" and "Empty photo space" are read from them, not from the saved row.
  const base = (pagination?.flagsByItem.get(itemId) ?? []).filter(
    (f) =>
      f.kind !== 'low-dpi' &&
      f.kind !== 'crop-loss' &&
      (sizes === undefined || (f.kind !== 'sizes-unused' && f.kind !== 'empty-slot' && f.kind !== 'small-photo')),
  )
  let dpi = Infinity
  let crop: ItemFlag | null = null
  let lost = -1
  for (const page of pages) {
    // A photo template picked by shape flags crops from a lower share (cropLimit()).
    const limit = cropLimit(page)
    for (const r of photoReadings(book, page)) {
      if (r.dpi !== null) dpi = Math.min(dpi, r.dpi)
      if (r.crop && r.crop.lost > limit && r.crop.lost > lost) {
        lost = r.crop.lost
        crop = cropFlag(r.crop, limit)
      }
    }
  }
  const out = [...base]
  const d = dpi < Infinity ? dpiFlag(dpi) : null
  if (d) out.push(d)
  if (crop) out.push(crop)
  if (sizes !== undefined && all.length > 0 && sizesUnusedOn(sizes, all)) out.push(SIZES_UNUSED_FLAG)
  if (sizes !== undefined && hasEmptySpace(pages)) out.push(EMPTY_SLOT_FLAG)
  // Photo sizes change how large a photo prints: with the draft's, "Small photo" is read from these pages.
  const small = sizes !== undefined ? smallFlag(smallestPrinted(pages)) : null
  if (small) out.push(small)
  return out
}

// ── Hidden text ──────────────────────────────────────────────────────────────

type Span = { start: number; end: number }

function merge(spans: Span[]): Span[] {
  const sorted = spans.filter((s) => s.end > s.start).sort((a, b) => a.start - b.start)
  const out: Span[] = []
  for (const s of sorted) {
    const last = out[out.length - 1]
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end)
    else out.push({ ...s })
  }
  return out
}

function toRanges(sectionId: string, text: string, spans: Span[]): BookHiddenRange[] {
  const hash = hashText(text)
  return spans.map((s) => ({ section_id: sectionId, start: s.start, end: s.end, snippet: text.slice(s.start, s.end), source_hash: hash }))
}

/** Grows a selection to whole words, so a passage never hides half a word. */
export function snapToWords(text: string, start: number, end: number): Span {
  let a = Math.max(0, Math.min(start, end))
  let b = Math.min(text.length, Math.max(start, end))
  while (a > 0 && !/\s/.test(text[a - 1])) a--
  while (b < text.length && !/\s/.test(text[b])) b++
  // Take the space after the passage too, so the words around it join up.
  while (b < text.length && /[ \t]/.test(text[b])) b++
  return { start: a, end: b }
}

/** Where a section's hidden passages sit in the current text. */
export function sectionHidden(text: string, sectionId: string, all: BookHiddenRange[]): Span[] {
  return merge(resolveHiddenRanges(text, all.filter((r) => r.section_id === sectionId)))
}

/**
 * The item's hidden_text with one section rewritten: the section's passages
 * are re-anchored to the current text (which also clears "text changed"),
 * then `change` adds or removes a passage.
 */
export function rewriteHidden(
  all: BookHiddenRange[],
  sectionId: string,
  text: string,
  change?: { hide: Span } | { restore: Span },
): BookHiddenRange[] {
  let spans = sectionHidden(text, sectionId, all)
  if (change && 'hide' in change) spans = merge([...spans, change.hide])
  if (change && 'restore' in change) {
    const r = change.restore
    spans = spans.filter((s) => s.end <= r.start || s.start >= r.end)
  }
  return [...all.filter((r) => r.section_id !== sectionId), ...toRanges(sectionId, text, spans)]
}
