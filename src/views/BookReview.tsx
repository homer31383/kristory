import type { ChapterPageView } from '../book/chapterPage'
import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { format, formatDistanceToNow, parse } from 'date-fns'
import {
  ensurePhotoSize,
  invalidateBookPhotos,
  useBookItemsRealtime,
  useCreateCustomItem,
  useKristoryUsers,
  usePhotoSizeBackfill,
  useSyncBookItems,
  useUpdateBookItems,
  useMoveBookItems,
} from '../hooks/useBooks'
import { BookThemeContext, bookTheme } from '../book/tokens'
import { useBookPagination } from '../hooks/useBookPagination'
import { bookPhotoAsPhoto, heroIdFor, isBookPhotoId, withItem, type BookPhoto, type ItemView } from '../book/model'
import type { NewPageType, Placement } from '../book/custom'
import { paginate, photoFlagsByItem, type BookPage, type ItemFlag } from '../book/paginate'
import { planBatch, type BatchPlan, type PickChoice } from '../book/layoutChoice'
import { planFill } from '../book/sizeEdit'
import { planColorAll } from '../book/mixColors'
import { colorLabel, type PageColor } from '../book/pageColor'
import { itemAllPages, leftOutLine } from '../book/leaveOut'
import { AddPhotosSheet, PhotoSheet, PhotoStrip } from '../book/ReviewPhotos'
import { BookDefs } from '../book/layouts'
import type { BookItem, BookPhotoSlot } from '../types'
import { previewEditUrl } from '../book/editor/url'
import { makeFullPage, materialize } from '../book/photoPages'
import { UndoToast } from '../book/UndoToast'
import { datedTrayCount } from '../book/trayPlan'
import { bookPhotoKeys } from '../book/faceCrop'
import { LayoutSelectionBar } from '../book/LayoutSelection'
import { checkDays, groupOf } from '../book/combine'
import { isMoved, moveItem, moveTargetBy, orderItemOf, resetToDateOrder, undoMoves, type KeyMove, type MoveTarget, type OrderItem } from '../book/reorder'
import { LAYOUTS, type LayoutId } from '../book/catalog'
import { AuthorBadge, FlagChip, PageThumb } from '../book/components'

const inputStyle = {
  backgroundColor: 'var(--input-bg)',
  borderColor: 'var(--border-card)',
  color: 'var(--text-primary)',
}

type Filter = 'all' | 'included' | 'skipped' | 'flagged' | 'not-done'
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'included', label: 'In book' },
  { value: 'skipped', label: 'Skipped' },
  { value: 'flagged', label: 'Flagged' },
  { value: 'not-done', label: 'Not done' },
]

function pageRange(pages: number[] | undefined) {
  if (!pages || pages.length === 0) return null
  const lo = Math.min(...pages)
  const hi = Math.max(...pages)
  return lo === hi ? `p. ${lo}` : `p. ${lo}-${hi}`
}

