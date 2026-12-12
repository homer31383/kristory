import { createContext, createElement, useContext, type CSSProperties, type ReactNode } from 'react'
import type { CoverPieceKey } from '../../types'
import { placeTransform, type PieceTransform } from '../coverPlace'
import { CoverMeasureContext } from './measure'

/**
 * Cover text moved and sized (coverPlace.ts). A piece at its default renders
 * exactly as before (same element, same style, no marks). A moved piece keeps
 * its element where the cover's column puts it, invisible, so no other word
 * moves, and prints a copy centered on it, moved and scaled; the copy wraps
 * inside the safe width at its size (max-width before the scale), and the
 * scrim, a child of the words, goes with it.
 */

/** Inside an invisible original: nested copies stay invisible and carry no marks. */
const InsideOriginal = createContext(false)

export function Placed({
  as = 'div',
  piece,
  t,
  limit,
  style,
  copyStyle,
  off = false,
  children,
  ...rest
}: {
  as?: string
  piece: CoverPieceKey
  t: PieceTransform | null
  /** The widest the copy may print, px on the cover. */
  limit: number
  style?: CSSProperties
  /** Layout the copy needs that its element does not pass down (display flex, its alignment). */
  copyStyle?: CSSProperties
  /** The word is switched off: the copy stays invisible too. */
  off?: boolean
  children?: ReactNode
  [attr: string]: unknown
}) {
  const measure = useContext(CoverMeasureContext)
  const inside = useContext(InsideOriginal)
  const mark = measure && !inside ? { 'data-cover-piece': piece } : {}
  if (!t) return createElement(as, { ...rest, style, ...mark }, children)
  return createElement(
    as,
    { ...rest, style: { ...style, position: style?.position ?? 'relative', visibility: 'hidden' } },
    <InsideOriginal.Provider value={true}>{children}</InsideOriginal.Provider>,
    <span
      key="copy"
      {...mark}
      data-cover-moved={piece}
      style={{
        position: 'absolute',
        left: '50%',
        top: '50%',
        width: 'max-content',
        maxWidth: Math.floor(limit / t.k),
        transform: placeTransform(t),
        transformOrigin: '50% 50%',
        isolation: 'isolate',
        ...(off || inside ? {} : { visibility: 'visible' }),
        ...copyStyle,
      }}
    >
      {children}
    </span>,
  )
}
