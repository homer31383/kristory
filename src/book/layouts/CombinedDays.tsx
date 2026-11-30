import { Decor, EntryHeader, Folio, PageFrame, Photo, Sprig, TextBlocks, type LayoutProps } from './parts'
import { pad } from './style'
import { TYPE, alpha, useBookTheme } from '../tokens'
import { edgeSafety, fitFrame, pagePhotoPx } from '../edge'
import { B_GAP, B_PHOTO, BAND_GAP, bandRows, dayTextStyle, type CombinedLook, type DayTextStyle } from '../combinedLook'
import type { PdPlan } from '../photoDays'
import type { BookPage, PagePhoto, QuietHalf } from '../paginate'

/**
 * Combined days (051): 2 to 4 days on one page, each with its own heading
 * and text. From docs/book-layouts/kristory-new-layouts/Combined*.dc.html
 * (do not restyle): a white page, the days' photos in a band on top with a
 * day chip on each (A2, A3, A4: three equal photos for three days, two rows
 * of 144 px for four photos on a four-day page), or a row per day with its
 * photo on the outer side (B); a page the days' text runs onto has no
 * photos and "continued" after the weekday (Cont). A page with no photos is
 * the A look with no band. Sizes and the band's geometry are in
 * combinedLook.ts (pagePhotoPx() reads the same numbers, so DPI, crops and
 * thumbnails match).
 *
 * The sprig sits in the outer bottom corner: as drawn on a left page (A, B)
 * or a right page (Cont), mirrored on the other side.
 *
 * Days with no text (look 'p', photoDays.ts) print as the photo templates
 * do: a white page with no decoration, each day's heading with its photos
 * under it where the plan puts them, and the folio at the templates' place.
 */
export default function CombinedDays({ page }: LayoutProps) {
  const { color: COLOR } = useBookTheme()
  const look: CombinedLook = page.combo ?? { style: 'a', days: page.quiet?.length ?? 2 }
  if (look.style === 'p' && look.plan) return <PhotoDays page={page} plan={look.plan} />
  const st = dayTextStyle(look)
  const halves = page.quiet ?? []
  const starts = halves.map((_, k) => halves.slice(0, k).reduce((n, q) => n + q.blocks.length, 0))
  // Edge safety: the text box ends 0.25 in above the trim (edge.ts).
  const f = fitFrame(page.edge, 40)
  const left = page.side === 'left'
  const cont = look.style === 'cont'
  const sprig = cont ? { x: left ? 636 : 36, r: left ? 12 : -12, color: COLOR.sprigBlue } : { x: left ? 634 : 38, r: left ? 14 : -14, color: COLOR.teal }
  const band = look.style === 'a' && page.photos.length > 0
  const header = (q: QuietHalf) => (
    <EntryHeader
      entryDate={q.entryDate}
      heading={q.heading}
      dateLine={q.dateLine}
      badges={q.badges}
      tone="light"
      marginBottom={st.marginBottom}
      size={st.size}
      smallSize={st.smallSize}
      gap={st.gap}
      badgeSize={st.badge}
      weekday={st.weekday}
      smallSpacing={st.spacing}
      continued={!!q.continued}
    />
  )
  const text = (q: QuietHalf, k: number) => (
    <TextBlocks blocks={q.blocks} tone="light" startIndex={starts[k]} gap={st.blockGap} baseStyle={{ fontSize: st.body, lineHeight: st.line, paddingLeft: st.padL }} />
  )
  // A photo page that is a day of its own prints only its photos: in the band (A), or in its row (B).
  const shown = halves.map((q, k) => ({ q, k })).filter(({ q }) => !q.bare || (look.style === 'b' && q.photo != null))
  const rule = (n: number, s: DayTextStyle) =>
    n > 0 && s.between ? { marginTop: s.between.marginTop, paddingTop: s.between.paddingTop, borderTop: `1px solid ${COLOR.ruleSoft}` } : undefined

  return (
    <PageFrame background={COLOR.white} color={COLOR.ink}>
      <Decor>
        <Sprig x={sprig.x} y={652} r={sprig.r} s={0.8} color={sprig.color} fill />
      </Decor>
      <div data-fit-box="" style={{ position: 'relative', height: f.height, boxSizing: 'border-box', padding: pad(page.side, 40, f.bottom), display: 'flex', flexDirection: 'column' }}>
        {band && (
          <div data-combined-band="" style={{ display: 'flex', flexDirection: 'column', gap: BAND_GAP, flexShrink: 0 }}>
            {bandRows(look, page.photos.length).map((row, r) => (
              <div key={r} style={{ display: 'flex', gap: BAND_GAP }}>
                {row.map((i) => {
                  const rect = pagePhotoPx(page, i)
                  return <DayPhoto key={i} photo={page.photos[i]} width={rect.w} height={rect.h} tight={look.days >= 4} />
                })}
              </div>
            ))}
          </div>
        )}
        {look.style === 'b' ? (
          shown.map(({ q, k }, n) => (
            <div key={q.itemId} data-item={q.itemId} data-combined-row="" style={{ display: 'flex', flexDirection: left ? 'row' : 'row-reverse', gap: B_GAP, ...rule(n, st) }}>
              {q.photo != null && page.photos[q.photo] && <DayPhoto photo={page.photos[q.photo]} width={B_PHOTO.w} height={B_PHOTO.h} tight />}
              <div style={{ flex: 1, minWidth: 0 }}>
                {!q.bare && header(q)}
                {text(q, k)}
              </div>
            </div>
          ))
        ) : look.style === 'a' && look.days >= 4 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 10, rowGap: 12, marginTop: band ? st.afterBand : 0 }}>
            {shown.map(({ q, k }) => (
              <div key={q.itemId} data-item={q.itemId}>
                {header(q)}
                {text(q, k)}
              </div>
            ))}
          </div>
        ) : (
          shown.map(({ q, k }, n) => (
            <div key={q.itemId} data-item={q.itemId} style={n === 0 ? (band ? { marginTop: st.afterBand } : undefined) : rule(n, st)}>
              {header(q)}
              {text(q, k)}
            </div>
          ))
        )}
        <Folio page={page} color={COLOR.slate} />
      </div>
    </PageFrame>
  )
}

