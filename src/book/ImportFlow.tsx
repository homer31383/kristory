import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parse } from 'date-fns'
import exifr from 'exifr'
import {
  createBookWithDrafts,
  deleteBookFully,
  fetchBookItems,
  fetchDrawnEntryDays,
  sha256Hex,
  uploadBookPhoto,
  type NewBook,
} from '../hooks/useBooks'
import { useUser } from '../hooks/useUser'
import { resizeImageSized } from '../lib/helpers'
import type { Book, BookItem, BookPhotoRow } from '../types'
import { chunkBalanced } from './photoPages'
import {
  bookDuplicates,
  captureTime,
  COPY_PLAN_NOTE,
  copyStatus,
  dayOf,
  doneLine,
  displayDims,
  DUP_LABEL,
  estimateBytes,
  EXIF_DATE_TAGS,
  formatBytes,
  groupByDay,
  hamming,
  hintDay,
  IMPORT_STATUS_LABEL,
  journalCandidates,
  LARGE_IMPORT_BYTES,
  LARGE_IMPORT_PHOTOS,
  planLine,
  SAME_PICTURE_BITS,
  sameFiles,
  twinStatus,
  DEFAULT_DISPLAY_BYTES,
  DEFAULT_PRINT_BYTES,
  DEFAULT_THUMB_BYTES,
  type BookPhotoFacts,
  type CopyStatus,
  type DupKind,
  type FillField,
  type FillPatch,
  GAP_OPTIONS,
  PER_PAGE_OPTIONS,
  type ImportStatus,
  type PlanGroup,
  type SameFile,
} from './importPlan'
import {
  attachImported,
  bookStorageUse,
  createImportedItems,
  fetchExistingBookPhotos,
  fetchJournalPhotosOn,
  fillBookPhoto,
  fingerprint,
  removeImport,
  type AttachRecord,
  type StorageUse,
} from './importData'
import {
  importFate,
  inRange,
  joinsEntry,
  newBookDoneLine,
  newBookPlanLine,
  OUTSIDE_DEFAULT,
  OUTSIDE_LABEL,
  planImport,
  RANGE_NOTE,
  TRAY,
  type DateRange,
  type DayEntry,
  type GroupFate,
  type OutsideChoice,
} from './newBookPlan'

/**
 * Batch photo import, shared by two screens:
 *
 * - /book/:bookId/import (src/views/BookImport.tsx): many photos from the
 *   device into an existing book. Photos on a day with a journal entry the
 *   book shows can join its page, as for a new book (on by default when the
 *   entry prints; turned on for a skipped entry, it includes it again).
 * - The combined start on /book (src/views/BookBuilder.tsx): a new book made
 *   with photos. Nothing is written until "Create book and import": the plan
 *   only reads (duplicate marks, and the journal entries in the book's
 *   dates). Then the book is made and drafted (createBookWithDrafts: a
 *   failure deletes it again), the photos upload, photos on a day with a
 *   drafted journal entry join that entry's page (attachImported: after its
 *   own photos, the entry included), and the rest become photo pages after
 *   the entries or go to the tray.
 *
 * In both, the book's dates only pick journal entries: photos taken outside
 * them are included on their day by default (photo pages of their own), or
 * sent to the Undated pile or skipped, per day. Rules in
 * src/book/newBookPlan.ts.
 *
 * Capture dates come from the ORIGINAL files' EXIF (resizing strips it), as
 * local wall time. Dated photos become one custom photo page per day
 * (optionally split at time gaps); undated ones wait in an Undated pile and
 * go to the book's photo tray unless given a day. Photos upload with the
 * book photo pipeline (display, print and thumbnail copies, then the row; a
 * failure leaves nothing), three at a time. The journal is only read.
 *
 * Exact copies (src/book/importPlan.ts sameFiles): a file with the same
 * SHA-256 as a photo already in THIS book is never imported again. Before
 * the uploads, Import fills in what that stored photo is missing (camera
 * time, file name, size, display size), each field only while it is still
 * empty (fillBookPhoto: book_photos, this book's row, nothing else). A file
 * picked twice in one batch is added once. The looser checks (same name and
 * size, same time and size, may already be in the journal) stay marks only.
 * The summary gives a count line and every photo's outcome.
 */

/** Where the photos go: an existing book, or a new one made with them. */
export type ImportTarget =
  | {
      kind: 'book'
      book: Book
      items: BookItem[]
      /** The journal entries the book shows (id and day), so photos can join them; null when they could not be read. */
      entries: { id: string; entry_date: string }[] | null
    }
  | {
      kind: 'new'
      /** The book to make, as the form has it. Nothing is written until Create. */
      input: NewBook
      /** Its dates or trip in words, for the plan's top card. */
      summary: string
      files: File[]
      /** Back to the form, choices kept. */
      onBack: () => void
      /** After "Delete the new book": back to the form. */
      onDeleted: () => void
    }

const READ_CONCURRENCY = 4
const UPLOAD_CONCURRENCY = 3
const TRIES = 3

interface Picked {
  key: string
  file: File
  /** Local wall time "yyyy-MM-ddTHH:mm:ss" from EXIF, or null. */
  takenAt: string | null
  /** lastModified as a day: a weak hint for undated photos. */
  hint: string | null
  readable: boolean
  longEdge: number | null
  dw: number | null
  dh: number | null
  /** Small preview (object URL of a 160 px JPEG), revoked when the screen resets. */
  preview: string | null
  dups: DupKind[]
  /** SHA-256 of the original file, or null when it could not be worked out. */
  hash: string | null
  /** Compared by content with this book's photos and the rest of the batch. */
  same: SameFile
}

/** What filling in a copy already in the book wrote, per stored copy, and whether a write failed. */
interface FillResult {
  fields: FillField[][]
  failed: boolean
}

type Stage = 'pick' | 'reading' | 'plan' | 'creating' | 'uploading' | 'review-failures' | 'finishing' | 'finished'

const OUTSIDE_CHOICES: OutsideChoice[] = ['include', 'tray', 'skip']

function niceDay(day: string, withYear = true): string {
  return format(parse(day, 'yyyy-MM-dd', new Date()), withYear ? 'EEE, MMM d, yyyy' : 'MMM d')
}

function groupLabel(g: PlanGroup<Picked>, split: boolean): string {
  const base = niceDay(g.day)
  if (!split) return base
  const first = g.photos[0]?.takenAt?.slice(11, 16)
  const last = g.photos[g.photos.length - 1]?.takenAt?.slice(11, 16)
  return `${base}, ${first === last ? first : `${first} to ${last}`}`
}

async function pool<T>(list: T[], n: number, fn: (t: T) => Promise<void>, stop?: () => boolean): Promise<void> {
  let next = 0
  const worker = async () => {
    while (next < list.length && !stop?.()) await fn(list[next++])
  }
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, worker))
}

/** An error in words: supabase-js returns its errors as plain objects with a message, not as Error. */
const msg = (err: unknown) =>
  err instanceof Error ? err.message : err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err)

/** A read, tried three times. */
async function withTries<T>(fn: () => Promise<T>): Promise<T> {
  let last: unknown
  for (let t = 0; t < TRIES; t++) {
    try {
      return await fn()
    } catch (err) {
      last = err
      if (t < TRIES - 1) await new Promise((r) => setTimeout(r, 1000 * (t + 1)))
    }
  }
  throw last
}