export default function BookReview() {
  const { bookId } = useParams<{ bookId: string }>()
  const navigate = useNavigate()
  const { book, entries, items, isLoading, error: entriesError, views, pagination, bookTrip, measured, coverData, bookPhotos, photoById, fit, faces } =
    useBookPagination(bookId)
  const queryClient = useQueryClient()
  const { data: users = [] } = useKristoryUsers()
  const updateItems = useUpdateBookItems(bookId ?? '')
  const createCustom = useCreateCustomItem(bookId ?? '')
  const [filter, setFilter] = useState<Filter>('all')
  // Where the "Add page" menu is open: 'start', 'end' or an item id.
  const [addAt, setAddAt] = useState<string | null>(null)
  const [addError, setAddError] = useState<string | null>(null)
  // The open photo sheet: one photo's actions, or the tray of photos to add.
  const [sheet, setSheet] = useState<{ kind: 'photo'; itemId: string; photoId: string } | { kind: 'add'; itemId: string } | null>(null)
  // The last removal, layout change or full page, so it can be undone.
  const [undo, setUndo] = useState<{ message: string; restore: () => void } | null>(null)
  // Several pages selected for one layout (their first pages).
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const clearUndo = useCallback(() => setUndo(null), [])

  // Reordering (drag on desktop, Move up or down on a phone, Reset to date
  // order). Rows are memoized and keep their first handlers, so these are
  // stable and read the latest order through a ref.
  const moveItems = useMoveBookItems(bookId ?? '')
  const latest = useRef<{ order: OrderItem[]; shown: string[]; mutate: (moves: KeyMove[]) => void }>({ order: [], shown: [], mutate: () => {} })
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<{ id: string; where: 'before' | 'after' } | null>(null)
  const [moveError, setMoveError] = useState<string | null>(null)
  const runMoves = useCallback((moves: KeyMove[] | null, message: string) => {
    if (moves === null) {
      setMoveError('Could not find room to move it there. Try a nearby spot.')
      return
    }
    setMoveError(null)
    if (moves.length === 0) return
    const { order, mutate } = latest.current
    const back = undoMoves(order, moves)
    mutate(moves)
    setUndo({ message, restore: () => latest.current.mutate(back) })
  }, [])
  const moveTo = useCallback(
    (id: string, target: MoveTarget) => runMoves(moveItem(latest.current.order, id, target), 'Moved.'),
    [runMoves],
  )
  const moveBy = useCallback(
    (id: string, dir: -1 | 1) => {
      const target = moveTargetBy(latest.current.shown, id, dir)
      if (target) moveTo(id, target)
    },
    [moveTo],
  )
  const resetOne = useCallback(
    (id: string) => runMoves(resetToDateOrder(latest.current.order, [id]), 'Back in date order.'),
    [runMoves],
  )

  const photoFlags = useMemo(
    () => (book && pagination ? photoFlagsByItem(book, views, pagination.pages, pagination.leftOutPhotos) : new Map<string, Map<string, ItemFlag[]>>()),
    [book, views, pagination],
  )

  useBookItemsRealtime(bookId)
  useSyncBookItems(book, entries, items)
  const measuring = usePhotoSizeBackfill(book, entries)

  const userName = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users])

  // Select pages for a layout: the selected items with their pages, and the whole book laid out with some of them changed (a preview).
  const chosenViews = useMemo(() => views.filter((v) => selected.has(v.item.id)), [views, selected])
  // Combined days (051): two or more selected days open the preview panel's Days on this page with them ticked.
  const combineSel = useMemo(() => {
    if (!bookId || chosenViews.length < 2) return null
    const check = checkDays(
      views.filter((v) => v.item.included),
      chosenViews.map((v) => v.item.id),
      !!book?.trip_id,
    )
    const ids = check.ordered.map((v) => v.item.id)
    return { ok: check.ok, reason: check.reason, onCombine: () => navigate(previewEditUrl(bookId, ids[0], { combine: ids })) }
  }, [bookId, chosenViews, views, book?.trip_id, navigate])
  const batchItems = useMemo(() => chosenViews.map((view) => ({ view, pages: itemAllPages(pagination ?? null, view.item.id) })), [chosenViews, pagination])
  const paginateAll = useCallback(
    (changed: BookItem[]) => {
      if (!book || !pagination) return null
      const byId = new Map(changed.map((i) => [i.id, i]))
      return paginate(book, views.map((v) => (byId.has(v.item.id) ? withItem(v, byId.get(v.item.id)!, photoById) : v)), bookTrip, fit)
    },
    [book, pagination, views, photoById, bookTrip, fit],
  )
  const planLayout = useCallback(
    (layout: LayoutId, choice: PickChoice) => (book ? planBatch(book, batchItems, layout, choice, paginateAll) : null),
    [book, batchItems, paginateAll],
  )

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-20 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--bg-card)' }} />
        ))}
      </div>
    )
  }
  if (!book) {
    return (
      <div className="text-center py-16">
        <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>This book does not exist.</p>
        <button onClick={() => navigate('/book')} className="px-4 py-2 rounded-lg text-sm font-medium text-white cursor-pointer" style={{ backgroundColor: 'var(--accent)' }}>
          All books
        </button>
      </div>
    )
  }
  if (entriesError) {
    return <p className="text-sm" style={{ color: '#E0504A' }}>Could not load the entries: {(entriesError as Error).message}</p>
  }

  const pageCount = pagination?.pages.length ?? 0
  const includedCount = pagination?.includedCount ?? 0
  const doneCount = views.filter((v) => v.item.included && v.item.done).length
  // Left out of the printed book (050): whole entries and custom pages with Include off, and single pages.
  const leftEntries = views.filter((v) => !v.item.included && !v.custom).length
  const leftPages = views.filter((v) => !v.item.included && v.custom).length + (pagination?.leftOut.length ?? 0)
  const leftParts = [leftEntries && `${leftEntries} entr${leftEntries === 1 ? 'y' : 'ies'}`, leftPages && `${leftPages} page${leftPages === 1 ? '' : 's'}`].filter(Boolean)
  // The photo tray: the book's own photos no page uses, those with a capture date (Place tray photos on their days).
  const trayDated = datedTrayCount(bookPhotos, items)
  // "Center crops on faces" (052): the book's photos the face finder has not checked yet (Find faces, in book settings).
  const facesToFind = book.face_crops && faces ? bookPhotoKeys(items, bookPhotos).filter((k) => photoById.has(k) && !faces.has(k)).length : 0
  const over = pageCount > book.page_limit

  const flagsOf = (v: ItemView): ItemFlag[] => pagination?.flagsByItem.get(v.item.id) ?? []
  const visible = views.filter((v) => {
    switch (filter) {
      case 'included': return v.item.included
      case 'skipped': return !v.item.included
      case 'flagged': return v.item.included && flagsOf(v).length > 0
      case 'not-done': return v.item.included && !v.item.done
      default: return true
    }
  })

  const order = views.map((v) => orderItemOf(v.item, v.entry.entry_date))
  const movedIds = new Set(order.filter(isMoved).map((o) => o.id))
  latest.current = { order, shown: visible.map((v) => v.item.id), mutate: moveItems.mutate }
  const endDrag = () => {
    setDragId(null)
    setDropAt(null)
  }

  const setIncluded = (ids: string[], included: boolean) => {
    if (ids.length) updateItems.mutate({ ids, patch: { included } })
  }

  const addPage = (type: NewPageType | 'dedication', place: Placement) => {
    setAddAt(null)
    setAddError(null)
    // One dedication per book: it is a book setting, printed on page 3.
    if (type === 'dedication') return navigate(`/book/${book.id}/settings`)
    createCustom.mutate(
      { type, place, items: items ?? [] },
      {
        onSuccess: (item) => navigate(previewEditUrl(book.id, item.id)),
        onError: (err) => setAddError(err instanceof Error ? err.message : 'Could not add the page.'),
      },
    )
  }
  // Photo changes save like the editor's: photo_ids, with the hero kept in step.
  const setSlots = (itemId: string, next: BookPhotoSlot[]) =>
    updateItems.mutate({ ids: [itemId], patch: { photo_ids: next, hero_photo_id: heroIdFor(next) } })
  const removePhoto = (v: ItemView, photoId: string) => {
    const before = v.item.photo_ids
    setUndo({ message: 'Photo removed from the book.', restore: () => setSlots(v.item.id, before) })
    setSlots(v.item.id, v.item.photo_ids.filter((s) => s.photo_id !== photoId))
  }
  // Make full page: the photo goes on a page of its own just after its page, crop kept (src/book/photoPages.ts).
  // One layout for the first page of every selected page; Auto clears it. Undo puts each one's own back.
  const applyLayout = (layout: LayoutId | null) => {
    const chosen = views.filter((v) => selected.has(v.item.id))
    if (!chosen.length) return
    const before = chosen.map((v) => [v.item.id, v.item.layout_override] as const)
    updateItems.mutate({ ids: chosen.map((v) => v.item.id), patch: { layout_override: layout } })
    setUndo({
      message: `${layout ? LAYOUTS[layout].label : 'Auto'} on ${chosen.length} page${chosen.length === 1 ? '' : 's'}.`,
      restore: () => {
        const byValue = new Map<string | null, string[]>()
        for (const [id, value] of before) byValue.set(value, [...(byValue.get(value) ?? []), id])
        for (const [value, ids] of byValue) updateItems.mutate({ ids, patch: { layout_override: value } })
      },
    })
  }
  // A layout with fewer or more slots than some first pages have photos (src/book/layoutChoice.ts): planned for all, then applied per item.
  const applyPlans = (plans: BatchPlan[], layout: LayoutId) => {
    const changed = plans.filter((p) => JSON.stringify(p.before) !== JSON.stringify(p.after))
    for (const p of changed) updateItems.mutate({ ids: [p.itemId], patch: p.after })
    setUndo({
      message: `${LAYOUTS[layout].label} on ${plans.length} page${plans.length === 1 ? '' : 's'}.`,
      restore: () => {
        for (const p of changed) updateItems.mutate({ ids: [p.itemId], patch: p.before })
      },
    })
  }
  // Fill the page (049 photo sizes) on or off for every page of the selected items whose photos can grow.
  const fillAll = (on: boolean) => {
    const r = planFill(
      batchItems.map((b) => ({ itemId: b.view.item.id, pages: b.pages, list: b.view.item.photo_sizes ?? [] })),
      on,
    )
    for (const c of r.changes) updateItems.mutate({ ids: [c.itemId], patch: { photo_sizes: c.after } })
    const cannot = r.cannot ? ` ${r.cannot} page${r.cannot === 1 ? '' : 's'} cannot grow (the layout keeps its photos as designed).` : ''
    setUndo({
      message:
        r.pages === 0
          ? `No page changed.${cannot}`
          : `${on ? 'Fill the page' : 'Designed height'} on ${r.pages} page${r.pages === 1 ? '' : 's'}.${cannot}`,
      restore: () => {
        for (const c of r.changes) updateItems.mutate({ ids: [c.itemId], patch: { photo_sizes: c.before } })
      },
    })
  }
  // Page color (056) on every page of the selected items; null: as designed. A shared page's pick goes on its first item.
  const colorAll = (color: PageColor | null) => {
    if (!pagination) return
    const r = planColorAll(
      batchItems.map((b) => ({ itemId: b.view.item.id, pages: b.pages })),
      pagination.allByItem,
      views.map((v) => v.item),
      color,
    )
    for (const w of r.writes) updateItems.mutate({ ids: [w.itemId], patch: { page_colors: w.after } })
    setUndo({
      message: r.pages === 0 ? 'No page can take a color here.' : `${color ? colorLabel(color) : 'As designed'} on ${r.pages} page${r.pages === 1 ? '' : 's'}.`,
      restore: () => {
        for (const w of r.writes) updateItems.mutate({ ids: [w.itemId], patch: { page_colors: w.before } })
      },
    })
  }
  const makeFull = (v: ItemView, photoId: string) => {
    const next = makeFullPage(materialize(v.item.photo_ids, itemAllPages(pagination ?? null, v.item.id)), photoId)
    if (!next) return
    const before = v.item.photo_ids
    setUndo({ message: 'Photo moved to a full page.', restore: () => setSlots(v.item.id, before) })
    setSlots(v.item.id, next)
  }
  const addPhoto = (v: ItemView, photo: BookPhoto) => {
    if (v.item.photo_ids.some((s) => s.photo_id === photo.id)) return
    setSlots(v.item.id, [...v.item.photo_ids, { photo_id: photo.id }])
    // Older journal photos have no size yet; measure it, as the editor does.
    if (!isBookPhotoId(photo.id) && (!photo.width || !photo.height)) ensurePhotoSize(photo).then(() => invalidateBookPhotos(queryClient))
  }
  /** Photos that could join this item: its own day's unused photos, or the book's for a custom page. */
  const candidatesOf = (v: ItemView): BookPhoto[] => {
    const used = new Set(v.item.photo_ids.map((s) => s.photo_id))
    const pool: BookPhoto[] = v.custom
      ? (bookPhotos ?? []).map(bookPhotoAsPhoto)
      : v.entry.photos.map((p) => ({ ...p, entry_date: v.entry.entry_date }))
    return pool.filter((p) => !used.has(p.id))
  }

  const menu = (key: string, place: Placement) =>
    addAt === key ? <AddPageMenu busy={createCustom.isPending} onPick={(t) => addPage(t, place)} onClose={() => setAddAt(null)} /> : null

  const scrollToItem = (itemId: string) => {
    setFilter('all')
    requestAnimationFrame(() =>
      document.getElementById(`book-item-${itemId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    )
  }

  return (
    <BookThemeContext.Provider value={bookTheme(book.theme)}>
      <div className="pb-24">
        {/* Header */}
        <div className="flex items-center gap-2 mb-3">
          <button
            onClick={() => navigate('/book')}
            className="w-10 h-10 flex items-center justify-center rounded-lg cursor-pointer flex-shrink-0"
            style={{ color: 'var(--text-secondary)' }}
            aria-label="All books"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <h1 className="flex-1 min-w-0 text-xl font-bold truncate" style={{ fontFamily: "'Playfair Display', serif", color: 'var(--text-primary)' }}>
            {book.title}
          </h1>
          <button
            onClick={() => navigate(`/book/${book.id}/preview`)}
            className="px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer"
            style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }}
          >
            Preview
          </button>
          <button
            onClick={() => navigate(`/book/${book.id}/crops`)}
            className="px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer"
            style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }}
          >
            Crops
          </button>
          <button
            onClick={() => navigate(`/book/${book.id}/print`)}
            className="hidden md:block px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer"
            style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }}
          >
            Print
          </button>
          <button
            onClick={() => navigate(`/book/${book.id}/settings`)}
            className="px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer"
            style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }}
          >
            Settings
          </button>
        </div>


        {/* Summary and page meter */}
        <div className="rounded-xl border p-4 mb-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }}>
          <div className="text-sm font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>
            {includedCount} of {views.length} in the book, {pageCount} pages
          </div>
          <div className="h-2 rounded-full overflow-hidden mb-1.5" style={{ backgroundColor: 'var(--border-card)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${Math.min(100, (pageCount / book.page_limit) * 100)}%`,
                backgroundColor: over ? '#E0504A' : 'var(--accent)',
              }}
            />
          </div>
          <div className="flex justify-between text-xs" style={{ color: over ? '#E0504A' : 'var(--text-secondary)' }}>
            <span>
              {over ? `${pageCount - book.page_limit} pages over the ${book.page_limit} page limit` : `${book.page_limit - pageCount} pages left of ${book.page_limit}`}
            </span>
            <span style={{ color: 'var(--text-secondary)' }}>{doneCount} of {includedCount} done</span>
          </div>
          {leftParts.length > 0 && (
            <button
              onClick={() => navigate(`/book/${book.id}/preview?left=1`)}
              className="text-xs mt-2 cursor-pointer hover:underline text-left"
              style={{ color: 'var(--accent)', minHeight: 32 }}
              data-leftout-link
            >
              Left out: {leftParts.join(', ')} (see them in the Preview)
            </button>
          )}
          {pagination && !measured && (
            <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
              Loading the book fonts. Page counts are estimates until they load.
            </p>
          )}
          {measuring && (
            <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
              Measuring older photos ({measuring.done} of {measuring.total}). Layouts and DPI flags fill in as it goes.
            </p>
          )}
          <div className="flex flex-wrap gap-2 mt-3">
            <button
              onClick={() => navigate(`/book/${book.id}/add-entries`)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer"
              style={{ borderColor: 'var(--border-card)', color: 'var(--accent)' }}
            >
              Add journal entries
            </button>
            <button
              onClick={() => navigate(`/book/${book.id}/import`)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer"
              style={{ borderColor: 'var(--border-card)', color: 'var(--accent)' }}
            >
              Import photos
            </button>
            {/* Add photos (057): into the tray only, nothing on a page changes; placed as a second step in the Preview. */}
            <button
              onClick={() => navigate(`/book/${book.id}/preview?add=1`)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer"
              style={{ borderColor: 'var(--border-card)', color: 'var(--accent)' }}
              title="Add photos to the photo tray without changing any page"
              data-add-photos-link
            >
              Add photos to the tray
            </button>
            {trayDated > 0 && (
              <button
                onClick={() => navigate(`/book/${book.id}/place-tray`)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer"
                style={{ borderColor: 'var(--border-card)', color: 'var(--accent)' }}
                data-place-tray
              >
                Place tray photos ({trayDated})
              </button>
            )}
            {facesToFind > 0 && (
              <button
                onClick={() => navigate(`/book/${book.id}/settings#faces`)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer"
                style={{ borderColor: 'var(--border-card)', color: 'var(--accent)' }}
                data-find-faces-link
              >
                Find faces ({facesToFind})
              </button>
            )}
            <button
              onClick={() => navigate(`/book/${book.id}/proofread`)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer"
              style={{ borderColor: 'var(--border-card)', color: 'var(--accent)' }}
            >
              Proofread
            </button>
          </div>
        </div>

        {pagination && (
          <Filmstrip pages={pagination.pages} onPick={scrollToItem} />
        )}

        <BulkActions views={views} onSetIncluded={setIncluded} />
        <div className="flex flex-wrap items-center justify-end gap-2 mb-2">
          {movedIds.size > 0 && (
            <span className="flex items-center gap-2 text-xs mr-auto" style={{ color: 'var(--text-secondary)' }} data-moved-count>
              {movedIds.size} moved out of date order
              <button
                onClick={() => runMoves(resetToDateOrder(latest.current.order), 'Whole book back in date order.')}
                className="px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer border"
                style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }}
              >
                Reset whole book to date order
              </button>
            </span>
          )}
          <button
            onClick={() => {
              setSelecting(!selecting)
              setSelected(new Set())
            }}
            className="px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer border"
            aria-pressed={selecting}
            style={{ borderColor: selecting ? 'var(--accent)' : 'var(--border-card)', color: selecting ? 'var(--accent)' : 'var(--text-secondary)' }}
          >
            {selecting ? 'Selecting pages' : 'Select pages for a layout'}
          </button>
        </div>

        {/* Filters */}
        <div className="flex gap-1.5 overflow-x-auto mb-3 -mx-1 px-1">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              onClick={() => setFilter(f.value)}
              className="px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer border"
              style={{
                borderColor: filter === f.value ? 'var(--accent)' : 'var(--border-card)',
                backgroundColor: filter === f.value ? 'var(--accent)' : 'var(--bg-card)',
                color: filter === f.value ? 'white' : 'var(--text-secondary)',
              }}
            >
              {f.label}
            </button>
          ))}
        </div>

        <p className="text-xs mb-2 md:hidden" style={{ color: 'var(--text-muted)' }}>
          Swipe left to skip an entry, right to put it back.
        </p>

        {addError && <p className="text-xs mb-2" style={{ color: '#E0504A' }}>{addError}</p>}
        {moveError && <p className="text-xs mb-2" style={{ color: '#E0504A' }}>{moveError}</p>}
        {!selecting && visible.length > 1 && (
          <p className="text-xs mb-2 hidden md:block" style={{ color: 'var(--text-muted)' }}>
            Drag a row by its handle to change the order (or focus the handle and use the arrow keys).
          </p>
        )}
        {filter === 'all' && (
          <div className="mb-2">
            <AddPageButton label={views.length ? '+ Add page at the start' : '+ Add a page'} onClick={() => setAddAt(addAt === 'start' ? null : 'start')} />
            {menu('start', { at: 'start' })}
          </div>
        )}

        {visible.length === 0 ? (
          <p className="text-sm text-center py-8" style={{ color: 'var(--text-muted)' }}>
            {views.length === 0
              ? book.entry_source === 'none'
                ? 'This book starts blank. Add a page to begin.'
                : 'No journal entries in this range.'
              : 'Nothing here.'}
          </p>
        ) : (
          <div className="space-y-2">
            {visible.map((v, k) => (
              // Rows far off screen skip layout and paint, so hundreds of entries stay smooth.
              <div
                key={v.item.id}
                data-row={v.item.id}
                style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 150px', position: 'relative', opacity: dragId === v.item.id ? 0.45 : 1 }}
                className="flex items-start gap-2"
                onDragOver={(e) => {
                  if (!dragId || dragId === v.item.id) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  const r = e.currentTarget.getBoundingClientRect()
                  const where = e.clientY < r.top + r.height / 2 ? 'before' : 'after'
                  if (dropAt?.id !== v.item.id || dropAt.where !== where) setDropAt({ id: v.item.id, where })
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  if (dragId && dropAt && dropAt.id !== dragId) moveTo(dragId, dropAt.where === 'before' ? { before: dropAt.id } : { after: dropAt.id })
                  endDrag()
                }}
              >
                {dropAt?.id === v.item.id && (
                  <div
                    aria-hidden
                    data-drop-line
                    style={{ position: 'absolute', left: 0, right: 0, height: 3, borderRadius: 2, backgroundColor: 'var(--accent)', [dropAt.where === 'before' ? 'top' : 'bottom']: -5 }}
                  />
                )}
                {!selecting && (
                  <button
                    draggable
                    onDragStart={(e) => {
                      setDragId(v.item.id)
                      e.dataTransfer.effectAllowed = 'move'
                      e.dataTransfer.setData('text/plain', v.item.id)
                      const row = e.currentTarget.closest('[data-row]')
                      if (row) e.dataTransfer.setDragImage(row, 24, 24)
                    }}
                    onDragEnd={endDrag}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                        e.preventDefault()
                        moveBy(v.item.id, e.key === 'ArrowUp' ? -1 : 1)
                      }
                    }}
                    aria-label="Drag to reorder, or use the arrow keys"
                    title="Drag to reorder (arrow keys move it up or down)"
                    className="hidden md:flex items-center justify-center mt-3 w-5 h-8 rounded cursor-grab flex-shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                    data-drag-handle
                  >
                    <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden>
                      {[2, 8, 14].map((y) => [2, 8].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.5" />))}
                    </svg>
                  </button>
                )}
                {selecting && (
                  <input
                    type="checkbox"
                    className="mt-4 w-5 h-5 flex-shrink-0 cursor-pointer"
                    aria-label="Select for a layout"
                    disabled={v.custom && v.item.custom_style === 'chapter'}
                    checked={selected.has(v.item.id)}
                    onChange={(e) =>
                      setSelected((cur) => {
                        const next = new Set(cur)
                        if (e.target.checked) next.add(v.item.id)
                        else next.delete(v.item.id)
                        return next
                      })
                    }
                    style={{ accentColor: 'var(--accent)' }}
                  />
                )}
                <div className="flex-1 min-w-0">
                <EntryRow
                  view={v}
                  flags={flagsOf(v)}
                  pages={pageRange(pagination?.pagesByItem.get(v.item.id))}
                  chapterLine={chapterLineOf(pagination?.allByItem.get(v.item.id)?.[0]?.chapterPage)}
                  leftOut={leftOutLine(pagination?.allByItem.get(v.item.id) ?? [])}
                  leftWords={pagination?.leftOutWords.get(v.item.id) ?? 0}
                  leftPhotos={pagination?.leftOutPhotos.get(v.item.id)?.size ?? 0}
                  changedBy={v.item.updated_by ? userName.get(v.item.updated_by) ?? null : null}
                  onToggleIncluded={() => setIncluded([v.item.id], !v.item.included)}
                  onToggleDone={() => updateItems.mutate({ ids: [v.item.id], patch: { done: !v.item.done } })}
                  onOpenJournal={() => navigate(`/journal/${v.entry.entry_date}`)}
                  onEdit={() => navigate(previewEditUrl(book.id, v.item.id, { page: pagination?.pagesByItem.get(v.item.id)?.[0] }))}
                  onAddAfter={filter === 'all' ? () => setAddAt((cur) => (cur === v.item.id ? null : v.item.id)) : undefined}
                  flagsByPhoto={photoFlags.get(v.item.id)}
                  canAddPhotos={v.custom || candidatesOf(v).length > 0}
                  onOpenPhoto={(photoId) => setSheet({ kind: 'photo', itemId: v.item.id, photoId })}
                  onAddPhotos={() => setSheet({ kind: 'add', itemId: v.item.id })}
                  moved={movedIds.has(v.item.id)}
                  tripRepeat={pagination?.tripRepeats.get(v.item.id) ?? null}
                  combinedDays={(() => {
                    const g = groupOf(pagination?.combined, v.item.id)
                    return g && g.days.length >= 2 && g.days.includes(v.item.id) ? g.days.length : 0
                  })()}
                  canUp={k > 0}
                  canDown={k < visible.length - 1}
                  onMove={moveBy}
                  onReset={resetOne}
                />
                {menu(v.item.id, { at: 'after', itemId: v.item.id })}
                </div>
              </div>
            ))}
          </div>
        )}

        {filter === 'all' && views.length > 0 && (
          <div className="mt-2">
            <AddPageButton label="+ Add page at the end" onClick={() => setAddAt(addAt === 'end' ? null : 'end')} />
            {menu('end', { at: 'end' })}
          </div>
        )}

        {bookTrip && (
          <p className="text-xs mt-4 text-center" style={{ color: 'var(--text-muted)' }}>
            Entries come from the trip "{bookTrip.title}".
          </p>
        )}

        {/* Room for the selection bar fixed at the bottom. */}
        {selecting && <div style={{ height: 140 }} />}

        {sheet && <BookDefs />}
        {sheet && (() => {
          const v = views.find((x) => x.item.id === sheet.itemId)
          if (!v) return null
          const name = v.custom ? v.item.custom_title?.trim() || 'Custom page' : format(parse(v.entry.entry_date, 'yyyy-MM-dd', new Date()), 'EEE, MMM d, yyyy')
          if (sheet.kind === 'add') {
            return (
              <AddPhotosSheet
                title={`Add photos: ${name}`}
                photos={candidatesOf(v)}
                emptyText={v.custom ? 'Every book photo is on this page. Add more from the page editor.' : 'Every photo from this day is in the book.'}
                onAdd={(p) => addPhoto(v, p)}
                onClose={() => setSheet(null)}
              />
            )
          }
          const placed = v.photos.find((p) => p.photo.id === sheet.photoId)
          if (!placed || !coverData) return null
          let page: BookPage | null = null
          let index = 0
          for (const pg of itemAllPages(pagination ?? null, v.item.id)) {
            const i = pg.photos.findIndex((p) => p.photo.id === sheet.photoId)
            if (i >= 0) {
              page = pg
              index = i
              break
            }
          }
          return (
            <PhotoSheet
              key={sheet.photoId}
              book={book}
              title={name}
              photo={placed.photo}
              slots={v.item.photo_ids}
              flags={photoFlags.get(v.item.id)?.get(sheet.photoId) ?? []}
              page={page}
              index={index}
              cover={coverData.cover}
              onSetSlots={(next) => setSlots(v.item.id, next)}
              onRemove={() => removePhoto(v, sheet.photoId)}
              onMakeFull={() => makeFull(v, sheet.photoId)}
              onClose={() => setSheet(null)}
            />
          )
        })()}

        {undo && <UndoToast message={undo.message} onUndo={undo.restore} onDone={clearUndo} raised={selecting} />}
        {selecting && (
          <LayoutSelectionBar
            selected={chosenViews}
            items={batchItems}
            plan={planLayout}
            onApplyPlans={applyPlans}
            onFill={fillAll}
            onColor={colorAll}
            onApply={applyLayout}
            onClear={() => setSelected(new Set())}
            onDone={() => {
              setSelecting(false)
              setSelected(new Set())
            }}
            combine={combineSel}
          />
        )}
      </div>
    </BookThemeContext.Provider>
  )
}

