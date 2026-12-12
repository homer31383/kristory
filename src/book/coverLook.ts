import type { BookCoverPlaces, CoverTextKey } from '../types'
import type { CoverStyle } from './tokens'
import { photoPixels, type BookPhoto } from './model'
import { photoBox, shownDpi, type Size } from './crop'
import { coverScale } from './rotate'

/**
 * Photo-only covers (2026-12-12): how strongly each cover style shows its
 * photo, which of its words print, its decoration and the scrim behind the
 * words over a strong photo. Stored on book_books.cover_choice.front and
 * .back (BookCoverLook, read by cover.ts coverLook()); every key left out at
 * its default, so a book that never touches this prints its covers as
 * before. Pure: the layouts, the panel, the book check and the tests read it.
 */

export type CoverSideKey = 'front' | 'back'

/** The words each cover draws, in the order the panel lists them. */
export const COVER_TEXTS: Record<CoverSideKey, CoverTextKey[]> = {
  front: ['title', 'subtitle', 'date', 'byline'],
  back: ['quote', 'title', 'byline'],
}

export const COVER_TEXT_LABEL: Record<CoverTextKey, string> = {
  title: 'Title',
  subtitle: 'Subtitle',
  date: 'Date line',
  byline: 'Names (byline)',
  quote: 'Back cover quote',
}

export function isCoverText(v: unknown): v is CoverTextKey {
  return v === 'title' || v === 'subtitle' || v === 'date' || v === 'byline' || v === 'quote'
}

/** Style B's faint photo before anyone sets it; style A prints no photo until its own strength is raised. */
export const STRENGTH_DEFAULT: Record<CoverStyle, number> = { a: 0, b: 15 }
export const STRENGTH_STEP = 5
export const STRENGTH_FULL = 100
/** Up to here style B's photo is the faint look as designed; above it the photo comes in, in full color. */
export const FAINT_MAX = 60
/** Above this a photo is strong: it can print full bleed, the scrim comes on behind the words, and the check reads its DPI. */
export const STRONG_FROM = 60

/** How each photo layer prints at a strength: B's faint (grey, blended) layer, and the photo in color over it. */
export function photoLayers(style: CoverStyle, strength: number): { faint: number; color: number } {
  const s = Math.min(STRENGTH_FULL, Math.max(0, strength))
  if (style === 'a') return { faint: 0, color: s / 100 }
  const color = s > FAINT_MAX ? (s - FAINT_MAX) / (STRENGTH_FULL - FAINT_MAX) : 0
  // At 100 the color layer covers the faint one completely, so it is left out.
  return { faint: color >= 1 ? 0 : Math.min(s, FAINT_MAX) / 100, color: Math.round(color * 1000) / 1000 }
}

export const isStrong = (strength: number) => strength > STRONG_FROM

/** The look of one side as the layouts read it (CoverData.frontSide, backSide): only set when it differs from the design. */
export interface CoverSide {
  /** Style A's photo strength (0: none). */
  a: number
  off: CoverTextKey[]
  decor: boolean
  scrim: boolean
  /** Text moved and sized (coverPlace.ts), per cover style; missing: as designed. */
  place?: { a?: BookCoverPlaces; b?: BookCoverPlaces }
}

/** What a cover layout needs to draw one side. */
export interface CoverDraw {
  strength: number
  faint: number
  color: number
  show: (key: CoverTextKey) => boolean
  anyText: boolean
  decor: boolean
  /** The scrim behind each word, or null: on when words print over a strong photo, unless switched off. */
  scrim: 'dark' | 'light' | null
  /** This style's moved and sized text (coverPlace.ts); undefined: as designed. */
  place: BookCoverPlaces | undefined
}

/**
 * One side as drawn: `bStrength` is CoverData.frontStrength or backStrength
 * (style B's), `side` the new keys (missing: as designed), `hasPhoto` whether
 * a photo prints at all, `light` whether the cover's words are light.
 */
