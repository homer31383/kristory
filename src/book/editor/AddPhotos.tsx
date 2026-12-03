import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getStorageUrl, photoThumbUrl } from '../../lib/helpers'
import { useUser } from '../../hooks/useUser'
import { useAudienceWrites, useBookAudiences } from '../../hooks/useBookAudiences'
import { useSnapshotFirst, useSnapshotWrites } from '../../hooks/useBookSnapshots'
import type { Book, BookImportBatch, BookItem, BookPhotoRow } from '../../types'
import type { BookPhoto } from '../model'
import { bookPhotoKey } from '../model'
import type { CoverData } from '../layouts'
import type { Pagination } from '../paginate'
import { ScaledPage } from '../ScaledPage'
import { paginateItems, viewsFor, type SimulateParts } from '../simulate'
import { coverPhotos } from '../cover'
import { sortAudiences, tagRowsToAdd, tagsByPhoto } from '../audiences'
import {
  batchTrayIds,
  checkLine,
  countChecks,
  defaultBatchName,
  newTrayRows,
  photosOnly,
  placementLine,
  planPlacement,
  type FileCheck,
  type OddPages,
  type PlacementPlan,
} from '../addPhotos'
import {
  batchesKey,
  batchesReady,
  checkPicked,
  clearRun,
  createBatch,
  fetchBatches,
  fetchBookFacts,
  fetchUsedJournal,
  readFiles,
  retryFailed,
  runCounts,
  setLeftOut,
  startUploads,
  subscribeUploads,
  undoPlacement,
  uploadRun,
  uploadsVersion,
  writePlacement,
  type PickedFile,
  type PlacementDone,
  type UploadStatus,
} from '../addPhotosData'
import { SnapshotFirst } from './Snapshots'
import type { PanelUndo } from './panelUndo'

/**
 * "Add photos" (a view of the Preview's panel, like Tag photos): photos from
 * the computer or the phone into the book's photo tray, checked against the
 * whole book first, then, as a second step that is asked for, placed on
 * their days with a preview of exactly which pages change. The rules are in
 * addPhotos.ts, the writes in addPhotosData.ts.
 */

const TAP = 44
const muted = { color: 'var(--text-secondary)' }
const card = { background: 'var(--bg-card)', border: '1px solid var(--border-card)' }
const button = 'px-3 rounded-lg border text-sm font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'
const buttonStyle = { minHeight: TAP, borderColor: 'var(--border-card)', color: 'var(--text-primary)', background: 'var(--bg-card)' }
const primary = { minHeight: TAP, borderColor: 'var(--accent)', color: '#fff', background: 'var(--accent)' }
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const THUMB = 104

function useBatches(bookId: string) {
  return useQuery({ queryKey: batchesKey(bookId), queryFn: () => fetchBatches(bookId), staleTime: 0, retry: false })
}

function useUploads(bookId: string) {
  useSyncExternalStore(subscribeUploads, uploadsVersion)
  return uploadRun(bookId)
}

const STATUS_LABEL: Record<UploadStatus, string> = {
  waiting: 'Waiting',
  uploading: 'Uploading...',
  added: 'Added to the tray',
  failed: 'Failed',
  filled: 'Already in the book: details added',
  'in-book': 'Already in the book',
  skipped: 'Skipped: probably already in the book',
  twice: 'Picked twice: added once',
}

const shortDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

