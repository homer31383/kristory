/**
 * Replace photo and Swap (src/book/replacePhoto.ts), the Revert change list
 * (photoChanges), Duplicate's remap, and the pages a replace or swap makes.
 * Run with `npm test`.
 */
import './dom-shim'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as model from '../src/book/model'
import { paginate } from '../src/book/paginate'
import {
  combineAfterReplace,
  keepingLayout,
  putBackReplaced,
  replaceInItem,
  replaceSummary,
  replacedPhotos,
  swapInItem,
  swapProblem,
} from '../src/book/replacePhoto'
import { photoChanges } from '../src/book/editor/baseline'
import { duplicateItemRow } from '../src/book/itemWrites'
import { placementOf, withoutCrops } from '../src/book/editing'
import type { BookItem } from '../src/types'
import { makeFixture, makeItem, viewsOf } from './fixture'

const base = () =>
  makeItem('x', {
    photo_ids: [
      { photo_id: 'a', focal_x: 0.2, zoom: 0.4, caption: 'Old', time: '09:10', show_time: true, page: 0, seg: 1, bleed: true, keep_order: true },
      { photo_id: 'b', page: 0, seg: 1 },
      { photo_id: 'c', page: 1, seg: 1 },
    ],
    photo_sizes: [{ photos: ['a', 'b'], layout: 'tall-pair', rows: [0.4] }],
    page_colors: [{ seg: 1, page: 1, color: 'navy', photos: ['a', 'b'] }],
  })

test('replace keeps the place and resets the photo values', () => {
  const r = replaceInItem(base(), 'a', 'n')
  assert.ok(r.ok)
  const slot = r.patch.photo_ids![0]
  assert.deepEqual(slot, {
    photo_id: 'n',
    page: 0,
    seg: 1,
    bleed: true,
    keep_order: true,
    replaced: { photo_id: 'a', focal_x: 0.2, zoom: 0.4, caption: 'Old', show_time: true, time: '09:10' },
  })
  assert.equal(r.patch.hero_photo_id, 'n')
  assert.deepEqual(r.patch.photo_sizes![0].photos, ['n', 'b'])
  assert.deepEqual(r.patch.page_colors![0].photos, ['n', 'b'])
})

test('a book photo is never the journal hero', () => {
  const r = replaceInItem(base(), 'a', 'b:row')
  assert.ok(r.ok)
  assert.equal(r.patch.hero_photo_id, null)
})

test('replace refuses photos this item holds, and photos not on a page', () => {
  const item = base()
  const r1 = replaceInItem(item, 'a', 'b')
  assert.equal(r1.ok, false)
  const off = { ...item, photo_ids: [...item.photo_ids, { photo_id: 'z', off: true }] }
  const r2 = replaceInItem(off, 'a', 'z')
  assert.ok(!r2.ok && /Put back/.test(r2.reason))
  const r3 = replaceInItem(off, 'z', 'q')
  assert.equal(r3.ok, false)
  assert.equal(replaceInItem(item, 'a', 'a').ok, false)
})

test('put back restores the slot exactly', () => {
  const item = base()
  const r = replaceInItem(item, 'a', 'n')
  assert.ok(r.ok)
  const after = { ...item, ...r.patch }
  const back = putBackReplaced(after, 'n')
  assert.ok(back)
  assert.deepEqual(back!.photo_ids, item.photo_ids)
  assert.deepEqual(back!.photo_sizes, item.photo_sizes)
  assert.deepEqual(back!.page_colors, item.page_colors)
  // Nothing to put back on a slot that was never replaced.
  assert.equal(putBackReplaced(item, 'b'), null)
})

test('replacing twice keeps the last photo replaced only', () => {
  const r1 = replaceInItem(base(), 'a', 'n')
  assert.ok(r1.ok)
  const r2 = replaceInItem({ ...base(), ...r1.patch }, 'n', 'm')
  assert.ok(r2.ok)
  assert.deepEqual(r2.patch.photo_ids![0].replaced, { photo_id: 'n' })
})

test('replaced photos are listed while the old photo is on no page', () => {
  const r = replaceInItem(base(), 'a', 'n')
  assert.ok(r.ok)
  const x = { ...base(), ...r.patch }
  assert.deepEqual(replacedPhotos([x]).map((e) => e.old.photo_id), ['a'])
  const y = makeItem('y', { photo_ids: [{ photo_id: 'a' }] })
  assert.equal(replacedPhotos([x, y]).length, 0)
})

