import type { BookItem, BookPhotoRow } from '../types'
import { keyForDate, placeKey, type KeyPlan } from './custom'
import { bookPhotoKey, DAY_SORT_SPAN, heroIdFor } from './model'
import { appendPhotoSlots } from './addEntries'
import { lockPatch, lockState } from './lock'
import { dayOf, groupByDay, sameFiles, type BookPhotoFacts, type CopyFill, type FileFacts } from './importPlan'
import { wallTimeOf } from './trayPlan'
import type { BookPage, Pagination } from './paginate'

/**
 * "Add photos" to a book that already has pages, the pure part (no browser
 * or network calls, so it is checked in Node: tests/addPhotos.test.ts).
 *
 * Step 1 adds files to the book's photo tray only: every file is compared
 * with the whole book first, exactly by content hash against every photo the
 * book holds (placed, in the tray, left out, replaced, tagged: they are all
 * book_photos rows), then softly ("probably already in the book") by capture
 * time to the second and pixel size, against the book's photos and the
 * journal photos the book uses (journal photos are stored resized, so their
 * files never hash the same). Nothing is put on a page.
 *
 * Step 2 places the new photos on their days (planPlacement()), shown as a
 * preview of exactly which pages change before anything is written.
 */

// ── Which files are photos ───────────────────────────────────────────────────

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?)$/i

/** A picked file the importer looks at: an image type, or an image file name when the browser gives no type (HEIC on Windows). */
export function isImageFile(f: { name: string; type: string }): boolean {
  if (f.type) return f.type.startsWith('image/')
  return IMAGE_EXT.test(f.name)
}

/** Picked files split into photos and the rest (a folder's .mov, .txt, .DS_Store), with how many were ignored. */
export function photosOnly<F extends { name: string; type: string }>(files: F[]): { photos: F[]; ignored: number } {
  const photos = files.filter(isImageFile)
  return { photos, ignored: files.length - photos.length }
}

// ── The check against the whole book ─────────────────────────────────────────

/** A journal photo the book uses (on a page, kept off one, or on a cover): only the soft check can find it. */
export interface UsedJournalPhoto {
  id: string
  taken_at: string | null
  width: number | null
  height: number | null
}

/** A photo the book already has, as the soft check found it. */
export interface ProbableMatch {
  /** "b:<book_photos id>" or a journal photo id. */
  key: string
  journal: boolean
}

export type FileCheck =
  /** Not in the book: uploaded. */
  | { kind: 'new' }
  /** The same file is in the book (content hash): not uploaded; its empty details are filled in (the first pick only). */
  | { kind: 'in-book'; fills: CopyFill[] }
  /** The same file as an earlier pick of this batch that is not in the book: uploaded once, with that pick. */
  | { kind: 'twin'; lead: string }
  /** Same capture time to the second and same pixel size as a photo the book has: skipped unless ticked. */
  | { kind: 'probable'; match: ProbableMatch }

function sameSecond(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = wallTimeOf(a)
  const y = wallTimeOf(b)
  return !!x && x === y
}

/**
 * Every picked file against the whole book. `rows` are this book's
 * book_photos (all of them: placed, tray, left out, replaced); `journal`
 * the journal photos the book uses. The exact check (sameFiles(), as Import
 * does) runs first; a file it calls new is then checked softly: the same
 * capture time to the second and the same display size (the size the
 * pipeline would store, so a re-export at the same pixel size matches) as a
 * book photo or a used journal photo. A file without a capture time or
 * readable size is never "probable".
 */
export function checkFiles(files: FileFacts[], rows: BookPhotoFacts[], journal: UsedJournalPhoto[], bookId: string): Map<string, FileCheck> {
  const exact = sameFiles(files, rows, bookId)
  const out = new Map<string, FileCheck>()
  const own = rows.filter((r) => r.book_id === bookId)
  for (const f of files) {
    const e = exact.get(f.key) ?? { kind: 'new' as const }
    if (e.kind === 'copy') {
      out.set(f.key, { kind: 'in-book', fills: e.fills })
      continue
    }
    if (e.kind === 'twin') {
      out.set(f.key, e)
      continue
    }
    const soft = f.takenAt && f.dw != null && f.dh != null
    const book = soft ? own.find((r) => sameSecond(r.taken_at, f.takenAt) && r.width === f.dw && r.height === f.dh) : undefined
    const jour = soft && !book ? journal.find((j) => sameSecond(j.taken_at, f.takenAt) && j.width === f.dw && j.height === f.dh) : undefined
    if (book) out.set(f.key, { kind: 'probable', match: { key: bookPhotoKey(book.id), journal: false } })
    else if (jour) out.set(f.key, { kind: 'probable', match: { key: jour.id, journal: true } })
    else out.set(f.key, { kind: 'new' })
  }
  return out
}

