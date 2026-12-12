import { createContext, useContext } from 'react'
import { DEFAULT_THEME, THEMES, alpha, type BookColor, type BookPalette, type BookTheme, type MatTone } from './tokens'
import { LAYOUTS, type LayoutId } from './catalog'
import type { Tone } from './layouts/style'
import type { BookPage } from './paginate'
import type { BookItem, BookPageColor } from '../types'
import type { AuthorKey } from './model'

/**
 * A color per page (056, book_items.page_colors). Four colors, all from the
 * book's theme: White, Pale blue-gray (the pale wash), Mid blue (the mid
 * gradient) and Navy (the navy gradient of the covers and chapter openers).
 * A page with no pick prints in the color its layout is designed in.
 *
 * Nothing about where things print changes: a color is applied after the
 * pages are laid out (colorPages(), from paginate()), as photo sizes are, and
 * a page is drawn with its layout's own components. BookPageView gives a
 * colored page a palette moved to that color (recolorPalette(): each token
 * the layout uses for text, soft text, page number, gold, labels, rules,
 * bands and the page's own tone is swapped for the same role in the chosen
 * color), the chosen tone to the shared parts (usePageTone(): the date,
 * weekday, badges, author rules, drop cap and Facts labels), the chosen
 * background to PageFrame (PageLookContext) and the mat for that tone. A
 * white frame or panel on a photo takes the page's tone. A page whose pick
 * is its layout's own color prints exactly as designed.
 *
 * Picks (resolveColors()): a part's first page (`page` 0) is found by its
 * place, as layout_override and a part's first-page pick are; a later page
 * with photos by its photos, so the color follows them when the pages
 * re-flow (and in a version of the book); a later page with no photos by its
 * place. A page shared by days (a quiet pair, combined days) takes the pick
 * of the item it starts with. "Mix up the colors" (mixColors.ts) writes picks
 * marked `mix`, which it may change again; picks made by hand it never does.
 */

export type PageColor = BookPageColor['color']

export const PAGE_COLORS: { value: PageColor; label: string }[] = [
  { value: 'white', label: 'White' },
  { value: 'pale', label: 'Pale blue-gray' },
  { value: 'mid', label: 'Mid blue' },
  { value: 'navy', label: 'Navy' },
]

export function isPageColor(v: unknown): v is PageColor {
  return v === 'white' || v === 'pale' || v === 'mid' || v === 'navy'
}

export function colorLabel(c: PageColor): string {
  return PAGE_COLORS.find((x) => x.value === c)?.label ?? 'White'
}

/** The color a layout is designed in (its catalog tone; the full-page photo layouts sit on navy). */
export function designColor(layout: LayoutId): PageColor {
  const t = LAYOUTS[layout]?.tone
  return t === 'pale' || t === 'mid' || t === 'navy' ? t : t === 'photo' ? 'navy' : 'white'
}

const NEVER_COLORED = new Set<LayoutId>(['title', 'dedication', 'blank', 'cover-a', 'back-a', 'cover-b', 'back-b'])

/** A page a color can be picked for: an item's own page (an entry, a custom page or chapter divider, combined days). */
export function canColor(page: Pick<BookPage, 'itemIds' | 'layout'>): boolean {
  return page.itemIds.length > 0 && !NEVER_COLORED.has(page.layout)
}

/** The color a page prints in: its pick, else its layout's. */
export function pageColorOf(page: Pick<BookPage, 'color' | 'layout'>): PageColor {
  return page.color ?? designColor(page.layout)
}

/** The tone the shared parts use on a color (EntryHeader, TextBlocks, Facts). */
export function toneOfColor(c: PageColor): Tone {
  return c === 'navy' ? 'dark' : c === 'mid' ? 'mid' : 'light'
}

export function matOfColor(c: PageColor): MatTone {
  return c === 'white' || c === 'pale' ? 'light' : 'dark'
}

/** A swatch for a color in the controls: the token frames and panels take on it (white, pale1, mid2, navy2). */
export function swatchOf(color: PageColor, c: BookPalette = THEMES[DEFAULT_THEME].color): string {
  return roleColor(c, color, 'base')
}

/** The page's background in a color, from the theme's own backgrounds (Navy: the covers' and openers' gradient). */
export function backgroundOf(theme: BookTheme, c: PageColor): string {
  if (c === 'white') return theme.color.white
  if (c === 'pale') return theme.bg.pale()
  if (c === 'mid') return theme.bg.mid
  return theme.bg.navy('50% 47%', '72% 64%')
}

/** What a token does on a page, so it can be swapped for the same role in another color. */
type Role = 'text' | 'soft' | 'folio' | 'gold' | 'label' | 'base' | 'rule' | 'band' | 'bandSoft'

