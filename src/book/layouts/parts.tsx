import { useContext, type CSSProperties, type ReactNode } from 'react'
import { MARK_BOLD, MARK_ITALIC, tokenRuns } from '../text'
import { photoPixels, type AuthorKey } from '../model'
import type { BookPage, PageBlock, PagePhoto } from '../paginate'
import { EdgeContext, MeasureContext, PageContext, PhotoSourceContext } from './measure'
import { hasSlot, lengthScale, photoUrl, pretty, ruleColor, scriptDate, type Tone } from './style'
import { FONT, TYPE, alpha, useAuthorMarks, useBookTheme } from '../tokens'
import { clampZoom, photoBox } from '../crop'
import { turnedElement } from '../rotate'
import { scaledPx } from '../textSize'
import { CAPTION_BAND_PX, CAPTION_FONT_PX, CHIP_INSET_PX, LABEL_INSET_PX, LABEL_PAD_X } from '../captions'
import { decorAt, pagePhotoPx } from '../edge'
import { focalOf } from '../faceCrop'
import { PageLookContext, badgeColor, headerColor, usePageColor, usePageTone } from '../pageColor'

/**
 * Pieces shared by the page layouts. Every value here is copied from the
 * design files in docs/book-layouts/; do not restyle.
 *
 * data-fit-* attributes let src/book/fit.tsx measure how much text fits:
 *  data-fit-box     the element that must not overflow
 *  data-fit-block   the span holding block n's words
 *  data-fit-dropcap the drop cap letter (first block only)
 */

export const PAGE_PX = 672

export interface LayoutProps {
  page: BookPage
}

export function PageFrame({ background, color, children }: { background: string; color: string; children: ReactNode }) {
  // A page color picked for the page (056): its background and text color in place of the layout's.
  const look = useContext(PageLookContext)
  if (look) {
    background = look.background
    color = look.text
  }
  return (
    <div
      style={{
        width: 672,
        height: 672,
        boxSizing: 'border-box',
        position: 'relative',
        overflow: 'hidden',
        background,
        color,
        fontFamily: FONT.body,
      }}
    >
      {children}
    </div>
  )
}

// ── Decorations ──────────────────────────────────────────────────────────────

export function Decor({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 672 672" width="672" height="672" style={{ position: 'absolute', left: 0, top: 0 }}>
      {children}
    </svg>
  )
}

function transform(x: number, y: number, r: number, s?: number) {
  return `translate(${x} ${y}) rotate(${r})${s !== undefined ? ` scale(${s})` : ''}`
}

// Under Edge safety 'strict' a decoration that crosses the 0.25 in line moves just inside it (decorAt() in edge.ts).

/** A sprig. fill mirrors the designs, where some sprigs also set fill. */
export function Sprig({ x, y, r, s, color, fill = false }: { x: number; y: number; r: number; s?: number; color: string; fill?: boolean }) {
  const at = decorAt(useContext(EdgeContext), 'sprig', x, y, r, s)
  return <use href="#bk-sprig" transform={transform(at.x, at.y, r, s)} style={fill ? { color, fill: color } : { color }} />
}

export function Leaf({ x, y, r, s, color }: { x: number; y: number; r: number; s?: number; color: string }) {
  const at = decorAt(useContext(EdgeContext), 'leaf', x, y, r, s)
  return <use href="#bk-leaf" transform={transform(at.x, at.y, r, s)} style={{ color }} />
}

export function Dot({ x, y, color }: { x: number; y: number; color: string }) {
  const at = decorAt(useContext(EdgeContext), 'dot', x, y)
  return <circle cx={at.x} cy={at.y} r="2.5" fill={color} />
}

// ── Header ───────────────────────────────────────────────────────────────────

/**
 * The header's two parts: the big script line (a custom page's title, else
 * the date) and the small caps line beside it (the full date under a title,
 * else the weekday). Both are empty for an untitled custom page whose date
 * is hidden.
 */
export function headerText(
  entryDate: string | undefined,
  heading: string | null | undefined,
  /** A journal entry's book-only date line (045): replaces the date; '' prints none. */
  dateLine?: string | null,
  /** The weekday's form: 'EEEE' (Thursday) or 'EEE' (Thu, combined four-day pages). */
  weekday = 'EEEE',
): { big: string; small: string } {
  const title = heading?.trim() || ''
  if (dateLine != null) {
    const line = dateLine.trim()
    return title ? { big: title, small: line } : { big: line, small: '' }
  }
  return {
    big: title || scriptDate(entryDate),
    small: title ? scriptDate(entryDate, 'MMMM d, yyyy') : scriptDate(entryDate, weekday),
  }
}

