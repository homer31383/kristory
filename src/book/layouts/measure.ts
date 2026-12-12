import { createContext, useContext } from 'react'
import type { MatTone } from '../tokens'
import type { EdgeSafety } from '../edge'
import type { EmptySlots } from '../sizes'

/**
 * True while src/book/fit.tsx renders a page offscreen to measure its text.
 * Photos then render as empty boxes of the same size, so measuring never
 * downloads an image.
 */
export const MeasureContext = createContext(false)

/**
 * What a page passes down to its parts without props, set by BookPageView:
 *  textScale  the body type scale (BookPage.textScale), read by TextBlocks
 *  textSize, captionSize  the page's text sizes (060, BookPage.textSize, captionSize; missing 1), read by TextBlocks and the captions
 *  mat        the mat a zoomed-out photo sits on (from the layout's tone)
 *  empty      what a slot with no photo prints (BookPage.emptySlots): 'blank'
 *             the page color, else the faint placeholder of a page shown
 *             without its photos
 */
export const PageContext = createContext<{ textScale: number; mat: MatTone; empty?: EmptySlots | null; textSize?: number; captionSize?: number }>({ textScale: 1, mat: 'light' })

/**
 * Which file a photo loads: 'print' (the 3000 px print copy when there is
 * one) for the print route, 'screen' (the 1600 px display copy) for the
 * editor, crops and preview screens, which only need it on screen.
 */
export type PhotoSource = 'print' | 'screen'
export const PhotoSourceContext = createContext<PhotoSource>('print')

/**
 * The book's Edge safety (048, src/book/edge.ts), set by BookPageView (from
 * the page) and BookCoverView (from the cover data), for parts that do not
 * get the page: decorations move inside the 0.25 in line under 'strict'.
 */
export const EdgeContext = createContext<EdgeSafety>('off')

/** Set only by the panel's cover preview (CoverTextPlace): marks each piece of cover text (data-cover-piece) so the panel can measure where it prints. */
export const CoverMeasureContext = createContext(false)

export function useCoverMeasure(): boolean {
  return useContext(CoverMeasureContext)
}
