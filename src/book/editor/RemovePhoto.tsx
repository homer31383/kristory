import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useUser } from '../../hooks/useUser'
import { heroIdFor, isBookPhotoId } from '../model'
import type { BookPage } from '../paginate'
import { isPhotoPage } from '../photoPages'
import { nextSelection, removeFromPage, type RemoveDest, type RemoveResult } from '../removePhoto'
import { writeSteps } from '../itemWrites'
import { Section } from './parts'
import type { ItemDraft } from './useItemDraft'
import type { BookItem } from '../../types'

/** What an Undo is handed when it runs: the preview's draft and panel as they are then. */
export interface PanelUndoContext {
  draft: ItemDraft
  /** The item open in the panel now, if any. */
  editingId: string | null
  /** Opens an item in the panel (and turns to its page). */
  open: (itemId: string) => void
}

/** An 8 second Undo the preview shows outside the panel, so closing the panel or moving to another item keeps it. */
export interface PanelUndo {
  message: string
  run: (ctx: PanelUndoContext) => void | Promise<void>
}

const CHOICES: { dest: RemoveDest; label: string }[] = [
  { dest: 'off', label: 'Keep with this entry' },
  { dest: 'next', label: 'Next page' },
  { dest: 'out', label: 'Out of the book' },
]

/**
 * "Remove from this page" for the selected photo (src/book/removePhoto.ts):
 * keep it with this entry off the page (Put back under Photos), move it to
 * the next page, or take it out of the book (a book photo back to the photo
 * tray, a journal photo back with its day's photos). Each choice applies at
 * once with an 8 second Undo; Revert page edits covers it too. A photo page
 * whose last photo goes is deleted (Undo makes it again). Only book_items is
 * written; nothing is deleted from the journal.
 */
export function RemovePhoto({
  itemId,
  draft,
  pages,
  selectedId,
  seg,
  partWords,
  onSelect,
  onDeleted,
  onUndoable,
}: {
  itemId: string
  draft: ItemDraft
  /** This item's pages, in order. */
  pages: BookPage[]
  selectedId: string | null
  /** The selected photo's part (044). */
  seg: number
  /** The words in that part. */
  partWords: number
  onSelect: (photoId: string) => void
  /** This item was deleted (a photo page whose last photo went out). */
  onDeleted: () => void
  onUndoable: (undo: PanelUndo) => void
}) {
  const queryClient = useQueryClient()
  const { user } = useUser()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saved = draft.saved
  const current = draft.current
  if (!saved || !current || !selectedId) return null
  const slots = current.photo_ids
  const page = pages.find((p) => p.photoIds.includes(selectedId)) ?? null
  const photoPage = isPhotoPage({ ...saved, ...current })
  const book = isBookPhotoId(selectedId)
  const results = new Map<RemoveDest, RemoveResult>(
    CHOICES.map((c) => [c.dest, removeFromPage(slots, pages, selectedId, c.dest, { seg, photoPage, partWords })]),
  )
  const out = results.get('out')
  const emptied = !!out?.ok && out.emptied
  const position = page ? page.photoIds.indexOf(selectedId) + 1 : 0
  const segs = new Set(pages.map((p) => p.seg ?? 0)).size

  const hint: Record<RemoveDest, string> = {
    off: 'It stays with this entry but does not print. Photos lists it under Not on a page, with Put back.',
    next: "To the start of this entry's next page, or a new photo page after this one.",
    out: `${book ? "Back to the book's photo tray" : "Back with this day's photos in the journal"}; Add photos lists it again. The book never deletes a photo.${emptied ? " It is this page's only photo, so the page is deleted too." : ''}`,
  }

  const undoSlots = (before: BookItem['photo_ids'], message: string): PanelUndo => ({
    message,
    run: ({ draft: d, editingId }) => {
      const patch = { photo_ids: before, hero_photo_id: heroIdFor(before) }
      if (editingId === itemId && d.current) d.edit((f) => ({ ...f, ...patch }))
      else d.updateItems.mutate({ ids: [itemId], patch })
    },
  })

  const apply = async (dest: RemoveDest) => {
    const r = results.get(dest)
    if (!r?.ok || busy) return
    setError(null)
    const before = slots
    if (r.emptied) {
      // The page goes with its last photo: deleted after its row as it is now is kept for Undo.
      const row: BookItem = { ...saved, ...current }
      setBusy(true)
      try {
        await draft.deleteItem(itemId)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        setBusy(false)
        return
      }
      setBusy(false)
      onDeleted()
      onUndoable({
        message: 'Photo back in the photo tray; its page was deleted.',
        run: async ({ open }) => {
          const { error: err } = await writeSteps(supabase, [{ kind: 'create', id: row.id, row }], user?.id ?? null, new Date().toISOString())
          await queryClient.invalidateQueries({ queryKey: ['book-items', row.book_id] })
          if (!err) open(row.id)
        },
      })
      return
    }
    draft.edit((f) => ({ ...f, photo_ids: r.slots, hero_photo_id: heroIdFor(r.slots) }))
    if (dest !== 'next') {
      const next = nextSelection(r.slots, pages, selectedId)
      if (next) onSelect(next)
    }
    onUndoable(
      undoSlots(
        before,
        dest === 'off'
          ? 'Photo kept with this entry, off the page.'
          : dest === 'next'
            ? 'Photo moved to the next page.'
            : book
              ? 'Photo back in the photo tray.'
              : 'Photo taken out of the book.',
      ),
    )
  }

  return (
    <Section title="Remove from this page" name="remove">
      <p className="text-[11px] mb-2" style={{ color: 'var(--text-secondary)' }}>
        {page
          ? `Takes photo ${position} off page ${page.number}${segs > 1 ? `, in part ${seg + 1} of this entry` : ''}. Where should it go?`
          : 'The selected photo is not on a page (this entry is skipped).'}
      </p>
      <div className="grid gap-2" data-remove-choices>
        {CHOICES.map((c) => {
          const r = results.get(c.dest)!
          return (
            <button
              key={c.dest}
              onClick={() => void apply(c.dest)}
              disabled={!r.ok || busy || !page}
              data-remove={c.dest}
              className="text-left px-3 py-2 rounded-lg border cursor-pointer disabled:opacity-50 disabled:cursor-default"
              style={{ borderColor: 'var(--border-card)', backgroundColor: 'var(--input-bg)', minHeight: 44 }}
            >
              <span className="block text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                {c.label}
              </span>
              <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {r.ok ? hint[c.dest] : r.reason}
              </span>
            </button>
          )
        })}
      </div>
      <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>
        Undo for 8 seconds. Nothing is deleted from the journal.
      </p>
      {error && <p className="text-[11px] mt-1" style={{ color: '#B23A35' }}>Could not save: {error}</p>}
    </Section>
  )
}
