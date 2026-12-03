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
process.stdout.write(JSON.stringify(out))
