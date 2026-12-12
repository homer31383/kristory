import type { supabase } from '../lib/supabase'
import type { BookItem, BookPhotoSlot } from '../types'
import { remapSizes as remapTextSizes } from './textSize'
import type { Step } from './editor/baseline'
import { remapSizes } from './sizes'
import { renameLeftOutSection } from './leaveOut'
import { customSectionId } from './model'
import { remapCombine } from './combine'
import { remapColors } from './pageColor'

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
    | 'photo_sizes'
    | 'page_colors'
    | 'left_out'
    | 'combine'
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
    | 'chapter_page'
    | 'page_sizes'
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
 * page breaks (page_breaks), segment captions (seg_captions), heading
 * overrides (heading_title, heading_date, heading_hide_date,
 * heading_source_hash), photo sizes (photo_sizes), page colors
 * (page_colors, 056) and left-out pages (left_out, 050) included, with book
 * photo ids remapped (in photo_sizes and page_colors too), done reset and
 * the new id `newId`. A custom page's text is the
 * section `custom:<item id>`, so its hidden text, page breaks and left-out
 * ranges are moved to `custom:<new id>` (before 050 the copy kept the old id
 * there, and they were lost). Combined days (051, `combine`) list the copied
 * days through `itemIdOf` (the copies' ids), with book photo ids remapped.
 */
export function duplicateItemRow(
  item: BookItem,
  bookId: string,
  remapSlots: (slots: BookPhotoSlot[]) => BookPhotoSlot[],
  userId: string | null,
  now: string,
  /** The copy's id, chosen by the caller: a custom page's text is keyed by it (custom:<id>). Without it the row gets no id. */
  newId?: string,
  /** Another item's copy id, for the days a combined group lists (051); missing: kept as is. */
  itemIdOf: (id: string) => string = (id) => id,
) {
  const { id: _i, book_id: _bk, updated_at: _ua, updated_by: _ub, done: _d, ...rest } = item
  const remapId = (id: string) => remapSlots([{ photo_id: id }])[0]?.photo_id ?? id
  const from = customSectionId(item.id)
  const to = newId ? customSectionId(newId) : from
  const custom = item.kind === 'custom'
  const section = <T extends { section_id: string }>(x: T): T => (custom && x.section_id === from ? { ...x, section_id: to } : x)
  return {
    ...rest,
    ...(newId ? { id: newId } : {}),
    // Replace photo: the photo a slot held before is a book photo id too.
    photo_ids: remapSlots(rest.photo_ids).map((s) => (s.replaced ? { ...s, replaced: { ...s.replaced, photo_id: remapId(s.replaced.photo_id) } } : s)),
    hidden_text: (rest.hidden_text ?? []).map(section),
    text_copy: rest.text_copy ?? [],
    page_layouts: rest.page_layouts ?? [],
    page_breaks: (rest.page_breaks ?? []).map(section),
    seg_captions: rest.seg_captions ?? [],
    photo_sizes: remapSizes(rest.photo_sizes, remapId),
    page_colors: remapColors(rest.page_colors, remapId),
    // 060: only when the row has the column (before 060 it does not).
    ...('page_sizes' in rest ? { page_sizes: remapTextSizes(rest.page_sizes, remapId) } : {}),
    left_out: custom ? renameLeftOutSection(rest.left_out, from, to) : rest.left_out ?? [],
    combine: remapCombine(rest.combine, itemIdOf, remapId),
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

/** Book items by id, as saved now (Revert page edits reads them fresh before it writes; a read only). */
export async function fetchItemsByIds(client: Pick<typeof supabase, 'from'>, ids: string[]): Promise<BookItem[]> {
  const want = new Set(ids)
  const out: BookItem[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await client.from('book_items').select('*').in('id', ids.slice(i, i + 200))
    if (error) throw error
    out.push(...((data ?? []) as BookItem[]).filter((r) => want.has(r.id)))
  }
  return out
}

/**
 * Writes the steps of Revert page edits (or of its Undo) one at a time, in
 * order, to book_items only: an update through writeItemPatch, a photo page
 * made again with its old id and row, or (Undo) that page deleted again
 * (custom pages only). Stops at the first failure; `done` says how many
 * steps were written, so Undo covers exactly those.
 */
export async function writeSteps(
  client: Pick<typeof supabase, 'from'>,
  steps: Step[],
  userId: string | null,
  now: string,
): Promise<{ done: number; error: unknown }> {
  let done = 0
  try {
    for (const s of steps) {
      if (s.kind === 'update') await writeItemPatch(client, [s.id], s.patch, userId, now)
      else if (s.kind === 'create') {
        const { error } = await client.from('book_items').insert({ ...s.row, updated_by: userId, updated_at: now })
        if (error) throw error
      } else {
        const { error } = await client.from('book_items').delete().eq('id', s.id).eq('kind', 'custom')
        if (error) throw error
      }
      done++
    }
    return { done, error: null }
  } catch (error) {
    return { done, error }
  }
}