export default function ImportFlow({ target }: { target: ImportTarget }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useUser()
  const isNewBook = target.kind === 'new'
  /** The book's id: the existing book's, or the new book's once it is made. */
  const bookIdRef = useRef<string | null>(target.kind === 'book' ? target.book.id : null)
  const [createdId, setCreatedId] = useState<string | null>(null)
  const createdItems = useRef<BookItem[]>([])

  const [stage, setStage] = useState<Stage>(isNewBook ? 'reading' : 'pick')
  const [picked, setPicked] = useState<Picked[]>([])
  const [readCount, setReadCount] = useState(0)
  const [readTotal, setReadTotal] = useState(target.kind === 'new' ? target.files.length : 0)
  const [gap, setGap] = useState<number | null>(null)
  const [perPage, setPerPage] = useState<number | null>(null)
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [offGroups, setOffGroups] = useState<Set<string>>(new Set())
  const [assign, setAssign] = useState<Record<string, string>>({})
  const [largeOk, setLargeOk] = useState(false)
  const [storage, setStorage] = useState<StorageUse | null>(null)
  const [storageError, setStorageError] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The book's photos could not be read, so exact copies were not checked.
  const [checkFailed, setCheckFailed] = useState(false)
  // Days whose "add these photos to the journal entry" was set by hand, and outside-the-dates choices per day.
  const [join, setJoin] = useState<Record<string, boolean>>({})
  const [outside, setOutside] = useState<Record<string, OutsideChoice>>({})

  // Upload progress and results.
  const [total, setTotal] = useState(0)
  const [doneCount, setDoneCount] = useState(0)
  const [failedKeys, setFailedKeys] = useState<string[]>([])
  const [cancelled, setCancelled] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [madeItems, setMadeItems] = useState<string[]>([])
  const [removing, setRemoving] = useState(false)
  const [removed, setRemoved] = useState(false)
  // A new book: where the uploaded photos ended up, and deleting it again after a cancel.
  const [made, setMade] = useState<{ attached: number; entries: number; pagePhotos: number; tray: number } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const attached = useRef<AttachRecord[]>([])
  // Filling in copies already in the book (before the uploads).
  const [fillTotal, setFillTotal] = useState(0)
  const [fillCount, setFillCount] = useState(0)
  const filled = useRef(new Map<string, FillResult>())
  const cancel = useRef(false)
  const uploaded = useRef(new Map<string, BookPhotoRow>())
  const lastError = useRef('')
  const fileInput = useRef<HTMLInputElement>(null)

  const existingBookId = target.kind === 'book' ? target.book.id : null
  useEffect(() => {
    if (!existingBookId) return
    bookStorageUse(existingBookId).then(setStorage, () => setStorageError(true))
  }, [existingBookId])

  // A new book: the journal entries it will draft, by day (read only), so photos can join them.
  const input = target.kind === 'new' ? target.input : null
  // The dates only pick journal entries; every dated photo goes on its own day (inside or outside them).
  const range: DateRange =
    target.kind === 'book' ? { from: target.book.date_from ?? null, to: target.book.date_to ?? null } : { from: input?.date_from ?? null, to: input?.date_to ?? null }
  const includeEntries = !!input && input.entry_source !== 'none'
  const drawSource = input
    ? { entry_source: input.entry_source ?? ('journal' as const), trip_id: input.trip_id, date_from: input.date_from, date_to: input.date_to }
    : null
  const entryDays = useQuery({
    queryKey: ['book-plan-entry-days', drawSource],
    enabled: includeEntries,
    queryFn: () => fetchDrawnEntryDays(drawSource!),
  })
  // A day's journal entry: a new book's drafts (they all print), or the entries an existing book shows (with Include as set).
  const entryByDay: Map<string, DayEntry> | null =
    target.kind === 'book'
      ? target.entries
        ? new Map(
            target.entries.map((e) => [
              e.entry_date,
              { id: e.id, included: target.items.find((i) => i.kind === 'entry' && i.entry_id === e.id)?.included ?? true },
            ]),
          )
        : null
      : includeEntries && entryDays.data
      ? new Map(entryDays.data.map((e) => [e.entry_date, { id: e.id, included: true }]))
      : null
  const hasEntries = !!entryByDay && entryByDay.size > 0
  const entriesReady = !includeEntries || !!entryDays.data

  // Previews are object URLs: free them when the picks change or the screen closes.
  const previews = useRef<string[]>([])
  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), [])

  // Warn before leaving the page while the book is made or photos are uploading.
  useEffect(() => {
    if (stage !== 'creating' && stage !== 'uploading' && stage !== 'finishing') return
    const onLeave = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [stage])

  const reset = () => {
    previews.current.forEach((u) => URL.revokeObjectURL(u))
    previews.current = []
    setPicked([])
    setSkipped(new Set())
    setOffGroups(new Set())
    setAssign({})
    setLargeOk(false)
    setError(null)
    setCheckFailed(false)
    setStage('pick')
  }

  // ── Reading the files ──────────────────────────────────────────────────────

  const onFiles = async (files: File[]) => {
    if (fileInput.current) fileInput.current.value = ''
    if (files.length === 0) return
    reset()
    setStage('reading')
    setReadCount(0)
    setReadTotal(files.length)
    const out: Picked[] = files.map((file, i) => ({
      key: `${i}:${file.name}:${file.size}`,
      file,
      takenAt: null,
      hint: hintDay(file.lastModified),
      readable: false,
      longEdge: null,
      dw: null,
      dh: null,
      preview: null,
      dups: [],
      hash: null,
      same: { kind: 'new' },
    }))
    await pool(out, READ_CONCURRENCY, async (p) => {
      // EXIF first, from the original file: resizing strips it. reviveValues
      // off keeps the date a plain string, so it is never shifted through UTC.
      try {
        const tags = await exifr.parse(p.file, { pick: [...EXIF_DATE_TAGS], reviveValues: false })
        p.takenAt = captureTime(tags)
      } catch {
        p.takenAt = null
      }
      try {
        const small = await resizeImageSized(p.file, 160, 0.7)
        const url = URL.createObjectURL(small.blob)
        previews.current.push(url)
        p.preview = url
        p.readable = true
        p.longEdge = small.sourceLongEdge
        const d = displayDims(small.sourceWidth, small.sourceHeight)
        p.dw = d.w
        p.dh = d.h
      } catch {
        p.readable = false
      }
      // The content hash, for exact copies already in this book (the same SHA-256 the upload stores).
      if (p.readable) {
        try {
          p.hash = await sha256Hex(p.file)
        } catch {
          p.hash = null
        }
      }
      setReadCount((n) => n + 1)
    })

    // Exact copies first (content hash, this book only; a new book has none,
    // so only files picked twice match). Without the book's photos there is
    // no exact check, and every photo imports as new.
    const forBook = existingBookId ?? ''
    let existing: BookPhotoFacts[] = []
    try {
      existing = await fetchExistingBookPhotos()
    } catch (err) {
      console.error('[import] Could not read the book photos:', err)
      setCheckFailed(true)
    }
    const facts = out
      .filter((p) => p.readable)
      .map((p) => ({ key: p.key, hash: p.hash, name: p.file.name, size: p.file.size, takenAt: p.takenAt, dw: p.dw, dh: p.dh }))
    const same = sameFiles(facts, existing, forBook)
    for (const p of out) p.same = same.get(p.key) ?? { kind: 'new' }

    // The looser checks, marks only, for the photos that will import. A failed lookup only means fewer marks.
    try {
      const cands = facts.filter((f) => same.get(f.key)?.kind === 'new')
      const flags = bookDuplicates(cands, existing, forBook)
      const days = out.filter((p) => p.takenAt && p.same.kind === 'new').map((p) => dayOf(p.takenAt!))
      const journal = days.length ? await fetchJournalPhotosOn(days) : []
      const journalHash = new Map<string, string | null>()
      for (const p of out) {
        const c = cands.find((x) => x.key === p.key)
        const kinds = new Set(flags.get(p.key) ?? [])
        if (c && p.preview) {
          const near = journalCandidates(c, journal)
          if (near.length) {
            // Same day and same size: confirm with tiny fingerprints when the
            // images can be read; when they cannot, keep the weak flag.
            let match = false
            let unsure = false
            try {
              const mine = await fingerprint(p.preview, false)
              for (const j of near) {
                let theirs = journalHash.get(j.id)
                if (theirs === undefined) {
                  theirs = await fingerprint(j.src, true).catch(() => null)
                  journalHash.set(j.id, theirs)
                }
                if (theirs === null) unsure = true
                else if (hamming(mine, theirs) <= SAME_PICTURE_BITS) match = true
              }
            } catch {
              unsure = true
            }
            if (match || unsure) kinds.add('journal')
          }
        }
        p.dups = [...kinds]
      }
    } catch (err) {
      console.error('[import] Duplicate check failed:', err)
    }

    setPicked(out)
    setSkipped(new Set(out.filter((p) => !p.readable).map((p) => p.key)))
    setStage('plan')
  }

  // A new book reads the photos picked on the form as soon as the plan opens (once, also under StrictMode).
  const started = useRef(false)
  useEffect(() => {
    if (target.kind !== 'new' || started.current) return
    started.current = true
    void onFiles(target.files)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── The plan ───────────────────────────────────────────────────────────────

  const readable = picked.filter((p) => p.readable)
  const groups = groupByDay(readable, gap)
  const undated = readable.filter((p) => !p.takenAt)
  const unreadable = picked.filter((p) => !p.readable)
  const splitDays = gap !== null
  const groupKeys = new Set(groups.map((g) => g.key))
  // Exact copies already in this book and later picks of a file are never imported again.
  const isNew = (p: Picked) => p.same.kind === 'new'
  const groupOf = new Map(groups.flatMap((g) => g.photos.map((p) => [p.key, g.key] as const)))
  /** A copy already in the book is filled in unless its day is unticked. */
  const copyOn = (p: Picked) => p.readable && p.same.kind === 'copy' && !(p.takenAt && offGroups.has(groupOf.get(p.key) ?? ''))
  const assignOf = (k: string) => (assign[k] && groupKeys.has(assign[k]) ? assign[k] : TRAY)

  // Groups inside the book's dates, and the days outside them (a new book and an existing one alike).
  const insideGroups = groups.filter((g) => inRange(g.day, range))
  const outsideDays = [...new Set(groups.filter((g) => !inRange(g.day, range)).map((g) => g.day))]
  const outsideOf = (day: string) => outside[day] ?? OUTSIDE_DEFAULT
  const choices = { range, entryByDay, join, outside, off: offGroups }
  const fate = (g: PlanGroup<Picked>): GroupFate => importFate(g, choices)
  const hasRange = !!(range.from || range.to)

  /** What will be imported: entries' photos, pages in date order (with undated photos given that page), then the tray. */
  const plan = planImport({ groups, undated, take: (p) => isNew(p) && !skipped.has(p.key), assignOf, perPage, fate })

  /** Photos on each page a group becomes (after skips), for the per-page note. */
  const sizesOf = (key: string) => plan.pages.filter((p) => p.key === key || p.key.startsWith(`${key}~`)).map((p) => p.photos.length)

  const estimate = estimateBytes(plan.photos, {
    display: storage?.avg.display ?? DEFAULT_DISPLAY_BYTES,
    print: storage?.avg.print ?? DEFAULT_PRINT_BYTES,
    thumb: storage?.avg.thumb ?? DEFAULT_THUMB_BYTES,
  })
  const large = plan.photos.length > LARGE_IMPORT_PHOTOS || estimate > LARGE_IMPORT_BYTES
  const dupCount = readable.filter((p) => p.dups.length > 0).length
  const datedCount = readable.length - undated.length
  const attachCount = plan.attach.reduce((n, a) => n + a.photos.length, 0)
  const pagePhotoCount = plan.pages.reduce((n, p) => n + p.photos.length, 0)

  // Copies already in this book and files picked twice, for the count lines and the summary.
  const planKeys = new Set(plan.photos.map((p) => p.key))
  const plannedCopy = (p: Picked): CopyStatus => (p.same.kind === 'copy' ? copyStatus(p.same.fills.map((f) => Object.keys(f.patch))) : 'nothing')
  const copies = readable.filter(copyOn)
  const copyCounts = {
    time: copies.filter((p) => plannedCopy(p) === 'time').length,
    details: copies.filter((p) => plannedCopy(p) === 'details').length,
    nothing: copies.filter((p) => plannedCopy(p) === 'nothing').length,
  }
  const toFill = copies.filter((p) => p.same.kind === 'copy' && p.same.fills.length > 0)
  const twiceCount = readable.filter((p) => p.same.kind === 'twin' && planKeys.has(p.same.lead)).length

  /** What became of each picked photo (the summary). */
  const statusOf = (p: Picked): ImportStatus => {
    const same = p.same
    if (!p.readable) return 'unreadable'
    if (same.kind === 'copy') {
      if (!copyOn(p)) return 'skipped'
      const r = filled.current.get(p.key)
      if (!r) return 'nothing'
      const st = copyStatus(r.fields)
      return st === 'nothing' && r.failed ? 'failed' : st
    }
    if (same.kind === 'twin') {
      const lead = picked.find((x) => x.key === same.lead)
      return lead ? twinStatus(statusOf(lead)) : 'skipped'
    }
    if (!planKeys.has(p.key)) return 'skipped'
    if (uploaded.current.has(p.key)) return 'added'
    if (failedKeys.includes(p.key)) return 'failed'
    return 'cancelled'
  }

  // ── Uploading ──────────────────────────────────────────────────────────────

  const upload = async (list: Picked[], fills: Picked[] = []) => {
    const bookId = bookIdRef.current!
    cancel.current = false
    setCancelling(false)
    setStage('uploading')
    // Copies already in this book: fill in what they are missing, each field only while still empty.
    if (fills.length) {
      setFillTotal(fills.length)
      setFillCount(0)
      await pool(fills, UPLOAD_CONCURRENCY, async (p) => {
        if (p.same.kind !== 'copy') return
        const todo = p.same.fills
        const fields: FillField[][] = todo.map(() => [])
        let failed = true
        for (let t = 0; t < TRIES && failed; t++) {
          try {
            for (let i = 0; i < todo.length; i++) {
              // A retry skips what an earlier try already wrote.
              const rest = Object.fromEntries(Object.entries(todo[i].patch).filter(([k]) => !fields[i].includes(k as FillField))) as FillPatch
              await fillBookPhoto(bookId, todo[i].id, rest, fields[i])
            }
            failed = false
          } catch (err) {
            lastError.current = msg(err)
            if (t < TRIES - 1) await new Promise((r) => setTimeout(r, 1000 * (t + 1)))
          }
        }
        filled.current.set(p.key, { fields, failed })
        setFillCount((n) => n + 1)
      })
      setFillTotal(0)
    }
    const failed: string[] = []
    await pool(
      list,
      UPLOAD_CONCURRENCY,
      async (p) => {
        if (uploaded.current.has(p.key)) return
        for (let t = 0; t < TRIES; t++) {
          try {
            // uploadBookPhoto removes whatever it uploaded when a step fails, so a failure leaves no row and no file.
            const row = await uploadBookPhoto(bookId, p.file, { taken_at: p.takenAt, content_hash: p.hash }, user?.id ?? null)
            uploaded.current.set(p.key, row)
            setDoneCount((n) => n + 1)
            return
          } catch (err) {
            lastError.current = msg(err)
            if (t < TRIES - 1) await new Promise((r) => setTimeout(r, 1000 * (t + 1)))
          }
        }
        failed.push(p.key)
      },
      () => cancel.current,
    )
    setFailedKeys(failed)
    if (cancel.current) return finish(true)
    if (failed.length) return setStage('review-failures')
    return finish(false)
  }

  /**
   * A new book: makes it and drafts its entries, reads its items back (the
   * drafted entries the photos join), then uploads. When making, drafting or
   * reading fails, the book is deleted again and the plan stays as it was:
   * nothing half made is left.
   */
  const createThenUpload = async (newBook: NewBook) => {
    setStage('creating')
    setError(null)
    let book: Book
    try {
      book = await createBookWithDrafts(newBook, user?.id ?? null)
    } catch (err) {
      setError(`Could not make the book, so nothing was saved: ${msg(err)}`)
      setStage('plan')
      return
    }
    try {
      createdItems.current = await withTries(() => fetchBookItems(book.id))
    } catch (err) {
      await deleteBookFully(book.id).catch((e) => console.error('[import] Could not remove the half-made book:', e))
      setError(`Could not make the book, so nothing was saved: ${msg(err)}`)
      setStage('plan')
      return
    }
    bookIdRef.current = book.id
    setCreatedId(book.id)
    queryClient.invalidateQueries({ queryKey: ['books'] })
    await upload(plan.photos)
  }

  const start = () => {
    uploaded.current = new Map()
    filled.current = new Map()
    attached.current = []
    lastError.current = ''
    setTotal(plan.photos.length)
    setDoneCount(0)
    setFailedKeys([])
    setCancelled(false)
    setMadeItems([])
    setMade(null)
    setRemoved(false)
    if (target.kind === 'new') void createThenUpload(target.input)
    else void upload(plan.photos, toFill)
  }

  /**
   * Places whatever uploaded (all of it, or what finished before a cancel):
   * a new book's photos join their journal entries first, then the photo
   * pages are made after everything on their day.
   */
  const finish = async (wasCancelled: boolean) => {
    const bookId = bookIdRef.current!
    setStage('finishing')
    setCancelled(wasCancelled)
    const rowsOf = (ps: Picked[]) => ps.map((p) => uploaded.current.get(p.key)).filter((r): r is BookPhotoRow => !!r)
    // An existing book's items are read again, so photos join an entry as it is now (someone may have edited it meanwhile).
    const items = target.kind === 'book' ? await withTries(() => fetchBookItems(bookId)).catch(() => target.items) : createdItems.current
    const errors: string[] = []
    let pageGroups = plan.pages.map((g) => ({ day: g.day, rows: rowsOf(g.photos) }))
    if (plan.attach.length) {
      try {
        const res = await attachImported(
          items,
          plan.attach.map((a) => ({ entryId: a.entryId, day: a.day, rows: rowsOf(a.photos) })),
          user?.id ?? null,
          attached.current,
        )
        // An entry gone from the journal meanwhile: its photos get pages of their own.
        for (const m of res.missing) pageGroups = [...pageGroups, ...(perPage ? chunkBalanced(m.rows, perPage) : [m.rows]).map((rows) => ({ day: m.day, rows }))]
      } catch (err) {
        errors.push(`Some photos could not be added to their journal entries' pages and are in the book's photo tray: ${msg(err)}`)
      }
    }
    let onPages = 0
    try {
      const ids = await createImportedItems(bookId, pageGroups, items, user?.id ?? null, perPage)
      setMadeItems(ids)
      onPages = pageGroups.reduce((n, g) => n + g.rows.length, 0)
    } catch (err) {
      errors.push(`The photos are in the book's photo tray, but making the pages failed: ${msg(err)}`)
    }
    const onEntries = attached.current.reduce((n, r) => n + r.added.length, 0)
    setMade({ attached: onEntries, entries: attached.current.length, pagePhotos: onPages, tray: uploaded.current.size - onEntries - onPages })
    if (errors.length) setError(errors.join(' '))
    queryClient.invalidateQueries({ queryKey: ['book-items', bookId] })
    queryClient.invalidateQueries({ queryKey: ['book-photos', bookId] })
    if (existingBookId) bookStorageUse(existingBookId).then(setStorage, () => {})
    setStage('finished')
  }

  /** After a cancel: removes the new photos and pages, and takes the photos back out of any entry they joined. */
  const removeThese = async () => {
    const bookId = bookIdRef.current!
    setRemoving(true)
    try {
      await removeImport(madeItems, [...uploaded.current.values()], attached.current)
      uploaded.current = new Map()
      attached.current = []
      setRemoved(true)
      queryClient.invalidateQueries({ queryKey: ['book-items', bookId] })
      queryClient.invalidateQueries({ queryKey: ['book-photos', bookId] })
      if (existingBookId) bookStorageUse(existingBookId).then(setStorage, () => {})
    } catch (err) {
      setError(`Could not remove everything: ${msg(err)}`)
    } finally {
      setRemoving(false)
    }
  }

  /** A new book, after a cancel: deletes it with everything in it, as if it was never made. */
  const deleteNewBook = async () => {
    if (target.kind !== 'new' || !bookIdRef.current) return
    setDeleting(true)
    try {
      await deleteBookFully(bookIdRef.current)
      queryClient.invalidateQueries({ queryKey: ['books'] })
      target.onDeleted()
    } catch (err) {
      setError(`Could not delete the book: ${msg(err)}`)
      setDeleting(false)
    }
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  const card = { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }
  const selectStyle = { borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-page)', color: 'var(--text-primary)' }
  const busy = stage === 'reading' || stage === 'creating' || stage === 'uploading' || stage === 'finishing'
  const importedCount = uploaded.current.size
  const failedNames = picked.filter((p) => failedKeys.includes(p.key)).map((p) => p.file.name)
  const doneStatuses = stage === 'finished' ? picked.map(statusOf) : []
  const doneCopies = picked.filter((p) => p.readable && p.same.kind === 'copy' && copyOn(p)).map(statusOf)
  const bookPath = target.kind === 'book' ? `/book/${target.book.id}` : createdId ? `/book/${createdId}` : null
  const goBack = () => (bookPath ? navigate(bookPath) : target.kind === 'new' ? target.onBack() : undefined)

  /** "Journal entry on this day: add these photos to it", for a day with an entry in the book. */
  const attachToggle = (day: string) => {
    const joining = joinsEntry(day, choices)
    const skippedEntry = entryByDay?.get(day)?.included === false
    return (
      <label className="flex items-start gap-2 mb-2 text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
        <input
          type="checkbox"
          checked={joining}
          onChange={() => setJoin((j) => ({ ...j, [day]: !joining }))}
          className="mt-0.5"
          data-attach-day={day}
        />
        <span>
          Journal entry on this day: add these photos to it
          <span className="block" style={{ color: 'var(--text-muted)' }}>
            {joining
              ? `They go after the entry's own photos, on its page.${skippedEntry ? ' The entry is left out of the book now: this includes it again.' : ''}`
              : `Off: they get photo pages of their own, after the entry.${skippedEntry ? ' The entry is left out of the book.' : ''}`}
          </span>
        </span>
      </label>
    )
  }

  /** One day (or one part of a split day) inside the dates, as today's import shows it. */
  const groupCard = (g: PlanGroup<Picked>) => {
    const off = offGroups.has(g.key)
    const extra = undated.filter((u) => assignOf(u.key) === g.key)
    const shown = [...g.photos, ...extra]
    const adds = shown.filter(isNew).length
    const inBook = shown.filter((p) => p.same.kind === 'copy').length
    const twice = shown.filter((p) => p.same.kind === 'twin').length
    const entryOn = !!entryByDay?.get(g.day)
    const joining = joinsEntry(g.day, choices)
    return (
      <div key={g.key} className="rounded-xl border p-3 mb-3" style={{ ...card, opacity: off ? 0.55 : 1 }} data-plan-group={g.key}>
        <label className="flex items-center gap-2 mb-2 cursor-pointer">
          <input
            type="checkbox"
            checked={!off}
            onChange={() => setOffGroups((s) => {
              const n = new Set(s)
              if (n.has(g.key)) n.delete(g.key)
              else n.add(g.key)
              return n
            })}
          />
          <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{groupLabel(g, splitDays)}</span>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {adds} photo{adds === 1 ? '' : 's'}
            {inBook ? `, ${inBook} already in this book` : ''}
            {twice ? `, ${twice} picked twice` : ''}
            {perPage && !off && !joining && sizesOf(g.key).length > 1 ? `, ${sizesOf(g.key).length} pages (${sizesOf(g.key).join(', ')})` : ''}
          </span>
        </label>
        {entryOn && !off && attachToggle(g.day)}
        <PhotoGrid photos={shown} skipped={skipped} setSkipped={setSkipped} />
        <DupNotes photos={shown} />
        <SameNotes photos={shown} plannedCopy={plannedCopy} leadOn={(k) => planKeys.has(k)} />
      </div>
    )
  }

  /** One day outside the book's dates, with Include on its day (the default), Undated pile or Skip. */
  const outsideCard = (day: string) => {
    const dayGroups = groups.filter((g) => g.day === day)
    const shown = dayGroups.flatMap((g) => [...g.photos, ...undated.filter((u) => assignOf(u.key) === g.key)])
    const adds = shown.filter(isNew).length
    const choice = outsideOf(day)
    return (
      <div key={day} className="rounded-xl border p-3 mb-3" style={{ ...card, opacity: choice === 'skip' ? 0.55 : 1 }} data-outside-day={day}>
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{niceDay(day)}</span>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {adds} photo{adds === 1 ? '' : 's'}
          </span>
          <select
            value={choice}
            onChange={(e) => setOutside((o) => ({ ...o, [day]: e.target.value as OutsideChoice }))}
            className="ml-auto rounded-lg border px-2 py-1 text-xs"
            style={selectStyle}
            aria-label={`Photos taken ${niceDay(day)}`}
            data-outside-choice={day}
          >
            {OUTSIDE_CHOICES.map((c) => (
              <option key={c} value={c}>{OUTSIDE_LABEL[c]}</option>
            ))}
          </select>
        </div>
        {choice === 'include' && entryByDay?.get(day) && attachToggle(day)}
        <PhotoGrid photos={shown} skipped={skipped} setSkipped={setSkipped} />
        <DupNotes photos={shown} />
        <SameNotes photos={shown} plannedCopy={plannedCopy} leadOn={(k) => planKeys.has(k)} />
      </div>
    )
  }

  const allOutside = outsideDays.length && outsideDays.every((d) => outsideOf(d) === outsideOf(outsideDays[0])) ? outsideOf(outsideDays[0]) : ''
  const outsideCount = groups.filter((g) => !inRange(g.day, range)).reduce((n, g) => n + g.photos.length, 0)

  return (
    <div className="pb-28">
      <div className="flex items-center gap-2 mb-4">
        <button
          onClick={goBack}
          disabled={busy}
          className="p-2 -ml-2 rounded-lg cursor-pointer disabled:opacity-40"
          style={{ color: 'var(--text-secondary)' }}
          aria-label={bookPath ? 'Back to the book' : 'Back to the form'}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <h1 className="flex-1 min-w-0 text-xl font-bold truncate" style={{ fontFamily: "'Playfair Display', serif", color: 'var(--text-primary)' }}>
          {target.kind === 'book' ? 'Import photos' : createdId ? 'The new book' : 'Plan the new book'}
        </h1>
      </div>

      {target.kind === 'book' ? (
        <div className="rounded-xl border p-4 mb-4 text-xs" style={{ ...card, color: 'var(--text-secondary)' }}>
          <div className="font-semibold text-sm mb-1" style={{ color: 'var(--text-primary)' }}>{target.book.title}</div>
          {storage ? (
            <>This book's own photos use {formatBytes(storage.bytes)} of storage ({storage.files} file{storage.files === 1 ? '' : 's'}: display, print and thumbnail copies).</>
          ) : storageError ? (
            <>Could not read this book's storage use.</>
          ) : (
            <>Reading storage use...</>
          )}
          <div className="mt-1" style={{ color: 'var(--text-muted)' }}>
            Storage is shared by the whole app (journal, media and every book), and your Supabase plan sets the limit.
          </div>
          {target.entries === null && (
            <div className="mt-1" style={{ color: '#B7791F' }}>Could not read this book's journal entries, so every day gets photo pages of its own.</div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border p-4 mb-4 text-xs space-y-1" style={{ ...card, color: 'var(--text-secondary)' }} data-new-book-card>
          <div className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>{target.input.title}</div>
          <div>{target.summary}</div>
          <div data-entry-days>
            {!includeEntries ? (
              'Starts with no journal entries.'
            ) : entryDays.isError ? (
              <span style={{ color: '#E0504A' }}>
                Could not read the journal's entries in these dates.{' '}
                <button onClick={() => void entryDays.refetch()} className="underline cursor-pointer">Try again</button>
              </span>
            ) : !entryDays.data ? (
              "Reading the journal's entries in these dates..."
            ) : (
              `Includes the journal's entries: ${entryDays.data.length} in these dates.`
            )}
          </div>
          {!createdId && <div style={{ color: 'var(--text-muted)' }}>Nothing is saved until you tap Create. Back keeps your choices.</div>}
        </div>
      )}

      {error && <p className="text-xs mb-3" style={{ color: '#E0504A' }} data-flow-error>{error}</p>}

      {stage === 'pick' && (
        <div className="rounded-xl border p-5 text-center" style={card}>
          <p className="text-sm mb-1" style={{ color: 'var(--text-primary)' }}>Pick photos from this device.</p>
          <p className="text-xs mb-4" style={{ color: 'var(--text-muted)' }}>
            Each day becomes a photo page, dated from when the photo was taken. Nothing is uploaded until you check the plan and tap Import.
          </p>
          <label className="inline-block px-5 py-2.5 rounded-lg text-sm font-medium text-white cursor-pointer" style={{ backgroundColor: 'var(--accent)' }}>
            Choose photos
            <input ref={fileInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => onFiles([...(e.target.files ?? [])])} />
          </label>
        </div>
      )}

      {stage === 'reading' && (
        <Progress
          label={readCount < readTotal ? `Reading dates and sizes: ${readCount} of ${readTotal}` : 'Checking for duplicates...'}
          value={readCount}
          max={readTotal}
          indeterminate={readCount >= readTotal}
        />
      )}

      {stage === 'plan' && (
        <>
          <div className="rounded-xl border p-4 mb-4 text-xs space-y-1" style={{ ...card, color: 'var(--text-secondary)' }}>
            <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              {picked.length} photos: {datedCount} with a capture date, {undated.length} without
              {unreadable.length ? `, ${unreadable.length} this browser cannot open` : ''}
            </div>
            {hasRange && (
              <div style={{ color: 'var(--text-primary)' }} data-range-note>
                {RANGE_NOTE}
              </div>
            )}
            {dupCount > 0 && <div style={{ color: '#B7791F' }}>{dupCount} may be duplicates (marked below). They import unless you tap them to skip.</div>}
            {checkFailed && (
              <div style={{ color: '#B7791F' }}>Could not read this book's photos, so exact copies were not checked: every photo imports as new.</div>
            )}
            <label className="flex items-center gap-2 pt-2">
              <span>Pages:</span>
              <select value={gap ?? ''} onChange={(e) => setGap(e.target.value === '' ? null : Number(e.target.value))} className="rounded-lg border px-2 py-1 text-xs" style={selectStyle}>
                {GAP_OPTIONS.map((o) => (
                  <option key={o.label} value={o.value ?? ''}>{o.label}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2">
              <span>Photos per page:</span>
              <select value={perPage ?? ''} onChange={(e) => setPerPage(e.target.value === '' ? null : Number(e.target.value))} className="rounded-lg border px-2 py-1 text-xs" style={selectStyle}>
                {PER_PAGE_OPTIONS.map((o) => (
                  <option key={o.label} value={o.value ?? ''}>{o.label}</option>
                ))}
              </select>
            </label>
            <div style={{ color: 'var(--text-muted)' }}>
              {perPage === 1
                ? 'Each photo gets a page of its own, printed as a full photo.'
                : perPage
                ? `Each page above is split in capture order into pages of up to ${perPage}, as even as possible (7 at 3 per page: 3, 2, 2).`
                : 'Auto: one page per group; photos that do not fit continue on the next page.'}
              {hasEntries ? ' Photos joining a journal entry are laid out with the entry.' : ''}
            </div>
            <div style={{ color: 'var(--text-muted)' }}>
              {hasEntries
                ? "Tap a photo to skip it. On a day with a journal entry, the entry comes first, then that day's photo pages."
                : 'Tap a photo to skip it. Pages go after anything already on their day.'}
            </div>
          </div>

          {insideGroups.map(groupCard)}

          {outsideDays.length > 0 && (
            <>
              <div className="rounded-xl border p-3 mb-3" style={card} data-outside-section>
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Outside the dates ({outsideCount})</span>
                  <label className="ml-auto flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    All of them:
                    <select
                      value={allOutside}
                      onChange={(e) => {
                        const c = e.target.value as OutsideChoice
                        setOutside(Object.fromEntries(outsideDays.map((d) => [d, c])))
                      }}
                      className="rounded-lg border px-2 py-1 text-xs"
                      style={selectStyle}
                      data-outside-all
                    >
                      {allOutside === '' && <option value="">Mixed</option>}
                      {OUTSIDE_CHOICES.map((c) => (
                        <option key={c} value={c}>{OUTSIDE_LABEL[c]}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Taken before or after the book's dates. Each day gets photo pages of its own unless you send it to the Undated pile (the book's photo tray) or skip it. The book's dates stay as they are.
                </p>
              </div>
              {outsideDays.map(outsideCard)}
            </>
          )}

          {undated.length > 0 && (
            <div className="rounded-xl border p-3 mb-3" style={card}>
              <div className="text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>Undated ({undated.length})</div>
              <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
                No capture date in these files. They go to the book's photo tray to place by hand, or pick a page for each. The file date is only a hint: it is often when the photo was copied or downloaded.
              </p>
              <div className="space-y-2">
                {undated.map((u) => (
                  <div key={u.key} className="flex items-center gap-2">
                    <PhotoTile p={u} skipped={skipped} setSkipped={setSkipped} />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>{u.file.name}</div>
                      {u.hint && <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>File date {niceDay(u.hint)}</div>}
                      {u.dups.length > 0 && <div className="text-[11px]" style={{ color: '#B7791F' }}>{u.dups.map((d) => DUP_LABEL[d]).join(', ')}</div>}
                      {!isNew(u) ? (
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--accent)' }} data-same-note>
                          {sameNote(u, plannedCopy, (k) => planKeys.has(k))}
                        </div>
                      ) : (
                      <select
                        value={assignOf(u.key)}
                        onChange={(e) => setAssign((a) => ({ ...a, [u.key]: e.target.value }))}
                        className="mt-1 w-full rounded-lg border px-2 py-1 text-xs"
                        style={selectStyle}
                      >
                        <option value={TRAY}>Photo tray (place later)</option>
                        {groups.map((g) => (
                          <option key={g.key} value={g.key}>
                            {groupLabel(g, splitDays)}{u.hint === g.day ? ' (file date)' : ''}{!inRange(g.day, range) ? ' (outside the dates)' : ''}
                          </option>
                        ))}
                      </select>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {unreadable.length > 0 && (
            <div className="rounded-xl border p-3 mb-3 text-xs" style={{ ...card, color: 'var(--text-secondary)' }}>
              <div className="font-medium mb-1" style={{ color: 'var(--text-primary)' }}>Cannot open ({unreadable.length})</div>
              This browser could not read {unreadable.length === 1 ? 'this file' : 'these files'}, so {unreadable.length === 1 ? 'it is' : 'they are'} left out:{' '}
              {unreadable.map((u) => u.file.name).join(', ')}. HEIC photos open in Safari; elsewhere, export them as JPEG first.
            </div>
          )}

          <div className="fixed left-0 right-0 bottom-0 z-30 border-t px-4 py-3" style={{ ...card, paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
            <div className="max-w-2xl mx-auto">
              <div className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }} data-plan-line>
                {isNewBook
                  ? newBookPlanLine({ attached: attachCount, entries: plan.attach.length, pagePhotos: pagePhotoCount, pages: plan.pages.length, tray: plan.tray.length, twice: twiceCount })
                  : planLine({ photos: plan.photos.length, pages: plan.pages.length, tray: plan.tray.length, copies: copyCounts, twice: twiceCount, attached: attachCount, entries: plan.attach.length })}
                {plan.photos.length ? ` About ${formatBytes(estimate)} of storage.` : ''}
              </div>
              {large && (
                <label className="flex items-start gap-2 text-xs mb-2 cursor-pointer" style={{ color: '#B7791F' }}>
                  <input type="checkbox" checked={largeOk} onChange={(e) => setLargeOk(e.target.checked)} className="mt-0.5" />
                  <span>
                    This is a large import ({plan.photos.length} photos, about {formatBytes(estimate)}). Keep this screen open until it finishes. Import anyway?
                  </span>
                </label>
              )}
              <div className="flex gap-2">
                {target.kind === 'new' ? (
                  <button onClick={target.onBack} className="px-4 py-2.5 rounded-lg border text-sm cursor-pointer" style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }} data-plan-back>
                    Back
                  </button>
                ) : (
                  <button onClick={reset} className="px-4 py-2.5 rounded-lg border text-sm cursor-pointer" style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }}>
                    Start over
                  </button>
                )}
                <button
                  onClick={start}
                  disabled={isNewBook ? !entriesReady || (large && !largeOk) : (plan.photos.length === 0 && toFill.length === 0) || (large && !largeOk)}
                  className="flex-1 py-2.5 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)' }}
                  data-import-go
                >
                  {isNewBook
                    ? plan.photos.length
                      ? `Create book and import ${plan.photos.length} photo${plan.photos.length === 1 ? '' : 's'}`
                      : 'Create the book'
                    : plan.photos.length
                    ? `Import ${plan.photos.length} photo${plan.photos.length === 1 ? '' : 's'}`
                    : toFill.length
                    ? `Update ${toFill.length} photo${toFill.length === 1 ? '' : 's'} already in this book`
                    : 'Nothing to import'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {stage === 'creating' && (
        <div className="rounded-xl border p-4" style={card}>
          <Progress label="Making the book and drafting its journal entries..." value={0} max={1} indeterminate />
        </div>
      )}

      {(stage === 'uploading' || stage === 'finishing') && (
        <div className="rounded-xl border p-4" style={card}>
          <Progress
            label={
              stage === 'finishing'
                ? 'Making the pages...'
                : fillTotal
                ? `Updating photos already in this book: ${fillCount} of ${fillTotal}`
                : `${doneCount} of ${total} uploaded${cancelling ? '. Stopping after the photos in progress...' : ''}`
            }
            value={fillTotal ? fillCount : doneCount}
            max={fillTotal || total}
          />
          <p className="text-xs mt-2 mb-3" style={{ color: 'var(--text-muted)' }}>
            Keep this screen open. Each photo is saved with a print copy and a thumbnail, three at a time.
          </p>
          {stage === 'uploading' && (
            <button
              onClick={() => {
                cancel.current = true
                setCancelling(true)
              }}
              disabled={cancelling}
              className="px-4 py-2 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
              data-import-cancel
            >
              Cancel
            </button>
          )}
        </div>
      )}

      {stage === 'review-failures' && (
        <div className="rounded-xl border p-4" style={card}>
          <p className="text-sm mb-1" style={{ color: 'var(--text-primary)' }}>
            {doneCount} of {total} uploaded. {failedKeys.length} failed after three tries.
          </p>
          <p className="text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>{failedNames.join(', ')}</p>
          {lastError.current && <p className="text-[11px] mb-3" style={{ color: 'var(--text-muted)' }}>Last error: {lastError.current}</p>}
          <div className="flex gap-2">
            <button
              onClick={() => void upload(picked.filter((p) => failedKeys.includes(p.key)))}
              className="flex-1 py-2.5 rounded-lg text-sm font-medium text-white cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Retry {failedKeys.length}
            </button>
            <button
              onClick={() => void finish(false)}
              className="flex-1 py-2.5 rounded-lg border text-sm cursor-pointer"
              style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
            >
              Continue without them
            </button>
          </div>
        </div>
      )}

      {stage === 'finished' && (
        <div className="rounded-xl border p-4" style={card}>
          {removed ? (
            <>
              <p className="text-sm mb-1" style={{ color: 'var(--text-primary)' }} data-removed-line>
                {isNewBook
                  ? "Removed. The imported photos and their pages are gone, and the journal entries' pages are as they were. The book stays."
                  : 'Removed. The imported photos and their pages are gone.'}
              </p>
              {doneStatuses.some((s) => s === 'time' || s === 'details') && (
                <p className="text-xs mb-3" style={{ color: 'var(--text-secondary)' }}>Times and details added to photos already in this book stay.</p>
              )}
            </>
          ) : (
            <>
              <p className="text-sm mb-1" style={{ color: 'var(--text-primary)' }} data-done-line>
                {isNewBook
                  ? newBookDoneLine({
                      attached: made?.attached ?? 0,
                      entries: made?.entries ?? 0,
                      pagePhotos: made?.pagePhotos ?? 0,
                      pages: madeItems.length,
                      tray: made?.tray ?? 0,
                      twice: doneStatuses.filter((s) => s === 'twice').length,
                      cancelled,
                    })
                  : doneLine({
                      imported: importedCount,
                      pages: madeItems.length,
                      cancelled,
                      attached: made?.attached ?? 0,
                      entries: made?.entries ?? 0,
                      pagePhotos: made?.pagePhotos ?? 0,
                      copies: {
                        time: doneCopies.filter((s) => s === 'time').length,
                        details: doneCopies.filter((s) => s === 'details').length,
                        nothing: doneCopies.filter((s) => s === 'nothing').length,
                        failed: doneCopies.filter((s) => s === 'failed').length,
                      },
                      twice: doneStatuses.filter((s) => s === 'twice').length,
                    })}
              </p>
              {plan.tray.some((p) => uploaded.current.has(p.key)) && (
                <p className="text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Undated photos are in the photo tray of any page's editor (Book photos).
                </p>
              )}
              {failedKeys.length > 0 && !cancelled && (
                <p className="text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>Left out after failing: {failedNames.join(', ')}</p>
              )}
              <StatusList rows={picked.map((p, i) => ({ p, status: doneStatuses[i] }))} />
            </>
          )}
          <div className="flex gap-2 mt-3">
            {cancelled && !removed && importedCount > 0 && (
              <button
                onClick={removeThese}
                disabled={removing || deleting}
                className="flex-1 py-2.5 rounded-lg border text-sm cursor-pointer disabled:opacity-50"
                style={{ borderColor: 'var(--border-card)', color: '#E0504A' }}
                data-remove-these
              >
                {removing ? 'Removing...' : 'Remove these'}
              </button>
            )}
            <button
              onClick={() => bookPath && navigate(bookPath)}
              disabled={removing || deleting}
              className="flex-1 py-2.5 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Back to the book
            </button>
          </div>
          {isNewBook && cancelled && (
            <div className="mt-3 pt-3 border-t text-xs" style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }}>
              {!confirmDelete ? (
                <button onClick={() => setConfirmDelete(true)} disabled={removing || deleting} className="cursor-pointer disabled:opacity-50" style={{ color: '#E0504A' }} data-delete-new-book>
                  Delete the new book
                </button>
              ) : (
                <div className="space-y-2">
                  <p>Delete the new book with its pages and the photos imported so far, as if it was never made? The journal is not touched.</p>
                  <div className="flex gap-2">
                    <button
                      onClick={deleteNewBook}
                      disabled={deleting}
                      className="flex-1 py-2 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-50"
                      style={{ backgroundColor: '#E0504A' }}
                      data-delete-confirm
                    >
                      {deleting ? 'Deleting...' : 'Delete the book'}
                    </button>
                    <button
                      onClick={() => setConfirmDelete(false)}
                      disabled={deleting}
                      className="flex-1 py-2 rounded-lg border text-sm cursor-pointer disabled:opacity-50"
                      style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                    >
                      Keep it
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          {!removing && !deleting && (
            <button
              onClick={() => (target.kind === 'new' ? bookPath && navigate(`${bookPath}/import`) : reset())}
              className="mt-3 text-xs cursor-pointer block"
              style={{ color: 'var(--accent)' }}
            >
              Import more photos
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Progress({ label, value, max, indeterminate }: { label: string; value: number; max: number; indeterminate?: boolean }) {
  const pct = max ? Math.round((value / max) * 100) : 0
  return (
    <div>
      <div className="h-2 rounded-full overflow-hidden mb-1.5" style={{ backgroundColor: 'var(--border-card)' }}>
        <div
          className={`h-full rounded-full transition-all ${indeterminate ? 'animate-pulse' : ''}`}
          style={{ width: indeterminate ? '100%' : `${pct}%`, backgroundColor: 'var(--accent)', opacity: indeterminate ? 0.5 : 1 }}
        />
      </div>
      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>{label}</div>
    </div>
  )
}

function PhotoGrid({ photos, skipped, setSkipped }: { photos: Picked[]; skipped: Set<string>; setSkipped: (f: (s: Set<string>) => Set<string>) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {photos.map((p) => (
        <PhotoTile key={p.key} p={p} skipped={skipped} setSkipped={setSkipped} />
      ))}
    </div>
  )
}

/** What happens to a photo already in this book, or picked twice, in words. */
function sameNote(p: Picked, plannedCopy: (p: Picked) => CopyStatus, leadOn: (key: string) => boolean): string {
  if (p.same.kind === 'copy') return `In this book. ${COPY_PLAN_NOTE[plannedCopy(p)]}`
  if (p.same.kind === 'twin') return leadOn(p.same.lead) ? 'Picked twice, added once.' : 'Picked twice.'
  return ''
}

function SameNotes({ photos, plannedCopy, leadOn }: { photos: Picked[]; plannedCopy: (p: Picked) => CopyStatus; leadOn: (key: string) => boolean }) {
  const same = photos.filter((p) => p.same.kind !== 'new')
  if (same.length === 0) return null
  return (
    <div className="mt-2 space-y-0.5">
      {same.map((p) => (
        <div key={p.key} className="text-[11px] truncate" style={{ color: 'var(--accent)' }} data-same-note>
          {p.file.name}: {sameNote(p, plannedCopy, leadOn)}
        </div>
      ))}
    </div>
  )
}

const STATUS_COLOR: Record<ImportStatus, string> = {
  added: 'var(--text-primary)',
  time: 'var(--accent)',
  details: 'var(--accent)',
  nothing: 'var(--text-muted)',
  twice: 'var(--text-muted)',
  skipped: 'var(--text-muted)',
  cancelled: 'var(--text-muted)',
  unreadable: '#B23A35',
  failed: '#B23A35',
}

/** Every picked photo and what became of it. */
function StatusList({ rows }: { rows: { p: Picked; status: ImportStatus }[] }) {
  if (rows.length === 0) return null
  return (
    <div className="mt-3 pt-2 border-t" style={{ borderColor: 'var(--border-card)' }}>
      <div className="text-xs font-medium mb-1.5" style={{ color: 'var(--text-primary)' }}>
        Each photo
      </div>
      <ul className="space-y-1 max-h-80 overflow-y-auto" data-import-list>
        {rows.map(({ p, status }) => (
          <li key={p.key} className="flex items-center gap-2 text-xs" data-import-status={status}>
            <span className="flex-shrink-0 rounded overflow-hidden" style={{ width: 28, height: 28, backgroundColor: 'var(--border-card)' }}>
              {p.preview && <img src={p.preview} alt="" decoding="async" className="w-full h-full object-cover" />}
            </span>
            <span className="flex-1 min-w-0 truncate" style={{ color: 'var(--text-secondary)' }}>
              {p.file.name}
            </span>
            <span className="text-right" style={{ color: STATUS_COLOR[status] }}>
              {IMPORT_STATUS_LABEL[status]}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Why photos on a page were flagged, in words (the tile badge has no room, and phones show no tooltip). */
function DupNotes({ photos }: { photos: Picked[] }) {
  const flagged = photos.filter((p) => p.dups.length > 0)
  if (flagged.length === 0) return null
  return (
    <div className="mt-2 space-y-0.5">
      {flagged.map((p) => (
        <div key={p.key} className="text-[11px] truncate" style={{ color: '#B7791F' }}>
          {p.file.name}: {p.dups.map((d) => DUP_LABEL[d]).join(', ')}
        </div>
      ))}
    </div>
  )
}

function PhotoTile({ p, skipped, setSkipped }: { p: Picked; skipped: Set<string>; setSkipped: (f: (s: Set<string>) => Set<string>) => void }) {
  // Already in this book, or picked twice: never imported again, so not a toggle.
  if (p.same.kind !== 'new') {
    const what = p.same.kind === 'copy' ? 'Already in this book' : 'Picked twice'
    return (
      <div
        title={`${p.file.name}\n${what}`}
        aria-label={`${p.file.name}, ${what}`}
        className="relative flex-shrink-0 rounded-md overflow-hidden"
        style={{ width: 64, height: 64, backgroundColor: 'var(--border-card)' }}
        data-same={p.same.kind}
      >
        {p.preview && <img src={p.preview} alt="" decoding="async" className="w-full h-full object-cover" style={{ opacity: 0.4 }} />}
        <span className="absolute top-0.5 right-0.5 px-1 rounded text-[9px] font-semibold text-white" style={{ backgroundColor: 'var(--accent)' }}>
          {p.same.kind === 'copy' ? 'In book' : 'Twice'}
        </span>
      </div>
    )
  }
  const off = skipped.has(p.key)
  const title = [p.file.name, p.takenAt ? `Taken ${p.takenAt.replace('T', ' ')}` : null, ...p.dups.map((d) => DUP_LABEL[d])].filter(Boolean).join('\n')
  return (
    <button
      onClick={() => setSkipped((s) => {
        const n = new Set(s)
        if (n.has(p.key)) n.delete(p.key)
        else n.add(p.key)
        return n
      })}
      title={title}
      className="relative flex-shrink-0 rounded-md overflow-hidden cursor-pointer"
      style={{ width: 64, height: 64, backgroundColor: 'var(--border-card)' }}
      aria-label={`${p.file.name}${off ? ', skipped' : ''}${p.dups.length ? `, ${p.dups.map((d) => DUP_LABEL[d]).join(', ')}` : ''}`}
    >
      {p.preview && <img src={p.preview} alt="" decoding="async" className="w-full h-full object-cover" style={{ opacity: off ? 0.3 : 1 }} />}
      {p.dups.length > 0 && (
        <span
          className="absolute top-0.5 right-0.5 px-1 rounded text-[9px] font-semibold"
          style={{ backgroundColor: '#F6C343', color: '#3B2F05' }}
        >
          {p.dups.includes('journal') && p.dups.length === 1 ? 'Journal?' : 'Dup?'}
        </span>
      )}
      {off && (
        <span className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          Skip
        </span>
      )}
    </button>
  )
}
