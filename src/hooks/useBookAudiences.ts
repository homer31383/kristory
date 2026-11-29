import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useUser } from './useUser'
import type { BookAudience, BookItemAudience, BookPhotoAudience } from '../types'

/**
 * Audiences, photo tags and page restrictions of one book (053, Stage 3).
 * Book layer only: the journal is never written. No realtime: the other
 * person's changes arrive when the screen is focused again (last save wins).
 */

const PAGE = 1000
const CHUNK = 200

type Table = 'book_audiences' | 'book_photo_audiences' | 'book_item_audiences'

/** Every row of the table for the book, past PostgREST's row cap. */
async function fetchForBook<T extends { book_id: string }>(table: Table, bookId: string): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select('*').eq('book_id', bookId).order('id').range(from, from + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as T[]
    out.push(...rows.filter((r) => r.book_id === bookId))
    if (rows.length < PAGE) return out
  }
}

export const audiencesKey = (bookId: string) => ['book-audiences', bookId] as const
export const photoTagsKey = (bookId: string) => ['book-photo-audiences', bookId] as const
export const itemAudiencesKey = (bookId: string) => ['book-item-audiences', bookId] as const

export const fetchAudiences = (bookId: string) => fetchForBook<BookAudience>('book_audiences', bookId)
export const fetchPhotoTags = (bookId: string) => fetchForBook<BookPhotoAudience>('book_photo_audiences', bookId)
export const fetchItemAudiences = (bookId: string) => fetchForBook<BookItemAudience>('book_item_audiences', bookId)

/** The book's audiences, photo tags and page restrictions. Before 053 the tables are missing: `error` says so and the lists are empty. */
export function useBookAudiences(bookId: string | undefined) {
  const opts = { enabled: !!bookId, retry: false, staleTime: 0 } as const
  const a = useQuery({ queryKey: audiencesKey(bookId ?? ''), queryFn: () => fetchAudiences(bookId!), ...opts })
  const p = useQuery({ queryKey: photoTagsKey(bookId ?? ''), queryFn: () => fetchPhotoTags(bookId!), ...opts })
  const i = useQuery({ queryKey: itemAudiencesKey(bookId ?? ''), queryFn: () => fetchItemAudiences(bookId!), ...opts })
  return {
    audiences: a.data ?? [],
    photoTags: p.data ?? [],
    itemAudiences: i.data ?? [],
    loading: a.isLoading || p.isLoading || i.isLoading,
    error: (a.error ?? p.error ?? i.error) as { message?: string } | null,
  }
}

