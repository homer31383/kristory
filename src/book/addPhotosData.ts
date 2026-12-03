import { supabase } from '../lib/supabase'
import { readTakenAt } from '../lib/exifTime'
import { sha256Hex, uploadBookPhoto } from '../hooks/useBooks'
import type { Book, BookImportBatch, BookItem, BookPhotoRow } from '../types'
import { writeItemPatch } from './itemWrites'
import { fillBookPhoto } from './importData'
import { displayDims, type BookPhotoFacts, type FileFacts, type FillField } from './importPlan'
import { checkFiles, type FileCheck, type PlacementPlan, type UsedJournalPhoto } from './addPhotos'
import { bookPhotoKey, heroIdFor, isBookPhotoId } from './model'
import { saveFaces } from '../hooks/useBookFaces'
import { getStorageUrl } from '../lib/helpers'

/**
 * "Add photos" to an existing book, the network part (rules in addPhotos.ts).
 * Writes only book_photos (new rows, their files, details filled in on an
 * existing row, left_out), book_import_batches and, when new photos are
 * placed, book_items. The journal is only read.
 */

const READ_AT_ONCE = 4
const UPLOAD_AT_ONCE = 3
const TRIES = 3

// ── Reading and checking the files ───────────────────────────────────────────

export interface PickedFile {
  key: string
  file: File
  /** The folder path within a picked folder ("Trip/Day 1/IMG_1.jpg"), or the file name. */
  label: string
  facts: FileFacts
  /** The browser could not decode it (HEIC outside Safari): it cannot be added. */
  unreadable: boolean
}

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

/** Hash, EXIF time and size of every file, a few at a time; `onProgress(done, total)` as it goes. */
export async function readFiles(files: File[], onProgress: (done: number, total: number) => void): Promise<PickedFile[]> {
  const out: PickedFile[] = new Array(files.length)
  let next = 0
  let done = 0
  const work = async () => {
    for (;;) {
      const i = next++
      if (i >= files.length) return
      const file = files[i]
      const [hash, takenAt, dims] = await Promise.all([sha256Hex(file).catch(() => null), readTakenAt(file).catch(() => null), dimsOf(file)])
      const label = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
      out[i] = { key: `f${i}`, file, label, facts: { key: `f${i}`, hash, name: file.name, size: file.size, takenAt, ...dims }, unreadable: dims.dw === null }
      onProgress(++done, files.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(READ_AT_ONCE, files.length) }, work))
  return out
}

/** This book's photos as the checks read them: every row (placed, tray, left out, replaced). */
export async function fetchBookFacts(bookId: string): Promise<BookPhotoFacts[]> {
  const out: BookPhotoFacts[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('book_photos')
      .select('id, book_id, content_hash, original_name, original_size, taken_at, width, height')
      .eq('book_id', bookId)
      .order('id')
      .range(from, from + 999)
    if (error) throw error
    out.push(...((data ?? []) as BookPhotoFacts[]))
    if ((data ?? []).length < 1000) return out
  }
}

/** The journal photos the book uses (any slot, kept off or not, and the cover photos), for the soft check. Read only. */
export async function fetchUsedJournal(items: Pick<BookItem, 'photo_ids'>[], coverIds: (string | null | undefined)[]): Promise<(UsedJournalPhoto & { thumb: string })[]> {
  const ids = [...new Set([...items.flatMap((i) => (i.photo_ids ?? []).map((s) => s.photo_id)), ...coverIds.filter((x): x is string => !!x)])].filter(
    (id) => !isBookPhotoId(id),
  )
  const out: (UsedJournalPhoto & { thumb: string })[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('entry_photos').select('id, taken_at, width, height, storage_path, thumb_path').in('id', ids.slice(i, i + 100))
    if (error) throw error
    for (const r of (data ?? []) as { id: string; taken_at: string | null; width: number | null; height: number | null; storage_path: string; thumb_path: string | null }[]) {
      out.push({ id: r.id, taken_at: r.taken_at, width: r.width, height: r.height, thumb: r.thumb_path || r.storage_path })
    }
  }
  return out
}

export function checkPicked(picked: PickedFile[], rows: BookPhotoFacts[], journal: UsedJournalPhoto[], bookId: string): Map<string, FileCheck> {
  return checkFiles(
    picked.filter((p) => !p.unreadable).map((p) => p.facts),
    rows,
    journal,
    bookId,
  )
}

// ── Batches ──────────────────────────────────────────────────────────────────

export const batchesKey = (bookId: string) => ['book-import-batches', bookId] as const

export async function fetchBatches(bookId: string): Promise<BookImportBatch[]> {
  const { data, error } = await supabase.from('book_import_batches').select('*').eq('book_id', bookId).order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as BookImportBatch[]
}

