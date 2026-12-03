/**
 * Add photos to an existing book (src/book/addPhotos.ts): the exact check
 * (content hash against every photo of the book), the soft check (capture
 * time to the second and pixel size, book and journal photos), which files
 * count as photos, the tray's New and left-out helpers, and placing new
 * photos with "Keep my existing pages as they are" on and off.
 * Run with `npm test`.
 */
import './dom-shim'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as model from '../src/book/model'
import {
  batchTrayIds,
  checkFiles,
  checkLine,
  countChecks,
  leaveOutSplit,
  newTrayRows,
  pageSignature,
  photosOnly,
  placementLine,
  planPlacement,
} from '../src/book/addPhotos'
import { paginateItems, type SimulateParts } from '../src/book/simulate'
import type { BookPhotoFacts, FileFacts } from '../src/book/importPlan'
import type { BookItem, BookPhotoRow } from '../src/types'
import { makeFixture } from './fixture'

const row = (id: string, over: Partial<BookPhotoRow> = {}): BookPhotoRow => ({
  id,
  book_id: 'book-1',
  path: `book/book-1/${id}.jpg`,
  print_path: null,
  width: 1600,
  height: 1200,
  print_width: null,
  print_height: null,
  taken_at: null,
  original_name: `${id}.jpg`,
  original_size: 1000,
  content_hash: `hash-${id}`,
  created_by: null,
  created_at: '',
  thumb_path: null,
  ...over,
})
const facts = (r: BookPhotoRow): BookPhotoFacts => ({
  id: r.id,
  book_id: r.book_id,
  content_hash: r.content_hash,
  original_name: r.original_name,
  original_size: r.original_size,
  taken_at: r.taken_at,
  width: r.width,
  height: r.height,
})
const file = (key: string, over: Partial<FileFacts> = {}): FileFacts => ({ key, hash: `file-${key}`, name: `${key}.jpg`, size: 2000, takenAt: null, dw: 1600, dh: 1200, ...over })

test('exact: a file whose hash is any photo of the book is in the book, wherever that photo is', () => {
  const rows = [
    row('placed', { taken_at: '2026-07-01 10:00:00' }),
    row('tray', { taken_at: null, original_size: null }),
    row('left', { left_out: true }),
    row('other', { book_id: 'book-2', content_hash: 'hash-other-book' }),
  ]
  const checks = checkFiles(
    [
      file('a', { hash: 'hash-placed' }),
      file('b', { hash: 'hash-tray', takenAt: '2026-07-04T08:00:00' }),
      file('c', { hash: 'hash-left' }),
      file('d', { hash: 'hash-other-book' }),
    ],
    rows.map(facts),
    [],
    'book-1',
  )
  assert.equal(checks.get('a')?.kind, 'in-book')
  assert.equal(checks.get('c')?.kind, 'in-book', 'a left-out photo is still in the book')
  const b = checks.get('b')
  assert.ok(b?.kind === 'in-book')
  // Missing details are filled in as the import does: only the empty fields.
  assert.deepEqual(b.fills, [{ id: 'tray', patch: { taken_at: '2026-07-04T08:00:00', original_size: 2000 } }])
  assert.equal(checks.get('d')?.kind, 'new', "another book's photo is not this book's")
})

test('exact: the same file picked twice is uploaded once', () => {
  const checks = checkFiles([file('a', { hash: 'same' }), file('b', { hash: 'same' })], [], [], 'book-1')
  assert.equal(checks.get('a')?.kind, 'new')
  assert.deepEqual(checks.get('b'), { kind: 'twin', lead: 'a' })
  assert.deepEqual(countChecks(checks), { fresh: 1, inBook: 0, probable: 0, twice: 1 })
})

test('soft: same capture time to the second and same pixel size as a book photo is probably a duplicate (a re-export)', () => {
  const rows = [row('orig', { taken_at: '2026-07-12 10:00:00', width: 1600, height: 1200 })]
  const checks = checkFiles(
    [
      file('reexport', { hash: 'different', takenAt: '2026-07-12T10:00:00', dw: 1600, dh: 1200 }),
      file('next-second', { takenAt: '2026-07-12T10:00:01', dw: 1600, dh: 1200 }),
      file('cropped', { takenAt: '2026-07-12T10:00:00', dw: 1600, dh: 1066 }),
      file('no-time', { takenAt: null }),
      file('no-size', { takenAt: '2026-07-12T10:00:00', dw: null, dh: null }),
    ],
    rows.map(facts),
    [],
    'book-1',
  )
  assert.deepEqual(checks.get('reexport'), { kind: 'probable', match: { key: 'b:orig', journal: false } })
  for (const k of ['next-second', 'cropped', 'no-time', 'no-size']) assert.equal(checks.get(k)?.kind, 'new', k)
})

