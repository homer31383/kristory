import { Decor, EntryHeader, Facts, Folio, Leaf, PageFrame, Photo, Sprig, TextBlocks, type LayoutProps } from './parts'
import { hasSlot, pad, slotPx } from './style'
import { useBookTheme } from '../tokens'
import { fitFrame } from '../edge'

/** TwoAuthors.dc.html: pale blue-gray, both authors' text, two photos. */
export default function TwoAuthors({ page }: LayoutProps) {
  const { color: COLOR, bg: BG } = useBookTheme()
  // Edge safety: the text box ends 0.25 in above the trim; the photos give up as much height (edge.ts).
  const f = fitFrame(page.edge, 40)
  return (
    <PageFrame background={BG.pale()} color={COLOR.ink}>
      <Decor>
        <Sprig x={640} y={560} r={18} s={0.9} color={COLOR.coral} fill />
        <Leaf x={630} y={640} r={-40} s={0.8} color={COLOR.teal} />
      </Decor>
      <div data-fit-box="" style={{ position: 'relative', height: f.height, boxSizing: 'border-box', padding: pad(page.side, 40, f.bottom), display: 'flex', flexDirection: 'column' }}>
        <EntryHeader entryDate={page.entryDate} heading={page.heading} dateLine={page.dateLine} badges={page.badges} tone="light" />
        <TextBlocks
          blocks={page.blocks}
          tone="light"
          blockStyle={(i) => (i > 0 ? { fontStyle: 'italic', color: COLOR.slate } : undefined)}
        />
        {page.photos.length > 0 && (
          <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
            {/* Photo sizes (049) set the widths and the shared height; the gap stays as designed. */}
            <Photo photo={page.photos[0]} {...slotPx(page, 0, 277)} style={{ borderRadius: 2 }} />
            {hasSlot(page, 1) && <Photo photo={page.photos[1]} {...slotPx(page, 1, 277)} style={{ borderRadius: 2 }} />}
          </div>
        )}
        <Facts facts={page.facts} tone="light" marginTop={16} border={COLOR.ruleMid} />
        <Folio page={page} color={COLOR.slate} />
      </div>
    </PageFrame>
  )
}
