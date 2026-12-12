import { format, parse } from 'date-fns'
import { photoThumbUrl } from '../lib/helpers'
import { turnedElement } from './rotate'
import { photoBox } from './crop'
import { LAYOUTS, type PageTone } from './catalog'
import { photoPixels, type AuthorKey } from './model'
import type { BookPage, ItemFlag } from './paginate'
import { alpha, useBookTheme, type BookTheme } from './tokens'
import { pageSlot } from './edge'
import { focalOf } from './faceCrop'

/** The tag on a section (and its item) that prints a book-only text copy (042). */
export function EditedTag() {
  return (
    <span
      className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded"
      style={{ backgroundColor: 'rgba(107,92,165,0.12)', color: 'var(--accent)' }}
    >
      Edited for book
    </span>
  )
}

export function AuthorBadge({ author, size = 20 }: { author: AuthorKey; size?: number }) {
  const { color: COLOR } = useBookTheme()
  return (
    <span
      className="inline-flex items-center justify-center rounded-full font-semibold text-white flex-shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.5, backgroundColor: COLOR[author] }}
      title={author === 'chris' ? 'Chris' : 'Krista'}
    >
      {author === 'chris' ? 'C' : 'K'}
    </span>
  )
}

export function FlagChip({ flag }: { flag: ItemFlag }) {
  const { color: COLOR } = useBookTheme()
  const hard = flag.severity === 'hard'
  return (
    <span
      className="text-[11px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap"
      style={{
        backgroundColor: hard ? alpha(COLOR.coral, 0.14) : alpha(COLOR.gold, 0.18),
        color: hard ? '#B23A35' : '#8A6216',
      }}
    >
      {flag.label}
    </span>
  )
}

/** A thumbnail's background for its layout's tone, in the current theme. */
function toneBackground(t: BookTheme, tone: PageTone): string {
  const c = t.color
  switch (tone) {
    case 'white':
      return c.white
    case 'pale':
      return t.bg.pale()
    case 'navy':
      return t.bg.navy('50% 47%', '72% 64%')
    case 'mid':
      return t.bg.mid
    case 'photo':
      return c.navyDeep
    case 'indigo':
      return c.plum
  }
}

/**
 * A small schematic of one page for the review filmstrip: real photo
 * thumbnails in the layout's slots and lines where text goes. The preview
 * (/book/:id/preview) renders the finished pages.
 */
export function PageThumb({
  page,
  size,
  onClick,
}: {
  page: BookPage
  size: number
  onClick?: () => void
}) {
  const theme = useBookTheme()
  const COLOR = theme.color
  const layout = LAYOUTS[page.layout]
  const dark = layout.tone !== 'white' && layout.tone !== 'pale'
  const box = layout.textBox
  const hasText = page.blocks.length > 0 || !!page.quiet
  const lineCount = box && hasText ? Math.max(1, Math.min(8, Math.floor(box.h / 0.06))) : 0
  const pct = (v: number) => `${v * 100}%`

  return (
    <button
      type="button"
      onClick={onClick}
      className="relative overflow-hidden flex-shrink-0 cursor-pointer"
      style={{ width: size, height: size, background: toneBackground(theme, layout.tone), boxShadow: '0 1px 3px rgba(0,0,0,0.18)' }}
      title={`Page ${page.number}: ${layout.label}`}
    >
      {page.photos.map((pp, j) => {
        const { photo } = pp
        // Where the photo prints under the book's Edge safety (edge.ts).
        const slot = pageSlot(page, j)
        if (!slot) return null
        // The focal point set by hand, or with faces (052) the default for this slot.
        const { focalX, focalY } = focalOf(pp, slot.w, slot.h)
        // Turned in the book (rotate.ts): the file drawn turned inside the slot.
        const px = photo.turn ? photoPixels(photo) : null
        if (px && photo.turn) {
          const frame = { w: slot.w * size, h: slot.h * size }
          const el = turnedElement(frame, photoBox(px, frame, focalX, focalY, 1), photo.turn, true)
          return (
            <div key={photo.id + j} className="absolute overflow-hidden" style={{ left: pct(slot.x), top: pct(slot.y), width: pct(slot.w), height: pct(slot.h) }}>
              <img src={photoThumbUrl(photo)} alt="" loading="lazy" style={{ position: 'absolute', left: el.left, top: el.top, width: el.width, height: el.height, maxWidth: 'none', transform: el.transform }} />
            </div>
          )
        }
        return (
          <img
            key={photo.id + j}
            src={photoThumbUrl(photo)}
            alt=""
            loading="lazy"
            className="absolute object-cover"
            style={{
              left: pct(slot.x),
              top: pct(slot.y),
              width: pct(slot.w),
              height: pct(slot.h),
              objectPosition: `${focalX * 100}% ${focalY * 100}%`,
            }}
          />
        )
      })}

      {page.entryDate && page.layout !== 'two-quiet' && page.layout !== 'combined-days' && (
        <div
          className="absolute left-0 right-0 text-center truncate px-1"
          style={{ top: '3%', fontSize: Math.max(7, size * 0.07), color: dark ? COLOR.gold : COLOR.dateOnLight }}
        >
          {format(parse(page.entryDate, 'yyyy-MM-dd', new Date()), 'MMM d')}
        </div>
      )}

      {box &&
        Array.from({ length: lineCount }).map((_, k) => (
          <div
            key={k}
            className="absolute rounded-full"
            style={{
              left: pct(box.x),
              top: pct(box.y + k * Math.min(0.06, box.h / lineCount)),
              width: pct(box.w * (k === lineCount - 1 ? 0.6 : 1)),
              height: Math.max(1, size * 0.012),
              backgroundColor: dark ? alpha(COLOR.cream, 0.35) : 'rgba(44,37,34,0.18)',
            }}
          />
        ))}

      {(page.kind === 'title' || page.kind === 'dedication' || page.kind === 'chapter') && (
        <div
          className="absolute inset-x-0 text-center px-1 truncate"
          style={{ top: page.kind === 'title' ? '40%' : '12%', fontSize: Math.max(8, size * 0.09), color: dark ? COLOR.cream : COLOR.ink, fontStyle: 'italic' }}
        >
          {page.kind === 'title' ? 'Title page' : page.kind === 'dedication' ? 'Dedication' : page.trip?.title}
        </div>
      )}

      {page.kind === 'blank' && (
        <div className="absolute inset-0 flex items-center justify-center" style={{ fontSize: 9, color: '#B5ADA5' }}>
          {page.auto ? 'blank' : ''}
        </div>
      )}
    </button>
  )
}
