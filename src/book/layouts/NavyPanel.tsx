import { Folio, PageFrame, Photo, TextBlocks, headerText, type LayoutProps } from './parts'
import { lengthScale, pad } from './style'
import { FONT, alpha, useBookTheme } from '../tokens'
import { SAFE_PX, edgeSafety, pagePhotoPx } from '../edge'

/** The panel's height and where its fade reaches 0.86 (38 percent of 300 px), as designed. */
const PANEL_PX = 300
const FADE_PX = 114

/** NavyPanel.dc.html: one full-bleed hero photo, navy text panel fading up from the bottom. */
export default function NavyPanel({ page }: LayoutProps) {
  const { color: COLOR } = useBookTheme()
  const { big, small } = headerText(page.entryDate, page.heading, page.dateLine)
  // Edge safety (edge.ts): the text panel ends 0.25 in above the trim (the
  // fade below it still runs to the edge) and keeps its 300 px, so the same
  // words fit. Strict also brings the photo inside, navy around it.
  const lift = edgeSafety(page.edge) === 'off' ? 0 : SAFE_PX
  const r = pagePhotoPx(page, 0)
  const fade = PANEL_PX + lift
  return (
    <PageFrame background={COLOR.navyDeep} color={COLOR.cream}>
      <div style={{ position: 'absolute', left: r.x, top: r.y }}>
        <Photo photo={page.photos[0]} width={r.w} height={r.h} />
      </div>
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: fade,
          background: `linear-gradient(to bottom, ${alpha(COLOR.navyDeep, 0)} 0%, ${alpha(COLOR.navyDeep, 0.86)} ${((FADE_PX / fade) * 100).toFixed(2)}%, ${alpha(COLOR.navyDeep, 0.94)} 100%)`,
        }}
      />
      <div
        data-fit-box=""
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: lift,
          height: PANEL_PX,
          boxSizing: 'border-box',
          padding: pad(page.side, 96, 36 - Math.min(36, lift)),
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {(big || small) && (
          <div data-region="heading" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 14 }}>
            {big && <span style={{ fontFamily: FONT.script, fontSize: Math.round(50 * lengthScale(big, 16, 0.6)), lineHeight: 1, color: COLOR.gold }}>{big}</span>}
            {small && <span style={{ fontSize: 12, letterSpacing: '0.22em', textTransform: 'uppercase', color: COLOR.creamSoft }}>{small}</span>}
          </div>
        )}
        <TextBlocks blocks={page.blocks} tone="dark" firstMargin={big || small ? 10 : 0} baseStyle={{ lineHeight: 1.55, color: COLOR.cream }} />
        <Folio page={page} color={COLOR.folioDark} />
      </div>
    </PageFrame>
  )
}