export async function createBatch(bookId: string, name: string, userId: string | null): Promise<BookImportBatch> {
  const { data, error } = await supabase
    .from('book_import_batches')
    .insert({ book_id: bookId, name: name.trim().slice(0, 120) || 'Import', created_by: userId })
    .select()
    .single()
  if (error) throw error
  return data as BookImportBatch
}

/** Whether 057 has run: the batch table can be read. */
export async function batchesReady(bookId: string): Promise<boolean> {
  const { error } = await supabase.from('book_import_batches').select('id').eq('book_id', bookId).limit(1)
  return !error
}

/** "Leave out of the book" (true) or Put back (false) for tray photos of this book. book_photos.left_out only. */
export async function setLeftOut(bookId: string, ids: string[], value: boolean): Promise<void> {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabase.from('book_photos').update({ left_out: value }).eq('book_id', bookId).in('id', ids.slice(i, i + 100))
    if (error) throw error
  }
}

// ── The upload queue: runs on while the panel is closed ──────────────────────

export type UploadStatus = 'waiting' | 'uploading' | 'added' | 'failed' | 'filled' | 'in-book' | 'skipped' | 'twice'

export interface UploadRow {
  key: string
  label: string
  status: UploadStatus
  /** The added row (added), or the stored copy (filled / in-book). */
  row?: BookPhotoRow
  error?: string
  tries: number
  filled?: FillField[]
}

export interface UploadRun {
  bookId: string
  batch: BookImportBatch
  rows: UploadRow[]
  running: boolean
  /** Files not photos, ignored when picked. */
  ignored: number
  /** Files the browser could not read. */
  unreadable: number
  startedAt: number
  /** Center crops on faces is on: the new photos' faces are found after the uploads (null: off). */
  faces: { state: 'waiting' | 'loading' | 'running' | 'done' | 'error'; done: number; failed: number; total: number; withFaces?: number; message?: string } | null
  /** Photos whose faces were looked for already (a retry only does the new ones). */
  facesSeen?: Set<string>
}

type Listener = () => void
const runs = new Map<string, UploadRun>()
const listeners = new Set<Listener>()
const files = new Map<string, Map<string, File>>()
let version = 0
const notify = () => {
  version++
  for (const l of listeners) l()
}

export function subscribeUploads(l: Listener): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}
export const uploadsVersion = () => version
export const uploadRun = (bookId: string): UploadRun | null => runs.get(bookId) ?? null
export const uploadsActive = (): boolean => [...runs.values()].some((r) => r.running)

function update(bookId: string, key: string, patch: Partial<UploadRow>) {
  const run = runs.get(bookId)
  if (!run) return
  run.rows = run.rows.map((r) => (r.key === key ? { ...r, ...patch } : r))
  notify()
}

export interface StartInput {
  bookId: string
  batch: BookImportBatch
  picked: PickedFile[]
  checks: Map<string, FileCheck>
  /** Probable duplicates ticked "Add it anyway". */
  addAnyway: Set<string>
  userId: string | null
  ignored: number
  /** Called once the queue is done (to refresh the book's photos). */
  onDone: () => void
  /** The book's Center crops on faces: find the new photos' faces after uploading. */
  faceCrops: boolean
}

/**
 * Starts the batch: copies already in the book get their empty details
 * filled in (fillBookPhoto(), never overwriting), probable duplicates are
 * skipped unless ticked, and every new file uploads (3 at a time, 3 tries
 * each) into the tray with the batch id. One file failing never stops the
 * others. Nothing is put on a page.
 */
export function startUploads(input: StartInput): void {
  const { bookId, batch, picked, checks, addAnyway, userId } = input
  const fileMap = new Map<string, File>()
  const rows: UploadRow[] = []
  for (const p of picked) {
    if (p.unreadable) continue
    const c = checks.get(p.key)
    fileMap.set(p.key, p.file)
    const status: UploadStatus =
      !c || c.kind === 'new' || (c.kind === 'probable' && addAnyway.has(p.key)) ? 'waiting' : c.kind === 'in-book' ? 'in-book' : c.kind === 'twin' ? 'twice' : 'skipped'
    rows.push({ key: p.key, label: p.label, status, tries: 0 })
  }
  files.set(bookId, fileMap)
  runs.set(bookId, {
    bookId,
    batch,
    rows,
    running: true,
    ignored: input.ignored,
    unreadable: picked.filter((p) => p.unreadable).length,
    startedAt: Date.now(),
    faces: input.faceCrops ? { state: 'waiting', done: 0, failed: 0, total: 0 } : null,
  })
  notify()
  void (async () => {
    // Details first: one update per empty field, filtered on it still being empty.
    for (const p of picked) {
      const c = checks.get(p.key)
      if (c?.kind !== 'in-book' || c.fills.length === 0) continue
      try {
        const written: FillField[] = []
        for (const f of c.fills) await fillBookPhoto(bookId, f.id, f.patch, written)
        update(bookId, p.key, { status: written.length ? 'filled' : 'in-book', filled: written })
      } catch {
        // A copy whose details could not be written stays "already in the book".
      }
    }
    await drain(bookId, userId)
    input.onDone()
  })()
}