/** A role's token in a color. Every value is a theme token (rules: a token at the alpha the navy designs use). */
export function roleColor(c: BookPalette, color: PageColor, role: Role): string {
  const light = color === 'white' || color === 'pale'
  switch (role) {
    case 'text':
      return light ? c.ink : color === 'mid' ? c.ivory : c.cream
    case 'soft':
      return light ? c.slate : color === 'mid' ? c.folioMid : c.creamSoft
    case 'folio':
      return light ? c.slate : color === 'mid' ? c.folioMid : c.folioDark
    case 'gold':
      return light ? c.goldDeep : c.gold
    case 'label':
      return light ? c.labelOnLight : color === 'mid' ? c.goldPale : c.goldLabel
    case 'base':
      // A frame or panel in the page's tone: the gradient's middle stop.
      return color === 'white' ? c.white : color === 'pale' ? c.pale1 : color === 'mid' ? c.mid2 : c.navy2
    case 'rule':
      return color === 'white' ? c.ruleSoft : color === 'pale' ? c.ruleMid : alpha(color === 'mid' ? c.ivory : c.cream, 0.3)
    case 'band':
      return light ? c.band : c.mid2
    case 'bandSoft':
      return light ? c.pale1 : c.mid3
  }
}

/**
 * The tokens each family of layouts uses for a role (checked against every
 * layout in src/book/layouts/): light (white and pale), navy (and the
 * full-page photo layouts) and mid. Tokens not listed (the authors' colors,
 * coral, teal, the sprig blue, gold leaf, shadows) keep their value: they
 * read on every color, or the shared parts pick them by tone.
 */
const FROM: Record<'light' | 'navy' | 'mid', Partial<Record<BookColor, Role>>> = {
  light: { ink: 'text', slate: 'soft', ruleSoft: 'rule', ruleMid: 'rule', white: 'base', band: 'band', pale1: 'bandSoft' },
  // Navy layouts: ivory is only Navy framed portrait's frame, goldLabel the small caps labels.
  navy: { cream: 'text', creamSoft: 'soft', folioDark: 'folio', gold: 'gold', goldLabel: 'label', navyDeep: 'base', ivory: 'base' },
  // Mid layouts: white is only the Milestone frame.
  mid: { ivory: 'text', folioMid: 'folio', goldPale: 'label', gold: 'gold', white: 'base' },
}

/** The palette a layout designed in `from` uses when its page is `to`. */
export function recolorPalette(c: BookPalette, from: PageColor, to: PageColor): BookPalette {
  if (from === to) return c
  const family = from === 'navy' ? 'navy' : from === 'mid' ? 'mid' : 'light'
  const out: BookPalette = { ...c }
  for (const [token, role] of Object.entries(FROM[family]) as [BookColor, Role][]) out[token] = roleColor(c, to, role)
  return out
}

/** A colored page's look, read by PageFrame (background, text) and the shared parts (tone). */
export interface PageLook {
  color: PageColor
  tone: Tone
  background: string
  text: string
  mat: MatTone
}

/** Set by BookPageView for a page printed in another color than its layout's; null: as designed. */
export const PageLookContext = createContext<PageLook | null>(null)

/** The tone a shared part uses: the page's color when one was picked, else the layout's. */
export function usePageTone(tone: Tone): Tone {
  return useContext(PageLookContext)?.tone ?? tone
}

/** The color a page prints in (its pick, else its layout's), set by BookPageView; null outside a page. */
export const PageColorContext = createContext<PageColor | null>(null)

/**
 * The color an author badge (C, K under "Initials and colors") is drawn in on
 * a page of `color`: White the light author colors' deep tones (chris,
 * kristaDeep), Navy the light ones (chrisLight, kristaLight), and on Pale
 * blue-gray and Mid blue the same hues moved just far enough to reach 4.5 to 1
 * (chrisOnPale, kristaOnPale, chrisOnMid, kristaOnMid).
 */
export function badgeColor(c: BookPalette, color: PageColor, author: AuthorKey): string {
  const k = author === 'krista'
  if (color === 'pale') return k ? c.kristaOnPale : c.chrisOnPale
  if (color === 'mid') return k ? c.kristaOnMid : c.chrisOnMid
  if (color === 'navy') return k ? c.kristaLight : c.chrisLight
  return k ? c.kristaDeep : c.chris
}

/** The page's color (PageColorContext). */
export function usePageColor(): PageColor | null {
  return useContext(PageColorContext)
}

/**
 * The color a header drawn in `tone` sits on, for its badges (EntryHeader):
 * the tone picks the family and the page's color tells White from Pale
 * blue-gray, so a light header on a navy page, or one drawn outside a page,
 * keeps the White colors.
 */