function batchDate(b: BookImportBatch): string {
  return new Date(b.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export interface AddPhotosProps {
  book: Book
  items: BookItem[]
  bookPhotos: BookPhotoRow[]
  photoById: Map<string, BookPhoto>
  /** The parts the book is laid out from, to preview a placement (null until loaded). */
  parts: SimulateParts | null
  /** The book as it prints now (the master). */
  pagination: Pagination | null
  dayOfItem: Map<string, string>
  cover: CoverData
  /** Previewing a version: placing is blocked (photos can still go to the tray). */
  blocked: boolean
  onMaster: () => void
  onGo: (page: number) => void
  onTagPhotos: (filter: string) => void
  onUndoable: (u: PanelUndo) => void
}

type Stage =
  | { kind: 'pick' }
  | { kind: 'reading'; done: number; total: number }
  | { kind: 'checked'; picked: PickedFile[]; checks: Map<string, FileCheck>; ignored: number; journalThumb: Map<string, string> }
  | { kind: 'place'; scope: string }

export function AddPhotosPanel(props: AddPhotosProps) {
  const { book, items, bookPhotos } = props
  const qc = useQueryClient()
  const { user } = useUser()
  const userId = user?.id ?? null
  const batchesQ = useBatches(book.id)
  const ready = useQuery({ queryKey: ['book-import-batches-ready', book.id], queryFn: () => batchesReady(book.id), staleTime: 60_000 })
  const run = useUploads(book.id)
  const [stage, setStage] = useState<Stage>({ kind: 'pick' })
  const [name, setName] = useState(() => defaultBatchName(new Date()))
  const [anyway, setAnyway] = useState<Set<string>>(() => new Set())
  const [note, setNote] = useState<string | null>(null)
  const filesInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const fine = useMemo(() => typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches, [])

  const refreshPhotos = () => {
    void qc.invalidateQueries({ queryKey: ['book-photos', book.id] })
    void qc.invalidateQueries({ queryKey: batchesKey(book.id) })
    void qc.invalidateQueries({ queryKey: ['book-photo-faces'] })
  }

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const all = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (all.length === 0) return
    setNote(null)
    const { photos, ignored } = photosOnly(all)
    if (photos.length === 0) return setNote(`No photos there: ${plural(ignored, 'file')} ignored (not photos).`)
    setStage({ kind: 'reading', done: 0, total: photos.length })
    try {
      const [picked, rows, journal] = await Promise.all([
        readFiles(photos, (done, total) => setStage({ kind: 'reading', done, total })),
        fetchBookFacts(book.id),
        fetchUsedJournal(items, [book.cover_choice?.photo_id, book.cover_choice?.back_photo_id]),
      ])
      const checks = checkPicked(picked, rows, journal, book.id)
      setAnyway(new Set())
      setStage({ kind: 'checked', picked, checks, ignored, journalThumb: new Map(journal.map((j) => [j.id, getStorageUrl(j.thumb)])) })
    } catch (err) {
      setStage({ kind: 'pick' })
      setNote((err as { message?: string })?.message ?? 'Could not read the book’s photos, so nothing was checked.')
    }
  }

  const start = async () => {
    if (stage.kind !== 'checked') return
    setNote(null)
    try {
      const batch = await createBatch(book.id, name, userId)
      startUploads({ bookId: book.id, batch, picked: stage.picked, checks: stage.checks, addAnyway: anyway, userId, ignored: stage.ignored, onDone: refreshPhotos, faceCrops: !!book.face_crops })
      setStage({ kind: 'pick' })
      setName(defaultBatchName(new Date()))
      void qc.invalidateQueries({ queryKey: batchesKey(book.id) })
    } catch (err) {
      setNote((err as { message?: string })?.message ?? 'Could not start.')
    }
  }

  if (ready.data === false) {
    return (
      <div data-add-photos className="text-sm space-y-2">
        <p>Adding photos to the tray needs the database change 057 (import batches). Run supabase/migrations/057_book_import_batches.sql in the Supabase SQL Editor, then reload.</p>
        <p className="text-xs" style={muted}>Import photos (from the review page) still works without it.</p>
      </div>
    )
  }

  if (stage.kind === 'place') return <PlaceView {...props} scope={stage.scope} onBack={() => setStage({ kind: 'pick' })} />

  const batches = batchesQ.data ?? []
  const fresh = newTrayRows(bookPhotos, items)
  const leftOut = bookPhotos.filter((r) => r.left_out)

  return (
    <div data-add-photos className="space-y-4">
      <input ref={filesInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void onPick(e)} data-add-files />
      <input
        ref={folderInput}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => void onPick(e)}
        data-add-folder
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
      />

      {stage.kind === 'pick' && (
        <section style={card} className="rounded-xl p-3 space-y-2">
          <p className="text-xs" style={muted}>
            Photos go to the book’s photo tray as New. No page changes until you place them. Each one is checked against every photo the book already has first.
          </p>
          <label className="text-[11px] flex flex-col" style={muted}>
            Name of this batch
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              className="px-2 rounded-lg border text-sm"
              style={{ minHeight: TAP, borderColor: 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)' }}
              data-add-batch-name
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => filesInput.current?.click()} className={`${button} flex-1`} style={primary} data-add-choose>
              Choose photos
            </button>
            {fine && (
              <button onClick={() => folderInput.current?.click()} className={`${button} flex-1`} style={buttonStyle} data-add-choose-folder>
                Choose a folder
              </button>
            )}
          </div>
          {fine && (
            <p className="text-[11px]" style={muted}>
              A folder brings in every photo in it and in its subfolders; other files are ignored.
            </p>
          )}
        </section>
      )}

      {stage.kind === 'reading' && (
        <section style={card} className="rounded-xl p-3" data-add-reading>
          <p className="text-sm">
            Checking {stage.done} of {stage.total} against the book...
          </p>
        </section>
      )}

      {stage.kind === 'checked' && <CheckedView {...props} stage={stage} anyway={anyway} setAnyway={setAnyway} onCancel={() => setStage({ kind: 'pick' })} onStart={() => void start()} />}

      {note && (
        <p className="text-xs" style={{ color: 'var(--text-primary)' }} data-add-note>
          {note}
        </p>
      )}

      {run && <RunView {...props} onPlace={(scope) => setStage({ kind: 'place', scope })} refresh={refreshPhotos} />}

      <section data-add-tray>
        <h3 className="text-sm font-semibold mb-1">New in the tray ({fresh.length})</h3>
        {fresh.length === 0 && (
          <p className="text-xs" style={muted}>
            No new photos waiting. Photos you add here wait in the tray until you place them.
          </p>
        )}
        {fresh.length > 0 && (
          <button onClick={() => setStage({ kind: 'place', scope: 'all' })} className={`${button} w-full mb-2`} style={primary} data-place-open>
            Place new photos on their days ({fresh.length})
          </button>
        )}
        <ul className="space-y-2">
          {batches.map((b) => (
            <BatchRow key={b.id} {...props} batch={b} onPlace={() => setStage({ kind: 'place', scope: b.id })} />
          ))}
        </ul>
        {leftOut.length > 0 && (
          <div className="mt-2 flex items-center gap-2">
            <span className="text-xs flex-1" style={muted}>
              {plural(leftOut.length, 'photo')} left out of the book (kept, not offered).
            </span>
            <button onClick={() => props.onTagPhotos('left')} className={button} style={buttonStyle} data-add-show-left>
              Show
            </button>
          </div>
        )}
      </section>
    </div>
  )
}

