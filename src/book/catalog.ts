import { cleanText } from './str'
/**
 * The book's page layouts, one per design in docs/book-layouts/ (plus a
 * blank page and the derived two-quiet page). Slot rectangles are measured
 * from the design files in px on the 672 px page; they drive the DPI check
 * and the review thumbnails. The pages themselves are React components in
 * src/book/layouts/.
 *
 * text:
 *  - body:    the entry text flows here; what does not fit continues on
 *             text-day pages without a photo
 *  - caption: only caption_override shows; the entry text continues
 *  - quote:   a script pull quote (caption_override or the first sentence);
 *             the entry text continues
 *  - none:    no entry text
 * textWords is the fallback capacity used until the page fonts load and the
 * real pages can be measured (src/book/fit.ts).
 */

import type { MatTone } from './tokens'

export type LayoutId =
  | 'cover-a'
  | 'back-a'
  | 'cover-b'
  | 'back-b'
  | 'title'
  | 'dedication'
  | 'title-dedication'
  | 'opener'
  | 'blank'
  | 'two-quiet'
  | 'combined-days'
  | 'text-day'
  | 'photo-day'
  | 'two-authors'
  | 'milestone'
  | 'full-bleed'
  | 'band-text'
  | 'grid-day'
  | 'split-day'
  | 'navy-top'
  | 'navy-frame'
  | 'navy-trio'
  | 'mid-arch'
  | 'white-mosaic'
  | 'white-five'
  | 'white-six'
  | 'navy-panel'
  // Photo templates (2026-11-29, docs/book-layouts/kristory-new-layouts/): white pages, the date, photos, the folio.
  | 'tall-pair'
  | 'wide-stack'
  | 'inset'
  | 'hero-two'
  | 'three-cols'
  | 'hero-three'
  | 'side-strip'
  | 'two-three'
  | 'pano-four'
  | 'grid-six'
  | 'grid-wide'
  | 'mosaic-six'

export interface SlotRect {
  x: number
  y: number
  w: number
  h: number
}

export type PageTone = 'white' | 'pale' | 'navy' | 'mid' | 'photo' | 'indigo'

export interface LayoutDef {
  id: LayoutId
  label: string
  /** The design file this layout is built from. */
  file: string | null
  slots: SlotRect[]
  /** Where text sits, for the review thumbnails only. */
  textBox: SlotRect | null
  text: 'body' | 'caption' | 'quote' | 'none'
  /** Shows the "Ate" rows from tagged items. */
  facts: boolean
  textWords: number
  tone: PageTone
}

/** The page's width in px in the design files (7 in at 96 px per inch). */
export const PAGE_WIDTH_PX = 672

const px = (x: number, y: number, w: number, h: number): SlotRect => ({ x: x / 672, y: y / 672, w: w / 672, h: h / 672 })

/** Where a photo template's photo area sits on the page, in px (the design files' left and top). */
export const TEMPLATE_AREA = { x: 48, y: 92, w: 564, h: 510 }

/** A photo template's entry: its slots given in px inside the photo area, as the design files place them. */
function template(id: LayoutId, label: string, file: string, slots: [number, number, number, number][]): LayoutDef {
  return {
    id,
    label,
    file: `kristory-new-layouts/${file}.dc.html`,
    slots: slots.map(([x, y, w, h]) => px(TEMPLATE_AREA.x + x, TEMPLATE_AREA.y + y, w, h)),
    textBox: null,
    text: 'none',
    facts: false,
    textWords: 0,
    tone: 'white',
  }
}

