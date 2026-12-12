/**
 * "Title and dedication on one page" (061, src/book/frontMatter.ts): the
 * setting read and stored, the shared page and what it saves, every later
 * page on its side, the fallback when the dedication is too long, page
 * colors and the caption size, a version with no dedication, the check
 * lines and the tap map. Run with `npm test`.
 */
import './dom-shim'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import * as model from '../src/book/model'
import { paginate, type BookPage } from '../src/book/paginate'
import { frontMatterOf, storedFrontMatter, sharedFit, stepBackPercent, ownSize, savesLine } from '../src/book/frontMatter'
import { bookChecks, versionCount } from '../src/book/checks'
import { targetFor } from '../src/book/editor/regions'
import { BookPageView } from '../src/book/layouts'
import { buildCoverData } from '../src/book/cover'
import type { Book } from '../src/types'
import { makeFixture, viewsOf } from './fixture'

const DEDICATION = 'For our little one,\nwho made every page worth writing.'

async function laidOut(over: Partial<Book> = {}) {
  const f = makeFixture({ dedication: DEDICATION, ...over })
  const views = await viewsOf(f, model)
  return { f, views, pag: paginate(f.book, views, null, null) }
}
const sig = (p: BookPage) => `${p.side}|${p.layout}|${p.itemIds.join(',')}|${p.photoIds.join(',')}`
const html = (page: BookPage, f: ReturnType<typeof makeFixture>, views: model.ItemView[]) =>
  renderToStaticMarkup(<BookPageView page={page} cover={buildCoverData(f.book, views, f.photoById).cover} />)

test('the setting reads with its defaults and stores only what differs', () => {
  assert.deepEqual(frontMatterOf(null), { combine: false, color: null, size: undefined })
  assert.deepEqual(frontMatterOf({ front_matter: { combine: true, color: 'white', size: 100 } }), { combine: true, color: null, size: undefined })
  assert.equal(frontMatterOf({ front_matter: { color: 'teal' as never } }).color, null)
  assert.deepEqual(storedFrontMatter({ combine: false, color: null, size: undefined }), {})
  assert.deepEqual(storedFrontMatter({ combine: true, color: 'navy', size: 90 }), { combine: true, color: 'navy', size: 90 })
  assert.equal(ownSize(100, 100), undefined)
  assert.equal(ownSize(120, 90), 75)
  assert.equal(savesLine(1), 'Saves 1 page')
  assert.equal(savesLine(2), 'Saves 2 pages')
})

test('off: the book is as before, and says what sharing the page would save', async () => {
  const { pag } = await laidOut()
  assert.deepEqual(pag.pages.slice(0, 3).map((p) => p.layout), ['title', 'blank', 'dedication'])
  assert.equal(pag.frontMatter?.on, false)
  assert.equal(pag.frontMatter?.combined, false)
  assert.equal(pag.frontMatter?.saves, 2)
  const none = await laidOut({ dedication: null })
  assert.equal(none.pag.frontMatter, undefined)
})

test('on: one page in the title page\'s place, two pages saved, every later page on its side', async () => {
  const off = await laidOut()
  const on = await laidOut({ front_matter: { combine: true } })
  assert.equal(on.pag.pages[0].layout, 'title-dedication')
  assert.equal(on.pag.pages[0].kind, 'title')
  assert.ok(!on.pag.pages.some((p) => p.layout === 'dedication'))
  assert.equal(on.pag.pages.length, off.pag.pages.length - 2)
  assert.equal(on.pag.frontMatter?.combined, true)
  assert.equal(on.pag.frontMatter?.saves, 2)
  // Every page after the front matter is the same, on the same side, two numbers earlier.
  const before = off.pag.pages.slice(3).filter((p) => !p.auto || p.kind !== 'blank')
  const after = on.pag.pages.slice(1).filter((p) => !p.auto || p.kind !== 'blank')
  assert.deepEqual(after.map(sig), before.map(sig))
  for (let i = 0; i < after.length; i++) assert.equal(after[i].number, before[i].number - 2)
})

test('the page rule counts the saved pages: a multiple of 4 may save fewer', async () => {
  const off = await laidOut({ page_multiple: 4 })
  const on = await laidOut({ page_multiple: 4, front_matter: { combine: true } })
  assert.equal(on.pag.pages.length % 4, 0)
  assert.equal(on.pag.frontMatter?.saves, off.pag.pages.length - on.pag.pages.length)
  assert.equal(off.pag.frontMatter?.saves, off.pag.pages.length - on.pag.pages.length)
})

