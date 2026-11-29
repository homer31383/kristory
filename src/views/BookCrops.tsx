import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { format, parse } from 'date-fns'
import { useBookItemsRealtime } from '../hooks/useBooks'
import { BookThemeContext, bookTheme } from '../book/tokens'
import { useBookPagination } from '../hooks/useBookPagination'
import { matTone } from '../book/catalog'
import { cropOf, type Size } from '../book/crop'
import { FlagChip } from '../book/components'
import { SlotThumb } from '../book/ScaledPage'
import { pageSlotInches } from '../book/editing'
import { cropFlag, cropLimit, dpiFlag, photoReadings, type BookPage, type ItemFlag } from '../book/paginate'
import type { BookPhoto } from '../book/model'
import { previewEditUrl } from '../book/editor/url'

/** One placed photo: where it is, who owns the crop, and how it prints. */
interface Placed {
  key: string
  page: BookPage
  index: number
  itemId: string
  photo: BookPhoto
  slotIn: Size
  flags: ItemFlag[]
  rank: number
}

/**
 * /book/:bookId/crops: every photo placed in the book, in the shape of its
 * slot, flagged ones (low DPI, crop loss) first. Tapping one opens the
 * preview's edit panel at that page with the photo selected, where its crop
 * is set (the one editor; see ItemEditorPanel).
 */
export default function BookCrops() {
  const { bookId } = useParams<{ bookId: string }>()
  const navigate = useNavigate()
  const { book, items, isLoading, error, pagination } = useBookPagination(bookId)
  useBookItemsRealtime(bookId)
  const [onlyFlagged, setOnlyFlagged] = useState(false)

  const itemById = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items])

  const placed = useMemo<Placed[]>(() => {
    if (!book || !pagination) return []
    const out: Placed[] = []
    for (const page of pagination.pages) {
      if (page.kind !== 'entry' && page.kind !== 'continued') continue
      const readings = photoReadings(book, page)
      page.photos.forEach((p, index) => {
        const itemId = page.itemIds.find((id) => itemById.get(id)?.photo_ids.some((s) => s.photo_id === p.photo.id))
        const slotIn = pageSlotInches(book, page, index)
        if (!itemId || !slotIn) return
        const r = readings[index]
        const flags = [r?.dpi != null ? dpiFlag(r.dpi) : null, r?.crop ? cropFlag(r.crop, cropLimit(page)) : null].filter((f): f is ItemFlag => !!f)
        const rank = flags.some((f) => f.severity === 'hard') ? 0 : flags.length ? 1 : 2
        out.push({ key: `${itemId}:${p.photo.id}`, page, index, itemId, photo: p.photo, slotIn, flags, rank })
      })
    }
    return out.sort((a, b) => a.rank - b.rank || a.page.number - b.page.number || a.index - b.index)
  }, [book, pagination, itemById])

  if (isLoading) return <Shell>Loading...</Shell>
  if (error) return <Shell>Could not load the book: {error.message}</Shell>
  if (!book) return <Shell>This book does not exist.</Shell>

  const flaggedCount = placed.filter((p) => p.rank < 2).length
  const shown = onlyFlagged ? placed.filter((p) => p.rank < 2) : placed

  return (
    <BookThemeContext.Provider value={bookTheme(book.theme)}>
      <div className="min-h-screen" style={{ backgroundColor: 'var(--bg-page)', color: 'var(--text-primary)' }}>
        <div className="sticky top-0 z-20 border-b" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }}>
          <div className="max-w-6xl mx-auto px-4 py-2 flex items-center gap-2 flex-wrap">
            <button
              onClick={() => navigate(`/book/${book.id}`)}
              className="w-9 h-9 flex items-center justify-center rounded-lg cursor-pointer flex-shrink-0"
              style={{ color: 'var(--text-secondary)' }}
              aria-label="Back to the book"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold truncate">Crops</div>
              <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                {book.title} · {placed.length} photos · {flaggedCount} flagged
              </div>
            </div>
            <label className="flex items-center gap-1.5 text-xs cursor-pointer">
              <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} style={{ accentColor: 'var(--accent)' }} />
              Flagged only
            </label>
          </div>
        </div>

        <div className="max-w-6xl mx-auto px-4 py-4">
          {shown.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              {onlyFlagged ? 'No photo is flagged.' : 'No photos are placed in this book yet.'}
            </p>
          ) : (
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
              {shown.map((p) => (
                <button
                  key={p.key + p.page.number}
                  onClick={() => navigate(previewEditUrl(book.id, p.itemId, { page: p.page.number, photo: p.photo.id }))}
                  className="flex flex-col items-center gap-1 p-2 rounded-xl border cursor-pointer text-left"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }}
                >
                  <div className="w-full flex items-center justify-center" style={{ height: 130 }}>
                    <SlotThumb
                      photo={p.photo}
                      slotIn={p.slotIn}
                      crop={cropOf(itemById.get(p.itemId)?.photo_ids.find((s) => s.photo_id === p.photo.id))}
                      mat={matTone(p.page.layout)}
                      width={Math.round(Math.min(130, (130 * p.slotIn.w) / p.slotIn.h))}
                    />
                  </div>
                  <div className="w-full text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    p. {p.page.number}
                    {p.page.entryDate && ` · ${format(parse(p.page.entryDate, 'yyyy-MM-dd', new Date()), 'MMM d')}`}
                  </div>
                  {p.flags.length > 0 && (
                    <div className="w-full flex flex-wrap gap-1">
                      {p.flags.map((f) => (
                        <FlagChip key={f.kind} flag={f} />
                      ))}
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </BookThemeContext.Provider>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen p-6 text-sm" style={{ backgroundColor: 'var(--bg-page)', color: 'var(--text-secondary)' }}>
      {children}
    </div>
  )
}