export const LAYOUTS: Record<LayoutId, LayoutDef> = {
  'cover-a': { id: 'cover-a', label: 'Front cover A', file: 'Main.dc.html', slots: [], textBox: null, text: 'none', facts: false, textWords: 0, tone: 'indigo' },
  'back-a': { id: 'back-a', label: 'Back cover A', file: 'BackCover.dc.html', slots: [], textBox: null, text: 'none', facts: false, textWords: 0, tone: 'indigo' },
  'cover-b': { id: 'cover-b', label: 'Front cover B', file: 'CoverScript.dc.html', slots: [px(0, 0, 672, 672)], textBox: null, text: 'none', facts: false, textWords: 0, tone: 'navy' },
  'back-b': { id: 'back-b', label: 'Back cover B', file: 'BackScript.dc.html', slots: [px(0, 0, 672, 672)], textBox: null, text: 'none', facts: false, textWords: 0, tone: 'navy' },
  title: { id: 'title', label: 'Title page', file: 'Title.dc.html', slots: [], textBox: null, text: 'none', facts: false, textWords: 0, tone: 'white' },
  dedication: { id: 'dedication', label: 'Dedication', file: null, slots: [], textBox: null, text: 'none', facts: false, textWords: 0, tone: 'white' },
  // 061: the title page and the dedication on one page (frontMatter.ts); the title page's design, the dedication under it.
  'title-dedication': { id: 'title-dedication', label: 'Title and dedication', file: 'Title.dc.html', slots: [], textBox: null, text: 'none', facts: false, textWords: 0, tone: 'white' },
  opener: { id: 'opener', label: 'Trip opener', file: 'Opener.dc.html', slots: [px(52, 254, 568, 340)], textBox: null, text: 'none', facts: false, textWords: 0, tone: 'navy' },
  blank: { id: 'blank', label: 'Blank page', file: null, slots: [], textBox: null, text: 'none', facts: false, textWords: 0, tone: 'white' },
  'two-quiet': { id: 'two-quiet', label: 'Two quiet days', file: null, slots: [], textBox: px(60, 40, 564, 592), text: 'body', facts: false, textWords: 90, tone: 'navy' },
  // Days combined by hand (051, src/book/combine.ts): Two quiet days' stacking for 2 to 4 days; textWords is the whole page's estimate.
  // Combined days (051): CombinedA2, A3, A4, B and Cont in docs/book-layouts/kristory-new-layouts/; its photos are placed by
  // combinedLook.ts, not by slots, and its estimates are COMBINED_EST in paginate.ts.
  'combined-days': { id: 'combined-days', label: 'Combined days', file: null, slots: [], textBox: px(48, 40, 564, 592), text: 'body', facts: false, textWords: 280, tone: 'white' },
  'text-day': { id: 'text-day', label: 'Text day', file: 'TextDay.dc.html', slots: [px(60, 380, 564, 190)], textBox: px(60, 118, 564, 250), text: 'body', facts: true, textWords: 120, tone: 'navy' },
  'photo-day': {
    id: 'photo-day', label: 'Photo day', file: 'PhotoDay.dc.html',
    slots: [px(48, 114, 564, 175), px(48, 299, 277, 118), px(335, 299, 277, 118)],
    textBox: px(48, 435, 564, 150), text: 'body', facts: true, textWords: 60, tone: 'white',
  },
  'two-authors': {
    id: 'two-authors', label: 'Two authors', file: 'TwoAuthors.dc.html',
    slots: [px(48, 400, 277, 150), px(335, 400, 277, 150)],
    textBox: px(48, 116, 564, 270), text: 'body', facts: true, textWords: 110, tone: 'pale',
  },
  milestone: { id: 'milestone', label: 'Milestone', file: 'Milestone.dc.html', slots: [px(72, 189, 540, 290)], textBox: px(60, 515, 564, 80), text: 'body', facts: false, textWords: 40, tone: 'mid' },
  'full-bleed': { id: 'full-bleed', label: 'Full photo', file: 'FullBleed.dc.html', slots: [px(0, 0, 672, 672)], textBox: null, text: 'caption', facts: false, textWords: 0, tone: 'photo' },
  'band-text': {
    id: 'band-text', label: 'Banded text', file: 'BandText.dc.html',
    slots: [px(440, 48, 232, 268), px(440, 328, 232, 296)],
    textBox: px(108, 116, 302, 480), text: 'body', facts: false, textWords: 130, tone: 'white',
  },
  'grid-day': {
    id: 'grid-day', label: 'Photo grid', file: 'GridDay.dc.html',
    slots: [px(48, 116, 330, 300), px(388, 116, 236, 145), px(388, 271, 236, 145)],
    textBox: px(48, 436, 576, 180), text: 'body', facts: false, textWords: 80, tone: 'white',
  },
  'split-day': { id: 'split-day', label: 'Split photo', file: 'SplitDay.dc.html', slots: [px(0, 0, 300, 672)], textBox: px(352, 116, 272, 500), text: 'body', facts: false, textWords: 130, tone: 'pale' },
  'navy-top': { id: 'navy-top', label: 'Navy photo top', file: 'NavyTop.dc.html', slots: [px(0, 0, 672, 360)], textBox: px(48, 452, 564, 170), text: 'body', facts: false, textWords: 80, tone: 'navy' },
  'navy-frame': { id: 'navy-frame', label: 'Navy framed portrait', file: 'NavyFrame.dc.html', slots: [px(68, 124, 284, 420)], textBox: px(390, 160, 234, 400), text: 'body', facts: false, textWords: 80, tone: 'navy' },
  'navy-trio': {
    id: 'navy-trio', label: 'Navy three photos', file: 'NavyTrio.dc.html',
    slots: [px(48, 116, 184, 340), px(244, 144, 184, 340), px(440, 116, 184, 340)],
    textBox: px(48, 524, 576, 100), text: 'body', facts: false, textWords: 45, tone: 'navy',
  },
  'mid-arch': { id: 'mid-arch', label: 'Arch photo and quote', file: 'MidArch.dc.html', slots: [px(211, 52, 250, 330)], textBox: null, text: 'quote', facts: false, textWords: 0, tone: 'mid' },
  'white-mosaic': {
    id: 'white-mosaic', label: 'Four-photo mosaic', file: 'WhiteMosaic.dc.html',
    slots: [px(48, 116, 283, 215), px(341, 116, 283, 215), px(48, 341, 283, 215), px(341, 341, 283, 215)],
    textBox: px(48, 574, 576, 40), text: 'body', facts: false, textWords: 15, tone: 'white',
  },
  // Five and six photos (no design file; the Four-photo mosaic's frame, header, text line and folio).
  'white-five': {
    id: 'white-five', label: 'Five-photo grid', file: null,
    slots: [px(48, 116, 576, 140), px(48, 266, 283, 140), px(341, 266, 283, 140), px(48, 416, 283, 140), px(341, 416, 283, 140)],
    textBox: px(48, 574, 576, 40), text: 'body', facts: false, textWords: 15, tone: 'white',
  },
  'white-six': {
    id: 'white-six', label: 'Six-photo grid', file: null,
    slots: [px(48, 116, 283, 140), px(341, 116, 283, 140), px(48, 266, 283, 140), px(341, 266, 283, 140), px(48, 416, 283, 140), px(341, 416, 283, 140)],
    textBox: px(48, 574, 576, 40), text: 'body', facts: false, textWords: 15, tone: 'white',
  },
  'navy-panel': { id: 'navy-panel', label: 'Photo with navy panel', file: 'NavyPanel.dc.html', slots: [px(0, 0, 672, 672)], textBox: px(60, 430, 564, 170), text: 'body', facts: false, textWords: 45, tone: 'photo' },
  // Photo templates: every one a white page with the date at the top, a 564 x 510 px photo area at (48, 92) and the
  // folio, no text (an entry's words continue on Text day pages, as after Full photo). Slots measured from the files.
  'tall-pair': template('tall-pair', 'Tall pair', 'LayTallPair', [[0, 0, 278, 510], [286, 0, 278, 510]]),
  'wide-stack': template('wide-stack', 'Wide stack', 'LayWideStack', [[0, 0, 564, 251], [0, 259, 564, 251]]),
  // The inset's photo is 214 x 182 inside a 5 px white frame at (340, 318) of the photo area.
  inset: template('inset', 'Large with inset', 'LayInset', [[0, 0, 564, 510], [345, 323, 214, 182]]),
  'hero-two': template('hero-two', 'Hero over two', 'LayHeroTwo', [[0, 0, 564, 300], [0, 308, 278, 202], [286, 308, 278, 202]]),
  'three-cols': template('three-cols', 'Three tall columns', 'LayThreeCols', [[0, 0, 182, 510], [191, 0, 182, 510], [382, 0, 182, 510]]),
  'hero-three': template('hero-three', 'Hero with a row of three', 'LayHeroThree', [[0, 0, 564, 330], [0, 338, 182, 172], [191, 338, 182, 172], [382, 338, 182, 172]]),
  'side-strip': template('side-strip', 'Hero with a side strip', 'LaySideStrip', [[0, 0, 340, 510], [348, 0, 216, 164], [348, 173, 216, 164], [348, 346, 216, 164]]),
  // LayHeroFour.dc.html draws two photos over three (the catalog's name).
  'two-three': template('two-three', 'Two over three', 'LayHeroFour', [[0, 0, 278, 250], [286, 0, 278, 250], [0, 258, 182, 252], [191, 258, 182, 252], [382, 258, 182, 252]]),
  'pano-four': template('pano-four', 'Panorama and four', 'LayPanoFour', [[0, 0, 564, 160], [0, 168, 278, 164], [286, 168, 278, 164], [0, 340, 278, 170], [286, 340, 278, 170]]),
  'grid-six': template('grid-six', 'Even grid, 3 by 2', 'LayGridSix', [[0, 0, 182, 251], [191, 0, 182, 251], [382, 0, 182, 251], [0, 259, 182, 251], [191, 259, 182, 251], [382, 259, 182, 251]]),
  'grid-wide': template('grid-wide', 'Even grid, 2 by 3', 'LayGridWide', [[0, 0, 278, 164], [286, 0, 278, 164], [0, 173, 278, 164], [286, 173, 278, 164], [0, 346, 278, 164], [286, 346, 278, 164]]),
  'mosaic-six': template('mosaic-six', 'Mixed mosaic', 'LayMosaicSix', [[0, 0, 278, 300], [286, 0, 278, 146], [286, 154, 278, 146], [0, 308, 182, 202], [191, 308, 182, 202], [382, 308, 182, 202]]),
}

