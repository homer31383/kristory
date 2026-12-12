/**
 * Rotate and Straighten (src/book/rotate.ts) and text sizes (060,
 * src/book/textSize.ts): the turned photo every reader sees, the frame
 * covered after a tilt, the layout choice by the turned shape, Replace, Swap
 * and Put back; per-page and book-wide sizes, the 9 pt floor, the limits, the
 * too-long warning, captions, Duplicate and Revert. Run with `npm test`.
 */
import './dom-shim'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import * as model from '../src/book/model'
import { paginate, type BookPage } from '../src/book/paginate'
import { coverScale, turnFace, turnSlot, turnedElement, turnedPhoto, straightenSlot, turnOf } from '../src/book/rotate'
import { putBackReplaced, replaceInItem, swapInItem } from '../src/book/replacePhoto'
import { baseSize, effectiveSize, scaledPx, sizeLimitPages, sizeSpot, withPageSize, withoutKind, remapSizes, sizeChanges, floorPercent, longTextLimit } from '../src/book/textSize'
import { duplicateItemRow } from '../src/book/itemWrites'
import { snapshotOf, changedFields } from '../src/book/editor/baseline'
import { BookPageView } from '../src/book/layouts'
import { buildCoverData } from '../src/book/cover'
import type { Book, BookItem } from '../src/types'
import { makeFixture, viewsOf } from './fixture'

async function laidOut(edit: (items: BookItem[]) => BookItem[] = (x) => x, over: Partial<Book> = {}) {
  const f = makeFixture(over)
  f.items = edit(f.items)
  const views = await viewsOf(f, model)
  return { f, views, pag: paginate(f.book, views, null, null) }
}
const setItem = (id: string, fn: (i: BookItem) => BookItem) => (items: BookItem[]) => items.map((i) => (i.id === id ? fn(i) : i))
const pagesOf = (pag: ReturnType<typeof paginate>, id: string) => pag.pages.filter((p) => p.itemIds[0] === id)
const html = (page: BookPage, f: ReturnType<typeof makeFixture>, views: model.ItemView[]) =>
  renderToStaticMarkup(<BookPageView page={page} cover={buildCoverData(f.book, views, f.photoById).cover} />)

// ── Rotate ───────────────────────────────────────────────────────────────────

test('a turned photo has its turned shape and faces; no turn is the same object', () => {
  const p = { id: 'x', width: 1600, height: 1200, print_width: 3000, print_height: 2250, face: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } } as unknown as model.BookPhoto
  assert.equal(turnedPhoto(p, {}), p)
  assert.equal(turnedPhoto(p, { rotate: 0, straighten: 0 }), p)
  const q = turnedPhoto(p, { rotate: 90 })
  assert.deepEqual([q.width, q.height, q.print_width, q.print_height], [1200, 1600, 2250, 3000])
  assert.deepEqual(q.face, { x: 1 - 0.2 - 0.4, y: 0.1, w: 0.4, h: 0.3 })
  // Four quarter turns bring a face back.
  let f = p.face!
  for (let k = 0; k < 4; k++) f = turnFace(f, 90)
  for (const key of ['x', 'y', 'w', 'h'] as const) assert.ok(Math.abs(f[key] - p.face![key]) < 1e-9)
  // A tilt keeps the shape.
  const t = turnedPhoto(p, { straighten: 4.5 })
  assert.deepEqual([t.width, t.height], [1600, 1200])
  assert.deepEqual(t.turn, { rotate: 0, straighten: 4.5 })
  assert.equal(turnOf({ straighten: 99 })?.straighten, 15, 'tilt is held to 15 degrees')
})

