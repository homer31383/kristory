import type { CoverData } from './cover'
import { Decor, Leaf, PageFrame, Sprig } from './parts'
import { balance, lengthScale, splitWordmark } from './style'
import { FONT, useBookTheme } from '../tokens'

/** The title page's decoration (Title.dc.html), shared with the title and dedication page (061). */
export function TitleDecor() {
  const { color: COLOR } = useBookTheme()
  return (
    <Decor>
      <Sprig x={92} y={150} r={-24} s={1.2} color={COLOR.coral} fill />
      <Leaf x={140} y={226} r={58} color={COLOR.teal} />
      <Sprig x={580} y={560} r={28} s={1.2} color={COLOR.teal} fill />
      <Leaf x={532} y={616} r={-44} color={COLOR.gold} />
    </Decor>
  )
}

/** The title block (Title.dc.html): "The", the wordmark, the swash, the subtitle and the date line, as the title page sets them. */
export function TitleBlock({ cover }: { cover: CoverData }) {
  const { color: COLOR } = useBookTheme()
  const mark = splitWordmark(cover.title)
  // The design sets "ristory" (7 letters) at 104 px; longer titles step down.
  const k = lengthScale(mark.rest, 7, 0.4)
  return (
    <>
        {mark.lead && <p style={{ margin: 0, fontFamily: FONT.script, fontSize: 46, lineHeight: 1, color: COLOR.ink }}>{mark.lead}</p>}
        <h1 style={{ margin: 0, display: 'flex', alignItems: 'baseline', justifyContent: 'center', fontFamily: FONT.script, fontWeight: 400, lineHeight: 1 }}>
          <span style={{ fontSize: Math.round(190 * Math.max(0.6, Math.sqrt(k))), color: COLOR.goldDeep, marginRight: 4 }}>{mark.initial}</span>
          <span style={{ fontSize: Math.round(104 * k), color: COLOR.ink, ...balance }}>{mark.rest}</span>
        </h1>
        <svg aria-hidden="true" viewBox="0 0 340 20" width="260" height="16" style={{ marginTop: -2 }}>
          <path d="M2 12 C 60 2, 120 20, 180 9 S 296 4, 338 11" stroke={COLOR.goldDeep} strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
        {cover.subtitle && (
          <p style={{ margin: '18px 0 0 0', fontStyle: 'italic', fontSize: 19, textAlign: 'center', color: COLOR.slate, ...balance }}>{cover.subtitle}</p>
        )}
        {cover.dateLine && (
          <p style={{ margin: '14px 0 0 0', fontSize: 12, letterSpacing: '0.24em', textTransform: 'uppercase', color: COLOR.slate }}>{cover.dateLine}</p>
        )}
    </>
  )
}

/** The byline at the foot of the title page. */
export function TitleByline({ cover }: { cover: CoverData }) {
  const { color: COLOR } = useBookTheme()
  return (
    <>
        {cover.byline && (
          <p style={{ margin: 'auto 0 0 0', fontSize: 12, letterSpacing: '0.32em', textTransform: 'uppercase', color: COLOR.ink }}>{cover.byline}</p>
        )}
    </>
  )
}

/** Title.dc.html: white title page with the script wordmark. */
export default function Title({ cover }: { cover: CoverData }) {
  const { color: COLOR } = useBookTheme()
  return (
    <PageFrame background={COLOR.white} color={COLOR.ink}>
      <TitleDecor />
      <div style={{ position: 'relative', height: '100%', boxSizing: 'border-box', padding: '110px 60px 56px 60px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <TitleBlock cover={cover} />
        <TitleByline cover={cover} />
      </div>
    </PageFrame>
  )
}
