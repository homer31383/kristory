import type { BookItem, BookLeftOut, BookPageBreak, BookPhotoSlot } from '../types'
import { inSeg, makeBreak, reanchorBreaks } from './breaks'
import { heroIdFor } from './model'
import { materialize, onSlots, pageOf, splitAt, storedOrder } from './photoPages'
import type { BookPage, Pagination } from './paginate'
import { cmpPos, rangeAt, resolveAnchor, resolveLeftOut, type TextPos } from './leftOutRanges'

/**
 * Leaving out pages of an item without leaving out the item (050). Two
 * kinds, both book only (book_items), never the journal:
 *
 *  - A text page (any page with words: a continuation, a part's first page
 *    with its photos, a page-break part): a range in `left_out` from where
 *    its words start to where the next text page's words start (null: the
 *    start or the end of the item's text). paginate() starts a new page at
 *    both ends and lays the range out on pages that do not print, so the
 *    pages before and after keep exactly their words.
 *  - A photo page (photos, no words): `out` on each of its slots. The item is
 *    placed by hand first (materialize()) and the page made its own group.
 *
 * Left-out pages are laid out in place, as if they still printed: the pages
 * after them close up (numbers, sides), and no other layout changes.
 * The whole item is still In book / Include (`included`), as before.
 */

export type LeaveFields = Pick<BookItem, 'photo_ids' | 'hero_photo_id' | 'left_out'>

export const leaveFieldsOf = (f: Pick<BookItem, 'photo_ids' | 'hero_photo_id' | 'left_out'>): LeaveFields => ({
  photo_ids: f.photo_ids,
  hero_photo_id: f.hero_photo_id,
  left_out: f.left_out ?? [],
})

type Texts = { id: string; text: string }[]

/** What a page is for Leave out: a text page, a photo page, or neither (title, dedication, blanks, chapters, a shared quiet page, an empty page). */
export function leaveKind(page: BookPage): 'text' | 'photos' | null {
  if (page.quiet || page.kind === 'chapter' || page.kind === 'title' || page.kind === 'dedication' || page.kind === 'blank') return null
  if (page.blocks.length > 0) return 'text'
  if (page.photos.length > 0) return 'photos'
  return null
}

/** Where a text page's words start. */
export function pageStart(page: BookPage, sections: Texts): TextPos | null {
  const b = page.blocks[0]
  const t = b?.tokens[0]
  if (!b || !t) return null
  const sec = sections.findIndex((s) => s.id === b.sectionId)
  return sec < 0 ? null : { sec, offset: t.at ?? 0 }
}

const anchorAt = (pos: TextPos, sections: Texts): BookPageBreak => makeBreak(sections[pos.sec].id, sections[pos.sec].text, pos.offset)

/** The text pages among `pages` (an item's pages in order), with their place in the list. */
const textPages = (pages: BookPage[]) => pages.map((p, i) => ({ p, i })).filter((x) => x.p.blocks.length > 0 && !x.p.quiet)

export type CanLeave = { ok: true } | { ok: false; reason: string }

/**
 * Whether page `index` of an item's pages (all of them, in order) can be left
 * out alone. The last page that still prints cannot: leave out the whole
 * entry instead.
 */
export function canLeaveOut(pages: BookPage[], index: number, custom = false): CanLeave {
  const page = pages[index]
  if (!page || page.leftOut) return { ok: false, reason: 'This page is already left out.' }
  if (page.quiet) return { ok: false, reason: 'This page is shared with another entry. Leave out the whole entry instead.' }
  if (!leaveKind(page)) return { ok: false, reason: 'This page cannot be left out on its own.' }
  if (pages.filter((p) => !p.leftOut).length <= 1) {
    return { ok: false, reason: `This is the last page of this ${custom ? 'page' : 'entry'} that prints. Leave out the whole ${custom ? 'page' : 'entry'} instead.` }
  }
  return { ok: true }
}

/**
 * Merges ranges that touch or overlap (after a page next to a left-out one
 * is left out), keeping their outer anchors. Lost ranges stay as they are,
 * after the others.
 */
export function mergeLeftOut(list: BookLeftOut[], sections: Texts): BookLeftOut[] {
  const state = resolveLeftOut(list, sections)
  const out: { r: BookLeftOut; to: TextPos | null }[] = []
  for (const a of state.applied) {
    const r = list[a.index]
    const prev = out[out.length - 1]
    const touches = prev && (prev.to === null || a.from === null || cmpPos(a.from, prev.to) <= 0)
    if (!touches) {
      out.push({ r: { from: r.from, to: r.to }, to: a.to })
      continue
    }
    if (prev.to !== null && (a.to === null || cmpPos(a.to, prev.to) > 0)) {
      prev.r = { from: prev.r.from, to: r.to }
      prev.to = a.to
    }
  }
  return [...out.map((x) => x.r), ...state.lost.map((i) => list[i])]
}

