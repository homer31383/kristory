import { useMemo, useState } from 'react'
import { addDays, differenceInCalendarDays, format, parse } from 'date-fns'
import { photoThumbUrl } from '../../lib/helpers'
import { useJournalPhotos } from '../../hooks/useBooks'
import { bookPhotoAsPhoto, type BookPhoto, type ItemView } from '../model'
import { wallTimeOf } from '../trayPlan'
import type { BookPhotoRow } from '../../types'
import { NEARBY_DAYS } from './parts'

/**
 * "Choose from the book" (Replace photo): every photo the book can use,
 * grouped by day, the page's own day first, then the photo tray, then the
 * book's other days nearest first (journal photos and the book's own photos
 * taken that day), the journal's nearby days, and undated book photos.
 * Photos already on a page carry where ("p. 12"); a tap picks one. Lazy:
 * loaded only when the picker opens. Reads only.
 */

const GROUPS_PER_PAGE = 20

interface Group {
  key: string
  label: string
  photos: BookPhoto[]
}

const dayText = (d: string) => format(parse(d, 'yyyy-MM-dd', new Date()), 'EEE, MMM d, yyyy')

export default function ReplacePicker({
  day,
  views,
  bookPhotos,
  trayIds,
  usedOn,
  blocked,
  onPick,
}: {
  /** The page's day (yyyy-MM-dd), or null for an undated custom page. */
  day: string | null
  views: ItemView[]
  bookPhotos: BookPhotoRow[]
  /** Book photo keys no item uses (the photo tray). */
  trayIds: Set<string>
  /** Where a photo prints now: "p. 12", "here". */
  usedOn: Map<string, string>
  /** Photos that cannot be picked here, with why. */
  blocked: Map<string, string>
  onPick: (photo: BookPhoto) => void
}) {
  const [shown, setShown] = useState(GROUPS_PER_PAGE)
  const d0 = day ? parse(day, 'yyyy-MM-dd', new Date()) : null
  const nearbyQ = useJournalPhotos(
    d0 ? format(addDays(d0, -NEARBY_DAYS), 'yyyy-MM-dd') : null,
    d0 ? format(addDays(d0, NEARBY_DAYS), 'yyyy-MM-dd') : null,
  )

  const groups = useMemo(() => {
    const own = bookPhotos.map((r) => ({ photo: bookPhotoAsPhoto(r), day: wallTimeOf(r.taken_at)?.slice(0, 10) ?? null }))
    const byDay = new Map<string, BookPhoto[]>()
    const add = (d: string, p: BookPhoto) => {
      const list = byDay.get(d) ?? []
      if (!list.some((x) => x.id === p.id)) list.push(p)
      byDay.set(d, list)
    }
    for (const v of views) {
      if (v.custom) continue
      for (const p of [...v.entry.photos].sort((a, b) => a.display_order - b.display_order)) add(v.entry.entry_date, { ...p, entry_date: v.entry.entry_date })
    }
    for (const p of nearbyQ.data ?? []) add(p.entry_date, p)
    for (const o of own) if (o.day) add(o.day, o.photo)
    const seen = new Set<string>()
    const take = (list: BookPhoto[]) => list.filter((p) => !seen.has(p.id) && (seen.add(p.id), true))
    const out: Group[] = []
    if (day) {
      const list = take(byDay.get(day) ?? [])
      out.push({ key: `day:${day}`, label: `This page's day, ${dayText(day)}`, photos: list })
    }
    const tray = take(own.filter((o) => trayIds.has(o.photo.id)).map((o) => o.photo))
    if (tray.length) out.push({ key: 'tray', label: `In the photo tray (${tray.length})`, photos: tray })
    const days = [...byDay.keys()]
      .filter((d) => d !== day)
      .sort((a, b) => {
        if (!d0) return a.localeCompare(b)
        const da = Math.abs(differenceInCalendarDays(parse(a, 'yyyy-MM-dd', new Date()), d0))
        const db = Math.abs(differenceInCalendarDays(parse(b, 'yyyy-MM-dd', new Date()), d0))
        return da - db || a.localeCompare(b)
      })
    for (const d of days) {
      const list = take(byDay.get(d) ?? [])
      if (list.length) out.push({ key: `day:${d}`, label: dayText(d), photos: list })
    }
    const undated = take(own.filter((o) => !o.day).map((o) => o.photo))
    if (undated.length) out.push({ key: 'undated', label: 'Book photos with no date', photos: undated })
    return out
  }, [views, bookPhotos, nearbyQ.data, day, d0, trayIds])

  return (
    <div className="rounded-lg border p-2 mt-2" style={{ borderColor: 'var(--border-card)' }} data-replace-picker>
      <div className="max-h-96 overflow-y-auto space-y-3 pr-1">
        {groups.slice(0, shown).map((g) => (
          <div key={g.key} data-replace-group={g.key}>
            <div className="text-[11px] mb-1 font-medium" style={{ color: 'var(--text-secondary)' }}>
              {g.label}
            </div>
            {g.photos.length === 0 ? (
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {nearbyQ.isLoading ? 'Loading...' : 'No photos on this day.'}
              </p>
            ) : (
              <div className="grid gap-1.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(64px, 1fr))' }}>
                {g.photos.map((p) => {
                  const why = blocked.get(p.id)
                  const where = usedOn.get(p.id)
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => !why && onPick(p)}
                      disabled={!!why}
                      title={why ?? (where ? `Already on ${where}` : 'Use this photo')}
                      aria-label={why ? `Not available: ${why}` : `Use this photo${where ? `, already on ${where}` : ''}`}
                      className="relative aspect-square rounded overflow-hidden cursor-pointer disabled:cursor-default disabled:opacity-40"
                      style={{ minHeight: 44, minWidth: 44 }}
                      data-replace-pick={p.id}
                    >
                      <img src={photoThumbUrl(p)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      {where && (
                        <span
                          className="absolute left-0.5 bottom-0.5 px-1 rounded text-[10px] font-medium"
                          style={{ background: 'rgba(20,32,74,0.78)', color: '#fff' }}
                          data-replace-used
                        >
                          {where}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        ))}
        {groups.length > shown && (
          <button type="button" onClick={() => setShown(shown + GROUPS_PER_PAGE)} className="w-full text-xs font-medium cursor-pointer" style={{ color: 'var(--accent)', minHeight: 44 }}>
            Show more days ({groups.length - shown} more)
          </button>
        )}
      </div>
    </div>
  )
}
