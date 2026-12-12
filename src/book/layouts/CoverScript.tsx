import { useContext } from 'react'
import { EdgeContext, PhotoSourceContext } from './measure'
import { COVER_STRENGTH_DEFAULT, type CoverData } from './cover'
import { Decor, Dot, Leaf, PageFrame, Sprig } from './parts'
import { CoverColorPhoto, Scrim, TurnedCoverPhoto } from './turned'
import { SCRIM_HOST, TEXT_OFF, coverDraw } from '../coverLook'
import type { CoverTextKey } from '../../types'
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
  const box = photoRectPx('cover-b', 0, 'right', useContext(EdgeContext))!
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
        {cover.titleFont === 'script' ? (
          // 058: the whole title in the date headings' script at one size (no oversized initial), the initial still gold,
          // fitted inside the 552 px column (60 px from the trim, past the 0.25 in line).
          // Centered in the height the wordmark takes (its "The" and the 230 px initial), so the cover keeps its balance.
          <div style={{ minHeight: 210, display: 'flex', alignItems: 'center', justifyContent: 'center', ...host('title') }}>
            {wash('title')}
            <ScriptTitle
              text={cover.title}
              max={104}
              width={552}
              color={COLOR.cream}
              accent={mark.initial ? { index: mark.lead ? mark.lead.length + 1 : 0, color: COLOR.gold } : undefined}
            />
          </div>
        ) : (
          <>
          {mark.lead && <p style={{ margin: 0, fontFamily: FONT.script, fontSize: 56, lineHeight: 1, color: COLOR.cream, ...host('title') }}>{wash('title')}{mark.lead}</p>}
          <h1 style={{ margin: 0, display: 'flex', alignItems: 'baseline', justifyContent: 'center', fontFamily: FONT.script, fontWeight: 400, lineHeight: 1, ...host('title') }}>
            {wash('title')}
            <span style={{ position: 'relative', display: 'inline-block', fontSize: initialSize, color: COLOR.gold, marginRight: 4 }}>
              {mark.initial}
              <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, color: 'transparent', WebkitTextStroke: `1.5px ${COLOR.white}`, filter: 'url(#bk-sk1)' }}>{mark.initial}</span>
              <span aria-hidden="true" style={{ position: 'absolute', left: 2, top: 1, color: 'transparent', WebkitTextStroke: `0.8px ${alpha(COLOR.white, 0.75)}`, filter: 'url(#bk-sk2)' }}>{mark.initial}</span>
            </span>
            <span style={{ fontSize: Math.round(118 * k), color: COLOR.cream, ...balance }}>{mark.rest}</span>
          </h1>
          </>
        )}
        <svg aria-hidden="true" viewBox="0 0 340 20" width="300" height="18" style={{ marginTop: -4, ...(d.show('title') ? {} : TEXT_OFF) }}>
          <path d="M2 12 C 60 2, 120 20, 180 9 S 296 4, 338 11" stroke={COLOR.gold} strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
        {cover.subtitle && (
          <p style={{ margin: '20px 0 0 0', fontFamily: FONT.script, fontSize: Math.round(42 * lengthScale(cover.subtitle, 22, 0.6)), lineHeight: 1.1, textAlign: 'center', color: COLOR.gold, ...balance, ...host('subtitle') }}>{wash('subtitle')}{cover.subtitle}</p>
        )}
        {cover.dateLine && (
          <p style={{ margin: '16px 0 0 0', fontSize: 12, letterSpacing: '0.24em', textTransform: 'uppercase', color: COLOR.creamSoft, ...host('date') }}>{wash('date')}{cover.dateLine}</p>
        )}
        {cover.byline && (
          <p style={{ margin: 'auto 0 0 0', fontSize: 12, letterSpacing: '0.32em', textTransform: 'uppercase', color: COLOR.cream, ...host('byline') }}>{wash('byline')}{cover.byline}</p>
        )}
      </div>
    </PageFrame>
  )
}
