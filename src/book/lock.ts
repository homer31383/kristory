import { isEntryLayout, LAYOUTS, type LayoutId } from './catalog'
import { heroIdFor } from './model'
import { isPhotoOnlyPage, setPageLayout, type PageLayoutState } from './pageLayouts'
import type { BookPage } from './paginate'
import type { BookItem } from '../types'

/**
 * Locked pages (Stage 4). A page whose layout was picked by hand is locked:
 * in a version of the book (Preview as) it keeps that layout when photos drop
 * out, and the photos that remain share the space. Every other page with
 * photos is automatic: in a version with fewer photos it gets the best layout
 * for the photos it has now. Lock on an automatic page stores the layout it
 * prints now as its hand pick (layout_override for an entry's first page,
 * page_layouts for any other page), so the master keeps printing exactly what
 * it prints; Unlock clears the pick. Nothing new is stored: a lock is a pick.
 */

export type LockState =
  | { can: false; reason: string }
  | { can: true; locked: boolean; layout: LayoutId; label: string }

/** Whether a page of the master can be locked, and whether it is. */
export function lockState(page: BookPage | undefined, item: BookItem, state: PageLayoutState | undefined): LockState {
  if (!page || page.photoIds.length === 0) return { can: false, reason: 'A page with no photos always lays out its text the same way.' }
  if (page.layout === 'combined-days') return { can: false, reason: 'Combined days follow the page look chosen in Days on this page.' }
  if (page.quiet) return { can: false, reason: 'A page two days share keeps its layout.' }
  if (page.leftOut) return { can: false, reason: 'This page is left out of the book.' }
  if (!isEntryLayout(page.layout)) return { can: false, reason: 'This page keeps its own layout.' }
  const seg = page.seg ?? 0
  const at = page.segPage ?? 0
  const label = LAYOUTS[page.layout].label
  if (at === 0) {
    const locked = seg === 0 ? isEntryLayout(item.layout_override) : (item.page_layouts ?? []).some((pl) => pl.seg === seg && pl.page === 0)
    return { can: true, locked, layout: page.layout, label }
  }
  if (!isPhotoOnlyPage(page)) return { can: false, reason: 'A text page always lays out its text the same way.' }
  const locked = !!state?.applied.some((pl) => pl.seg === seg && pl.page === at)
  return { can: true, locked, layout: page.layout, label }
}

/**
 * The stored order with this page's photos in the order the page prints them:
 * a page arranged to fit (053) is locked as it looks, since a layout picked by
 * hand prints the stored order.
 */
export function slotsInPageOrder(item: BookItem, page: BookPage): BookItem['photo_ids'] {
  const on = new Set(page.photoIds)
  const queue = [...page.photoIds]
  return item.photo_ids.map((s) => {
    if (!on.has(s.photo_id) || s.off) return s
    const id = queue.shift()
    return id === s.photo_id ? s : item.photo_ids.find((x) => x.photo_id === id) ?? s
  })
}

/** The fields Lock writes: the page's layout as its hand pick (and, for an arranged page, its order). */
export function lockPatch(item: BookItem, page: BookPage, state: PageLayoutState | undefined): Partial<BookItem> {
  const seg = page.seg ?? 0
  const at = page.segPage ?? 0
  const out: Partial<BookItem> = {}
  if (page.arrange === 'arranged') {
    const next = slotsInPageOrder(item, page)
    out.photo_ids = next
    out.hero_photo_id = heroIdFor(next)
  }
  if (at === 0 && seg === 0) out.layout_override = page.layout
  else out.page_layouts = setPageLayout(item.page_layouts ?? [], seg, at, page.layout, state?.counts[seg] ?? 1)
  return out
}

/** The fields Unlock writes: the page's hand pick cleared (the master's automatic layout comes back). */
export function unlockPatch(item: BookItem, page: BookPage, state: PageLayoutState | undefined): Partial<BookItem> {
  const seg = page.seg ?? 0
  const at = page.segPage ?? 0
  if (at === 0 && seg === 0) return { layout_override: null }
  return { page_layouts: setPageLayout(item.page_layouts ?? [], seg, at, null, state?.counts[seg] ?? 1) }
}

/** What a lock or unlock is about to change, for Undo. */
export function lockBefore(item: BookItem, patch: Partial<BookItem>): Partial<BookItem> {
  const out: Partial<BookItem> = {}
  for (const k of Object.keys(patch) as (keyof BookItem)[]) (out as Record<string, unknown>)[k] = item[k]
  return out
}