export function coverDraw(style: CoverStyle, which: CoverSideKey, bStrength: number, side: CoverSide | undefined, hasPhoto: boolean, light = true): CoverDraw {
  const strength = style === 'a' ? (side?.a ?? 0) : bStrength
  const layers = hasPhoto ? photoLayers(style, strength) : { faint: 0, color: 0 }
  const off = new Set(side?.off ?? [])
  const show = (k: CoverTextKey) => !off.has(k)
  const anyText = COVER_TEXTS[which].some(show)
  const scrim = anyText && hasPhoto && isStrong(strength) && (side?.scrim ?? true) ? (light ? 'dark' : 'light') : null
  return { strength, ...layers, show, anyText, decor: side?.decor ?? true, scrim, place: side?.place?.[style] }
}

/** The scrim's color: a soft dark wash behind light words, a light one behind dark words. */
export function scrimBackground(tone: 'dark' | 'light'): string {
  const c = tone === 'dark' ? '11, 18, 53' : '247, 243, 239'
  return `radial-gradient(closest-side, rgba(${c}, ${SCRIM_ALPHA}) 0%, rgba(${c}, ${SCRIM_ALPHA * 0.7}) 55%, rgba(${c}, 0) 100%)`
}
export const SCRIM_ALPHA = 0.55
/** How far the scrim reaches past the words, px (top and bottom, sides). */
export const SCRIM_PAD = { y: 22, x: 44 }

// ── Contrast over the photo ──

/** One element's place on the 672 px cover, its color and how large it is (WCAG: large words need 3 to 1, small 4.5). */
export interface CoverTextSpot {
  key: CoverTextKey
  rect: { x: number; y: number; w: number; h: number }
  color: string
  large: boolean
}

/** Where each style draws its words (measured on the rendered covers, 2026-12-12), and in what color. */
export function coverTextSpots(style: CoverStyle, which: CoverSideKey, palette: { cream: string; creamSoft: string; gold: string; paper: string; lavender: string }): CoverTextSpot[] {
  const P = palette
  if (style === 'b' && which === 'front')
    return [
      { key: 'title', rect: { x: 90, y: 120, w: 492, h: 214 }, color: P.cream, large: true },
      { key: 'subtitle', rect: { x: 120, y: 350, w: 432, h: 46 }, color: P.gold, large: true },
      { key: 'date', rect: { x: 170, y: 412, w: 332, h: 16 }, color: P.creamSoft, large: false },
      { key: 'byline', rect: { x: 200, y: 603, w: 272, h: 16 }, color: P.cream, large: false },
    ]
  if (style === 'b')
    return [
      { key: 'quote', rect: { x: 84, y: 150, w: 504, h: 106 }, color: P.cream, large: true },
      { key: 'title', rect: { x: 170, y: 552, w: 332, h: 44 }, color: P.gold, large: true },
      { key: 'byline', rect: { x: 200, y: 602, w: 272, h: 16 }, color: P.cream, large: false },
    ]
  if (which === 'front')
    return [
      { key: 'byline', rect: { x: 200, y: 81, w: 272, h: 16 }, color: P.lavender, large: false },
      { key: 'title', rect: { x: 90, y: 150, w: 492, h: 300 }, color: P.paper, large: true },
      { key: 'subtitle', rect: { x: 150, y: 530, w: 372, h: 26 }, color: P.paper, large: false },
      { key: 'date', rect: { x: 190, y: 570, w: 292, h: 16 }, color: P.lavender, large: false },
    ]
  return [
    { key: 'quote', rect: { x: 84, y: 230, w: 504, h: 104 }, color: P.paper, large: true },
    { key: 'title', rect: { x: 200, y: 386, w: 272, h: 28 }, color: P.paper, large: true },
    { key: 'byline', rect: { x: 200, y: 424, w: 272, h: 16 }, color: P.lavender, large: false },
  ]
}

type RGB = [number, number, number]
const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1, 7), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
/** WCAG relative luminance of an sRGB color (0 to 1 channels). */
export const wcagLum = (c: RGB) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
// Compositing's luminosity (the blend mode's, not WCAG's).
const blendLum = (c: RGB) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]
function setLum(c: RGB, l: number): RGB {
  const d = l - blendLum(c)
  const o: RGB = [c[0] + d, c[1] + d, c[2] + d]
  const L = blendLum(o)
  const n = Math.min(...o)
  const x = Math.max(...o)
  if (n < 0) return o.map((v) => L + ((v - L) * L) / (L - n)) as RGB
  if (x > 1) return o.map((v) => L + ((v - L) * (1 - L)) / (x - L)) as RGB
  return o
}

