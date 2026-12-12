/**
 * Chapter pages (059, src/book/chapterPage.ts): the "What's next" rows from
 * the pages that follow, the subtitle from their dates, sides, the fit, the
 * version rules and the "Add a page here" placement. Run with `npm test`.
 */
import './dom-shim'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import * as model from '../src/book/model'
import { paginate } from '../src/book/paginate'
import {
  THUMBS_AUTO_ROWS,
  chapterGeometry,
  emptyChapters,
  introHtml,
  introText,
  isChapterPage,
  moreLine,
  withChapter,
  withLabel,
  type ChapterPageView,
} from '../src/book/chapterPage'
import { newCustomFields, placeKey } from '../src/book/custom'
import { versionItem } from '../src/book/versions'
import { duplicateItemRow } from '../src/book/itemWrites'
import { snapshotOf, changedFields } from '../src/book/editor/baseline'
import { BookPageView } from '../src/book/layouts'
import { buildCoverData } from '../src/book/cover'
import type { BookItem } from '../src/types'
import { makeFixture, makeItem, viewsOf } from './fixture'

const chapter = (id: string, sort_key: number, over: Partial<BookItem> = {}) =>
  makeItem(id, { kind: 'custom', custom_style: 'chapter', custom_title: 'Lake days', sort_key, chapter_page: {}, ...over })

async function laidOut(extra: BookItem[], over: Parameters<typeof makeFixture>[0] = {}) {
  const f = makeFixture(over)
  f.items = [...f.items, ...extra].sort((a, b) => a.sort_key - b.sort_key)
  const views = await viewsOf(f, model)
  return { f, views, pag: paginate(f.book, views, null, null) }
}

const chapterPages = (pag: ReturnType<typeof paginate>) => pag.pages.filter((p) => p.chapterPage)

test('a chapter page lists the days after it up to the next chapter page', async () => {
  const { pag } = await laidOut([chapter('ch1', 202607035000), chapter('ch2', 202607105000, { custom_title: 'Home' })])
  const [a, b] = chapterPages(pag)
  assert.equal(a.layout, 'opener')
  assert.equal(a.side, 'right')
  assert.deepEqual(a.chapterPage!.rows.map((r) => r.date), ['2026-07-04', '2026-07-05', '2026-07-06', '2026-07-07', '2026-07-08', '2026-07-09', '2026-07-10'])
  assert.equal(a.chapterPage!.subtitle, 'July 4 to 10, 2026')
  // 7 rows: thumbnails are off unless chosen.
  assert.equal(a.chapterPage!.thumbs, false)
  // Jul 12's entry and its custom photo page are one row; thumbnails on for 6 rows or fewer.
  assert.deepEqual(b.chapterPage!.rows.map((r) => r.date), ['2026-07-11', '2026-07-12'])
  assert.equal(b.chapterPage!.rows[1].itemIds.length, 2)
  assert.equal(b.chapterPage!.thumbs, true)
  assert.ok(b.chapterPage!.rows[1].photo, 'a thumbnail photo from the day')
  assert.equal(b.chapterPage!.rows[0].photo, null, 'Jul 11 has no photo')
  // Every row's page number is a printed page after the chapter page.
  for (const r of a.chapterPage!.rows) assert.ok(r.pageNo > a.number)
})

test('a chapter divider without chapter_page prints as before and ends a chapter', async () => {
  const old = makeItem('div', { kind: 'custom', custom_style: 'chapter', custom_title: 'Old', sort_key: 202607065000 })
  assert.equal(isChapterPage(old), false)
  const { pag } = await laidOut([chapter('ch1', 202607035000), old])
  const [a] = chapterPages(pag)
  assert.deepEqual(a.chapterPage!.rows.map((r) => r.date), ['2026-07-04', '2026-07-05', '2026-07-06'])
  const divider = pag.pages.find((p) => p.itemIds[0] === 'div')!
  assert.equal(divider.chapterPage, undefined)
  assert.equal(divider.opener?.title, 'Old')
})

test('typed subtitle, labels, list off and thumbnails choices', async () => {
  let cp = withChapter({}, { subtitle: 'Greenport, July' })
  cp = withLabel(cp, '2026-07-05', 'Rain all day', '')
  cp = withChapter(cp, { thumbs: true })
  const { pag } = await laidOut([chapter('ch1', 202607035000, { chapter_page: cp })])
  const page = chapterPages(pag)[0].chapterPage!
  assert.equal(page.subtitle, 'Greenport, July')
  assert.equal(page.rows.find((r) => r.date === '2026-07-05')!.label, 'Rain all day')
  assert.equal(page.thumbs, true)
  assert.equal(page.thumbsAuto, false)
  // Typing the automatic label back clears it; an empty subtitle prints none.
  assert.deepEqual(withLabel(cp, '2026-07-05', '', ''), withChapter(cp, { labels: [] }))
  const none = await laidOut([chapter('ch1', 202607035000, { chapter_page: { subtitle: '', list: 'off' } })])
  const v = chapterPages(none.pag)[0].chapterPage!
  assert.equal(v.subtitle, '')
  assert.equal(v.list, false)
  assert.ok(Object.keys(withChapter({ thumbs: null, list: null, subtitle: null }, {})).length === 0)
})

test('pinned to the left, a chapter page goes on a left page; the count stays even', async () => {
  const { pag } = await laidOut([chapter('ch1', 202607035000, { pin_side: 'left' })])
  const page = chapterPages(pag)[0]
  assert.equal(page.side, 'left')
  assert.equal(pag.pages.length % 2, 0)
})

