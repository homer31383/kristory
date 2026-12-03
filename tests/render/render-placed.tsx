/**
 * Add photos (057) for the byte-for-byte comparison (scripts/render-compare.mjs):
 * argv[2] 'imported': the fixture with six new photos in the tray (a new
 *   import batch). Every page and cover must be the same as before.
 * argv[2] 'placed': those photos placed with "Keep my existing pages as they
 *   are" on, as the Apply writes it (locks, sort_key moves, new photo pages,
 *   cover photos pinned, new pages in pairs). Each existing page is rendered
 *   on the side it prints on now and with the number it had before (the
 *   number is the only thing that moves), under its old key; new pages
 *   under "new:" keys.
 * This checkout only (the other checkout renders 'base' with render-pages).
 */
import '../dom-shim'
import { renderToStaticMarkup } from 'react-dom/server'
import * as model from '@src/book/model'
import { paginate } from '@src/book/paginate'
import { buildCoverData, coverPhotos } from '@src/book/cover'
import { BookCoverView, BookPageView } from '@src/book/layouts'
import { planPlacement } from '@src/book/addPhotos'
import { paginateItems, viewsFor, type SimulateParts } from '@src/book/simulate'
import type { BookPhotoRow } from '@src/types'
import { makeFixture, viewsOf } from '../fixture'

const variant = process.argv[2] ?? 'imported'
const endBlankKeys: string[] = []
const out: Record<string, string> = {}
const stats = { newPages: 0, sideFlips: 0, sidesChanged: 0, locks: 0, moves: 0, coverPinned: 0, split: 0, toEnd: 0 }
const configs = [
  { edge_safety: 'off', auto_templates: false, arrange_photos: false },
  { edge_safety: 'safe', auto_templates: true, arrange_photos: true },
  { edge_safety: 'strict', auto_templates: true, arrange_photos: false, author_marks: 'badge_colors' },
  { edge_safety: 'safe', auto_templates: true, arrange_photos: true, face_crops: true, show_photo_times: true },
] as const

const row = (id: string, taken_at: string | null, w = 1600, h = 1200): BookPhotoRow => ({
  id, book_id: 'book-1', path: `book/book-1/${id}.jpg`, print_path: null, width: w, height: h, print_width: null, print_height: null,
  taken_at, original_name: `${id}.jpg`, original_size: 1000, content_hash: `hash-${id}`, created_by: null, created_at: '', thumb_path: null,
  import_batch_id: 'batch-1', left_out: false,
})
const NEW = [
  row('n1', '2026-07-01 18:00:00'),
  row('n2', '2026-07-01 18:05:00', 1200, 1600),
  row('n3', '2026-07-07 12:00:00'),
  row('n4', '2026-07-09 12:00:00'),
  row('n5', '2026-07-20 09:00:00'),
  row('n6', null),
]