test('a tilted photo is scaled up just enough to cover its frame', () => {
  const frame = { w: 400, h: 300 }
  const box = { x: 0, y: 0, w: 400, h: 300 }
  assert.equal(coverScale(frame, box, 0), 1)
  for (const deg of [0.5, 5, -10, 15]) {
    const s = coverScale(frame, box, deg)
    assert.ok(s > 1)
    // Every frame corner is inside the scaled, turned box (and the scale is no larger than needed).
    const t = (deg * Math.PI) / 180
    const inside = (k: number) =>
      [[0, 0], [400, 0], [0, 300], [400, 300]].every(([px, py]) => {
        const dx = px - 200
        const dy = py - 150
        const lx = dx * Math.cos(t) + dy * Math.sin(t)
        const ly = -dx * Math.sin(t) + dy * Math.cos(t)
        return Math.abs(lx) <= (400 * k) / 2 + 1e-6 && Math.abs(ly) <= (300 * k) / 2 + 1e-6
      })
    assert.ok(inside(s), `covered at ${deg}`)
    assert.ok(!inside(s * 0.99), `not more than needed at ${deg}`)
  }
  const el = turnedElement(frame, { x: -50, y: 0, w: 500, h: 300 }, { rotate: 90, straighten: 0 }, true)
  assert.deepEqual([el.width, el.height], [300, 500], 'the file is drawn unturned, then turned')
  assert.equal(el.transform, 'rotate(90deg)')
})

test('Rotate 90 turns the focal point with the photo, or recentres on faces', () => {
  assert.deepEqual(turnSlot({ photo_id: 'a' }, false), { photo_id: 'a', rotate: 90 })
  assert.deepEqual(turnSlot({ photo_id: 'a', focal_x: 0.2, focal_y: 0.3 }, false), { photo_id: 'a', rotate: 90, focal_x: 0.7, focal_y: 0.2 })
  assert.deepEqual(turnSlot({ photo_id: 'a', rotate: 270, focal_x: 0.2, focal_y: 0.3 }, true), { photo_id: 'a' }, 'back to 0, crop on the faces')
  assert.deepEqual(straightenSlot({ photo_id: 'a', straighten: 3 }, 0), { photo_id: 'a' })
  assert.deepEqual(straightenSlot({ photo_id: 'a' }, 2.26), { photo_id: 'a', straighten: 2.5 })
})

test('a quarter turn re-runs the template choice by shape; pages print the turned photo', async () => {
  const before = await laidOut()
  // Its two landscapes turned: PPLL becomes PPPP.
  const turnAll = setItem('i4', (i) => ({ ...i, photo_ids: i.photo_ids.map((s) => (s.photo_id === 'p4-3' || s.photo_id === 'p4-4' ? { ...s, rotate: 90 } : s)) }))
  const after = await laidOut(turnAll)
  const a = pagesOf(before.pag, 'i4')[0]
  const b = pagesOf(after.pag, 'i4')[0]
  assert.equal(b.photos.filter((p) => p.photo.turn?.rotate === 90).length, 2)
  // PPLL turned is LLPP: each photo's shape flips, and the shape-aware choice runs again.
  for (const q of b.photos) {
    const was = a.photos.find((x) => x.photo.id === q.photo.id)!
    assert.equal(q.photo.width! > q.photo.height!, q.photo.turn ? !(was.photo.width! > was.photo.height!) : was.photo.width! > was.photo.height!)
  }
  assert.ok(b.photos.every((q) => q.photo.height! > q.photo.width!))
  assert.notEqual(b.layout, a.layout)
  const markup = html(b, after.f, after.views)
  assert.match(markup, /rotate\(90deg\)/)
  // Other pages are untouched.
  const other = pagesOf(before.pag, 'i2')[0]
  assert.equal(html(other, before.f, before.views), html(pagesOf(after.pag, 'i2')[0], after.f, after.views))
})

test('a layout picked by hand stays when its photo turns', async () => {
  const pick = setItem('i2', (i) => ({ ...i, layout_override: 'two-authors' }))
  const turned = await laidOut((items) => setItem('i2', (i) => ({ ...i, photo_ids: i.photo_ids.map((s) => ({ ...s, rotate: 90 })) }))(pick(items)))
  assert.equal(pagesOf(turned.pag, 'i2')[0].layout, 'two-authors')
})