test('the list fits: one column, two columns, then "and N more days"', () => {
  const rows = (n: number) =>
    Array.from({ length: n }, (_, k) => ({ key: `d${k}`, date: `2026-07-${String(k + 1).padStart(2, '0')}`, label: 'A day', defaultLabel: 'A day', own: false, photo: null, itemIds: [], pageNo: k + 2 }))
  const view = (n: number, over: Partial<ChapterPageView> = {}): ChapterPageView => ({
    itemId: 'c', title: 'Lake days', subtitle: 'July', autoSubtitle: 'July', ownSubtitle: false, intro: '', list: true, thumbs: n <= THUMBS_AUTO_ROWS, thumbsAuto: true, rows: rows(n), ...over,
  })
  const few = chapterGeometry(view(4), false)
  assert.equal(few.columns, 1)
  assert.equal(few.shown, 4)
  assert.equal(few.more, 0)
  const many = chapterGeometry(view(60), false)
  assert.equal(many.columns, 2)
  assert.ok(many.more > 0)
  assert.equal(many.shown + many.more, 60)
  assert.equal(many.shown, many.perColumn * 2 - 1)
  // A photo and an intro leave less room.
  const busy = chapterGeometry(view(60, { intro: 'A long week by the water. '.repeat(10) }), true)
  assert.ok(busy.shown < many.shown)
  // Thumbnails take taller rows.
  assert.ok(chapterGeometry(view(6), false).rowHeight > chapterGeometry(view(6, { thumbs: false }), false).rowHeight)
  // The list stays above the bottom margin.
  for (const g of [few, many, busy]) assert.ok(g.listTop + 26 + g.perColumn * g.rowHeight <= 620)
  assert.equal(moreLine(1), 'and 1 more day')
  assert.equal(moreLine(8), 'and 8 more days')
})

test('the chapter page renders its title, subtitle, intro and rows', async () => {
  const intro = introHtml('A week by the lake.\nMostly rain.')
  const { f, views, pag } = await laidOut([chapter('ch1', 202607035000, { custom_body: intro })])
  assert.equal(introText(intro), 'A week by the lake.\nMostly rain.')
  const page = chapterPages(pag)[0]
  const { cover } = buildCoverData(f.book, views, f.photoById, pag)
  const html = renderToStaticMarkup(<BookPageView page={page} cover={cover} />)
  assert.match(html, /data-chapter-page/)
  assert.match(html, /Lake days/)
  assert.match(html, /July 4 to 12, 2026/)
  assert.match(html, /Mostly rain\./)
  assert.match(html, /What&#x27;s next/)
  assert.equal((html.match(/data-chapter-row=/g) ?? []).length, 9)
  // Thumbnails are not page photos: no data-photo-id, so a tap never selects them.
  assert.doesNotMatch(html, /data-photo-id/)
  // Navy and white: the same markup with the page's own colors.
  const white = renderToStaticMarkup(<BookPageView page={{ ...page, color: 'white' }} cover={cover} />)
  assert.notEqual(white, html)
  assert.match(white, /data-chapter-row=/)
})

test('versions: an own subtitle, and a chapter with nothing left drops out', () => {
  const item = chapter('ch1', 1)
  const tags = new Map<string, Set<string>>()
  const own = versionItem(item, 'aud', tags, new Map(), { id: 't', book_id: 'b', audience_id: 'aud', item_id: 'ch1', custom_title: null, custom_body: null, custom_subtitle: 'For the family', updated_by: null })
  assert.equal(own.chapter_page?.subtitle, 'For the family')
  const items = [chapter('a', 1), makeItem('x', { sort_key: 2 }), chapter('b', 3), makeItem('y', { sort_key: 4 })]
  const empty = emptyChapters(items, (id) => id !== 'x', () => true)
  assert.deepEqual([...empty], ['a'])
  // Empty in the master too: kept (nothing dropped out because of the version).
  assert.equal(emptyChapters(items, (id) => id !== 'x', (id) => id !== 'x').size, 0)
})

test('Add a page here: before and after a page, and the new chapter page fields', () => {
  const items = [makeItem('a', { sort_key: 202607030000 }), makeItem('b', { sort_key: 202607040000 }), makeItem('c', { sort_key: 202607050000 })]
  const before = placeKey(items, { at: 'before', itemId: 'b' }).key
  assert.ok(before > 202607030000 && before < 202607040000)
  const first = placeKey(items, { at: 'before', itemId: 'a' }).key
  assert.ok(first < 202607030000)
  const after = placeKey(items, { at: 'after', itemId: 'b' }).key
  assert.ok(after > 202607040000 && after < 202607050000)
  assert.deepEqual(newCustomFields('chapter-page').chapter_page, {})
  assert.equal(newCustomFields('chapter-page').custom_style, 'chapter')
  assert.equal('chapter_page' in newCustomFields('text'), false)
  assert.equal('chapter_page' in newCustomFields('chapter'), false)
})

test('Duplicate, Undo and Revert carry chapter_page', () => {
  const item = chapter('ch1', 1, { chapter_page: { subtitle: 'Greenport', labels: [{ date: '2026-07-04', label: 'Boat' }] }, pin_side: 'left' })
  const copy = duplicateItemRow(item, 'book-2', (s) => s, null, 'now', 'new')
  assert.deepEqual(copy.chapter_page, item.chapter_page)
  assert.equal(copy.pin_side, 'left')
  const changed = changedFields(snapshotOf(item), snapshotOf({ ...item, chapter_page: { list: 'off' }, pin_side: null }))
  assert.deepEqual(changed, ['chapter_page', 'pin_side'])
})
