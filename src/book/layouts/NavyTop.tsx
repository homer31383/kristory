import { Decor, EntryHeader, Folio, PageFrame, Photo, Sprig, TextBlocks, type LayoutProps } from './parts'
import { pad } from './style'
import { useBookTheme } from '../tokens'
import { SAFE_PX, edgeSafety, fitFrame, pagePhotoPx } from '../edge'

/** NavyTop.dc.html: navy, one landscape photo bleeding off the top. */
export default function NavyTop({ page }: LayoutProps) {
  const { color: COLOR, bg: BG } = useBookTheme()
  // Edge safety (edge.ts): unless marked "Bleed on purpose", the photo keeps
  // 0.25 in from the top and outer edge (0.5 in from the binding) with navy
  // around it; either way it gives up 24 px of height, and the text box below
  // keeps its 312 px, ending 0.25 in above the trim.
  const on = edgeSafety(page.edge) !== 'off'
  const r = pagePhotoPx(page, 0)
  const f = fitFrame(page.edge, 40)
  return (
    <PageFrame background={BG.navy()} color={COLOR.cream}>
      <Decor>
        <Sprig x={630} y={500} r={10} s={0.9} color={COLOR.coral} />
      </Decor>
      <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column' }}>
        <div style={{ margin: `${r.y}px 0 0 ${r.x}px`, flexShrink: 0 }}>
          <Photo photo={page.photos[0]} width={r.w} height={r.h} />
        </div>
        <div
          data-fit-box=""
          style={{
            boxSizing: 'border-box',
            ...(on ? { height: 672 - SAFE_PX - (r.y + r.h), flexShrink: 0 } : { flex: 1, minHeight: 0 }),
            padding: pad(page.side, 22, f.bottom),
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <EntryHeader entryDate={page.entryDate} heading={page.heading} dateLine={page.dateLine} badges={page.badges} tone="dark" />
          <TextBlocks blocks={page.blocks} tone="dark" baseStyle={{ color: COLOR.cream }} />
          <Folio page={page} color={COLOR.folioDark} />
        </div>
      </div>
    </PageFrame>
  )
}
