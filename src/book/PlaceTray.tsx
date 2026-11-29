import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { format, parse } from 'date-fns'
import { fetchBookItems } from '../hooks/useBooks'
import { useUser } from '../hooks/useUser'
import { photoThumbUrl } from '../lib/helpers'
import type { Book, BookItem, BookPhotoRow } from '../types'
import { bookPhotoAsPhoto } from './model'
import { GAP_OPTIONS, PER_PAGE_OPTIONS, type PlanGroup } from './importPlan'
import { attachImported, createImportedItems, unplacePhotos, type AttachRecord } from './importData'
import { inRange, joinsEntry, RANGE_NOTE, type DayEntry } from './newBookPlan'
import { chunkBalanced } from './photoPages'
import { planTray, trayDoneLine, trayPhotos, trayPlanLine, trayRows, trayTopLine, type TrayChoices, type TrayPhoto } from './trayPlan'

/**
 * /book/:bookId/place-tray: "Place tray photos on their days". The book's
 * own photos that no page uses (the photo tray) and that have a capture
 * time go on their day: onto that day's journal entry page (as Import's
 * "Journal entry on this day: add these photos to it", on by default when
 * the entry prints; turned on for a skipped entry, it includes it again),
 * or onto photo pages of their own after everything already on that day.
 * The plan is Import's: days in capture order, optional time gap, Photos
 * per page, a tick per day and a tap per photo to leave it in the tray.
 * Nothing uploads: the photos are already in the book. Writes book_items
 * only (attachImported, createImportedItems). Undo stays on the summary
 * until the screen is left: it takes the photos back off (unplacePhotos)
 * and deletes the pages it made. Rules in src/book/trayPlan.ts.
 */

const TRIES = 3

const msg = (err: unknown) =>
  err instanceof Error ? err.message : err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err)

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

function niceDay(day: string): string {
  return format(parse(day, 'yyyy-MM-dd', new Date()), 'EEE, MMM d, yyyy')
}

function groupLabel(g: PlanGroup<TrayPhoto>, split: boolean): string {
  const base = niceDay(g.day)
  if (!split) return base
  const first = g.photos[0]?.takenAt?.slice(11, 16)
  const last = g.photos[g.photos.length - 1]?.takenAt?.slice(11, 16)
  return `${base}, ${first === last ? first : `${first} to ${last}`}`
}

type Stage = 'plan' | 'placing' | 'done' | 'undoing' | 'undone'

interface Done {
  attached: number
  entries: number
  pagePhotos: number
  pages: number
  stays: number
}