test('Replace starts unturned, Put back restores the turn, Swap moves it with the photo', async () => {
  const f = { photo_ids: [{ photo_id: 'a', rotate: 90, straighten: 2 }, { photo_id: 'b' }], photo_sizes: [], page_colors: [], page_sizes: [{ seg: 0, page: 1, photos: ['a'], caption: 120 }] }
  const r = replaceInItem(f, 'a', 'c')
  assert.ok(r.ok)
  const slots = r.ok ? r.patch.photo_ids! : []
  assert.deepEqual(slots[0], { photo_id: 'c', replaced: { photo_id: 'a', rotate: 90, straighten: 2 } })
  assert.deepEqual(r.ok && r.patch.page_sizes, [{ seg: 0, page: 1, photos: ['c'], caption: 120 }], 'a size keyed by photos follows the replacement')
  const back = putBackReplaced({ photo_ids: slots, photo_sizes: [], page_colors: [] }, 'c')!
  assert.deepEqual(back.photo_ids![0], { photo_id: 'a', rotate: 90, straighten: 2 })
  const page = { photoIds: ['a', 'b'] } as BookPage
  const s = swapInItem({ photo_ids: f.photo_ids, photo_sizes: [], page_colors: [] }, page, 'a', 'b')
  assert.ok(s.ok)
  assert.deepEqual(s.ok && s.patch.photo_ids, [{ photo_id: 'b' }, { photo_id: 'a', rotate: 90, straighten: 2 }])
})

test('Duplicate and Revert carry rotation (on the slot) and page sizes', () => {
  const item = { ...makeFixture().items[2], photo_ids: [{ photo_id: 'b:bp1', rotate: 180 }], page_sizes: [{ seg: 0, page: 1, photos: ['b:bp1'], text: 110 }] } as BookItem
  const copy = duplicateItemRow(item, 'book-2', (sl) => sl.map((x) => ({ ...x, photo_id: x.photo_id.replace('bp1', 'bp9') })), null, 'now', 'new')
  assert.deepEqual(copy.photo_ids, [{ photo_id: 'b:bp9', rotate: 180 }])
  assert.deepEqual(copy.page_sizes, [{ seg: 0, page: 1, photos: ['b:bp9'], text: 110 }])
  const turned = { ...item, photo_ids: [{ photo_id: 'b:bp1', rotate: 270 }] }
  assert.deepEqual(changedFields(snapshotOf(item), snapshotOf(turned)), ['photo_ids'])
  const sized = { ...item, page_sizes: [] }
  assert.deepEqual(changedFields(snapshotOf(item), snapshotOf(sized)), ['page_sizes'])
  assert.equal(sizeChanges(item.page_sizes, sized.page_sizes), '1 page text size changed')
  assert.deepEqual(remapSizes([{ seg: 0, page: 0, text: 90 }], (x) => x), [{ seg: 0, page: 0, text: 90 }])
})

// ── Text sizes ───────────────────────────────────────────────────────────────

test('the 9 pt floor and the ranges', () => {
  assert.equal(scaledPx(15, 1), 15)
  assert.equal(scaledPx(15, 0.8), 12)
  assert.equal(scaledPx(13.5, 0.8), 12, 'never under 9 pt (12 px)')
  assert.equal(scaledPx(11, 0.8), 11, 'captions already under 9 pt keep their size')
  assert.equal(scaledPx(11, 1.4), 15.4)
  assert.equal(floorPercent(15, 'text'), 80)
  assert.equal(floorPercent(13.5, 'text'), 90)
  assert.equal(floorPercent(11, 'caption'), 100)
  assert.equal(floorPercent(40, 'caption'), 80)
  assert.equal(baseSize({}, 'text'), 100)
  assert.equal(baseSize({ text_size: 200 }, 'text'), 130)
  assert.equal(effectiveSize(120, 110, 'text'), 130, 'held at the largest')
  assert.equal(effectiveSize(110, 110, 'caption'), 121)
  assert.equal(longTextLimit(180, 1.2), 125)
})