test('a dedication too long to share the page keeps the separate pages, with a step back', async () => {
  const base = { title: 'The Kristory', subtitle: '', dateLine: 'July 2026', byline: 'Chris & Krista' }
  // The shortest dedication that no longer fits at 100% but fits a step back.
  let long = ''
  for (let n = 40; n < 200 && !long; n++) {
    const d = Array.from({ length: n }, (_, i) => `word${i % 9}`).join(' ')
    if (!sharedFit({ ...base, dedication: d }, 100).fits && stepBackPercent({ ...base, dedication: d }, 100) !== null) long = d
  }
  assert.ok(long)
  const w = { ...base, dedication: long }
  const back = stepBackPercent(w, 100)
  assert.ok(back !== null && back < 100 && sharedFit(w, back).fits)
  const { pag } = await laidOut({ dedication: long, front_matter: { combine: true } })
  assert.deepEqual(pag.pages.slice(0, 3).map((p) => p.layout), ['title', 'blank', 'dedication'])
  assert.equal(pag.frontMatter?.combined, false)
  assert.deepEqual(pag.frontMatter?.long, { percent: 100, stepBack: back })
  // At the step back it shares the page.
  const ok = await laidOut({ dedication: long, front_matter: { combine: true, size: back! } })
  assert.equal(ok.pag.pages[0].layout, 'title-dedication')
  // Far too long: no step back, and the title is never made smaller.
  const huge = Array.from({ length: 400 }, () => 'dedication').join(' ')
  assert.equal(stepBackPercent({ ...w, dedication: huge }, 100), null)
})

test('the page renders the title block and the dedication, in its color and at the caption size', async () => {
  const { f, views, pag } = await laidOut({ front_matter: { combine: true } })
  const white = html(pag.pages[0], f, views)
  assert.match(white, /data-region="dedication"/)
  assert.match(white, /who made every page/)
  assert.match(white, /ristory/)
  const navy = await laidOut({ front_matter: { combine: true, color: 'navy' } })
  assert.equal(navy.pag.pages[0].color, 'navy')
  const n = html(navy.pag.pages[0], navy.f, navy.views)
  assert.notEqual(n, white)
  assert.match(n, /gradient/)
  const big = await laidOut({ caption_size: 120, front_matter: { combine: true } })
  assert.equal(big.pag.pages[0].captionSize, 1.2)
  assert.match(html(big.pag.pages[0], big.f, big.views), /font-size:22\.8px/)
})

test('a version with no dedication keeps its title page alone, with no gap', async () => {
  const { pag } = await laidOut({ dedication: '', front_matter: { combine: true } })
  assert.equal(pag.pages[0].layout, 'title')
  assert.notEqual(pag.pages[1].layout, 'blank')
  assert.equal(pag.frontMatter, undefined)
})

test('Book check notes the saved pages, warns about a long dedication, and the counts carry it', async () => {
  const on = await laidOut({ front_matter: { combine: true } })
  const input = { book: on.f.book, pagination: on.pag, views: on.views, measured: true, as: 'master' as const, audiences: [], photoTags: [], itemAudiences: [] }
  const list = bookChecks(input)
  assert.ok(list.some((c) => c.kind === 'front-saves' && /saves 2 pages/.test(c.label)))
  assert.equal(versionCount(input, 'Master').saves, 2)
  const long = await laidOut({ dedication: Array.from({ length: 90 }, () => 'together').join(' '), front_matter: { combine: true } })
  const l = bookChecks({ ...input, book: long.f.book, pagination: long.pag, views: long.views })
  assert.ok(l.some((c) => c.kind === 'front-long' && c.label === 'Dedication is too long to share this page'))
  assert.equal(versionCount({ ...input, book: long.f.book, pagination: long.pag, views: long.views }, 'Master').saves, 0)
})

test('a tap on the shared page opens the dedication or the title', async () => {
  const { pag } = await laidOut({ front_matter: { combine: true } })
  const info = () => undefined
  assert.deepEqual(targetFor(null, pag.pages[0], { kind: 'dedication', itemId: null }, info), { view: 'wording', field: 'dedication' })
  assert.deepEqual(targetFor(null, pag.pages[0], { kind: 'space', itemId: null }, info), { view: 'wording', field: 'title' })
})
