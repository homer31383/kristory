/**
 * Photo-only covers (src/book/coverLook.ts): the photo's strength per cover
 * style up to 100, the text switches and what goes with them, decoration,
 * the scrim, the contrast check, face centering for a strong photo, the
 * cover DPI and bleed lines in Book check, and that a book using none of it
 * keeps its covers' data and markup. Run with `npm test`.
 */
import './dom-shim'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import * as model from '../src/book/model'
import { paginate } from '../src/book/paginate'
import { buildCoverData, coverLook, storedLook } from '../src/book/cover'
import { coverDraw, photoLayers, spotContrast, coverTextSpots, STRENGTH_DEFAULT } from '../src/book/coverLook'
import { bookChecks } from '../src/book/checks'
import { versionBook, MASTER } from '../src/book/versions'
import { BookCoverView } from '../src/book/layouts'
import { THEMES, DEFAULT_THEME } from '../src/book/tokens'
import type { Book, BookCoverChoice, BookItem } from '../src/types'
import { makeFixture, viewsOf } from './fixture'

async function covers(choice: BookCoverChoice | null, over: Partial<Book> = {}, edit?: (items: BookItem[]) => BookItem[]) {
  const f = makeFixture({ cover_choice: choice, ...over } as Partial<Book>)
  if (edit) f.items = edit(f.items)
  const views = await viewsOf(f, model)
  const pag = paginate(f.book, views, null, null)
  return { f, views, pag, ...buildCoverData(f.book, views, f.photoById, pag) }
}
const render = (c: Awaited<ReturnType<typeof covers>>, which: 'front' | 'back', style: 'a' | 'b') =>
  renderToStaticMarkup(<BookCoverView which={which} style={style} cover={c.cover} />)
const ALL_FRONT = ['title', 'subtitle', 'date', 'byline'] as const

test('the stored look keeps the new keys and leaves defaults out', () => {
  assert.equal(storedLook(coverLook(undefined)), undefined)
  const l = coverLook({ a_strength: 100, text_off: ['title', 'bogus' as never, 'title'], decor_off: true, scrim_off: true, strength: 100 })
  assert.deepEqual(l.textOff, ['title'])
  assert.deepEqual(storedLook(l), { strength: 100, a_strength: 100, text_off: ['title'], decor_off: true, scrim_off: true })
  // The old 60 is no longer the most: 100 is.
  assert.equal(coverLook({ strength: 140 }).strength, 100)
})

test('the photo layers: style B faint to 60, then in color; style A in color from 0', () => {
  assert.deepEqual(photoLayers('b', 15), { faint: 0.15, color: 0 })
  assert.deepEqual(photoLayers('b', 60), { faint: 0.6, color: 0 })
  assert.deepEqual(photoLayers('b', 80), { faint: 0.6, color: 0.5 })
  assert.deepEqual(photoLayers('b', 100), { faint: 0, color: 1 })
  assert.deepEqual(photoLayers('a', 0), { faint: 0, color: 0 })
  assert.deepEqual(photoLayers('a', 45), { faint: 0, color: 0.45 })
  assert.deepEqual(STRENGTH_DEFAULT, { a: 0, b: 15 })
})

test('a book that uses none of it: no new keys on its cover data, and A prints no photo', async () => {
  const c = await covers({ front: { strength: 40 } })
  assert.equal(c.cover.frontSide, undefined)
  assert.equal(c.cover.backSide, undefined)
  for (const which of ['front', 'back'] as const) {
    assert.ok(!render(c, which, 'a').includes('<img'))
    assert.ok(!render(c, which, 'b').includes('data-cover-scrim'))
    assert.ok(!render(c, which, 'b').includes('data-cover-photo'))
  }
})

test('photo only on cover B: the photo in full, no words, glow, swash or sprigs', async () => {
  const c = await covers({ front: { strength: 100, text_off: [...ALL_FRONT], decor_off: true } }, { subtitle: 'Summer' })
  const h = render(c, 'front', 'b')
  assert.ok(h.includes('data-cover-photo="color"'))
  assert.ok(!h.includes('grayscale(1)'), 'the faint layer is left out at 100')
  assert.ok(!h.includes('ellipse 58% 50%'), 'the glow goes with the words')
  assert.ok(!h.includes('bk-sprig') && !h.includes('<svg aria-hidden="true" viewBox="0 0 24'), 'no sprigs')
  assert.equal((h.match(/visibility:hidden/g) ?? []).length >= 4, true)
  assert.ok(!h.includes('data-cover-scrim'))
  // The back keeps its design.
  assert.equal(c.cover.backSide, undefined)
})