export interface CheckCounts {
  fresh: number
  inBook: number
  probable: number
  twice: number
}

export function countChecks(checks: Map<string, FileCheck>): CheckCounts {
  const c: CheckCounts = { fresh: 0, inBook: 0, probable: 0, twice: 0 }
  for (const v of checks.values()) {
    if (v.kind === 'new') c.fresh++
    else if (v.kind === 'in-book') c.inBook++
    else if (v.kind === 'probable') c.probable++
    else c.twice++
  }
  return c
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "12 new, 30 already in the book, 2 probably duplicates." (plus ignored and picked twice) */
export function checkLine(c: CheckCounts, ignored = 0): string {
  let s = `${c.fresh} new, ${c.inBook} already in the book, ${c.probable} probably ${c.probable === 1 ? 'a duplicate' : 'duplicates'}.`
  if (c.twice) s += ` ${plural(c.twice, 'file')} picked twice (added once).`
  if (ignored) s += ` ${plural(ignored, 'file')} ignored (not photos).`
  return s
}

/** The default name of a batch: "Import Dec 2, 2026, 10:41 PM". */
export function defaultBatchName(now: Date): string {
  const d = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const t = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `Import ${d}, ${t}`
}

// ── The tray's new photos ────────────────────────────────────────────────────

/** Photos no item uses, from an "Add photos" batch, not left out: the tray's "New". */
export function newTrayRows(rows: BookPhotoRow[], items: Pick<BookItem, 'photo_ids'>[]): BookPhotoRow[] {
  const used = new Set(items.flatMap((i) => (i.photo_ids ?? []).map((s) => s.photo_id)))
  return rows.filter((r) => !!r.import_batch_id && !r.left_out && !used.has(bookPhotoKey(r.id)))
}

/** Which of `keys` ("b:<id>") can be left out of the book: book photos in the tray, not left out yet. The rest are said why. */
export function leaveOutSplit(keys: string[], rows: BookPhotoRow[], items: Pick<BookItem, 'photo_ids'>[]): { ids: string[]; placed: number; journal: number; already: number } {
  const used = new Set(items.flatMap((i) => (i.photo_ids ?? []).map((s) => s.photo_id)))
  const byKey = new Map(rows.map((r) => [bookPhotoKey(r.id), r]))
  const out = { ids: [] as string[], placed: 0, journal: 0, already: 0 }
  for (const k of keys) {
    const r = byKey.get(k)
    if (!r) out.journal++
    else if (used.has(k)) out.placed++
    else if (r.left_out) out.already++
    else out.ids.push(r.id)
  }
  return out
}

/** "Remove this import batch from the book": the batch's photos in the tray (none on a page), not left out yet. */
export function batchTrayIds(batchId: string, rows: BookPhotoRow[], items: Pick<BookItem, 'photo_ids'>[]): { ids: string[]; placed: number } {
  const used = new Set(items.flatMap((i) => (i.photo_ids ?? []).map((s) => s.photo_id)))
  const mine = rows.filter((r) => r.import_batch_id === batchId)
  return {
    ids: mine.filter((r) => !r.left_out && !used.has(bookPhotoKey(r.id))).map((r) => r.id),
    placed: mine.filter((r) => used.has(bookPhotoKey(r.id))).length,
  }
}

// ── Step 2: placing the new photos on their days ─────────────────────────────

/** A new photo page as it will be inserted (its id is made here, so the preview and the write agree). */
export interface NewPage {
  item: BookItem
  day: string
  rows: BookPhotoRow[]
  /** Placed after this item instead of after everything on its day, so a page next to it stays as it is. */
  movedAfter: string | null
  /** How the pairing changed it: its last page split in two (`split`), or this is a day's extra page at the end of the book (`end`). */
  paired?: 'split' | 'end'
}

/**
 * Keep my existing pages as they are: new pages go in pairs, so every
 * existing page keeps its side. When a day needs an odd number of pages:
 * 'split' splits its last new page in two (the photos stay on their day;
 * a page with one photo cannot be split, so that page goes to the end), or
 * 'end' puts the extra page at the end of the book, after every existing
 * page (only the page rule's blank pages follow it).
 */
export type OddPages = 'split' | 'end'

export interface AttachPlan {
  itemId: string
  day: string
  rows: BookPhotoRow[]
  before: Pick<BookItem, 'photo_ids' | 'hero_photo_id'>
}

export interface LockPlan {
  itemId: string
  /** What the lock writes, and the fields as they were (for Undo). */
  patch: Partial<BookItem>
  before: Partial<BookItem>
}

export interface PlacementPlan {
  keep: boolean
  pages: NewPage[]
  attach: AttachPlan[]
  /** Existing items whose automatic layout is kept by pinning it (Keep my existing pages as they are). */
  locks: LockPlan[]
  /** Existing items moved to a new sort_key only to make room (no order change). */
  moves: { id: string; from: number; to: number }[]
  /** Existing items whose printed pages change (beyond their page numbers). */
  changed: string[]
  /** With the switch on: changes that could not be avoided (should be empty). */
  unresolved: string[]
  /** The book after the change, for the preview's thumbnails. */
  after: Pagination | null
  /** Existing pages whose number moves, and the first of them (old number). */
  renumbered: number
  firstRenumbered: number | null
  /** Photos with no capture time: they stay in the tray. */
  undated: number
  /** Existing pages that move to the other side of the spread (an odd number of new pages before them): their binding margin mirrors. None with the switch on, unless pairing could not be done. */
  sideFlips: number
  /** How odd runs of new pages were paired (switch on). */
  odd: OddPages
  /** Days whose last new page was split in two, and days with an extra page at the end of the book. */
  pairedSplit: string[]
  pairedEnd: string[]
  /**
   * With the switch on: the cover photos to pin in cover_choice, because the
   * automatic ones (the first and last days with photos) would change. Null
   * when nothing changes.
   */
  coverPin: { photo_id?: string; back_photo_id?: string } | null
}

/** The cover photos as they print, and whether each is automatic. */
export interface CoverIds {
  front: string | null
  back: string | null
  autoFront: boolean
  autoBack: boolean
}

/** A page as it prints, without where it sits (its number and side): the check that an existing page is unchanged. */
export function pageSignature(p: BookPage): string {
  return JSON.stringify(p, (k, v) => (k === 'number' || k === 'side' ? undefined : v instanceof Map ? [...v.entries()] : v instanceof Set ? [...v] : v))
}

function itemPages(p: Pagination, id: string): BookPage[] {
  return (p.pagesByItem.get(id) ?? []).map((n) => p.pages[n - 1]).filter((x): x is BookPage => !!x)
}

function itemSig(p: Pagination, id: string): string {
  return itemPages(p, id).map(pageSignature).join('\n')
}

function emptyItem(bookId: string, id: string, day: string, key: number, rows: BookPhotoRow[], userId: string | null): BookItem {
  const photo_ids = rows.map((r) => ({ photo_id: bookPhotoKey(r.id) }))
  return {
    id,
    book_id: bookId,
    entry_id: null,
    sort_key: key,
    kind: 'custom',
    custom_style: 'page',
    custom_date: day,
    custom_title: null,
    custom_show_date: true,
    added_by_hand: false,
    custom_author: 'none',
    custom_body: null,
    included: true,
    done: false,
    split_authors: false,
    hero_photo_id: null,
    photo_ids,
    hidden_text: [],
    text_copy: [],
    page_layouts: [],
    page_breaks: [],
    seg_captions: [],
    photo_sizes: [],
    page_colors: [],
    left_out: [],
    combine: null,
    heading_title: null,
    heading_date: null,
    heading_hide_date: false,
    heading_source_hash: null,
    layout_override: null,
    caption_override: null,
    pin_side: null,
    updated_by: userId,
    updated_at: new Date(0).toISOString(),
  }
}

/** An entry a day's photos may join (switch off): it prints, and no layout was picked by hand or locked on it. */
export function canJoin(item: BookItem): boolean {
  return item.kind === 'entry' && item.included && !item.layout_override && (item.page_layouts ?? []).length === 0 && !(item.photo_ids ?? []).some((s) => s.page != null)
}

function applyKey(list: BookItem[], id: string, kp: KeyPlan, moves: Map<string, { from: number; to: number }>): BookItem[] {
  const next = list.map((i) => {
    const m = kp.moves.find((x) => x.id === i.id)
    if (!m) return i
    const prev = moves.get(i.id)
    moves.set(i.id, { from: prev?.from ?? i.sort_key, to: m.sort_key })
    return { ...i, sort_key: m.sort_key }
  })
  return next.map((i) => (i.id === id ? { ...i, sort_key: kp.key } : i))
}

/** The items that print on the same pages as `id` (a quiet pair, combined days), with it: a new page must not land among them. */
function groupOf(p: Pagination, id: string): Set<string> {
  const out = new Set([id])
  for (const g of p.combined.values()) if (g.members.includes(id) || g.days.includes(id)) for (const m of g.members) out.add(m)
  for (const pg of itemPages(p, id)) for (const x of pg.itemIds) out.add(x)
  return out
}

export interface PlaceInput {
  bookId: string
  items: BookItem[]
  /** The new photos to place (from the tray). */
  rows: BookPhotoRow[]
  /** Each item's day ("yyyy-MM-dd"): entries by their journal date, custom pages by custom_date. */
  dayOfItem: Map<string, string>
  keep: boolean
  userId: string | null
  /** The book laid out with these items (the existing ones and new ones), or null when it cannot be yet. */
  simulate: (items: BookItem[]) => Pagination | null
  /** Ids for the new pages (crypto.randomUUID in the app; fixed in tests). */
  newId: () => string
  /** The cover photos with these items (coverPhotos()); without it the covers are not checked. */
  covers?: (items: BookItem[]) => CoverIds
  /** How a day that needs an odd number of new pages is paired (switch on). Default 'split'. */
  odd?: OddPages
}

/** `n` items in `parts` groups as even as possible, larger first, in order. */
function evenParts<T>(list: T[], parts: number): T[][] {
  const out: T[][] = []
  let at = 0
  for (let k = 0; k < parts; k++) {
    const size = Math.floor(list.length / parts) + (k < list.length % parts ? 1 : 0)
    out.push(list.slice(at, at + size))
    at += size
  }
  return out
}

/** The item with its photos placed by hand on these pages, in order (page 0, 1, ...). */
function onPages(item: BookItem, groups: string[][]): BookItem {
  const photo_ids = groups.flatMap((g, k) => g.map((photo_id) => ({ photo_id, page: k })))
  return { ...item, photo_ids, hero_photo_id: heroIdFor(photo_ids) }
}

/**
 * Runs of new pages (pages that print only new items) that an existing page
 * follows, with an odd length: each would put every page after it on the
 * other side. A run that only blank pages follow (the end of the book) is
 * fine.
 */
export function oddRuns(p: Pagination, newIds: Set<string>): { items: string[]; pages: BookPage[] }[] {
  const out: { items: string[]; pages: BookPage[] }[] = []
  const isNew = (pg: BookPage) => pg.itemIds.length > 0 && pg.itemIds.every((id) => newIds.has(id))
  let run: BookPage[] = []
  const close = (k: number) => {
    if (run.length % 2 === 1 && p.pages.slice(k).some((pg) => pg.kind !== 'blank')) {
      out.push({ items: [...new Set(run.flatMap((pg) => pg.itemIds))], pages: run })
    }
    run = []
  }
  p.pages.forEach((pg, k) => {
    if (isNew(pg)) run.push(pg)
    else if (run.length) close(k)
  })
  if (run.length) close(p.pages.length)
  return out
}

/**
 * Where the new photos go, and exactly what that changes.
 *
 * One group per capture day. With `keep` (Keep my existing pages as they
 * are): every group becomes new photo pages after everything on its day,
 * never joining an existing page. Then the book is laid out with them and
 * every existing item's printed pages are compared with before (pageSignature:
 * everything but the page's number and side). Two kinds of change are
 * undone before anything is written: an automatic layout that would change
 * (the rule that two pages in a row never get the same automatic layout) is
 * pinned with Lock's patch; a page that would join or split a page shared by
 * days (a quiet pair, combined days, a photo page that joins its day) is
 * moved after that group. Repeated until nothing existing changes (or it
 * gives up: `unresolved`).
 *
 * Without `keep`: a day with a journal entry that can take photos (canJoin:
 * it prints and has no layout picked by hand or lock) gets them on its
 * page, as Import does; other days get new photo pages; the entries that
 * gain photos re-flow, and `changed` lists every existing item whose pages
 * change.
 */
export function planPlacement(input: PlaceInput): PlacementPlan {
  const { bookId, keep, userId } = input
  const dated = input.rows
    .map((row) => ({ key: row.id, takenAt: wallTimeOf(row.taken_at), row }))
    .filter((p) => !!p.takenAt)
  const groups = groupByDay(dated, null)
  const before = input.simulate(input.items)
  let cur = [...input.items]
  const moves = new Map<string, { from: number; to: number }>()
  const pages: NewPage[] = []
  const attach: AttachPlan[] = []
  for (const g of groups) {
    const rows = g.photos.map((p) => p.row)
    const entry = keep ? undefined : cur.find((i) => i.kind === 'entry' && input.dayOfItem.get(i.id) === g.day && canJoin(i))
    if (entry) {
      const added = rows.map((r) => ({ photo_id: bookPhotoKey(r.id) }))
      const photo_ids = appendPhotoSlots(entry.photo_ids, added)
      attach.push({ itemId: entry.id, day: g.day, rows, before: { photo_ids: entry.photo_ids, hero_photo_id: entry.hero_photo_id } })
      cur = cur.map((i) => (i.id === entry.id ? { ...i, photo_ids, hero_photo_id: heroIdFor(photo_ids) } : i))
      continue
    }
    const id = input.newId()
    const kp = keyForDate(cur, '', g.day)
    const item = emptyItem(bookId, id, g.day, kp.key, rows, userId)
    cur = applyKey([...cur, item], id, kp, moves)
    pages.push({ item, day: g.day, rows, movedAfter: null })
  }

  const newIds = new Set(pages.map((p) => p.item.id))
  const existing = input.items.map((i) => i.id)
  const locks = new Map<string, LockPlan>()
  let after = input.simulate(cur)
  const changedIn = (a: Pagination | null) => (before && a ? existing.filter((id) => itemSig(before, id) !== itemSig(a, id)) : [])
  let changed = changedIn(after)

  const odd: OddPages = input.odd ?? 'split'
  const pairedSplit: string[] = []
  const pairedEnd: string[] = []
  if (keep && before) {
    const tries = new Map<string, number>()
    for (let round = 0; round < 60 && after && (changed.length > 0 || oddRuns(after, newIds).length > 0); round++) {
      let progress = false
      if (changed.length === 0) {
        // Every existing page prints as before: now pair the new pages, so none changes side.
        const run = oddRuns(after, newIds)[0]
        const last = run.pages[run.pages.length - 1]
        const id = last.itemIds[last.itemIds.length - 1]
        const item = cur.find((i) => i.id === id)!
        const mine = itemPages(after, id)
        // Each page's photos in the item's own order (a page arranged to fit prints them in another).
        const slotAt = new Map(item.photo_ids.map((s, k) => [s.photo_id, k]))
        const groups = mine.map((pg) => [...pg.photoIds].sort((a, b) => (slotAt.get(a) ?? 0) - (slotAt.get(b) ?? 0)))
        const all = groups.flat()
        const page = pages.find((p) => p.item.id === id)!
        if (odd === 'split' && all.length >= groups.length + 1 && page.paired !== 'end') {
          // One more page from the same photos: the last page split in two, the others as they are.
          const lastPhotos = groups[groups.length - 1]
          const next = lastPhotos.length >= 2 ? [...groups.slice(0, -1), ...evenParts(lastPhotos, 2)] : evenParts(all, groups.length + 1)
          cur = cur.map((i) => (i.id === id ? onPages(item, next) : i))
          page.paired = 'split'
          if (!pairedSplit.includes(page.day)) pairedSplit.push(page.day)
        } else {
          // The last page goes to the end of the book, after every existing page.
          const lastPhotos = groups[groups.length - 1]
          const endKey = Math.max(...cur.map((i) => i.sort_key)) + DAY_SORT_SPAN
          if (groups.length === 1) {
            if (page.paired === 'end') break
            cur = cur.map((i) => (i.id === id ? { ...i, sort_key: endKey } : i))
            page.paired = 'end'
            page.movedAfter = null
          } else {
            cur = cur.map((i) => (i.id === id ? onPages(item, groups.slice(0, -1)) : i))
            const rows = page.rows.filter((r) => lastPhotos.includes(bookPhotoKey(r.id)))
            page.rows = page.rows.filter((r) => !lastPhotos.includes(bookPhotoKey(r.id)))
            const nid = input.newId()
            const extra = onPages(emptyItem(bookId, nid, page.day, endKey, rows, userId), [lastPhotos])
            cur = [...cur, extra]
            newIds.add(nid)
            pages.push({ item: extra, day: page.day, rows, movedAfter: null, paired: 'end' })
          }
          if (!pairedEnd.includes(page.day)) pairedEnd.push(page.day)
        }
        after = input.simulate(cur)
        changed = changedIn(after)
        continue
      }
      for (const id of changed) {
        const was = itemPages(before, id)
        const now = itemPages(after, id)
        const item = cur.find((i) => i.id === id)!
        const samePlaces =
          was.length === now.length && was.every((p, k) => p.photoIds.join() === now[k].photoIds.join() && p.itemIds.join() === now[k].itemIds.join())
        if (samePlaces) {
          // Only the automatic layouts moved: pin the ones it printed before (Lock), unless already pinned.
          let patched: BookItem = item
          let patch: Partial<BookItem> = {}
          const state = before.layoutsByItem.get(id)
          for (let k = 0; k < was.length; k++) {
            if (was[k].layout === now[k].layout) continue
            const ls = lockState(was[k], patched, state)
            if (!ls.can || ls.locked) continue
            const p = lockPatch(patched, was[k], state)
            patch = { ...patch, ...p }
            patched = { ...patched, ...p }
          }
          if (Object.keys(patch).length > 0) {
            const orig = input.items.find((i) => i.id === id)!
            const prev = locks.get(id)
            const b: Partial<BookItem> = { ...(prev?.before ?? {}) }
            for (const k of Object.keys(patch) as (keyof BookItem)[]) if (!(k in b)) (b as Record<string, unknown>)[k] = orig[k]
            locks.set(id, { itemId: id, patch: { ...(prev?.patch ?? {}), ...patch }, before: b })
            cur = cur.map((i) => (i.id === id ? patched : i))
            progress = true
            continue
          }
        }
        // A new page landed among days that share pages (or broke them up): move the nearest new page after them.
        const sorted = [...cur].sort((a, b) => a.sort_key - b.sort_key)
        const group = groupOf(before, id)
        const idxs = sorted.map((i, k) => (group.has(i.id) ? k : -1)).filter((k) => k >= 0)
        const lo = Math.min(...idxs)
        const hi = Math.max(...idxs)
        let best: { at: number; d: number } | null = null
        for (let k = 0; k < sorted.length; k++) {
          if (!newIds.has(sorted[k].id) || (tries.get(sorted[k].id) ?? 0) > 6) continue
          const d = k < lo ? lo - k : k > hi ? k - hi : 0
          if (d <= 2 && (!best || d < best.d)) best = { at: k, d }
        }
        if (!best) continue
        const np = sorted[best.at]
        const lastOfGroup = sorted[hi].id === np.id ? sorted[hi - 1] : sorted[hi]
        // Past the group and any new pages already right after it.
        let anchor = lastOfGroup
        for (let k = sorted.indexOf(lastOfGroup) + 1; k < sorted.length && newIds.has(sorted[k].id) && sorted[k].id !== np.id; k++) anchor = sorted[k]
        const kp = placeKey(cur.filter((i) => i.id !== np.id), { at: 'after', itemId: anchor.id })
        cur = applyKey(cur, np.id, kp, moves)
        tries.set(np.id, (tries.get(np.id) ?? 0) + 1)
        const page = pages.find((p) => p.item.id === np.id)!
        page.movedAfter = anchor.id
        progress = true
      }
      if (!progress) break
      after = input.simulate(cur)
      changed = changedIn(after)
    }
  }

  for (const p of pages) p.item = cur.find((i) => i.id === p.item.id) ?? p.item
  // In the order they print.
  pages.sort((a, b) => a.item.sort_key - b.item.sort_key)
  const lockIds = new Set(locks.keys())
  // A lock changes no printed page; an attached entry is a change on purpose (listed apart).
  const attachIds = new Set(attach.map((a) => a.itemId))
  const changedOut = changed.filter((id) => !attachIds.has(id))
  let renumbered = 0
  let sideFlips = 0
  let firstRenumbered: number | null = null
  if (before && after) {
    for (const id of existing) {
      const a = before.pagesByItem.get(id) ?? []
      const b = after.pagesByItem.get(id) ?? []
      a.forEach((n, k) => {
        if (b[k] !== undefined && b[k] !== n) {
          renumbered++
          if (firstRenumbered === null || n < firstRenumbered) firstRenumbered = n
          if (before.pages[n - 1]?.side !== after.pages[b[k] - 1]?.side) sideFlips++
        }
      })
    }
  }
  let coverPin: PlacementPlan['coverPin'] = null
  if (keep && input.covers) {
    const was = input.covers(input.items)
    const now = input.covers(cur)
    const pin: { photo_id?: string; back_photo_id?: string } = {}
    if (was.autoFront && was.front && now.front !== was.front) pin.photo_id = was.front
    if (was.autoBack && was.back && now.back !== was.back) pin.back_photo_id = was.back
    if (pin.photo_id || pin.back_photo_id) coverPin = pin
  }
  return {
    keep,
    pages,
    attach,
    locks: [...locks.values()].filter((l) => lockIds.has(l.itemId)),
    moves: [...moves.entries()].filter(([id]) => !newIds.has(id)).map(([id, m]) => ({ id, ...m })),
    changed: changedOut,
    unresolved: keep ? changedOut : [],
    after,
    renumbered,
    firstRenumbered,
    undated: input.rows.length - dated.length,
    sideFlips,
    odd,
    pairedSplit,
    pairedEnd,
    coverPin,
  }
}

/** "Adds 14 photos: 3 new photo pages, 2 journal entries' pages gain photos. 1 page keeps its layout (pinned). Pages from 34 on move 3 later." */
export function placementLine(p: PlacementPlan): string {
  const photos = p.pages.reduce((n, x) => n + x.rows.length, 0) + p.attach.reduce((n, x) => n + x.rows.length, 0)
  if (photos === 0) return p.undated ? `Nothing to place: ${plural(p.undated, 'photo')} with no capture date stay in the tray.` : 'Nothing to place.'
  const parts = [
    p.pages.length ? `${plural(p.pages.length, 'new photo page')}` : '',
    p.attach.length ? `${plural(p.attach.length, "journal entry's page", "journal entries' pages")} gain photos` : '',
  ].filter(Boolean)
  let s = `Places ${plural(photos, 'photo')}: ${parts.join(', ')}.`
  if (p.keep) s += p.unresolved.length ? ` ${plural(p.unresolved.length, 'existing entry', 'existing entries')} would still change.` : ' No existing page changes.'
  else if (p.changed.length) s += ` ${plural(p.changed.length, 'other existing entry', 'other existing entries')} re-flow.`
  if (p.locks.length) s += ` ${p.locks.length === 1 ? '1 entry keeps its layout' : `${p.locks.length} entries keep their layouts`} by locking ${p.locks.length === 1 ? 'it' : 'them'}.`
  if (p.renumbered && p.firstRenumbered !== null) s += ` Pages from ${p.firstRenumbered} on get new numbers.`
  if (p.coverPin) s += ' The cover photos stay as they are (pinned).'
  if (p.keep && (p.pairedSplit.length || p.pairedEnd.length)) s += ' New pages go in pairs, so every existing page keeps its side.'
  if (p.undated) s += ` ${plural(p.undated, 'photo')} with no capture date stay in the tray.`
  return s
}

/** The day a photo would go on, or null. */
export function photoDay(row: Pick<BookPhotoRow, 'taken_at'>): string | null {
  const w = wallTimeOf(row.taken_at)
  return w ? dayOf(w) : null
}
