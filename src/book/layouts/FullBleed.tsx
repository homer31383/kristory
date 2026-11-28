import { PageFrame, Photo, headerText, type LayoutProps } from './parts'
import { lengthScale } from './style'
import { FONT, alpha, useBookTheme } from '../tokens'

/** FullBleed.dc.html: one hero photo, full page, script date overlay. The caption defaults to the weekday. */
export default function FullBleed({ page }: LayoutProps) {
  const { color: COLOR } = useBookTheme()
  const { big, small } = headerText(page.entryDate, page.heading, page.dateLine)
  return (
    <PageFrame background={COLOR.navyDeep} color={COLOR.cream}>
      <div style={{ position: 'absolute', left: 0, top: 0 }}>
        <Photo photo={page.photos[0]} width={672} height={672} />
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 190, background: `linear-gradient(to bottom, ${alpha(COLOR.navyDeep, 0)}, ${alpha(COLOR.navyDeep, 0.6)})` }} />
      {(big || small || page.caption) && (
        <div style={{ position: 'absolute', left: 48, right: 48, bottom: 44, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 14 }}>
          {big && <span data-region="heading" style={{ fontFamily: FONT.script, fontSize: Math.round(52 * lengthScale(big, 16, 0.6)), lineHeight: 1, color: COLOR.cream }}>{big}</span>}
          {(page.caption || small) && (
            <span data-region={page.caption ? 'page-caption' : 'heading'} style={{ fontSize: 12, letterSpacing: '0.22em', textTransform: 'uppercase', color: COLOR.creamSoft }}>
              {page.caption || small}
            </span>
          )}
        </div>
      )}
    </PageFrame>
  )
}