/** Leaves out page `index` of the item's pages (`pages`: all of them, in order). Null when it cannot. */
export function leaveOutPage(f: LeaveFields, sections: Texts, pages: BookPage[], index: number): LeaveFields | null {
  const page = pages[index]
  const kind = page ? leaveKind(page) : null
  if (!page || !kind || page.leftOut) return null
  if (kind === 'text') {
    const start = pageStart(page, sections)
    if (!start) return null
    const texts = textPages(pages)
    const k = texts.findIndex((x) => x.i === index)
    const next = texts[k + 1] ? pageStart(texts[k + 1].p, sections) : null
    const range: BookLeftOut = { from: k === 0 ? null : anchorAt(start, sections), to: next ? anchorAt(next, sections) : null }
    return { ...f, left_out: mergeLeftOut([...(f.left_out ?? []), range], sections) }
  }
  // A photo page: placed by hand from where it prints, made a page of its own, its photos marked out.
  const seg = page.seg ?? 0
  const ids = storedOrder(page.photoIds, f.photo_ids)
  const segPages = pages.filter((p) => (p.seg ?? 0) === seg)
  const next = inSeg(f.photo_ids, seg, (mine) => {
    let s = materialize(mine, segPages)
    const first = s.find((x) => x.photo_id === ids[0])
    if (!first) return null
    const g = pageOf(first)
    const group = onSlots(s).filter((x) => pageOf(x) === g).map((x) => x.photo_id)
    const at = group.indexOf(ids[0])
    if (at > 0) s = splitAt(s, ids[0]) ?? s
    const after = group[at + ids.length]
    if (after) s = splitAt(s, after) ?? s
    const set = new Set(ids)
    return s.map((x) => (set.has(x.photo_id) ? { ...x, out: true } : x))
  })
  return next ? { ...f, photo_ids: next, hero_photo_id: heroIdFor(next) } : null
}

const withoutOut = (s: BookPhotoSlot): BookPhotoSlot => {
  const rest = { ...s }
  delete rest.out
  return rest
}

/** Adds back left-out page `index` (`pages`: the item's pages, all of them, in order). Null when it is not left out. */
export function addBackPage(f: LeaveFields, sections: Texts, pages: BookPage[], index: number): LeaveFields | null {
  const page = pages[index]
  if (!page?.leftOut) return null
  const ids = new Set(page.photoIds)
  const photo_ids = f.photo_ids.map((s) => (ids.has(s.photo_id) && s.out ? withoutOut(s) : s))
  if (page.blocks.length === 0) return { ...f, photo_ids, hero_photo_id: heroIdFor(photo_ids) }
  const start = pageStart(page, sections)
  const state = resolveLeftOut(f.left_out, sections)
  const r = rangeAt(state, start)
  if (!start || !r) return { ...f, photo_ids, hero_photo_id: heroIdFor(photo_ids) }
  const orig = f.left_out[r.index]
  const texts = textPages(pages)
  const k = texts.findIndex((x) => x.i === index)
  const next = texts[k + 1] ? pageStart(texts[k + 1].p, sections) : null
  // The range splits around the page: the text before it (when the range starts earlier) and after it (when it goes on).
  const pieces: BookLeftOut[] = []
  const startsHere = r.from ? cmpPos(r.from, start) >= 0 : k === 0
  if (!startsHere) pieces.push({ from: orig.from, to: anchorAt(start, sections) })
  if (next && (!r.to || cmpPos(next, r.to) < 0)) pieces.push({ from: anchorAt(next, sections), to: orig.to })
  const left_out = [...f.left_out.slice(0, r.index), ...pieces, ...f.left_out.slice(r.index + 1)]
  return { ...f, photo_ids, hero_photo_id: heroIdFor(photo_ids), left_out }
}

/** "Leave it in": a range that lost its place is removed, so its text prints for good. */
export function leaveItIn(f: LeaveFields, index: number): LeaveFields {
  return { ...f, left_out: f.left_out.filter((_, i) => i !== index) }
}

/**
 * "Leave out again": a lost range is replaced by the text page that now
 * starts where it started (or, when only its end can be found, the one just
 * before its end). Null when neither end can be found.
 */
