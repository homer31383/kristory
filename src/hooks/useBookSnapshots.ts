import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useUser } from './useUser'
import type { BookSnapshot } from '../types'

/**
 * Snapshots of a book's whole book layer (055): the book's settings and
 * wording, its items, audiences, photo tags, page restrictions and custom
 * page texts. Taking and restoring run on the database (book_snapshot_take,
 * book_snapshot_restore), each as one transaction. The journal, book_photos
 * and photo files are never written.
 */

export const snapshotsKey = (bookId: string) => ['book-snapshots', bookId] as const
const LIST = 'id, book_id, name, kind, summary, created_by, created_at'

export async function fetchSnapshots(bookId: string): Promise<BookSnapshot[]> {
  const { data, error } = await supabase.from('book_snapshots').select(LIST).eq('book_id', bookId).order('created_at', { ascending: false })
  if (error) throw error
  return ((data ?? []) as BookSnapshot[]).filter((s) => s.book_id === bookId)
}

export function useBookSnapshots(bookId: string | undefined) {
  const q = useQuery({ queryKey: snapshotsKey(bookId ?? ''), queryFn: () => fetchSnapshots(bookId!), enabled: !!bookId, staleTime: 0, retry: false })
  return { snapshots: q.data ?? [], loading: q.isLoading, error: q.error as { message?: string } | null }
}

/** Every query that reads the book layer of this book, so a restore shows at once. */
export function invalidateBookLayer(qc: ReturnType<typeof useQueryClient>, bookId: string) {
  for (const key of [
    ['book', bookId],
    ['books'],
    ['book-items', bookId],
    ['book-entries', bookId],
    ['book-audiences', bookId],
    ['book-photo-audiences', bookId],
    ['book-item-audiences', bookId],
    ['book-item-audience-text', bookId],
    snapshotsKey(bookId),
  ])
    void qc.invalidateQueries({ queryKey: key })
}

export function useSnapshotWrites(bookId: string) {
  const qc = useQueryClient()
  const { user } = useUser()
  const userId = user?.id ?? null

  /** Takes a snapshot of the book as it is now; returns its id. 'auto' ones beyond the last 10 are deleted. */
  const take = useCallback(
    async (name: string, kind: 'manual' | 'auto' = 'manual'): Promise<string> => {
      const { data, error } = await supabase.rpc('book_snapshot_take', { p_book: bookId, p_name: name.trim().slice(0, 120), p_kind: kind, p_user: userId, p_keep: null })
      if (error) throw error
      void qc.invalidateQueries({ queryKey: snapshotsKey(bookId) })
      return data as string
    },
    [bookId, userId, qc],
  )

  /** Puts the book layer back as the snapshot has it; returns the id of the snapshot taken first (restoring it undoes this). */
  const restore = useCallback(
    async (snapshotId: string): Promise<string> => {
      const { data, error } = await supabase.rpc('book_snapshot_restore', { p_snapshot: snapshotId, p_user: userId })
      if (error) throw error
      invalidateBookLayer(qc, bookId)
      return data as string
    },
    [bookId, userId, qc],
  )

  const remove = useCallback(
    async (snapshotId: string) => {
      qc.setQueryData<BookSnapshot[]>(snapshotsKey(bookId), (old) => old?.filter((s) => s.id !== snapshotId))
      const { error } = await supabase.from('book_snapshots').delete().eq('id', snapshotId).eq('book_id', bookId)
      void qc.invalidateQueries({ queryKey: snapshotsKey(bookId) })
      if (error) throw error
    },
    [bookId, qc],
  )

  return { take, restore, remove, userId }
}

const FIRST_KEY = 'kristory-book-snapshot-first'

/** "Take a snapshot first" before a bulk change: on unless unticked, remembered for the session. */
export function useSnapshotFirst(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => sessionStorage.getItem(FIRST_KEY) !== '0')
  const set = useCallback((v: boolean) => {
    setOn(v)
    sessionStorage.setItem(FIRST_KEY, v ? '1' : '0')
  }, [])
  return [on, set]
}

// ── Who has the editing panel open (055) ─────────────────────────────────────

const BEAT_MS = 30_000

/**
 * While the Preview's panel is open, says so every 30 seconds (and when the
 * item or view changes); when it closes or the page goes, the row is
 * deleted. Before 055 the calls fail and nothing happens.
 */
export function usePanelPresence(bookId: string | undefined, open: boolean, itemId: string | null, view: string | null) {
  const { user } = useUser()
  const userId = user?.id ?? null
  const latest = useRef({ itemId, view })
  useEffect(() => {
    latest.current = { itemId, view }
  })

  const beat = useCallback(() => {
    if (!bookId || !userId) return
    const { itemId: item, view: v } = latest.current
    void supabase.rpc('book_panel_seen', { p_book: bookId, p_user: userId, p_item: item, p_view: v }).then(
      () => undefined,
      () => undefined,
    )
  }, [bookId, userId])

  useEffect(() => {
    if (!open || !bookId || !userId) return
    beat()
    const t = window.setInterval(beat, BEAT_MS)
    const gone = () => {
      void supabase.from('book_panel_presence').delete().eq('book_id', bookId).eq('user_id', userId).then(
        () => undefined,
        () => undefined,
      )
    }
    window.addEventListener('pagehide', gone)
    return () => {
      window.clearInterval(t)
      window.removeEventListener('pagehide', gone)
      gone()
    }
  }, [open, bookId, userId, beat])

  // A new item or view says so at once (after the ref above has it).
  useEffect(() => {
    if (open) beat()
  }, [open, itemId, view, beat])
}

export interface PanelOther {
  user_id: string
  item_id: string | null
  view: string | null
  seconds_ago: number
}

/** The others with the panel open on this book now (seen in the last 90 seconds). Throws before 055. */
export async function fetchPanelOthers(bookId: string, userId: string | null): Promise<PanelOther[]> {
  const { data, error } = await supabase.rpc('book_panel_others', { p_book: bookId, p_user: userId })
  if (error) throw error
  return (data ?? []) as PanelOther[]
}
