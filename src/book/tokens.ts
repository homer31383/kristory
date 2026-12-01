import { createContext, useContext } from 'react'

/**
 * Book design tokens: every color and font the page layouts use, copied from
 * the design files in docs/book-layouts/. Change a value here, not in a
 * layout. Names describe the role a color plays in the designs.
 *
 * Colors, shades, mats, page backgrounds and the default cover style belong
 * to a theme (THEMES, chosen by book_books.theme). Layouts never import a
 * palette: they call useBookTheme(), so a new theme is one more entry in
 * THEMES and no layout changes. Fonts and type sizes are shared by every
 * theme, which keeps text fitting (fit.tsx) the same whatever the theme.
 */

/** The navy theme's palette, the colors of the design files. */
const NAVY = {
  // Navy pages: radial gradient stops, center to edge, and the flat fill
  // behind full-bleed photos.
  navy1: '#22376E',
  navy2: '#172751',
  navy3: '#0E173B',
  navy4: '#070C26',
  navyDeep: '#0B1235',
  // Mid blue pages: gradient stops, center to edge.
  mid1: '#3A5799',
  mid2: '#284382',
  mid3: '#1C3166',
  mid4: '#121F4C',
  // Pale blue-gray pages and bands.
  pale0: '#F1F4FA',
  pale1: '#E6EBF5',
  pale2: '#DDE4F1',
  band: '#CBD5E8',
  ruleSoft: '#C9D1E4',
  ruleMid: '#B9C4DC',
  white: '#FFFFFF',

  // Text.
  ink: '#14204A', // text on light pages
  slate: '#4A5578', // secondary text on light pages
  cream: '#F2E8D5', // text on navy pages
  creamSoft: '#E7DCC6', // weekday and small caps on dark pages
  folioDark: '#D5CDBA', // folio on navy pages
  ivory: '#F7F2E6', // text on mid blue pages
  folioMid: '#E9E2D2', // folio and dates on mid blue pages

  // Accents.
  gold: '#D4A24C', // dark pages
  goldDeep: '#9A6F1E', // the Title page
  goldLabel: '#D4A24C', // small caps labels on navy pages (the page caption, the opener's label): gold, kept apart so a page color can move it
  dateOnLight: '#284382', // entry date headings on light pages
  labelOnLight: '#3A5799', // small labels (Ate, Drank) on light pages
  goldPale: '#F0CF8E', // small caps on mid blue pages
  goldLeaf: '#E8C27A',
  coral: '#E0504A',
  coralPale: '#F0A89E',
  teal: '#4FA3A5',
  sprigBlue: '#4A7FB5', // BandText corner sprig

  // Authors: rules and badges.
  chris: '#6B5CA5',
  chrisMid: '#8B7EC8',
  chrisLight: '#B9AEF0',
  krista: '#D4708F',
  kristaLight: '#E88BA8',
  kristaDeep: '#B8456B',
  // The author badges (C, K) on pale blue-gray and mid blue pages: the same
  // hue as chris, kristaDeep, chrisLight and kristaLight, only the lightness
  // moved so each reaches 4.5 to 1 on its page's hardest point (pale2, mid1).
  chrisOnPale: '#6859A2',
  kristaOnPale: '#A83F62',
  chrisOnMid: '#D4CDF6',
  kristaOnMid: '#F4C5D4',

  // Cover option A.
  plum: '#3A3162',
  paper: '#F7F3EF',
  lavender: '#D6CEF3',
} as const

/** Every theme fills the same color roles. */
export type BookPalette = Record<keyof typeof NAVY, string>
export type BookColor = keyof BookPalette

/** A token at an alpha, as rgba(). */
export function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

/** Shades with no matching token: photo shadows and the empty photo slot. */
export interface BookShade {
  shadowSoft: string
  shadowDeep: string
  emptySlot: string
}

const NAVY_SHADE: BookShade = {
  shadowSoft: 'rgba(5,10,40,0.45)',
  shadowDeep: 'rgba(3,6,24,0.55)',
  emptySlot: 'rgba(127,140,170,0.18)',
}

/**
 * The mat behind a photo zoomed out below fill: the page color, with a thin
 * edge and a soft shadow on the photo, as on the Milestone frame. Light
 * pages (white, pale) get a white mat, dark pages a navy one.
 */
export type MatTone = 'light' | 'dark'

export interface MatStyle {
  color: string
  edge: string
  edgeWidth: number
  shadow: string
}

function matsFor(c: BookPalette, shade: BookShade): Record<MatTone, MatStyle> {
  return {
    light: { color: c.white, edge: c.ruleSoft, edgeWidth: 1, shadow: `0 6px 16px ${alpha(c.ink, 0.16)}` },
    dark: { color: c.navyDeep, edge: c.white, edgeWidth: 3, shadow: `0 10px 28px ${shade.shadowSoft}` },
  }
}