test('the scrim: on behind the words over a strong photo, off by its switch, never at the faint look', async () => {
  const strong = await covers({ front: { strength: 100 } })
  assert.ok(render(strong, 'front', 'b').includes('data-cover-scrim'))
  const off = await covers({ front: { strength: 100, scrim_off: true } })
  assert.ok(!render(off, 'front', 'b').includes('data-cover-scrim'))
  const faint = await covers({ front: { strength: 60, decor_off: true } })
  assert.ok(!render(faint, 'front', 'b').includes('data-cover-scrim'))
  // A at 100 with its words: the photo, the scrim, the frame.
  const a = await covers({ front: { a_strength: 100 } })
  const h = render(a, 'front', 'a')
  assert.ok(h.includes('data-cover-photo="color"') && h.includes('data-cover-scrim'))
  assert.equal(coverDraw('a', 'front', 15, a.cover.frontSide, true).scrim, 'dark')
})

test('cover A photo only: no frame, no dots, no words', async () => {
  const c = await covers({ back: { a_strength: 100, text_off: ['quote', 'title', 'byline'], decor_off: true } })
  const h = render(c, 'back', 'a')
  assert.ok(h.includes('data-cover-photo="color"'))
  assert.ok(h.includes('border-color:transparent'))
  assert.ok((h.match(/visibility:hidden/g) ?? []).length >= 4)
})

test('a turned cover photo at full strength prints turned, in color', async () => {
  const c = await covers({ photo_id: 'p1-1', front: { strength: 100 } }, {}, (items) =>
    items.map((i) => (i.id === 'i1' ? { ...i, photo_ids: i.photo_ids.map((s) => ({ ...s, rotate: 90 as const })) } : i)),
  )
  const h = render(c, 'front', 'b')
  assert.ok(/data-cover-photo="color"[^>]*>[^]*rotate\(90deg\)/.test(h) || /rotate\(90deg\)/.test(h))
  assert.ok(!h.includes('mix-blend-mode:luminosity'))
})

test('a strong photo with no focal point set centers on its faces; the faint look does not', async () => {
  const withFace = (f: ReturnType<typeof makeFixture>) => {
    const p = f.photoById.get('p1-1')!
    f.photoById.set('p1-1', { ...p, face: { x: 0.02, y: 0.3, w: 0.1, h: 0.2 } })
  }
  const run = async (strength: number) => {
    const f = makeFixture({ cover_choice: { photo_id: 'p1-1', front: { strength } } } as Partial<Book>)
    withFace(f)
    const views = await viewsOf(f, model)
    return buildCoverData(f.book, views, f.photoById).cover.frontPhoto!
  }
  assert.ok((await run(100)).focalX < 0.5)
  assert.equal((await run(15)).focalX, 0.5)
})

test('contrast: cream words over a white photo are poor; the scrim helps; a dark photo is fine', () => {
  const spot = coverTextSpots('b', 'front', THEMES[DEFAULT_THEME].color).find((s) => s.key === 'date')!
  const white = Array.from({ length: 50 }, () => [1, 1, 1] as [number, number, number])
  const dark = Array.from({ length: 50 }, () => [0.1, 0.1, 0.15] as [number, number, number])
  const k = { style: 'b' as const, base: '#172751', faint: 0, color: 1, glowOn: true, glowColor: '#0B1235', scrim: null }
  const bare = spotContrast(spot, white, k)
  assert.equal(bare.ok, false)
  assert.ok(bare.ratio < 2)
  assert.ok(spotContrast(spot, white, { ...k, scrim: 'dark' }).ratio > bare.ratio)
  assert.equal(spotContrast(spot, dark, k).ok, true)
  // The faint look as designed reads well even over white.
  assert.equal(spotContrast(spot, white, { ...k, faint: 0.15, color: 0 }).ok, true)
})

test('Book check: a strong cover photo under 200 DPI, and the bleed line names the cover', async () => {
  const plain = await covers(null)
  const input = (c: Awaited<ReturnType<typeof covers>>) => ({
    book: c.f.book,
    pagination: c.pag,
    views: c.views,
    measured: true,
    as: MASTER,
    audiences: [],
    photoTags: [],
    itemAudiences: [],
    cover: { cover: c.cover, style: c.style },
  })
  const before = bookChecks(input(plain))
  assert.ok(!before.some((x) => x.kind === 'cover-dpi'))
  assert.ok(!before.some((x) => x.detail?.includes('cover')))
  const full = await covers({ front: { strength: 100, text_off: [...ALL_FRONT], decor_off: true } })
  const list = bookChecks(input(full))
  const dpi = list.find((x) => x.kind === 'cover-dpi')!
  // The fixture's photos are 1600 x 1200 with no print copy: 1200 px over 7 in.
  assert.match(dpi.label, /front cover: 171 DPI/)
  assert.equal(dpi.level, 'check')
  const bleed = list.find((x) => x.kind === 'bleed')!
  assert.match(bleed.detail!, /The front cover prints its photo to the edge, full bleed\./)
})

test('a version keeps the master cover look (read only)', async () => {
  const c = await covers({ front: { strength: 100, text_off: ['title'] } })
  const v = versionBook(c.f.book, 'everyone' as never, [], new Map())
  assert.deepEqual(v.cover_choice?.front, { strength: 100, text_off: ['title'] })
})