export function headerColor(tone: Tone, page: PageColor | null): PageColor {
  return tone === 'light' ? (page === 'pale' ? 'pale' : 'white') : tone === 'mid' ? 'mid' : 'navy'
}

/** What BookPageView needs for a page in another color than its layout's; null: it prints as designed. */
export function pageLook(theme: BookTheme, page: Pick<BookPage, 'color' | 'layout' | 'itemIds'>): { theme: BookTheme; look: PageLook } | null {
  const to = page.color
  if (!to || !canColor(page)) return null
  const from = designColor(page.layout)
  if (to === from) return null
  return {
    theme: { ...theme, color: recolorPalette(theme.color, from, to) },
    look: { color: to, tone: toneOfColor(to), background: backgroundOf(theme, to), text: roleColor(theme.color, to, 'text'), mat: matOfColor(to) },
  }
}

/**
 * The title and dedication page's look (061) in a picked color: the title
 * page's palette moved as any light layout's, and its gold (goldDeep, which
 * the light layouts do not recolor) to the color's gold. Null: white, as designed.
 */
export function frontMatterLook(theme: BookTheme, to: PageColor | null | undefined): { theme: BookTheme; look: PageLook } | null {
  if (!to || to === 'white') return null
  const color = { ...recolorPalette(theme.color, 'white', to), goldDeep: roleColor(theme.color, to, 'gold') }
  return {
    theme: { ...theme, color },
    look: { color: to, tone: toneOfColor(to), background: backgroundOf(theme, to), text: roleColor(theme.color, to, 'text'), mat: matOfColor(to) },
  }
}

// ── Contrast ─────────────────────────────────────────────────────────────────

function channel(v: number): number {
  const s = v / 255
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
}

/** WCAG relative luminance of #rrggbb. */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1, 7), 16)
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}

/** WCAG contrast ratio of two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** The point of a page's background text is hardest to read on: a light page's darkest stop, a dark page's lightest. */
export function hardestBackground(c: BookPalette, color: PageColor): string {
  return color === 'white' ? c.white : color === 'pale' ? c.pale2 : color === 'mid' ? c.mid1 : c.navy1
}

export interface ContrastRow {
  color: PageColor
  what: string
  fg: string
  bg: string
  ratio: number
  /** 4.5 for small text, 3 for large text (script dates, the drop cap). */
  need: number
  ok: boolean
  /** When it prints: always, or only with "Initials and colors". */
  when?: string
}

/**
 * Every text a colored page prints, on the hardest point of its background:
 * what the shared parts print in that color's tone and what the palette
 * gives each role. Ratios to 2 places.
 */
export function contrastReport(c: BookPalette): ContrastRow[] {
  const rows: ContrastRow[] = []
  for (const { value: color } of PAGE_COLORS) {
    const bg = hardestBackground(c, color)
    const tone = toneOfColor(color)
    const light = tone === 'light'
    const add = (what: string, fg: string, need: number, when?: string, on = bg) => {
      const ratio = Math.round(contrast(fg, on) * 100) / 100
      rows.push({ color, what, fg, bg: on, ratio, need, ok: ratio >= need, ...(when ? { when } : {}) })
    }
    add('Body text', roleColor(c, color, 'text'), 4.5)
    add('Weekday, captions, second author', roleColor(c, color, 'soft'), 4.5)
    add('Page number', roleColor(c, color, 'folio'), 4.5)
    add('Small caps labels', roleColor(c, color, 'label'), 4.5)
    add('Facts labels (Ate, Drank)', light ? c.labelOnLight : color === 'mid' ? c.goldPale : c.gold, 4.5)
    add('Script date (large)', light ? c.dateOnLight : c.gold, 3)
    add('Drop cap and gold accents (large)', roleColor(c, color, 'gold'), 3)
    add('Day chip text (on the chip)', roleColor(c, color, 'base'), 4.5, undefined, roleColor(c, color, 'text'))
    add('Badge C (Chris)', badgeColor(c, color, 'chris'), 4.5, 'Initials and colors only')
    add('Badge K (Krista)', badgeColor(c, color, 'krista'), 4.5, 'Initials and colors only')
  }
  return rows
}

// ── Picks ────────────────────────────────────────────────────────────────────

/** An item's own pages: the colorable pages it starts (itemIds[0]), printed and left out, in book order. */
export function ownPages(all: BookPage[], itemId: string): BookPage[] {
  return all.filter((p) => p.itemIds[0] === itemId && canColor(p))
}

function partPages(own: BookPage[], seg: number): BookPage[] {
  return own.filter((p) => (p.seg ?? 0) === seg)
}

