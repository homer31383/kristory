import type { Book, BookFrontMatter } from '../types'
import type { PageColor } from './pageColor'
import { SIZE_RANGE, SIZE_STEP, baseSize, effectiveSize, floorPercent, scaledPx } from './textSize'
import { lengthScale, splitWordmark } from './layouts/style'

/**
 * "Title and dedication on one page" (061, book_books.front_matter): the
 * title page and the dedication print as one page, the title block as on the
 * title page and the dedication smaller under it, so the blank page 2 and
 * the dedication's own page 3 go (two pages; every later page keeps its
 * side). Only when the dedication fits under the title: else the book keeps
 * the separate pages and says so, so the dedication is never cut and the
 * title never smaller. Pure: pagination, the page, the panel and the check
 * read it.
 */

export interface FrontMatter {
  combine: boolean
  color: PageColor | null
  /** The dedication's size, percent over the book's caption size (missing: the base). */
  size: number | undefined
}

const COLORS = new Set(['white', 'pale', 'mid', 'navy'])

/** A stored value (missing, null, an old row or a bad key) read with its defaults. */
export function frontMatterOf(book: Pick<Book, 'front_matter'> | null | undefined): FrontMatter {
  const fm = book?.front_matter
  const size = fm?.size
  return {
    combine: fm?.combine === true,
    color: fm?.color && COLORS.has(fm.color) && fm.color !== 'white' ? fm.color : null,
    size: typeof size === 'number' && Number.isFinite(size) && size !== 100 ? Math.round(size * 10) / 10 : undefined,
  }
}

/** The stored form: defaults left out. */
export function storedFrontMatter(fm: FrontMatter): BookFrontMatter {
  const out: BookFrontMatter = {}
  if (fm.combine) out.combine = true
  if (fm.color) out.color = fm.color
  if (fm.size !== undefined && fm.size !== 100) out.size = fm.size
  return out
}

/** The dedication's design size on the shared page: smaller than on its own page (22, 19, 16), smaller as it gets longer. */
export function dedicationPx(text: string): number {
  const n = text.length
  return n <= 120 ? 19 : n <= 300 ? 16 : 14
}

/** The shared page's geometry (672 px page), the same for the page, pagination, the panel and the check. */
export const TD = {
  top: 84,
  side: 60,
  /** The dedication's column: 96 px in from each side, as on its own page. */
  dedSide: 96,
  /** The ornament (the dedication page's sprig and leaf) with the space above it. */
  ornament: 64,
  ornamentTop: 20,
  /** The byline sits on the bottom padding; the dedication keeps this much above it. */
  bottom: 56,
  bylineGap: 18,
  lineHeight: 1.55,
} as const

/** How wide an italic Lora character is, on average, in em (a little wide, so an estimate never fits more than prints). */
const CHAR_EM = 0.5

/** Lines a text takes at a size in a width: each paragraph (line breaks kept) wraps on its own. */
function linesOf(text: string, px: number, width: number): number {
  const perLine = Math.max(1, Math.floor(width / (px * CHAR_EM)))
  return text.split('\n').reduce((n, p) => {
    const words = p.trim().split(/\s+/).filter(Boolean)
    if (!words.length) return n + 1
    let lines = 1
    let at = 0
    for (const w of words) {
      const len = w.length
      if (at && at + 1 + len > perLine) {
        lines++
        at = len
      } else at += (at ? 1 : 0) + len
    }
    return n + lines
  }, 0)
}

/** What the title block takes from the top of the page, as the title page sets it (Title.tsx), sizes unchanged. */
export function titleBlockPx(w: { title: string; subtitle: string; dateLine: string }): number {
  const mark = splitWordmark(w.title)
  const k = lengthScale(mark.rest, 7, 0.4)
  const initial = Math.round(190 * Math.max(0.6, Math.sqrt(k)))
  const rest = Math.round(104 * k)
  let h = (mark.lead ? 46 : 0) + Math.max(initial, rest) + 14
  if (w.subtitle) h += 18 + linesOf(w.subtitle, 19, 552 - 0) * 19 * 1.25
  if (w.dateLine) h += 14 + 15
  return Math.ceil(h)
}

export interface SharedFit {
  fits: boolean
  /** The dedication's printed size, px. */
  px: number
  /** Room for the dedication and what it needs, px. */
  room: number
  need: number
}

/** Whether a dedication fits under the title at a percent of the caption size. */
export function sharedFit(w: { title: string; subtitle: string; dateLine: string; byline: string; dedication: string }, percent: number): SharedFit {
  const px = scaledPx(dedicationPx(w.dedication), percent / 100)
  const bottom = 672 - TD.bottom - (w.byline ? 15 + TD.bylineGap : 0)
  const room = bottom - (TD.top + titleBlockPx(w) + TD.ornament)
  const need = Math.ceil(linesOf(w.dedication, px, 672 - 2 * TD.dedSide) * px * TD.lineHeight)
  return { fits: need <= room, px, room, need }
}

/** The effective percent of the dedication's size: the book's caption size, and the page's own over it. */
export const dedicationPercent = (book: Pick<Book, 'caption_size' | 'front_matter'>) => effectiveSize(baseSize(book, 'caption'), frontMatterOf(book).size, 'caption')

/** The largest size, in steps of 5 below the one now, at which the dedication fits (never under 9 pt); null when none does. */
export function stepBackPercent(w: Parameters<typeof sharedFit>[0], now: number): number | null {
  const floor = Math.max(SIZE_RANGE.caption.min, floorPercent(dedicationPx(w.dedication), 'caption'))
  for (let p = Math.ceil(now / SIZE_STEP) * SIZE_STEP - SIZE_STEP; p >= floor; p -= SIZE_STEP) if (sharedFit(w, p).fits) return p
  return null
}

/** The page's own size for an effective percent over the book's caption base (stored as caption sizes are, 060). */
export const ownSize = (base: number, percent: number): number | undefined => (percent === base ? undefined : Math.round((percent / base) * 1000) / 10)

/** What pagination found for the front matter (Pagination.frontMatter); missing: the book has no dedication. */
export interface FrontMatterState {
  /** The option is on. */
  on: boolean
  /** The title and dedication print on one page. */
  combined: boolean
  /** Pages it saves (on and combined), or would save (off): the page rule counted. */
  saves: number
  /** On, but the dedication does not fit under the title: they print on their own pages. */
  long: { percent: number; stepBack: number | null } | null
  /** The dedication's size, percent of the design. */
  percent: number
}

export const savesLine = (n: number) => (n === 1 ? 'Saves 1 page' : `Saves ${n} pages`)