// ── Add page ─────────────────────────────────────────────────────────────────

function AddPageButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="w-full py-2 rounded-xl text-xs font-medium border border-dashed cursor-pointer"
      style={{ borderColor: 'var(--border-card)', color: 'var(--accent)' }}
    >
      {label}
    </button>
  )
}

const PAGE_TYPES: { value: NewPageType | 'dedication'; label: string; hint: string }[] = [
  { value: 'text', label: 'Text page', hint: 'Your own words, with an optional title and date' },
  { value: 'photo', label: 'Photo page', hint: 'Photos from the journal or your device' },
  { value: 'chapter-page', label: 'Chapter page', hint: 'Title, a line under it, an intro and what comes next' },
  { value: 'chapter', label: 'Chapter divider', hint: 'A title page on the right, like a trip opener' },
  { value: 'dedication', label: 'Dedication', hint: 'One per book, on page 3; opens the book settings' },
]

function AddPageMenu({ busy, onPick, onClose }: { busy: boolean; onPick: (t: NewPageType | 'dedication') => void; onClose: () => void }) {
  return (
    <div className="rounded-xl border p-2 mt-1.5 mb-2 grid grid-cols-2 gap-1.5" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--accent)' }}>
      {PAGE_TYPES.map((t) => (
        <button
          key={t.value}
          onClick={() => onPick(t.value)}
          disabled={busy}
          className="text-left px-3 py-2 rounded-lg border cursor-pointer disabled:opacity-50"
          style={{ borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-page)' }}
        >
          <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{t.label}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{t.hint}</div>
        </button>
      ))}
      <button onClick={onClose} className="col-span-2 text-[11px] py-1 cursor-pointer" style={{ color: 'var(--text-muted)' }}>
        Cancel
      </button>
    </div>
  )
}