/** The mat a zoomed-out photo sits on: white on light pages, navy on dark ones. */
export function matTone(layout: LayoutId): MatTone {
  const tone = LAYOUTS[layout].tone
  return tone === 'white' || tone === 'pale' ? 'light' : 'dark'
}

/** Layouts an entry page can use (for the phase 2 picker and overrides). */
export const ENTRY_LAYOUTS: LayoutId[] = [
  'text-day', 'photo-day', 'two-authors', 'milestone', 'full-bleed', 'band-text', 'grid-day',
  'split-day', 'navy-top', 'navy-frame', 'navy-trio', 'mid-arch', 'white-mosaic', 'white-five', 'white-six', 'navy-panel',
  'tall-pair', 'wide-stack', 'inset', 'hero-two', 'three-cols', 'hero-three', 'side-strip', 'two-three', 'pano-four', 'grid-six', 'grid-wide', 'mosaic-six',
]

/**
 * The photo templates (2026-11-29): 2 to 6 photos, no text. Every picker and
 * the All templates gallery list them; automatic layout uses them only for a
 * page with photos and no words, and only when the book's "Use the new
 * templates automatically" is on (book_books.auto_templates, 052).
 */
export const PHOTO_TEMPLATES: LayoutId[] = [
  'tall-pair', 'wide-stack', 'inset', 'hero-two', 'three-cols', 'hero-three', 'side-strip', 'two-three', 'pano-four', 'grid-six', 'grid-wide', 'mosaic-six',
]