const FACE_TRIES = 2

function setFaces(bookId: string, patch: Partial<NonNullable<UploadRun['faces']>>) {
  const run = runs.get(bookId)
  if (!run?.faces) return
  run.faces = { ...run.faces, ...patch }
  notify()
}

/**
 * Center crops on faces: the faces of the photos this run added, one at a
 * time on this device, saved to book_photo_faces as Find faces does. The
 * detector (faceDetect.ts, bundled, never a CDN) loads only now. Photos
 * done by an earlier pass are not checked again. Best effort: a photo that
 * fails is counted and left for Find faces in book settings.
 */
async function findRunFaces(bookId: string, userId: string | null) {
  const run = runs.get(bookId)
  if (!run?.faces) return
  const seen = run.facesSeen ?? new Set<string>()
  run.facesSeen = seen
  const jobs = run.rows.filter((r) => r.status === 'added' && r.row && !seen.has(r.row.id)).map((r) => r.row!)
  if (jobs.length === 0) return setFaces(bookId, { state: 'done' })
  setFaces(bookId, { state: 'loading', total: run.faces.total + jobs.length })
  let detect: typeof import('./faceDetect')
  try {
    detect = await import('./faceDetect')
  } catch {
    return setFaces(bookId, { state: 'error', message: 'The face finder could not load. Find faces in book settings can run it later.' })
  }
  setFaces(bookId, { state: 'running' })
  for (const row of jobs) {
    let ok = false
    for (let t = 0; t < FACE_TRIES && !ok; t++) {
      try {
        const found = await detect.findFaces(getStorageUrl(row.path))
        await saveFaces(bookPhotoKey(row.id), found, detect.DETECTOR, userId)
        ok = true
        if (found.length > 0) {
          const f = runs.get(bookId)?.faces
          if (f) setFaces(bookId, { withFaces: (f.withFaces ?? 0) + 1 })
        }
      } catch {
        // Tried again once, then counted as failed.
      }
    }
    seen.add(row.id)
    const f = runs.get(bookId)?.faces
    if (f) setFaces(bookId, ok ? { done: f.done + 1 } : { failed: f.failed + 1 })
  }
  setFaces(bookId, { state: 'done' })
}

async function drain(bookId: string, userId: string | null) {
  const run = runs.get(bookId)
  if (!run) return
  run.running = true
  notify()
  const work = async () => {
    for (;;) {
      const cur = runs.get(bookId)
      const next = cur?.rows.find((r) => r.status === 'waiting')
      if (!cur || !next) return
      update(bookId, next.key, { status: 'uploading' })
      const file = files.get(bookId)?.get(next.key)
      let lastError = 'Could not upload.'
      let row: BookPhotoRow | null = null
      for (let t = 1; t <= TRIES && file && !row; t++) {
        try {
          row = await uploadBookPhoto(bookId, file, { import_batch_id: cur.batch.id }, userId)
        } catch (e) {
          lastError = (e as { message?: string })?.message ?? lastError
          if (t < TRIES) await new Promise((r) => setTimeout(r, 600 * t))
        }
      }
      update(bookId, next.key, row ? { status: 'added', row, tries: next.tries + 1 } : { status: 'failed', error: lastError, tries: next.tries + 1 })
    }
  }
  await Promise.all(Array.from({ length: UPLOAD_AT_ONCE }, work))
  // Faces after the uploads (Center crops on faces), still part of the run.
  await findRunFaces(bookId, userId)
  const done = runs.get(bookId)
  if (done) done.running = false
  notify()
}

/** Tries the failed files again (the others are left as they are). */
export async function retryFailed(bookId: string, userId: string | null, onDone: () => void): Promise<void> {
  const run = runs.get(bookId)
  if (!run || run.running) return
  run.rows = run.rows.map((r) => (r.status === 'failed' ? { ...r, status: 'waiting', error: undefined } : r))
  notify()
  await drain(bookId, userId)
  onDone()
}

/** Forgets a finished run (its photos stay in the tray). */
export function clearRun(bookId: string): void {
  const run = runs.get(bookId)
  if (run?.running) return
  runs.delete(bookId)
  files.delete(bookId)
  notify()
}

