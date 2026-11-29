import { EntryHeader, Folio, PageFrame, Photo, type LayoutProps } from './parts'
import { hasSlot } from './style'
import { TYPE, useBookTheme } from '../tokens'
import { edgeSafety, pagePhotoPx } from '../edge'
import { LAYOUTS } from '../catalog'

/**
 * The photo templates (docs/book-layouts/kristory-new-layouts/Lay*.dc.html):
 * a white page with the script date and weekday at the top (38 px, at 48,
 * 30), a 564 x 510 px photo area at (48, 92) cut into 2 to 6 photos with
 * 8 or 9 px gaps, and the folio at 636 px. No text and no decoration. Every
 * photo sits where the geometry puts it (pagePhotoPx(): the slot as drawn,
 * or with photo sizes, 049, or shared when the page has fewer photos than
 * slots), so the same component draws all twelve. Large with inset frames
 * its second photo in 5 px of white over the first.
 *
 * Edge safety: the photo area keeps 0.5 in from both side edges and well
 * inside the top and bottom, so Safe margins and Strict move nothing but
 * the folio, which keeps 0.25 in from the trim.
 */

/** The inset's white frame (Large with inset). */
const INSET_FRAME_PX = 5
/** The folio's top as drawn, and under Safe margins or Strict (its line then ends above the 0.25 in line). */
const FOLIO_TOP = 636
const FOLIO_TOP_SAFE = 630

export default function PhotoTemplate({ page }: LayoutProps) {
  const { color: COLOR } = useBookTheme()
  const count = LAYOUTS[page.layout]?.slots.length ?? 0
  const inset = page.layout === 'inset'
  const folioTop = edgeSafety(page.edge) === 'off' ? FOLIO_TOP : FOLIO_TOP_SAFE
  return (
    <PageFrame background={COLOR.white} color={COLOR.ink}>
      <div style={{ position: 'absolute', left: 48, right: 48, top: 30 }}>
        <EntryHeader entryDate={page.entryDate} heading={page.heading} dateLine={page.dateLine} badges={page.badges} tone="light" marginBottom={0} size={38} smallSize={11} gap={12} />
      </div>
      {Array.from({ length: count }, (_, i) => {
        if (!hasSlot(page, i)) return null
        const r = pagePhotoPx(page, i)
        if (r.w <= 0 || r.h <= 0) return null
        if (inset && i === 1) {
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: r.x - INSET_FRAME_PX,
                top: r.y - INSET_FRAME_PX,
                padding: INSET_FRAME_PX,
                background: COLOR.white,
                borderRadius: 2,
              }}
            >
              <Photo photo={page.photos[i]} width={r.w} height={r.h} />
            </div>
          )
        }
        return (
          <div key={i} style={{ position: 'absolute', left: r.x, top: r.y }}>
            <Photo photo={page.photos[i]} width={r.w} height={r.h} style={{ borderRadius: 2 }} />
          </div>
        )
      })}
      <div style={{ position: 'absolute', left: 48, right: 48, top: folioTop }}>
        <FolioLine page={page} color={COLOR.slate} />
      </div>
    </PageFrame>
  )
}

/** The folio as drawn here: at its own top, with none of the gap Folio keeps above it in a text column. */
function FolioLine({ page, color }: LayoutProps & { color: string }) {
  return (
    <div style={{ marginTop: -TYPE.folioGap }}>
      <Folio page={page} color={color} />
    </div>
  )
}
