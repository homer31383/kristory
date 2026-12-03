import { supabase } from '../lib/supabase'
import { getStorageUrl } from '../lib/helpers'
import { readTakenAt } from '../lib/exifTime'
import { sha256Hex, uploadBookPhoto } from '../hooks/useBooks'
import { saveFaces } from '../hooks/useBookFaces'
import type { Book, BookPhotoRow } from '../types'
import { bookPhotoKey } from './model'
import { fillBookPhoto } from './importData'
import { displayDims, sameFiles, type BookPhotoFacts, type FileFacts, type FillField } from './importPlan'

/**
 * "Upload from computer" in Replace photo: one file into the book through
 * the import's own path. Its SHA-256 is compared with this book's photos
 * (sameFiles(), as Import does): an exact copy is not uploaded again, the
 * stored photo is used and its empty details filled in (fillBookPhoto(),
 * only fields still null). A new file is stored like any imported photo
 * (uploadBookPhoto(): 1600 px display copy, 3000 px print copy when larger,
 * 400 px thumbnail, EXIF capture time as wall time, content hash), under
 * the household-only storage rules. With "Center crops on faces" on, the
 * on-device detector runs on it right away (best effort). Writes only
 * book_photos, its files and book_photo_faces; never the journal.
 */

export interface AddedPhoto {
  row: BookPhotoRow
  /** The same file was already in this book: nothing uploaded. */
  existing: boolean
  /** Details filled in on the stored copy. */
  filled: FillField[]
  /** Faces: checked now, skipped (setting off), or the check failed. */
  faces: 'found' | 'none' | 'off' | 'failed'
}

/** The display size the file will have, or nulls when the browser cannot read it. */
async function dimsOf(file: File): Promise<{ dw: number | null; dh: number | null }> {
  try {
    const bmp = await createImageBitmap(file)
    const d = displayDims(bmp.width, bmp.height)
    bmp.close()
    return { dw: d.w, dh: d.h }
  } catch {
    return { dw: null, dh: null }
  }
}

async function bookRows(bookId: string): Promise<BookPhotoFacts[]> {
  const { data, error } = await supabase
    .from('book_photos')
    .select('id, book_id, content_hash, original_name, original_size, taken_at, width, height')
    .eq('book_id', bookId)
  if (error) throw error
  return (data ?? []) as BookPhotoFacts[]
}

export async function addPhotoFile(book: Book, file: File, userId: string | null): Promise<AddedPhoto> {
  if (!file.type.startsWith('image/')) throw new Error('That file is not a photo.')
  const [hash, takenAt, dims] = await Promise.all([sha256Hex(file).catch(() => null), readTakenAt(file), dimsOf(file)])
  const facts: FileFacts = { key: 'f', hash, name: file.name, size: file.size, takenAt, ...dims }
  const rows = hash ? await bookRows(book.id) : []
  const same = sameFiles([facts], rows, book.id).get('f')
  let row: BookPhotoRow
  let existing = false
  const filled: FillField[] = []
  if (same?.kind === 'copy') {
    existing = true
    const stored = rows.filter((r) => r.content_hash === hash)
    for (const f of same.fills) await fillBookPhoto(book.id, f.id, f.patch, filled)
    const { data, error } = await supabase.from('book_photos').select('*').eq('id', stored[0].id).single()
    if (error) throw error
    row = data as BookPhotoRow
  } else {
    row = await uploadBookPhoto(book.id, file, { taken_at: takenAt, content_hash: hash }, userId)
  }
  let faces: AddedPhoto['faces'] = 'off'
  if (book.face_crops) {
    try {
      const detect = await import('./faceDetect')
      const found = await detect.findFaces(getStorageUrl(row.path))
      await saveFaces(bookPhotoKey(row.id), found, detect.DETECTOR, userId)
      faces = found.length ? 'found' : 'none'
    } catch {
      faces = 'failed'
    }
  }
  return { row, existing, filled, faces }
}

/** The upload's outcome in a few words, for the summary line. */
export function addedLine(a: AddedPhoto): string {
  const base = a.existing
    ? a.filled.includes('taken_at')
      ? 'That photo was already in this book: used it and added its camera time.'
      : a.filled.length
        ? 'That photo was already in this book: used it and filled in its details.'
        : 'That photo was already in this book: used it.'
    : 'Uploaded.'
  const faces = a.faces === 'found' ? ' Faces found; the crop centers on them.' : a.faces === 'failed' ? ' The face check did not run; Find faces in book settings can do it later.' : ''
  return base + faces
}