export const isPhotoTemplate = (id: LayoutId | string | null | undefined): boolean => !!id && (PHOTO_TEMPLATES as string[]).includes(id)

/** The most photos a page holds: no layout has more slots. */
export const MAX_PAGE_PHOTOS = 6

/** The smallest a photo may print on its short side in any layout a picker offers: 1.5 in (144 px on the 672 px page). */
export const MIN_PHOTO_PX = 144

export function isLayoutId(v: string | null | undefined): v is LayoutId {
  return !!v && v in LAYOUTS
}

export function isEntryLayout(v: string | null | undefined): v is LayoutId {
  return isLayoutId(v) && ENTRY_LAYOUTS.includes(v)
}

/** Trim size in inches from a book's trim_size ("7x7"). */
export function trimInches(trimSize: string | null | undefined): { w: number; h: number } {
  const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(cleanText(trimSize))
  return m ? { w: Number(m[1]), h: Number(m[2]) } : { w: 7, h: 7 }
}

/** A slot's printed size in inches, plus bleed on every edge it touches. */
export function slotInches(slot: SlotRect, trim: { w: number; h: number }, bleed: number) {
  const edge = 0.001
  let w = slot.w * trim.w
  let h = slot.h * trim.h
  if (slot.x <= edge) w += bleed
  if (slot.x + slot.w >= 1 - edge) w += bleed
  if (slot.y <= edge) h += bleed
  if (slot.y + slot.h >= 1 - edge) h += bleed
  return { w, h }
}


/** Warn hard under 150 DPI, softly under 200 (camera exports sit near 237). */
export const DPI_HARD = 150
export const DPI_SOFT = 200

/**
 * Layouts only a person picks (the phase 2 layout picker), never the
 * automatic draft. MidArch shows a quote and no body text, so as an
 * automatic pick it pushes the whole entry onto a second page.
 */
export const MANUAL_ONLY_LAYOUTS: LayoutId[] = ['mid-arch']

/** One-photo layouts, best first, by orientation. */
const ONE_PORTRAIT: LayoutId[] = ['full-bleed', 'navy-panel', 'navy-frame', 'split-day', 'text-day', 'navy-top']
const ONE_LANDSCAPE: LayoutId[] = ['full-bleed', 'navy-panel', 'navy-top', 'text-day', 'split-day', 'navy-frame']

/**
 * Orders layouts by fit for the words: those with room for all of them keep
 * their order, then the rest by how much room they have (their text
 * continues on the next page).
 */
