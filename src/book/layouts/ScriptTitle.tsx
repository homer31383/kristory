import type { CSSProperties, ReactNode } from 'react'
import { fitScript } from '../scriptFit'
import { FONT } from '../tokens'

/**
 * A cover title (or subtitle) in the date headings' script (058, "Title
 * font"), sized and wrapped by fitScript(): one line, or two for a long
 * title, each centered and never wrapped again by the browser, so the
 * preview and print set it alike. `color` may color one character apart
 * (cover B's gold initial): `accent` is its index in the text.
 */
export function ScriptTitle({
  text,
  max,
  width,
  color,
  accent,
  as = 'h1',
  style,
}: {
  text: string
  /** The largest size in px. */
  max: number
  /** The box the ink must stay inside, px. */
  width: number
  color: string
  accent?: { index: number; color: string }
  as?: 'h1' | 'p'
  style?: CSSProperties
}) {
  const fit = fitScript(text, max, width)
  if (fit.lines.length === 0) return null
  const Tag = as
  // The lines' start offsets in the text (lines are split at single spaces).
  const lines = fit.lines.map((line, i) => ({ line, start: fit.lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0) }))
  const paint = (line: string, start: number): ReactNode => {
    if (!accent || accent.index < start || accent.index >= start + line.length) return line
    const i = accent.index - start
    return (
      <>
        {line.slice(0, i)}
        <span style={{ color: accent.color }}>{line.slice(i, i + 1)}</span>
        {line.slice(i + 1)}
      </>
    )
  }
  return (
    <Tag
      data-script-title
      style={{ margin: 0, width, maxWidth: '100%', fontFamily: FONT.script, fontWeight: 400, fontSize: fit.size, lineHeight: 1.1, textAlign: 'center', color, ...style }}
    >
      {lines.map(({ line, start }) => (
        <span key={start} style={{ display: 'block', whiteSpace: 'nowrap' }}>
          {paint(line, start)}
        </span>
      ))}
    </Tag>
  )
}
