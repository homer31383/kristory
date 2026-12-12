import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { format, parse } from 'date-fns'
import { groupOf } from '../book/combine'
import { useBookPagination } from '../hooks/useBookPagination'
import { useBookItemsRealtime, useUpdateBook } from '../hooks/useBooks'
import { BookCoverView, BookDefs, BookPageView, type CoverStyle } from '../book/layouts'
import { PAGE_PX } from '../book/layouts/parts'
import { PhotoSourceContext } from '../book/layouts/measure'
import { useTextFitter } from '../book/fit'
import { applyCrops } from '../book/editing'
import { applySizes } from '../book/sizes'
import { cropOf, photoBox, type CropValue, type Size } from '../book/crop'
import { resolveCrop } from '../book/faceCrop'
import { photoPixels, withItem } from '../book/model'
import { BookThemeContext, bookTheme } from '../book/tokens'
import { paginate, type BookPage } from '../book/paginate'
import type { BookItem } from '../types'
import { useItemDraft } from '../book/editor/useItemDraft'
import { usePageEdits } from '../book/editor/usePageEdits'
import { UndoToast } from '../book/UndoToast'
import type { PanelUndo } from '../book/editor/panelUndo'
import type { SwapMode } from '../book/editor/ReplacePhoto'
import { regionOf, selectorsFor, targetFor, type Attrs, type PanelTarget } from '../book/editor/regions'
import { lazyRetry } from '../lib/lazyRetry'
import { SafeLine } from '../book/SafeLine'
import { leftOutCount } from '../book/leaveOut'
import { replacedPhotos } from '../book/replacePhoto'
import { useBookAudiences } from '../hooks/useBookAudiences'
import { buildVersion, EVERYONE, knownVersion, MASTER, versionChoices, type AudienceData, type MasterParts } from '../book/versions'
import { usePanelPresence } from '../hooks/useBookSnapshots'

// The edit panel (photo selector, crop, layout, caption, text) loads only when a page is edited.
const ItemEditorPanel = lazyRetry(() => import('../book/editor/ItemEditorPanel').then((m) => ({ default: m.ItemEditorPanel })))
// Accept and Revert page edits, from the same chunk.
const PageEditsBar = lazyRetry(() => import('../book/editor/ItemEditorPanel').then((m) => ({ default: m.PageEditsBar })))
// Book wording (a tap on a cover, the title page or the dedication) and the note for pages with nothing to edit.
const BookWordingPanel = lazyRetry(() => import('../book/editor/ItemEditorPanel').then((m) => ({ default: m.BookWordingPanel })))
const PageNote = lazyRetry(() => import('../book/editor/ItemEditorPanel').then((m) => ({ default: m.PageNote })))
// Audiences and Tag photos (053): the panel's views for the book's audiences and photo tags.
const AudiencesPanel = lazyRetry(() => import('../book/editor/ItemEditorPanel').then((m) => ({ default: m.AudiencesPanel })))
const TaggingPanel = lazyRetry(() => import('../book/editor/ItemEditorPanel').then((m) => ({ default: m.TaggingPanel })))
// Previewing a version (Stage 4): the panel with layout and photo edits blocked.
const VersionPanel = lazyRetry(() => import('../book/editor/ItemEditorPanel').then((m) => ({ default: m.VersionPanel })))
const SizeHandles = lazyRetry(() => import('../book/editor/ItemEditorPanel').then((m) => ({ default: m.SizeHandles })))
// Book check and Snapshots (Stage 5): counts, cost and the review list; snapshots of the book layer.
const BookCheckPanel = lazyRetry(() => import('../book/editor/ItemEditorPanel').then((m) => ({ default: m.BookCheckPanel })))
const SnapshotsPanel = lazyRetry(() => import('../book/editor/ItemEditorPanel').then((m) => ({ default: m.SnapshotsPanel })))
const AddPhotosPanel = lazyRetry(() => import('../book/editor/ItemEditorPanel').then((m) => ({ default: m.AddPhotosPanel })))
const MixColorsPanel = lazyRetry(() => import('../book/editor/ItemEditorPanel').then((m) => ({ default: m.MixColorsPanel })))
// The Left out area (050): loads only when it is shown.
const LeftOutArea = lazyRetry(() => import('../book/LeftOutArea').then((m) => ({ default: m.LeftOutArea })))

type Slot = { key: string; label: string; node: ReactNode; page: BookPage | null } | null

