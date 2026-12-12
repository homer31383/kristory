import { useContext } from 'react'
import type { CoverData } from './cover'
import { balance, photoUrl } from './style'
import { EdgeContext, PhotoSourceContext } from './measure'
import { photoRectPx } from '../edge'
import { CoverColorPhoto, Scrim } from './turned'
import { SCRIM_HOST, TEXT_OFF, coverDraw, isStrong } from '../coverLook'
import { FLEX_ROW, composed, placeInset, placeWidth, transformOf } from '../coverPlace'
import { Placed } from './placed'
import { useCoverMeasure } from './measure'
import type { CoverPieceKey, CoverTextKey } from '../../types'
import { FONT, alpha, useAuthorMarks, useBookTheme } from '../tokens'
import { ScriptTitle } from './ScriptTitle'

/** BackCover.dc.html: the older back cover, option A. */
export default function BackCover({ cover }: { cover: CoverData }) {
  const { color: COLOR } = useBookTheme()
  const neutral = useAuthorMarks() === 'none'
  const source = useContext(PhotoSourceContext)
  const edge = useContext(EdgeContext)
  const box = photoRectPx('back-b', 0, 'right', edge)!
  // Photo-only covers (coverLook.ts): style A can show the back photo (none as designed), and its words, frame and scrim can be switched.
  const d = coverDraw('a', 'back', 0, cover.backSide, !!cover.backPhoto)
  const photo = d.color > 0 ? cover.backPhoto : undefined
  const host = (k: CoverTextKey) => (d.show(k) ? (d.scrim ? SCRIM_HOST : {}) : TEXT_OFF)
  const wash = (k: CoverTextKey) => (d.show(k) && d.scrim ? <Scrim tone={d.scrim} /> : null)
  const dots = d.decor && (d.show('quote') || d.show('title'))
  // Moved and sized text (coverPlace.ts): each piece at its default renders as before; the dots go with the names.
  const measure = useCoverMeasure()
  const limit = placeWidth(placeInset(edge, isStrong(d.strength) && !!photo))
  const at = (key: CoverPieceKey) => transformOf(d.place?.[key])
  return (
    <div style={{ width: 672, height: 672, boxSizing: 'border-box', padding: 36, background: COLOR.plum, color: COLOR.paper, fontFamily: FONT.body, ...(photo ? { position: 'relative' } : {}) }}>
      {photo && <CoverColorPhoto photo={photo} box={box} src={photoUrl(photo.photo, source)} opacity={d.color} />}
      <div style={{ height: '100%', boxSizing: 'border-box', border: `1px solid ${alpha(COLOR.paper, 0.5)}`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 28, padding: '44px 48px', ...(photo ? { position: 'relative' } : {}), ...(d.decor ? {} : { borderColor: 'transparent' }) }}>
        <Placed as="p" piece="quote" t={at('quote')} limit={limit} off={!d.show('quote')} style={{ margin: 0, fontStyle: 'italic', fontSize: 24, lineHeight: 1.4, textAlign: 'center', color: COLOR.paper, ...balance, ...host('quote') }}>{wash('quote')}{cover.backQuote}</Placed>
        <Placed piece="dots" t={composed(d.place?.byline, d.place?.dots)} limit={limit} off={!dots} style={{ display: 'flex', alignItems: 'center', gap: 12, ...(dots ? {} : TEXT_OFF) }} copyStyle={{ ...FLEX_ROW, gap: 12 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: neutral ? COLOR.lavender : COLOR.chrisMid }} />
          <span style={{ width: 56, height: 1, background: alpha(COLOR.paper, 0.6) }} />
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: neutral ? COLOR.lavender : COLOR.kristaLight }} />
        </Placed>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          {cover.titleFont === 'script' ? (
            // 058: the script on the back too, inside the frame's 502 px.
            d.show('title') && !d.scrim && !at('title') && !measure ? (
              <ScriptTitle as="p" text={cover.title} max={36} width={502} color={COLOR.paper} />
            ) : (
              <Placed piece="title" t={at('title')} limit={limit} off={!d.show('title')} style={host('title')}>
                {wash('title')}
                <ScriptTitle as="p" text={cover.title} max={36} width={502} color={COLOR.paper} />
              </Placed>
            )
          ) : (
            <Placed as="p" piece="title" t={at('title')} limit={limit} off={!d.show('title')} style={{ margin: 0, fontFamily: FONT.display, fontWeight: 700, fontSize: 20, textAlign: 'center', color: COLOR.paper, ...balance, ...host('title') }}>{wash('title')}{cover.title}</Placed>
          )}
          {cover.byline && (
            <Placed as="p" piece="byline" t={at('byline')} limit={limit} off={!d.show('byline')} style={{ margin: 0, fontSize: 12, letterSpacing: '0.3em', textTransform: 'uppercase', color: COLOR.lavender, ...host('byline') }}>{wash('byline')}{cover.byline}</Placed>
          )}
        </div>
      </div>
    </div>
  )
}
