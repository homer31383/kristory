import type { CoverData } from './cover'
import { balance } from './style'
import { FONT, alpha, useAuthorMarks, useBookTheme } from '../tokens'
import { ScriptTitle } from './ScriptTitle'

/** BackCover.dc.html: the older back cover, option A. */
export default function BackCover({ cover }: { cover: CoverData }) {
  const { color: COLOR } = useBookTheme()
  const neutral = useAuthorMarks() === 'none'
  return (
    <div style={{ width: 672, height: 672, boxSizing: 'border-box', padding: 36, background: COLOR.plum, color: COLOR.paper, fontFamily: FONT.body }}>
      <div style={{ height: '100%', boxSizing: 'border-box', border: `1px solid ${alpha(COLOR.paper, 0.5)}`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 28, padding: '44px 48px' }}>
        <p style={{ margin: 0, fontStyle: 'italic', fontSize: 24, lineHeight: 1.4, textAlign: 'center', color: COLOR.paper, ...balance }}>{cover.backQuote}</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: neutral ? COLOR.lavender : COLOR.chrisMid }} />
          <span style={{ width: 56, height: 1, background: alpha(COLOR.paper, 0.6) }} />
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: neutral ? COLOR.lavender : COLOR.kristaLight }} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          {cover.titleFont === 'script' ? (
            // 058: the script on the back too, inside the frame's 502 px.
            <ScriptTitle as="p" text={cover.title} max={36} width={502} color={COLOR.paper} />
          ) : (
            <p style={{ margin: 0, fontFamily: FONT.display, fontWeight: 700, fontSize: 20, textAlign: 'center', color: COLOR.paper, ...balance }}>{cover.title}</p>
          )}
          {cover.byline && (
            <p style={{ margin: 0, fontSize: 12, letterSpacing: '0.3em', textTransform: 'uppercase', color: COLOR.lavender }}>{cover.byline}</p>
          )}
        </div>
      </div>
    </div>
  )
}
