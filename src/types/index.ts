export interface User {
  id: string
  name: string
}

export interface JournalEntry {
  id: string
  entry_date: string
  created_at: string
  updated_at: string
  sections?: EntrySection[]
  photos?: EntryPhoto[]
  media?: JournalMedia[]
  tagged_items?: TaggedItem[]
  trip_entries?: TripEntry[]
}

export interface EntrySection {
  id: string
  entry_id: string
  user_id: string
  content: string | null
  created_at: string
  updated_at: string
}

export interface EntryPhoto {
  id: string
  entry_id: string
  user_id: string
  storage_path: string
  display_order: number
  created_at: string
  // Migration 034. Null on older photos until a book measures them.
  width?: number | null
  height?: number | null
  /** 3000 px print copy, when one exists. */
  print_path?: string | null
  print_width?: number | null
  print_height?: number | null
  /** 400 px thumbnail (040); null until made, missing before the migration. */
  thumb_path?: string | null
  /**
   * The camera's local capture time from EXIF, "yyyy-MM-ddTHH:mm:ss"
   * (046, timestamp without time zone). New uploads only; null without EXIF
   * and on every photo uploaded before 046.
   */
  taken_at?: string | null
}

export type MediaFileType = 'video' | 'audio'

export interface JournalMedia {
  id: string
  entry_id: string
  user_id: string
  file_path: string
  file_url: string
  file_name: string | null
  file_type: MediaFileType
  mime_type: string
  file_size_bytes: number | null
  duration_seconds: number | null
  thumbnail_path: string | null
  caption: string | null
  share_to_family: boolean
  sort_order: number
  created_at: string
}

export interface Category {
  id: string
  name: string
  emoji: string | null
  is_default: boolean
  created_at: string
}

export type BookStatus = 'want' | 'reading' | 'read' | 'abandoned' | 'reference'
export type BookFormat = 'physical' | 'ebook' | 'audiobook'

export interface MediaTag {
  id: string
  name: string
  category_type: string
  created_at: string
}

export interface TaggedItem {
  id: string
  entry_id: string | null
  category_id: string
  user_id: string
  name: string
  rating: number | null
  location_name: string | null
  location_lat: number | null
  location_lng: number | null
  location_place_id: string | null
  ingredients: string | null
  instructions: string | null
  item_date: string | null
  created_at: string
  // Library / Books rich fields (migration 030)
  subtitle?: string | null
  author?: string | null
  status?: BookStatus | null
  format?: BookFormat | null
  start_date?: string | null
  finish_date?: string | null
  recommended_by?: string | null
  themes?: string | null
  summary?: string | null
  what_stuck?: string | null
  cover_url?: string | null
  favorite?: boolean | null
  hall_of_fame?: boolean | null
  isbn?: string | null
  page_count?: number | null
  subcategory?: string | null
  category?: Category
  entry?: { entry_date: string }
  user?: { id: string; name: string }
  recipe_tags?: { tag: RecipeTag }[]
  media_tags?: { tag: MediaTag }[]
  participants?: { user: User }[]
}

export interface RecipeTag {
  id: string
  name: string
  emoji: string | null
  created_at: string
}

export interface Trip {
  id: string
  title: string
  summary: string | null
  cover_photo_path: string | null
  start_date: string
  end_date: string
  created_at: string
  entries?: JournalEntry[]
}

export interface TripEntry {
  trip_id: string
  entry_id: string
  trip?: Trip
}