function CheckedView({
  stage,
  anyway,
  setAnyway,
  onCancel,
  onStart,
  photoById,
}: AddPhotosProps & {
  stage: Extract<Stage, { kind: 'checked' }>
  anyway: Set<string>
  setAnyway: (s: Set<string>) => void
  onCancel: () => void
  onStart: () => void
}) {
  const counts = countChecks(stage.checks)
  const unreadable = stage.picked.filter((p) => p.unreadable)
  const probable = stage.picked.filter((p) => stage.checks.get(p.key)?.kind === 'probable')
  const inBook = stage.picked.filter((p) => stage.checks.get(p.key)?.kind === 'in-book')
  const fills = inBook.filter((p) => {
    const c = stage.checks.get(p.key)
    return c?.kind === 'in-book' && c.fills.length > 0
  }).length
  const toAdd = counts.fresh + anyway.size
  const [urls, setUrls] = useState<Map<string, string>>(() => new Map())
  useEffect(() => {
    const m = new Map(probable.map((p) => [p.key, URL.createObjectURL(p.file)]))
    setUrls(m)
    return () => {
      for (const u of m.values()) URL.revokeObjectURL(u)
    }
    // The picked files of this check only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage])
  return (
    <section style={card} className="rounded-xl p-3 space-y-3" data-add-summary>
      <p className="text-sm font-semibold" data-add-summary-line>
        {checkLine(counts, stage.ignored)}
      </p>
      {counts.inBook > 0 && (
        <p className="text-xs" style={muted}>
          Already in the book: not uploaded again.{fills ? ` ${plural(fills, 'of them gets', 'of them get')} missing details (camera time, size, name) filled in.` : ''}
        </p>
      )}
      {unreadable.length > 0 && (
        <p className="text-xs" style={muted}>
          {plural(unreadable.length, 'photo')} this browser cannot read (HEIC outside Safari, for example) and cannot be added.
        </p>
      )}
      {probable.length > 0 && (
        <div data-add-probable>
          <p className="text-xs font-medium mb-1">Probably already in the book ({probable.length}): skipped unless ticked</p>
          <p className="text-[11px] mb-2" style={muted}>
            Same capture time to the second and the same size as a photo the book has (a re-export, say).
          </p>
          <ul className="space-y-2">
            {probable.map((p) => {
              const c = stage.checks.get(p.key)
              if (c?.kind !== 'probable') return null
              const have = photoById.get(c.match.key)
              const src = have ? photoThumbUrl(have) : stage.journalThumb.get(c.match.key)
              const on = anyway.has(p.key)
              return (
                <li key={p.key} className="flex items-center gap-2" data-add-probable-row={p.key}>
                  <figure className="text-center">
                    {urls.get(p.key) && <img src={urls.get(p.key)} alt="" className="rounded object-cover" style={{ width: 56, height: 56 }} />}
                    <figcaption className="text-[10px]" style={muted}>
                      Yours
                    </figcaption>
                  </figure>
                  <figure className="text-center">
                    {src && <img src={src} alt="" className="rounded object-cover" style={{ width: 56, height: 56 }} data-add-existing-thumb />}
                    <figcaption className="text-[10px]" style={muted}>
                      {c.match.journal ? 'In the journal' : 'In the book'}
                    </figcaption>
                  </figure>
                  <span className="text-xs flex-1 min-w-0 truncate" title={p.label}>
                    {p.label}
                  </span>
                  <label className="flex items-center gap-1.5 text-xs cursor-pointer flex-shrink-0" style={{ minHeight: TAP }}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => {
                        const next = new Set(anyway)
                        if (on) next.delete(p.key)
                        else next.add(p.key)
                        setAnyway(next)
                      }}
                      style={{ width: 20, height: 20 }}
                      data-add-anyway
                    />
                    Add it anyway
                  </label>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      <div className="flex gap-2">
        <button onClick={onStart} disabled={toAdd === 0 && counts.inBook === 0} className={`${button} flex-1`} style={primary} data-add-start>
          {toAdd > 0 ? `Add ${plural(toAdd, 'photo')} to the tray` : counts.inBook > 0 ? 'Fill in details only' : 'Nothing to add'}
        </button>
        <button onClick={onCancel} className={button} style={buttonStyle} data-add-cancel>
          Cancel
        </button>
      </div>
    </section>
  )
}

function RunView({ book, items, bookPhotos, onPlace, refresh, onTagPhotos, onUndoable }: AddPhotosProps & { onPlace: (scope: string) => void; refresh: () => void }) {
  const run = useUploads(book.id)!
  const { user } = useUser()
  const c = runCounts(run)

  const finished = !run.running
  const added = run.rows.filter((r) => r.status === 'added' && r.row).map((r) => r.row!)
  const { audiences, photoTags } = useBookAudiences(book.id)
  const writes = useAudienceWrites(book.id)
  const list = sortAudiences(audiences)
  const [tagNote, setTagNote] = useState<string | null>(null)
  const tagBatch = async (audienceId: string) => {
    const a = list.find((x) => x.id === audienceId)
    if (!a) return
    const rows = tagRowsToAdd(book.id, audienceId, added.map((r) => bookPhotoKey(r.id)), tagsByPhoto(photoTags), writes.userId)
    try {
      await writes.addTags(rows)
      setTagNote(`Tagged ${plural(rows.length, 'photo')} of this batch for ${a.name}.`)
      onUndoable({ message: `Tagged ${plural(rows.length, 'photo')} for ${a.name}.`, run: () => writes.removeTags(rows) })
    } catch (e) {
      setTagNote((e as { message?: string })?.message ?? 'Could not tag.')
    }
  }
  const doneLine = [
    `Added ${plural(c.added, 'photo')} to the tray as New ("${run.batch.name}").`,
    c.filled + c['in-book'] ? `${c.filled + c['in-book']} already in the book${c.filled ? ` (${c.filled} got missing details)` : ''}.` : '',
    c.skipped ? `${c.skipped} skipped as probably already in the book.` : '',
    c.twice ? `${c.twice} picked twice, added once.` : '',
    c.failed ? `${c.failed} failed.` : '',
    run.unreadable ? `${run.unreadable} could not be read.` : '',
    run.ignored ? `${run.ignored} ignored (not photos).` : '',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <section style={card} className="rounded-xl p-3 space-y-2" data-add-progress>
      <div className="flex items-center gap-2">
        <p className="text-sm font-semibold flex-1" data-add-progress-line>
          {finished
            ? 'Done'
            : c.waiting + c.uploading > 0 || !run.faces || run.faces.state === 'waiting'
              ? `Uploading: ${c.added + c.failed} of ${c.added + c.failed + c.waiting + c.uploading}`
              : run.faces.state === 'loading'
                ? 'Loading the face finder...'
                : `Finding faces: ${run.faces.done + run.faces.failed} of ${run.faces.total}`}{' '}
          · {run.batch.name}
        </p>
      </div>
      {run.faces && (
        <p className="text-[11px]" style={muted} data-add-faces>
          {run.faces.state === 'error'
            ? run.faces.message
            : run.faces.state === 'done'
              ? `Center crops on faces: ${plural(run.faces.done, 'new photo')} checked for faces, ${run.faces.withFaces ?? 0} with faces${run.faces.failed ? `; ${run.faces.failed} could not be checked (Find faces in book settings can try again)` : ''}.`
              : 'Center crops on faces is on: each new photo is checked for faces on this device after it uploads.'}
        </p>
      )}
      {!finished && (
        <p className="text-[11px]" style={muted}>
          Uploads keep going while you work on the book. Keep this tab open until they finish.
        </p>
      )}
      <ul className="text-xs space-y-0.5 overflow-y-auto" style={{ maxHeight: 180 }} data-add-progress-list>
        {run.rows.map((r) => (
          <li key={r.key} className="flex gap-2" data-add-row={r.status}>
            <span className="flex-1 min-w-0 truncate" title={r.label}>
              {r.label}
            </span>
            <span style={{ color: r.status === 'failed' ? '#C0392B' : 'var(--text-secondary)' }} title={r.error}>
              {STATUS_LABEL[r.status]}
            </span>
          </li>
        ))}
      </ul>
      {finished && (
        <div className="space-y-2" data-add-done>
          <p className="text-sm" data-add-done-line>
            {doneLine}
          </p>
          {c.failed > 0 && (
            <button onClick={() => void retryFailed(book.id, user?.id ?? null, refresh)} className={`${button} w-full`} style={buttonStyle} data-add-retry>
              Try the {plural(c.failed, 'failed photo')} again
            </button>
          )}
          {added.length > 0 && (
            <div data-add-tag-batch>
              <p className="text-xs" style={muted}>
                New photos are for everyone (untagged). Tag the whole batch for an audience:
              </p>
              {list.length === 0 ? (
                <button onClick={() => onTagPhotos(`batch:${run.batch.id}`)} className={`${button} mt-1`} style={buttonStyle}>
                  Set up audiences in Tag photos
                </button>
              ) : (
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {list.map((a) => (
                    <button key={a.id} onClick={() => void tagBatch(a.id)} className="px-3 rounded-full border text-xs cursor-pointer inline-flex items-center gap-1.5" style={{ minHeight: TAP, borderColor: a.color }} data-add-tag-audience={a.id}>
                      <span style={{ width: 10, height: 10, borderRadius: 5, background: a.color }} />
                      {a.name}
                    </button>
                  ))}
                </div>
              )}
              {tagNote && <p className="text-[11px] mt-1">{tagNote}</p>}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {added.length > 0 && newTrayRows(bookPhotos, items).some((r) => r.import_batch_id === run.batch.id) && (
              <button onClick={() => onPlace(run.batch.id)} className={`${button} flex-1`} style={primary} data-add-place-batch>
                Place these on their days
              </button>
            )}
            <button onClick={() => clearRun(book.id)} className={button} style={buttonStyle} data-add-close-run>
              Close
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function BatchRow({ book, items, bookPhotos, batch, onPlace, onTagPhotos, onUndoable }: AddPhotosProps & { batch: BookImportBatch; onPlace: () => void }) {
  const qc = useQueryClient()
  const mine = bookPhotos.filter((r) => r.import_batch_id === batch.id)
  const fresh = newTrayRows(mine, items)
  const { ids, placed } = batchTrayIds(batch.id, bookPhotos, items)
  const left = mine.filter((r) => r.left_out).length
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  if (mine.length === 0) return null
  const remove = async () => {
    setBusy(true)
    try {
      await setLeftOut(book.id, ids, true)
      void qc.invalidateQueries({ queryKey: ['book-photos', book.id] })
      onUndoable({
        message: `Left out ${plural(ids.length, 'photo')} of "${batch.name}".`,
        run: async () => {
          await setLeftOut(book.id, ids, false)
          void qc.invalidateQueries({ queryKey: ['book-photos', book.id] })
        },
      })
      setConfirm(false)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li style={card} className="rounded-xl p-3" data-add-batch={batch.id}>
      <div className="flex items-baseline gap-2">
        <span className="text-sm font-medium flex-1 min-w-0 truncate">{batch.name}</span>
        <span className="text-[11px]" style={muted}>
          {batchDate(batch)}
        </span>
      </div>
      <p className="text-xs mb-2" style={muted}>
        {plural(mine.length, 'photo')}: {fresh.length} new in the tray, {placed} on pages{left ? `, ${left} left out` : ''}.
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button onClick={onPlace} disabled={fresh.length === 0} className={button} style={buttonStyle} data-add-batch-place>
          Place on their days
        </button>
        <button onClick={() => onTagPhotos(`batch:${batch.id}`)} className={button} style={buttonStyle} data-add-batch-select>
          Select photos
        </button>
        <button onClick={() => setConfirm(true)} disabled={ids.length === 0} className={button} style={buttonStyle} data-add-batch-remove>
          Remove this import batch from the book
        </button>
      </div>
      {confirm && (
        <div className="mt-2 text-xs space-y-1.5" data-add-batch-confirm>
          <p>
            Leaves out {plural(ids.length, 'photo')} of this batch that {ids.length === 1 ? 'is' : 'are'} not on a page.{placed ? ` ${plural(placed, 'photo')} on pages stay.` : ''} They stay
            stored and can be put back; nothing is deleted.
          </p>
          <div className="flex gap-2">
            <button onClick={() => void remove()} disabled={busy} className={`${button} flex-1`} style={primary} data-add-batch-remove-yes>
              Leave them out
            </button>
            <button onClick={() => setConfirm(false)} className={button} style={buttonStyle}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

// ── Step 2: Place new photos on their days ───────────────────────────────────

function PlaceView(props: AddPhotosProps & { scope: string; onBack: () => void }) {
  const { book, items, bookPhotos, parts, pagination, dayOfItem, cover, scope, onBack, onGo, onUndoable, blocked, onMaster } = props
  const qc = useQueryClient()
  const { user } = useUser()
  const userId = user?.id ?? null
  const batchesQ = useBatches(book.id)
  const [keep, setKeep] = useState(true)
  const [odd, setOdd] = useState<OddPages>('split')
  const [chosen, setChosen] = useState(scope)
  const [snapFirst, setSnapFirst] = useSnapshotFirst()
  const snaps = useSnapshotWrites(book.id)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const fresh = newTrayRows(bookPhotos, items)
  const rows = chosen === 'all' ? fresh : fresh.filter((r) => r.import_batch_id === chosen)
  const plan = useMemo<PlacementPlan | null>(() => {
    if (!parts || !pagination || rows.length === 0) return null
    return planPlacement({
      bookId: book.id,
      items,
      rows,
      dayOfItem,
      keep,
      userId,
      simulate: (it) => paginateItems(parts, it),
      newId: () => crypto.randomUUID(),
      odd,
      covers: (it) => {
        const c = coverPhotos(book.cover_choice, viewsFor(parts, it), parts.photoById)
        return { front: c.front?.id ?? null, back: c.back?.id ?? null, autoFront: c.autoFront, autoBack: c.autoBack }
      },
    })
    // Planned again only when what goes in changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts, pagination, items, rows.map((r) => r.id).join(), keep, odd, book.id])

  if (blocked) {
    return (
      <div className="space-y-2 text-sm" data-place-blocked>
        <p>Placing photos changes the master book. Switch to Master to place them.</p>
        <button onClick={onMaster} className={`${button} w-full`} style={primary}>
          Switch to Master to edit
        </button>
        <button onClick={onBack} className={`${button} w-full`} style={buttonStyle}>
          Back
        </button>
      </div>
    )
  }

  const after = plan?.after ?? null
  const pagesOf = (id: string) => (after?.pagesByItem.get(id) ?? []).map((n) => after!.pages[n - 1]).filter(Boolean)
  const nameOf = (id: string) => {
    const it = items.find((i) => i.id === id)
    const d = dayOfItem.get(id)
    return it?.custom_title || (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'a page')
  }
  const thumbs = (ids: string[], tag: string) => (
    <div className="flex flex-wrap gap-2">
      {ids.flatMap((id) =>
        pagesOf(id).map((p) => (
          <button key={`${id}-${p.number}`} onClick={() => onGo(p.number)} className="text-center cursor-pointer" data-place-thumb={tag} title={`Page ${p.number} after placing`}>
            <span className="block rounded overflow-hidden" style={{ outline: '1px solid var(--border-card)' }}>
              <ScaledPage page={p} cover={cover} size={THUMB} />
            </span>
            <span className="text-[10px]" style={muted}>
              p. {p.number}
            </span>
          </button>
        )),
      )}
    </div>
  )

  const apply = async () => {
    if (!plan) return
    setBusy(true)
    setNote(null)
    const done: PlacementDone = { created: [], attached: [], locked: [], moved: [] }
    const n = plan.pages.reduce((k, p) => k + p.rows.length, 0) + plan.attach.reduce((k, a) => k + a.rows.length, 0)
    try {
      if (snapFirst) {
        try {
          await snaps.take(`Before placing ${plural(n, 'new photo')}`, 'auto')
        } catch (e) {
          throw new Error(`Could not take a snapshot first (${(e as { message?: string })?.message ?? 'unknown error'}), so nothing was changed. Untick "Take a snapshot first" to go ahead without one.`)
        }
      }
      await writePlacement(plan, book, userId, done)
      await qc.invalidateQueries({ queryKey: ['book-items', book.id] })
      if (plan.coverPin) await qc.invalidateQueries({ queryKey: ['book', book.id] })
      onUndoable({
        message: `Placed ${plural(n, 'photo')} on their days.`,
        run: async () => {
          await undoPlacement(done, userId)
          await qc.invalidateQueries({ queryKey: ['book-items', book.id] })
          await qc.invalidateQueries({ queryKey: ['book', book.id] })
        },
      })
      const first = plan.pages[0] ? pagesOf(plan.pages[0].item.id)[0]?.number : plan.attach[0] ? pagesOf(plan.attach[0].itemId)[0]?.number : undefined
      onBack()
      if (first) onGo(first)
    } catch (e) {
      // Whatever was written stays undoable.
      if (done.created.length || done.attached.length || done.locked.length || done.moved.length || done.cover !== undefined) {
        onUndoable({ message: 'Placing stopped part way. Undo takes back what was written.', run: () => undoPlacement(done, userId) })
      }
      setNote((e as { message?: string })?.message ?? 'Could not place.')
    } finally {
      setBusy(false)
    }
  }

  const batches = batchesQ.data ?? []
  const withNew = batches.filter((b) => fresh.some((r) => r.import_batch_id === b.id))
  return (
    <div className="space-y-3" data-place-preview>
      <button onClick={onBack} className={button} style={buttonStyle}>
        Back
      </button>
      <h3 className="text-sm font-semibold">Place new photos on their days</h3>
      {withNew.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Which photos" data-place-scope>
          {[{ id: 'all', name: `All new (${fresh.length})` }, ...withNew.map((b) => ({ id: b.id, name: `${b.name} (${fresh.filter((r) => r.import_batch_id === b.id).length})` }))].map((o) => (
            <button
              key={o.id}
              onClick={() => setChosen(o.id)}
              className="px-3 rounded-full border text-xs cursor-pointer"
              style={{ minHeight: TAP, borderColor: chosen === o.id ? 'var(--accent)' : 'var(--border-card)', background: chosen === o.id ? 'var(--accent)' : 'var(--bg-card)', color: chosen === o.id ? '#fff' : 'var(--text-primary)' }}
              aria-pressed={chosen === o.id}
            >
              {o.name}
            </button>
          ))}
        </div>
      )}
      <label className="flex items-center gap-3 cursor-pointer" style={{ minHeight: TAP }} data-place-keep>
        <input type="checkbox" role="switch" checked={keep} onChange={(e) => setKeep(e.target.checked)} style={{ width: 22, height: 22 }} />
        <span className="text-sm">
          Keep my existing pages as they are
          <span className="block text-[11px]" style={muted}>
            {keep
              ? 'New photos only make new photo pages on their dates; no existing page gains a photo or changes its layout.'
              : 'New photos can join an existing journal entry’s page on their day, and automatic layouts may re-flow. Pages with a layout picked by hand or locked never change.'}
          </span>
        </span>
      </label>
      {keep && (
        <fieldset className="space-y-1" data-place-odd>
          <legend className="text-xs font-medium mb-1">New pages go in pairs, so existing pages keep their side. When a day needs an odd number of pages:</legend>
          {(
            [
              ['split', 'Split its last new page in two', 'The photos stay on their day. A page with one photo cannot be split: it goes to the end of the book.'],
              ['end', 'Put the extra page at the end of the book', 'After every existing page; only blank pages follow it.'],
            ] as const
          ).map(([v, label, help]) => (
            <label key={v} className="flex items-start gap-3 cursor-pointer" style={{ minHeight: TAP }}>
              <input type="radio" name="odd-pages" checked={odd === v} onChange={() => setOdd(v)} style={{ width: 20, height: 20, marginTop: 2 }} data-place-odd-choice={v} />
              <span className="text-sm">
                {label}
                <span className="block text-[11px]" style={muted}>
                  {help}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {!plan && <p className="text-xs" style={muted}>{rows.length === 0 ? 'No new photos to place.' : 'Working out the pages...'}</p>}
      {plan && (
        <>
          <p className="text-sm" data-place-line>
            {placementLine(plan)}
          </p>
          {plan.pages.length > 0 && (
            <div data-place-new>
              <p className="text-xs font-medium mb-1">New photo pages ({plan.pages.length})</p>
              {plan.pages.some((p) => p.movedAfter) && (
                <p className="text-[11px] mb-1" style={muted}>
                  {plan.pages
                    .filter((p) => p.movedAfter)
                    .map((p) => `${nameOf(p.item.id)}'s photos go after ${nameOf(p.movedAfter!)}, so the page those days share stays as it is.`)
                    .join(' ')}
                </p>
              )}
              {(plan.pairedSplit.length > 0 || plan.pairedEnd.length > 0) && (
                <p className="text-[11px] mb-1" style={muted} data-place-pairs>
                  {[
                    plan.pairedSplit.length ? `Split in two to make a pair: ${plan.pairedSplit.map(shortDay).join(', ')}.` : '',
                    plan.pairedEnd.length ? `An extra page at the end of the book: ${plan.pairedEnd.map(shortDay).join(', ')}.` : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </p>
              )}
              {thumbs(
                plan.pages.map((p) => p.item.id),
                'new',
              )}
            </div>
          )}
          {plan.attach.length > 0 && (
            <div data-place-gain>
              <p className="text-xs font-medium mb-1">Existing pages that gain photos ({plan.attach.length})</p>
              {thumbs(
                plan.attach.map((a) => a.itemId),
                'gain',
              )}
            </div>
          )}
          {plan.changed.length > 0 && (
            <div data-place-changed>
              <p className="text-xs font-medium mb-1">{keep ? 'Existing pages that would still change' : 'Other existing pages that re-flow'} ({plan.changed.length})</p>
              {thumbs(plan.changed, 'changed')}
            </div>
          )}
          {plan.locks.length > 0 && (
            <p className="text-[11px]" style={muted} data-place-locks>
              To keep them as they are, {plural(plan.locks.length, 'entry', 'entries')} ({plan.locks.map((l) => nameOf(l.itemId)).join(', ')}) {plan.locks.length === 1 ? 'gets its' : 'get their'} layout locked
              (Lock, as in Layout). It prints the same.
            </p>
          )}
          {plan.renumbered > 0 && (
            <p className="text-[11px]" style={muted} data-place-renumber>
              Page numbers: {plural(plan.renumbered, 'existing page')} from page {plan.firstRenumbered} on {plan.renumbered === 1 ? 'moves' : 'move'} later by the new pages before{' '}
              {plan.renumbered === 1 ? 'it' : 'them'}; {plan.renumbered === 1 ? 'its' : 'their'} content does not change.
            </p>
          )}
          {keep && plan.sideFlips === 0 && (
            <p className="text-[11px]" style={muted} data-place-sides>
              Existing pages that change side: none.
            </p>
          )}
          {plan.sideFlips > 0 && (
            <p className="text-[11px]" style={muted} data-place-sides>
              {plural(plan.sideFlips, 'existing page')} {plan.sideFlips === 1 ? 'moves' : 'move'} to the other side of the spread, so {plan.sideFlips === 1 ? 'its' : 'their'} inner margin
              (by the binding) switches sides. What {plan.sideFlips === 1 ? 'it prints' : 'they print'} does not change.
            </p>
          )}
          {plan.coverPin && (
            <p className="text-[11px]" style={muted} data-place-cover>
              The automatic cover photos would change, so the ones that print now are kept (set in Cover photos; Undo clears it again).
            </p>
          )}
          <SnapshotFirst checked={snapFirst} onChange={setSnapFirst} />
          <div className="flex gap-2">
            <button onClick={() => void apply()} disabled={busy || (plan.pages.length === 0 && plan.attach.length === 0)} className={`${button} flex-1`} style={primary} data-place-apply>
              {busy ? 'Placing...' : 'Apply'}
            </button>
            <button onClick={onBack} className={button} style={buttonStyle} data-place-cancel>
              Cancel
            </button>
          </div>
        </>
      )}
      {note && (
        <p className="text-xs" style={{ color: 'var(--text-primary)' }} data-place-note>
          {note}
        </p>
      )}
    </div>
  )
}