function chunks<T>(arr: T[], size = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

/** Tag rows added; one the other person added first is kept (ON CONFLICT DO NOTHING), so an Undo never takes theirs away. */
export async function insertPhotoTags(rows: BookPhotoAudience[]): Promise<void> {
  const journal = rows.filter((r) => r.entry_photo_id)
  const book = rows.filter((r) => r.book_photo_id)
  for (const part of chunks(journal)) {
    const { error } = await supabase.from('book_photo_audiences').upsert(part, { onConflict: 'audience_id,entry_photo_id', ignoreDuplicates: true })
    if (error) throw error
  }
  for (const part of chunks(book)) {
    const { error } = await supabase.from('book_photo_audiences').upsert(part, { onConflict: 'audience_id,book_photo_id', ignoreDuplicates: true })
    if (error) throw error
  }
}

async function deleteByIds(table: Table, ids: string[]): Promise<void> {
  for (const part of chunks(ids)) {
    const { error } = await supabase.from(table).delete().in('id', part)
    if (error) throw error
  }
}

export const deletePhotoTags = (ids: string[]) => deleteByIds('book_photo_audiences', ids)
export const deleteItemAudiences = (ids: string[]) => deleteByIds('book_item_audiences', ids)

export async function insertItemAudiences(rows: BookItemAudience[]): Promise<void> {
  for (const part of chunks(rows)) {
    const { error } = await supabase.from('book_item_audiences').upsert(part, { onConflict: 'audience_id,item_id', ignoreDuplicates: true })
    if (error) throw error
  }
}

/** An audience and every tag and restriction it had, as read just before it was deleted (for Undo). */
export interface AudienceSnapshot {
  audience: BookAudience
  photos: BookPhotoAudience[]
  items: BookItemAudience[]
}

/** The writes behind the Audiences and Tag photos views. Each updates the cached lists at once, then reads them again. */
export function useAudienceWrites(bookId: string) {
  const qc = useQueryClient()
  const { user } = useUser()
  const userId = user?.id ?? null

  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: audiencesKey(bookId) })
    void qc.invalidateQueries({ queryKey: photoTagsKey(bookId) })
    void qc.invalidateQueries({ queryKey: itemAudiencesKey(bookId) })
  }, [qc, bookId])
  const patchCache = useCallback(<T,>(key: readonly unknown[], fn: (rows: T[]) => T[]) => qc.setQueryData<T[]>(key, (rows) => fn(rows ?? [])), [qc])

  const createAudience = useCallback(
    async (row: Pick<BookAudience, 'name' | 'color' | 'sort_order'> & { id?: string }) => {
      const full = { id: row.id ?? crypto.randomUUID(), book_id: bookId, name: row.name, color: row.color, sort_order: row.sort_order, created_by: userId }
      const { error } = await supabase.from('book_audiences').insert(full)
      if (error) throw error
      patchCache<BookAudience>(audiencesKey(bookId), (rows) => [...rows.filter((r) => r.id !== full.id), { ...full, created_at: new Date().toISOString() }])
      refresh()
      return full.id
    },
    [bookId, userId, patchCache, refresh],
  )

  const updateAudiences = useCallback(
    async (patches: { id: string; name?: string; color?: string; sort_order?: number }[]) => {
      for (const { id, ...patch } of patches) {
        const { error } = await supabase.from('book_audiences').update(patch).eq('id', id)
        if (error) throw error
      }
      patchCache<BookAudience>(audiencesKey(bookId), (rows) => rows.map((r) => ({ ...r, ...(patches.find((p) => p.id === r.id) ?? {}) })))
      refresh()
    },
    [bookId, patchCache, refresh],
  )

  /** Deletes an audience (its tags and restrictions go with it, by cascade) and returns what it had, read fresh, for Undo. */
  const deleteAudience = useCallback(
    async (audience: BookAudience): Promise<AudienceSnapshot> => {
      const [photos, items] = await Promise.all([fetchPhotoTags(bookId), fetchItemAudiences(bookId)])
      const snap = { audience, photos: photos.filter((r) => r.audience_id === audience.id), items: items.filter((r) => r.audience_id === audience.id) }
      const { error } = await supabase.from('book_audiences').delete().eq('id', audience.id)
      if (error) throw error
      patchCache<BookAudience>(audiencesKey(bookId), (rows) => rows.filter((r) => r.id !== audience.id))
      patchCache<BookPhotoAudience>(photoTagsKey(bookId), (rows) => rows.filter((r) => r.audience_id !== audience.id))
      patchCache<BookItemAudience>(itemAudiencesKey(bookId), (rows) => rows.filter((r) => r.audience_id !== audience.id))
      refresh()
      return snap
    },
    [bookId, patchCache, refresh],
  )

  /** Undo of a delete: the audience again with its id and created_at, then its tags and restrictions (any whose photo or page has gone meanwhile are skipped). */
  const restoreAudience = useCallback(
    async (snap: AudienceSnapshot) => {
      const { error } = await supabase.from('book_audiences').insert(snap.audience)
      if (error) throw error
      try {
        await insertPhotoTags(snap.photos)
        await insertItemAudiences(snap.items)
      } catch {
        // A photo or page deleted since: put back one at a time, skipping those.
        for (const r of snap.photos) await insertPhotoTags([r]).catch(() => {})
        for (const r of snap.items) await insertItemAudiences([r]).catch(() => {})
      }
      refresh()
    },
    [refresh],
  )

  const addTags = useCallback(
    async (rows: BookPhotoAudience[]) => {
      await insertPhotoTags(rows)
      patchCache<BookPhotoAudience>(photoTagsKey(bookId), (old) => [...old.filter((r) => !rows.some((x) => x.id === r.id)), ...rows])
      refresh()
    },
    [bookId, patchCache, refresh],
  )

  const removeTags = useCallback(
    async (rows: BookPhotoAudience[]) => {
      await deletePhotoTags(rows.map((r) => r.id))
      const ids = new Set(rows.map((r) => r.id))
      patchCache<BookPhotoAudience>(photoTagsKey(bookId), (old) => old.filter((r) => !ids.has(r.id)))
      refresh()
    },
    [bookId, patchCache, refresh],
  )

  const changeItemAudiences = useCallback(
    async (add: BookItemAudience[], remove: BookItemAudience[]) => {
      if (remove.length) await deleteItemAudiences(remove.map((r) => r.id))
      if (add.length) await insertItemAudiences(add)
      const gone = new Set(remove.map((r) => r.id))
      patchCache<BookItemAudience>(itemAudiencesKey(bookId), (old) => [...old.filter((r) => !gone.has(r.id) && !add.some((x) => x.id === r.id)), ...add])
      refresh()
    },
    [bookId, patchCache, refresh],
  )

  return { userId, createAudience, updateAudiences, deleteAudience, restoreAudience, addTags, removeTags, changeItemAudiences }
}
