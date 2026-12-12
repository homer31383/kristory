import { Suspense, useMemo, useState } from 'react'
import { lazyRetry } from '../../lib/lazyRetry'
import { isChapterPage, withChapter } from '../chapterPage'
import { useQueryClient } from '@tanstack/react-query'
import { ensurePhotoSize, invalidateBookPhotos, useDeleteCustomItem, useKristoryUsers } from '../../hooks/useBooks'
import { FlagChip } from '../components'
import { keyForDate } from '../custom'
import { ENTRY_LAYOUTS, isEntryLayout } from '../catalog'
import { cropOf } from '../crop'
import type { CoverData } from '../layouts'
import type { useTextFitter } from '../fit'
import type { Pagination } from '../paginate'
import { heroIdFor, isBookPhotoId, type BookEntry, type BookPhoto, type ItemView } from '../model'
import { applyCrops, itemFlags, rewriteHidden } from '../editing'
import { PhotoCaption } from './PhotoCaption'
import { EdgeBleed } from './EdgeBleed'
import { edgeSafety } from '../edge'
import { AddPhotos, Banner, CropPanel, CustomFields, LayoutPicker, PhotoSelector, Section, TextEditor, smallButton, type CopyActions } from './parts'
import { CopyEditor } from './TextCopy'
import { keepCopy, revertCopy, saveCopy, takeJournal } from '../textCopy'
import { useUser } from '../../hooks/useUser'
import type { ItemDraft } from './useItemDraft'
import { PageTools } from './PageTools'
import { PageLayoutPicker, PausedLayoutsBanner } from './PageLayouts'
import { isPhotoOnlyPage, pageLayoutAt, setPageLayout } from '../pageLayouts'
import { paginate, storedPage } from '../paginate'
import { isPlacedByHand, onSlots, pageOf, withKeepOrder } from '../photoPages'
import { ArrangeToFit } from './ArrangeToFit'
import { WhoGetsThisPage } from './Audiences'
import { useBookAudiences } from '../../hooks/useBookAudiences'
import { dayLabel } from '../audiences'
import { cleanText } from '../str'
import { putBack } from '../removePhoto'
import { RemovePhoto } from './RemovePhoto'
import { ReplacePhoto, type SwapMode } from './ReplacePhoto'
import { LayoutMismatch } from './LayoutChoice'
import { TemplateGallery } from './TemplateGallery'
import { layoutGroups, pickFieldsOf, targetPhotos, type PickFields, type PickTarget } from '../layoutChoice'
import type { BookItem } from '../../types'
import { undoFields, type PanelUndo } from './panelUndo'
import { addBreak, reanchorBreaks, removeBreak, segCaption, segOf, setSegCaption, sortBySeg } from '../breaks'
import { sectionRich } from '../text'
import { PageBreaks } from './PageBreaks'
import { HeadingEditor } from './Heading'
import { PagePosition } from './PagePosition'
export { PageEditsBar } from './PageEdits'
export { BookWordingPanel, PageNote } from './BookWording'
export { SizeHandles } from './SizeHandles'
export { AudiencesPanel, TaggingPanel } from './Audiences'
export { VersionPanel } from './VersionPanel'
export { BookCheckPanel } from './BookCheck'
export { SnapshotsPanel } from './Snapshots'
export { AddPhotosPanel } from './AddPhotos'
export { MixColorsPanel } from './MixColors'
import { LockToggle } from './VersionPanel'
import { PhotoSizes } from './PhotoSizes'
import { itemAllPages, leftOutNote, leftOutPhotoIds, reanchorLeftOut } from '../leaveOut'
import { LeavePages } from './LeavePages'
import { PageColorSection } from './PageColor'
import { itemName } from '../checks'
import { CombineDays } from './CombineDays'
import { groupOf } from '../combine'
import { applySizes, withEmpty } from '../sizes'
import type { Book, BookPhotoRow, BookPhotoSlot } from '../../types'
export type { SwapMode } from './ReplacePhoto'

// Chapter pages (059) and "Add a page here": their own chunk, loaded when the panel shows them.
const AddPageHere = lazyRetry(() => import('./ChapterPanel').then((m) => ({ default: m.AddPageHere })))
const ChapterPageFields = lazyRetry(() => import('./ChapterPanel').then((m) => ({ default: m.ChapterPageFields })))
const TextSizeSection = lazyRetry(() => import('./TextSize').then((m) => ({ default: m.TextSizeSection })))
const RotatePhoto = lazyRetry(() => import('./RotatePhoto').then((m) => ({ default: m.RotatePhoto })))
const MakeChapterPage = lazyRetry(() => import('./ChapterPanel').then((m) => ({ default: m.MakeChapterPage })))

