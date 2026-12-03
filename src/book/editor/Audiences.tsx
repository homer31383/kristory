import { useMemo, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent } from 'react'
import { photoThumbUrl } from '../../lib/helpers'
import { useAudienceWrites, useBookAudiences } from '../../hooks/useBookAudiences'
import {
  AUDIENCE_COLORS,
  audienceUse,
  audiencesByItem,
  cleanName,
  dayLabel,
  filterKeys,
  itemAudienceChanges,
  keysInDates,
  moveAudience,
  nameProblem,
  nextColor,
  nextSortOrder,
  photoAudiences,
  rangeKeys,
  selectionHas,
  sortAudiences,
  tagRowsToAdd,
  tagRowsToRemove,
  tagsByPhoto,
  trayDays,
  type TrayFilter,
  type TrayPhoto,
} from '../audiences'
import { bookPhotoKeys } from '../faceCrop'
import type { BookPhoto } from '../model'
import type { Book, BookAudience, BookItem, BookPhotoRow } from '../../types'
import type { PanelUndo } from './panelUndo'
import { AudienceWording } from './VersionWording'
import { SnapshotFirst } from './Snapshots'
import { useSnapshotFirst, useSnapshotWrites } from '../../hooks/useBookSnapshots'
import { hasOwnWording } from '../versions'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { batchesKey, fetchBatches, setLeftOut } from '../addPhotosData'
import { leaveOutSplit, newTrayRows } from '../addPhotos'

/**
 * Audiences and photo tags in the Preview panel (053, Stage 3): the
 * Audiences view (add, rename, colour, order, delete), the Tag photos view
 * (every photo the book uses or holds, by day: select, filter, add or remove
 * an audience in one write) and "Who gets this page" in an item's In the
 * book section. Writes only the book_*audience* tables. Preview as (Stage 4,
 * src/book/versions.ts) shows each version; the master always prints
 * everything.
 */

const TAP = 44
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const muted = { color: 'var(--text-secondary)' }
const card = { background: 'var(--bg-card)', border: '1px solid var(--border-card)' }
const button = 'px-3 rounded-lg border text-sm font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'
const buttonStyle = { minHeight: TAP, borderColor: 'var(--border-card)', color: 'var(--text-primary)', background: 'var(--bg-card)' }
const primary = { minHeight: TAP, borderColor: 'var(--accent)', color: '#fff', background: 'var(--accent)' }

/** Takes the snapshot; when that fails, nothing else is written and the message says how to go ahead. */
async function snapshotOrStop(take: () => Promise<unknown>) {
  try {
    await take()
  } catch (e) {
    const msg = (e as { message?: string })?.message ?? 'unknown error'
    throw new Error(`Could not take a snapshot first (${msg}), so nothing was changed. Untick "Take a snapshot first" to go ahead without one.`)
  }
}

/** A photo's audiences as small coloured dots (none: nothing, it is for everyone). */
export function AudienceDots({ audiences, size = 9 }: { audiences: BookAudience[]; size?: number }) {
  if (audiences.length === 0) return null
  return (
    <span className="inline-flex items-center gap-0.5" data-audience-dots={audiences.map((a) => a.name).join(', ')} title={audiences.map((a) => a.name).join(', ')}>
      {audiences.map((a) => (
        <span key={a.id} style={{ width: size, height: size, borderRadius: '50%', background: a.color, boxShadow: '0 0 0 1.5px #fff' }} />
      ))}
    </span>
  )
}

function Swatch({ color, size = 18 }: { color: string; size?: number }) {
  return <span aria-hidden="true" style={{ display: 'inline-block', width: size, height: size, borderRadius: '50%', background: color, flexShrink: 0 }} />
}

function LoadProblem({ error }: { error: { message?: string } | null }) {
  if (!error) return null
  return (
    <p className="text-xs mb-3" style={{ color: '#B3261E' }} data-audience-error>
      Could not load the audiences{error.message ? `: ${error.message}` : '.'}
    </p>
  )
}

// ── Audiences ────────────────────────────────────────────────────────────────