function badgeStyle(color: string, size = 22): CSSProperties {
  return {
    width: size,
    height: size,
    boxSizing: 'border-box',
    border: `1.5px solid ${color}`,
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: size / 2 + 1,
    fontWeight: 600,
    color,
  }
}

/** Script date, small-caps weekday and author badges, as on every entry page. */
export function EntryHeader({
  entryDate,
  heading,
  dateLine,
  badges,
  tone: toneProp,
  marginBottom = 12,
  size = 58,
  smallSize = 12,
  gap = 14,
  badgeSize = 22,
  weekday = 'long',
  smallSpacing = '0.22em',
  continued = false,
}: {
  entryDate?: string
  /** A custom page's title: set in the date's place, with the date small beside it. */
  heading?: string | null
  /** A journal entry's book-only date line (045). */
  dateLine?: string | null
  badges: AuthorKey[]
  tone: Tone
  marginBottom?: number
  /** The script date's size in px (58 as on most pages; the photo templates' 38). */
  size?: number
  /** The weekday's size in px. */
  smallSize?: number
  /** Between the date and the weekday. */
  gap?: number
  /** The author badges' size (22; combined pages 20, four days 18). */
  badgeSize?: number
  /** "Thursday" or "Thu" (combined four-day pages). */
  weekday?: 'long' | 'short'
  /** The weekday's letter spacing. */
  smallSpacing?: string
  /** Combined days (051): the day runs on from the page before, "continued" in italics after the weekday. */
  continued?: boolean
}) {
  const { color: COLOR } = useBookTheme()
  // A page in another color than its layout's (056) prints the parts in that color's tone.
  const tone = usePageTone(toneProp)
  const light = tone === 'light'
  const initial = (a: AuthorKey) => (a === 'chris' ? 'C' : 'K')
  // Badges on Pale blue-gray and Mid blue take their own tones of the authors' colors (4.5 to 1 there).
  const on = headerColor(tone, usePageColor())
  const text = headerText(entryDate, heading, dateLine, weekday === 'short' ? 'EEE' : 'EEEE')
  const big = text.big
  const small = text.small
  // Words typed for the book (a title or a date line) wrap and step down like a title; a date never breaks.
  const typed = !!heading?.trim() || dateLine != null
  // Nothing to say: no header at all, so the text starts at the top with no
  // empty 58 px line. Under badge_colors the badges keep a slim row.
  if (!big && !small) {
    if (badges.length === 0) return null
    return (
      <div data-region="heading" style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginBottom }}>
        {badges.map((a) => (
          <span key={a} style={badgeStyle(badgeColor(COLOR, on, a), badgeSize)}>{initial(a)}</span>
        ))}
      </div>
    )
  }
  // As designed, plus two guards for long dates in narrow columns (BandText):
  // the date never breaks, and the weekday wraps below it when there is no room.
  return (
    <div data-region="heading" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: gap, marginBottom }}>
      <h1
        style={{
          margin: 0,
          whiteSpace: typed ? 'normal' : 'nowrap',
          fontFamily: FONT.script,
          fontWeight: 400,
          fontSize: typed ? Math.round(size * lengthScale(big, 16, 0.6)) : size,
          lineHeight: 1.1,
          color: light ? COLOR.dateOnLight : COLOR.gold,
        }}
      >
        {big}
      </h1>
      {small && (
        <span style={{ fontSize: smallSize, letterSpacing: smallSpacing, textTransform: 'uppercase', color: light ? COLOR.slate : COLOR.creamSoft }}>
          {small}
        </span>
      )}
      {continued && <span style={{ fontSize: 13, fontStyle: 'italic', color: light ? COLOR.slate : COLOR.creamSoft }}>continued</span>}
      {badges.length === 1 ? (
        <span style={{ ...badgeStyle(badgeColor(COLOR, on, badges[0]), badgeSize), marginLeft: 'auto', alignSelf: 'center' }}>{initial(badges[0])}</span>
      ) : badges.length > 1 ? (
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignSelf: 'center' }}>
          {badges.map((a) => (
            <span key={a} style={badgeStyle(badgeColor(COLOR, on, a), badgeSize)}>{initial(a)}</span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

// ── Text ─────────────────────────────────────────────────────────────────────

/** A block's words as React nodes, with bold and italic kept. */
export function RichRuns({ block, skipFirstChar = false }: { block: PageBlock; skipFirstChar?: boolean }) {
  const runs = tokenRuns(block.tokens)
  if (skipFirstChar && runs[0]) runs[0] = { ...runs[0], t: runs[0].t.slice(1) }
  return (
    <>
      {runs.map((r, i) => {
        let node: ReactNode = r.t
        if (r.m & MARK_ITALIC) node = <em>{node}</em>
        if (r.m & MARK_BOLD) node = <strong>{node}</strong>
        return <span key={i}>{node}</span>
      })}
    </>
  )
}

/**
 * Each author's text with their colored rule. blockStyle lets a layout style
 * the second author differently, as TwoAuthors and SplitDay do.
 */
export function TextBlocks({
  blocks,
  tone: toneProp,
  firstMargin = 0,
  gap = 16,
  baseStyle,
  blockStyle,
  dropCap = false,
  startIndex = 0,
}: {
  blocks: PageBlock[]
  tone: Tone
  firstMargin?: number
  gap?: number
  baseStyle?: CSSProperties
  blockStyle?: (i: number) => CSSProperties | undefined
  dropCap?: boolean
  startIndex?: number
}) {
  const { color: COLOR } = useBookTheme()
  const tone = usePageTone(toneProp)
  // 'none': every author gets the neutral rule, like a page by no one.
  const neutral = useAuthorMarks() === 'none'
  const { textScale: scale, textSize = 1 } = useContext(PageContext)
  return (
    <>
      {blocks.map((b, i) => {
        const cap = dropCap && i === 0 ? firstChar(b) : ''
        const style: CSSProperties = {
          margin: `${i === 0 ? firstMargin : gap}px 0 0 0`,
          paddingLeft: 14,
          borderLeft: `3px solid ${ruleColor(COLOR, neutral ? null : b.author, tone)}`,
          fontSize: TYPE.bodySize,
          lineHeight: TYPE.bodyLine,
          whiteSpace: 'pre-line',
          ...pretty,
          ...baseStyle,
          ...blockStyle?.(i),
        }
        if (scale < 1) style.fontSize = scaledSize(Number(style.fontSize), scale)
        // Journal text size (060), never under 9 pt.
        if (textSize !== 1) style.fontSize = scaledPx(Number(style.fontSize), textSize)
        return (
          <p
            key={b.sectionId + i}
            data-fit-para=""
            data-section={b.sectionId}
            style={style}
          >
            {dropCap && i === 0 && (
              <span
                data-fit-dropcap=""
                style={{ float: 'left', fontFamily: FONT.body, fontWeight: 600, fontSize: 56, lineHeight: '46px', padding: '4px 8px 0 0', color: COLOR.gold, fontStyle: 'normal' }}
              >
                {cap}
              </span>
            )}
            <span data-fit-block={startIndex + i}>
              <RichRuns block={b} skipFirstChar={!!cap} />
            </span>
          </p>
        )
      })}
    </>
  )
}

/** A designed size scaled down, never under the floor (or the design, if smaller). */
function scaledSize(size: number, scale: number): number {
  return Math.max(size * scale, Math.min(size, TYPE.bodyMinSize))
}

function firstChar(b: PageBlock): string {
  return b.tokens[0]?.segs[0]?.t[0] ?? ''
}

/** "Ate" rows from tagged items. */
export function Facts({
  facts,
  tone: toneProp,
  marginTop,
  border,
}: {
  facts: { label: string; value: string }[]
  tone: Tone
  marginTop: number
  border: string
}) {
  const { color: COLOR } = useBookTheme()
  const tone = usePageTone(toneProp)
  if (facts.length === 0) return null
  // Mid blue (a page colored mid, 056): the pale gold of the mid layouts' labels, since gold is under 4.5 to 1 there.
  const labelColor = tone === 'light' ? COLOR.labelOnLight : tone === 'mid' ? COLOR.goldPale : COLOR.gold
  return (
    <div style={{ marginTop, paddingTop: 10, borderTop: `1px solid ${border}`, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {facts.map((f) => (
        <div key={f.label} style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <span style={{ fontSize: 12, letterSpacing: '0.2em', textTransform: 'uppercase', color: labelColor, fontWeight: 600 }}>{f.label}</span>
          <span style={{ fontSize: 14 }}>{f.value}</span>
        </div>
      ))}
    </div>
  )
}

const NBSP = '\u00a0'

/** Page number and chapter: number first on left pages, last on right pages. */
export function Folio({ page, color, align }: { page: BookPage; color: string; align?: 'left' | 'right' | 'center' }) {
  const side = align ?? page.side
  const sep = ' · '
  // A page left out of the book (050) has no number: the chapter alone, or a space so the line keeps its height.
  const text = page.leftOut
    ? page.chapter && side !== 'center'
      ? page.chapter
      : NBSP
    : side === 'center'
      ? String(page.number)
      : side === 'left'
        ? `${page.number}${sep}${page.chapter}`
        : `${page.chapter}${sep}${page.number}`
  return (
    <p data-folio="" style={{ margin: 'auto 0 0 0', paddingTop: TYPE.folioGap, textAlign: side, fontSize: 12, letterSpacing: '0.12em', color }}>{text}</p>
  )
}

// ── Photos ───────────────────────────────────────────────────────────────────

/**
 * Rows of photos (slot indices per row, top to bottom) at the sizes where
 * they print (pagePhotoPx()), `gap` px between rows and between photos.
 * The grid layouts use it for a page with photo sizes, whose rows can each
 * divide differently.
 */
export function PhotoRows({ page, rows, gap }: { page: BookPage; rows: number[][]; gap: number }) {
  // Slots whose space the photos share are left out, and so is a row left with none.
  const shown = rows.map((row) => row.filter((i) => hasSlot(page, i))).filter((row) => row.length > 0)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap }}>
      {shown.map((row, k) => (
        <div key={k} style={{ display: 'flex', gap }}>
          {row.map((i) => {
            const r = pagePhotoPx(page, i)
            return <Photo key={i} photo={page.photos[i]} width={r.w} height={r.h} style={{ borderRadius: 2 }} />
          })}
        </div>
      ))}
    </div>
  )
}

/** A page caption's designed px at the page's caption size (060), never under 9 pt. */
export function useCaptionPx(px: number): number {
  return scaledPx(px, useContext(PageContext).captionSize ?? 1)
}

/** A photo filling its box with object-fit: cover around its focal point. */
/**
 * A placed photo, cropped as stored. With a caption (src/book/captions.ts):
 * on light pages the photo gives up a line of its slot and the caption sits
 * on it in small italic Lora; on other pages it is a quiet label in the
 * photo's bottom corner. Either way one line, shortened with an ellipsis.
 */
export function Photo({
  photo,
  width,
  height,
  style,
}: {
  photo: PagePhoto | undefined
  width: number
  height: number
  style?: CSSProperties
}) {
  const { shade: SHADE, color: COLOR } = useBookTheme()
  const measuring = useContext(MeasureContext)
  const { mat, empty, captionSize } = useContext(PageContext)
  if (!photo || measuring) {
    if (photo) return <div style={{ width, height, flexShrink: 0, ...style }} />
    // A slot the page has no photo for, left empty: the page color (a tap opens Layout, where that is chosen).
    if (empty === 'blank') return <div data-region="empty-slot" style={{ width, height, flexShrink: 0, ...style }} />
    // A page shown without its photos (a sample page, or a slot no choice covers): a faint placeholder.
    return <div style={{ width, height, background: SHADE.emptySlot, ...style }} />
  }
  const caption = photo.caption || null
  if (!caption) return <PhotoImage photo={photo} width={width} height={height} style={style} />
  // Caption size (060): the font and its line grow inside the same band, so the photo keeps its size.
  const cs = captionSize ?? 1
  const font = scaledPx(CAPTION_FONT_PX, cs)
  const lh = cs === 1 ? '13px' : `${Math.round(13 * (font / CAPTION_FONT_PX) * 100) / 100}px`
  const line = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: FONT.body, fontStyle: 'italic', fontWeight: 400, fontSize: font } as const
  if ((photo.captionAt ?? (mat === 'light' ? 'under' : 'corner')) === 'under') {
    // Rounded corners belong to the photo, not the caption line.
    const { borderRadius, ...outer } = style ?? {}
    return (
      <div style={{ width, height, flexShrink: 0, ...outer }}>
        <PhotoImage photo={photo} width={width} height={Math.max(0, height - CAPTION_BAND_PX)} style={{ borderRadius }} />
        <div data-caption data-caption-of={photo.photo.id} style={{ ...line, width, height: CAPTION_BAND_PX, boxSizing: 'border-box', paddingTop: cs === 1 ? 5 : Math.max(1, Math.round((CAPTION_BAND_PX - parseFloat(lh) - 1) * 10) / 10), lineHeight: lh, color: COLOR.slate }}>
          {caption}
        </div>
      </div>
    )
  }
  // A chip (a photo template's photo that a caption line would take under 1.5 in): over the photo's bottom left
  // corner, as the combined days' day chips sit. Otherwise bottom right, LABEL_INSET_PX in, unless BookPageView
  // moved it (Edge safety; the navy panel's top corner).
  const chip = photo.captionAt === 'chip'
  const spot = chip ? { h: 'left' as const, x: CHIP_INSET_PX, v: 'bottom' as const, y: CHIP_INSET_PX } : photo.label ?? { h: 'right', x: LABEL_INSET_PX, v: 'bottom', y: LABEL_INSET_PX }
  return (
    <div style={{ position: 'relative', width, height, flexShrink: 0, overflow: 'hidden', ...style }}>
      <PhotoImage photo={photo} width={width} height={height} />
      <span
        data-caption
        data-caption-of={photo.photo.id}
        style={{
          ...line,
          position: 'absolute',
          [spot.h]: spot.x,
          [spot.v]: spot.y,
          maxWidth: Math.max(0, width - spot.x - (chip ? CHIP_INSET_PX : LABEL_INSET_PX)),
          boxSizing: 'border-box',
          padding: `3px ${LABEL_PAD_X}px`,
          borderRadius: 2,
          lineHeight: lh,
          background: chip ? alpha(COLOR.ink, 0.74) : alpha(COLOR.navyDeep, 0.55),
          color: chip ? COLOR.white : COLOR.cream,
        }}
      >
        {caption}
      </span>
    </div>
  )
}

function PhotoImage({ photo, width, height, style }: { photo: PagePhoto; width: number; height: number; style?: CSSProperties }) {
  const { mat: MAT } = useBookTheme()
  const { mat } = useContext(PageContext)
  const source = useContext(PhotoSourceContext)
  const px = photoPixels(photo.photo)
  // The focal point set by hand, or with faces (052) the default for this box.
  const { focalX, focalY } = focalOf(photo, width, height)
  // Turned or tilted in the book (rotate.ts): the file drawn turned, its turned box from photoBox() as for any photo.
  const turn = photo.photo.turn
  if (px && turn) {
    const frame = { w: width, h: height }
    const zoomed = clampZoom(photo.zoom) < 1
    const box = photoBox(px, frame, focalX, focalY, photo.zoom)
    const el = turnedElement(frame, box, turn, !zoomed)
    const m = MAT[mat]
    return (
      <div data-photo-id={photo.photo.id} style={{ position: 'relative', width, height, flexShrink: 0, overflow: 'hidden', ...(zoomed ? { background: m.color } : {}), ...style }}>
        <img
          src={photoUrl(photo.photo, source)}
          alt=""
          decoding="async"
          style={{
            position: 'absolute',
            left: el.left,
            top: el.top,
            width: el.width,
            height: el.height,
            maxWidth: 'none',
            transform: el.transform,
            transformOrigin: '50% 50%',
            display: 'block',
            ...(zoomed ? { boxSizing: 'border-box', border: `${m.edgeWidth}px solid ${m.edge}`, boxShadow: m.shadow } : {}),
          }}
        />
      </div>
    )
  }
  if (px && clampZoom(photo.zoom) < 1) {
    // Zoomed out below fill: the photo on a mat in the page color.
    const box = photoBox(px, { w: width, h: height }, focalX, focalY, photo.zoom)
    const m = MAT[mat]
    return (
      <div data-photo-id={photo.photo.id} style={{ position: 'relative', width, height, flexShrink: 0, overflow: 'hidden', background: m.color, ...style }}>
        <img
          src={photoUrl(photo.photo, source)}
          alt=""
          decoding="async"
          style={{
            position: 'absolute',
            left: box.x,
            top: box.y,
            width: box.w,
            height: box.h,
            maxWidth: 'none',
            boxSizing: 'border-box',
            border: `${m.edgeWidth}px solid ${m.edge}`,
            boxShadow: m.shadow,
            display: 'block',
          }}
        />
      </div>
    )
  }
  return (
    <img
      data-photo-id={photo.photo.id}
      src={photoUrl(photo.photo, source)}
      alt=""
      width={width}
      height={height}
      decoding="async"
      style={{
        display: 'block',
        width,
        height,
        objectFit: 'cover',
        objectPosition: `${Math.round(focalX * 100)}% ${Math.round(focalY * 100)}%`,
        ...style,
      }}
    />
  )
}
