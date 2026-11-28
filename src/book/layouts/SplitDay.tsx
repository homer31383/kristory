import { Decor, EntryHeader, Folio, PageFrame, Photo, Sprig, TextBlocks, type LayoutProps } from './parts'
import { useBookTheme } from '../tokens'
import { fitFrame, pagePhotoPx } from '../edge'

/** SplitDay.dc.html: one tall portrait photo bleeding off the left, pale text panel. */
export default function SplitDay({ page }: LayoutProps) {
  const { color: COLOR, bg: BG } = useBookTheme()
  // Edge safety (edge.ts): unless marked "Bleed on purpose", the photo keeps
  // 0.25 in from the top, bottom and outer edge (0.5 in from the binding),
  // its inner edge beside the band; the text box ends 0.25 in above the trim.
  const r = pagePhotoPx(page, 0)
  const f = fitFrame(page.edge, 40)
  return (
    <PageFrame background={BG.pale('60% 45%')} color={COLOR.ink}>
      <Decor>
        <Sprig x={640} y={560} r={14} s={0.85} color={COLOR.teal} />
      </Decor>
      <div style={{ position: 'absolute', left: r.x, top: r.y }}>
        <Photo photo={page.photos[0]} width={r.w} height={r.h} />
      </div>
      <div style={{ position: 'absolute', left: 300, top: 0, width: 20, height: 672, background: COLOR.band }} />
      <div data-fit-box="" style={{ position: 'relative', height: f.height, boxSizing: 'border-box', padding: `40px 48px ${f.bottom}px 352px`, display: 'flex', flexDirection: 'column' }}>
        <EntryHeader entryDate={page.entryDate} heading={page.heading} dateLine={page.dateLine} badges={page.badges} tone="light" />
        <TextBlocks
          blocks={page.blocks}
          tone="light"
          blockStyle={(i) => (i > 0 ? { fontStyle: 'italic', color: COLOR.slate } : undefined)}
        />
        <Folio page={page} color={COLOR.slate} />
      </div>
    </PageFrame>
  )
}
