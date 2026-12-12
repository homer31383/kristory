import { cleanText } from '../str'
import { useContext } from 'react'
import { EdgeContext, PhotoSourceContext } from './measure'
import { COVER_STRENGTH_DEFAULT, type CoverData } from './cover'
import { Decor, Dot, Leaf, PageFrame, Sprig } from './parts'
import { CoverColorPhoto, Scrim, TurnedCoverPhoto } from './turned'
import { SCRIM_HOST, TEXT_OFF, coverDraw, isStrong } from '../coverLook'
import type { CoverPieceKey, CoverTextKey } from '../../types'
import { placeInset, placeWidth, transformOf } from '../coverPlace'
import { Placed } from './placed'
import { balance, lengthScale, photoUrl } from './style'
import { FONT, alpha, useBookTheme } from '../tokens'
import { photoRectPx } from '../edge'

/** BackScript.dc.html: cover option B, back. The quote's last two words are set in gold script. */
export default function BackScript({ cover }: { cover: CoverData }) {
  const { color: COLOR, bg: BG } = useBookTheme()
  const source = useContext(PhotoSourceContext)
  // Edge safety Strict (edge.ts): the faint photo keeps 0.25 in from the trim, navy around it; otherwise the whole cover.
  const edge = useContext(EdgeContext)
  const box = photoRectPx('back-b', 0, 'right', edge)!
  const photo = cover.backPhoto
  // Book settings: how strongly the faint photo shows (0 prints none).
  const strength = cover.backStrength ?? COVER_STRENGTH_DEFAULT
  // Photo-only covers (coverLook.ts): above 60 the photo comes in in color; words, decoration and the scrim can be switched.
  const d = coverDraw('b', 'back', strength, cover.backSide, !!photo)
  const host = (k: CoverTextKey) => (d.show(k) ? (d.scrim ? SCRIM_HOST : {}) : TEXT_OFF)
  const wash = (k: CoverTextKey) => (d.show(k) && d.scrim ? <Scrim tone={d.scrim} /> : null)
  const words = cleanText(cover.backQuote).split(/\s+/)
  const tail = words.length > 2 ? words.slice(-2).join(' ') : ''
  const head = tail ? words.slice(0, -2).join(' ') + ' ' : cover.backQuote
  // Moved and sized text (coverPlace.ts): each piece at its default renders as before.
  const limit = placeWidth(placeInset(edge, isStrong(d.strength) && !!photo))
  const at = (key: CoverPieceKey) => transformOf(d.place?.[key])
  return (
    <PageFrame background={BG.navy('50% 47%', '72% 64%')} color={COLOR.cream}>
      {photo && d.faint > 0 && photo.photo.turn && (
        <TurnedCoverPhoto photo={photo} box={box} src={photoUrl(photo.photo, source)} opacity={d.faint} />
      )}
      {photo && d.faint > 0 && !photo.photo.turn && (
        <img
          src={photoUrl(photo.photo, source)}
          alt=""
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: box.x,
            top: box.y,
            width: box.w,
            height: box.h,
            objectFit: 'cover',
            objectPosition: `${Math.round(photo.focalX * 100)}% ${Math.round(photo.focalY * 100)}%`,
            filter: 'grayscale(1) brightness(0.62) contrast(1.15)',
            mixBlendMode: 'luminosity',
            opacity: d.faint,
          }}
        />
      )}
      {d.anyText && (
        <div aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, width: 672, height: 672, background: `radial-gradient(ellipse 58% 50% at 50% 48%, ${alpha(COLOR.navyDeep, 0.62)} 0%, ${alpha(COLOR.navyDeep, 0.28)} 62%, ${alpha(COLOR.navyDeep, 0)} 100%)` }} />
      )}
      {photo && d.color > 0 && <CoverColorPhoto photo={photo} box={box} src={photoUrl(photo.photo, source)} opacity={d.color} />}
      {d.decor && (
      <Decor>
        <Sprig x={110} y={150} r={20} s={1.2} color={COLOR.teal} fill />
        <Leaf x={70} y={230} r={-50} color={COLOR.coral} />
        <Sprig x={570} y={160} r={-28} s={1.3} color={COLOR.coral} fill />
        <Leaf x={600} y={250} r={40} s={1.1} color={COLOR.cream} />
        <Sprig x={96} y={560} r={-18} s={1.1} color={COLOR.cream} fill />
        <Leaf x={160} y={620} r={55} color={COLOR.gold} />
        <Sprig x={576} y={570} r={26} s={1.2} color={COLOR.gold} fill />
        <Leaf x={520} y={620} r={-45} s={1.1} color={COLOR.teal} />
        <Dot x={200} y={96} color={COLOR.coral} />
        <Dot x={470} y={104} color={COLOR.cream} />
        <Dot x={48} y={400} color={COLOR.teal} />
        <Dot x={624} y={420} color={COLOR.gold} />
      </Decor>
      )}
      <div style={{ position: 'relative', height: '100%', boxSizing: 'border-box', padding: '150px 84px 56px 84px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between' }}>
        <Placed as="p" piece="quote" t={at('quote')} limit={limit} off={!d.show('quote')} style={{ margin: 0, fontStyle: 'italic', fontSize: 24, lineHeight: 1.45, textAlign: 'center', color: COLOR.cream, ...balance, ...host('quote') }}>
          {wash('quote')}
          {head}
          {tail && (
            <span style={{ fontFamily: FONT.script, fontStyle: 'normal', fontSize: 40, lineHeight: 1, color: COLOR.gold }}>{tail}</span>
          )}
        </Placed>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <Placed as="p" piece="title" t={at('title')} limit={limit} off={!d.show('title')} style={{ margin: 0, fontFamily: FONT.script, fontSize: Math.round(44 * lengthScale(cover.title, 14, 0.5)), lineHeight: 1, textAlign: 'center', color: COLOR.gold, ...balance, ...host('title') }}>{wash('title')}{cover.title}</Placed>
          {cover.byline && (
            <Placed as="p" piece="byline" t={at('byline')} limit={limit} off={!d.show('byline')} style={{ margin: 0, fontSize: 12, letterSpacing: '0.32em', textTransform: 'uppercase', color: COLOR.cream, ...host('byline') }}>{wash('byline')}{cover.byline}</Placed>
          )}
        </div>
      </div>
    </PageFrame>
  )
}