export interface CompositeInput {
  style: CoverStyle
  /** The cover's own color behind the photo (navy or plum). */
  base: string
  faint: number
  color: number
  /** Style B's navy glow behind the words (it prints while any word does): its alpha at the spot, and its color. */
  glow: number
  glowColor: string
  scrim: 'dark' | 'light' | null
}

/** One photo pixel (0 to 1 sRGB) as it prints behind the words, every layer on it (CSS compositing in sRGB). */
export function compositePixel(px: RGB, k: CompositeInput): RGB {
  let out = hex(k.base)
  if (k.faint > 0) {
    // grayscale(1) brightness(0.62) contrast(1.15), then mix-blend-mode: luminosity, at its opacity.
    const g = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2]
    const v = clamp01((clamp01(g * 0.62) - 0.5) * 1.15 + 0.5)
    out = mix(out, setLum(out, v), k.faint)
  }
  if (k.glow > 0) out = mix(out, hex(k.glowColor), k.glow)
  if (k.color > 0) out = mix(out, px, k.color)
  if (k.scrim) out = mix(out, k.scrim === 'dark' ? hex('#0B1235') : hex('#F7F3EF'), SCRIM_ALPHA * 0.85)
  return out
}

/** Style B's glow (radial-gradient(ellipse 58% 50% at 50% 48%), 0.62 to 0.28 to 0) at a point of the cover. */
export function glowAt(x: number, y: number): number {
  const d = Math.hypot((x - 336) / (0.58 * 672), (y - 0.48 * 672) / (0.5 * 672))
  if (d >= 1) return 0
  return d <= 0.62 ? 0.62 + (0.28 - 0.62) * (d / 0.62) : 0.28 * (1 - (d - 0.62) / 0.38)
}

export interface ContrastResult {
  key: CoverTextKey
  ratio: number
  needs: number
  ok: boolean
}

/**
 * The contrast between one element's color and the photo behind it, as the
 * author badges were checked (WCAG ratio, 4.5 to 1 for small words, 3 to 1
 * for large), read at the hardest part of the spot: the 90th percentile of
 * the background's luminance behind light words (the 10th behind dark).
 * `pixels` are the photo as it prints there (0 to 1 sRGB), sampled.
 */
export function spotContrast(spot: CoverTextSpot, pixels: RGB[], k: Omit<CompositeInput, 'glow'> & { glowOn: boolean }): ContrastResult {
  const needs = spot.large ? 3 : 4.5
  const text = wcagLum(hex(spot.color))
  if (!pixels.length) return { key: spot.key, ratio: 21, needs, ok: true }
  const glow = k.style === 'b' && k.glowOn ? glowAt(spot.rect.x + spot.rect.w / 2, spot.rect.y + spot.rect.h / 2) : 0
  const lums = pixels.map((p) => wcagLum(compositePixel(p, { ...k, glow }))).sort((a, b) => a - b)
  const light = text > 0.4
  const bg = lums[Math.min(lums.length - 1, Math.floor(lums.length * (light ? 0.9 : 0.1)))]
  const [hi, lo] = text > bg ? [text, bg] : [bg, text]
  const ratio = Math.round(((hi + 0.05) / (lo + 0.05)) * 10) / 10
  return { key: spot.key, ratio, needs, ok: ratio >= needs }
}

// ── Print quality ──

/** A cover photo's effective DPI where it prints (the whole 7 in cover, or 0.25 in in from it under Strict), cover fit, a straighten counted. */
export function coverDpi(photo: BookPhoto, boxPx: { w: number; h: number }, focalX: number, focalY: number): number | null {
  const px = photoPixels(photo)
  if (!px) return null
  const inches: Size = { w: boxPx.w / 96, h: boxPx.h / 96 }
  const tilt = photo.turn?.straighten ? coverScale(inches, photoBox(px, inches, focalX, focalY, 1), photo.turn.straighten) : 1
  return shownDpi(px, inches, 1) / tilt
}

/** The style an element hosting a Scrim takes (layouts/turned.tsx). */
export const SCRIM_HOST = { position: 'relative', isolation: 'isolate' } as const
/** A cover element switched off: it keeps its place, so the others do not move. */
export const TEXT_OFF = { visibility: 'hidden' } as const
