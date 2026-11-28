import { Decor, EntryHeader, Folio, Leaf, PageFrame, Photo, TextBlocks, type LayoutProps } from './parts'
import { useBookTheme } from '../tokens'
import { fitFrame, pagePhotoPx } from '../edge'

/** GridDay.dc.html: white, one large photo and two small. */
export default function GridDay({ page }: LayoutProps) {
  const { color: COLOR } = useBookTheme()
  // Edge safety: the text box ends 0.25 in above the trim; the photos give up as much height (edge.ts).
  const f = fitFrame(page.edge, 40)
  return (
    <PageFrame background={COLOR.white} color={COLOR.ink}>
      <Decor>
        <Leaf x={630} y={636} r={30} s={0.8} color={COLOR.teal} />
      </Decor>
      <div data-fit-box="" style={{ position: 'relative', height: f.height, boxSizing: 'border-box', padding: `40px 48px ${f.bottom}px 48px`, display: 'flex', flexDirection: 'column' }}>
        <EntryHeader entryDate={page.entryDate} heading={page.heading} dateLine={page.dateLine} badges={page.badges} tone="light" />
        <div style={{ display: 'flex', gap: 10 }}>
          <Photo photo={page.photos[0]} width={330} height={pagePhotoPx(page, 0).h} style={{ borderRadius: 2 }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Photo photo={page.photos[1]} width={236} height={pagePhotoPx(page, 1).h} style={{ borderRadius: 2 }} />
            <Photo photo={page.photos[2]} width={236} height={pagePhotoPx(page, 2).h} style={{ borderRadius: 2 }} />
          </div>
        </div>
        <TextBlocks blocks={page.blocks} tone="light" firstMargin={20} />
        <Folio page={page} color={COLOR.slate} />
      </div>
    </PageFrame>
  )
}