test('crop edits and placement keep the replaced mark', () => {
  const r = replaceInItem(base(), 'a', 'n')
  assert.ok(r.ok)
  const s = r.patch.photo_ids![0]
  assert.deepEqual(placementOf(s).replaced, s.replaced)
  assert.deepEqual(withoutCrops({ photo_ids: [s] }).photo_ids[0].replaced, s.replaced)
})

test('swap exchanges places; own values travel, bleed stays with the place', () => {
  const item = base()
  const page = { photoIds: ['a', 'b'], arrange: undefined } as never
  const r = swapInItem(item, page, 'a', 'b')
  assert.ok(r.ok)
  const [first, second] = r.patch.photo_ids!
  assert.equal(first.photo_id, 'b')
  assert.equal(first.bleed, true)
  assert.equal(second.photo_id, 'a')
  assert.equal(second.bleed, undefined)
  assert.equal(second.caption, 'Old')
  assert.equal(second.zoom, 0.4)
  assert.deepEqual(r.patch.photo_sizes![0].photos, ['b', 'a'])
  assert.equal(r.patch.hero_photo_id, 'b')
})

test('swap on an arranged page stores the printed order and keeps it', () => {
  const item = makeItem('x', { photo_ids: [{ photo_id: 'a' }, { photo_id: 'b' }, { photo_id: 'c' }] })
  // Printed order c, a, b; swap a and c: printed becomes a, c, b.
  const page = { photoIds: ['c', 'a', 'b'], arrange: 'arranged' } as never
  const r = swapInItem(item, page, 'a', 'c')
  assert.ok(r.ok)
  assert.deepEqual(r.patch.photo_ids!.map((s) => s.photo_id), ['a', 'c', 'b'])
  assert.ok(r.patch.photo_ids!.every((s) => s.keep_order))
})

test('swap problems', () => {
  const page = { photoIds: ['a', 'b'] } as never
  assert.match(swapProblem(page, 'a', 'a', true)!, /another photo/)
  assert.match(swapProblem(page, 'a', 'z', true)!, /another page/)
  assert.match(swapProblem(page, 'a', 'b', false)!, /another day/)
  assert.equal(swapProblem(page, 'a', 'b', true), null)
})

test('Revert lists Replaced photo and Swapped photos', () => {
  const item = base()
  const r = replaceInItem(item, 'a', 'n')
  assert.ok(r.ok)
  assert.equal(photoChanges(item.photo_ids, r.patch.photo_ids!), 'Replaced photo')
  const s = swapInItem(item, { photoIds: ['a', 'b'] } as never, 'a', 'b')
  assert.ok(s.ok)
  assert.equal(photoChanges(item.photo_ids, s.patch.photo_ids!), 'Swapped photos')
  // A plain move is still a move; a real add and remove still read so.
  assert.equal(photoChanges([{ photo_id: 'a' }], [{ photo_id: 'q' }]), '1 photo added, 1 photo removed')
})

test('combined days: picks by hand follow the new photo', () => {
  const c = combineAfterReplace({ with: ['d2'], photos: [{ item: 'd1', photo: 'a' }, { item: 'd2', photo: 'a' }] }, 'd1', 'a', 'n')
  assert.deepEqual(c!.photos, [{ item: 'd1', photo: 'n' }, { item: 'd2', photo: 'a' }])
  assert.equal(combineAfterReplace({ with: ['d2'] }, 'd1', 'a', 'n'), null)
})

test('Duplicate remaps the replaced book photo', () => {
  const item = makeItem('x', { photo_ids: [{ photo_id: 'b:new', replaced: { photo_id: 'b:old', caption: 'c' } }] })
  const remap = (slots: BookItem['photo_ids']) => slots.map((s) => ({ ...s, photo_id: s.photo_id.replace('b:', 'b:copy-') }))
  const row = duplicateItemRow(item, 'book-2', remap, null, '', 'x2')
  assert.equal(row.photo_ids[0].photo_id, 'b:copy-new')
  assert.equal(row.photo_ids[0].replaced!.photo_id, 'b:copy-old')
})

