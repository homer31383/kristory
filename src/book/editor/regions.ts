import type { BookPage } from '../paginate'

/**
 * Tap anything on a page in the preview to open its section in the panel.
 *
 * The layouts mark what they print (src/book/layouts): `data-section` on
 * each author's text (the author section's id), `data-region="heading"` on
 * a header, title or date line, `data-region="page-caption"` on a page
 * caption or arch quote, `data-photo-id` on a photo, `data-caption-of` on a
 * photo's caption, `data-folio` on the page number, `data-region="empty-slot"`
 * on a photo space a page leaves empty (to Layout, its empty slots choice),
 * and `data-item` around each half of a shared page. regionOf() reads them from the tapped element
 * up to the page; anything unmarked (space, decoration, a milestone title,
 * tag rows) is "space". targetFor() picks what the panel shows, and
 * selectorsFor() the panel element to scroll to (data-panel-section,
 * data-panel-text, data-panel-field, data-wording-field, data-panel-note).
 * Pure: the preview walks the DOM, the tests walk rendered markup.
 */

export type RegionKind = 'dedication' | 'photo-caption' | 'photo' | 'text' | 'heading' | 'page-caption' | 'folio' | 'empty-slot' | 'space'

export interface Region {
  kind: RegionKind
  /** The photo (photo, photo-caption). */
  photoId?: string
  /** The author section (text). */
  sectionId?: string
  /** The item, when the tap was inside one half of a shared page. */
  itemId: string | null
}

/** One element's attributes, from the tapped element up to the page. */
export interface Attrs {
  get(name: string): string | null
}

/** What was tapped: the nearest marked part wins; anything else is space. */
export function regionOf(chain: Attrs[]): Region {
  let found: Omit<Region, 'itemId'> | null = null
  let itemId: string | null = null
  for (const el of chain) {
    if (!found) {
      const caption = el.get('data-caption-of')
      const photo = el.get('data-photo-id')
      const section = el.get('data-section')
      const region = el.get('data-region')
      if (caption) found = { kind: 'photo-caption', photoId: caption }
      else if (photo) found = { kind: 'photo', photoId: photo }
      else if (section) found = { kind: 'text', sectionId: section }
      else if (region === 'heading' || region === 'page-caption' || region === 'empty-slot') found = { kind: region }
      else if (region === 'dedication') found = { kind: 'dedication' }
      else if (el.get('data-folio') !== null) found = { kind: 'folio' }
    }
    if (!itemId) itemId = el.get('data-item')
  }
  return { ...(found ?? { kind: 'space' }), itemId }
}

/** A section of the item panel (ItemEditorPanel). */
export type ItemSection =
  | 'crop'
  | 'photo-caption'
  | 'layout'
  | 'empty-slots'
  | 'page-caption'
  | 'position'
  | 'heading'
  | 'text'
  | 'custom'
  | 'custom-title'
  | 'custom-body'
  /** Days on this page (051): space on a combined page. */
  | 'combine'

export type PanelTarget =
  | { view: 'item'; itemId: string; section: ItemSection; sectionId?: string; photoId: string | null }
  /** The book's printed wording (book_books): covers, title page, dedication. */
  | { view: 'wording'; field: 'cover' | 'title' | 'dedication' }
  /** A page with nothing to edit: a trip's chapter opener, or a blank the book adds. */
  | { view: 'note'; kind: 'trip' | 'blank'; title: string | null; page: number }
  /** The book's audiences (053): add, rename, colour, order, delete. */
  | { view: 'audiences' }
  /** Tag photos for audiences (053): every photo of the book, by day. */
  | { view: 'tagging'; filter?: string }
  /** Book check (Stage 5): counts and cost per version, the review list with Go to page. */
  | { view: 'check' }
  /** Snapshots of the book layer (055): take, restore, delete. */
  | { view: 'snapshots' }
  /** Mix up the colors (056): page colors so no more than N white pages print in a row. */
  | { view: 'colors' }
  /** Add photos (057): into the tray as New, checked against the book; then Place new photos on their days. */
  | { view: 'add-photos' }

export interface ItemInfo {
  custom: boolean
  chapter: boolean
  /** The item's photos in the book (its photo_ids). */
  photoIds: string[]
}

