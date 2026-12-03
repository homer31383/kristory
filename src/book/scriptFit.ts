import { SCRIPT_GLYPHS, SCRIPT_UPM } from './scriptMetrics'
import { cleanText } from './str'

/**
 * Fitting a title set in the date headings' script (Great Vibes) on a cover
 * (058, "Title font"). Widths come from the font file itself
 * (scriptMetrics.ts), so the preview, print and the tests size and wrap a
 * title exactly alike, with no font loading involved. A line is measured
 * to its ink, swashes included, and centered in its box: the ink on both
 * sides must stay inside the box, whose edges are well inside the 0.25 in
 * safe line on both cover styles.
 */

/** Room for what the table does not know: kerning and the font's contextual forms (in Chrome a line's ink is at most 2 percent wider on real titles, 3.5 on "WWW MMM"; checked). */
export const SCRIPT_MARGIN = 1.05
/** Below this share of the largest size, a title wraps to two lines instead of shrinking further on one. */
export const ONE_LINE_AT_LEAST = 0.8
/** A character the font does not have: Chrome falls back to another font; measured as a wide letter. */
const UNKNOWN: readonly [number, number, number] = [600, 0, 600]

/** One line's advance and ink, in font units: the ink runs from `left` to `right` of the pen's start. */
export function scriptLine(text: string): { adv: number; left: number; right: number } {
  let pen = 0
  let left = 0
  let right = 0
  for (const ch of Array.from(text)) {
    const [adv, x0, x1] = SCRIPT_GLYPHS[ch.codePointAt(0)!] ?? UNKNOWN
    if (x1 > x0) {
      left = Math.min(left, pen + x0)
      right = Math.max(right, pen + x1)
    }
    pen += adv
  }
  return { adv: pen, left, right: Math.max(right, pen) }
}

/** Half the width a centered line needs, per px of font size: the farther of its ink's two ends from the center. */
function halfNeed(text: string): number {
  const m = scriptLine(text)
  return (Math.max(m.adv / 2 - m.left, m.right - m.adv / 2) / SCRIPT_UPM) * SCRIPT_MARGIN
}

/** The largest whole px size, up to `max`, at which every line fits `width`. */
function sizeFor(lines: string[], width: number, max: number): number {
  const need = Math.max(...lines.map(halfNeed))
  return need > 0 ? Math.max(1, Math.min(max, Math.floor(width / 2 / need))) : max
}

export interface ScriptFit {
  /** Font size in px. */
  size: number
  /** One line, or two for a long title; empty for no title. */
  lines: string[]
}

/**
 * The title at the largest size up to `max` that fits `width` on one line;
 * when that is under 80 percent of `max` and two lines give a larger size,
 * two lines (split at the space that gives the largest size, the more even
 * one on a tie). Any length fits: the size keeps going down, never past two
 * lines.
 */
export function fitScript(text: string | null | undefined, max: number, width: number): ScriptFit {
  const t = cleanText(text).replace(/\s+/g, ' ')
  if (!t) return { size: max, lines: [] }
  const one = sizeFor([t], width, max)
  const words = t.split(' ')
  if (words.length < 2 || one >= max * ONE_LINE_AT_LEAST) return { size: one, lines: [t] }
  let best: { size: number; lines: string[]; diff: number } | null = null
  for (let k = 1; k < words.length; k++) {
    const lines = [words.slice(0, k).join(' '), words.slice(k).join(' ')]
    const size = sizeFor(lines, width, max)
    const diff = Math.abs(scriptLine(lines[0]).adv - scriptLine(lines[1]).adv)
    if (!best || size > best.size || (size === best.size && diff < best.diff)) best = { size, lines, diff }
  }
  return best && best.size > one ? { size: best.size, lines: best.lines } : { size: one, lines: [t] }
}

/** Where a fitted title's ink reaches, in px from its box's left edge, for each line (tests and the check). */
export function inkSpan(fit: ScriptFit, width: number): { left: number; right: number }[] {
  return fit.lines.map((line) => {
    const m = scriptLine(line)
    const k = fit.size / SCRIPT_UPM
    const start = width / 2 - (m.adv * k) / 2
    return { left: start + m.left * k, right: start + m.right * k }
  })
}

/** The cover title's font (book_books.cover_title_font, 058): anything but 'script' is the cover's own. */
export type TitleFont = 'cover' | 'script'
export const titleFont = (v: unknown): TitleFont => (v === 'script' ? 'script' : 'cover')
export const TITLE_FONT_OPTIONS: { value: TitleFont; label: string; hint: string }[] = [
  { value: 'cover', label: 'Cover default', hint: "The cover's own lettering, as designed" },
  { value: 'script', label: 'Date heading script', hint: 'Great Vibes, the script of the page date headings' },
]