test('soft: journal photos the book uses are checked by time and size (their files never hash the same)', () => {
  const checks = checkFiles(
    [file('j', { takenAt: '2026-07-03T10:00:00', dw: 1600, dh: 1200 }), file('k', { takenAt: '2026-07-03T10:00:00', dw: 1200, dh: 1600 })],
    [],
    [{ id: 'p3-1', taken_at: '2026-07-03T10:00:00', width: 1600, height: 1200 }],
    'book-1',
  )
  assert.deepEqual(checks.get('j'), { kind: 'probable', match: { key: 'p3-1', journal: true } })
  assert.equal(checks.get('k')?.kind, 'new')
})

test('the exact check wins over the soft one, and the count line', () => {
  const rows = [row('x', { taken_at: '2026-07-12T10:00:00' })]
  const checks = checkFiles([file('same', { hash: 'hash-x', takenAt: '2026-07-12T10:00:00' }), file('n')], rows.map(facts), [], 'book-1')
  assert.equal(checks.get('same')?.kind, 'in-book')
  assert.equal(checkLine(countChecks(checks), 3), '1 new, 1 already in the book, 0 probably duplicates. 3 files ignored (not photos).')
})

test('only photos are taken from a folder', () => {
  const r = photosOnly([
    { name: 'a.jpg', type: 'image/jpeg' },
    { name: 'b.HEIC', type: '' },
    { name: 'c.mov', type: 'video/quicktime' },
    { name: '.DS_Store', type: '' },
    { name: 'notes.txt', type: 'text/plain' },
  ])
  assert.deepEqual(r.photos.map((f) => f.name), ['a.jpg', 'b.HEIC'])
  assert.equal(r.ignored, 3)
})

test('the tray: New, Leave out of the book and a whole batch', () => {
  const rows = [row('n1', { import_batch_id: 'B' }), row('n2', { import_batch_id: 'B' }), row('n3', { import_batch_id: 'B', left_out: true }), row('old')]
  const items = [{ photo_ids: [{ photo_id: 'b:n2' }] }]
  assert.deepEqual(newTrayRows(rows, items).map((r) => r.id), ['n1'])
  assert.deepEqual(leaveOutSplit(['b:n1', 'b:n2', 'b:n3', 'p1-1'], rows, items), { ids: ['n1'], placed: 1, journal: 1, already: 1 })
  assert.deepEqual(batchTrayIds('B', rows, items), { ids: ['n1'], placed: 1 })
})

// ── Placing ──────────────────────────────────────────────────────────────────

function setup() {
  const f = makeFixture()
  const newRows = [
    row('n1', { taken_at: '2026-07-01 18:00:00', import_batch_id: 'B' }),
    row('n2', { taken_at: '2026-07-01 18:05:00', width: 1200, height: 1600, import_batch_id: 'B' }),
    // Jul 7 and 8 print on one combined page; Jul 9 and 10 too (photo-only).
    row('n3', { taken_at: '2026-07-07 12:00:00', import_batch_id: 'B' }),
    row('n4', { taken_at: '2026-07-09 12:00:00', import_batch_id: 'B' }),
    // A day with no page.
    row('n5', { taken_at: '2026-07-20 09:00:00', import_batch_id: 'B' }),
    row('n6', { taken_at: null, import_batch_id: 'B' }),
  ]
  const photoById = new Map(f.photoById)
  for (const r of newRows) photoById.set(model.bookPhotoKey(r.id), { ...model.bookPhotoAsPhoto(r), entry_date: r.taken_at?.slice(0, 10) ?? '' })
  const parts: SimulateParts = {
    book: f.book,
    entryById: new Map(f.entries.map((e) => [e.id, e])),
    photoById,
    milestoneByEntry: new Map(),
    bookTrip: null,
    fit: null,
  }
  const dayOfItem = new Map(f.items.map((i) => [i.id, i.kind === 'custom' ? i.custom_date ?? '' : f.entries.find((e) => e.id === i.entry_id)!.entry_date]))
  let n = 0
  const plan = (keep: boolean, items: BookItem[] = f.items, odd: 'split' | 'end' = 'split') =>
    planPlacement({ bookId: 'book-1', items, rows: newRows, dayOfItem, keep, userId: null, simulate: (it) => paginateItems(parts, it), newId: () => `new-${++n}`, odd })
  return { f, parts, plan }
}

