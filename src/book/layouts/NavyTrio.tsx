import { Decor, EntryHeader, Folio, PageFrame, Photo, Sprig, TextBlocks, type LayoutProps } from './parts'
import { hasSlot, slotPx } from './style'
import { useBookTheme } from '../tokens'
import { fitFrame } from '../edge'

/** NavyTrio.dc.html: navy, three tall portrait photos, the middle one dropped 28 px. */
export default function NavyTrio({ page }: LayoutProps) {
  const { color: COLOR, bg: BG } = useBookTheme()
  // Edge safety: the text box ends 0.25 in above the trim; the photos give up as much height (edge.ts).
  const f = fitFrame(page.edge, 40)
  return (
    <PageFrame background={BG.navy()} color={COLOR.cream}>
      <Decor>
        <Sprig x={636} y={632} r={14} s={0.8} color={COLOR.gold} />
      </Decor>
      <div data-fit-box="" style={{ position: 'relative', height: f.height, boxSizing: 'border-box', padding: `40px 48px ${f.bottom}px 48px`, display: 'flex', flexDirection: 'column' }}>
        <EntryHeader entryDate={page.entryDate} heading={page.heading} dateLine={page.dateLine} badges={page.badges} tone="dark" />
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          {/* Photo sizes (049) set the widths and the shared height; the gaps and the middle photo's drop stay as designed. Slots whose space the photos share are left out. */}
          <Photo photo={page.photos[0]} {...slotPx(page, 0, 184)} style={{ borderRadius: 2 }} />
          {hasSlot(page, 1) && (
            <div style={{ marginTop: 28 }}>
              <Photo photo={page.photos[1]} {...slotPx(page, 1, 184)} style={{ borderRadius: 2 }} />
            </div>
          )}
          {hasSlot(page, 2) && <Photo photo={page.photos[2]} {...slotPx(page, 2, 184)} style={{ borderRadius: 2 }} />}
        </div>
        {page.blocks.length > 0 && (
          <div style={{ marginTop: 40 }}>
            <TextBlocks blocks={page.blocks} tone="dark" baseStyle={{ color: COLOR.cream }} />
          </div>
        )}
        <Folio page={page} color={COLOR.folioDark} />
      </div>
    </PageFrame>
  )
}