/**
 * The book's only editor: every control for one book item, shown in the
 * preview's edit panel (/book/:bookId/preview?edit=<item id>). In order:
 * flags, the photo selector, the selected photo's crop directly below it,
 * its Edge safety mark ("Bleed on purpose", only where it applies), its
 * caption and time, This page (split, merge, moves), Remove from this page
 * (keep off the page, next page, out of the book), layout, photo sizes,
 * caption, include and done, the position in the book (Move
 * earlier, Move later, Move to...), the text (hide passages and Edit text
 * for a book-only copy (042), or a custom page's own fields), photos to add, and Delete for a custom page. The draft
 * (useItemDraft) belongs to the caller, which also shows the live pages.
 * New editing controls go here, never into a second editor.
 */
export function ItemEditorPanel({
  bookId,
  book,
  itemId,
  draft,
  view,
  entry,
  pagination,
  cover,
  photoById,
  bookPhotos,
  fit,
  selectedId,
  onSelect,
  onDeleted,
  onOpenItem,
  expanded,
  onExpand,
  views,
  onMoved,
  sizeHandles,
  onSizeHandles,
  onUndoable,
  paginateWith,
  combinePick,
  onCombinePickDone,
  onScreen = [],
  onShowPage,
  onOpenAudiences,
  onSwapMode,
}: {
  bookId: string
  book: Book
  itemId: string
  draft: ItemDraft
  view: ItemView | undefined
  entry: BookEntry | undefined
  pagination: Pagination | null
  cover: CoverData
  photoById: Map<string, BookPhoto>
  bookPhotos: BookPhotoRow[]
  fit: ReturnType<typeof useTextFitter>
  /** The selected photo; null means the first one. */
  selectedId: string | null
  onSelect: (photoId: string) => void
  /** After a custom page is deleted. */
  onDeleted: () => void
  /** Opens another item in the panel (a photo move emptied and deleted this one). */
  onOpenItem: (itemId: string) => void
  /** The panel's size; Edit text uses the expanded size and restores it after. */
  expanded: boolean
  onExpand: (expanded: boolean) => void
  /** Every item of the book in book order (Position in the book). */
  views: ItemView[]
  /** This item was moved to this sort_key: the spread follows it. */
  onMoved: (itemId: string, key: number) => void
  /** Photo sizes (049): the preview's handles on the page, on or off. */
  sizeHandles: boolean
  onSizeHandles: (on: boolean) => void
  /** An Undo the preview shows outside the panel (Remove from this page, the x on a photo, a layout pick). */
  onUndoable: (undo: PanelUndo) => void
  /** The whole book with these items changed (a layout pick's preview before it is applied, combined days' preview). */
  paginateWith: (item: BookItem | BookItem[]) => Pagination | null
  /** Days to preview combining when the panel opens (Review's "Combine these days", 051). */
  combinePick?: string[] | null
  onCombinePickDone?: () => void
  /** Page numbers on the spread shown now (Pages outlines them). */
  onScreen?: number[]
  /** Turns the spread to a printed page (a tap on a page in Pages). */
  onShowPage?: (pageNo: number) => void
  /** Opens the book's audiences in the panel (053). */
  onOpenAudiences?: () => void
  /** Replace photo's Swap: the Preview sends the next tap on a photo to it. */
  onSwapMode?: (mode: SwapMode | null) => void
}) {
  const queryClient = useQueryClient()
  const { data: users = [] } = useKristoryUsers()
  const userName = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users])
  const { saved, current, edit, crops } = draft
  // The draft's photo sizes (049) and crops go on the item's pages after pagination, as in the preview.
  // Every page of the item, printed and left out (050): per-page layouts and the page tools count them all.
  const pages = useMemo(
    () => itemAllPages(pagination, itemId).map((p) => applyCrops(applySizes(p, draft.sizes, fit?.room), crops)),
    [pagination, itemId, crops, draft.sizes, fit],
  )
  const deleteCustom = useDeleteCustomItem(bookId)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const { user } = useUser()
  // Edit text: which section is open, and the size to go back to.
  const [textEdit, setTextEdit] = useState<{ itemId: string; sectionId: string; wasExpanded: boolean } | null>(null)
  // All templates: open for one page (item, part and page); a tap on another page closes it.
  const [templatesFor, setTemplatesFor] = useState<string | null>(null)
  // Lock (Stage 4) only matters once the book has audiences, so versions to keep a layout in.
  const { audiences } = useBookAudiences(book.id)
  if (!saved || !current) return null
  const flags = itemFlags(book, pagination, itemId, pages, current?.photo_sizes ?? [])

  const isCustom = saved.kind === 'custom'
  const isChapter = isCustom && saved.custom_style === 'chapter'
  // A chapter page (059): a chapter with chapter_page set (the draft's, so a new one shows at once).
  const chapterPage = isChapter && isChapterPage({ ...saved, ...current })
  const dayStr = isCustom ? current.custom_date : entry?.entry_date ?? null
  const slots = current.photo_ids
  const used = new Set(slots.map((s) => s.photo_id))
  // Only a photo on a page that prints can be selected; photos kept off the page are listed apart with Put back,
  // photos on a left-out page (050) are shown dimmed.
  const leftOutIds = leftOutPhotoIds(pages)
  const printed = onSlots(slots).filter((s) => !leftOutIds.has(s.photo_id))
  const selected = selectedId && printed.some((s) => s.photo_id === selectedId) ? selectedId : printed[0]?.photo_id ?? null

  // With photos placed by hand, a new photo joins the selected photo's page.
  const selectedSlot = slots.find((s) => s.photo_id === selected)
  // Page breaks (044): the selected photo's segment; a new photo joins it.
  const selPage = selected ? pages.find((p) => p.photoIds.includes(selected)) : undefined
  const selSeg = selPage?.seg ?? (selectedSlot ? segOf(selectedSlot) : 0)
  const segged = (s: BookPhotoSlot): BookPhotoSlot => (selSeg ? { ...s, seg: selSeg } : s)
  const placedNear = (photoId: string): BookPhotoSlot =>
    segged(isPlacedByHand(slots) ? { photo_id: photoId, page: selectedSlot ? pageOf(selectedSlot) : 0 } : { photo_id: photoId })
  const setSlots = (next: BookPhotoSlot[]) => edit((f) => ({ ...f, photo_ids: next, hero_photo_id: heroIdFor(next) }))
  const move = (from: number, to: number) => {
    if (to < 0 || to >= slots.length || from === to) return
    const next = [...slots]
    const [s] = next.splice(from, 1)
    next.splice(to, 0, s)
    setSlots(next)
  }
  const addPhoto = (photo: BookPhoto) => {
    if (used.has(photo.id)) return
    setSlots(sortBySeg([...slots, placedNear(photo.id)]))
    onSelect(photo.id)
    if (!isBookPhotoId(photo.id) && (!photo.width || !photo.height)) ensurePhotoSize(photo).then(() => invalidateBookPhotos(queryClient))
  }
  // Per-page layouts (043): the picker works on the page of the selected photo; the first page uses layout_override.
  // Pages are counted within the selected photo's segment (044).
  const layoutState = pagination?.layoutsByItem.get(itemId)
  const segPages = pages.filter((p) => (p.seg ?? 0) === selSeg)
  const segmented = (view?.segments.length ?? 1) > 1
  const pageIndex = selPage?.segPage ?? 0
  // Combined days (051): the day's first page is a combined page, whose layout is the group's; a day's other photos
  // (and a photo page that joins a day) print after it with automatic layouts.
  const combinedGroup = groupOf(pagination?.combined, itemId)
  const onCombined = pages[0]?.layout === 'combined-days' || (!!combinedGroup && combinedGroup.days.length >= 2 && combinedGroup.members.includes(itemId))
  const laterPage = pageIndex >= 1 && segPages[pageIndex] && isPhotoOnlyPage(segPages[pageIndex]) ? segPages[pageIndex] : null
  const laterPick = laterPage ? pageLayoutAt(layoutState, selSeg, pageIndex)?.layout ?? null : null
  const autoPage = (() => {
    if (!laterPage || !view) return null
    if (!laterPick) return laterPage
    const v = { ...view, item: { ...view.item, included: true, page_layouts: setPageLayout(view.item.page_layouts ?? [], selSeg, pageIndex, null, segPages.length) } }
    const own = paginate(book, [v], null, fit).pages.filter((p) => p.itemIds.includes(itemId) && (p.seg ?? 0) === selSeg)
    return own[pageIndex] ? applyCrops(own[pageIndex], crops) : null
  })()
  const firstPick = selSeg === 0 ? (isEntryLayout(current.layout_override) ? current.layout_override : null) : pageLayoutAt(layoutState, selSeg, 0)?.layout ?? null
  // Layouts that do not match the page's photo count (src/book/layoutChoice.ts): the picker's three groups for the selected photo's page.
  const target: PickTarget = { seg: selSeg, page: laterPage ? pageIndex : 0 }
  const partWords = view?.segments.find((s) => s.seg === selSeg)?.words ?? view?.words ?? 0
  const targetPage = laterPage ?? segPages[0]
  const targetIds = targetPhotos(slots, pages, target, partWords)
  const groups = view ? layoutGroups(view, target, targetPage, targetIds.length) : { fits: [], fewer: [], more: [] }
  const pickValue = laterPage ? laterPick : firstPick
  // A layout picked earlier that no group lists now (say, a milestone's) still shows, so it can be seen and changed.
  const fitsShown =
    pickValue && isEntryLayout(pickValue) && ![...groups.fits, ...groups.fewer, ...groups.more].includes(pickValue) ? [...groups.fits, pickValue] : groups.fits
  // One Apply for a layout pick (the Fewer and More rows, and All templates): a draft edit, then an 8 second Undo.
  const applyPick = (next: PickFields, select: string | null, message: string) => {
    const before = pickFieldsOf(current)
    edit((f) => ({ ...f, ...next }))
    if (select) onSelect(select)
    onUndoable(undoFields(itemId, before, message))
  }
  // Lock (Stage 4): the selected photo's page keeps its layout in every version of the book.
  const lockRow = audiences.length > 0 && selPage && <LockToggle page={selPage} item={{ ...saved, ...current }} state={layoutState} draft={draft} onUndoable={onUndoable} />
  // "Arranged to fit" (053) and its "Keep my order" switch, for the selected photo's page.
  const arrangeRow = (
    <ArrangeToFit page={selPage} onKeep={(on) => selPage && setSlots(withKeepOrder(slots, selPage.photoIds, on))} />
  )
  const templatesKey = `${itemId}:${target.seg}:${target.page}`
  const galleryOpen = templatesFor === templatesKey && targetIds.length > 0
  const templatesButton =
    targetIds.length === 0 ? (
      <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }} data-templates-none>
        Add a photo to this page to try photo layouts.
      </p>
    ) : (
      <button
        className={`${smallButton} mb-2`}
        style={{ borderColor: galleryOpen ? 'var(--accent)' : 'var(--border-card)', color: galleryOpen ? 'var(--accent)' : 'var(--text-primary)', minHeight: 44 }}
        onClick={() => setTemplatesFor(galleryOpen ? null : templatesKey)}
        aria-expanded={galleryOpen}
        data-templates-toggle
      >
        {galleryOpen ? 'Close all templates' : `All templates (${ENTRY_LAYOUTS.length})`}
      </button>
    )
  const gallery = galleryOpen && view && (
    <TemplateGallery
      itemId={itemId}
      view={view}
      book={book}
      fit={fit}
      cover={cover}
      target={target}
      pages={pages}
      page={targetPage}
      ids={targetIds}
      fields={pickFieldsOf(current)}
      paginateWith={paginateWith}
      onApply={(next, select, message) => {
        applyPick(next, select, message)
        setTemplatesFor(null)
      }}
    />
  )
  const mismatch = view && pages.length > 0 && (
    <LayoutMismatch
      itemId={itemId}
      view={view}
      book={book}
      fit={fit}
      cover={cover}
      target={target}
      pages={pages}
      page={targetPage}
      ids={targetIds}
      fields={pickFieldsOf(current)}
      fewer={groups.fewer}
      more={groups.more}
      value={pickValue}
      paginateWith={paginateWith}
      onApply={applyPick}
      onEmpty={(mode) => targetPage && edit((f) => ({ ...f, photo_sizes: withEmpty(f.photo_sizes, targetPage, mode) }))}
      rows={!galleryOpen}
    />
  )
  const sectionTexts = (view?.sections ?? []).map((s) => ({ id: s.section.id, text: s.text }))
  // Photos the book's other items use, so Add photos can tell the photo tray from photos already on another page.
  const usedElsewhere = new Set((draft.itemsQ.data ?? []).filter((i) => i.id !== itemId).flatMap((i) => (i.photo_ids ?? []).map((s) => s.photo_id)))

  // A custom page's date also moves it to that day (saved at once; Revert page edits puts the order back too).
  const setCustomDate = (value: string | null) => {
    edit((f) => ({ ...f, custom_date: value }))
    const items = draft.itemsQ.data
    if (!value || !items) return
    const plan = keyForDate(items, itemId, value)
    for (const m of plan.moves) void draft.writeOther([m.id], { sort_key: m.sort_key }).catch(() => {})
    void draft.writeOther([itemId], { sort_key: plan.key }).catch(() => {})
  }

  // Book-only text copies (042): each action saves at once and writes text_copy and hidden_text on this item only.
  const sectionView = (sectionId: string) => view?.sections.find((s) => s.section.id === sectionId)
  const stamp = () => new Date().toISOString()
  const openTextEdit = (sectionId: string) => {
    setTextEdit({ itemId, sectionId, wasExpanded: expanded })
    if (!expanded) onExpand(true)
  }
  const closeTextEdit = () => {
    if (textEdit && !textEdit.wasExpanded) onExpand(false)
    setTextEdit(null)
  }
  // Page breaks (044) and left-out pages (050) follow a section's new text.
  const reanchored = (f: Pick<BookItem, 'page_breaks' | 'left_out'>, sid: string, text: string) => ({
    page_breaks: reanchorBreaks(f.page_breaks, sid, text),
    left_out: reanchorLeftOut(f.left_out, sid, text),
  })
  const copyActions: CopyActions = {
    onEditText: openTextEdit,
    onRevert: (sid) =>
      void draft.commit((f) => ({ ...f, ...revertCopy(f, sid), ...reanchored(f, sid, sectionView(sid)?.journalText ?? '') })).catch(() => {}),
    onTakeJournal: (sid) =>
      void draft.commit((f) => ({ ...f, ...takeJournal(f, sid), ...reanchored(f, sid, sectionView(sid)?.journalText ?? '') })).catch(() => {}),
    onKeep: (sid) => {
      const v = sectionView(sid)
      if (v) void draft.commit((f) => ({ ...f, ...keepCopy(f, sid, v.journalText, user?.id ?? null, stamp()) })).catch(() => {})
    },
  }
  const editing = textEdit && textEdit.itemId === itemId ? sectionView(textEdit.sectionId) : undefined
  const saveText = async (html: string) => {
    if (!editing) return
    const sid = editing.section.id
    await draft.commit((f) => ({
      ...f,
      ...saveCopy(f, sid, html, editing.journalText, user?.id ?? null, stamp()),
      ...reanchored(f, sid, sectionRich(html).text),
    }))
    closeTextEdit()
  }

  if (editing) {
    return (
      <div className="space-y-4 min-w-0">
        {draft.saveError && <Banner>Could not save: {draft.saveError}</Banner>}
        <Section title="Text" name="text">
          <CopyEditor key={`${itemId}:${editing.section.id}`} view={editing} onSave={saveText} onCancel={closeTextEdit} />
        </Section>
      </div>
    )
  }

  return (
    <div className="space-y-4 min-w-0">
      {draft.theirs && (
        <Banner>
          {userName.get(saved.updated_by ?? '') ?? 'Someone'} changed this {isCustom ? 'page' : 'entry'}.
          <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={draft.loadTheirs}>
            Load their version
          </button>
          <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={draft.keepMine}>
            Keep mine
          </button>
        </Banner>
      )}
      {draft.saveError && (
        <Banner>
          Could not save: {draft.saveError}
          <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={draft.retry}>
            Try again
          </button>
        </Banner>
      )}
      {!saved.included && <Banner>This {isCustom ? 'page' : 'entry'} is skipped. Turn on "In book" to place it.</Banner>}
      {layoutState && layoutState.paused.length > 0 && (
        <PausedLayoutsBanner
          state={layoutState}
          list={current.page_layouts}
          pages={pages}
          cover={cover}
          onApply={(next) => edit((f) => ({ ...f, page_layouts: next }))}
        />
      )}
      {flags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {flags.map((f) => (
            <FlagChip key={f.kind} flag={f} />
          ))}
        </div>
      )}

      {!isChapter && (
        <PhotoSelector
          slots={slots}
          photoById={photoById}
          selectedId={selected}
          onSelect={onSelect}
          leftOut={leftOutIds}
          onMove={move}
          onRemove={(i) => {
            // The same 8 second Undo as Remove from this page's Out of the book.
            const before = slots
            const id = slots[i]?.photo_id
            setSlots(slots.filter((_, k) => k !== i))
            if (id) {
              onUndoable(
                undoFields(itemId, { photo_ids: before, hero_photo_id: heroIdFor(before) }, isBookPhotoId(id) ? 'Photo back in the photo tray.' : 'Photo taken out of the book.'),
              )
            }
          }}
          onPutBack={(id) => {
            setSlots(putBack(slots, id))
            onSelect(id)
          }}
        />
      )}

      {selected && (
        <CropPanel
          photo={photoById.get(selected) ?? null}
          pages={pages}
          photoId={selected}
          crop={cropOf(slots.find((s) => s.photo_id === selected))}
          onChange={(c) => draft.setCrop(selected, c)}
          book={book}
          isHero={printed[0]?.photo_id === selected}
        />
      )}

      {selected && selectedSlot && selPage && (
        <Suspense fallback={null}>
          <RotatePhoto
            slot={selectedSlot}
            hasFaces={!!book.face_crops && !!photoById.get(selected)?.face}
            locked={!!selPage.locked || (selPage.segPage === 0 ? !!(selPage.seg ? (current.page_layouts ?? []).some((pl) => pl.seg === selPage.seg && pl.page === 0) : current.layout_override) : (current.page_layouts ?? []).some((pl) => pl.seg === (selPage.seg ?? 0) && pl.page === selPage.segPage))}
            onChange={(next) => edit((f) => ({ ...f, photo_ids: f.photo_ids.map((s) => (s.photo_id === selected ? next(s) : s)) }))}
          />
        </Suspense>
      )}

      {selected && selectedSlot && (
        <EdgeBleed
          edge={edgeSafety(book.edge_safety)}
          page={selPage}
          photoId={selected}
          slot={selectedSlot}
          onChange={(next) => edit((f) => ({ ...f, photo_ids: f.photo_ids.map((s) => (s.photo_id === selected ? next(s) : s)) }))}
        />
      )}

      {selected && selPage?.layout === 'combined-days' && (
        <Section title="This photo" name="photo-caption">
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }} data-combined-photo-note>
            {selPage.combo?.style === 'p'
              ? "This photo is on a combined page: it prints under its day's date, with no caption."
              : "This photo is on a combined page: it prints with its day's date and no caption. Choose the page's photos in Days on this page."}
          </p>
        </Section>
      )}

      {selected && selectedSlot && selPage?.layout !== 'combined-days' && (
        <PhotoCaption
          slot={selectedSlot}
          photo={photoById.get(selected) ?? null}
          bookTimes={!!book.show_photo_times}
          page={selPage}
          measured={!!fit}
          onChange={(next) => edit((f) => ({ ...f, photo_ids: f.photo_ids.map((s) => (s.photo_id === selected ? next(s) : s)) }))}
        />
      )}

      {!isChapter && (
        <ReplacePhoto
          book={book}
          itemId={itemId}
          draft={draft}
          views={views}
          page={selPage}
          selectedId={selected}
          pagination={pagination}
          photoById={photoById}
          bookPhotos={bookPhotos}
          day={dayStr}
          paginateWith={paginateWith}
          onSelect={onSelect}
          onUndoable={onUndoable}
          onSwapMode={onSwapMode}
        />
      )}

      {!isChapter && selPage?.layout !== 'combined-days' && (
        <PageTools itemId={itemId} draft={draft} pages={pages} pagination={pagination} selectedId={selected} onOpenItem={onOpenItem} seg={selSeg} />
      )}

      {!isChapter && (
        <RemovePhoto
          itemId={itemId}
          draft={draft}
          pages={pages}
          selectedId={selected}
          seg={selSeg}
          partWords={view?.segments.find((s) => s.seg === selSeg)?.words ?? view?.words ?? 0}
          onSelect={onSelect}
          onDeleted={onDeleted}
          onUndoable={onUndoable}
          combined={selPage?.layout === 'combined-days'}
        />
      )}

      {view && !isChapter && (
        onCombined ? (
          <Section title="Layout" name="layout">
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }} data-combined-layout-note>
              {combinedGroup?.look === 'p'
                ? 'This day shares a combined page (Days on this page): its photos print there under its date, in rows that suit their shapes, and any that do not fit continue on the next page. Its own layout is kept for when the days are separated.'
                : "This day shares a combined page (Days on this page): its photos there follow the page's look, and its other photos print after it with automatic layouts. Its own layout is kept for when the days are separated."}
            </p>
          </Section>
        ) : laterPage ? (
          <PageLayoutPicker
            page={storedPage(laterPage, slots.map((s) => s.photo_id))}
            auto={autoPage}
            index={pageIndex}
            count={segPages.length}
            note={leftOutNote(segPages)}
            part={segmented ? selSeg : undefined}
            cover={cover}
            value={laterPick}
            onChange={(id) => edit((f) => ({ ...f, page_layouts: setPageLayout(f.page_layouts, selSeg, pageIndex, id, segPages.length) }))}
            fits={fitsShown}
            templates={<>{lockRow}{arrangeRow}{templatesButton}</>}
            gallery={gallery || undefined}
          >
            {mismatch}
          </PageLayoutPicker>
        ) : (
          <LayoutPicker
            title={
              (segmented
                ? `Layout: page 1 of ${segPages.length} in part ${selSeg + 1} of this entry`
                : pages.length > 1
                  ? `Layout: page 1 of ${pages.length} in this entry`
                  : 'Layout') + leftOutNote(segPages)
            }
            seg={selSeg}
            view={view}
            book={book}
            fit={fit}
            crops={crops}
            cover={cover}
            value={firstPick as never}
            onChange={(id) =>
              edit((f) =>
                selSeg === 0 ? { ...f, layout_override: id } : { ...f, page_layouts: setPageLayout(f.page_layouts, selSeg, 0, id, segPages.length) },
              )
            }
            fits={fitsShown}
            templates={<>{lockRow}{arrangeRow}{templatesButton}</>}
            gallery={gallery || undefined}
          >
            {mismatch}
          </LayoutPicker>
        )
      )}

      {!isChapter && (
        <PhotoSizes
          book={book}
          page={selPage}
          title={pages.length > 1 && selPage ? `Photo sizes: page ${pages.indexOf(selPage) + 1} of ${pages.length} in this entry` : 'Photo sizes'}
          pages={pages}
          list={current.photo_sizes ?? []}
          room={selPage && fit?.room ? fit.room({ ...selPage, sizes: null }) : null}
          onChange={(next) => edit((f) => ({ ...f, photo_sizes: next }))}
          handles={sizeHandles}
          onHandles={onSizeHandles}
        />
      )}

      <Suspense fallback={null}>
        <TextSizeSection
          book={book}
          itemId={itemId}
          draft={draft}
          pages={pages}
          selPage={selPage}
          pagination={pagination}
          views={views}
          onShowPage={onShowPage}
          onUndoable={onUndoable}
        />
      </Suspense>

      <PageColorSection
        itemId={itemId}
        draft={draft}
        pages={pages}
        allByItem={pagination?.allByItem ?? null}
        listOf={(id) => views.find((v) => v.item.id === id)?.item.page_colors ?? []}
        nameOf={(id) => itemName(views.find((v) => v.item.id === id))}
        cover={cover}
        onScreen={onScreen}
        onShowPage={onShowPage}
        onUndoable={onUndoable}
      />

      {!isChapter && (
        <Section name="page-caption" title={segmented ? `Page caption: part ${selSeg + 1} of this entry` : 'Page caption'}>
          <textarea
            value={segCaption(current, selSeg) ?? ''}
            onChange={(e) =>
              edit((f) =>
                selSeg === 0
                  ? { ...f, caption_override: e.target.value || null }
                  : { ...f, seg_captions: setSegCaption(f.seg_captions, selSeg, e.target.value || null) },
              )
            }
            rows={2}
            spellCheck
            lang="en-US"
            placeholder="A line for the photo"
            className="w-full px-3 py-2 rounded-lg border text-sm"
            style={{ backgroundColor: 'var(--input-bg)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
          />
          <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
            Shows on Full photo and Navy framed portrait pages, and as the quote on Arch photo pages.
          </p>
        </Section>
      )}

      {view && !isChapter && (
        <LeavePages
          itemId={itemId}
          draft={draft}
          view={view}
          pages={pages}
          cover={cover}
          onScreen={onScreen}
          custom={isCustom}
          onShowPage={onShowPage}
          onUndoable={onUndoable}
        />
      )}

      {view && !isChapter && (
        <CombineDays
          itemId={itemId}
          book={book}
          views={views}
          pagination={pagination}
          draft={draft}
          cover={cover}
          paginateWith={paginateWith}
          onUndoable={onUndoable}
          onOpenItem={onOpenItem}
          pick={combinePick}
          onPickDone={onCombinePickDone}
        />
      )}

      <Section title="In the book" name="in-book">
        <div className="flex gap-5">
          <label className="flex items-center gap-1.5 text-sm cursor-pointer">
            <input type="checkbox" checked={saved.included} onChange={(e) => draft.setFlag({ included: e.target.checked })} style={{ accentColor: 'var(--accent)' }} />
            In book
          </label>
          <label className="flex items-center gap-1.5 text-sm cursor-pointer">
            <input type="checkbox" checked={saved.done} onChange={(e) => draft.setFlag({ done: e.target.checked })} style={{ accentColor: 'var(--accent)' }} />
            Done
          </label>
        </div>
        <WhoGetsThisPage
          book={book}
          itemId={itemId}
          title={(isCustom && cleanText(current.custom_title)) || dayLabel(dayStr ?? '')}
          pageCount={pages.length}
          onManage={() => onOpenAudiences?.()}
          onUndoable={onUndoable}
        />
      </Section>

      <PagePosition key={itemId} itemId={itemId} views={views} pagination={pagination} draft={draft} onMoved={onMoved} />

      <Suspense fallback={null}>
        <AddPageHere bookId={bookId} itemId={itemId} items={draft.itemsQ.data ?? []} pageCount={pages.filter((p) => !p.leftOut).length} onAdded={onOpenItem} />
      </Suspense>

      {view && !isCustom && entry && (
        <HeadingEditor
          value={current}
          entryDate={entry.entry_date}
          onEdit={(fn) => edit(fn)}
          onCommit={(fn) => void draft.commit(fn).catch(() => {})}
        />
      )}

      {view && !isCustom && (
        <TextEditor
          sections={view.sections}
          hiddenText={current.hidden_text}
          onChange={(sectionId, text, change) => edit((f) => ({ ...f, hidden_text: rewriteHidden(f.hidden_text, sectionId, text, change) }))}
          copy={copyActions}
        />
      )}

      {view && !isChapter && (
        <PageBreaks
          view={view}
          breaks={current.page_breaks}
          hiddenText={current.hidden_text}
          onAdd={(sid, offset) =>
            edit((f) => {
              const next = addBreak(f, sectionTexts, sid, offset)
              return next ? { ...f, ...next, hero_photo_id: heroIdFor(next.photo_ids) } : f
            })
          }
          onRemove={(index) =>
            edit((f) => {
              const next = removeBreak(f, index)
              return { ...f, ...next, hero_photo_id: heroIdFor(next.photo_ids) }
            })
          }
        />
      )}

      {chapterPage && (
        <Suspense fallback={null}>
          <ChapterPageFields
            key={itemId}
            value={current}
            view={pages[0]?.chapterPage ?? null}
            hasPhoto={(pages[0]?.photos.length ?? 0) > 0}
            onChange={(fn) => edit((f) => ({ ...f, ...fn(f) }))}
          />
        </Suspense>
      )}
      {isChapter && !chapterPage && 'chapter_page' in saved && (
        <Suspense fallback={null}>
          <MakeChapterPage onMake={() => edit((f) => ({ ...f, chapter_page: withChapter(null, {}) }))} />
        </Suspense>
      )}

      {isCustom && !chapterPage && (
        <CustomFields
          chapter={isChapter}
          value={current}
          onTitle={(v) => edit((f) => ({ ...f, custom_title: v }))}
          onShowDate={(v) => edit((f) => ({ ...f, custom_show_date: v }))}
          onDate={setCustomDate}
          onAuthor={(v) => edit((f) => ({ ...f, custom_author: v }))}
          onBody={(v) => edit((f) => ({ ...f, custom_body: v }))}
        />
      )}

      <AddPhotos
        bookId={bookId}
        custom={isCustom}
        entryDate={dayStr}
        entryPhotos={(entry?.photos ?? []).map((p) => ({ ...p, entry_date: entry!.entry_date }))}
        bookPhotos={bookPhotos}
        slots={slots}
        usedElsewhere={usedElsewhere}
        onAdd={addPhoto}
        onAddMany={(photos) => {
          const fresh = photos.filter((p) => !used.has(p.id))
          if (fresh.length === 0) return
          setSlots([...slots, ...fresh.map((p) => placedNear(p.id))])
          onSelect(fresh[0].id)
        }}
      />
      {isCustom && (
        <Section title={isChapter ? 'Delete this chapter' : 'Delete this page'} name="delete">
          <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>
            Removes it from this book only. Its photos stay in the book's photo tray.
          </p>
          {confirmDelete ? (
            <div className="flex gap-2">
              <button
                onClick={() => deleteCustom.mutate(itemId, { onSuccess: onDeleted })}
                disabled={deleteCustom.isPending}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: '#E0504A' }}
              >
                {deleteCustom.isPending ? 'Deleting...' : 'Delete for good'}
              </button>
              <button onClick={() => setConfirmDelete(false)} className={smallButton} style={{ borderColor: 'var(--border-card)' }}>
                Cancel
              </button>
            </div>
          ) : (
            <button onClick={() => setConfirmDelete(true)} className={smallButton} style={{ borderColor: 'var(--border-card)', color: '#E0504A' }}>
              Delete
            </button>
          )}
          {deleteCustom.isError && <p className="text-[11px] mt-1" style={{ color: '#B23A35' }}>{(deleteCustom.error as Error).message}</p>}
        </Section>
      )}
    </div>
  )
}