export function leaveOutAgain(f: LeaveFields, sections: Texts, pages: BookPage[], index: number): LeaveFields | null {
  const lost = f.left_out[index]
  if (!lost) return null
  const rest = leaveItIn(f, index)
  const texts = textPages(pages).filter((x) => !x.p.leftOut)
  const starts = texts.map((x) => ({ ...x, at: pageStart(x.p, sections) }))
  const from = lost.from ? resolveAnchor(lost.from, sections) : null
  const to = lost.to ? resolveAnchor(lost.to, sections) : null
  let pick: { i: number } | undefined
  if (!lost.from) pick = starts[0]
  else if (from) pick = [...starts].reverse().find((x) => x.at && cmpPos(x.at, from) <= 0)
  else if (to) pick = [...starts].reverse().find((x) => x.at && cmpPos(x.at, to) < 0)
  if (!pick) return null
  return leaveOutPage(rest, sections, pages, pick.i)
}

/** Whether "Leave out again" can find a page for lost range `index`. */
export function canLeaveOutAgain(f: LeaveFields, sections: Texts, pages: BookPage[], index: number): boolean {
  return leaveOutAgain(f, sections, pages, index) !== null
}

/**
 * After a section's active text changed (Edit text saved, Revert, Take the
 * journal's): every end of a range in that section that can be found in
 * `newText` is saved at its new place; one that cannot is kept as it was
 * (and shows as lost).
 */
export function reanchorLeftOut(list: BookLeftOut[] | null | undefined, sectionId: string, newText: string): BookLeftOut[] {
  const end = (a: BookPageBreak | null) => (a ? reanchorBreaks([a], sectionId, newText)[0] : null)
  return (list ?? []).map((r) => ({ from: end(r.from), to: end(r.to) }))
}

/** Ranges with every end in `from` (a section id) moved to `to` (Duplicate book: a custom page's section is `custom:<item id>`). */
export function renameLeftOutSection(list: BookLeftOut[] | null | undefined, from: string, to: string): BookLeftOut[] {
  const end = (a: BookPageBreak | null) => (a && a.section_id === from ? { ...a, section_id: to } : a)
  return (list ?? []).map((r) => ({ from: end(r.from), to: end(r.to) }))
}

/** The photos of an item that are on its left-out pages (`pages`: all of them), which the panel does not select. */
export function leftOutPhotoIds(pages: BookPage[]): Set<string> {
  const printed = new Set(pages.filter((p) => !p.leftOut).flatMap((p) => p.photoIds))
  return new Set(pages.filter((p) => p.leftOut).flatMap((p) => p.photoIds).filter((id) => !printed.has(id)))
}

/** An item's pages in order, printed and left out (left-out pages carry `leftOut`). */
export function itemAllPages(pagination: Pick<Pagination, 'allByItem'> | null, itemId: string): BookPage[] {
  return pagination?.allByItem.get(itemId) ?? []
}

/** "(page 2 left out)" for a layout title: the left-out pages among `pages` (a part's pages, in order), by place. */
export function leftOutNote(pages: BookPage[]): string {
  const at = pages.map((p, i) => (p.leftOut ? i + 1 : 0)).filter(Boolean)
  if (at.length === 0) return ''
  if (at.length === 1) return ` (page ${at[0]} left out)`
  return ` (pages ${at.slice(0, -1).join(', ')} and ${at[at.length - 1]} left out)`
}

/** How many things the Left out area lists: items with Include off and pages left out. */
export function leftOutCount(views: { item: Pick<BookItem, 'included'> }[], pagination: Pick<Pagination, 'leftOut'> | null): number {
  return views.filter((v) => !v.item.included).length + (pagination?.leftOut.length ?? 0)
}

/** "2 of 4 pages left out", or null when none is. */
export function leftOutLine(pages: BookPage[]): string | null {
  const n = pages.filter((p) => p.leftOut).length
  return n ? `${n} of ${pages.length} page${pages.length === 1 ? '' : 's'} left out` : null
}

/**
 * A left-out photo page moved somewhere else in the book (Move to... in the
 * Left out area): its slots leave the item and become the photos of a new
 * photo page, with their crops, captions and times; placement (page, part,
 * full, out) is left behind.
 */
export function takePhotoPage(f: LeaveFields, page: BookPage): { item: LeaveFields; slots: BookPhotoSlot[] } | null {
  if (!page.leftOut || page.blocks.length > 0 || page.photoIds.length === 0) return null
  const ids = new Set(page.photoIds)
  const slots = f.photo_ids
    .filter((s) => ids.has(s.photo_id))
    .map((s) => {
      const rest = { ...s }
      delete rest.page
      delete rest.seg
      delete rest.full
      delete rest.out
      delete rest.off
      return rest
    })
  const photo_ids = f.photo_ids.filter((s) => !ids.has(s.photo_id))
  return { item: { ...f, photo_ids, hero_photo_id: heroIdFor(photo_ids) }, slots }
}
