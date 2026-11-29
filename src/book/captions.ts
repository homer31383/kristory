import type { BookPhotoSlot } from '../types'
import { LAYOUTS, MIN_PHOTO_PX, PAGE_WIDTH_PX, isPhotoTemplate, matTone, type LayoutId, type SlotRect } from './catalog'
import type { BookPhoto } from './model'
import { cleanText } from './str'

/**
 * Photo captions and times of day (Batch C item 13). Per photo, on its slot
 * in book_items.photo_ids: `caption` (the book's own words for the photo)
 * and `show_time` (true or false overrides the book's "Show time on all
 * photos", book_books.show_photo_times; missing follows it). The time is the
 * photo's capture time, entry_photos.taken_at (046, new journal uploads) or
 * book_photos.taken_at (imports and the photo tray): the camera's local
 * wall time, formatted from its string, never through a Date (no UTC).
 * `time` ("14:35") is a time set by hand in the book; it is used in place of
 * the camera's, and clearing it goes back to the camera's (photoTime()).
 *
 * Styles until the refined design: on light pages (white, pale) small
 * italic Lora on a line under the photo (the photo gives up CAPTION_BAND_PX
 * of its slot's height); on every other page (navy, mid, full-bleed), and
 * for a light page's photo that runs to the bottom trim, a quiet label in
 * the photo's bottom corner (captionPlace()). Captions stay on one line: text that
 * does not fit is shortened with an ellipsis and the item gets the soft flag
 * "Caption shortened".
 */

/** The line under a photo on light pages, in page px (672 to the page). */
export const CAPTION_BAND_PX = 20
export const CAPTION_FONT_PX = 11
/** The corner label on dark and full-bleed pages: its distance from the photo's edges and its side padding. */
export const LABEL_INSET_PX = 18
export const LABEL_PAD_X = 7
/** A caption chip (photo templates, where a line under the photo would take it under 1.5 in): this far in from the bottom left corner, as a day chip. */
export const CHIP_INSET_PX = 6
/** The longest caption the editor takes. */
export const CAPTION_MAX_CHARS = 120
/** Between a photo's caption and its time. */
export const CAPTION_SEP = ' · '

/** "2:35 pm" from a local wall time ("2025-07-17T14:35:00"); null without one. Read from the string, never a Date. */
export function formatTakenTime(wall: string | null | undefined): string | null {
  const m = typeof wall === 'string' ? wall.match(/^\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})/) : null
  if (!m) return null
  const h = Number(m[1])
  if (h > 23 || Number(m[2]) > 59) return null
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`
}

/** A time set by hand: "14:35", 24-hour. */
export const HAND_TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

/** "2:35 pm" from "14:35"; null for anything else. */
export function formatClock(clock: string | null | undefined): string | null {
  const m = typeof clock === 'string' ? clock.match(HAND_TIME_RE) : null
  if (!m) return null
  const h = Number(m[1])
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`
}

/** "14:35" from a capture time ("2025-07-17T14:35:00"), for the time field; null without one. */
export function clockOf(wall: string | null | undefined): string | null {
  const m = typeof wall === 'string' ? wall.match(/^\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})/) : null
  return m && HAND_TIME_RE.test(`${m[1]}:${m[2]}`) ? `${m[1]}:${m[2]}` : null
}

export interface PhotoTime {
  /** As it prints: "2:35 pm". */
  text: string
  /** For the time field: "14:35". */
  clock: string
  /** Set by hand in the book, or the camera's capture time. */
  source: 'hand' | 'camera'
}

/** The photo's time of day: set by hand on its slot, else the camera's; null when it has neither. */
export function photoTime(slot: Pick<BookPhotoSlot, 'time'> | undefined, photo: Pick<BookPhoto, 'taken_at'> | null | undefined): PhotoTime | null {
  const hand = formatClock(slot?.time)
  if (hand) return { text: hand, clock: slot!.time!, source: 'hand' }
  const clock = clockOf(photo?.taken_at)
  return clock ? { text: formatClock(clock)!, clock, source: 'camera' } : null
}

/**
 * The slot with a time set by hand. Empty, malformed, or the camera's own
 * time stores nothing, so the photo goes back to the camera's time.
 */
export function withHandTime(slot: BookPhotoSlot, clock: string, camera: string | null): BookPhotoSlot {
  const { time: _old, ...rest } = slot
  return HAND_TIME_RE.test(clock) && clock !== camera ? { ...rest, time: clock } : rest
}

/** Whether the time is switched on for this photo: its own setting, else the book's. */
export function timeOn(slot: Pick<BookPhotoSlot, 'show_time'> | undefined, bookTimes: boolean | null | undefined): boolean {
  return typeof slot?.show_time === 'boolean' ? slot.show_time : !!bookTimes
}

