import { cleanText } from '../str'
import type { CSSProperties } from 'react'
import { format, parse } from 'date-fns'
import { getStorageUrl } from '../../lib/helpers'
import type { AuthorKey } from '../model'
import type { BookPage, PagePhoto } from '../paginate'
import { pagePhotoPx } from '../edge'
import type { PhotoSource } from './measure'
import type { BookPalette } from '../tokens'

/** Style values and helpers shared by the page layouts (see parts.tsx). */

/**
 * The width and height of the photo in slot `i`: the design's width
 * (`designW`) and the height where it prints under Edge safety, or both
 * from the page's photo sizes (049, src/book/sizes.ts) when it has them.
 */
export function slotPx(page: BookPage, i: number, designW: number): { width: number; height: number } {
  const r = pagePhotoPx(page, i)
  return { width: page.sizes ? r.w : designW, height: r.h }
}

/**
 * Whether slot `i` prints: a photo, or a space left empty. False for a slot
 * the page has no photo for when its photos share that space (049 sizes,
 * `share`): the layout leaves it out and the photo beside it is wider or
 * taller (src/book/sizes.ts geoOf()).
 */
export function hasSlot(page: BookPage, i: number): boolean {
  const n = page.sizes?.share
  return n == null || i < n
}

/** Light pages (white, pale blue-gray) or dark pages (navy, mid blue, photo). */
export type Tone = 'light' | 'dark' | 'mid'

export const pretty = { textWrap: 'pretty' } as CSSProperties
export const balance = { textWrap: 'balance' } as CSSProperties

/** The gutter gets 60 px and the outer edge 48 px, mirrored by page side. */
export function pad(side: 'left' | 'right', top: number, bottom: number) {
  return side === 'left' ? `${top}px 60px ${bottom}px 48px` : `${top}px 48px ${bottom}px 60px`
}

/** The colored rule beside each author's text. */
export function ruleColor(COLOR: BookPalette, author: AuthorKey | null, tone: Tone): string {
  // Custom pages by both or no one: a neutral rule.
  if (!author) return tone === 'light' ? COLOR.ruleMid : COLOR.creamSoft
  if (tone === 'light') return author === 'krista' ? COLOR.krista : COLOR.chris
  if (tone === 'mid') return author === 'krista' ? COLOR.kristaLight : COLOR.chrisMid
  return author === 'krista' ? COLOR.krista : COLOR.chrisMid
}

export function scriptDate(entryDate: string | undefined, pattern = 'MMMM d') {
  return entryDate ? format(parse(entryDate, 'yyyy-MM-dd', new Date()), pattern) : ''
}

/** For print, the print copy when there is one; on screen, the display copy. */
export function photoUrl(p: PagePhoto['photo'], source: PhotoSource = 'print'): string {
  return getStorageUrl(source === 'print' ? p.print_path || p.storage_path : p.storage_path)
}


/**
 * A cover title split for the script wordmark, as "The Kristory" is set:
 * a leading "The" small above, the first letter as the big initial, the
 * rest beside it. "Our First Year" has no lead word.
 */
export function splitWordmark(title: string | null | undefined): { lead: string; initial: string; rest: string } {
  const t = cleanText(title).replace(/\s+/g, ' ')
  const m = t.match(/^(the)\s+(.+)$/i)
  const lead = m ? m[1] : ''
  const body = m ? m[2] : t
  const chars = Array.from(body)
  return { lead, initial: chars[0] ?? '', rest: chars.slice(1).join('') }
}

/**
 * Type scale for text longer than the design's: 1 up to `designed`
 * characters, then down in proportion, never under `min`.
 */
export function lengthScale(text: string | null | undefined, designed: number, min: number): number {
  const n = Array.from(cleanText(text)).length
  return n <= designed ? 1 : Math.max(min, designed / n)
}
