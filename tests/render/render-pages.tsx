/**
 * Renders every page and cover of the test fixture (tests/fixture.ts) as
 * static HTML, for the byte-for-byte comparison against another checkout
 * (scripts/render-compare.mjs). `@src` is that checkout's src folder.
 * argv[2] 'replaced': the fixture with a photo replaced on Jul 3 (the slot
 * written as Replace photo writes it), to check that no other page changes.
 */
import '../dom-shim'
import { renderToStaticMarkup } from 'react-dom/server'
import * as model from '@src/book/model'
import { paginate } from '@src/book/paginate'
import { buildCoverData } from '@src/book/cover'
import { BookCoverView, BookPageView } from '@src/book/layouts'
import { makeFixture, viewsOf } from '../fixture'

const variant = process.argv[2] ?? 'base'
const out: Record<string, string> = {}
const configs = [
  { edge_safety: 'off', auto_templates: false, arrange_photos: false },
  { edge_safety: 'safe', auto_templates: true, arrange_photos: true },
  { edge_safety: 'strict', auto_templates: true, arrange_photos: false, author_marks: 'badge_colors' },
  { edge_safety: 'safe', auto_templates: true, arrange_photos: true, face_crops: true, show_photo_times: true },
] as const
// A dedication (title, blank, dedication), and the same with front-matter settings that are off (061): as before.
const frontCases = [
  { edge_safety: 'safe', auto_templates: true, arrange_photos: false, dedication: 'For our little one, who made every page worth writing.' },
  { edge_safety: 'off', auto_templates: false, arrange_photos: false, dedication: 'For our little one.', front_matter: { color: 'navy', size: 90 } },
] as const
for (const [n, c] of frontCases.entries()) {
  const f = makeFixture(c as never)
  const views = await viewsOf(f, model)
  const pag = paginate(f.book, views, null, null)
  const { cover } = buildCoverData(f.book, views, f.photoById, pag)
  for (const p of pag.pages) out[`front-extra:${n}:page:${p.number}:${p.itemIds.join(',')}`] = renderToStaticMarkup(<BookPageView page={p} cover={cover} />)
}

for (const [n, c] of configs.entries()) {
  const f = makeFixture(c as never)
  f.photoById.set('nl', { ...f.photoById.get('p1-1')!, id: 'nl', storage_path: 'x/nl.jpg' })
  if (variant === 'replaced') {
    f.items = f.items.map((i) =>
      i.id !== 'i3'
        ? i
        : { ...i, photo_ids: i.photo_ids.map((s) => (s.photo_id === 'p3-2' ? { photo_id: 'nl', replaced: { photo_id: 'p3-2', time: '14:35', show_time: true } } : s)) },
    )
  }
  const views = await viewsOf(f, model)
  const pag = paginate(f.book, views, null, null)
  const { cover } = buildCoverData(f.book, views, f.photoById, pag)
  for (const p of pag.pages) out[`${n}:page:${p.number}:${p.itemIds.join(',')}`] = renderToStaticMarkup(<BookPageView page={p} cover={cover} />)
  for (const p of pag.leftOut) out[`${n}:left:${p.itemIds.join(',')}:${p.layout}`] = renderToStaticMarkup(<BookPageView page={p} cover={cover} />)
  for (const which of ['front', 'back'] as const)
    for (const style of ['a', 'b'] as const) out[`${n}:cover:${which}:${style}`] = renderToStaticMarkup(<BookCoverView which={which} style={style} cover={cover} />)
}
// Covers in more settings (2026-12-12, photo-only covers): the title font, subtitles, strengths up to the old 60, No photo,
// Strict, and a cover photo turned and straightened on its page; none of them uses the new keys, so each must render as before.
const coverCases: [string, Record<string, unknown>, ((f: ReturnType<typeof makeFixture>) => void)?][] = [
  ['script', { cover_title_font: 'script', cover_subtitle_script: true, subtitle: 'Summer at the lake', cover_date_line: 'July 2026' }],
  ['strength0', { cover_choice: { front: { strength: 0 }, back: { strength: 0 } } }],
  ['strength60', { cover_choice: { front: { strength: 60, focal_x: 0.2 }, back: { strength: 30, focal_y: 0.8 } } }],
  ['none', { cover_choice: { front: { none: true }, back: { none: true } }, byline: '' }],
  ['strict', { edge_safety: 'strict', cover_choice: { front: { strength: 45 } } }],
  [
    'turned',
    { cover_choice: { photo_id: 'p1-1', back_photo_id: 'p2-1', front: { strength: 40 } } },
    (f) => {
      f.items = f.items.map((i) =>
        i.id === 'i1' ? { ...i, photo_ids: i.photo_ids.map((s) => ({ ...s, rotate: 90 })) } : i.id === 'i2' ? { ...i, photo_ids: i.photo_ids.map((s) => ({ ...s, straighten: 6 })) } : i,
      )
    },
  ],
]
for (const [name, over, edit] of coverCases) {
  const f = makeFixture(over as never)
  edit?.(f)
  const views = await viewsOf(f, model)
  const pag = paginate(f.book, views, null, null)
  const { cover } = buildCoverData(f.book, views, f.photoById, pag)
  for (const which of ['front', 'back'] as const)
    for (const style of ['a', 'b'] as const) out[`cover-extra:${name}:${which}:${style}`] = renderToStaticMarkup(<BookCoverView which={which} style={style} cover={cover} />)
}
process.stdout.write(JSON.stringify(out))
