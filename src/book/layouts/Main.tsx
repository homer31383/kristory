import { useContext } from 'react'
import type { CoverData } from './cover'
import { balance, lengthScale, photoUrl, splitWordmark } from './style'
import { EdgeContext, PhotoSourceContext } from './measure'
import { photoRectPx } from '../edge'
import { CoverColorPhoto, Scrim } from './turned'
import { SCRIM_HOST, TEXT_OFF, coverDraw } from '../coverLook'
import type { CoverTextKey } from '../../types'
import { FONT, alpha, useAuthorMarks, useBookTheme } from '../tokens'
import { ScriptTitle } from './ScriptTitle'

/** Main.dc.html: the older front cover, option A. Deep indigo with the serif K. */
export default function Main({ cover }: { cover: CoverData }) {
  const { color: COLOR } = useBookTheme()
  const neutral = useAuthorMarks() === 'none'
  const source = useContext(PhotoSourceContext)
  const box = photoRectPx('cover-b', 0, 'right', useContext(EdgeContext))!
  // Photo-only covers (coverLook.ts): style A can show the cover photo (none as designed), and its words, frame and scrim can be switched.
  const d = coverDraw('a', 'front', 0, cover.frontSide, !!cover.frontPhoto)
  const photo = d.color > 0 ? cover.frontPhoto : undefined
  const host = (k: CoverTextKey) => (d.show(k) ? (d.scrim ? SCRIM_HOST : {}) : TEXT_OFF)
  const wash = (k: CoverTextKey) => (d.show(k) && d.scrim ? <Scrim tone={d.scrim} /> : null)
  // The author dots and rule sit between the words; they go with the frame, or when none of those words print.
  const dots = d.decor && (d.show('title') || d.show('subtitle') || d.show('date'))
  return (
    <div style={{ width: 672, height: 672, boxSizing: 'border-box', padding: 36, background: COLOR.plum, color: COLOR.paper, fontFamily: FONT.body, ...(photo ? { position: 'relative' } : {}) }}>
      {photo && <CoverColorPhoto photo={photo} box={box} src={photoUrl(photo.photo, source)} opacity={d.color} />}
      <div style={{ height: '100%', boxSizing: 'border-box', border: `1px solid ${alpha(COLOR.paper, 0.5)}`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', padding: '44px 24px 40px 24px', ...(photo ? { position: 'relative' } : {}), ...(d.decor ? {} : { borderColor: 'transparent' }) }}>
        <p style={{ margin: 0, minHeight: 15, fontSize: 12, letterSpacing: '0.32em', textTransform: 'uppercase', color: COLOR.lavender, ...host('byline') }}>{wash('byline')}{cover.byline}</p>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, ...host('title') }}>
          {wash('title')}
          <p style={{ margin: 0, fontFamily: FONT.body, fontWeight: 500, fontSize: 270, lineHeight: 0.9, color: COLOR.paper }}>{splitWordmark(cover.title).initial}</p>
          {cover.titleFont === 'script' ? (
            // 058: the date headings' script, fitted inside the frame's 550 px (60 px from the trim, past the 0.25 in line).
            <ScriptTitle text={cover.title} max={64} width={550} color={COLOR.paper} />
          ) : (
            <h1 style={{ margin: 0, fontFamily: FONT.display, fontWeight: 700, fontSize: Math.round(46 * lengthScale(cover.title, 14, 0.55)), lineHeight: 1.1, textAlign: 'center', color: COLOR.paper, ...balance }}>{cover.title}</h1>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, ...(dots ? {} : TEXT_OFF) }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: neutral ? COLOR.lavender : COLOR.chrisMid }} />
            <span style={{ width: 56, height: 1, background: alpha(COLOR.paper, 0.6) }} />
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: neutral ? COLOR.lavender : COLOR.kristaLight }} />
          </div>
          {cover.subtitle &&
            (cover.titleFont === 'script' && cover.subtitleScript ? (
              d.show('subtitle') && !d.scrim ? (
                <ScriptTitle as="p" text={cover.subtitle} max={34} width={550} color={COLOR.paper} />
              ) : (
                <div style={host('subtitle')}>
                  {wash('subtitle')}
                  <ScriptTitle as="p" text={cover.subtitle} max={34} width={550} color={COLOR.paper} />
                </div>
              )
            ) : (
              <p style={{ margin: 0, fontStyle: 'italic', fontSize: 19, textAlign: 'center', color: COLOR.paper, ...balance, ...host('subtitle') }}>{wash('subtitle')}{cover.subtitle}</p>
            ))}
          {cover.dateLine && (
            <p style={{ margin: 0, fontSize: 12, letterSpacing: '0.24em', textTransform: 'uppercase', color: COLOR.lavender, ...host('date') }}>{wash('date')}{cover.dateLine}</p>
          )}
        </div>
      </div>
    </div>
  )
}