test('summary line: tags do not carry over', () => {
  assert.match(replaceSummary({ oldTags: ["Krista's family"], newTags: [], book: true, elsewhere: false }), /untagged, for everyone/)
  assert.match(replaceSummary({ oldTags: [], newTags: [], book: false, elsewhere: true }), /back with its day.*another page/)
})

// ── On real pages ────────────────────────────────────────────────────────────

async function pagesWith(change: (items: BookItem[]) => BookItem[]) {
  const f = makeFixture()
  f.items = change(f.items)
  // Replacement photos the fixture does not have: a portrait and a landscape.
  f.photoById.set('np', { ...f.photoById.get('p2-1')!, id: 'np', storage_path: 'x/np.jpg' })
  f.photoById.set('nl', { ...f.photoById.get('p1-1')!, id: 'nl', storage_path: 'x/nl.jpg' })
  const views = await viewsOf(f, model)
  return { f, pag: paginate(f.book, views, null, null) }
}

test('replacing on each kind of page keeps layout and page count', async () => {
  const { f, pag } = await pagesWith((x) => x)
  const pageOf = (p: typeof pag, id: string) => p.pages.find((g) => g.photoIds.includes(id))
  // One photo per item of every kind: templates, combined bands, photo-only combined pages, a full photo page.
  for (const target of ['p1-1', 'p2-1', 'p3-2', 'p4-3', 'p5-2', 'p6-4', 'p7-1', 'p9-1', 'p10-2', 'p12-3', 'b:bp1']) {
    const before = pageOf(pag, target)
    assert.ok(before, `${target} prints`)
    const itemId = f.items.find((i) => i.photo_ids.some((s) => s.photo_id === target))!.id
    const { pag: after } = await pagesWith((items) =>
      items.map((i) => {
        if (i.id !== itemId) return i
        const r = replaceInItem(i, target, 'nl')
        assert.ok(r.ok)
        return { ...i, ...r.patch }
      }),
    )
    const now = pageOf(after, 'nl')
    assert.ok(now, `${target}: the new photo prints`)
    assert.equal(now!.number, before!.number, `${target}: same page`)
    assert.equal(now!.photoIds.indexOf('nl'), before!.photoIds.indexOf(target), `${target}: same slot`)
    assert.equal(after.pages.length, pag.pages.length, `${target}: same page count`)
  }
})

test('a swap exchanges the printed places', async () => {
  const { pag } = await pagesWith((x) => x)
  const page = pag.pages.find((g) => g.photoIds.includes('p6-1'))!
  const [a, b] = [page.photoIds[0], page.photoIds[1]]
  const { pag: after } = await pagesWith((items) =>
    items.map((i) => {
      if (i.id !== 'i6') return i
      const r = swapInItem(i, page, a, b)
      assert.ok(r.ok)
      return { ...i, ...r.patch }
    }),
  )
  const now = after.pages.find((g) => g.number === page.number)!
  assert.equal(now.photoIds[0], b)
  assert.equal(now.photoIds[1], a)
})

test('an automatic layout that would change is kept as picked', async () => {
  // Jul 2: a portrait and a landscape on a page with words; a second portrait in place of the landscape changes the automatic layout.
  let pinned = 0
  for (const [itemId, target, fresh] of [['i2', 'p2-2', 'np'], ['i4', 'p4-1', 'nl'], ['i6', 'p6-2', 'nl'], ['i1', 'p1-1', 'np']] as const) {
    const { f, pag } = await pagesWith((x) => x)
    const views = await viewsOf(f, model)
    const item = f.items.find((i) => i.id === itemId)!
    const page = pag.pages.find((g) => g.photoIds.includes(target))!
    const withItem = (changed: BookItem) => paginate(f.book, views.map((v) => (v.item.id === changed.id ? model.withItem(v, changed, f.photoById) : v)), null, null)
    const r = keepingLayout(item, page, pag.layoutsByItem.get(itemId), withItem, (x) => replaceInItem(x, target, fresh), fresh)
    assert.ok(r.ok)
    if (r.pinned) pinned++
    const after = withItem({ ...item, ...r.patch })
    const now = after.pages.find((g) => g.photoIds.includes(fresh))!
    assert.equal(now.layout, page.layout, `${target}: layout kept`)
    assert.equal(now.number, page.number, `${target}: same page`)
  }
  assert.ok(pinned > 0, 'at least one layout had to be kept as picked')
})