test('a page size changes only that page, and its words continue, never cut', async () => {
  const base = await laidOut()
  const big = await laidOut(setItem('i1', (i) => ({ ...i, page_sizes: [{ seg: 0, page: 0, text: 130 }] })))
  const a = pagesOf(base.pag, 'i1')
  const b = pagesOf(big.pag, 'i1')
  assert.equal(b[0].textSize, 1.3)
  const words = (ps: BookPage[]) => ps.reduce((n, p) => n + p.blocks.reduce((m, x) => m + x.tokens.length, 0), 0)
  assert.equal(words(b), words(a), 'every word still prints')
  // Every other item's pages are the same.
  for (const id of ['i2', 'i3', 'i6', 'i11']) {
    const [x, y] = [pagesOf(base.pag, id)[0], pagesOf(big.pag, id)[0]]
    assert.deepEqual([y.layout, y.textSize, y.blocks], [x.layout, x.textSize, x.blocks])
  }
  assert.match(html(b[0], big.f, big.views), /font-size:19\.5px/)
  // Too long at 130: flagged, with the size that fits; Continue takes the flag away.
  if (b.length > a.length) {
    assert.ok(b[0].sizeLong, 'the warning')
    assert.ok(big.pag.flagsByItem.get('i1')!.some((x) => x.kind === 'size-long' && x.severity === 'hard'))
    const cont = await laidOut(setItem('i1', (i) => ({ ...i, page_sizes: [{ seg: 0, page: 0, text: 130, cont: true }] })))
    assert.equal(pagesOf(cont.pag, 'i1')[0].sizeLong, undefined)
    assert.equal(words(pagesOf(cont.pag, 'i1')), words(a))
  }
})

test('the book base sizes every page; a page with its own size stays relative and is held at the limit', async () => {
  const base = await laidOut(setItem('i1', (i) => ({ ...i, page_sizes: [{ seg: 0, page: 0, text: 120 }] })), { text_size: 120 })
  const textPages = base.pag.pages.filter((p) => p.blocks.length > 0 && p.itemIds[0] !== 'i1')
  assert.ok(textPages.length > 0 && textPages.every((p) => p.textSize === 1.2))
  // 120 x 120 = 144: held at 130, and listed.
  assert.equal(pagesOf(base.pag, 'i1')[0].textSize, 1.3)
  assert.deepEqual(sizeLimitPages(base.f.book, base.views, base.pag.pages), [pagesOf(base.pag, 'i1')[0].number])
})

test('caption sizes: larger captions grow in their line, smaller ones stop at 9 pt', async () => {
  const big = await laidOut((x) => x, { caption_size: 140 })
  const page = pagesOf(big.pag, 'i3').find((p) => p.photos.some((q) => q.caption))!
  assert.equal(page.captionSize, 1.4)
  assert.match(html(page, big.f, big.views), /font-size:15\.4px/)
  const small = await laidOut((x) => x, { caption_size: 80 })
  const sp = pagesOf(small.pag, 'i3').find((p) => p.photos.some((q) => q.caption))!
  assert.equal(sp.captionSize, 0.8)
  assert.match(html(sp, small.f, small.views), /font-size:11px/)
})

test('withPageSize stores the size relative to the base, and Clear takes it away', async () => {
  const { f, pag } = await laidOut((x) => x, { text_size: 110 })
  const page = pagesOf(pag, 'i1')[0]
  const spot = sizeSpot(page, pag.allByItem)!
  assert.deepEqual(spot.key, { seg: 0, page: 0 })
  const list = withPageSize([], page, spot, f.book, 'text', 121)
  assert.deepEqual(list, [{ seg: 0, page: 0, text: 110 }])
  assert.deepEqual(withPageSize(list, page, spot, f.book, 'text', 110), [], 'the base again: no record')
  assert.deepEqual(withoutKind([{ seg: 0, page: 0, text: 90, caption: 120 }], 'text'), [{ seg: 0, page: 0, caption: 120 }])
})

test('a book with no sizes and no turns prints exactly as before', async () => {
  const a = await laidOut()
  const b = await laidOut((x) => x, { text_size: 100, caption_size: 100 })
  assert.equal(
    a.pag.pages.map((p) => html(p, a.f, a.views)).join(''),
    b.pag.pages.map((p) => html(p, b.f, b.views)).join(''),
  )
  assert.ok(a.pag.pages.every((p) => p.textSize === undefined && p.captionSize === undefined && !p.photos.some((q) => q.photo.turn)))
})