export function runCounts(run: UploadRun): Record<UploadStatus, number> {
  const c: Record<UploadStatus, number> = { waiting: 0, uploading: 0, added: 0, failed: 0, filled: 0, 'in-book': 0, skipped: 0, twice: 0 }
  for (const r of run.rows) c[r.status]++
  return c
}

// Leaving the page while photos upload asks first (they run in this tab).
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (uploadsActive()) {
      e.preventDefault()
      e.returnValue = ''
    }
  })
}

// ── Step 2: writing a placement ──────────────────────────────────────────────

export interface PlacementDone {
  created: string[]
  /** Entries the photos joined, and the slots added (Undo takes exactly these out again). */
  attached: { itemId: string; added: string[] }[]
  locked: { itemId: string; before: Partial<BookItem> }[]
  moved: { id: string; from: number }[]
  /** cover_choice before the cover photos were pinned (undefined: not written). */
  cover?: Book['cover_choice']
  bookId?: string
}

/**
 * Writes a placement planned by planPlacement(): the locks that keep
 * existing layouts, sort_key moves that make room, the photos joining
 * entries (switch off), then the new photo pages with the ids and keys the
 * preview showed. Each step is recorded as it succeeds, so a failure part
 * way can still be undone. book_items only.
 */
export async function writePlacement(plan: PlacementPlan, book: Pick<Book, 'id' | 'cover_choice'>, userId: string | null, done: PlacementDone): Promise<PlacementDone> {
  const now = new Date().toISOString()
  if (plan.coverPin) {
    // The automatic cover photos would change: pin the ones that print now (book_books.cover_choice only).
    const { error } = await supabase
      .from('book_books')
      .update({ cover_choice: { ...(book.cover_choice ?? {}), ...plan.coverPin }, updated_at: now })
      .eq('id', book.id)
    if (error) throw error
    done.cover = book.cover_choice ?? null
    done.bookId = book.id
  }
  for (const l of plan.locks) {
    await writeItemPatch(supabase, [l.itemId], l.patch, userId, now)
    done.locked.push({ itemId: l.itemId, before: l.before })
  }
  for (const m of plan.moves) {
    await writeItemPatch(supabase, [m.id], { sort_key: m.to }, userId, now)
    done.moved.push({ id: m.id, from: m.from })
  }
  for (const a of plan.attach) {
    const { data, error } = await supabase.from('book_items').select('photo_ids, hero_photo_id').eq('id', a.itemId).single()
    if (error) throw error
    const fresh = data as Pick<BookItem, 'photo_ids' | 'hero_photo_id'>
    const have = new Set(fresh.photo_ids.map((s) => s.photo_id))
    const added = a.rows.map((r) => `b:${r.id}`).filter((id) => !have.has(id))
    const photo_ids = [...fresh.photo_ids, ...added.map((photo_id) => ({ photo_id }))]
    await writeItemPatch(supabase, [a.itemId], { photo_ids, hero_photo_id: heroIdFor(photo_ids) }, userId, now)
    done.attached.push({ itemId: a.itemId, added })
  }
  for (const p of plan.pages) {
    const { error } = await supabase.from('book_items').insert({ ...p.item, updated_by: userId, updated_at: now })
    if (error) throw error
    done.created.push(p.item.id)
  }
  return done
}

/** Undo of a placement: the new pages deleted, joined entries and locks put back, moved keys back. book_items only. */
export async function undoPlacement(done: PlacementDone, userId: string | null): Promise<void> {
  const now = new Date().toISOString()
  for (let i = 0; i < done.created.length; i += 100) {
    const { error } = await supabase.from('book_items').delete().in('id', done.created.slice(i, i + 100)).eq('kind', 'custom')
    if (error) throw error
  }
  for (const a of [...done.attached].reverse()) {
    // Read fresh, so other changes made meanwhile stay: only the slots this placement added come out.
    const { data, error } = await supabase.from('book_items').select('photo_ids').eq('id', a.itemId).maybeSingle()
    if (error) throw error
    if (!data) continue
    const gone = new Set(a.added)
    const photo_ids = (data as Pick<BookItem, 'photo_ids'>).photo_ids.filter((x) => !gone.has(x.photo_id))
    await writeItemPatch(supabase, [a.itemId], { photo_ids, hero_photo_id: heroIdFor(photo_ids) }, userId, now)
  }
  for (const m of [...done.moved].reverse()) await writeItemPatch(supabase, [m.id], { sort_key: m.from }, userId, now)
  for (const l of [...done.locked].reverse()) await writeItemPatch(supabase, [l.itemId], l.before, userId, now)
  if (done.cover !== undefined && done.bookId) {
    const { error } = await supabase.from('book_books').update({ cover_choice: done.cover, updated_at: now }).eq('id', done.bookId)
    if (error) throw error
  }
}