export default function PlaceTray({
  book,
  items,
  rows,
  entries,
}: {
  book: Book
  items: BookItem[]
  rows: BookPhotoRow[]
  /** The journal entries the book shows (id and day); null when they could not be read. */
  entries: { id: string; entry_date: string }[] | null
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useUser()
  const [stage, setStage] = useState<Stage>('plan')
  const [error, setError] = useState<string | null>(null)
  const [gap, setGap] = useState<number | null>(null)
  const [perPage, setPerPage] = useState<number | null>(null)
  const [join, setJoin] = useState<Record<string, boolean>>({})
  const [off, setOff] = useState<Set<string>>(new Set())
  const [stay, setStay] = useState<Set<string>>(new Set())
  const [done, setDone] = useState<Done | null>(null)
  const [made, setMade] = useState<{ ids: string[]; records: AttachRecord[] }>({ ids: [], records: [] })

  // The tray as it was when the screen opened: what was placed meanwhile drops out at Place.
  const [tray] = useState(() => trayPhotos(rows, items))
  const entryByDay: Map<string, DayEntry> | null = useMemo(
    () =>
      entries
        ? new Map(entries.map((e) => [e.entry_date, { id: e.id, included: items.find((i) => i.kind === 'entry' && i.entry_id === e.id)?.included ?? true }]))
        : null,
    [entries, items],
  )
  const choices: TrayChoices = { entryByDay, join, off, stay }
  const { groups, plan, stays } = planTray(tray.dated, tray.undated.length, { gap, perPage, choices })
  const attachCount = plan.attach.reduce((n, a) => n + a.photos.length, 0)
  const pagePhotoCount = plan.pages.reduce((n, p) => n + p.photos.length, 0)
  const split = groups.some((g) => g.part > 1)
  const range = { from: book.date_from ?? null, to: book.date_to ?? null }
  const busy = stage === 'placing' || stage === 'undoing'

  // Warn before leaving while photos are being placed or taken back.
  useEffect(() => {
    if (!busy) return
    const onLeave = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [busy])

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['book-items', book.id] })
    queryClient.invalidateQueries({ queryKey: ['book-photos', book.id] })
  }

  const place = async () => {
    setStage('placing')
    setError(null)
    const records: AttachRecord[] = []
    const ids: string[] = []
    const errors: string[] = []
    let pageGroups: { day: string; rows: BookPhotoRow[] }[] = []
    try {
      // Read the book's items again: photos placed meanwhile are left where they are, and entries are joined as they are now.
      const fresh = await withTries(() => fetchBookItems(book.id))
      const free = new Set(trayRows(rows, fresh).map((r) => r.id))
      const keep = (ps: TrayPhoto[]) => ps.filter((p) => free.has(p.key)).map((p) => p.row)
      pageGroups = plan.pages.map((g) => ({ day: g.day, rows: keep(g.photos) }))
      if (plan.attach.length) {
        try {
          const res = await attachImported(
            fresh,
            plan.attach.map((a) => ({ entryId: a.entryId, day: a.day, rows: keep(a.photos) })),
            user?.id ?? null,
            records,
          )
          // An entry gone from the book meanwhile: its photos get pages of their own.
          for (const m of res.missing) pageGroups.push(...(perPage ? chunkBalanced(m.rows, perPage) : [m.rows]).map((r) => ({ day: m.day, rows: r })))
        } catch (err) {
          errors.push(`Some photos could not be added to their journal entries' pages and are still in the tray: ${msg(err)}`)
        }
      }
      try {
        await createImportedItems(book.id, pageGroups, fresh, user?.id ?? null, perPage, ids)
      } catch (err) {
        errors.push(`Some photo pages could not be made; their photos are still in the tray: ${msg(err)}`)
      }
    } catch (err) {
      errors.push(`Could not read the book, so nothing was placed: ${msg(err)}`)
    }
    // Photos on the pages that were made: the groups with photos, in order, as many as there are new pages.
    const filled = pageGroups.filter((g) => g.rows.length > 0)
    const onPages = filled.slice(0, ids.length).reduce((n, g) => n + g.rows.length, 0)
    const onEntries = records.reduce((n, r) => n + r.added.length, 0)
    setMade({ ids, records })
    setDone({ attached: onEntries, entries: records.length, pagePhotos: onPages, pages: ids.length, stays: tray.dated.length + tray.undated.length - onEntries - onPages })
    if (errors.length) setError(errors.join(' '))
    refresh()
    setStage('done')
  }

  const undo = async () => {
    setStage('undoing')
    setError(null)
    try {
      await unplacePhotos(made.ids, made.records)
      refresh()
      setStage('undone')
    } catch (err) {
      setError(`Could not undo everything: ${msg(err)}`)
      refresh()
      setStage('done')
    }
  }

  const card = { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }
  const selectStyle = { borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-page)', color: 'var(--text-primary)' }
  const sizesOf = (key: string) => plan.pages.filter((p) => p.key === key || p.key.startsWith(`${key}~`)).map((p) => p.photos.length)
  const toggle = (set: (f: (s: Set<string>) => Set<string>) => void, key: string) =>
    set((s) => {
      const n = new Set(s)
      if (n.has(key)) n.delete(key)
      else n.add(key)
      return n
    })
  const back = () => navigate(`/book/${book.id}`)

  const attachToggle = (day: string) => {
    const joining = joinsEntry(day, choices)
    const skippedEntry = entryByDay?.get(day)?.included === false
    return (
      <label className="flex items-start gap-2 mb-2 text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
        <input type="checkbox" checked={joining} onChange={() => setJoin((j) => ({ ...j, [day]: !joining }))} className="mt-0.5" data-attach-day={day} />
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

  const dayCard = (g: PlanGroup<TrayPhoto>) => {
    const unticked = off.has(g.key)
    const placing = g.photos.filter((p) => !stay.has(p.key)).length
    const joining = joinsEntry(g.day, choices)
    const sizes = sizesOf(g.key)
    return (
      <div key={g.key} className="rounded-xl border p-3 mb-3" style={{ ...card, opacity: unticked ? 0.55 : 1 }} data-tray-day={g.key}>
        <label className="flex items-center gap-2 mb-2 cursor-pointer flex-wrap">
          <input type="checkbox" checked={!unticked} onChange={() => toggle(setOff, g.key)} data-tray-day-tick={g.key} />
          <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{groupLabel(g, split)}</span>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {unticked ? `${g.photos.length} photo${g.photos.length === 1 ? '' : 's'}, staying in the tray` : `${placing} photo${placing === 1 ? '' : 's'}`}
            {!unticked && !joining && perPage && sizes.length > 1 ? `, ${sizes.length} pages (${sizes.join(', ')})` : ''}
            {!inRange(g.day, range) ? ' (outside the book\'s dates)' : ''}
          </span>
        </label>
        {!unticked && entryByDay?.get(g.day) && attachToggle(g.day)}
        <div className="flex flex-wrap gap-1.5">
          {g.photos.map((p) => {
            const stays = unticked || stay.has(p.key)
            return (
              <button
                key={p.key}
                onClick={() => !unticked && toggle(setStay, p.key)}
                disabled={unticked}
                title={`${p.row.original_name ?? 'Photo'}\nTaken ${p.takenAt?.replace('T', ' ')}${stays ? '\nStays in the tray' : ''}`}
                aria-label={`${p.row.original_name ?? 'Photo'}, taken ${p.takenAt?.slice(11, 16)}${stays ? ', stays in the tray' : ''}`}
                aria-pressed={!stays}
                className="relative flex-shrink-0 rounded-md overflow-hidden cursor-pointer disabled:cursor-default"
                style={{ width: 64, height: 64, backgroundColor: 'var(--border-card)' }}
                data-tray-photo={p.key}
                data-stays={stays ? 'true' : undefined}
              >
                <img src={photoThumbUrl(bookPhotoAsPhoto(p.row))} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" style={{ opacity: stays ? 0.35 : 1 }} />
                {stays && !unticked && (
                  <span className="absolute inset-x-0 bottom-0 text-[9px] font-semibold text-white text-center py-0.5" style={{ backgroundColor: 'rgba(0,0,0,0.55)' }}>
                    Stays
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div className="pb-28">
      <div className="flex items-center gap-2 mb-4">
        <button onClick={back} disabled={busy} className="p-2 -ml-2 rounded-lg cursor-pointer disabled:opacity-40" style={{ color: 'var(--text-secondary)' }} aria-label="Back to the book">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <h1 className="flex-1 min-w-0 text-xl font-bold truncate" style={{ fontFamily: "'Playfair Display', serif", color: 'var(--text-primary)' }}>
          Place tray photos
        </h1>
      </div>

      <div className="rounded-xl border p-4 mb-4 text-xs space-y-1" style={{ ...card, color: 'var(--text-secondary)' }} data-tray-card>
        <div className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>{book.title}</div>
        <div data-tray-top>{trayTopLine(tray.dated.length, tray.undated.length)}</div>
        <div style={{ color: 'var(--text-primary)' }} data-range-note>{RANGE_NOTE}</div>
        <div style={{ color: 'var(--text-muted)' }}>
          Each photo goes on the day it was taken. Nothing is uploaded: the photos are already in this book.
        </div>
        {entries === null && <div style={{ color: '#B7791F' }}>Could not read this book's journal entries, so every day gets photo pages of its own.</div>}
      </div>

      {error && <p className="text-xs mb-3" style={{ color: '#E0504A' }} data-flow-error>{error}</p>}

      {stage === 'plan' && tray.dated.length === 0 && (
        <div className="rounded-xl border p-5 text-center" style={card}>
          <p className="text-sm mb-3" style={{ color: 'var(--text-primary)' }}>There is nothing to place: no photo in the tray has a capture date.</p>
          <button onClick={back} className="px-4 py-2 rounded-lg text-sm font-medium border cursor-pointer" style={{ borderColor: 'var(--border-card)', color: 'var(--accent)' }}>
            Back to the book
          </button>
        </div>
      )}

      {stage === 'plan' && tray.dated.length > 0 && (
        <>
          <div className="rounded-xl border p-4 mb-4 text-xs space-y-1" style={{ ...card, color: 'var(--text-secondary)' }}>
            <label className="flex items-center gap-2">
              <span>Pages:</span>
              <select value={gap ?? ''} onChange={(e) => setGap(e.target.value === '' ? null : Number(e.target.value))} className="rounded-lg border px-2 py-1 text-xs" style={selectStyle} data-tray-gap>
                {GAP_OPTIONS.map((o) => (
                  <option key={o.label} value={o.value ?? ''}>{o.label}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2">
              <span>Photos per page:</span>
              <select value={perPage ?? ''} onChange={(e) => setPerPage(e.target.value === '' ? null : Number(e.target.value))} className="rounded-lg border px-2 py-1 text-xs" style={selectStyle} data-tray-per-page>
                {PER_PAGE_OPTIONS.map((o) => (
                  <option key={o.label} value={o.value ?? ''}>{o.label}</option>
                ))}
              </select>
            </label>
            <div style={{ color: 'var(--text-muted)' }}>
              {perPage === 1
                ? 'Each photo gets a page of its own, printed as a full photo.'
                : perPage
                ? `Each page below is split in capture order into pages of up to ${perPage}, as even as possible (7 at 3 per page: 3, 2, 2).`
                : 'Auto: one page per group; photos that do not fit continue on the next page.'}
              {entryByDay && entryByDay.size ? ' Photos joining a journal entry are laid out with the entry.' : ''}
            </div>
            <div style={{ color: 'var(--text-muted)' }}>
              Tap a photo to leave it in the tray, or untick a day. Photo pages go after anything already on their day.
            </div>
          </div>

          {groups.map(dayCard)}

          <div className="fixed left-0 right-0 bottom-0 z-30 border-t px-4 py-3" style={{ ...card, paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
            <div className="max-w-2xl mx-auto">
              <div className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }} data-plan-line>
                {trayPlanLine({ attached: attachCount, entries: plan.attach.length, pagePhotos: pagePhotoCount, pages: plan.pages.length, stays })}
              </div>
              <div className="flex gap-2">
                <button onClick={back} className="px-4 py-2.5 rounded-lg text-sm font-medium border cursor-pointer" style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)', minHeight: 44 }}>
                  Cancel
                </button>
                <button
                  onClick={() => void place()}
                  disabled={plan.photos.length === 0}
                  className="flex-1 px-4 py-2.5 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)', minHeight: 44 }}
                  data-tray-place
                >
                  {plan.photos.length === 0 ? 'Nothing to place' : `Place ${plan.photos.length} photo${plan.photos.length === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {busy && (
        <div className="rounded-xl border p-5 text-center text-sm" style={{ ...card, color: 'var(--text-primary)' }} data-tray-busy>
          {stage === 'placing' ? 'Placing photos on their days...' : 'Putting the photos back in the tray...'}
          <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Keep this screen open until it finishes.</div>
        </div>
      )}

      {(stage === 'done' || stage === 'undone') && done && (
        <div className="rounded-xl border p-5" style={card} data-tray-done>
          <p className="text-sm mb-3" style={{ color: 'var(--text-primary)' }} data-done-line>
            {trayDoneLine({ ...done, undone: stage === 'undone' })}
          </p>
          {stage === 'done' && done.attached + done.pagePhotos > 0 && (
            <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>
              Undo puts every photo placed here back in the tray and removes the pages made for them. It stays here until you leave this screen.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {stage === 'done' && done.attached + done.pagePhotos > 0 && (
              <button
                onClick={() => void undo()}
                className="px-4 py-2 rounded-lg text-sm font-medium border cursor-pointer"
                style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', minHeight: 44 }}
                data-tray-undo
              >
                Undo
              </button>
            )}
            <button
              onClick={back}
              className="px-4 py-2 rounded-lg text-sm font-medium text-white cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', minHeight: 44 }}
              data-tray-back
            >
              Back to the book
            </button>
            {stage === 'done' && (
              <button
                onClick={() => navigate(`/book/${book.id}/preview`)}
                className="px-4 py-2 rounded-lg text-sm font-medium border cursor-pointer"
                style={{ borderColor: 'var(--border-card)', color: 'var(--accent)', minHeight: 44 }}
              >
                Preview
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
