import { useContext } from 'react'
import { EdgeContext, PhotoSourceContext } from './measure'
import { COVER_STRENGTH_DEFAULT, type CoverData } from './cover'
import { Decor, Dot, Leaf, PageFrame, Sprig } from './parts'
import { CoverColorPhoto, Scrim, TurnedCoverPhoto } from './turned'
import { SCRIM_HOST, TEXT_OFF, coverDraw, isStrong } from '../coverLook'
import type { CoverPieceKey, CoverTextKey } from '../../types'
import { FLEX_BASELINE, FLEX_COLUMN, FLEX_ROW, placeInset, placeWidth, transformOf } from '../coverPlace'
import { Placed } from './placed'
import { useCoverMeasure } from './measure'
import { balance, lengthScale, photoUrl, splitWordmark } from './style'
import { FONT, alpha, useBookTheme } from '../tokens'
import { photoRectPx } from '../edge'
import { ScriptTitle } from './ScriptTitle'

/**
 * CoverScript.dc.html: cover option B, front. Navy, flowing script, a faint
 * photo behind, gold K with a sketched outline (filters bk-sk1, bk-sk2).
 */
export default function CoverScript({ cover }: { cover: CoverData }) {
  const { color: COLOR, bg: BG } = useBookTheme()
  const source = useContext(PhotoSourceContext)
  // Edge safety Strict (edge.ts): the faint photo keeps 0.25 in from the trim, navy around it; otherwise the whole cover.
  const edge = useContext(EdgeContext)
  const box = photoRectPx('cover-b', 0, 'right', edge)!
  const photo = cover.frontPhoto
  // Book settings: how strongly the faint photo shows (0 prints none).
  const strength = cover.frontStrength ?? COVER_STRENGTH_DEFAULT
  // Photo-only covers (coverLook.ts): above 60 the photo comes in in color; words, decoration and the scrim can be switched.
  const d = coverDraw('b', 'front', strength, cover.frontSide, !!photo)
  const host = (k: CoverTextKey) => (d.show(k) ? (d.scrim ? SCRIM_HOST : {}) : TEXT_OFF)
  const wash = (k: CoverTextKey) => (d.show(k) && d.scrim ? <Scrim tone={d.scrim} /> : null)
  const mark = splitWordmark(cover.title)
  // The design sets "ristory" (7 letters) at 118 px; longer titles step down.
  const k = lengthScale(mark.rest, 7, 0.4)
  const initialSize = Math.round(230 * Math.max(0.6, Math.sqrt(k)))
  // Moved and sized text (coverPlace.ts): each piece at its default renders as before.
  const measure = useCoverMeasure()
  const limit = placeWidth(placeInset(edge, isStrong(d.strength) && !!photo))
  const at = (key: CoverPieceKey) => transformOf(d.place?.[key])
  // The title and its linked pieces get one wrapper only when the title itself is moved or sized, or the panel measures them.
  const inGroup = !!at('title')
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
        <Sprig x={96} y={168} r={-25} s={1.3} color={COLOR.coral} fill />
        <Leaf x={150} y={250} r={60} color={COLOR.teal} />
        <Sprig x={566} y={150} r={30} s={1.1} color={COLOR.cream} fill />
        <Leaf x={596} y={250} r={-40} s={1.2} color={COLOR.coral} />
        <Sprig x={336} y={100} r={-6} s={0.9} color={COLOR.gold} fill />
        <Sprig x={84} y={500} r={22} s={1.2} color={COLOR.teal} fill />
        <Leaf x={132} y={586} r={-50} color={COLOR.gold} />
        <Sprig x={588} y={520} r={-30} s={1.3} color={COLOR.coral} fill />
        <Leaf x={540} y={600} r={40} s={1.1} color={COLOR.cream} />
        <Sprig x={220} y={620} r={-14} s={0.8} color={COLOR.cream} fill />
        <Leaf x={430} y={616} r={160} color={COLOR.teal} />
        <Dot x={190} y={120} color={COLOR.teal} />
        <Dot x={480} y={96} color={COLOR.coral} />
        <Dot x={616} y={372} color={COLOR.cream} />
        <Dot x={52} y={340} color={COLOR.gold} />
        <Dot x={360} y={640} color={COLOR.coral} />
      </Decor>
      )}
      <div style={{ position: 'relative', height: '100%', boxSizing: 'border-box', padding: '120px 60px 52px 60px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        {(() => {
          const title =
            cover.titleFont === 'script' ? (
              // 058: the whole title in the date headings' script at one size (no oversized initial), the initial still gold,
              // fitted inside the 552 px column (60 px from the trim, past the 0.25 in line).
              // Centered in the height the wordmark takes (its "The" and the 230 px initial), so the cover keeps its balance.
              <Placed piece="title" t={inGroup ? null : at('title')} limit={limit} off={!d.show('title')} style={{ minHeight: 210, display: 'flex', alignItems: 'center', justifyContent: 'center', ...host('title') }} copyStyle={FLEX_ROW}>
                {wash('title')}
                <ScriptTitle
                  text={cover.title}
                  max={104}
                  width={552}
                  color={COLOR.cream}
                  accent={mark.initial ? { index: mark.lead ? mark.lead.length + 1 : 0, color: COLOR.gold } : undefined}
                />
              </Placed>
            ) : (
              <>
              {mark.lead && <Placed as="p" piece="lead" t={at('lead')} limit={limit} off={!d.show('title')} style={{ margin: 0, fontFamily: FONT.script, fontSize: 56, lineHeight: 1, color: COLOR.cream, ...host('title') }}>{wash('title')}{mark.lead}</Placed>}
              <Placed as="h1" piece="title" t={inGroup ? null : at('title')} limit={limit} off={!d.show('title')} style={{ margin: 0, display: 'flex', alignItems: 'baseline', justifyContent: 'center', fontFamily: FONT.script, fontWeight: 400, lineHeight: 1, ...host('title') }} copyStyle={FLEX_BASELINE}>
                {wash('title')}
                <Placed as="span" piece="initial" t={at('initial')} limit={limit} off={!d.show('title')} style={{ position: 'relative', display: 'inline-block', fontSize: initialSize, color: COLOR.gold, marginRight: 4 }}>
                  {mark.initial}
                  <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, color: 'transparent', WebkitTextStroke: `1.5px ${COLOR.white}`, filter: 'url(#bk-sk1)' }}>{mark.initial}</span>
                  <span aria-hidden="true" style={{ position: 'absolute', left: 2, top: 1, color: 'transparent', WebkitTextStroke: `0.8px ${alpha(COLOR.white, 0.75)}`, filter: 'url(#bk-sk2)' }}>{mark.initial}</span>
                </Placed>
                <span style={{ fontSize: Math.round(118 * k), color: COLOR.cream, ...balance }}>{mark.rest}</span>
              </Placed>
              </>
            )
          const swash = at('swash') ? (
            <Placed piece="swash" t={at('swash')} limit={limit} off={!d.show('title')} style={{ marginTop: -4, display: 'flex' }} copyStyle={FLEX_ROW}>
              <svg aria-hidden="true" viewBox="0 0 340 20" width="300" height="18" style={d.show('title') ? {} : TEXT_OFF}>
                <path d="M2 12 C 60 2, 120 20, 180 9 S 296 4, 338 11" stroke={COLOR.gold} strokeWidth="2" fill="none" strokeLinecap="round" />
              </svg>
            </Placed>
          ) : (
            <svg aria-hidden="true" viewBox="0 0 340 20" width="300" height="18" style={{ marginTop: -4, ...(d.show('title') ? {} : TEXT_OFF) }} {...(measure && d.show('title') ? { 'data-cover-piece': 'swash' } : {})}>
              <path d="M2 12 C 60 2, 120 20, 180 9 S 296 4, 338 11" stroke={COLOR.gold} strokeWidth="2" fill="none" strokeLinecap="round" />
            </svg>
          )
          // The title with its linked pieces moves as one ("The", the initial, the swash) when the title is moved or sized.
          return inGroup ? (
            <Placed piece="title" t={at('title')} limit={limit} off={!d.show('title')} style={FLEX_COLUMN} copyStyle={FLEX_COLUMN}>
              {title}
              {swash}
            </Placed>
          ) : (
            <>
              {title}
              {swash}
            </>
          )
        })()}
        {cover.subtitle && (
          <Placed as="p" piece="subtitle" t={at('subtitle')} limit={limit} off={!d.show('subtitle')} style={{ margin: '20px 0 0 0', fontFamily: FONT.script, fontSize: Math.round(42 * lengthScale(cover.subtitle, 22, 0.6)), lineHeight: 1.1, textAlign: 'center', color: COLOR.gold, ...balance, ...host('subtitle') }}>{wash('subtitle')}{cover.subtitle}</Placed>
        )}
        {cover.dateLine && (
          <Placed as="p" piece="date" t={at('date')} limit={limit} off={!d.show('date')} style={{ margin: '16px 0 0 0', fontSize: 12, letterSpacing: '0.24em', textTransform: 'uppercase', color: COLOR.creamSoft, ...host('date') }}>{wash('date')}{cover.dateLine}</Placed>
        )}
        {cover.byline && (
          <Placed as="p" piece="byline" t={at('byline')} limit={limit} off={!d.show('byline')} style={{ margin: 'auto 0 0 0', fontSize: 12, letterSpacing: '0.32em', textTransform: 'uppercase', color: COLOR.cream, ...host('byline') }}>{wash('byline')}{cover.byline}</Placed>
        )}
      </div>
    </PageFrame>
  )
}
