import { useCallback, useState } from 'react'
import { heroIdFor } from '../model'
import { itemAllPages } from '../leaveOut'
import type { BookPage, Pagination } from '../paginate'
import {
  addToItem,
  isPhotoPage,
  leftOutGroups,
  makeFullPage,
  materialize,
  mergeWithNext,
  movePhoto,
  normalize,
  onSlots,
  pageOf,
  splitAt,
} from '../photoPages'
import { UndoToast } from '../UndoToast'
import { segOf, sortBySeg } from '../breaks'
import { Section, smallButton } from './parts'
import type { ItemDraft } from './useItemDraft'
import type { BookItem, BookPhotoSlot } from '../../types'

/** The item another page belongs to, when photos can move onto it (an entry or a custom page, not a chapter or a shared page). */
function itemOnPage(page: BookPage | undefined, items: BookItem[]): BookItem | null {
  if (!page || (page.kind !== 'entry' && page.kind !== 'continued') || page.itemIds.length !== 1) return null
  const item = items.find((i) => i.id === page.itemIds[0])
  return item && !(item.kind === 'custom' && item.custom_style === 'chapter') ? item : null
}

/**
 * "This page" in the edit panel: the page the selected photo is on. Split
 * page here, Merge with next page, Move photo to the previous or next page,
 * and Make full page (with Undo). Changes inside the item go through the
 * draft like any edit. A move or merge onto another item saves both items
 * first; a photo page left empty is deleted only after that. Those writes go
 * through the draft (writeOther, deleteItem), so Revert page edits puts both
 * items back and makes a deleted photo page again.
 */
