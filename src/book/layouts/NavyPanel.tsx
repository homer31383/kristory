import { Folio, PageFrame, Photo, TextBlocks, headerText, type LayoutProps } from './parts'
import { lengthScale, pad } from './style'
import { FONT, alpha, useBookTheme } from '../tokens'

/** NavyPanel.dc.html: one full-bleed hero photo, navy text panel fading up from the bottom. */
export default function NavyPanel({ page }: LayoutProps) {
  const { color: COLOR } = useBookTheme()
  const { big, small } = headerText(page.entryDate, page.heading, page.dateLine)
  return (
    <PageFrame background={COLOR.navyDeep} color={COLOR.cream}>
      <div style={{ position: 'absolute', left: 0, top: 0 }}>
        <Photo photo={page.photos[0]} width={672} height={672} />
      </div>
      <div
        data-fit-box=""
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 300,
          boxSizing: 'border-box',
          padding: pad(page.side, 96, 36),
          background: `linear-gradient(to bottom, ${alpha(COLOR.navyDeep, 0)} 0%, ${alpha(COLOR.navyDeep, 0.86)} 38%, ${alpha(COLOR.navyDeep, 0.94)} 100%)`,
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