const sigs = (p: ReturnType<typeof paginateItems>, ids: string[]) =>
  ids.map((id) => (p.pagesByItem.get(id) ?? []).map((k) => pageSignature(p.pages[k - 1])).join('\n'))

test('keep my existing pages: new photo pages only, and no existing page changes', () => {
  const { f, parts, plan } = setup()
  const p = plan(true)
  assert.equal(p.attach.length, 0, 'never joins an existing page')
  assert.deepEqual(p.unresolved, [])
  assert.deepEqual(p.changed, [])
  assert.equal(p.undated, 1)
  // New pages go in pairs: Jul 1's page is split in two (one photo each, in the stored order); Jul 7 and Jul 9 have
  // one photo each, which cannot be split, so their page goes to the end of the book; Jul 20 is after every page.
  assert.deepEqual(
    p.pages.map((x) => [x.day, x.rows.map((r) => r.id), x.paired ?? null, x.item.photo_ids.map((s) => `${s.photo_id}@${s.page ?? '-'}`)]),
    [
      ['2026-07-01', ['n1', 'n2'], 'split', ['b:n1@0', 'b:n2@1']],
      ['2026-07-20', ['n5'], null, ['b:n5@-']],
      ['2026-07-07', ['n3'], 'end', ['b:n3@-']],
      ['2026-07-09', ['n4'], 'end', ['b:n4@-']],
    ],
  )
  assert.deepEqual(p.pairedSplit, ['2026-07-01'])
  assert.deepEqual(p.pairedEnd, ['2026-07-07', '2026-07-09'])
  assert.equal(p.sideFlips, 0, 'no existing page changes side')
  // Checked independently: every existing item prints the same pages (apart from their numbers).
  const ids = f.items.map((i) => i.id)
  const patched = f.items.map((i) => ({ ...i, ...(p.locks.find((l) => l.itemId === i.id)?.patch ?? {}) }))
  const moved = patched.map((i) => ({ ...i, sort_key: p.moves.find((m) => m.id === i.id)?.to ?? i.sort_key }))
  const after = paginateItems(parts, [...moved, ...p.pages.map((x) => x.item)])
  const was = paginateItems(parts, f.items)
  assert.deepEqual(sigs(after, ids), sigs(was, ids))
  // And the same side: every existing page.
  const sides = (pg: ReturnType<typeof paginateItems>) => ids.map((id) => (pg.pagesByItem.get(id) ?? []).map((k) => pg.pages[k - 1].side).join())
  assert.deepEqual(sides(after), sides(was))
  assert.match(placementLine(p), /^Places 5 photos: 4 new photo pages\. No existing page changes\./)
})

test("keep my existing pages, 'end': a day's extra page goes to the end of the book instead of splitting", () => {
  const { f, parts, plan } = setup()
  const p = plan(true, f.items, 'end')
  assert.equal(p.sideFlips, 0)
  assert.deepEqual(p.pairedSplit, [])
  assert.deepEqual(p.pairedEnd, ['2026-07-01', '2026-07-07', '2026-07-09'])
  // Jul 1's two photos stay together on one page, at the end.
  assert.deepEqual(p.pages.find((x) => x.day === '2026-07-01')!.rows.map((r) => r.id), ['n1', 'n2'])
  const items = [...f.items, ...p.pages.map((x) => x.item)]
  const after = paginateItems(parts, items.map((i) => ({ ...i, ...(p.locks.find((l) => l.itemId === i.id)?.patch ?? {}) })))
  const last = after.pages.filter((pg) => pg.kind !== 'blank').slice(-4).flatMap((pg) => pg.itemIds)
  assert.ok(p.pages.filter((x) => x.paired === 'end').every((x) => last.includes(x.item.id)))
})

test('switch off: a day with a journal entry that can take photos gets them on its page; hand-picked layouts never change', () => {
  const { f, plan } = setup()
  const p = plan(false)
  assert.deepEqual(p.attach.map((a) => [a.itemId, a.rows.map((r) => r.id)]), [
    ['i1', ['n1', 'n2']],
    ['i7', ['n3']],
    ['i9', ['n4']],
  ])
  assert.deepEqual(p.pages.map((x) => x.day), ['2026-07-20'])
  // Jul 1 with its layout picked by hand: its photos get a page of their own instead.
  const items = f.items.map((i) => (i.id === 'i1' ? { ...i, layout_override: 'full-bleed' } : i))
  const q = plan(false, items)
  assert.ok(!q.attach.some((a) => a.itemId === 'i1'))
  assert.ok(q.pages.some((x) => x.day === '2026-07-01'))
})
