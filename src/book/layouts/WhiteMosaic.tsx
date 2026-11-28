import { Decor, EntryHeader, Folio, Leaf, PageFrame, Photo, PhotoRows, TextBlocks, type LayoutProps } from './parts'
import { useBookTheme } from '../tokens'
import { fitFrame, pagePhotoPx } from '../edge'

/** WhiteMosaic.dc.html: white, four photos in a 2 x 2 grid, one line about the day. */
export default function WhiteMosaic({ page }: LayoutProps) {
  const { color: COLOR } = useBookTheme()
  // Edge safety: the text box ends 0.25 in above the trim; the photos give up as much height (edge.ts).
  const f = fitFrame(page.edge, 40)
  return (
    <PageFrame background={COLOR.white} color={COLOR.ink}>
      <Decor>
        <Leaf x={636} y={640} r={28} s={0.8} color={COLOR.teal} />
      </Decor>
      <div data-fit-box="" style={{ position: 'relative', height: f.height, boxSizing: 'border-box', padding: `40px 48px ${f.bottom}px 48px`, display: 'flex', flexDirection: 'column' }}>
        <EntryHeader entryDate={page.entryDate} heading={page.heading} dateLine={page.dateLine} badges={page.badges} tone="light" />
        {/* With photo sizes (049) each row divides on its own; the gaps stay as designed. */}
        {page.sizes ? (
          <PhotoRows page={page} rows={[[0, 1], [2, 3]]} gap={10} />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '283px 283px', gap: 10 }}>
            {[0, 1, 2, 3].map((i) => (
              <Photo key={i} photo={page.photos[i]} width={283} height={pagePhotoPx(page, i).h} style={{ borderRadius: 2 }} />
            ))}
          </div>
        )}
        <TextBlocks
          blocks={page.blocks}
          tone="light"
          firstMargin={18}
          baseStyle={{ fontSize: 14, fontStyle: 'italic', color: COLOR.slate }}
        />
        <Folio page={page} color={COLOR.slate} />
      </div>
    </PageFrame>
  )
}