function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setMatch(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

/**
 * Width and height of an element, kept current. A callback ref, so it starts
 * measuring whenever the element mounts (the stage is not there while the
 * book loads).
 */
function useBoxSize<T extends HTMLElement>() {
  const [size, setSize] = useState({ w: 0, h: 0 })
  const observer = useRef<ResizeObserver | null>(null)
  const ref = useCallback((el: T | null) => {
    observer.current?.disconnect()
    observer.current = null
    if (!el) return
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    observer.current = new ResizeObserver(measure)
    observer.current.observe(el)
  }, [])
  return [ref, size] as const
}

/** A page that belongs to an item, so it can be edited (entry, continuation, custom chapter). */
function editableItem(page: BookPage | null): string | null {
  return page && page.itemIds.length > 0 ? page.itemIds[0] : null
}

const isTyping = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input,textarea,select,[contenteditable="true"]')

/** Height of the Edit button row under the pages. */
const EDIT_ROW = 34
/** The panel's size choice (normal or expanded), kept for the session. */
const SAFE_LINE_KEY = 'kristory-book-safe-line'
const EXPANDED_KEY = 'kristory-book-panel-expanded'
const SIZE_HANDLES_KEY = 'kristory-book-size-handles'
const GOLD = '#D4A24C'
/** A pointer that moves further than this (screen px) between down and click is a drag or a swipe, not a tap. */
const TAP_SLOP = 8
/** How long a section the page opened stays highlighted. */
const FLASH_MS = 1200

/** Scrolls the panel to a section and highlights it briefly. */
function flashIn(scroller: HTMLElement, el: HTMLElement) {
  const top = scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8
  scroller.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  el.setAttribute('data-flash', '')
  el.animate?.([{ boxShadow: '0 0 0 3px rgba(107,92,165,0.85)' }, { boxShadow: '0 0 0 3px rgba(107,92,165,0)' }], { duration: FLASH_MS, easing: 'ease-in' })
  setTimeout(() => el.removeAttribute('data-flash'), FLASH_MS)
}

interface Drag {
  photoId: string
  x: number
  y: number
  start: CropValue
  /** Drawn photo and slot, in screen px at the start of the drag. */
  box: Size
  slot: Size
  moved: boolean
}

/**
 * /book/:bookId/preview: the book as spreads (single pages on a phone), each
 * page rendered at 672 px and scaled to fit with a CSS transform. It is also
 * the place to fix pages: "Edit this page" (or E for the focused page) opens
 * the editor beside the spread from 1100 px wide, or as a bottom sheet that
 * keeps the page in view. Tapping a photo on a page selects it (on the page
 * and in the photo selector, with its crop directly below); dragging the
 * selected photo on the page moves its focal point. The page updates as the
 * controls change and saves like the editor (700 ms, last save wins).
 * ?page=N opens the spread with page N; ?edit=<item id> opens the panel on
 * that item (at its first page unless ?page says otherwise) and &photo=<id>
 * selects a photo. This panel is the book's only editor: the review rows,
 * the Crops screen and old /book/:bookId/entry/:itemId links all open it.
 * Expand widens the panel to 60 percent on desktop, or makes the sheet full
 * height on a phone with a small page kept at the top.
 * Moving the edited item (the panel's Position in the book) turns the spread
 * to its new first page.
 * Tapping anything on a page opens its section in the panel (opening the
 * panel if needed), scrolls to it and highlights it: text to the author's
 * text, the heading to Heading, captions, the folio to Position in the
 * book, empty space to Layout (src/book/editor/regions.ts). Covers, the
 * title page and the dedication open Book wording; a trip opener or an
 * added blank page a short note. A drag on a crop or a swipe is not a tap.
 * Accept page edits and Revert page edits (usePageEdits) sit in a bar at the
 * bottom of the panel when docked or expanded, and in the header on the
 * phone's half sheet; "Edited since opened" shows under the panel's title.
 * Preview as (Stage 4, ?as=everyone or an audience id; session only, never
 * written) shows a version of the book (src/book/versions.ts): its own pages,
 * numbers and cover. In a version layout and photo edits are blocked (the
 * panel is VersionPanel), and a locked page missing photos shows a marker.
 */
export default function BookPreview() {
  const { bookId = '' } = useParams<{ bookId: string }>()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const wide = useMedia('(min-width: 768px)')
  const docked = useMedia('(min-width: 1100px)')
  const fit = useTextFitter()
  useBookItemsRealtime(bookId)

  const [editingId, setEditingId] = useState<string | null>(() => params.get('edit'))
  const [selected, setSelected] = useState<string | null>(() => params.get('photo'))
  // Replace photo's Swap, waiting for its second photo: the next tap on a photo goes to it.
  const [swapMode, setSwapMode] = useState<SwapMode | null>(null)
  // Review's "Combine these days" (051): ?combine=<ids> opens the panel's preview of those days on one page.
  const [combinePick, setCombinePick] = useState<string[] | null>(() => params.get('combine')?.split(',').filter(Boolean) ?? null)
  // Preview as (Stage 4): 'everyone', an audience id, or null for the master. Session only (and ?as=), never written.
  const [asParam, setAsParam] = useState<string | null>(() => params.get('as'))
  // The panel's other views, for pages that are not an item's (Book wording, a note).
  const [special, setSpecial] = useState<Exclude<PanelTarget, { view: 'item' }> | null>(null)
  // A section to scroll to and highlight once the panel shows it.
  const [focus, setFocus] = useState<{ selectors: string[]; n: number } | null>(null)
  const panelBody = useRef<HTMLDivElement>(null)
  // Where the pointer went down (and on what), and whether a crop drag moved: a tap is neither a drag nor a swipe.
  const tapAt = useRef<{ x: number; y: number; target: Element } | null>(null)
  const dragMoved = useRef(false)
  const [expanded, setExpandedState] = useState(() => sessionStorage.getItem(EXPANDED_KEY) === '1')
  // Edge safety: the 0.25 in safe line over every page and cover (screen only), remembered for the session.
  const [safeLine, setSafeLineState] = useState(() => sessionStorage.getItem(SAFE_LINE_KEY) === '1')
  const setSafeLine = (v: boolean) => {
    setSafeLineState(v)
    sessionStorage.setItem(SAFE_LINE_KEY, v ? '1' : '0')
  }
  // Photo sizes (049): handles on the edited page, on unless turned off in the panel, remembered for the session.
  const [sizeHandles, setSizeHandlesState] = useState(() => sessionStorage.getItem(SIZE_HANDLES_KEY) !== '0')
  const setSizeHandles = (v: boolean) => {
    setSizeHandlesState(v)
    sessionStorage.setItem(SIZE_HANDLES_KEY, v ? '1' : '0')
  }
  const setExpanded = (v: boolean) => {
    setExpandedState(v)
    sessionStorage.setItem(EXPANDED_KEY, v ? '1' : '0')
  }
  const draft = useItemDraft(bookId, editingId)
  const edits = usePageEdits(bookId, draft)
  // Undo for a change made in the panel (Remove from this page), shown outside it so closing the panel keeps it.
  // `seq` gives each one its own toast, so a second change starts its own 8 seconds.
  const [panelUndo, setPanelUndo] = useState<(PanelUndo & { seq: number }) | null>(null)
  const clearPanelUndo = useCallback(() => setPanelUndo(null), [])
  const showPanelUndo = useCallback((u: PanelUndo) => setPanelUndo((prev) => ({ ...u, seq: (prev?.seq ?? 0) + 1 })), [])
  // Reverting the page's edits replaces an older Undo.
  if (edits.undo && panelUndo) setPanelUndo(null)
  const { book, isLoading, error, items, views, viewById, pagination, coverData, photoById, entryById, bookPhotos, measured, bookTrip, milestoneByEntry } =
    useBookPagination(bookId, draft.structural)
  // The version shown (Stage 4): built from the master's data every time, never written.
  const aud = useBookAudiences(bookId)
  const audData = useMemo<AudienceData>(
    () => ({ audiences: aud.audiences, photoTags: aud.photoTags, itemAudiences: aud.itemAudiences, itemTexts: aud.itemTexts }),
    [aud.audiences, aud.photoTags, aud.itemAudiences, aud.itemTexts],
  )
  const as = knownVersion(asParam, aud.audiences)
  const setAs = (id: string) => setAsParam(id === MASTER ? null : id)
  // The master's parts every version is built from (the Book check builds the others from them too).
  const masterParts = useMemo<MasterParts | null>(
    () => (book && items && pagination ? { book, items, views, pagination, entryById, photoById, milestoneByEntry, bookTrip, fit } : null),
    [book, items, views, pagination, entryById, photoById, milestoneByEntry, bookTrip, fit],
  )
  const version = useMemo(() => (as !== MASTER && masterParts ? buildVersion(masterParts, as, audData) : null), [as, masterParts, audData])
  const choices = useMemo(() => versionChoices(aud.audiences), [aud.audiences])
  const shown = version?.pagination ?? pagination
  const shownCover = version?.cover ?? coverData
  // The whole book with items changed (the layout picker's preview of a pick before it is applied, combined days' preview).
  const paginateWith = useCallback(
    (changed: BookItem | BookItem[]) => {
      if (!book || !pagination) return null
      const by = new Map((Array.isArray(changed) ? changed : [changed]).map((i) => [i.id, i]))
      return paginate(book, views.map((v) => (by.has(v.item.id) ? withItem(v, by.get(v.item.id)!, photoById) : v)), bookTrip, fit)
    },
    [book, pagination, views, photoById, bookTrip, fit],
  )
  const updateBook = useUpdateBook()
  const [index, setIndex] = useState(0)
  const [focusSlot, setFocusSlot] = useState(0)
  const [stageRef, stage] = useBoxSize<HTMLDivElement>()
  const touchX = useRef<number | null>(null)
  const drag = useRef<Drag | null>(null)

  // The edited item's pages carry its unsaved crops and photo sizes (049); nothing repaginates during a drag.
  const pages = useMemo(() => {
    if (!shown) return []
    if (!editingId) return shown.pages
    const mine = new Set(shown.pagesByItem.get(editingId) ?? [])
    return shown.pages.map((p) => (mine.has(p.number) ? applyCrops(applySizes(p, draft.sizes, fit?.room), draft.crops) : p))
  }, [shown, editingId, draft.crops, draft.sizes, fit])

  const spreads = useMemo<Slot[][]>(() => {
    if (!shown || !shownCover) return []
    const { cover, style } = shownCover
    const front: Slot = { key: 'front', label: 'Front cover', node: <BookCoverView which="front" style={style} cover={cover} />, page: null }
    const back: Slot = { key: 'back', label: 'Back cover', node: <BookCoverView which="back" style={style} cover={cover} />, page: null }
    const pageSlots: Slot[] = pages.map((p) => ({ key: `p${p.number}`, label: String(p.number), node: <BookPageView page={p} cover={cover} />, page: p }))
    if (!wide) return [front, ...pageSlots, back].map((s) => [s])
    // Page 1 is a right page, so it opens alone; the last page closes alone.
    const out: Slot[][] = [[null, front], [null, pageSlots[0] ?? null]]
    for (let i = 1; i < pageSlots.length; i += 2) out.push([pageSlots[i], pageSlots[i + 1] ?? null])
    out.push([back, null])
    return out
  }, [shown, shownCover, wide, pages])

  // The Left out area (050) comes after the back cover, as one more step, when anything is left out. Screen only;
  // not while previewing a version (it lists the master's).
  // The photo tray (book photos no item uses), for Replace photo on the covers.
  const trayIds = useMemo(() => {
    const used = new Set((items ?? []).flatMap((i) => (i.photo_ids ?? []).map((s) => s.photo_id)))
    return new Set((bookPhotos ?? []).filter((r) => !r.left_out).map((r) => `b:${r.id}`).filter((k) => !used.has(k)))
  }, [items, bookPhotos])
  // Photos replaced on a page (Replace photo) are listed there too, with Put back.
  const leftCount = version ? 0 : leftOutCount(views, pagination) + replacedPhotos(views.map((v) => v.item)).length
  const areaAt = leftCount > 0 && spreads.length > 0 ? spreads.length : -1
  const last = Math.max(0, areaAt >= 0 ? areaAt : spreads.length - 1)
  const at = Math.min(index, last)
  const inArea = areaAt >= 0 && at === areaAt
  const spread = inArea ? [] : spreads[at] ?? []

  const spreadOf = (pageNo: number) => spreads.findIndex((sp) => sp.some((s) => s?.page?.number === pageNo))

  // ?page=N opens on that page's spread once the book is laid out; ?edit alone opens on the item's first page; ?left=1 the Left out area.
  const wanted = params.get('page')
  const wantLeft = params.get('left') === '1'
  const opened = useRef(false)
  // An item opened from elsewhere in the panel (Previous, Next): show its first page once.
  const jumpTo = useRef<string | null>(null)
  // An item moved from the panel (Position in the book): show its first page once its new key is in the items.
  const follow = useRef<{ id: string; key: number } | null>(null)
  useEffect(() => {
    if (opened.current || spreads.length === 0) return
    // A page just added in the review may not be in the items yet.
    if (editingId && !wanted && !wantLeft && !items?.some((i) => i.id === editingId)) return
    opened.current = true
    // ?add=1 (Review's Add photos) opens the Add photos view.
    if (params.get('add') === '1' && !editingId) setSpecial({ view: 'add-photos' })
    if (wantLeft) {
      if (areaAt >= 0) setIndex(areaAt)
    } else if (wanted) {
      const i = spreadOf(Number(wanted))
      if (i >= 0) setIndex(i)
    } else if (editingId) jumpTo.current = editingId
  })
  useEffect(() => {
    const f = follow.current
    if (!f) return
    const row = items?.find((i) => i.id === f.id)
    if (row && row.sort_key !== f.key) return
    follow.current = null
    if (row) jumpTo.current = f.id
  })
  useEffect(() => {
    const id = jumpTo.current
    if (!id || !shown) return
    const first = shown.pagesByItem.get(id)?.[0]
    if (first == null) return
    jumpTo.current = null
    const i = spreadOf(first)
    if (i >= 0) setIndex(i)
  })

  // The URL follows the current spread and the item being edited, so a reload keeps both.
  const shownPage = spread.find((s) => s?.page)?.page?.number ?? null
  useEffect(() => {
    if (!opened.current) return
    const next = new URLSearchParams()
    if (inArea) next.set('left', '1')
    else if (shownPage) next.set('page', String(shownPage))
    if (editingId) next.set('edit', editingId)
    // A version stays in the URL (while the audiences load too, so a reload keeps it).
    if (asParam && (as !== MASTER || aud.loading)) next.set('as', asParam)
    if (next.toString() !== params.toString()) setParams(next, { replace: true })
  }, [shownPage, editingId, params, setParams, inArea, asParam, as, aud.loading])

  const go = (d: number) => setIndex(Math.max(0, Math.min(last, at + d)))
  const open = (itemId: string, photoId: string | null = null) => {
    setSpecial(null)
    setEditingId(itemId)
    setSelected(photoId)
  }
  /** Previous or next item in the book's order, shown on its page. */
  const openNear = (d: number) => {
    const order = views.map((v) => v.item.id)
    const k = editingId ? order.indexOf(editingId) : -1
    const id = k >= 0 ? order[k + d] : undefined
    if (!id) return
    jumpTo.current = id
    open(id)
  }
  const close = () => {
    setSpecial(null)
    setEditingId(null)
    setSelected(null)
  }
  /** Opens a view of the whole book in the panel (Audiences, Tag photos, Book check, Snapshots); pending edits of an open item save as on any close. */
  const openView = (view: 'audiences' | 'tagging' | 'check' | 'snapshots' | 'colors' | 'add-photos', filter?: string) => {
    setEditingId(null)
    setSelected(null)
    setSpecial(view === 'tagging' ? { view, filter } : { view })
  }
  // Add photos (057): the parts the book is laid out from, so Place new photos can lay it out with pages that are not written yet.
  const simParts = useMemo(() => (book && items ? { book, entryById, photoById, milestoneByEntry, bookTrip, fit } : null), [book, items, entryById, photoById, milestoneByEntry, bookTrip, fit])
  const dayOfItem = useMemo(() => new Map(views.map((v) => [v.item.id, v.entry.entry_date])), [views])
  // While the panel is open, the other person can see so (055): Restore warns them off.
  usePanelPresence(bookId, !!editingId || !!special, editingId, special?.view ?? (editingId ? 'item' : null))
  /** Turns to the spread with page N of the version shown. */
  const goToPage = (n: number) => {
    const i = spreadOf(n)
    if (i >= 0) setIndex(i)
  }
  const printUrl = (v: string) => `/book/${bookId}/print${v !== MASTER ? `?as=${encodeURIComponent(v)}` : ''}`

  // A section the page asked for: wait for the panel (and its lazy code) to show it, then scroll and highlight.
  useEffect(() => {
    if (!focus) return
    let raf = 0
    const until = performance.now() + 4000
    const tick = () => {
      const root = panelBody.current
      const el = root ? focus.selectors.map((s) => root.querySelector<HTMLElement>(s)).find(Boolean) : null
      if (root && el) return flashIn(root, el)
      if (performance.now() < until) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [focus])

  // Keys: arrows turn the spread, E edits the focused page, Escape closes the editor. Not while typing.
  const keys = useRef({ last, spread, focusSlot, editingId: editingId ?? (special ? 'special' : null) })
  keys.current = { last, spread, focusSlot, editingId: editingId ?? (special ? 'special' : null) }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      const k = keys.current
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(k.last, i + 1))
      else if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1))
      else if (e.key === 'e' || e.key === 'E') {
        const slots = k.spread
        const target = editableItem(slots[k.focusSlot]?.page ?? null) ?? slots.map((s) => editableItem(s?.page ?? null)).find(Boolean) ?? null
        if (target) {
          e.preventDefault()
          open(target)
        }
      } else if (e.key === 'Escape' && k.editingId) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (isLoading) return <Message>Loading the book...</Message>
  if (!book) return <Message>This book does not exist.</Message>
  if (error) return <Message>Could not load the book: {error.message}</Message>

  const cols = spread.length || 1
  const gap = cols > 1 ? 2 : 0
  const editing = !!editingId && !!coverData && !!draft.saved
  const panelOpen = editing || !!special
  // On a phone with the sheet expanded, only a small page stays at the top.
  const mini = panelOpen && expanded && !docked
  // The expanded desktop panel leaves the viewer narrow: the toolbar shows the phone's icons, so it keeps one row where it can.
  const tight = panelOpen && expanded && docked
  const editRow = mini ? 0 : EDIT_ROW
  const usableH = Math.max(0, stage.h - editRow)
  const scale = stage.w && usableH ? Math.min((stage.w - gap) / (cols * PAGE_PX), usableH / PAGE_PX) : 0
  const style: CoverStyle = coverData?.style ?? 'b'
  const setStyle = (next: CoverStyle) => {
    if (next === style) return
    updateBook.mutate({ id: book.id, patch: { cover_choice: { ...(book.cover_choice ?? {}), style: next } } })
  }
  const labels = inArea ? 'Left out (not printed)' : spread.map((s) => s?.label).filter(Boolean).join(' and ')

  // The selected photo: the one tapped, else the edited item's first.
  const editSlots = draft.current?.photo_ids ?? []
  const selectedId = editingId ? (selected && editSlots.some((s) => s.photo_id === selected) ? selected : editSlots[0]?.photo_id ?? null) : null

  /** Which item on a page holds a photo (a page can hold two short entries). */
  const ownerOf = (page: BookPage, photoId: string) =>
    page.itemIds.find((id) => (id === editingId ? editSlots : items?.find((i) => i.id === id)?.photo_ids ?? []).some((s) => s.photo_id === photoId)) ?? null

  const onPagePointerDown = (e: ReactPointerEvent<HTMLDivElement>, page: BookPage | null, slotIndex: number) => {
    setFocusSlot(slotIndex)
    tapAt.current = { x: e.clientX, y: e.clientY, target: e.target as Element }
    dragMoved.current = false
    const el = (e.target as Element).closest('[data-photo-id]') as HTMLElement | null
    if (!el || !page) return
    const photoId = el.dataset.photoId ?? ''
    const owner = ownerOf(page, photoId)
    if (!owner) return
    if (swapMode && photoId !== selectedId) {
      // Swap (Replace photo): this tap picks the photo to change places with, nothing else.
      tapAt.current = null
      swapMode.pick(photoId, owner)
      return
    }
    if (owner !== editingId || photoId !== selectedId) {
      // First tap selects; dragging starts on the selected photo.
      open(owner, photoId)
      return
    }
    // A version blocks photo edits (Stage 4): no crop drag.
    if (version) return
    const photo = photoById.get(photoId)
    const px = photo ? photoPixels(photo) : null
    if (!px) return
    const r = el.getBoundingClientRect()
    const slot = { w: r.width, h: r.height }
    // From where it shows (with no focal point set by hand, its faces' default, 052); a drag sets one by hand.
    const start = { ...resolveCrop(cropOf(editSlots.find((s) => s.photo_id === photoId)), photo, slot), auto: false }
    const b = photoBox(px, slot, start.focalX, start.focalY, start.zoom)
    drag.current = { photoId, x: e.clientX, y: e.clientY, start, box: { w: b.w, h: b.h }, slot, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  const onPagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 3) return
    d.moved = true
    // The photo follows the pointer: moving it right shows more of its left side.
    const ox = d.box.w - d.slot.w
    const oy = d.box.h - d.slot.h
    const clamp = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000
    draft.setCrop(d.photoId, {
      ...d.start,
      focalX: ox > 0.5 ? clamp(d.start.focalX - dx / ox) : d.start.focalX,
      focalY: oy > 0.5 ? clamp(d.start.focalY - dy / oy) : d.start.focalY,
    })
  }
  const endDrag = () => {
    if (drag.current?.moved) dragMoved.current = true
    drag.current = null
  }

  /** The item's facts a tap needs: custom page, chapter, its photos (the edited item's unsaved ones). */
  const infoOf = (id: string) => {
    const it = items?.find((i) => i.id === id)
    if (!it) return undefined
    return { custom: it.kind === 'custom', chapter: it.kind === 'custom' && it.custom_style === 'chapter', photoIds: (id === editingId ? editSlots : it.photo_ids).map((s) => s.photo_id) }
  }
  /**
   * A tap (not a drag or a swipe) on a page or cover: open what it shows in
   * the panel. Read on pointer up, not click: a phone does not always send a
   * click after a tap.
   */
  const onPageTap = (e: ReactPointerEvent<HTMLDivElement>, s: Slot) => {
    endDrag()
    const start = tapAt.current
    tapAt.current = null
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (!s || !start || dragMoved.current || Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_SLOP) return
    // The element the pointer went down on: a crop drag captures the pointer, so pointer up lands on the page itself.
    const chain: Attrs[] = []
    for (let el: Element | null = start.target; el && el !== e.currentTarget; el = el.parentElement) {
      const node = el
      chain.push({ get: (n) => node.getAttribute(n) })
    }
    const target = targetFor(s.key === 'front' ? 'front' : s.key === 'back' ? 'back' : null, s.page, regionOf(chain), infoOf)
    if (!target) return
    if (target.view === 'item') {
      if (target.itemId !== editingId) open(target.itemId, target.photoId)
      else if (target.photoId) setSelected(target.photoId)
      setSpecial(null)
    } else {
      setEditingId(null)
      setSelected(null)
      setSpecial(target)
    }
    setFocus((f) => ({ selectors: selectorsFor(target), n: (f?.n ?? 0) + 1 }))
  }

  const pageStyleCss = `
    .bk-preview-page [data-photo-id] { cursor: pointer; }
    ${swapMode ? swapMode.ids.map((id) => `.bk-preview-page [data-photo-id="${CSS.escape(id)}"] { outline: ${Math.max(3, 3 / (scale || 1))}px dashed ${GOLD}; outline-offset: -${Math.max(3, 3 / (scale || 1))}px; cursor: copy; }`).join(' ') : ''}
    ${selectedId ? `.bk-preview-page [data-photo-id="${CSS.escape(selectedId)}"] { outline: ${Math.max(3, 3 / (scale || 1))}px solid ${GOLD}; outline-offset: -${Math.max(3, 3 / (scale || 1))}px; touch-action: none; cursor: move; }` : ''}
  `

  const editItem = editingId ? items?.find((i) => i.id === editingId) : undefined
  const editEntry = editItem?.entry_id ? entryById.get(editItem.entry_id) : undefined
  const editDay = editItem?.kind === 'custom' ? draft.current?.custom_date : editEntry?.entry_date
  const editTitle =
    (editItem?.kind === 'custom' && draft.current?.custom_title?.trim()) ||
    (editDay ? format(parse(editDay, 'yyyy-MM-dd', new Date()), 'EEE, MMM d, yyyy') : editItem?.kind === 'custom' ? 'Custom page' : 'Entry')
  const editPages = editingId ? shown?.pagesByItem.get(editingId) ?? [] : []
  const sibPage = editPages.length ? pages[editPages[0] - 1] : undefined
  const siblings = sibPage?.itemIds ?? []
  // The items on the edited page: Entry 1 and 2 on a Two quiet days page, Day 1 to 4 on a combined page (051, numbered
  // by the group's days, so a day whose text starts on the next page keeps its number), where a photo page that joins
  // a day is "Photos".
  const dayIds = sibPage?.layout === 'combined-days' ? (groupOf(shown?.combined, siblings[0] ?? '')?.days ?? (sibPage.quiet ?? []).map((h) => h.itemId)) : null
  const siblingButtons = siblings.map((id, k) => (
    <button key={id} onClick={() => open(id)} className="px-2 py-1 rounded-lg border text-[11px] cursor-pointer" style={{ borderColor: id === editingId ? 'var(--accent)' : 'var(--border-card)' }}>
      {dayIds ? (dayIds.includes(id) ? `Day ${dayIds.indexOf(id) + 1}` : 'Photos') : `Entry ${k + 1}`}
    </button>
  ))

  // Preview as (Stage 4): Master, Everyone only, or one audience; shown once the book has audiences.
  // Left out (N): in the toolbar from 768 px, on the row under it on a phone (44 px there, as Preview as).
  // Add photos (057): in the toolbar from 768 px (an icon when the expanded panel leaves it narrow), on the row under it
  // on a phone with its label (44 px there), so the toolbar keeps one row.
  const addPhotosButton = (
    <button
      onClick={() => (special?.view === 'add-photos' ? close() : openView('add-photos'))}
      style={wide ? chip(special?.view === 'add-photos') : { ...chip(special?.view === 'add-photos'), minHeight: 44 }}
      aria-pressed={special?.view === 'add-photos'}
      aria-label="Add photos"
      title="Add photos to the book's photo tray, checked against the book first"
      data-add-photos-toggle
    >
      {/* The label, or a photo with a plus when the expanded panel leaves the toolbar narrow. */}
      <span className={wide && tight ? 'hidden' : 'inline'}>Add photos</span>
      <svg className={wide && tight ? 'block' : 'hidden'} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <rect x="1" y="2.5" width="9.5" height="8" rx="1" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <path d="M2.5 9l2.3-2.6 1.8 1.8 1.4-1.4 1.6 2.2" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
        <path d="M11.5 1v4M9.5 3h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    </button>
  )
  const leftOutToggle = areaAt >= 0 && (
    <button
      onClick={() => setIndex(inArea ? Math.max(0, spreads.length - 1) : areaAt)}
      style={wide ? chip(inArea) : { ...chip(inArea), minHeight: 44 }}
      aria-pressed={inArea}
      title="Entries and pages left out of the printed book"
      data-leftout-toggle
    >
      Left out ({leftCount})
    </button>
  )
  const versionSelect = choices.length > 1 && (
    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, flexShrink: 0 }}>
      <span style={{ opacity: 0.75, whiteSpace: 'nowrap' }}>Preview as</span>
      <select
        value={as}
        onChange={(e) => setAs(e.target.value)}
        data-preview-as
        title="Show the book as one audience gets it. Never changes the book."
        style={{ ...chip(as !== MASTER), minHeight: wide ? 28 : 44, maxWidth: wide ? 180 : 220, paddingRight: 8 }}
      >
        {choices.map((c) => (
          <option key={c.id} value={c.id} style={{ color: '#14204A', background: '#fff' }}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  )

  const order = views.map((v) => v.item.id)
  const at_ = editingId ? order.indexOf(editingId) : -1
  const pageEditsBar = (placement: 'header' | 'footer') =>
    editingId && (
      <div style={placement === 'header' ? { borderBottom: '1px solid var(--border-card)', paddingTop: 8 } : undefined}>
        <Suspense fallback={null}>
          <PageEditsBar
            edits={edits}
            placement={placement}
            panelItemId={editingId}
            entryDateOf={(id) => (id ? entryById.get(id)?.entry_date ?? null : null)}
          />
        </Suspense>
      </div>
    )
  const viewer = (
    <div style={{ flex: mini ? '0 0 auto' : 1, height: mini ? 170 : undefined, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', paddingTop: mini ? 8 : 0 }}>
      <div style={{ display: mini ? 'none' : 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '10px 16px' }}>
        <button onClick={() => navigate(`/book/${book.id}`)} style={chip(false)}>Back</button>
        {/* The title gives way (ellipsis) before the row wraps, so a phone keeps one toolbar row. */}
        <div style={{ flex: '1 1 0', minWidth: 0, display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <strong style={{ fontSize: 14, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{book.title}</strong>
        </div>
        {/* Its own item, so it never runs under the buttons: when the row is too narrow (the expanded desktop panel), the buttons wrap instead. */}
        <span style={{ fontSize: 12, opacity: 0.7, whiteSpace: 'nowrap', flexShrink: 0 }} data-page-count>
          {shown?.pages.length ?? 0} pages{measured ? '' : ', estimating'}
        </span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
          {wide && versionSelect}
          <button
            onClick={() => setSafeLine(!safeLine)}
            style={chip(safeLine)}
            aria-pressed={safeLine}
            aria-label="Safe line"
            title="Show the 0.25 in safe line (and 0.5 in from the binding for photos) on every page"
            data-safe-toggle
          >
            <span className={tight ? 'hidden' : 'hidden md:inline'}>Safe line</span>
            {/* A phone shows a dashed square: the words do not fit beside Cover A B. */}
            <svg className={tight ? 'block' : 'block md:hidden'} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <rect x="1.5" y="1.5" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 2" />
            </svg>
          </button>
          <button
            onClick={() => (special?.view === 'check' ? close() : openView('check'))}
            style={chip(special?.view === 'check' || special?.view === 'snapshots' || special?.view === 'colors')}
            aria-pressed={special?.view === 'check'}
            aria-label="Book check"
            title="Pages, photos and cost per version, and what to look at before printing"
            data-check-toggle
          >
            <span className={tight ? 'hidden' : 'hidden md:inline'}>Check</span>
            {/* A phone shows a tick in a circle: the word does not fit beside Cover A B. */}
            <svg className={tight ? 'block' : 'block md:hidden'} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <path d="M4.4 7.2l1.8 1.8 3.4-3.6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            onClick={() => (special?.view === 'tagging' ? close() : openView('tagging'))}
            style={chip(special?.view === 'tagging' || special?.view === 'audiences')}
            aria-pressed={special?.view === 'tagging'}
            aria-label="Tag photos"
            title="Tag photos for the book's audiences"
            data-tags-toggle
          >
            <span className={tight ? 'hidden' : 'hidden md:inline'}>Tags</span>
            {/* A phone shows a tag: the word does not fit beside Cover A B. */}
            <svg className={tight ? 'block' : 'block md:hidden'} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M1.5 1.5h5l6 6-5 5-6-6z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
              <circle cx="4.5" cy="4.5" r="1.1" fill="currentColor" />
            </svg>
          </button>
          {wide && addPhotosButton}
          {/* A phone keeps one toolbar row with the page count: the word Cover shows from 768 px. */}
          <span className={tight ? 'hidden' : 'hidden md:inline'} style={{ fontSize: 12, opacity: 0.7 }}>
            Cover
          </span>
          <button onClick={() => setStyle('a')} style={chip(style === 'a')} aria-label="Cover style A" title="Cover style A">A</button>
          <button onClick={() => setStyle('b')} style={chip(style === 'b')} aria-label="Cover style B" title="Cover style B">B</button>
          {wide && leftOutToggle}
          <button onClick={() => navigate(printUrl(as))} className="hidden md:inline-block" style={chip(false)} data-print-link>
            Print
          </button>
        </div>
      </div>
      {/* A phone keeps the toolbar to one row: Add photos, Left out and Preview as get a row of their own. */}
      {!wide && !mini && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 16px 8px' }}>
          {addPhotosButton}
          {leftOutToggle}
          <div style={{ marginLeft: 'auto' }}>{versionSelect}</div>
        </div>
      )}

      <div
        ref={stageRef}
        style={{
          flex: 1,
          minHeight: 0,
          margin: '0 16px',
          display: 'flex',
          alignItems: inArea ? 'flex-start' : 'center',
          justifyContent: 'center',
          overflow: inArea ? 'auto' : 'hidden',
        }}
        onTouchStart={(e) => {
          // A touch on the selected photo drags its crop, not the spread.
          const onSelected = !!selectedId && (e.target as Element).closest?.('[data-photo-id]')?.getAttribute('data-photo-id') === selectedId
          touchX.current = onSelected ? null : e.touches[0].clientX
        }}
        onTouchEnd={(e) => {
          if (touchX.current === null) return
          const dx = e.changedTouches[0].clientX - touchX.current
          touchX.current = null
          if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1)
        }}
      >
        {inArea && pagination && coverData && (
          <BookThemeContext.Provider value={bookTheme(book.theme)}>
            <Suspense fallback={<p style={{ fontSize: 13, opacity: 0.8 }}>Loading...</p>}>
              <LeftOutArea
                book={book}
                views={views}
                items={items ?? []}
                pagination={pagination}
                cover={coverData.cover}
                fit={fit}
                photoById={photoById}
                draft={draft}
                editingId={editingId}
                onOpen={(id, section) => {
                  open(id)
                  setFocus((f) => ({ selectors: [`[data-panel-section="${section}"]`], n: (f?.n ?? 0) + 1 }))
                }}
                onUndoable={showPanelUndo}
              />
            </Suspense>
          </BookThemeContext.Provider>
        )}
        {!inArea && scale > 0 && (
          // The screen only needs the display copies, not the print copies.
          <PhotoSourceContext.Provider value="screen">
            <style>{pageStyleCss}</style>
            <div style={{ display: 'flex', gap }}>
              {spread.map((s, i) => {
                const target = editableItem(s?.page ?? null)
                const isEditing = !!s?.page && !!editingId && s.page.itemIds.includes(editingId)
                return (
                  <div key={s?.key ?? `empty-${i}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                    <div
                      className="bk-preview-page"
                      data-page-number={s?.page?.number}
                      data-page-layout={s?.page?.layout}
                      onPointerDown={(e) => onPagePointerDown(e, s?.page ?? null, i)}
                      onPointerMove={onPagePointerMove}
                      onPointerUp={(e) => onPageTap(e, s)}
                      onPointerCancel={() => {
                        tapAt.current = null
                        endDrag()
                      }}
                      onPointerEnter={() => setFocusSlot(i)}
                      style={{
                        position: 'relative',
                        width: PAGE_PX * scale,
                        height: PAGE_PX * scale,
                        overflow: 'hidden',
                        boxShadow: s ? (isEditing ? `0 0 0 2px ${GOLD}, 0 2px 12px rgba(0,0,0,0.45)` : '0 2px 12px rgba(0,0,0,0.45)') : 'none',
                      }}
                    >
                      {s && (
                        <div style={{ position: 'relative', width: PAGE_PX, height: PAGE_PX, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
                          {s.node}
                          {safeLine && <SafeLine side={s.page?.side ?? null} />}
                          {sizeHandles && !mini && !version && s.page && editingId && s.page.itemIds.length === 1 && s.page.itemIds[0] === editingId && draft.current && (
                            <Suspense fallback={null}>
                              <SizeHandles
                                book={book}
                                page={s.page}
                                room={fit?.room ? fit.room({ ...s.page, sizes: null }) : 0}
                                list={draft.current.photo_sizes ?? []}
                                scale={scale}
                                onChange={(next) => draft.edit((f) => ({ ...f, photo_sizes: next }))}
                              />
                            </Suspense>
                          )}
                        </div>
                      )}
                      {/* Screen only: a locked page that prints fewer photos in this version (they share the space). */}
                      {version && s?.page && version.gaps.has(s.page.number) && (
                        <div
                          data-locked-gap={s.page.number}
                          style={{ position: 'absolute', top: 6, right: 6, pointerEvents: 'none', maxWidth: 'calc(100% - 12px)' }}
                        >
                          <span
                            style={{
                              display: 'inline-block',
                              background: 'rgba(20,32,74,0.9)',
                              color: '#F2E8D5',
                              fontSize: 11,
                              padding: '3px 9px',
                              borderRadius: 999,
                              boxShadow: '0 1px 4px rgba(0,0,0,0.35)',
                            }}
                          >
                            Locked · {version.gaps.get(s.page.number)!.missing} not in this version
                          </span>
                        </div>
                      )}
                    </div>
                    <div style={{ height: EDIT_ROW - 6, display: mini ? 'none' : 'flex', alignItems: 'center' }}>
                      {target && (
                        <button
                          onClick={() => {
                            setFocusSlot(i)
                            open(target)
                          }}
                          style={{ ...chip(isEditing), padding: '3px 10px', fontSize: 11 }}
                          title="Edit this page (E)"
                        >
                          {version ? (isEditing ? 'Open' : 'This page') : isEditing ? 'Editing' : 'Edit this page'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </PhotoSourceContext.Provider>
        )}
      </div>

      <div style={{ display: mini ? 'none' : 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, padding: '6px 16px 12px' }}>
        <button onClick={() => go(-1)} disabled={at === 0} style={{ ...chip(false), opacity: at === 0 ? 0.4 : 1 }} aria-label="Previous">
          Previous
        </button>
        <span style={{ fontSize: 12, minWidth: 120, textAlign: 'center', opacity: 0.8 }}>{labels}</span>
        <button onClick={() => go(1)} disabled={at === last} style={{ ...chip(false), opacity: at === last ? 0.4 : 1 }} aria-label="Next">
          Next
        </button>
      </div>
    </div>
  )

  const panel = panelOpen && coverData && (
    <div
      style={{
        backgroundColor: 'var(--bg-page)',
        color: 'var(--text-primary)',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        ...(docked
          ? { width: expanded ? '60%' : 440, flexShrink: 0, borderLeft: '1px solid var(--border-card)' }
          : expanded
            ? { flex: 1, borderTopLeftRadius: 16, borderTopRightRadius: 16, boxShadow: '0 -6px 24px rgba(0,0,0,0.35)' }
            : { height: '52dvh', flexShrink: 0, borderTopLeftRadius: 16, borderTopRightRadius: 16, boxShadow: '0 -6px 24px rgba(0,0,0,0.35)' }),
      }}
      role="dialog"
      aria-label="Edit this page"
    >
      {!docked && <div style={{ width: 40, height: 4, borderRadius: 2, background: 'var(--border-card)', margin: '8px auto 0' }} />}
      <div className="flex items-center gap-1.5 px-4 py-2 border-b" style={{ borderColor: 'var(--border-card)' }}>
        {special ? (
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold truncate">
              {special.view === 'wording'
                ? 'Book wording'
                : special.view === 'audiences'
                  ? 'Audiences'
                  : special.view === 'tagging'
                    ? 'Tag photos'
                    : special.view === 'check'
                      ? 'Book check'
                      : special.view === 'snapshots'
                        ? 'Snapshots'
                        : special.view === 'colors'
                          ? 'Mix up the colors'
                          : special.view === 'add-photos'
                            ? 'Add photos'
                            : special.kind === 'trip'
                      ? 'Trip chapter page'
                      : 'Blank page'}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {special.view === 'wording'
                ? 'Covers, title page and dedication'
                : special.view === 'audiences'
                  ? 'Who the versions of this book are for'
                  : special.view === 'tagging'
                    ? 'Choose photos, then add or take off an audience'
                    : special.view === 'check'
                      ? 'Counts, cost and what to look at before printing'
                      : special.view === 'snapshots'
                        ? 'Save the book as it is, or go back to one'
                        : special.view === 'colors'
                          ? 'Fewer white pages in a row'
                          : special.view === 'add-photos'
                            ? 'Into the photo tray, nothing on a page changes'
                            : `Page ${special.page}`}
            </div>
          </div>
        ) : (
          <>
            <button
              onClick={() => openNear(-1)}
              disabled={at_ <= 0}
              className="w-7 h-7 flex items-center justify-center rounded-lg border text-sm cursor-pointer disabled:opacity-30 disabled:cursor-default flex-shrink-0"
              style={{ borderColor: 'var(--border-card)' }}
              aria-label="Previous entry"
              title="Previous entry"
            >
              ‹
            </button>
            <button
              onClick={() => openNear(1)}
              disabled={at_ < 0 || at_ >= order.length - 1}
              className="w-7 h-7 flex items-center justify-center rounded-lg border text-sm cursor-pointer disabled:opacity-30 disabled:cursor-default flex-shrink-0"
              style={{ borderColor: 'var(--border-card)' }}
              aria-label="Next entry"
              title="Next entry"
            >
              ›
            </button>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold truncate">{editTitle}</div>
              <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {editPages.length ? `Page ${editPages[0]}${editPages.length > 1 ? `-${editPages[editPages.length - 1]}` : ''}` : 'Not placed'}
                {draft.saveError ? ' · not saved' : ''}
                {draft.baseline.edited && (
                  <span data-edited-marker style={{ color: 'var(--accent)', fontWeight: 600 }}>
                    {' · Edited since opened'}
                  </span>
                )}
              </div>
            </div>
            {siblings.length === 2 && siblingButtons}
          </>
        )}
        <button
          onClick={() => setExpanded(!expanded)}
          className="px-2.5 py-1 rounded-lg border text-xs cursor-pointer flex-shrink-0"
          style={{ borderColor: 'var(--border-card)', minHeight: docked ? undefined : 44 }}
          aria-pressed={expanded}
        >
          {expanded ? 'Collapse' : 'Expand'}
        </button>
        <button onClick={close} className="px-2.5 py-1 rounded-lg text-xs font-medium text-white cursor-pointer flex-shrink-0" style={{ backgroundColor: 'var(--accent)', minHeight: docked ? undefined : 44, minWidth: docked ? undefined : 44 }}>
          Done
        </button>
      </div>
      {version && (
        <div className="px-4 py-1.5 text-[11px] border-b" style={{ borderColor: 'var(--border-card)', background: 'var(--bg-card)' }} data-version-label>
          Previewing as <strong>{version.name}</strong>
          {special && special.view !== 'note' ? '' : ' · layout and photo edits blocked'}
        </div>
      )}
      {!special && siblings.length > 2 && (
        // Three or four combined days (051): their buttons get a row of their own, so the title keeps its room.
        <div className="flex flex-wrap gap-1.5 px-4 py-2 border-b" style={{ borderColor: 'var(--border-card)' }} data-day-row>
          {siblingButtons}
        </div>
      )}
      {editing && !version && !docked && !expanded && pageEditsBar('header')}
      <div ref={panelBody} data-panel-body style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 16 }}>
        <BookThemeContext.Provider value={bookTheme(book.theme)}>
          <Suspense fallback={<p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading the editor...</p>}>
            {special ? (
              special.view === 'wording' ? (
                <BookWordingPanel
                  key={as}
                  book={book}
                  audience={aud.audiences.find((a) => a.id === as) ?? null}
                  version={as === EVERYONE ? 'Everyone only' : null}
                  covers={{ views, photoById, bookPhotos: bookPhotos ?? [], trayIds, onUndoable: showPanelUndo, cover: shownCover?.cover, style: shownCover?.style, front: pagination?.frontMatter, shownFront: version ? { name: as === EVERYONE ? 'Everyone only' : aud.audiences.find((a) => a.id === as)?.name ?? 'This version', state: version.pagination.frontMatter } : undefined }}
                  onMaster={() => setAs(MASTER)}
                />
              ) : special.view === 'audiences' ? (
                <AudiencesPanel book={book} onTagPhotos={() => openView('tagging')} onUndoable={showPanelUndo} />
              ) : special.view === 'tagging' ? (
                <TaggingPanel
                  book={book}
                  items={items ?? []}
                  bookPhotos={bookPhotos ?? []}
                  photoById={photoById}
                  onManage={() => openView('audiences')}
                  onUndoable={showPanelUndo}
                  initialFilter={special.filter}
                  key={special.filter ?? 'all'}
                />
              ) : special.view === 'add-photos' ? (
                <AddPhotosPanel
                  book={book}
                  items={items ?? []}
                  bookPhotos={bookPhotos ?? []}
                  photoById={photoById}
                  parts={simParts}
                  pagination={pagination}
                  dayOfItem={dayOfItem}
                  cover={coverData!.cover}
                  blocked={!!version}
                  onMaster={() => setAs(MASTER)}
                  onGo={goToPage}
                  onTagPhotos={(f) => openView('tagging', f)}
                  onUndoable={showPanelUndo}
                />
              ) : special.view === 'check' ? (
                <BookCheckPanel
                  book={book}
                  master={masterParts}
                  audData={audData}
                  shown={{ as, name: version?.name ?? 'Master', version }}
                  choices={choices}
                  measured={measured}
                  shownPages={spread.map((s) => s?.page?.number).filter((n): n is number => !!n)}
                  onPick={setAs}
                  onGo={goToPage}
                  onPrint={(v) => navigate(printUrl(v))}
                  onSettings={() => navigate(`/book/${book.id}/settings`)}
                  onSnapshots={() => openView('snapshots')}
                  onMix={as === MASTER ? () => openView('colors') : undefined}
                />
              ) : special.view === 'snapshots' ? (
                <SnapshotsPanel book={book} onUndoable={showPanelUndo} />
              ) : special.view === 'colors' ? (
                <MixColorsPanel bookId={book.id} master={masterParts} onGo={goToPage} onUndoable={showPanelUndo} onDone={() => openView('check')} />
              ) : (
                <PageNote kind={special.kind} title={special.title} page={special.page} />
              )
            ) : editingId && version && draft.saved && draft.current ? (
              <VersionPanel
                book={book}
                as={as}
                name={version.name}
                item={{ ...draft.saved, ...draft.current }}
                masterView={viewById.get(editingId)}
                masterPages={(pagination?.pagesByItem.get(editingId) ?? []).map((n) => pagination!.pages[n - 1]).filter(Boolean)}
                versionPages={(version.pagination.pagesByItem.get(editingId) ?? []).map((n) => version.pagination.pages[n - 1]).filter(Boolean)}
                state={pagination?.layoutsByItem.get(editingId)}
                gaps={version.gaps}
                photoById={photoById}
                draft={draft}
                title={editTitle}
                onMaster={() => setAs(MASTER)}
                onUndoable={showPanelUndo}
                onOpenAudiences={() => openView('audiences')}
              />
            ) : editingId ? (
              <ItemEditorPanel
                expanded={expanded}
                onExpand={setExpanded}
                bookId={bookId}
                book={book}
                itemId={editingId}
                draft={draft}
                view={viewById.get(editingId)}
                entry={editEntry}
                pagination={pagination}
                cover={coverData.cover}
                photoById={photoById}
                bookPhotos={bookPhotos ?? []}
                fit={fit}
                selectedId={selectedId}
                onSelect={setSelected}
                onDeleted={close}
                onOpenItem={(id) => {
                  jumpTo.current = id
                  open(id)
                }}
                views={views}
                onMoved={(id, key) => {
                  follow.current = { id, key }
                }}
                sizeHandles={sizeHandles}
                onSizeHandles={setSizeHandles}
                onUndoable={showPanelUndo}
                paginateWith={paginateWith}
                combinePick={combinePick}
                onCombinePickDone={() => setCombinePick(null)}
                onScreen={spread.map((s) => s?.page?.number ?? 0).filter(Boolean)}
                onOpenAudiences={() => openView('audiences')}
                onSwapMode={setSwapMode}
                onShowPage={(n) => {
                  const i = spreadOf(n)
                  if (i >= 0) setIndex(i)
                }}
              />
            ) : null}
          </Suspense>
        </BookThemeContext.Provider>
      </div>
      {editing && !version && (docked || expanded) && pageEditsBar('footer')}
    </div>
  )

  return (
    <div style={{ height: '100dvh', display: 'flex', flexDirection: docked ? 'row' : 'column', background: '#2A2F3D', color: '#F2E8D5', fontFamily: 'Inter, sans-serif' }}>
      <BookDefs />
      {viewer}
      {panel}
      {edits.undo && (
        <UndoToast
          message="Page edits reverted."
          onUndo={() => edits.undo && edits.undoRevert(edits.undo)}
          onDone={edits.clearUndo}
          raised={editing && (docked || expanded)}
        />
      )}
      {panelUndo && (
        <UndoToast
          key={panelUndo.seq}
          message={panelUndo.message}
          onUndo={() =>
            void panelUndo.run({
              draft,
              editingId,
              open: (id) => {
                jumpTo.current = id
                open(id)
              },
            })
          }
          onDone={clearPanelUndo}
          raised={editing && (docked || expanded)}
        />
      )}
    </div>
  )
}

function Message({ children }: { children: ReactNode }) {
  return <p style={{ padding: 24, fontFamily: 'Inter, sans-serif', color: '#4A5578' }}>{children}</p>
}

function chip(active: boolean) {
  return {
    padding: '5px 12px',
    borderRadius: 999,
    border: `1px solid ${active ? GOLD : 'rgba(242,232,213,0.3)'}`,
    background: active ? GOLD : 'transparent',
    color: active ? '#14204A' : '#F2E8D5',
    fontSize: 12,
    fontWeight: 500,
    cursor: 'pointer',
  } as const
}
