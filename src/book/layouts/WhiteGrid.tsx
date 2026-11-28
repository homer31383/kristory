import { Decor, EntryHeader, Folio, Leaf, PageFrame, Photo, PhotoRows, TextBlocks, type LayoutProps } from './parts'
import { useBookTheme } from '../tokens'
import { fitFrame, pagePhotoPx } from '../edge'

/**
 * Five and six photo grids. No design file of their own: they keep the
 * Four-photo mosaic's white page, header, leaf, one line about the day and
 * folio (WhiteMosaic.dc.html), with the same 576 x 440 photo area cut into
 * three rows of 140 px. Six: 2 x 3. Five: one wide photo on top, then 2 x 2.
 * Used only for photos placed by hand (see LayoutNeeds.grids).
 */
function WhiteGrid({ page, five }: LayoutProps & { five: boolean }) {
  const { color: COLOR } = useBookTheme()
  const count = five ? 5 : 6
  // Edge safety: the text box ends 0.25 in above the trim; the rows give up as much height (edge.ts).
  const f = fitFrame(page.edge, 40)
  const row = pagePhotoPx(page, 0).h
  return (
    <PageFrame background={COLOR.white} color={COLOR.ink}>
      <Decor>
        <Leaf x={636} y={640} r={28} s={0.8} color={COLOR.teal} />
      </Decor>
      <div data-fit-box="" style={{ position: 'relative', height: f.height, boxSizing: 'border-box', padding: `40px 48px ${f.bottom}px 48px`, display: 'flex', flexDirection: 'column' }}>
        <EntryHeader entryDate={page.entryDate} heading={page.heading} dateLine={page.dateLine} badges={page.badges} tone="light" />
        {/* With photo sizes (049) the rows take their own heights and each row divides on its own; the gaps stay as designed. */}
        {page.sizes ? (
          <PhotoRows page={page} rows={five ? [[0], [1, 2], [3, 4]] : [[0, 1], [2, 3], [4, 5]]} gap={10} />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '283px 283px', gridAutoRows: row, gap: 10 }}>
            {Array.from({ length: count }, (_, i) => {
              const wide = five && i === 0
              return (
                <div key={i} style={wide ? { gridColumn: '1 / span 2' } : undefined}>
                  <Photo photo={page.photos[i]} width={wide ? 576 : 283} height={row} style={{ borderRadius: 2 }} />
                </div>
              )
            })}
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

export function WhiteFive(props: LayoutProps) {
  return <WhiteGrid {...props} five />
}

export function WhiteSix(props: LayoutProps) {
  return <WhiteGrid {...props} five={false} />
}