/** A caption as it prints: one line, spaces collapsed. */
export function captionText(raw: string | null | undefined): string {
  return cleanText(raw).replace(/\s+/g, ' ')
}

/** What prints with a photo: its caption, its time (when on and known), both joined, or null for nothing. */
export function photoCaption(
  slot: Pick<BookPhotoSlot, 'caption' | 'show_time' | 'time'> | undefined,
  photo: Pick<BookPhoto, 'taken_at'>,
  bookTimes: boolean | null | undefined,
): string | null {
  const text = captionText(slot?.caption)
  const time = timeOn(slot, bookTimes) ? photoTime(slot, photo)?.text ?? null : null
  return [text, time].filter(Boolean).join(CAPTION_SEP) || null
}

/** The slot with this caption (as typed; empty removes the key). */
export function withPhotoCaption(slot: BookPhotoSlot, caption: string): BookPhotoSlot {
  const { caption: _old, ...rest } = slot
  const next = caption.slice(0, CAPTION_MAX_CHARS)
  return next.trim() ? { ...rest, caption: next } : rest
}

/**
 * The slot with the time switched on or off. Matching the book's setting
 * stores nothing, so the photo follows the book again; differing stores the
 * override.
 */
export function withShowTime(slot: BookPhotoSlot, on: boolean, bookTimes: boolean | null | undefined): BookPhotoSlot {
  const { show_time: _old, ...rest } = slot
  return on === !!bookTimes ? rest : { ...rest, show_time: on }
}

/**
 * Where a caption goes: a line under the photo, a label in its bottom
 * corner, or a chip over its bottom left corner (a photo template's photo
 * that a line would make smaller than 1.5 in on its short side).
 */
export type CaptionPlace = 'under' | 'corner' | 'chip'

/**
 * The caption's place for the photo in slot `index` of a layout: under it on
 * light pages, unless the photo runs to the bottom trim (the line would sit
 * at the page edge); in the corner everywhere else. `slot` is where the
 * photo prints when Edge safety moved it (pageSlot() in edge.ts); missing,
 * the layout's own slot.
 */
export function captionPlace(layout: LayoutId, index: number, slot?: SlotRect | null): CaptionPlace {
  if (matTone(layout) !== 'light') return 'corner'
  const s = slot ?? LAYOUTS[layout].slots[index]
  if (s && s.y + s.h > 0.97) return 'corner'
  // A photo template keeps every photo at 1.5 in or more: where the line would take it under, the caption is a chip.
  if (s && isPhotoTemplate(layout) && Math.min(s.w * PAGE_WIDTH_PX, s.h * PAGE_WIDTH_PX - CAPTION_BAND_PX) < MIN_PHOTO_PX - 0.5) return 'chip'
  return 'under'
}

/**
 * How wide a caption may be on a photo of this width (page px). A corner
 * label keeps LABEL_INSET_PX on the far side; `labelX` is its distance from
 * its own side (larger when Edge safety moves it in from the trim).
 */
export function captionRoom(place: CaptionPlace, photoWidth: number, labelX = LABEL_INSET_PX): number {
  if (place === 'under') return photoWidth
  if (place === 'chip') return Math.max(0, photoWidth - 2 * CHIP_INSET_PX - 2 * LABEL_PAD_X)
  return Math.max(0, photoWidth - labelX - LABEL_INSET_PX - 2 * LABEL_PAD_X)
}

export const CAPTION_CSS_FONT = `italic 400 ${CAPTION_FONT_PX}px Lora`

let ctx: CanvasRenderingContext2D | null | undefined
const widths = new Map<string, number>()

/**
 * A caption's width in page px: measured with the book font once it has
 * loaded (`measured`, when the text fitter is ready), else estimated a
 * little wide (half an em a character).
 */
export function captionWidth(text: string, measured: boolean): number {
  if (measured && typeof document !== 'undefined') {
    const hit = widths.get(text)
    if (hit !== undefined) return hit
    if (ctx === undefined) ctx = document.createElement('canvas').getContext('2d')
    if (ctx) {
      ctx.font = CAPTION_CSS_FONT
      const w = ctx.measureText(text).width
      widths.set(text, w)
      return w
    }
  }
  return text.length * CAPTION_FONT_PX * 0.5
}

/** Whether a caption is shortened (ellipsis) on a photo of this width. */
export function captionCut(text: string, place: CaptionPlace, photoWidth: number, measured: boolean, labelX = LABEL_INSET_PX): boolean {
  return captionWidth(text, measured) > captionRoom(place, photoWidth, labelX) + 0.5
}
