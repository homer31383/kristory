import { Decor, EntryHeader, Facts, Folio, PageFrame, Photo, Sprig, TextBlocks, type LayoutProps } from './parts'
import { pad } from './style'
import { useBookTheme } from '../tokens'
import { fitFrame, pagePhotoPx } from '../edge'

/** PhotoDay.dc.html: white, three photos (one wide, two small), text below. */
export default function PhotoDay({ page }: LayoutProps) {
  const { color: COLOR } = useBookTheme()
  // Edge safety: the text box ends 0.25 in above the trim; the photos give up as much height (edge.ts).
  const f = fitFrame(page.edge, 40)
  return (
    <PageFrame background={COLOR.white} color={COLOR.ink}>
      <Decor>
        <Sprig x={634} y={652} r={14} s={0.8} color={COLOR.teal} fill />
      </Decor>
      <div data-fit-box="" style={{ position: 'relative', height: f.height, boxSizing: 'border-box', padding: pad(page.side, 40, f.bottom), display: 'flex', flexDirection: 'column' }}>
        <EntryHeader entryDate={page.entryDate} heading={page.heading} dateLine={page.dateLine} badges={page.badges} tone="light" marginBottom={10} />
        <Photo photo={page.photos[0]} width={564} height={pagePhotoPx(page, 0).h} style={{ borderRadius: 2 }} />
        <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
          <Photo photo={page.photos[1]} width={277} height={pagePhotoPx(page, 1).h} style={{ borderRadius: 2 }} />
          <Photo photo={page.photos[2]} width={277} height={pagePhotoPx(page, 2).h} style={{ borderRadius: 2 }} />
        </div>
        <TextBlocks blocks={page.blocks} tone="light" firstMargin={18} />
        <Facts facts={page.facts} tone="light" marginTop={14} border={COLOR.ruleSoft} />
        <Folio page={page} color={COLOR.slate} />
      </div>
    </PageFrame>
  )
}