/** The page of `own` a pick lands on, or null (its photos are gone, or its place is). */
export function pickTarget(r: BookPageColor, own: BookPage[]): BookPage | null {
  if (!r || !isPageColor(r.color)) return null
  return placeTarget(r, own)
}

/**
 * The page of `own` a record keyed by part, place and photos lands on (page
 * colors, and text sizes in textSize.ts, which mirror them), or null.
 */
export function placeTarget(r: { seg?: number; page?: number; photos?: string[] }, own: BookPage[]): BookPage | null {
  if (!r) return null
  const seg = Number(r.seg) || 0
  const at = Number(r.page) || 0
  const part = partPages(own, seg)
  if (at <= 0) return part[0] ?? null
  if (!r.photos || r.photos.length === 0) return part[at] ?? null
  const want = new Set(r.photos)
  let best: BookPage | null = null
  let most = 0
  let near = Infinity
  for (const p of own) {
    const n = p.photoIds.filter((id) => want.has(id)).length
    if (n === 0) continue
    const s = p.seg ?? 0
    const d = (s === seg ? 0 : 1000) + Math.abs(partPages(own, s).indexOf(p) - at)
    if (n > most || (n === most && d < near)) {
      best = p
      most = n
      near = d
    }
  }
  return best
}

/** Where each of an item's picks lands among its own pages; a later pick wins a page. */
export function resolveColors(list: BookPageColor[] | null | undefined, own: BookPage[]): Map<BookPage, BookPageColor> {
  const out = new Map<BookPage, BookPageColor>()
  for (const r of list ?? []) {
    const page = pickTarget(r, own)
    if (page) out.set(page, r)
  }
  return out
}

/** The key a pick for this page is stored with: its part and place, and for a later page with photos, its photos. */
export function colorKey(page: BookPage, own: BookPage[]): { seg: number; page: number; photos?: string[] } {
  const seg = page.seg ?? 0
  const at = Math.max(0, partPages(own, seg).indexOf(page))
  return at > 0 && page.photoIds.length > 0 ? { seg, page: at, photos: [...page.photoIds] } : { seg, page: at }
}

/**
 * The item's picks with this page's color set (null: back to its layout's
 * color), replacing every pick that lands on it. `mix`: a suggestion of
 * "Mix up the colors". `page` must be one of `own`.
 */
export function withPageColor(list: BookPageColor[] | null | undefined, page: BookPage, own: BookPage[], color: PageColor | null, mix = false): BookPageColor[] {
  const rest = (list ?? []).filter((r) => pickTarget(r, own) !== page)
  if (!color) return rest
  return [...rest, { ...colorKey(page, own), color, ...(mix ? { mix: true } : {}) }]
}

/** The pick a page has now (hand or mix), or null. */
export function pickOn(list: BookPageColor[] | null | undefined, page: BookPage, own: BookPage[]): BookPageColor | null {
  return resolveColors(list, own).get(page) ?? null
}

/**
 * Puts each item's picks on its pages (paginate(), after photo sizes): sets
 * `color` (and `colorMix` for a suggestion) on the pages, which are new
 * objects of this pagination. `seq` is every page with items, printed and
 * left out, in book order.
 */
export function colorPages(seq: BookPage[], itemById: Map<string, Pick<BookItem, 'page_colors'>>): void {
  const own = new Map<string, BookPage[]>()
  for (const p of seq) {
    if (!canColor(p)) continue
    const id = p.itemIds[0]
    const list = itemById.get(id)?.page_colors
    if (!list || list.length === 0) continue
    own.set(id, [...(own.get(id) ?? []), p])
  }
  for (const [id, pages] of own) {
    for (const [page, r] of resolveColors(itemById.get(id)?.page_colors, pages)) {
      page.color = r.color
      if (r.mix) page.colorMix = true
    }
  }
}

/** Duplicate book: the picks with book photo ids remapped. */
export function remapColors(list: BookPageColor[] | null | undefined, remapId: (id: string) => string): BookPageColor[] {
  return (list ?? []).map((r) => (r.photos ? { ...r, photos: r.photos.map(remapId) } : { ...r }))
}

/** Revert page edits: what changed between two lists of picks, in words ("2 page colors changed"). */
export function colorChanges(before: BookPageColor[] | null | undefined, after: BookPageColor[] | null | undefined): string | null {
  const key = (r: BookPageColor) => `${r.seg}:${r.page}:${(r.photos ?? []).join(',')}`
  const a = new Map((before ?? []).map((r) => [key(r), r.color]))
  const b = new Map((after ?? []).map((r) => [key(r), r.color]))
  let n = 0
  for (const k of new Set([...a.keys(), ...b.keys()])) if (a.get(k) !== b.get(k)) n++
  if (n === 0) return null
  return `${n} page color${n === 1 ? '' : 's'} changed`
}