export function AudiencesPanel({ book, onTagPhotos, onUndoable }: { book: Book; onTagPhotos: () => void; onUndoable: (u: PanelUndo) => void }) {
  const { audiences, photoTags, itemAudiences, loading, error } = useBookAudiences(book.id)
  const writes = useAudienceWrites(book.id)
  const list = useMemo(() => sortAudiences(audiences), [audiences])
  const [name, setName] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<string | null>(null)
  const snaps = useSnapshotWrites(book.id)
  const [snapFirst, setSnapFirst] = useSnapshotFirst()

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setProblem(null)
    try {
      await fn()
    } catch (e) {
      setProblem((e as { message?: string })?.message ?? 'Could not save.')
    } finally {
      setBusy(false)
    }
  }
  const add = () => {
    const why = nameProblem(list, name)
    if (why) return setProblem(why)
    void run(async () => {
      await writes.createAudience({ name: cleanName(name), color: nextColor(list), sort_order: nextSortOrder(list) })
      setName('')
    })
  }
  const remove = (a: BookAudience) =>
    run(async () => {
      if (snapFirst) await snapshotOrStop(() => snaps.take(`Before deleting the audience ${a.name}`, 'auto'))
      const snap = await writes.deleteAudience(a)
      setConfirm(null)
      onUndoable({ message: `Deleted "${a.name}".`, run: () => writes.restoreAudience(snap) })
    })

  return (
    <div data-panel-audiences>
      <p className="text-xs mb-3" style={muted} data-audiences-help>
        Each audience gets its own version of this book; Preview as in the toolbar shows it. A photo with no tag is for everyone and prints in every
        version. A photo with tags prints in the master and only in the audiences it is tagged for, not in Everyone only or in other audiences. A
        page can also be kept for some audiences only (Who gets this page, in the page's In the book).
      </p>
      <LoadProblem error={error} />
      <div className="rounded-xl p-3 mb-2 flex items-center gap-3" style={card} data-audience-row="everyone">
        <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: '50%', border: '2px dashed var(--text-muted)', flexShrink: 0 }} />
        <div className="min-w-0">
          <div className="text-sm font-medium">Everyone</div>
          <div className="text-[11px]" style={muted}>
            Every photo and page with no tag. Every version has them, and Everyone only has nothing else.
          </div>
        </div>
      </div>
      {loading && <p className="text-xs" style={muted}>Loading...</p>}
      {list.map((a, k) => (
        <AudienceRow
          key={a.id}
          book={book}
          audience={a}
          list={list}
          first={k === 0}
          last={k === list.length - 1}
          use={audienceUse(a.id, photoTags, itemAudiences)}
          busy={busy}
          confirming={confirm === a.id}
          onConfirm={(on) => setConfirm(on ? a.id : null)}
          onDelete={() => void remove(a)}
          snapFirst={snapFirst}
          onSnapFirst={setSnapFirst}
          onSave={(patch) => run(() => writes.updateAudiences([{ id: a.id, ...patch }]))}
          onMove={(dir) => run(() => writes.updateAudiences(moveAudience(list, a.id, dir)))}
          onProblem={setProblem}
        />
      ))}
      <form
        className="flex gap-2 mt-3"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New audience, like Krista's family"
          maxLength={60}
          className="flex-1 min-w-0 px-3 rounded-lg border text-sm"
          style={{ minHeight: TAP, borderColor: 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)' }}
          aria-label="New audience name"
          data-audience-new
        />
        <button type="submit" disabled={busy || !cleanName(name) || !!error} className={button} style={primary} data-audience-add>
          Add
        </button>
      </form>
      {problem && (
        <p className="text-xs mt-2" style={{ color: '#B3261E' }} data-audience-problem>
          {problem}
        </p>
      )}
      <button onClick={onTagPhotos} className={`${button} mt-4 w-full`} style={buttonStyle} data-open-tagging>
        Tag photos
      </button>
    </div>
  )
}

