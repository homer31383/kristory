/**
 * A synthetic book for the tests: entries with text and photos of mixed
 * shapes, custom photo pages, combined days (with text and photo-only), an
 * arranged template page, sizes and colors. Pure data, no network: built
 * with the app's own buildItemView() and paginate(). `root` lets the render
 * comparison import the same fixture against another checkout (HEAD).
 */
import type { Book, BookItem, BookPhotoSlot, EntryPhoto } from '../src/types'
import type { BookEntry, BookPhoto, ItemView } from '../src/book/model'

export const AUTHOR = { chris: '9df51388-65e8-44bf-bfad-65729744190b', krista: 'cab9d09c-0083-4ce1-aaf5-9a045d8a4315' }

export function makeBook(over: Partial<Book> = {}): Book {
  return {
    id: 'book-1', title: 'Test book', date_from: '2026-07-01', date_to: '2026-07-31', trip_id: null, include_authors: 'both',
    trim_size: '7x7', bleed_in: 0.125, page_limit: 140, cover_choice: null, created_by: null, created_at: '', updated_at: '',
    cover_title: 'The Kristory', subtitle: '', byline: 'Chris & Krista', dedication: null, cover_date_line: null, theme: 'navy',
    entry_source: 'journal', author_marks: 'colors', show_photo_times: false, edge_safety: 'safe', auto_templates: true, face_crops: false,
    arrange_photos: true, page_multiple: 2, page_min: null, price_per_page: null, cover_price: null,
    ...over,
  } as Book
}

export function makeItem(id: string, over: Partial<BookItem> = {}): BookItem {
  return {
    id, book_id: 'book-1', entry_id: null, kind: 'entry', sort_key: 0, included: true, done: false, split_authors: false, hero_photo_id: null,
    photo_ids: [], hidden_text: [], text_copy: [], page_layouts: [], page_breaks: [], seg_captions: [], photo_sizes: [], page_colors: [], left_out: [],
    combine: null, heading_title: null, heading_date: null, heading_hide_date: false, heading_source_hash: null, layout_override: null,
    caption_override: null, pin_side: null, updated_by: null, updated_at: '', custom_style: 'page', custom_date: null, custom_title: null,
    custom_show_date: true, added_by_hand: false, custom_author: 'none', custom_body: null,
    ...over,
  } as BookItem
}

const P = { w: 1200, h: 1600 }
const L = { w: 1600, h: 1200 }

function photo(id: string, entryId: string, day: string, k: number, s: { w: number; h: number }): EntryPhoto & { entry_date: string } {
  return { id, entry_id: entryId, user_id: AUTHOR.chris, storage_path: `${day}/${id}.jpg`, display_order: k, created_at: '', width: s.w, height: s.h, thumb_path: null, taken_at: `${day}T1${k}:00:00`, entry_date: day }
}

const words = (n: number, seed: string) => `<p>${Array.from({ length: n }, (_, i) => `${seed}${i % 7 === 6 ? '.' : ''}`).join(' ')}</p>`

export interface Fixture {
  book: Book
  items: BookItem[]
  entries: BookEntry[]
  photoById: Map<string, BookPhoto>
}

/** Shapes per day: P portrait, L landscape. Words per day. */
const DAYS: { day: string; shapes: string; words: number }[] = [
  { day: '2026-07-01', shapes: 'L', words: 120 },
  { day: '2026-07-02', shapes: 'PL', words: 60 },
  { day: '2026-07-03', shapes: 'LLP', words: 300 },
  { day: '2026-07-04', shapes: 'PPLL', words: 0 },
  { day: '2026-07-05', shapes: 'LPLPL', words: 0 },
  { day: '2026-07-06', shapes: 'PPPPPP', words: 40 },
  { day: '2026-07-07', shapes: 'LL', words: 30 },
  { day: '2026-07-08', shapes: 'P', words: 25 },
  { day: '2026-07-09', shapes: 'LP', words: 0 },
  { day: '2026-07-10', shapes: 'PL', words: 0 },
  { day: '2026-07-11', shapes: '', words: 200 },
  { day: '2026-07-12', shapes: 'LPPL', words: 500 },
]