for (const [n, c] of configs.entries()) {
  const f = makeFixture(c as never)
  f.photoById.set('nl', { ...f.photoById.get('p1-1')!, id: 'nl', storage_path: 'x/nl.jpg' })
  // The import: new rows in the tray, nothing else.
  for (const r of NEW) f.photoById.set(model.bookPhotoKey(r.id), { ...model.bookPhotoAsPhoto(r), entry_date: r.taken_at?.slice(0, 10) ?? '' })
  const views = await viewsOf(f, model)
  const base = paginate(f.book, views, null, null)
  if (variant === 'imported') {
    const { cover } = buildCoverData(f.book, views, f.photoById, base)
    for (const p of base.pages) out[`${n}:page:${p.number}:${p.itemIds.join(',')}`] = renderToStaticMarkup(<BookPageView page={p} cover={cover} />)
    for (const p of base.leftOut) out[`${n}:left:${p.itemIds.join(',')}:${p.layout}`] = renderToStaticMarkup(<BookPageView page={p} cover={cover} />)
    for (const which of ['front', 'back'] as const)
      for (const style of ['a', 'b'] as const) out[`${n}:cover:${which}:${style}`] = renderToStaticMarkup(<BookCoverView which={which} style={style} cover={cover} />)
    continue
  }
  const parts: SimulateParts = { book: f.book, entryById: new Map(f.entries.map((e) => [e.id, e])), photoById: f.photoById, milestoneByEntry: new Map(), bookTrip: null, fit: null }
  const dayOfItem = new Map(views.map((v) => [v.item.id, v.entry.entry_date]))
  let k = 0
  const plan = planPlacement({
    bookId: 'book-1', items: f.items, rows: NEW, dayOfItem, keep: true, userId: null,
    simulate: (it) => paginateItems(parts, it), newId: () => `new-${++k}`,
    covers: (it) => {
      const cp = coverPhotos(f.book.cover_choice, viewsFor(parts, it), f.photoById)
      return { front: cp.front?.id ?? null, back: cp.back?.id ?? null, autoFront: cp.autoFront, autoBack: cp.autoBack }
    },
  })
  if (plan.unresolved.length) throw new Error(`unresolved: ${plan.unresolved.join(',')}`)
  // As writePlacement writes it.
  const items = [
    ...f.items.map((i) => ({ ...i, ...(plan.locks.find((l) => l.itemId === i.id)?.patch ?? {}), sort_key: plan.moves.find((m) => m.id === i.id)?.to ?? i.sort_key })),
    ...plan.pages.map((p) => p.item),
  ]
  const book = plan.coverPin ? { ...f.book, cover_choice: { ...(f.book.cover_choice ?? {}), ...plan.coverPin } } : f.book
  const afterParts = { ...parts, book }
  const afterViews = viewsFor(afterParts, items)
  const after = paginate(book, afterViews, null, null)
  const { cover } = buildCoverData(book, afterViews, f.photoById, after)
  stats.newPages += plan.pages.length
  stats.sideFlips += plan.sideFlips
  stats.locks += plan.locks.length
  stats.moves += plan.moves.length
  if (plan.coverPin) stats.coverPinned++
  stats.split += plan.pairedSplit.length
  stats.toEnd += plan.pairedEnd.length
  const newIds = new Set(plan.pages.map((p) => p.item.id))
  // The page rule's blank pages at the end (after the last page with content) depend on the page count: counted apart.
  const endBlanks = (pg: typeof after) => {
    const lastContent = Math.max(0, ...pg.pages.filter((x) => x.kind !== 'blank').map((x) => x.number))
    return pg.pages.filter((x) => x.kind === 'blank' && x.number > lastContent)
  }
  for (const p of endBlanks(base)) endBlankKeys.push(`${n}:page:${p.number}:`)
  const afterEnd = new Set(endBlanks(after).map((x) => x.number))
  for (const p of after.pages) {
    if (afterEnd.has(p.number)) continue
    if (p.itemIds.some((id) => newIds.has(id))) {
      out[`${n}:new:${p.number}:${p.itemIds.join(',')}`] = renderToStaticMarkup(<BookPageView page={p} cover={cover} />)
      continue
    }
    // The same page before: same items, same place among their pages.
    const id = p.itemIds[0]
    const at = id ? (after.pagesByItem.get(id) ?? []).indexOf(p.number) : -1
    const was = id && at >= 0 ? base.pages[(base.pagesByItem.get(id) ?? [])[at] - 1] : base.pages.find((b) => b.layout === p.layout && b.itemIds.length === 0 && !out[`${n}:page:${b.number}:`])
    const key = was ? `${n}:page:${was.number}:${p.itemIds.join(',')}` : `${n}:extra:${p.number}:${p.itemIds.join(',')}`
    if (was && was.side !== p.side) stats.sidesChanged++
    out[key] = renderToStaticMarkup(<BookPageView page={was ? { ...p, number: was.number } : p} cover={cover} />)
  }
  for (const p of after.leftOut) out[`${n}:left:${p.itemIds.join(',')}:${p.layout}`] = renderToStaticMarkup(<BookPageView page={p} cover={cover} />)
  for (const which of ['front', 'back'] as const)
    for (const style of ['a', 'b'] as const) out[`${n}:cover:${which}:${style}`] = renderToStaticMarkup(<BookCoverView which={which} style={style} cover={cover} />)
}
out.__stats = JSON.stringify(stats)
out.__endBlanks = JSON.stringify(endBlankKeys)
process.stdout.write(JSON.stringify(out))
