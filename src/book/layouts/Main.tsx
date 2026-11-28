import type { CoverData } from './cover'
import { balance, lengthScale, splitWordmark } from './style'
import { FONT, alpha, useAuthorMarks, useBookTheme } from '../tokens'

/** Main.dc.html: the older front cover, option A. Deep indigo with the serif K. */
export default function Main({ cover }: { cover: CoverData }) {
  const { color: COLOR } = useBookTheme()
  const neutral = useAuthorMarks() === 'none'
  return (
    <div style={{ width: 672, height: 672, boxSizing: 'border-box', padding: 36, background: COLOR.plum, color: COLOR.paper, fontFamily: FONT.body }}>
      <div style={{ height: '100%', boxSizing: 'border-box', border: `1px solid ${alpha(COLOR.paper, 0.5)}`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', padding: '44px 24px 40px 24px' }}>
        <p style={{ margin: 0, minHeight: 15, fontSize: 12, letterSpacing: '0.32em', textTransform: 'uppercase', color: COLOR.lavender }}>{cover.byline}</p>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <p style={{ margin: 0, fontFamily: FONT.body, fontWeight: 500, fontSize: 270, lineHeight: 0.9, color: COLOR.paper }}>{splitWordmark(cover.title).initial}</p>
          <h1 style={{ margin: 0, fontFamily: FONT.display, fontWeight: 700, fontSize: Math.round(46 * lengthScale(cover.title, 14, 0.55)), lineHeight: 1.1, textAlign: 'center', color: COLOR.paper, ...balance }}>{cover.title}</h1>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: neutral ? COLOR.lavender : COLOR.chrisMid }} />
            <span style={{ width: 56, height: 1, background: alpha(COLOR.paper, 0.6) }} />
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: neutral ? COLOR.lavender : COLOR.kristaLight }} />
          </div>
          {cover.subtitle && <p style={{ margin: 0, fontStyle: 'italic', fontSize: 19, textAlign: 'center', color: COLOR.paper, ...balance }}>{cover.subtitle}</p>}
          {cover.dateLine && (
            <p style={{ margin: 0, fontSize: 12, letterSpacing: '0.24em', textTransform: 'uppercase', color: COLOR.lavender }}>{cover.dateLine}</p>
          )}
        </div>
      </div>
    </div>
  )
}
