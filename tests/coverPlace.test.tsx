/**
 * Moved and sized cover text (src/book/coverPlace.ts, layouts/placed.tsx):
 * the stored record cleaned and kept in cover_choice, the linked pieces per
 * style and side, the transforms, the safe line clamp and the "Too big"
 * check, and that a cover with nothing moved keeps its markup while a moved
 * piece prints a moved and scaled copy. Run with `npm test`.
 */
import './dom-shim'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import * as model from '../src/book/model'
import { paginate } from '../src/book/paginate'
import { buildCoverData, coverLook, remapCoverChoice, storedLook } from '../src/book/cover'
import {
  SAFE_INSET,
  cleanPlace,
  cleanTextPlace,
  clampMove,
  composed,
  fitInside,
  pieceGroups,
  placeInset,
  placeWidth,
  placedCount,
  stepScale,
  transformOf,
  withPlace,
} from '../src/book/coverPlace'
import { versionBook } from '../src/book/versions'
import { BookCoverView } from '../src/book/layouts'
import type { Book, BookCoverChoice } from '../src/types'
import { makeFixture, viewsOf } from './fixture'

async function covers(choice: BookCoverChoice | null) {
  const f = makeFixture({ subtitle: 'Summer at the lake', cover_choice: choice } as Partial<Book>)
  const views = await viewsOf(f, model)
  const pag = paginate(f.book, views, null, null)
  return buildCoverData(f.book, views, f.photoById, pag)
}
const render = (c: Awaited<ReturnType<typeof covers>>, which: 'front' | 'back', style: 'a' | 'b') =>
  renderToStaticMarkup(<BookCoverView which={which} style={style} cover={c.cover} />)

test('a record is cleaned: defaults dropped, moves held to the cover, sizes 50 to 250', () => {
  assert.equal(cleanPlace({ x: 0, y: 0, s: 100 }), undefined)
  assert.deepEqual(cleanPlace({ x: 12.34, y: -500, s: 300 }), { x: 12.3, y: -100, s: 250 })
  assert.deepEqual(cleanPlace({ s: 10 }), { s: 50 })
  assert.deepEqual(cleanPlace({ sep: true }), { sep: true })
  assert.equal(cleanPlace({ x: Number.NaN } as never), undefined)
  assert.equal(cleanTextPlace({ a: { title: {} }, b: {} }), undefined)
  assert.deepEqual(cleanTextPlace({ b: { title: { y: -5 }, nope: { x: 3 } } as never }), { b: { title: { y: -5 } } })
  assert.deepEqual(withPlace(undefined, 'title', { s: 120 }), { title: { s: 120 } })
  assert.equal(withPlace({ title: { s: 120 } }, 'title', { s: 100 }), undefined)
  assert.equal(withPlace({ title: { s: 120 } }, 'title', null), undefined)
  assert.equal(stepScale(100, 1), 105)
  assert.equal(stepScale(250, 1), 250)
  assert.equal(stepScale(52, -1), 50)
  assert.equal(placedCount({ title: { s: 120 }, subtitle: { y: 2 } }), 2)
})

test('stored in cover_choice per side and style, read back, carried by Duplicate', () => {
  const look = coverLook({ strength: 100, text_place: { b: { title: { y: -6, s: 125 } }, a: { byline: { x: 3 } } } })
  assert.deepEqual(look.place, { b: { title: { y: -6, s: 125 } }, a: { byline: { x: 3 } } })
  const stored = storedLook({ ...look, place: { b: { title: { s: 125 } } } })
  assert.deepEqual(stored?.text_place, { b: { title: { s: 125 } } })
  // Nothing moved leaves no key, so an untouched cover stores as before.
  assert.equal(storedLook(coverLook({ strength: 100 }))?.text_place, undefined)
  assert.equal(storedLook(coverLook(undefined)), undefined)
  const choice: BookCoverChoice = { photo_id: 'b:x', front: { text_place: { b: { title: { s: 130 } } } } }
  assert.deepEqual(remapCoverChoice(choice, (id) => (id === 'b:x' ? 'b:y' : id))?.front?.text_place, { b: { title: { s: 130 } } })
})

test('linked pieces per style and side', () => {
  const keys = (g: ReturnType<typeof pieceGroups>) => g.map((x) => [x.key, x.children])
  assert.deepEqual(keys(pieceGroups('b', 'front', { lead: true })), [['title', ['lead', 'initial', 'swash']], ['subtitle', []], ['date', []], ['byline', []]])
  assert.deepEqual(keys(pieceGroups('b', 'front', { lead: false })), [['title', ['initial', 'swash']], ['subtitle', []], ['date', []], ['byline', []]])
  assert.deepEqual(keys(pieceGroups('b', 'front', { script: true })), [['title', ['swash']], ['subtitle', []], ['date', []], ['byline', []]])
  assert.deepEqual(keys(pieceGroups('b', 'back')), [['quote', []], ['title', []], ['byline', []]])
  assert.deepEqual(keys(pieceGroups('a', 'front')).find((g) => g[0] === 'byline'), ['byline', ['dots']])
  assert.deepEqual(keys(pieceGroups('a', 'front')).find((g) => g[0] === 'title'), ['title', ['initial']])
  assert.deepEqual(keys(pieceGroups('a', 'back')).find((g) => g[0] === 'byline'), ['byline', ['dots']])
})