/**
 * What a tap opens. Front and back cover, title page and dedication: Book
 * wording. A trip opener or an added blank: a note. An item's page: photo
 * to its crop, a photo caption to that photo's caption, text to the
 * author's text (a custom page's to its fields), heading to Heading (a
 * custom page's title to its fields), page caption to Page caption (that
 * part), the folio to Position in the book, anything else to Layout (that
 * page), or on a combined page (051) to Days on this page. Null when the page's item is not known.
 */
export function targetFor(
  cover: 'front' | 'back' | null,
  page: BookPage | null,
  region: Region,
  info: (itemId: string) => ItemInfo | undefined,
): PanelTarget | null {
  if (cover) return { view: 'wording', field: 'cover' }
  if (!page) return null
  // The title and dedication page (061): the dedication opens its field, anything else the title.
  if (page.kind === 'title') return { view: 'wording', field: page.layout === 'title-dedication' && region.kind === 'dedication' ? 'dedication' : 'title' }
  if (page.kind === 'dedication') return { view: 'wording', field: 'dedication' }
  if (page.itemIds.length === 0) {
    return page.kind === 'chapter'
      ? { view: 'note', kind: 'trip', title: page.trip?.title ?? (page.chapter || null), page: page.number }
      : { view: 'note', kind: 'blank', title: null, page: page.number }
  }
  const owns = (id: string, photoId: string) => !!info(id)?.photoIds.includes(photoId)
  // A photo opens its own item: on a combined page (051) a day's row may show a photo of the photo page that joins it.
  const ownerOf = region.photoId ? page.itemIds.find((id) => owns(id, region.photoId!)) : undefined
  const itemId =
    (region.itemId && page.itemIds.includes(region.itemId) && (!ownerOf || owns(region.itemId, region.photoId!)) && region.itemId) ||
    ownerOf ||
    page.itemIds[0]
  const it = info(itemId)
  if (!it) return null
  // The item's first photo on this page: selecting it puts the panel on this page (and part).
  const here = page.photoIds.find((p) => it.photoIds.includes(p)) ?? null
  const to = (section: ItemSection, extra: { sectionId?: string; photoId?: string | null } = {}): PanelTarget => ({
    view: 'item',
    itemId,
    section,
    photoId: null,
    ...extra,
  })
  switch (region.kind) {
    case 'photo':
      return to('crop', { photoId: region.photoId })
    case 'photo-caption':
      return to('photo-caption', { photoId: region.photoId })
    case 'text':
      return it.custom ? to('custom-body') : to('text', { sectionId: region.sectionId })
    case 'heading':
      return it.custom ? to('custom-title') : to('heading')
    case 'page-caption':
      return it.chapter ? to('custom') : to('page-caption', { photoId: here })
    case 'folio':
      return to('position')
    case 'empty-slot':
      return to('empty-slots', { photoId: here })
    default:
      if (page.layout === 'combined-days') return to('combine')
      return it.chapter ? to('custom') : to('layout', { photoId: here })
  }
}

const quote = (v: string) => `"${v.replace(/["\\]/g, '\\$&')}"`

/** The panel element to scroll to and highlight, most specific first. */
export function selectorsFor(t: PanelTarget): string[] {
  if (t.view === 'wording') return [`[data-wording-field=${quote(t.field)}]`, '[data-panel-wording]']
  if (t.view === 'note') return ['[data-panel-note]']
  if (t.view === 'audiences') return ['[data-panel-audiences]']
  if (t.view === 'tagging') return ['[data-panel-tagging]']
  if (t.view === 'check') return ['[data-panel-check]']
  if (t.view === 'snapshots') return ['[data-panel-snapshots]']
  if (t.view === 'colors') return ['[data-panel-mix]']
  if (t.view === 'add-photos') return ['[data-add-photos]']
  const section = (id: string) => `[data-panel-section=${quote(id)}]`
  switch (t.section) {
    case 'text':
      return [...(t.sectionId ? [`[data-panel-text=${quote(t.sectionId)}]`] : []), section('text')]
    case 'custom-title':
    case 'custom-body':
      return [`[data-panel-field=${quote(t.section)}]`, section('custom')]
    case 'empty-slots':
      return ['[data-panel-field="empty-slots"]', section('layout')]
    default:
      return [section(t.section)]
  }
}