function byRoom(order: LayoutId[], words: number): LayoutId[] {
  if (words === 0) return order
  const room = (l: LayoutId) => LAYOUTS[l].textWords
  const fit = order.filter((l) => room(l) >= words)
  const short = order.filter((l) => room(l) < words).sort((a, b) => room(b) - room(a))
  return [...fit, ...short]
}

export interface LayoutNeeds {
  photoCount: number
  portraitCount: number
  words: number
  milestone: boolean
  /**
   * True for photos placed by hand (photo pages, Import with photos per
   * page): the five and six photo grids may be used. Automatic layout never
   * uses them, so books laid out before they existed do not change.
   */
  grids?: boolean
  /**
   * The book's "Use the new templates automatically" (052): a page with 2 or
   * more photos and no words gets a photo template. Off, every page is laid
   * out as before.
   */
  fresh?: boolean
}

/**
 * Photo templates for a page of photos and no words, by count and
 * orientation (portrait-heavy: more than half portrait). Automatic layout
 * scores them by how much they crop (templateChoice.ts, in paginate());
 * this order breaks ties there and orders the pickers.
 */
export function templatesFor(n: number, p: number): LayoutId[] {
  const portraitHeavy = p * 2 > n
  if (n === 2) return p === 2 ? ['tall-pair', 'inset', 'wide-stack'] : p === 0 ? ['wide-stack', 'inset', 'tall-pair'] : ['inset', 'tall-pair', 'wide-stack']
  if (n === 3) return portraitHeavy ? ['three-cols', 'hero-two'] : ['hero-two', 'three-cols']
  if (n === 4) return portraitHeavy ? ['side-strip', 'hero-three'] : ['hero-three', 'side-strip']
  if (n === 5) return ['two-three', 'pano-four']
  return portraitHeavy ? ['grid-six', 'mosaic-six', 'grid-wide'] : ['grid-wide', 'mosaic-six', 'grid-six']
}

/**
 * Every layout that suits an entry page, best first, by photo count,
 * orientation (portrait-heavy is more than half portrait) and word count.
 * Only layouts with no more photo slots than photos are listed, so no slot
 * is left empty. Never includes MANUAL_ONLY_LAYOUTS.
 */
export function rankLayouts({ photoCount: n, portraitCount: p, words, milestone, grids, fresh }: LayoutNeeds): LayoutId[] {
  if (milestone) return ['milestone', ...rankLayouts({ photoCount: n, portraitCount: p, words, milestone: false, grids, fresh })]
  if (fresh && words === 0 && n >= 2) {
    const k = Math.min(n, MAX_PAGE_PHOTOS)
    return [...templatesFor(k, Math.min(p, k)), ...rankLayouts({ photoCount: n, portraitCount: p, words, milestone: false, grids })]
  }
  if (grids && n >= 6) return ['white-six', ...rankLayouts({ photoCount: 4, portraitCount: Math.min(p, 4), words, milestone: false })]
  if (grids && n === 5) return ['white-five', ...rankLayouts({ photoCount: 4, portraitCount: Math.min(p, 4), words, milestone: false })]
  if (n === 0) return ['text-day']
  const portraitHeavy = p * 2 > n
  if (n === 1) return byRoom(portraitHeavy ? ONE_PORTRAIT : ONE_LANDSCAPE, words)
  if (n === 2) return portraitHeavy ? ['band-text', 'two-authors'] : ['two-authors', 'band-text']
  if (n === 3) {
    if (portraitHeavy) return ['navy-trio', 'grid-day', 'photo-day']
    return p === 0 ? ['photo-day', 'grid-day', 'navy-trio'] : ['grid-day', 'photo-day', 'navy-trio']
  }
  return portraitHeavy ? ['navy-trio', 'white-mosaic', 'grid-day'] : ['white-mosaic', 'photo-day', 'grid-day', 'navy-trio']
}

/**
 * The draft's pick for an entry page: the best ranked layout that differs
 * from the page before (`avoid`). When nothing else suits (a day with no
 * photos has only text-day), the best one is used anyway. For photos placed
 * by hand (`grids`), only a layout holding as many photos counts as
 * different, so a page placed by hand never spills onto an extra page.
 */
export function chooseLayout(needs: LayoutNeeds, avoid?: LayoutId | null): LayoutId {
  const ranked = rankLayouts(needs)
  if (needs.grids) {
    // Photos placed by hand stay together: change the layout only for one that holds as many.
    const most = LAYOUTS[ranked[0]].slots.length
    return ranked.find((l) => l !== avoid && LAYOUTS[l].slots.length >= most) ?? ranked[0]
  }
  return ranked.find((l) => l !== avoid) ?? ranked[0]
}