test('transforms: percent of the cover to px, the dots follow the names', () => {
  assert.equal(transformOf(undefined), null)
  assert.deepEqual(transformOf({ x: 10, y: -5, s: 150 }), { dx: 67.2, dy: -33.6, k: 1.5 })
  assert.deepEqual(composed({ x: 10, s: 200 }, undefined), { dx: 67.2, dy: 0, k: 2 })
  assert.deepEqual(composed({ x: 10, s: 200 }, { y: 5, s: 50 }), { dx: 67.2, dy: 33.6, k: 1 })
  assert.equal(composed(undefined, undefined), null)
})

test('the safe line: moves are held at it, a piece too large for it is too big', () => {
  assert.equal(placeInset('safe', true), SAFE_INSET)
  assert.equal(placeInset('strict', true), SAFE_INSET)
  assert.equal(placeInset('off', false), SAFE_INSET)
  // Only a photo-only cover (a strong photo) with Edge safety Off may print to the trim.
  assert.equal(placeInset('off', true), 0)
  assert.equal(placeWidth(24), 624)
  const r = { x: 100, y: 100, w: 200, h: 50 }
  assert.deepEqual(clampMove(r, 5, 5, 24), { dx: 5, dy: 5, held: false })
  const left = clampMove(r, -50, 0, 24)
  assert.equal(left.held, true)
  assert.ok(Math.abs(r.x + (left.dx * 672) / 100 - 24) < 0.7)
  const down = clampMove(r, 0, 100, 0)
  assert.equal(down.held, true)
  assert.ok(Math.abs(r.y + r.h + (down.dy * 672) / 100 - 672) < 0.7)
  assert.deepEqual(fitInside(r, 24), { dx: 0, dy: 0, tooBig: false })
  assert.equal(fitInside({ x: 10, y: 100, w: 100, h: 50 }, 24).dx, 2.1)
  assert.equal(fitInside({ x: 0, y: 0, w: 640, h: 50 }, 24).tooBig, true)
  assert.equal(fitInside({ x: 0, y: 0, w: 640, h: 50 }, 0).tooBig, false)
})

test('nothing moved: every cover renders exactly as with no record', async () => {
  for (const style of ['a', 'b'] as const) {
    const plain = await covers({ style, front: { strength: 100, a_strength: 100 } })
    const empty = await covers({ style, front: { strength: 100, a_strength: 100, text_place: { a: {}, b: { title: { x: 0, s: 100 } } } } })
    for (const which of ['front', 'back'] as const) {
      const html = render(plain, which, style)
      assert.equal(render(empty, which, style), html)
      assert.ok(!html.includes('data-cover-moved'))
      assert.ok(!html.includes('data-cover-piece'))
    }
  }
})

test('a moved piece prints a moved and scaled copy; its original keeps its place, invisible', async () => {
  const c = await covers({ style: 'b', front: { strength: 100, text_place: { b: { title: { y: -6, s: 125 } } } } })
  const html = render(c, 'front', 'b')
  assert.match(html, /data-cover-moved="title"/)
  assert.match(html, /translate\(0px, -40\.32px\) scale\(1\.25\)/)
  assert.match(html, /visibility:hidden/)
  // The copy wraps inside the safe width at its size: 624 / 1.25.
  assert.match(html, /max-width:499px/)
  // The back and style A are untouched by style B's front record.
  const base = await covers({ style: 'b', front: { strength: 100 } })
  assert.equal(render(c, 'back', 'b'), render(base, 'back', 'b'))
  assert.equal(render(c, 'front', 'a'), render(base, 'front', 'a'))
})

test('style A: the dots go with the names; edit separately frees them', async () => {
  const c = await covers({ style: 'a', front: { a_strength: 100, text_place: { a: { byline: { y: 5 } } } } })
  const html = render(c, 'front', 'a')
  assert.match(html, /data-cover-moved="byline"/)
  assert.match(html, /data-cover-moved="dots"/)
  const sep = await covers({ style: 'a', front: { a_strength: 100, text_place: { a: { byline: { y: 5, sep: true }, dots: { x: -10 } } } } })
  assert.match(render(sep, 'front', 'a'), /translate\(-67\.2px, 33\.6px\)/)
})

test('a version prints the master positions', async () => {
  const f = makeFixture({ cover_choice: { style: 'b', front: { strength: 100, text_place: { b: { title: { s: 120 } } } } } } as Partial<Book>)
  const v = versionBook(f.book, 'everyone', [], new Map())
  assert.deepEqual(v.cover_choice?.front?.text_place, { b: { title: { s: 120 } } })
})
