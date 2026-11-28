import type { supabase } from '../lib/supabase'
import type { BookItem, BookPhotoSlot } from '../types'

/** What a book item save may change (useUpdateBookItems). */
export type BookItemPatch = Partial<
  Pick<
    BookItem,
    | 'included'
    | 'done'
    | 'split_authors'
    | 'hero_photo_id'
    | 'photo_ids'
    | 'hidden_text'
    | 'text_copy'
    | 'page_layouts'
    | 'page_breaks'
    | 'seg_captions'
    | 'heading_title'
    | 'heading_date'
    | 'heading_hide_date'
    | 'heading_source_hash'
    | 'layout_override'
    | 'caption_override'
    | 'pin_side'
    | 'sort_key'
    | 'custom_date'
    | 'custom_title'
    | 'custom_show_date'
    | 'custom_author'
    | 'custom_body'
  >
>

/**
 * Writes one patch to book items, 200 ids per request. The only table it
 * touches is book_items: editor saves (text copies included) go through here
 * and never reach a journal table.
 */
export async function writeItemPatch(
  client: Pick<typeof supabase, 'from'>,
  ids: string[],
  patch: BookItemPatch,
  userId: string | null,
  now: string,
): Promise<void> {
  const stamped = { ...patch, updated_by: userId, updated_at: now }
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await client.from('book_items').update(stamped).in('id', ids.slice(i, i + 200))
    if (error) throw error
  }
}

/**
 * One item of a duplicated book (Duplicate book): every column carries over,
 * the book-only text copies (text_copy), per-page layouts (page_layouts),
 * page breaks (page_breaks), segment captions (seg_captions) and heading
 * overrides (heading_title, heading_date, heading_hide_date,
 * heading_source_hash) included, with book photo ids
 * remapped, done reset and a new id from the database.
 */
export function duplicateItemRow(
  item: BookItem,
  bookId: string,
  remapSlots: (slots: BookPhotoSlot[]) => BookPhotoSlot[],
  userId: string | null,
  now: string,
) {
  const { id: _i, book_id: _bk, updated_at: _ua, updated_by: _ub, done: _d, ...rest } = item
  return {
    ...rest,
    photo_ids: remapSlots(rest.photo_ids),
    text_copy: rest.text_copy ?? [],
    page_layouts: rest.page_layouts ?? [],
    page_breaks: rest.page_breaks ?? [],
    seg_captions: rest.seg_captions ?? [],
    heading_title: rest.heading_title ?? null,
    heading_date: rest.heading_date ?? null,
    heading_hide_date: rest.heading_hide_date ?? false,
    heading_source_hash: rest.heading_source_hash ?? null,
    book_id: bookId,
    done: false,
    updated_by: userId,
    updated_at: now,
  }
}
