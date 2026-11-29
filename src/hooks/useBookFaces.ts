import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { BOOK_PHOTO_PREFIX, bookPhotoKey, isBookPhotoId } from '../book/model'
import type { FoundFace } from '../book/faceCrop'

/**
 * Faces found in photos (book_photo_faces, 052): one row per journal photo
 * or book photo, written once by Find faces in book settings. Book layer
 * only; the journal is never written. Shared by every book (a journal photo
 * in two books is checked once).
 */

const PAGE = 1000

interface FaceRow {
  entry_photo_id: string | null
  book_photo_id: string | null
  faces: FoundFace[] | null
}

/** Every row, as photo key (a journal photo's id, or b:<book photo id>) to the faces found. */
export async function fetchFaces(): Promise<Map<string, FoundFace[]>> {
  const out = new Map<string, FoundFace[]>()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('book_photo_faces')
      .select('entry_photo_id, book_photo_id, faces')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as FaceRow[]
    for (const r of rows) {
      const key = r.book_photo_id ? bookPhotoKey(r.book_photo_id) : r.entry_photo_id
      if (key) out.set(key, Array.isArray(r.faces) ? r.faces : [])
    }
    if (rows.length < PAGE) return out
  }
}

/**
 * The faces of every checked photo. `enabled`: only while a book's "Center
 * crops on faces" is on, or the settings card is open. Before 052 the table
 * is missing and this fails quietly (no faces, crops as before).
 */
export function useBookFaces(enabled: boolean) {
  return useQuery({ queryKey: ['book-photo-faces'], queryFn: fetchFaces, enabled, retry: false, staleTime: 60_000 })
}

const round4 = (v: number) => Math.round(v * 10000) / 10000

/** Records what the detector found in one photo (an empty list: none). A row someone saved first is kept. */
export async function saveFaces(key: string, faces: FoundFace[], detector: string, userId: string | null): Promise<void> {
  const photo = isBookPhotoId(key) ? { book_photo_id: key.slice(BOOK_PHOTO_PREFIX.length) } : { entry_photo_id: key }
  const row = {
    ...photo,
    faces: faces.map((f) => ({ x: round4(f.x), y: round4(f.y), w: round4(f.w), h: round4(f.h), score: round4(f.score) })),
    detector,
    created_by: userId,
  }
  const { error } = await supabase
    .from('book_photo_faces')
    .upsert(row, { onConflict: isBookPhotoId(key) ? 'book_photo_id' : 'entry_photo_id', ignoreDuplicates: true })
  if (error) throw error
}