export function PageTools({
  itemId,
  draft,
  pages,
  pagination,
  selectedId,
  onOpenItem,
  seg = 0,
}: {
  itemId: string
  draft: ItemDraft
  /** This item's pages, in order, printed and left out (050). */
  pages: BookPage[]
  pagination: Pagination | null
  selectedId: string | null
  /** Opens another item in the panel (after this one was emptied and deleted). */
  onOpenItem: (itemId: string) => void
  /** The selected photo's segment (044): every change stays inside it, except moves past its edges. */
  seg?: number
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [undo, setUndo] = useState<{ itemId: string; photo_ids: BookPhotoSlot[] } | null>(null)
  const clearUndo = useCallback(() => setUndo(null), [])

  const saved = draft.saved
  const current = draft.current
  const items = draft.itemsQ.data ?? []
  if (!saved || !current || !selectedId || pages.length === 0) return null
  const slots = current.photo_ids
  // Page breaks (044): work on this segment's photos and pages only.
  const segs = [...new Set(pages.map((p) => p.seg ?? 0))].sort((a, b) => a - b)
  const segPages = pages.filter((p) => (p.seg ?? 0) === seg)
  if (segPages.length === 0) return null
  const mine = slots.filter((s) => segOf(s) === seg)
  const others = slots.filter((s) => segOf(s) !== seg)
  const tag = (list: BookPhotoSlot[], s: number) => list.map((x) => (s ? { ...x, seg: s } : (({ seg: _s, ...rest }) => rest)(x)))
  /** Puts this segment's new slots back among the others. */
  const put = (next: BookPhotoSlot[]) => sortBySeg([...others, ...tag(next, seg)])
  const placed = materialize(mine, segPages)
  const sel = placed.find((s) => s.photo_id === selectedId)
  if (!sel) return null
  const g = pageOf(sel)
  // Pages left out of the book (050) are passed over: moves, merges and the page's neighbours are among the pages that print.
  const skip = leftOutGroups(placed, segPages)
  const printedPages = pages.filter((p) => !p.leftOut)
  const printedSeg = segPages.filter((p) => !p.leftOut)
  if (printedSeg.length === 0 || printedPages.length === 0) return null
  const onPage = printedSeg.find((p) => p.photoIds.includes(selectedId)) ?? null
  const first = printedPages[0]
  const last = printedPages[printedPages.length - 1]
  const segLast = printedSeg[printedSeg.length - 1]
  const onLastPage = !!onPage && onPage.number === segLast.number
  const firstSeg = seg === segs[0]
  const lastSeg = seg === segs[segs.length - 1]
  const prevSeg = firstSeg ? null : segs[segs.indexOf(seg) - 1]
  const nextSeg = lastSeg ? null : segs[segs.indexOf(seg) + 1]
  const prevItem = firstSeg ? itemOnPage(pagination?.pages[first.number - 2], items) : null
  const nextItem = lastSeg ? itemOnPage(pagination?.pages[last.number], items) : null

  const setSlots = (next: BookPhotoSlot[]) => draft.edit((f) => ({ ...f, photo_ids: next, hero_photo_id: heroIdFor(next) }))

  /** Into the neighbouring segment of this item: the end of the one before, or the start of the one after. */
  const toSeg = (target: number, where: 'end' | 'start'): BookPhotoSlot[] => {
    const theirs = slots.filter((s) => segOf(s) === target)
    const byHand = theirs.some((s) => s.page != null) || sel.page != null
    const theirPages = pages.filter((p) => (p.seg ?? 0) === target)
    const theirPlaced = byHand ? materialize(theirs, theirPages) : theirs
    const theirOn = onSlots(theirPlaced)
    const top = theirOn.length ? Math.max(...theirOn.map((s) => s.page ?? 0)) : 0
    const { full: _f, page: _p, ...bare } = sel
    const moved: BookPhotoSlot = byHand ? { ...bare, page: where === 'end' ? top : 0 } : bare
    const nextTheirs = where === 'end' ? [...theirPlaced, moved] : [moved, ...theirPlaced]
    const rest = normalize(placed.filter((s) => s.photo_id !== selectedId))
    return sortBySeg([
      ...slots.filter((s) => segOf(s) !== seg && segOf(s) !== target),
      ...tag(rest, seg),
      ...tag(byHand ? normalize(nextTheirs) : nextTheirs, target),
    ])
  }

  const within0 = {
    split: splitAt(placed, selectedId),
    merge: mergeWithNext(placed, g, skip),
    prev: movePhoto(placed, selectedId, -1, false, skip),
    next: movePhoto(placed, selectedId, 1, !onLastPage, skip),
    full: sel.full && onPage?.photos.length === 1 ? null : makeFullPage(placed, selectedId),
  }
  const within = {
    split: within0.split && put(within0.split),
    merge: within0.merge && put(within0.merge),
    prev: within0.prev ? put(within0.prev) : prevSeg !== null && onPage?.number === printedSeg[0].number ? toSeg(prevSeg, 'end') : null,
    next: within0.next ? put(within0.next) : nextSeg !== null && onLastPage ? toSeg(nextSeg, 'start') : null,
    full: within0.full && put(within0.full),
  }
  // Onto the neighbouring item: only when the photo is not there already.
  // Not onto an item with page breaks (044): its parts decide where photos go.
  const has = (item: BookItem | null) => !!item?.photo_ids.some((s) => s.photo_id === selectedId) || (item?.page_breaks?.length ?? 0) > 0
  const crossPrev = !within.prev && prevItem && !has(prevItem) ? prevItem : null
  const crossNext = !within.next && onLastPage && nextItem && !has(nextItem) ? nextItem : null
  // The photo leaves this item's segments behind.
  const { seg: _seg, ...selBare } = sel
  const crossMerge = !within.merge && onLastPage && nextItem && isPhotoPage(nextItem) ? nextItem : null

  /**
   * Saves another item's new photos and this item's, in that order, then
   * deletes whichever photo page was left empty. When this item is the one
   * deleted, the panel moves to the other item and the page's baseline goes
   * with it (carryTo), so Revert there still covers both.
   */
  const crossSave = async (other: BookItem, otherSlots: BookPhotoSlot[], mine: BookPhotoSlot[]) => {
    setBusy(true)
    setError(null)
    try {
      // Empty: no photo left on a page (photos kept off it go back to the photo tray with the page).
      const emptyMine = onSlots(mine).length === 0 && isPhotoPage(saved)
      const emptyOther = onSlots(otherSlots).length === 0 && isPhotoPage(other)
      if (!emptyOther) await draft.writeOther([other.id], { photo_ids: otherSlots, hero_photo_id: heroIdFor(otherSlots) })
      if (!emptyMine) await draft.commit((f) => ({ ...f, photo_ids: mine, hero_photo_id: heroIdFor(mine) }))
      if (emptyOther) await draft.deleteItem(other.id)
      if (emptyMine) {
        await draft.deleteItem(itemId)
        draft.carryTo(other.id)
        onOpenItem(other.id)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const without = (id: string) => put(normalize(placed.filter((s) => s.photo_id !== id)))

  const actions: { label: string; hint: string; run: (() => void) | null }[] = [
    {
      label: 'Split page here',
      hint: 'This photo and the ones after it start a new page.',
      run: within.split ? () => setSlots(within.split!) : null,
    },
    {
      label: 'Merge with next page',
      hint: crossMerge ? 'The next photo page joins this one (it is then deleted).' : 'The next photo page of this entry joins this one.',
      run: within.merge
        ? () => setSlots(within.merge!)
        : crossMerge
          ? () => {
              const take = crossMerge.photo_ids.filter((s) => !placed.some((p) => p.photo_id === s.photo_id))
              void crossSave(crossMerge, [], put(normalize([...placed, ...take.map((s) => ({ ...s, page: g, full: undefined, seg: undefined }))])))
            }
          : null,
    },
    {
      label: 'Move to previous page',
      hint: 'To the end of the page before.',
      run: within.prev
        ? () => setSlots(within.prev!)
        : crossPrev
          ? () => void crossSave(crossPrev, addToItem(crossPrev.photo_ids, itemAllPages(pagination, crossPrev.id), selBare, 'end'), without(selectedId))
          : null,
    },
    {
      label: 'Move to next page',
      hint: 'To the start of the page after.',
      run: within.next
        ? () => setSlots(within.next!)
        : crossNext
          ? () => void crossSave(crossNext, addToItem(crossNext.photo_ids, itemAllPages(pagination, crossNext.id), selBare, 'start'), without(selectedId))
          : null,
    },
    {
      label: 'Make full page',
      hint: 'On a page of its own just after this one, crop kept.',
      run: within.full
        ? () => {
            setUndo({ itemId, photo_ids: slots })
            setSlots(within.full!)
          }
        : null,
    },
  ]

  return (
    <Section title="This page" name="page-tools">
      <p className="text-[11px] mb-2" style={{ color: 'var(--text-secondary)' }}>
        {onPage
          ? `The selected photo is on page ${onPage.number} (${onPage.photos.length} photo${onPage.photos.length === 1 ? '' : 's'})${segs.length > 1 ? `, in part ${seg + 1} of this entry` : ''}.`
          : 'The selected photo is not placed (this entry is skipped).'}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {actions.map((a) => (
          <button
            key={a.label}
            onClick={() => a.run?.()}
            disabled={!a.run || busy || !onPage}
            title={a.hint}
            className={smallButton}
            style={{ borderColor: 'var(--border-card)', minHeight: 36 }}
          >
            {a.label}
          </button>
        ))}
      </div>
      <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>
        Photo pages come after the entry's text. A photo page left empty is deleted after the change is saved.
      </p>
      {error && <p className="text-[11px] mt-1" style={{ color: '#B23A35' }}>Could not save: {error}</p>}
      {undo && (
        <UndoToast
          message="Photo moved to a full page."
          onUndo={() =>
            undo.itemId === itemId
              ? setSlots(undo.photo_ids)
              : draft.updateItems.mutate({ ids: [undo.itemId], patch: { photo_ids: undo.photo_ids, hero_photo_id: heroIdFor(undo.photo_ids) } })
          }
          onDone={clearUndo}
        />
      )}
    </Section>
  )
}
