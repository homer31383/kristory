import type { BookPhotoSize } from '../types'
import { LAYOUTS } from './catalog'
import { CAPTION_BAND_PX, captionPlace } from './captions'
import { designRectsPx, pagePhotoPx, pageSlot } from './edge'
import { photoPixels } from './model'
import type { BookPage } from './paginate'
import {
  canGrow,
  dividersOf,
  findSize,
  isResizable,
  NOT_RESIZABLE,
  resolveSizes,
  setDivider,
  snapPoints,
  withPageSize,
  type Divider,
  type PageSizes,
  type SnapPhoto,
  type SnapPoint,
} from './sizes'

/**
 * Editing photo sizes (049) on one page, shared by the panel's "Photo
 * sizes" section and the preview's handles: what the page allows, its
 * dividers as they are now, where they snap, and the list of stored sizes
 * after a change. Every change goes into the item's draft (photo_sizes);
 * nothing else is written.
 */

/** Whether and why a page's photos can or cannot be resized, in words for the panel. */
export type Resizable = { ok: true } | { ok: false; reason: string }

export function resizable(page: BookPage | null | undefined): Resizable {
  if (!page || page.photos.length === 0) return { ok: false, reason: 'This page has no photos.' }
  if (page.quiet) return { ok: false, reason: 'Two short days share this page; its photos are not resized.' }
  if (!isResizable(page.layout)) return { ok: false, reason: NOT_RESIZABLE[page.layout] ?? `${LAYOUTS[page.layout]?.label ?? 'This layout'} keeps its photos at the sizes it was designed with.` }
  if (page.photos.length < (LAYOUTS[page.layout]?.slots.length ?? 0)) {
    return { ok: false, reason: 'This layout has more photo spots than photos on the page, so its sizes stay as designed.' }
  }
  return { ok: true }
}

/** The page's sizes in force now (as designed: no growth, the layout's own split). */
export function sizesNow(page: BookPage): PageSizes {
  return page.sizes ?? { grow: 0, rows: null, cols: null }
}

/** The page's dividers (and its photo area height) with the sizes in force; `room` from fit.room(). */
export function pageDividers(page: BookPage, room: number): Divider[] {
  if (!resizable(page).ok) return []
  return dividersOf(page.layout, designRectsPx(page), sizesNow(page), room)
}

/** Each photo's shape and caption line, for the "uncropped" snap points. */
export function snapPhotos(page: BookPage): SnapPhoto[] {
  return page.photos.map((p, i) => {
    const px = photoPixels(p.photo)
    const under = !!p.caption && captionPlace(page.layout, i, pageSlot(page, i)) === 'under'
    return { aspect: px && px.h > 0 ? px.w / px.h : null, band: under ? CAPTION_BAND_PX : 0 }
  })
}

/** Where divider `id` snaps on this page. */
export function pageSnaps(page: BookPage, room: number, id: string): SnapPoint[] {
  return snapPoints(page.layout, designRectsPx(page), sizesNow(page), room, id, snapPhotos(page))
}

const near = (a: number[] | null | undefined, b: number[] | null | undefined) =>
  !!a && !!b && a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-4)

/** The stored sizes with divider `id` of this page at `value`; moving the height up to all the room turns on Fill the page. */
export function withDivider(list: BookPhotoSize[], page: BookPage, room: number, id: string, value: number): BookPhotoSize[] {
  const base = designRectsPx(page)
  const rec = findSize(list, page)
  const cur = resolveSizes(rec, page.layout, room) ?? { grow: 0, rows: null, cols: null }
  const next = setDivider(page.layout, base, cur, room, id, value)
  const fill = id === 'grow' ? room > 0 && next.grow >= room : !!rec?.fill
  // Positions back where the layout puts them are not stored.
  const design = dividersOf(page.layout, base, { grow: next.grow, rows: null, cols: null }, room)
  const designRows = design.filter((d) => d.id.startsWith('rows:')).map((d) => d.value)
  const rows = next.rows && !near(next.rows, designRows) ? next.rows : null
  const cols = next.cols
    ? next.cols.map((c, row) => {
        const own = design.filter((d) => d.id.startsWith(`cols:${row}:`)).map((d) => d.value)
        return c && !near(c, own) ? c : null
      })
    : null
  return withPageSize(list, page, { fill, grow: fill ? 0 : next.grow, rows, cols })
}

/** The stored sizes with Fill the page on or off for this page (off: as designed height, dividers kept). */
export function withFill(list: BookPhotoSize[], page: BookPage, on: boolean): BookPhotoSize[] {
  const rec = findSize(list, page)
  return withPageSize(list, page, { fill: on, grow: 0, rows: rec?.rows ?? null, cols: rec?.cols ?? null })
}

/** The stored sizes without this page's (Reset to design). */
export function withoutPageSize(list: BookPhotoSize[], page: BookPage): BookPhotoSize[] {
  return withPageSize(list, page, null)
}

/** Whether this page has stored sizes (for Reset to design). */
export function hasPageSize(list: BookPhotoSize[], page: BookPage): boolean {
  return !!findSize(list, page)
}

/** Whether the photo area of this page can grow at all (its layout allows it). */
export function pageCanGrow(page: BookPage): boolean {
  return resizable(page).ok && canGrow(page.layout)
}

export const inches = (px: number) => `${(px / 96).toFixed(2)} in`

/** What a divider's value means in words: the photo area's growth, or the size of the photo before it. */
export function valueText(page: BookPage, d: Divider, fill: boolean): string {
  if (d.id === 'grow') return fill ? 'Fills the page' : d.value <= 0 ? 'As designed' : `${inches(d.value)} taller`
  const r = pagePhotoPx(page, d.before[0])
  if (d.axis === 'x') return `Photo ${d.before[0] + 1}: ${inches(r.w)} wide`
  // A row of several photos is named by its place (rows:<k>).
  const row = d.id.startsWith('rows:') && d.before.length > 1 ? Number(d.id.slice(5)) + 1 : null
  return `${row ? `Row ${row}` : `Photo ${d.before[0] + 1}`}: ${inches(r.h)} tall`
}
