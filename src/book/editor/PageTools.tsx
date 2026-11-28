import { useCallback, useState } from 'react'
import { useDeleteCustomItem } from '../../hooks/useBooks'
import { heroIdFor } from '../model'
import { itemPages } from '../editing'
import type { BookPage, Pagination } from '../paginate'
import {
  addToItem,
  isPhotoPage,
  makeFullPage,
  materialize,
  mergeWithNext,
  movePhoto,
  normalize,
  pageOf,
  splitAt,
} from '../photoPages'
import { UndoToast } from '../UndoToast'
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
 * first; a photo page left empty is deleted only after that.
 */
export function PageTools({
  itemId,
  draft,
  pages,
  pagination,
  selectedId,
  onOpenItem,
}: {
  itemId: string
  draft: ItemDraft
  /** This item's pages, in order. */
  pages: BookPage[]
  pagination: Pagination | null
  selectedId: string | null
  /** Opens another item in the panel (after this one was emptied and deleted). */
  onOpenItem: (itemId: string) => void
}) {
  const bookId = draft.saved?.book_id ?? ''
  const deleteCustom = useDeleteCustomItem(bookId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [undo, setUndo] = useState<{ itemId: string; photo_ids: BookPhotoSlot[] } | null>(null)
  const clearUndo = useCallback(() => setUndo(null), [])

  const saved = draft.saved
  const current = draft.current
  const items = draft.itemsQ.data ?? []
  if (!saved || !current || !selectedId || pages.length === 0) return null
  const slots = current.photo_ids
  const placed = materialize(slots, pages)
  const sel = placed.find((s) => s.photo_id === selectedId)
  if (!sel) return null
  const g = pageOf(sel)
  const onPage = pages.find((p) => p.photoIds.includes(selectedId)) ?? null
  const last = pages[pages.length - 1]
  const onLastPage = !!onPage && onPage.number === last.number
  const prevItem = itemOnPage(pagination?.pages[pages[0].number - 2], items)
  const nextItem = itemOnPage(pagination?.pages[last.number], items)

  const setSlots = (next: BookPhotoSlot[]) => draft.edit((f) => ({ ...f, photo_ids: next, hero_photo_id: heroIdFor(next) }))

  const within = {
    split: splitAt(placed, selectedId),
    merge: mergeWithNext(placed, g),
    prev: movePhoto(placed, selectedId, -1, false),
    next: movePhoto(placed, selectedId, 1, !onLastPage),
    full: sel.full && onPage?.photos.length === 1 ? null : makeFullPage(placed, selectedId),
  }
  // Onto the neighbouring item: only when the photo is not there already.
  const has = (item: BookItem | null) => !!item?.photo_ids.some((s) => s.photo_id === selectedId)
  const crossPrev = !within.prev && prevItem && !has(prevItem) ? prevItem : null
  const crossNext = !within.next && onLastPage && nextItem && !has(nextItem) ? nextItem : null
  const crossMerge = !within.merge && onLastPage && nextItem && isPhotoPage(nextItem) ? nextItem : null

  /**
   * Saves another item's new photos and this item's, in that order, then
   * deletes whichever photo page was left empty. When this item is the one
   * deleted, the panel moves to the other item.
   */
  const crossSave = async (other: BookItem, otherSlots: BookPhotoSlot[], mine: BookPhotoSlot[]) => {
    setBusy(true)
    setError(null)
    try {
      const emptyMine = mine.length === 0 && isPhotoPage(saved)
      const emptyOther = otherSlots.length === 0 && isPhotoPage(other)
      if (!emptyOther) await draft.updateItems.mutateAsync({ ids: [other.id], patch: { photo_ids: otherSlots, hero_photo_id: heroIdFor(otherSlots) } })
      if (!emptyMine) await draft.commit((f) => ({ ...f, photo_ids: mine, hero_photo_id: heroIdFor(mine) }))
      if (emptyOther) await deleteCustom.mutateAsync(other.id)
      if (emptyMine) {
        await deleteCustom.mutateAsync(itemId)
        onOpenItem(other.id)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const without = (id: string) => normalize(placed.filter((s) => s.photo_id !== id))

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
              void crossSave(crossMerge, [], normalize([...placed, ...take.map((s) => ({ ...s, page: g, full: undefined }))]))
            }
          : null,
    },
    {
      label: 'Move to previous page',
      hint: 'To the end of the page before.',
      run: within.prev
        ? () => setSlots(within.prev!)
        : crossPrev
          ? () => void crossSave(crossPrev, addToItem(crossPrev.photo_ids, itemPages(pagination, crossPrev.id), sel, 'end'), without(selectedId))
          : null,
    },
    {
      label: 'Move to next page',
      hint: 'To the start of the page after.',
      run: within.next
        ? () => setSlots(within.next!)
        : crossNext
          ? () => void crossSave(crossNext, addToItem(crossNext.photo_ids, itemPages(pagination, crossNext.id), sel, 'start'), without(selectedId))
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
    <Section title="This page">
      <p className="text-[11px] mb-2" style={{ color: 'var(--text-secondary)' }}>
        {onPage ? `The selected photo is on page ${onPage.number} (${onPage.photos.length} photo${onPage.photos.length === 1 ? '' : 's'}).` : 'The selected photo is not placed (this entry is skipped).'}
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