export interface BabyProfile {
  id: string
  name: string | null
  due_date: string | null
  birth_date: string | null
  birth_weight: string | null
  birth_length: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export interface BabyMilestone {
  id: string
  entry_id: string | null
  title: string
  milestone_type: string
  milestone_date: string
  notes: string | null
  photo_path: string | null
  created_at: string
  entry?: {
    entry_date: string
    sections?: EntrySection[]
  }
}

export interface FamilyPost {
  id: string
  entry_id: string
  caption: string | null
  published_at: string
  user_id: string
  created_at: string
  updated_at: string
  photos?: FamilyPostPhoto[]
  entry?: { entry_date: string; media?: JournalMedia[] }
}

export interface FamilyPostPhoto {
  id: string
  family_post_id: string
  entry_photo_id: string
  display_order: number
  entry_photo?: { storage_path: string }
}

export interface BabyNameSuggestion {
  id: string
  name: string
  suggested_by: string | null
  created_at: string
}

export interface BabyShowerEvent {
  id: string
  event_date: string | null
  event_time: string | null
  location_name: string | null
  location_address: string | null
  description: string | null
  registry_links: { name: string; url: string }[]
  hero_image_path: string | null
  hero_focal_point: string | null
  background_image_path: string | null
  background_opacity: number
  background_zoom: number
  bg_fill_color: string
  bg_tile_path: string | null
  bg_tile_count: number
  bg_feather_edges: boolean
  created_at: string
  updated_at: string
}

export interface GuestAddress {
  street?: string
  apt?: string
  city?: string
  state?: string
  zip?: string
}

export interface BabyShowerGuest {
  id: string
  name: string
  email: string | null
  phone: string | null
  address: GuestAddress | null
  invitation_sent: boolean
  invitation_sent_date: string | null
  rsvp_status: 'pending' | 'yes' | 'no' | 'maybe'
  rsvp_date: string | null
  plus_one: boolean
  plus_one_name: string | null
  gift_description: string | null
  gift_photo_path: string | null
  thank_you_sent: boolean
  dietary_needs: string | null
  notes: string | null
  side: 'L' | 'B' | null
  added_by: string
  created_at: string
  updated_at: string
}

export interface BabyShowerTask {
  id: string
  title: string
  completed: boolean
  display_order: number
  helper_id: string | null
  due_date: string | null
  created_at: string
}

export interface BabyShowerScheduleItem {
  id: string
  time_slot: string
  description: string
  display_order: number
  created_at: string
}

export interface BabyShowerPhoto {
  id: string
  storage_path: string
  uploaded_by: string | null
  created_at: string
}

export interface BabyShowerHelper {
  id: string
  name: string
  role: string
  color: string
  created_at: string
}

export interface BabyShowerMenuItem {
  id: string
  item_name: string
  quantity: number
  unit_label: string
  notes: string | null
  prepared: boolean
  display_order: number
  created_at: string
}

export type ThemeMode = 'light' | 'dark' | 'system'

// ── Book builder (migration 034) ─────────────────────────────────────────────

export type BookAuthors = 'both' | 'chris' | 'krista'

/**
 * How one cover shows its photo and text (the faint photo of cover style B,
 * style A's photo, text switches, decoration and the scrim).
 * Every key may be missing: missing means the default (src/book/cover.ts,
 * coverLook()).
 */
export interface BookCoverLook {
  /** Focal point, 0 to 1, used like object-position; default 0.5. */
  focal_x?: number
  focal_y?: number
  /** How strongly the photo shows on cover style B: percent opacity, 0 to 100 (to 60 the faint look, above it the photo in full color); default 15. */
  strength?: number
  /** True: this cover prints no photo. */
  none?: boolean
  /** Cover style A's photo (2026-12-12): percent opacity, 0 to 100; default 0, no photo (as designed). */
  a_strength?: number
  /** Cover text turned off (2026-12-12): 'title', 'subtitle', 'date', 'byline' (front), 'quote', 'title', 'byline' (back). */
  text_off?: CoverTextKey[]
  /** True: the cover's decoration (A: the frame; B: sprigs, leaves and dots) is off. */
  decor_off?: true
  /** True: no automatic scrim behind the text over a strong photo. */
  scrim_off?: true
  /** Cover text moved and sized (2026-12-12, coverPlace.ts), per cover style; a piece at its default is left out. */
  text_place?: { a?: BookCoverPlaces; b?: BookCoverPlaces }
}

/** A piece of cover text (coverPlace.ts): a word with a switch, or a piece linked to one ("The", the initial, the swash, the author dots). */
export type CoverPieceKey = CoverTextKey | 'lead' | 'initial' | 'swash' | 'dots'

/** Where a piece sits: x and y moved by percent of the cover (default 0), s its size in percent (default 100), sep its linked pieces edited separately. */
export interface BookCoverPlace {
  x?: number
  y?: number
  s?: number
  sep?: true
}

export type BookCoverPlaces = Partial<Record<CoverPieceKey, BookCoverPlace>>

/** A text element a cover draws (see src/book/coverLook.ts). */
export type CoverTextKey = 'title' | 'subtitle' | 'date' | 'byline' | 'quote'

export interface BookCoverChoice {
  /** 'b' (CoverScript, the default) or 'a' (Main). */
  style?: 'a' | 'b'
  /** A journal photo id or "b:<book_photos.id>"; null or missing: the first included day's hero. */
  photo_id?: string | null
  /** Same; null or missing: the last included day's hero (another photo than the front's). */
  back_photo_id?: string | null
  back_quote?: string | null
  /** Batch C: focal point, strength and "No photo" per cover. */
  front?: BookCoverLook
  back?: BookCoverLook
}

/** The book's front matter (061, book_books.front_matter); every key left out at its default. */
export interface BookFrontMatter {
  /** "Title and dedication on one page". */
  combine?: boolean
  /** That page's color (056's colors); missing: white, as the title page. */
  color?: 'white' | 'pale' | 'mid' | 'navy'
  /** The dedication's size there, percent of the book's caption size (060); missing: 100. */
  size?: number
}

export interface Book {
  id: string
  title: string
  date_from: string | null
  date_to: string | null
  trip_id: string | null
  include_authors: BookAuthors
  trim_size: string
  bleed_in: number
  page_limit: number
  cover_choice: BookCoverChoice | null
  /** The script wordmark on the covers and title page; null shows the title. */
  cover_title: string | null
  /** The italic line under the wordmark; null or empty shows none. */
  subtitle: string | null
  /** Small caps names, default "Chris & Krista"; empty shows none. */
  byline: string
  /** Printed on page 3 when filled in. */
  dedication: string | null
  /** Null derives it from the date range; empty hides it. */
  cover_date_line: string | null
  /** A key of THEMES in src/book/tokens.ts. */
  theme: string
  /** 'journal': entries from the range or trip. 'none': no entries are drafted (037: a book that starts blank, or a new book started with none in its dates). */
  entry_source: 'journal' | 'none'
  /** How pages mark who wrote what (038): see AuthorMarks in src/book/tokens.ts. */
  author_marks: 'badge_colors' | 'colors' | 'none'
  /** "Show time on all photos" (046); a photo's own show_time overrides it. */
  show_photo_times: boolean
  /** Edge safety (048): 'off', 'safe' (Safe margins) or 'strict'; see src/book/edge.ts. */
  edge_safety: 'off' | 'safe' | 'strict'
  /**
   * "Use the new templates automatically" (052): pages of photos with no
   * words get a photo template (catalog.ts PHOTO_TEMPLATES). New books start
   * with it on; books from before 052 have it off (read as off while the
   * column is missing).
   */
  auto_templates: boolean
  /**
   * "Center crops on faces" (052): a photo nobody has cropped by hand is
   * centred on the faces found in it (book_photo_faces). New books start
   * with it on; books from before 052 have it off (read as off while the
   * column is missing).
   */
  face_crops: boolean
  /**
   * "Arrange photos to fit" (053): a page that gets a photo template
   * automatically may print its photos in the order that crops them least
   * (src/book/templateChoice.ts). The stored order never changes. New books
   * start with it on; books from before 053 have it off (read as off while
   * the column is missing).
   */
  arrange_photos: boolean
  /**
   * The printer's page rule (054): blank pages are added at the end until the
   * page count is a multiple of this (default 2, an even count, as before) and
   * at least `page_min` (null: none). `page_limit` is the most pages.
   */
  page_multiple: number
  page_min: number | null
  /**
   * Print prices (055), filled in by hand in book settings; null: not set.
   * The estimate is pages x price_per_page + cover_price, in whatever
   * currency they are in. Nothing in the app has a price of its own.
   */
  price_per_page: number | null
  cover_price: number | null
  /**
   * The cover title's font (058): 'cover' (the cover's own, as designed; every
   * book before) or 'script' (Great Vibes, the page date headings' script).
   * Missing (before 058) reads as 'cover'.
   */
  cover_title_font?: 'cover' | 'script'
  /** "Use it for the subtitle too" (058): the subtitle in the script as well, with 'script' only. */
  cover_subtitle_script?: boolean
  /**
   * "Book text size" (060, src/book/textSize.ts): the base size of the journal
   * text and of captions, percent of the design (default 100; journal text 80
   * to 130, captions 80 to 140). Missing (before 060) reads as 100.
   */
  text_size?: number
  caption_size?: number
  /** 061: front-matter settings ("Title and dedication on one page"); missing: {} (as before). */
  front_matter?: BookFrontMatter | null
  created_by: string | null
  created_at: string
  updated_at: string
}

/**
 * A word Proofread accepts (047, book_dictionary): book_id null is the
 * household dictionary ("Add to dictionary", every book); a book id is
 * "Ignore" in that book only. Stored lowercase.
 */
export interface BookDictionaryWord {
  id: string
  word: string
  book_id: string | null
  added_by: string | null
  created_at: string
}

/** A photo that belongs to a book, not a journal entry (migration 037). */
export interface BookPhotoRow {
  id: string
  book_id: string
  path: string
  print_path: string | null
  width: number | null
  height: number | null
  print_width: number | null
  print_height: number | null
  /** Local wall time from EXIF, "yyyy-MM-ddTHH:mm:ss", no time zone. */
  taken_at: string | null
  original_name: string | null
  original_size: number | null
  content_hash: string | null
  created_by: string | null
  created_at: string
  /** 400 px thumbnail (040); null until made, missing before the migration. */
  thumb_path?: string | null
  /** The "Add photos" batch it came in with (057); null for other ways in, missing before 057. */
  import_batch_id?: string | null
  /** "Leave out of the book" for a tray photo (057): kept, but no longer offered by the tray. Missing before 057. */
  left_out?: boolean
}

/** One "Add photos" run into a book (057). */
export interface BookImportBatch {
  id: string
  book_id: string
  name: string
  created_by: string | null
  created_at: string
}

/**
 * One of a book's audiences (053): "Krista's family", "Chris's family".
 * "Everyone" is not a row: a photo or page with no tag is for everyone.
 */
export interface BookAudience {
  id: string
  book_id: string
  /** 1 to 60 characters, unique in the book (ignoring case). */
  name: string
  /** "#RRGGBB", one of AUDIENCE_COLORS (src/book/audiences.ts). */
  color: string
  sort_order: number
  created_by: string | null
  created_at: string
  /**
   * This audience's own cover wording and dedication (054). Null or missing:
   * the master's (book_books); empty text: this version prints nothing there.
   */
  cover_title?: string | null
  subtitle?: string | null
  byline?: string | null
  cover_date_line?: string | null
  dedication?: string | null
}

/** A photo tagged for an audience in one book (053): a journal photo or a book photo, never both. */
export interface BookPhotoAudience {
  id: string
  book_id: string
  audience_id: string
  entry_photo_id: string | null
  book_photo_id: string | null
  created_by: string | null
  created_at?: string
}

/** A page or custom page (a book item) kept for an audience ("Who gets this page", 053). */
export interface BookItemAudience {
  id: string
  book_id: string
  audience_id: string
  item_id: string
  created_by: string | null
  created_at?: string
}

/** A custom page's own title and text in one audience's version (054). Null: the master's; empty text prints nothing. */
/**
 * A named snapshot of a book's whole book layer (055): the book row, its
 * items, audiences, photo tags, page restrictions and custom page texts.
 * The list reads these columns only; `data` stays on the server.
 */
export interface BookSnapshot {
  id: string
  book_id: string
  name: string
  /** 'auto': taken by the app (before bulk tagging, before a restore), the last 10 kept; 'manual': kept until deleted. */
  kind: 'manual' | 'auto'
  summary: { items?: number; audiences?: number; photo_tags?: number; item_audiences?: number; item_texts?: number; bytes?: number }
  created_by: string | null
  created_at: string
}

export interface BookItemAudienceText {
  id: string
  book_id: string
  audience_id: string
  item_id: string
  custom_title: string | null
  custom_body: string | null
  /** A chapter page's own subtitle line in this audience's version (059); null or missing: the master's. */
  custom_subtitle?: string | null
  updated_by: string | null
  updated_at?: string
}

/** One photo placed in a book item. Focal point is 0..1 on each axis. */
export interface BookPhotoSlot {
  photo_id: string
  focal_x?: number
  focal_y?: number
  /** Fit zoom: 1 fills the slot (default), 0 shows the whole photo on a mat. */
  zoom?: number
  /**
   * Which of the item's photo pages the photo is on: 0 is the first page,
   * higher numbers are photo pages after the text, in order. When no slot has
   * one, the photos are laid out automatically (see src/book/photoPages.ts).
   */
  page?: number
  /** Made with "Make full page": alone on its page, printed as a full photo. */
  full?: boolean
  /**
   * Which segment of the item the photo belongs to (044, page breaks): 0 is
   * the text before the first break; `page` then counts within the segment.
   */
  seg?: number
  /** Batch C: the book's caption for this photo (src/book/captions.ts); missing or empty: none. */
  caption?: string
  /** Batch C: print the capture time; overrides book_books.show_photo_times, missing follows it. */
  show_time?: boolean
  /**
   * A time of day set by hand in the book ("14:35", 24-hour), used in place
   * of the camera's capture time; missing: the camera's time, if any.
   */
  time?: string
  /**
   * "Bleed on purpose" (Edge safety, no migration): under Safe margins this
   * photo runs off the edge as its layout was designed instead of keeping
   * inside the safe line. Only photos whose layout bleeds them (Split photo,
   * Navy photo top, Banded text) take it; Strict ignores it.
   */
  bleed?: boolean
  /**
   * Kept with this item but not printed ("Remove from this page", Keep with
   * this entry; no migration). The panel lists it under "Not on a page" with
   * Put back. `page` and `seg` keep where it was, so Put back returns it
   * there (src/book/removePhoto.ts); a page that went when it was taken off
   * is kept as a place between pages (a .5 number).
   */
  off?: boolean
  /**
   * On a photo page left out of the printed book (050, "Leave out", no
   * migration for the mark): the page is still laid out in its place, so
   * nothing around it moves, but it prints nowhere; the Preview's Left out
   * area shows it with Add back (src/book/leaveOut.ts). Every photo of the
   * page carries it; the page is placed by hand first.
   */
  out?: boolean
  /**
   * "Keep my order" (053, no migration for the mark): a page with "Arrange
   * photos to fit" on prints this photo's page in the stored order. Every
   * photo of the page carries it; one is enough to keep the page's order.
   */
  keep_order?: boolean
  /**
   * "Replace photo" (no migration for the mark): the photo this slot held
   * before it was replaced, with that photo's own crop, caption and times
   * here, so Put back (the Left out area) restores it exactly. One level:
   * replacing again keeps only the photo replaced last. The old photo is in
   * no slot, so a book photo is back in the photo tray (src/book/replacePhoto.ts).
   */
  replaced?: BookReplacedPhoto
  /** Rotate 90 (no migration, src/book/rotate.ts): clockwise quarter turns, 90, 180 or 270; missing 0. */
  rotate?: number
  /** Straighten (no migration): degrees, -15 to +15 in 0.5 steps, clockwise; missing 0. */
  straighten?: number
}

/** The photo a slot held before "Replace photo", with its own per-placement values. */
export interface BookReplacedPhoto {
  photo_id: string
  focal_x?: number
  focal_y?: number
  zoom?: number
  caption?: string
  show_time?: boolean
  time?: string
  rotate?: number
  straighten?: number
}

/** A passage hidden in the book, as offsets into a section's plain text. */
export interface BookHiddenRange {
  section_id: string
  start: number
  end: number
  snippet: string
  source_hash: string
}

/**
 * A book-only copy of one author section (042, book_items.text_copy). The
 * book prints `html` instead of the journal text; the journal is never
 * written. `source_hash` is hashText() of the journal section's plain text
 * the copy was based on; `hidden_before` holds that section's hidden_text
 * ranges as they were when the copy was made, put back unchanged on Revert.
 */
export interface BookTextCopy {
  section_id: string
  html: string
  source_hash: string
  hidden_before: BookHiddenRange[]
  updated_at: string
  updated_by: string | null
}

/**
 * A layout picked by hand for one page after the item's first (043,
 * book_items.page_layouts). `page` is the page's position within segment
 * `seg` (0 until page breaks), `of` the segment's page count when it was
 * picked: a different count pauses it. The first page uses layout_override.
 */
export interface BookPageLayout {
  seg: number
  page: number
  layout: string
  of: number
}

/**
 * A page break in the book's text (044, book_items.page_breaks), in reading
 * order: break i starts segment i + 1. `offset` points into the section's
 * active text (the book-only copy when there is one, else the journal text)
 * at the start of a word; when the text changes it is found again by
 * `snippet`, and is lost (not used, flagged) when it cannot be.
 */
export interface BookPageBreak {
  section_id: string
  offset: number
  snippet: string
  source_hash: string
}

/**
 * Photo sizes for one page (049, book_items.photo_sizes; src/book/sizes.ts),
 * found by the page's photos (in slot order) and layout: a page with other
 * photos or another layout does not use them. Sizes never change which
 * words print on a page: the photo area only grows into space the text
 * leaves empty, and dividers move inside the photo area.
 */
export interface BookPhotoSize {
  photos: string[]
  layout: string
  /** "Fill the page": the photo area takes all the room the text leaves. */
  fill?: boolean
  /** px the photo area grows (clamped to the room the text leaves). */
  grow?: number
  /** Divider positions between rows (or, on Photo grid, between its two small photos), 0 to 1. */
  rows?: number[]
  /** Divider positions in each row, 0 to 1; null for a row left as designed. */
  cols?: (number[] | null)[]
  /** For a layout with more slots than photos: 'blank' prints the slots with no photo empty. Sharing their space is the default and is not stored. */
  empty?: 'share' | 'blank'
}

/**
 * A color picked for one page (056, book_items.page_colors; src/book/pageColor.ts).
 * The part's first page (`page` 0) is found by its place, as layout_override
 * and a part's first-page pick are; a later page with photos by its photos,
 * so the color follows them when the pages re-flow; a later page with no
 * photos by its place. A page with no entry prints in its layout's own color.
 */
export interface BookPageColor {
  seg: number
  page: number
  color: 'white' | 'pale' | 'mid' | 'navy'
  /** A later page's photos when the color was picked ("b:<id>" for book photos). */
  photos?: string[]
  /** Suggested by "Mix up the colors" (it may change it again); missing: picked by hand. */
  mix?: boolean
}

/**
 * A text size picked for one page (060, book_items.page_sizes;
 * src/book/textSize.ts), keyed exactly as page_colors: the part's first page
 * (`page` 0) by its place, a later page with photos by its photos, a later
 * page with no photos by its place. `text` and `caption` are percent of the
 * book's base (book_books.text_size, caption_size); missing: the base.
 * `cont`: "Continue on the next page" chosen while the text is too long at
 * this size (the warning is gone).
 */
export interface BookPageSize {
  seg: number
  page: number
  photos?: string[]
  text?: number
  caption?: number
  cont?: boolean
}

/**
 * A text page left out of the printed book (050, book_items.left_out;
 * src/book/leaveOut.ts): the text from `from` up to `to`, each an anchor
 * like a page break's (found again the same way when the text changes), or
 * null for the start or the end of the item's text. Pagination ends the page
 * before at `from`, lays the range out on pages that do not print, and starts
 * the next page at `to`, so no other page changes. An end that cannot be
 * found again: the range is not used (its text prints) and the item is
 * flagged "Left-out page lost its place".
 */
export interface BookLeftOut {
  from: BookPageBreak | null
  to: BookPageBreak | null
}

/** An optional caption for segment `seg` (1 and up; segment 0 uses caption_override). */
export interface BookSegCaption {
  seg: number
  caption: string
}

export type BookItemKind = 'entry' | 'custom'
/** A custom item is a page (text and/or photos) or a chapter divider. */
export type BookCustomStyle = 'page' | 'chapter'
export type BookCustomAuthor = 'chris' | 'krista' | 'both' | 'none'

/**
 * 051: a group of consecutive days printed together, on its first day's row.
 * `with`: the days after it, as item ids. `overflow` 'continue': the text runs onto
 * more pages by choice (no flag). `photos` and `layout` are for the photo layout to come.
 */
export interface BookCombine {
  with: string[]
  overflow?: 'continue' | null
  /**
   * The photos on the combined page, picked by hand: each the day's item and
   * its photo id (journal id or b:<book photo id>), printed in day order.
   * Missing: automatic (each day's first photo). An empty list: no photos.
   */
  photos?: { item: string; photo: string }[]
  /** 'a' (missing, the default): the photo band on top; 'b': a row per day with its photo on the outer side (3 days at most). */
  layout?: string | null
  /** The days' other photos: missing, on photo pages after the combined page; 'off', left off while the days are combined. */
  rest?: 'off' | null
}

/**
 * 059: a chapter page (a custom chapter item with this set; src/book/chapterPage.ts). Its title is
 * custom_title, its intro custom_body (plain paragraphs). Every key is left out at its default.
 */
export interface BookChapterPage {
  /** The line under the title. Missing or null: the dates of the pages that follow; '' prints none. */
  subtitle?: string | null
  /** 'off': no "What's next" list. Missing: the list prints. */
  list?: 'off' | null
  /** Thumbnails beside the list's dates. Missing: on when the list has 6 rows or fewer. */
  thumbs?: boolean | null
  /** Row labels typed by hand, by the row's day (yyyy-MM-dd); '' prints the date alone. */
  labels?: { date: string; label: string }[]
}

export interface BookItem {
  id: string
  book_id: string
  /** Null for custom items (migration 037). */
  entry_id: string | null
  /** yyyymmdd * 10000 for entries; custom items sit between (migration 037). */
  sort_key: number
  kind: BookItemKind
  custom_style: BookCustomStyle
  custom_date: string | null
  custom_title: string | null
  /** Custom pages only (039): false keeps custom_date for ordering but prints no date. */
  custom_show_date: boolean
  /** 041: picked on Add journal entries; shown whatever the book's range or entry_source. */
  added_by_hand: boolean
  custom_author: BookCustomAuthor
  /** Sanitized HTML, paragraphs with bold and italic only. */
  custom_body: string | null
  included: boolean
  done: boolean
  split_authors: boolean
  hero_photo_id: string | null
  photo_ids: BookPhotoSlot[]
  hidden_text: BookHiddenRange[]
  /** 042: book-only text, one per edited author section; empty for none. */
  text_copy: BookTextCopy[]
  /** 043: layouts picked by hand for pages after the first. */
  page_layouts: BookPageLayout[]
  /** 044: page breaks in the book's text, in reading order. */
  page_breaks: BookPageBreak[]
  /** 044: captions for segments after the first. */
  seg_captions: BookSegCaption[]
  /** 049: photo sizes picked by hand, per page (src/book/sizes.ts). */
  photo_sizes: BookPhotoSize[]
  /** 056: page colors picked by hand or by "Mix up the colors" (src/book/pageColor.ts). */
  page_colors: BookPageColor[]
  /** 060: text sizes picked per page (src/book/textSize.ts); missing before 060. */
  page_sizes?: BookPageSize[]
  /** 050: text pages left out of the printed book (photo pages: `out` on their slots). */
  left_out: BookLeftOut[]
  /**
   * 051: this day and the days after it printed on one page (src/book/combine.ts).
   * Stored on the group's first day only; null when it leads no group.
   */
  combine: BookCombine | null
  /** 059: set on a custom chapter item that is a chapter page (title, subtitle, intro, What's next); null otherwise. */
  chapter_page?: BookChapterPage | null
  /**
   * 045: book-only heading for a journal entry (src/book/heading.ts). null:
   * the journal's (no title); text: printed as the title.
   */
  heading_title: string | null
  /** 045: null: the journal's date; text: printed in place of the date. */
  heading_date: string | null
  /** 045: "Hide date": no date line. */
  heading_hide_date: boolean
  /** 045: hash of the journal's heading (its entry date) when an override was made. */
  heading_source_hash: string | null
  layout_override: string | null
  caption_override: string | null
  pin_side: 'left' | 'right' | null
  updated_by: string | null
  updated_at: string
}
