import { Decor, EntryHeader, Folio, PageFrame, Photo, Sprig, TextBlocks, type LayoutProps } from './parts'
import { useBookTheme } from '../tokens'
import { fitFrame, pagePhotoPx } from '../edge'
import { hasSlot } from './style'

/** BandText.dc.html: white with pale bands, two portrait photos bleeding off the right edge. */
export default function BandText({ page }: LayoutProps) {
  const { color: COLOR } = useBookTheme()
  // Edge safety (edge.ts): unless marked "Bleed on purpose", each photo keeps
  // 0.25 in from the right edge (0.5 in when it is the binding); the text box
  // ends 0.25 in above the trim.
  const f = fitFrame(page.edge, 40)
  const photo = (i: number) => {
    const r = pagePhotoPx(page, i)
    const bleeds = r.x + r.w >= 672
    return (
      <div style={{ position: 'absolute', left: r.x, top: r.y }}>
        <Photo photo={page.photos[i]} width={r.w} height={r.h} style={{ borderRadius: bleeds ? '2px 0 0 2px' : 2 }} />
      </div>
    )
  }
  return (
    <PageFrame background={COLOR.white} color={COLOR.ink}>
      <Decor>
        <Sprig x={412} y={640} r={-8} s={0.8} color={COLOR.sprigBlue} />
      </Decor>
      <div style={{ position: 'absolute', left: 0, top: 0, width: 48, height: 672, background: COLOR.pale1 }} />
      <div style={{ position: 'absolute', left: 48, top: 0, width: 24, height: 250, background: COLOR.band }} />
      <div style={{ position: 'absolute', left: 72, top: 0, width: 12, height: 250, background: COLOR.pale1 }} />
      <div data-fit-box="" style={{ position: 'relative', height: f.height, boxSizing: 'border-box', padding: `40px 0 ${f.bottom}px 108px`, width: 410, display: 'flex', flexDirection: 'column' }}>
        <EntryHeader entryDate={page.entryDate} heading={page.heading} dateLine={page.dateLine} badges={page.badges} tone="light" />
        <TextBlocks blocks={page.blocks} tone="light" />
        <Folio page={page} color={COLOR.slate} />
      </div>
      {photo(0)}
      {hasSlot(page, 1) && photo(1)}
    </PageFrame>
  )
}