/** Page backgrounds: the navy and mid blue gradients and the pale wash. */
export interface BookBackgrounds {
  navy: (at?: string, size?: string) => string
  mid: string
  pale: (at?: string) => string
}

function backgroundsFor(c: BookPalette): BookBackgrounds {
  return {
    navy: (at = '50% 45%', size = '80% 70%') =>
      `radial-gradient(ellipse ${size} at ${at}, ${c.navy1} 0%, ${c.navy2} 36%, ${c.navy3} 68%, ${c.navy4} 100%)`,
    mid: `radial-gradient(ellipse 80% 70% at 50% 42%, ${c.mid1} 0%, ${c.mid2} 34%, ${c.mid3} 66%, ${c.mid4} 100%)`,
    pale: (at = '50% 45%') => `radial-gradient(ellipse 85% 75% at ${at}, ${c.pale0} 0%, ${c.pale1} 70%, ${c.pale2} 100%)`,
  }
}

/** 'b' (CoverScript, BackScript) or 'a' (Main, BackCover). */
export type CoverStyle = 'a' | 'b'

export interface BookTheme {
  id: string
  label: string
  color: BookPalette
  shade: BookShade
  mat: Record<MatTone, MatStyle>
  bg: BookBackgrounds
  /** The cover a book gets until someone picks one (cover_choice.style). */
  coverStyle: CoverStyle
}

function makeTheme(id: string, label: string, color: BookPalette, shade: BookShade, coverStyle: CoverStyle): BookTheme {
  return { id, label, color, shade, mat: matsFor(color, shade), bg: backgroundsFor(color), coverStyle }
}

export const DEFAULT_THEME = 'navy'

/** Every theme a book can use, by book_books.theme. */
export const THEMES: Record<string, BookTheme> = {
  navy: makeTheme('navy', 'Navy', NAVY, NAVY_SHADE, 'b'),
}

/** The theme for a book_books.theme value; unknown or empty values get the default. */
export function bookTheme(id: string | null | undefined): BookTheme {
  return (id && THEMES[id]) || THEMES[DEFAULT_THEME]
}

/** Set by BookPageView and BookCoverView from the book's theme. */
export const BookThemeContext = createContext<BookTheme>(THEMES[DEFAULT_THEME])

/** The current page's theme: { color, shade, mat, bg, coverStyle }. */
export function useBookTheme(): BookTheme {
  return useContext(BookThemeContext)
}

// ── Author marks ─────────────────────────────────────────────────────────────

/**
 * How a book marks who wrote each passage (book_books.author_marks, 038).
 * badge_colors: initial badges in the header and colored rules.
 * colors: colored rules only (Chris purple, Krista pink, neutral for no one).
 * none: no badges and one neutral rule color for every author.
 */
export type AuthorMarks = 'badge_colors' | 'colors' | 'none'

export const DEFAULT_AUTHOR_MARKS: AuthorMarks = 'colors'

export const AUTHOR_MARKS_OPTIONS: { value: AuthorMarks; label: string; hint: string }[] = [
  { value: 'colors', label: 'Colors', hint: 'A colored line beside each person\'s words' },
  { value: 'badge_colors', label: 'Initials and colors', hint: 'C and K badges in the header, plus the colored line' },
  { value: 'none', label: 'None', hint: 'The same neutral line for everyone' },
]

/** A stored value, or the default for a book saved before 038. */
export function authorMarks(v: string | null | undefined): AuthorMarks {
  return v === 'badge_colors' || v === 'colors' || v === 'none' ? v : DEFAULT_AUTHOR_MARKS
}

/** Set by BookPageView and BookCoverView from CoverData.marks. */
export const AuthorMarksContext = createContext<AuthorMarks>(DEFAULT_AUTHOR_MARKS)

export function useAuthorMarks(): AuthorMarks {
  return useContext(AuthorMarksContext)
}

export const FONT = {
  script: "'Great Vibes', cursive",
  body: 'Lora, Georgia, serif',
  display: "'Playfair Display', Georgia, serif",
} as const

export const TYPE = {
  /** Body text, as designed. */
  bodySize: 15,
  bodyLine: 1.6,
  /** Smallest body size a page may shrink to so a short overflow fits. */
  bodyMinSize: 13.5,
  /**
   * Least space between the folio (page number) and the content above it.
   * The folio is inside each layout's [data-fit-box], so the text fitter
   * counts this gap: text steps down a size or continues instead of using it.
   */
  folioGap: 16,
} as const