// ── Filmstrip of spreads ─────────────────────────────────────────────────────

function Filmstrip({
  pages,
  onPick,
}: {
  pages: BookPage[]
  onPick: (itemId: string) => void
}) {
  // Page 1 sits alone on the right of the first spread.
  const spreads: (BookPage | null)[][] = []
  spreads.push([null, pages[0] ?? null])
  for (let i = 1; i < pages.length; i += 2) spreads.push([pages[i], pages[i + 1] ?? null])

  const size = 84
  return (
    <div className="hidden md:block mb-4">
      <div className="flex gap-4 overflow-x-auto pb-3">
        {spreads.map((spread, s) => (
          <div key={s} className="flex-shrink-0">
            <div className="flex" style={{ gap: 1 }}>
              {spread.map((page, k) =>
                page ? (
                  <PageThumb
                    key={page.number}
                    page={page}
                    size={size}
                    onClick={page.itemIds[0] ? () => onPick(page.itemIds[0]) : undefined}
                  />
                ) : (
                  <div key={`empty-${k}`} style={{ width: size, height: size }} />
                ),
              )}
            </div>
            <div className="flex justify-between text-[10px] mt-1 px-0.5" style={{ color: 'var(--text-muted)' }}>
              <span>{spread[0]?.number ?? ''}</span>
              <span>{spread[1]?.number ?? ''}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Bulk skips ───────────────────────────────────────────────────────────────

function BulkActions({ views, onSetIncluded }: { views: ItemView[]; onSetIncluded: (ids: string[], included: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const [minWords, setMinWords] = useState(20)
  const [categoryId, setCategoryId] = useState('')

  const included = views.filter((v) => v.item.included)
  const skipped = views.filter((v) => !v.item.included)
  // Custom pages and chapters are there on purpose, so "short" never catches them.
  const short = included.filter((v) => !v.custom && v.photos.length === 0 && v.words < minWords)
  const onlyChris = included.filter((v) => v.authors.length === 1 && v.authors[0] === 'chris')
  const onlyKrista = included.filter((v) => v.authors.length === 1 && v.authors[0] === 'krista')

  const categories = useMemo(() => {
    const map = new Map<string, { id: string; name: string; emoji: string | null }>()
    for (const v of views) for (const t of v.entry.tagged_items) if (t.category) map.set(t.category.id, t.category)
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [views])
  const byTag = categoryId ? included.filter((v) => v.categoryIds.includes(categoryId)) : []

  const ids = (list: ItemView[]) => list.map((v) => v.item.id)
  const actionButton = (label: string, list: ItemView[], included = false) => (
    <button
      onClick={() => onSetIncluded(ids(list), included)}
      disabled={list.length === 0}
      className="px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-40 disabled:cursor-default"
      style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-page)' }}
    >
      {label} ({list.length})
    </button>
  )

  return (
    <div className="rounded-xl border mb-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }}>
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between p-3 cursor-pointer">
        <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Quick skips</span>
        <svg
          className="w-4 h-4 transition-transform duration-200"
          style={{ color: 'var(--text-muted)', transform: open ? 'rotate(0deg)' : 'rotate(-90deg)' }}
          fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      <div className={`collapsible-content ${open ? 'open' : ''}`}>
        <div>
          <div className="px-3 pb-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Under</span>
              <input
                type="number"
                min={1}
                value={minWords}
                onChange={(e) => setMinWords(Math.max(1, Number(e.target.value) || 1))}
                className="w-16 rounded-lg border px-2 py-1.5 text-xs"
                style={inputStyle}
              />
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>words, no photo:</span>
              {actionButton('Skip', short)}
            </div>
            <div className="flex flex-wrap gap-2">
              {actionButton('Skip entries only Chris wrote', onlyChris)}
              {actionButton('Skip entries only Krista wrote', onlyKrista)}
            </div>
            {categories.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="rounded-lg border px-2 py-1.5 text-xs" style={inputStyle}>
                  <option value="">Skip by tag</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.emoji ? `${c.emoji} ` : ''}{c.name}</option>
                  ))}
                </select>
                {categoryId && actionButton('Skip tagged', byTag)}
              </div>
            )}
            <div className="pt-1 border-t" style={{ borderColor: 'var(--border-card)' }}>
              <div className="pt-3">{actionButton('Put every skipped entry back', skipped, true)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Book settings ────────────────────────────────────────────────────────────

// ── One entry row ────────────────────────────────────────────────────────────

/** A chapter page's Review line (059): its line under the title and how many days its list names. Stable strings, so rows stay memoized. */
function chapterLineOf(cp: ChapterPageView | undefined): string | null {
  if (!cp) return null
  const list = !cp.list ? 'no list' : cp.rows.length === 0 ? 'nothing after it' : `${cp.rows.length} ${cp.rows.length === 1 ? 'day' : 'days'} listed${cp.thumbs ? ' with photos' : ''}`
  return [cp.subtitle, list].filter(Boolean).join(' · ')
}

const SWIPE_COMMIT_PX = 80

const EntryRow = memo(EntryRowInner, (a, b) =>
  // Handlers are rebuilt every render; everything they read is compared here.
  a.view === b.view &&
  a.flags === b.flags &&
  a.pages === b.pages &&
  a.chapterLine === b.chapterLine &&
  a.leftOut === b.leftOut &&
  a.leftWords === b.leftWords &&
  a.leftPhotos === b.leftPhotos &&
  a.changedBy === b.changedBy &&
  a.flagsByPhoto === b.flagsByPhoto &&
  a.canAddPhotos === b.canAddPhotos &&
  !!a.onAddAfter === !!b.onAddAfter &&
  a.moved === b.moved &&
  a.tripRepeat === b.tripRepeat &&
  a.combinedDays === b.combinedDays &&
  a.canUp === b.canUp &&
  a.canDown === b.canDown &&
  a.onMove === b.onMove &&
  a.onReset === b.onReset,
)

function EntryRowInner({
  view,
  flags,
  pages,
  chapterLine = null,
  leftOut,
  leftWords,
  leftPhotos,
  changedBy,
  onToggleIncluded,
  onToggleDone,
  onOpenJournal,
  onEdit,
  onAddAfter,
  flagsByPhoto,
  canAddPhotos,
  onOpenPhoto,
  onAddPhotos,
  moved,
  tripRepeat,
  combinedDays,
  canUp,
  canDown,
  onMove,
  onReset,
}: {
  view: ItemView
  flags: ItemFlag[]
  pages: string | null
  /** A chapter page (059): what its line under the title and its "What's next" list hold, or null. */
  chapterLine?: string | null
  /** "2 of 4 pages left out" (050), or null. */
  leftOut: string | null
  /** Words and photos on those pages: the counts below are what prints. */
  leftWords: number
  leftPhotos: number
  changedBy: string | null
  onToggleIncluded: () => void
  onToggleDone: () => void
  onOpenJournal: () => void
  onEdit: () => void
  onAddAfter?: () => void
  flagsByPhoto: Map<string, ItemFlag[]> | undefined
  canAddPhotos: boolean
  onOpenPhoto: (photoId: string) => void
  onAddPhotos: () => void
  /** Out of date order (src/book/reorder.ts). */
  moved: boolean
  /** The trip whose opener prints again at this entry, because a move split it. */
  tripRepeat: string | null
  /** Combined days (051): how many days share this day's page (0: none). */
  combinedDays: number
  canUp: boolean
  canDown: boolean
  /** Stable: reads the latest order. */
  onMove: (itemId: string, dir: -1 | 1) => void
  onReset: (itemId: string) => void
}) {
  const { item, entry } = view
  const [dx, setDx] = useState(0)
  const start = useRef<{ x: number; y: number; horizontal: boolean | null } | null>(null)

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0]
    start.current = { x: t.clientX, y: t.clientY, horizontal: null }
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const s = start.current
    if (!s) return
    const t = e.touches[0]
    const mx = t.clientX - s.x
    const my = t.clientY - s.y
    if (s.horizontal === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) s.horizontal = Math.abs(mx) > Math.abs(my)
    if (s.horizontal) setDx(Math.max(-140, Math.min(140, mx)))
  }
  const onTouchEnd = () => {
    if ((dx <= -SWIPE_COMMIT_PX && item.included) || (dx >= SWIPE_COMMIT_PX && !item.included)) onToggleIncluded()
    start.current = null
    setDx(0)
  }

  const date = entry.entry_date ? parse(entry.entry_date, 'yyyy-MM-dd', new Date()) : null
  const dateLabel = date ? format(date, 'EEE, MMM d, yyyy') : ''
  const chapter = view.custom && item.custom_style === 'chapter'
  const title = view.custom
    ? item.custom_title?.trim() || dateLabel || (chapter ? 'Chapter' : 'Custom page')
    : view.heading.title || dateLabel
  // A journal entry's book-only heading (045): what its date line prints, when it differs from the journal's.
  const printedLine = view.custom || view.heading.dateLine == null ? null : view.heading.dateLine ? `prints "${view.heading.dateLine}"` : 'date hidden'
  const preview = view.sections.map((s) => s.visible).join(' ').slice(0, 140)

  return (
    <div id={`book-item-${item.id}`} className="relative rounded-xl overflow-hidden">
      {/* Revealed behind the row while swiping */}
      <div
        className="absolute inset-0 flex items-center px-4 text-xs font-semibold text-white"
        style={{
          justifyContent: dx < 0 ? 'flex-end' : 'flex-start',
          backgroundColor: dx < 0 ? '#8C8078' : '#4FA3A5',
        }}
      >
        {dx < 0 ? 'Skip' : 'Put back'}
      </div>

      <div
        className="relative border rounded-xl p-3"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-card)',
          transform: `translateX(${dx}px)`,
          transition: dx === 0 ? 'transform 0.18s ease-out' : 'none',
          opacity: item.included ? 1 : 0.55,
        }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        <div className="flex items-start gap-3">
          {/* Include switch */}
          <button
            onClick={onToggleIncluded}
            role="switch"
            aria-checked={item.included}
            aria-label={item.included ? 'In the book, tap to skip' : 'Skipped, tap to put back'}
            className="mt-0.5 w-10 h-6 rounded-full relative flex-shrink-0 cursor-pointer transition-colors"
            style={{ backgroundColor: item.included ? 'var(--accent)' : 'var(--border-card)' }}
          >
            <span
              className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all"
              style={{ left: item.included ? 18 : 2 }}
            />
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              {view.custom ? (
                <>
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium" style={{ backgroundColor: 'var(--accent)', color: 'white' }}>
                    {chapterLine !== null ? 'Chapter page' : chapter ? 'Chapter' : 'Custom'}
                  </span>
                  <button onClick={onEdit} className="text-sm font-semibold cursor-pointer hover:underline text-left" style={{ color: 'var(--text-primary)' }}>
                    {title}
                  </button>
                  {item.custom_title?.trim() && dateLabel && (
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{dateLabel}</span>
                  )}
                  {chapterLine && (
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }} data-chapter-line>{chapterLine}</span>
                  )}
                </>
              ) : (
                <>
                  <button onClick={onOpenJournal} className="text-sm font-semibold cursor-pointer hover:underline text-left" style={{ color: 'var(--text-primary)' }}>
                    {title}
                  </button>
                  {view.heading.title && dateLabel && (
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{dateLabel}</span>
                  )}
                  {printedLine && (
                    <span className="text-xs italic" style={{ color: 'var(--text-secondary)' }} data-printed-line>{printedLine}</span>
                  )}
                </>
              )}
              {view.authors.map((a) => (
                <AuthorBadge key={a} author={a} size={18} />
              ))}
              {view.milestone && <span className="text-xs" title={view.milestone.title}>⭐</span>}
              {(view.edited || view.heading.edited) && (
                <span
                  className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded"
                  style={{ backgroundColor: 'rgba(107,92,165,0.12)', color: 'var(--accent)' }}
                >
                  Edited for book
                </span>
              )}
              {combinedDays > 0 && (
                <span
                  className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded"
                  style={{ backgroundColor: 'rgba(107,92,165,0.12)', color: 'var(--accent)' }}
                  data-combined-chip
                >
                  {combinedDays} days on one page
                </span>
              )}
              {item.included && leftOut && (
                <span
                  className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded"
                  style={{ backgroundColor: 'rgba(224,80,74,0.12)', color: '#B23A35' }}
                  data-leftout-chip
                >
                  {leftOut}
                </span>
              )}
              {moved && (
                <span className="inline-flex items-center gap-1.5" data-moved>
                  <span
                    className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border"
                    style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                    title="Moved out of date order by hand"
                  >
                    Moved
                  </span>
                  <button
                    onClick={() => onReset(item.id)}
                    className="text-[11px] font-medium cursor-pointer hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    Reset to date order
                  </button>
                </span>
              )}
            </div>
            <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              {view.photos.length - leftPhotos} photo{view.photos.length - leftPhotos === 1 ? '' : 's'} · {view.words - leftWords} words
              {item.included && pages ? ` · ${pages}` : ''}
              {view.trip ? ` · ${view.trip.title}` : ''}
            </div>
            {preview && (
              <p className="text-xs mt-1 line-clamp-2" style={{ color: 'var(--text-muted)' }}>{preview}</p>
            )}
            {flags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1.5">
                {flags.map((f) => (
                  <FlagChip key={f.kind} flag={f} />
                ))}
              </div>
            )}
            {tripRepeat && (
              <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-secondary)' }} data-trip-repeat>
                The trip "{tripRepeat}" starts again here, so its opener prints again: a page moved out of the trip splits it.
              </p>
            )}
            {changedBy && (
              <div className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
                Changed by {changedBy} {formatDistanceToNow(new Date(item.updated_at), { addSuffix: true })}
              </div>
            )}
            {(canUp || canDown) && (
              <div className="flex gap-2 mt-2 md:hidden" data-move-buttons>
                <button
                  onClick={() => onMove(item.id, -1)}
                  disabled={!canUp}
                  className="px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default"
                  style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', minHeight: 32 }}
                >
                  Move up
                </button>
                <button
                  onClick={() => onMove(item.id, 1)}
                  disabled={!canDown}
                  className="px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default"
                  style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', minHeight: 32 }}
                >
                  Move down
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1 flex-shrink-0">
            <button
              onClick={onEdit}
              className="px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer"
              style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
            >
              Edit
            </button>
            {onAddAfter && (
              <button
                onClick={onAddAfter}
                className="px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer"
                style={{ color: 'var(--accent)' }}
                title="Add a custom page after this one"
              >
                + Page
              </button>
            )}
          </div>

          {/* Done */}
          <label className="flex flex-col items-center gap-0.5 flex-shrink-0 cursor-pointer">
            <input
              type="checkbox"
              checked={item.done}
              onChange={onToggleDone}
              className="w-5 h-5 cursor-pointer"
              style={{ accentColor: '#4FA3A5' }}
            />
            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Done</span>
          </label>
        </div>
        {/* Full card width, so four thumbnails, +N and + fit on one line on a phone. */}
        {!(view.custom && item.custom_style === 'chapter' && view.photos.length === 0) && (
          <div className="md:pl-[52px]">
            <PhotoStrip
              photos={view.photos.map((p) => p.photo)}
              flagsByPhoto={flagsByPhoto}
              canAdd={canAddPhotos}
              onOpen={onOpenPhoto}
              onAdd={onAddPhotos}
            />
          </div>
        )}
      </div>
    </div>
  )
}