/** A photo with its day chip in the bottom left corner ("Jul 17"), as drawn; the chip lets taps through to the photo. */
function DayPhoto({ photo, width, height, tight }: { photo: PagePhoto | undefined; width: number; height: number; tight: boolean }) {
  const { color: COLOR } = useBookTheme()
  return (
    <div style={{ position: 'relative', width, height, flex: 'none' }}>
      <Photo photo={photo} width={width} height={height} style={{ borderRadius: 2 }} />
      {photo?.chip && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: 6,
            bottom: 6,
            padding: tight ? '2px 6px' : '3px 7px',
            borderRadius: 2,
            background: alpha(COLOR.ink, 0.74),
            color: COLOR.white,
            fontSize: 10,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
          }}
        >
          {photo.chip}
        </span>
      )}
    </div>
  )
}

/** The folio's top on a photo-only page, as on the photo templates (630 under Safe margins or Strict). */
const PD_FOLIO_TOP = 636
const PD_FOLIO_TOP_SAFE = 630

/** Days with no text: each day's heading, its photos under it (no chips, no captions), and the folio. */
function PhotoDays({ page, plan }: { page: BookPage; plan: PdPlan }) {
  const { color: COLOR } = useBookTheme()
  const halves = page.quiet ?? []
  const folioTop = edgeSafety(page.edge) === 'off' ? PD_FOLIO_TOP : PD_FOLIO_TOP_SAFE
  const big = plan.head.size >= 38
  const starts = plan.days.map((_, k) => plan.days.slice(0, k).reduce((n, d) => n + d.rects.length, 0))
  return (
    <PageFrame background={COLOR.white} color={COLOR.ink}>
      {plan.days.map((d, k) => {
        const q = halves[k]
        return (
          <div key={k} data-item={q?.itemId} data-photo-day={k} style={{ position: 'absolute', left: d.x, top: d.y, width: d.w, height: d.h }}>
            {q && (
              <EntryHeader
                entryDate={q.entryDate}
                heading={q.heading}
                dateLine={q.dateLine}
                badges={q.badges}
                tone="light"
                marginBottom={0}
                size={plan.head.size}
                smallSize={plan.head.small}
                gap={big ? 12 : 8}
                badgeSize={big ? 20 : 18}
                weekday={plan.head.weekday}
                continued={!!q.continued}
              />
            )}
            {d.rects.map((_, j) => {
              const i = starts[k] + j
              const r = pagePhotoPx(page, i)
              if (!page.photos[i] || r.w <= 0 || r.h <= 0) return null
              return (
                <div key={j} style={{ position: 'absolute', left: r.x - d.x, top: r.y - d.y }}>
                  <Photo photo={page.photos[i]} width={r.w} height={r.h} style={{ borderRadius: 2 }} />
                </div>
              )
            })}
          </div>
        )
      })}
      <div style={{ position: 'absolute', left: 48, right: 48, top: folioTop }}>
        <div style={{ marginTop: -TYPE.folioGap }}>
          <Folio page={page} color={COLOR.slate} />
        </div>
      </div>
    </PageFrame>
  )
}