function AudienceRow({
  book,
  audience,
  list,
  first,
  last,
  use,
  busy,
  confirming,
  onConfirm,
  onDelete,
  onSave,
  onMove,
  onProblem,
  snapFirst,
  onSnapFirst,
}: {
  book?: Book
  audience: BookAudience
  list: BookAudience[]
  first: boolean
  last: boolean
  use: { photos: number; pages: number }
  busy: boolean
  confirming: boolean
  onConfirm: (on: boolean) => void
  onDelete: () => void
  onSave: (patch: { name?: string; color?: string }) => Promise<void>
  onMove: (dir: -1 | 1) => void
  onProblem: (p: string | null) => void
  snapFirst: boolean
  onSnapFirst: (v: boolean) => void
}) {
  const [text, setText] = useState(audience.name)
  const [colors, setColors] = useState(false)
  const [wording, setWording] = useState(false)
  // A rename that arrives (a save, a refetch) replaces what the field shows.
  const [shownName, setShownName] = useState(audience.name)
  if (shownName !== audience.name) {
    setShownName(audience.name)
    setText(audience.name)
  }
  const saveName = () => {
    if (cleanName(text) === audience.name) return setText(audience.name)
    const why = nameProblem(list, text, audience.id)
    if (why) {
      onProblem(why)
      setText(audience.name)
      return
    }
    void onSave({ name: cleanName(text) })
  }
  const used = use.photos || use.pages ? `On ${plural(use.photos, 'photo')} and ${plural(use.pages, 'page')}` : 'Not used yet'
  return (
    <div className="rounded-xl p-2 mb-2" style={card} data-audience-row={audience.id}>
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => setColors(!colors)}
          className="flex items-center justify-center rounded-lg cursor-pointer flex-shrink-0"
          style={{ width: TAP, height: TAP }}
          aria-label={`Colour for ${audience.name}`}
          aria-expanded={colors}
          data-audience-swatch
        >
          <Swatch color={audience.color} size={24} />
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            if (e.key === 'Escape') setText(audience.name)
          }}
          maxLength={60}
          className="flex-1 min-w-0 px-2 rounded-lg border text-sm"
          style={{ minHeight: TAP, borderColor: 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)' }}
          aria-label="Audience name"
          data-audience-name
        />
        <button onClick={() => onMove(-1)} disabled={busy || first} className={button} style={{ ...buttonStyle, width: TAP, padding: 0 }} aria-label="Move up" data-audience-up>
          ↑
        </button>
        <button onClick={() => onMove(1)} disabled={busy || last} className={button} style={{ ...buttonStyle, width: TAP, padding: 0 }} aria-label="Move down" data-audience-down>
          ↓
        </button>
      </div>
      {colors && (
        <div className="flex flex-wrap gap-1 mt-1" role="group" aria-label="Colours" data-audience-colors>
          {AUDIENCE_COLORS.map((c) => (
            <button
              key={c}
              onClick={() => {
                setColors(false)
                if (c !== audience.color) void onSave({ color: c })
              }}
              className="flex items-center justify-center rounded-lg cursor-pointer"
              style={{ width: TAP, height: TAP, outline: c.toUpperCase() === audience.color.toUpperCase() ? '2px solid var(--text-primary)' : 'none' }}
              aria-pressed={c.toUpperCase() === audience.color.toUpperCase()}
              aria-label={`Colour ${c}`}
              data-audience-color={c}
            >
              <Swatch color={c} size={24} />
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 mt-1 pl-1">
        <span className="text-[11px] flex-1 min-w-[8rem]" style={muted} data-audience-use>
          {used}
          {hasOwnWording(audience) ? ' · own cover wording' : ''}
        </span>
        <button onClick={() => setWording(!wording)} className={button} style={buttonStyle} aria-expanded={wording} data-audience-wording-toggle>
          Cover and dedication
        </button>
        {!confirming && (
          <button onClick={() => onConfirm(true)} disabled={busy} className={button} style={buttonStyle} data-audience-delete>
            Delete
          </button>
        )}
      </div>
      {wording && book && (
        <div className="mt-2 p-2 rounded-lg" style={{ background: 'var(--bg-page)' }}>
          <AudienceWording book={book} audience={audience} />
        </div>
      )}
      {confirming && (
        <div className="mt-2 p-2 rounded-lg" style={{ background: 'var(--bg-page)' }} data-audience-delete-confirm>
          <p className="text-xs mb-2">
            Delete "{audience.name}"?{' '}
            {use.photos || use.pages
              ? `${used.replace(/^On/, 'Its tag comes off')}. They stay in the book; any left with no tag are for everyone.`
              : 'Nothing is tagged for it.'}
          </p>
          <SnapshotFirst checked={snapFirst} onChange={onSnapFirst} />
          <div className="flex gap-2">
            <button onClick={onDelete} disabled={busy} className={button} style={{ ...primary, background: '#B3261E', borderColor: '#B3261E' }} data-audience-delete-yes>
              Delete
            </button>
            <button onClick={() => onConfirm(false)} className={button} style={buttonStyle}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Tag photos ───────────────────────────────────────────────────────────────

export function TaggingPanel({
  book,
  items,
  bookPhotos,
  photoById,
  onManage,
  onUndoable,
  initialFilter = 'all',
}: {
  book: Book
  items: BookItem[]
  bookPhotos: BookPhotoRow[]
  photoById: Map<string, BookPhoto>
  onManage: () => void
  onUndoable: (u: PanelUndo) => void
  /** 'new', 'left', 'batch:<id>' (Add photos) or an audience filter. */
  initialFilter?: string
}) {
  const { audiences, photoTags, loading, error } = useBookAudiences(book.id)
  const qc = useQueryClient()
  // Import batches (057): read best effort, none before it runs.
  const batchesQ = useQuery({ queryKey: batchesKey(book.id), queryFn: () => fetchBatches(book.id), staleTime: 0, retry: false })
  const batches = batchesQ.data ?? []
  const freshKeys = useMemo(() => new Set(newTrayRows(bookPhotos, items).map((r) => `b:${r.id}`)), [bookPhotos, items])
  const leftKeys = useMemo(() => new Set(bookPhotos.filter((r) => r.left_out).map((r) => `b:${r.id}`)), [bookPhotos])
  const batchKeys = (id: string) => new Set(bookPhotos.filter((r) => r.import_batch_id === id).map((r) => `b:${r.id}`))
  /** The audience filters (filterKeys) plus New, Left out and one import batch. */
  const keysFor = (keys: string[], f: TrayFilter): string[] =>
    f === 'new' ? keys.filter((k) => freshKeys.has(k)) : f === 'left' ? keys.filter((k) => leftKeys.has(k)) : f.startsWith('batch:') ? keys.filter((k) => batchKeys(f.slice(6)).has(k)) : filterKeys(keys, f, tags)
  const writes = useAudienceWrites(book.id)
  const snaps = useSnapshotWrites(book.id)
  const [snapFirst, setSnapFirst] = useSnapshotFirst()
  const list = useMemo(() => sortAudiences(audiences), [audiences])
  const tags = useMemo(() => tagsByPhoto(photoTags), [photoTags])
  // Every photo the book uses or holds (its pages' photos, kept off a page or not, and its photo tray), once each.
  const photos = useMemo<TrayPhoto[]>(
    () =>
      bookPhotoKeys(items, bookPhotos)
        .filter((k) => photoById.has(k))
        .map((key) => ({ key, day: photoById.get(key)!.entry_date ?? '' })),
    [items, bookPhotos, photoById],
  )
  const [filter, setFilter] = useState<TrayFilter>(initialFilter)
  const shownFor = (f: TrayFilter) => new Set(keysFor(photos.map((p) => p.key), f))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => new Set(keysFor(photos.map((p) => p.key), filter)), [photos, filter, tags, freshKeys, leftKeys, bookPhotos])
  const days = useMemo(() => trayDays(photos.filter((p) => shown.has(p.key))), [photos, shown])
  const order = useMemo(() => days.flatMap((d) => d.keys), [days])
  const [picks, setSelected] = useState<Set<string>>(() => new Set())
  // Only photos the filter shows count as selected, so an action never reaches a hidden photo (one a Take off just
  // moved out of the filter, say). A new filter also drops the ones it hides.
  const selected = useMemo(() => new Set([...picks].filter((k) => shown.has(k))), [picks, shown])
  const chooseFilter = (f: TrayFilter) => {
    const next = shownFor(f)
    setFilter(f)
    setSelected(new Set([...selected].filter((k) => next.has(k))))
  }
  const anchor = useRef<string | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const audience = list.find((a) => a.id === target) ?? list[0] ?? null
  const picked = useMemo(() => order.filter((k) => selected.has(k)), [order, selected])

  const toggle = (keys: string[], on: boolean) =>
    setSelected(() => {
      const next = new Set(selected)
      for (const k of keys) {
        if (on) next.add(k)
        else next.delete(k)
      }
      return next
    })
  const onThumb = (e: RMouseEvent, key: string) => {
    if (suppress.current) return
    if (e.shiftKey && anchor.current) toggle(rangeKeys(order, anchor.current, key), true)
    else toggle([key], !selected.has(key))
    anchor.current = key
    setNote(null)
  }

  // Drag-select on a computer: a mouse drag across the grid adds every photo the rectangle touches.
  const grid = useRef<HTMLDivElement>(null)
  const thumbs = useRef(new Map<string, HTMLElement>())
  const drag = useRef<{ x: number; y: number; base: Set<string>; active: boolean } | null>(null)
  const suppress = useRef(false)
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const onDown = (e: RPointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    drag.current = { x: e.clientX, y: e.clientY, base: new Set(selected), active: false }
  }
  const onMove = (e: RPointerEvent) => {
    const d = drag.current
    if (!d) return
    if (!d.active) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return
      d.active = true
      grid.current?.setPointerCapture?.(e.pointerId)
    }
    const r = { left: Math.min(d.x, e.clientX), top: Math.min(d.y, e.clientY), width: Math.abs(e.clientX - d.x), height: Math.abs(e.clientY - d.y) }
    setMarquee(r)
    const hits: string[] = []
    for (const [key, el] of thumbs.current) {
      const b = el.getBoundingClientRect()
      if (b.right >= r.left && b.left <= r.left + r.width && b.bottom >= r.top && b.top <= r.top + r.height) hits.push(key)
    }
    setSelected(new Set([...d.base, ...hits]))
  }
  const onUp = () => {
    const d = drag.current
    drag.current = null
    if (!d?.active) return
    setMarquee(null)
    suppress.current = true
    setTimeout(() => (suppress.current = false), 0)
  }

  const act = async (kind: 'add' | 'remove') => {
    if (!audience || picked.length === 0) return
    setBusy(true)
    setNote(null)
    try {
      if (kind === 'add') {
        const rows = tagRowsToAdd(book.id, audience.id, picked, tags, writes.userId)
        if (rows.length === 0) return setNote(`Every selected photo is already tagged for ${audience.name}.`)
        if (snapFirst) await snapshotOrStop(() => snaps.take(`Before tagging ${plural(rows.length, 'photo')} for ${audience.name}`, 'auto'))
        await writes.addTags(rows)
        onUndoable({ message: `Tagged ${plural(rows.length, 'photo')} for ${audience.name}.`, run: () => writes.removeTags(rows) })
      } else {
        const rows = tagRowsToRemove(audience.id, picked, photoTags)
        if (rows.length === 0) return setNote(`No selected photo is tagged for ${audience.name}.`)
        if (snapFirst) await snapshotOrStop(() => snaps.take(`Before taking ${audience.name} off ${plural(rows.length, 'photo')}`, 'auto'))
        await writes.removeTags(rows)
        onUndoable({ message: `Took ${audience.name} off ${plural(rows.length, 'photo')}.`, run: () => writes.addTags(rows) })
      }
    } catch (e) {
      setNote((e as { message?: string })?.message ?? 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  /** Leave out of the book (057): tray photos only; placed photos stay on their pages, journal photos are never touched. */
  const leaveOut = async (value: boolean) => {
    setBusy(true)
    setNote(null)
    try {
      const split = value ? leaveOutSplit(picked, bookPhotos, items) : null
      const ids = split ? split.ids : picked.filter((k) => leftKeys.has(k)).map((k) => k.slice(2))
      const skipped = split
        ? [split.placed ? `${plural(split.placed, 'photo')} on pages stay${split.placed === 1 ? 's' : ''} (take ${split.placed === 1 ? 'it' : 'them'} off the page first)` : '', split.journal ? `${plural(split.journal, 'journal photo')} not changed` : '', split.already ? `${split.already} already left out` : '']
            .filter(Boolean)
            .join('; ')
        : ''
      if (ids.length === 0) return setNote(value ? `Nothing to leave out: ${skipped || 'no tray photo selected'}.` : 'No selected photo is left out.')
      await setLeftOut(book.id, ids, value)
      await qc.invalidateQueries({ queryKey: ['book-photos', book.id] })
      const msg = value ? `Left out ${plural(ids.length, 'photo')} of the book.` : `Put back ${plural(ids.length, 'photo')} in the tray.`
      setNote(skipped ? `${msg} ${skipped[0].toUpperCase()}${skipped.slice(1)}.` : null)
      onUndoable({
        message: msg,
        run: async () => {
          await setLeftOut(book.id, ids, !value)
          await qc.invalidateQueries({ queryKey: ['book-photos', book.id] })
        },
      })
    } catch (e) {
      setNote((e as { message?: string })?.message ?? 'Could not save.')
    } finally {
      setBusy(false)
    }
  }
  const pickedLeft = picked.filter((k) => leftKeys.has(k)).length

  const untagged = photos.filter((p) => !tags.get(p.key)?.size).length
  const filters: { id: TrayFilter; label: string; color?: string }[] = [
    { id: 'all', label: `All (${photos.length})` },
    { id: 'untagged', label: `Untagged (${untagged})` },
    ...list.map((a) => ({ id: a.id, label: `${a.name} (${photos.filter((p) => tags.get(p.key)?.has(a.id)).length})`, color: a.color })),
    ...(freshKeys.size ? [{ id: 'new', label: `New (${freshKeys.size})` }] : []),
    ...batches
      .map((b) => ({ id: `batch:${b.id}`, label: `${b.name} (${batchKeys(b.id).size})` }))
      .filter((f) => !f.label.endsWith('(0)')),
    ...(leftKeys.size ? [{ id: 'left', label: `Left out (${leftKeys.size})` }] : []),
  ]
  const has = audience ? selectionHas(picked, audience.id, tags) : 0

  return (
    <div data-panel-tagging>
      <LoadProblem error={error} />
      <p className="text-xs mb-2" style={muted}>
        Select photos, then add or take away an audience. A photo with no tag is for everyone; a photo used on several pages is tagged once. On a
        computer, Shift-click selects a run of photos and dragging across them selects them all.
      </p>

      <div className="flex flex-wrap gap-1.5 mb-2" role="group" aria-label="Show" data-tag-filters>
        {filters.map((f) => (
          <button
            key={f.id}
            onClick={() => chooseFilter(f.id)}
            className="px-3 rounded-full border text-xs cursor-pointer inline-flex items-center gap-1.5"
            style={{ minHeight: TAP, borderColor: filter === f.id ? 'var(--accent)' : 'var(--border-card)', background: filter === f.id ? 'var(--accent)' : 'var(--bg-card)', color: filter === f.id ? '#fff' : 'var(--text-primary)' }}
            aria-pressed={filter === f.id}
            data-tag-filter={f.id}
          >
            {f.color && <Swatch color={f.color} size={10} />}
            {f.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-2 mb-3" data-tag-dates>
        <label className="text-[11px] flex flex-col" style={muted}>
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-2 rounded-lg border text-sm" style={{ minHeight: TAP, borderColor: 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)' }} data-tag-from />
        </label>
        <label className="text-[11px] flex flex-col" style={muted}>
          To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="px-2 rounded-lg border text-sm" style={{ minHeight: TAP, borderColor: 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)' }} data-tag-to />
        </label>
        <button
          onClick={() => toggle(keysInDates(photos.filter((p) => shown.has(p.key)), from, to), true)}
          disabled={!from && !to}
          className={button}
          style={buttonStyle}
          data-tag-select-dates
        >
          Select these dates
        </button>
      </div>

      {loading && <p className="text-xs" style={muted}>Loading...</p>}
      {!loading && order.length === 0 && (
        <p className="text-xs" style={muted} data-tag-empty>
          {photos.length === 0 ? 'This book has no photos yet.' : 'No photo matches this filter.'}
        </p>
      )}

      <div
        ref={grid}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        style={{ userSelect: 'none' }}
        data-tag-grid
      >
        {days.map((d) => {
          const all = d.keys.every((k) => selected.has(k))
          return (
            <div key={d.day || 'none'} className="mb-3" data-tag-day={d.day || 'none'}>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-medium flex-1">
                  {dayLabel(d.day)} <span style={muted}>· {plural(d.keys.length, 'photo')}</span>
                </span>
                <button onClick={() => toggle(d.keys, !all)} className={button} style={{ ...buttonStyle, fontSize: 12 }} data-tag-select-day>
                  {all ? 'Clear day' : 'Select day'}
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))', gap: 6 }}>
                {d.keys.map((key) => {
                  const photo = photoById.get(key)
                  const on = selected.has(key)
                  return (
                    <button
                      key={key}
                      ref={(el) => {
                        if (el) thumbs.current.set(key, el)
                        else thumbs.current.delete(key)
                      }}
                      onClick={(e) => onThumb(e, key)}
                      className="relative rounded-lg overflow-hidden cursor-pointer"
                      style={{ aspectRatio: '1', minHeight: TAP, background: 'var(--border-card)', outline: on ? '3px solid var(--accent)' : 'none', outlineOffset: -3 }}
                      aria-pressed={on}
                      aria-label={`Photo, ${dayLabel(d.day)}${photoAudiences(key, tags, list).length ? `, for ${photoAudiences(key, tags, list).map((a) => a.name).join(', ')}` : ''}`}
                      data-tag-photo={key}
                    >
                      {photo && <img src={photoThumbUrl(photo)} alt="" loading="lazy" decoding="async" draggable={false} className="w-full h-full object-cover" style={{ opacity: on ? 0.8 : 1 }} />}
                      <span className="absolute left-1 bottom-1">
                        <AudienceDots audiences={photoAudiences(key, tags, list)} />
                      </span>
                      {(freshKeys.has(key) || leftKeys.has(key)) && (
                        <span className="absolute left-1 top-1 text-[9px] font-semibold uppercase rounded px-1 text-white" style={{ background: leftKeys.has(key) ? '#6B6460' : 'var(--accent)' }} data-tag-badge>
                          {leftKeys.has(key) ? 'Out' : 'New'}
                        </span>
                      )}
                      {on && (
                        <span className="absolute top-1 right-1 text-[11px] leading-none rounded-full text-white flex items-center justify-center" style={{ width: 18, height: 18, background: 'var(--accent)' }} aria-hidden="true">
                          ✓
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      {marquee && <div aria-hidden="true" style={{ position: 'fixed', ...marquee, border: '1px solid var(--accent)', background: 'rgba(107, 92, 165, 0.15)', pointerEvents: 'none', zIndex: 60 }} data-tag-marquee />}

      {/* Kept at the foot of the panel while the photos scroll; -16 px reaches past the panel body's padding. */}
      <div
        className="pt-2 pb-3 mt-2 border-t"
        style={{ position: 'sticky', bottom: -16, zIndex: 2, margin: '8px -16px 0', padding: '8px 16px 12px', background: 'var(--bg-page)', borderColor: 'var(--border-card)' }}
        data-tag-bar
      >
        <div className="flex items-center gap-2 mb-1.5">
          <span className="text-sm font-medium flex-1" data-tag-count>
            {picked.length ? `${plural(picked.length, 'photo')} selected` : list.length ? 'Select photos to tag them' : 'No photos selected'}
          </span>
          {order.length > 0 && picked.length < order.length && (
            <button onClick={() => toggle(order, true)} className={button} style={{ ...buttonStyle, fontSize: 12 }} data-tag-select-all>
              Select all
            </button>
          )}
          {picked.length > 0 && (
            <button onClick={() => setSelected(new Set())} className={button} style={{ ...buttonStyle, fontSize: 12 }} data-tag-clear>
              Clear
            </button>
          )}
        </div>
        {picked.length > 0 && (
          <div className="flex gap-2 mb-1.5" data-tag-leave-row>
            {pickedLeft < picked.length && (
              <button onClick={() => void leaveOut(true)} disabled={busy} className={`${button} flex-1`} style={buttonStyle} data-tag-leave-out>
                Leave out of the book
              </button>
            )}
            {pickedLeft > 0 && (
              <button onClick={() => void leaveOut(false)} disabled={busy} className={`${button} flex-1`} style={buttonStyle} data-tag-put-back>
                Put back ({pickedLeft})
              </button>
            )}
          </div>
        )}
        {list.length === 0 ? (
          <div className="flex items-center gap-2">
            <span className="text-xs flex-1" style={muted}>
              No audiences yet.
            </span>
            <button onClick={onManage} className={button} style={primary} data-open-audiences>
              Set up audiences
            </button>
          </div>
        ) : picked.length === 0 ? null : (
          // The audience choice shows once photos are picked, so the bar stays small on a phone's half sheet.
          <>
            <div className="flex gap-1.5 overflow-x-auto pb-1" role="radiogroup" aria-label="Audience" data-tag-targets>
              {list.map((a) => (
                <button
                  key={a.id}
                  onClick={() => setTarget(a.id)}
                  className="px-3 rounded-full border text-xs cursor-pointer inline-flex items-center gap-1.5 flex-shrink-0"
                  style={{ minHeight: TAP, borderColor: audience?.id === a.id ? a.color : 'var(--border-card)', boxShadow: audience?.id === a.id ? `inset 0 0 0 1px ${a.color}` : 'none', background: 'var(--bg-card)', color: 'var(--text-primary)' }}
                  role="radio"
                  aria-checked={audience?.id === a.id}
                  data-tag-target={a.id}
                >
                  <Swatch color={a.color} size={10} />
                  {a.name}
                </button>
              ))}
              <button onClick={onManage} className="px-3 rounded-full border text-xs cursor-pointer flex-shrink-0" style={{ minHeight: TAP, borderColor: 'var(--border-card)', ...muted }} data-open-audiences>
                Audiences...
              </button>
            </div>
            <div className="flex gap-2 mt-1">
              <button onClick={() => void act('add')} disabled={busy || !audience || picked.length === 0 || has === picked.length} className={`${button} flex-1`} style={primary} data-tag-add>
                Add {audience?.name ?? ''}
              </button>
              <button onClick={() => void act('remove')} disabled={busy || !audience || has === 0} className={`${button} flex-1`} style={buttonStyle} data-tag-remove>
                Take off
              </button>
            </div>
            <SnapshotFirst checked={snapFirst} onChange={setSnapFirst} />
            {audience && picked.length > 0 && (
              <p className="text-[11px] mt-1" style={muted} data-tag-has>
                {has === 0 ? `None of them is tagged for ${audience.name}.` : has === picked.length ? `All of them are tagged for ${audience.name}.` : `${has} of them ${has === 1 ? 'is' : 'are'} tagged for ${audience.name}.`}
              </p>
            )}
          </>
        )}
        {note && (
          <p className="text-[11px] mt-1" style={{ color: 'var(--text-primary)' }} data-tag-note>
            {note}
          </p>
        )}
      </div>
    </div>
  )
}

// ── Who gets this page (an item's In the book section) ───────────────────────

export function WhoGetsThisPage({
  book,
  itemId,
  title,
  pageCount,
  onManage,
  onUndoable,
}: {
  book: Book
  itemId: string
  /** How the item is named in the Undo ("Jul 5", a custom page's title). */
  title: string
  pageCount: number
  onManage: () => void
  onUndoable: (u: PanelUndo) => void
}) {
  const { audiences, itemAudiences, error } = useBookAudiences(book.id)
  const writes = useAudienceWrites(book.id)
  const list = useMemo(() => sortAudiences(audiences), [audiences])
  const mine = audiencesByItem(itemAudiences).get(itemId) ?? new Set<string>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const set = async (next: string[]) => {
    const { add, remove } = itemAudienceChanges(book.id, itemId, next, itemAudiences, writes.userId)
    if (!add.length && !remove.length) return
    setBusy(true)
    setProblem(null)
    try {
      await writes.changeItemAudiences(add, remove)
      const names = list.filter((a) => next.includes(a.id)).map((a) => a.name)
      onUndoable({
        message: names.length ? `${title}: only for ${names.join(', ')}.` : `${title}: for everyone.`,
        run: () => writes.changeItemAudiences(remove, add),
      })
    } catch (e) {
      setProblem((e as { message?: string })?.message ?? 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  const chip = (on: boolean, color?: string) => ({
    minHeight: TAP,
    borderColor: on ? color ?? 'var(--accent)' : 'var(--border-card)',
    boxShadow: on ? `inset 0 0 0 1px ${color ?? 'var(--accent)'}` : 'none',
    background: on && !color ? 'var(--accent)' : 'var(--bg-card)',
    color: on && !color ? '#fff' : 'var(--text-primary)',
  })

  return (
    <div className="mt-3 pt-3 border-t" style={{ borderColor: 'var(--border-card)' }} data-panel-field="who">
      <div className="text-xs font-medium mb-1.5">Who gets this page</div>
      <LoadProblem error={error} />
      {list.length === 0 ? (
        <div className="flex items-center gap-2">
          <span className="text-xs flex-1" style={muted}>
            Everyone. Set up audiences to make versions of the book for different people.
          </span>
          <button onClick={onManage} className={button} style={buttonStyle} data-open-audiences>
            Audiences
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" data-who-chips>
            <button
              onClick={() => void set([])}
              disabled={busy}
              className="px-3 rounded-full border text-xs cursor-pointer"
              style={chip(mine.size === 0)}
              aria-pressed={mine.size === 0}
              data-who="everyone"
            >
              Everyone
            </button>
            {list.map((a) => {
              const on = mine.has(a.id)
              return (
                <button
                  key={a.id}
                  onClick={() => void set(on ? [...mine].filter((x) => x !== a.id) : [...mine, a.id])}
                  disabled={busy}
                  className="px-3 rounded-full border text-xs cursor-pointer inline-flex items-center gap-1.5"
                  style={chip(on, a.color)}
                  aria-pressed={on}
                  data-who={a.id}
                >
                  <Swatch color={a.color} size={10} />
                  {a.name}
                </button>
              )
            })}
            <button onClick={onManage} className="px-3 rounded-full border text-xs cursor-pointer" style={{ minHeight: TAP, borderColor: 'var(--border-card)', ...muted }} data-open-audiences>
              Audiences...
            </button>
          </div>
          <p className="text-[11px] mt-1.5" style={muted} data-who-note>
            {mine.size === 0 ? 'Every version of the book has it.' : 'Only these versions have it; the others leave it out.'}
            {pageCount > 1 && ' This applies to all its pages. To keep one page from someone, tag its photos instead.'}
          </p>
        </>
      )}
      {problem && (
        <p className="text-xs mt-1" style={{ color: '#B3261E' }}>
          {problem}
        </p>
      )}
    </div>
  )
}