export function makeFixture(over: Partial<Book> = {}): Fixture {
  const book = makeBook(over)
  const entries: BookEntry[] = []
  const items: BookItem[] = []
  const photoById = new Map<string, BookPhoto>()
  DAYS.forEach((d, n) => {
    const eid = `e${n + 1}`
    const photos = [...d.shapes].map((c, k) => photo(`p${n + 1}-${k + 1}`, eid, d.day, k, c === 'P' ? P : L))
    for (const p of photos) photoById.set(p.id, p)
    entries.push({
      id: eid,
      entry_date: d.day,
      sections: d.words
        ? [
            { id: `s${n + 1}c`, user_id: AUTHOR.chris, content: words(Math.ceil(d.words / 2), 'lake'), updated_at: '', user: { id: AUTHOR.chris, name: 'Chris' } },
            { id: `s${n + 1}k`, user_id: AUTHOR.krista, content: words(Math.floor(d.words / 2), 'tree'), updated_at: '', user: { id: AUTHOR.krista, name: 'Krista' } },
          ]
        : [],
      photos,
      tagged_items: [],
      trip_entries: [],
    })
    const slots: BookPhotoSlot[] = photos.map((p) => ({ photo_id: p.id }))
    items.push(makeItem(`i${n + 1}`, { entry_id: eid, sort_key: Number(d.day.replace(/-/g, '')) * 10000, photo_ids: slots, hero_photo_id: slots[0]?.photo_id ?? null }))
  })
  // Combined days: Jul 7 and 8 (with text); Jul 9 and 10 (photo-only).
  items[6] = { ...items[6], combine: { with: [items[7].id] } }
  items[8] = { ...items[8], combine: { with: [items[9].id] } }
  // A crop, caption and bleed mark to carry; a page color; a size record on Jul 3's first page.
  items[2] = {
    ...items[2],
    photo_ids: [{ photo_id: 'p3-1', focal_x: 0.3, zoom: 0.5, caption: 'Dock' }, { photo_id: 'p3-2', time: '14:35', show_time: true }, { photo_id: 'p3-3' }],
  }
  items[5] = { ...items[5], page_colors: [{ seg: 0, page: 0, color: 'pale' }] }
  // A custom photo page (book photo) in the tray's place.
  const bp = { id: 'bp1', book_id: 'book-1', path: 'book/book-1/bp1.jpg', print_path: null, width: 1600, height: 1200, print_width: null, print_height: null, taken_at: '2026-07-12T10:00:00', original_name: 'a.jpg', original_size: 1, content_hash: 'h1', created_by: null, created_at: '', thumb_path: null }
  photoById.set('b:bp1', { id: 'b:bp1', entry_id: '', user_id: '', storage_path: bp.path, thumb_path: null, display_order: 0, created_at: '', width: 1600, height: 1200, taken_at: bp.taken_at, entry_date: '2026-07-12', book_photo: bp as never })
  items.push(makeItem('c1', { kind: 'custom', sort_key: 202607125000, custom_date: '2026-07-12', photo_ids: [{ photo_id: 'b:bp1', page: 0, full: true }] }))
  return { book, items, entries, photoById }
}

/** The fixture's views, as useBookPagination builds them. */
export async function viewsOf(f: Fixture, model: typeof import('../src/book/model')): Promise<ItemView[]> {
  const byId = new Map(f.entries.map((e) => [e.id, e]))
  return f.items.map((it) => {
    const entry = it.kind === 'custom' ? model.customEntry(it) : byId.get(it.entry_id!)!
    return model.buildItemView(it, entry, f.book, f.photoById, new Map())
  })
}
