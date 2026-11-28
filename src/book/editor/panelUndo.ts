import type { BookItem } from '../../types'
import type { ItemDraft } from './useItemDraft'

/** What an Undo is handed when it runs: the preview's draft and panel as they are then. */
export interface PanelUndoContext {
  draft: ItemDraft
  /** The item open in the panel now, if any. */
  editingId: string | null
  /** Opens an item in the panel (and turns to its page). */
  open: (itemId: string) => void
}

/**
 * An 8 second Undo the preview shows outside the panel, so closing the
 * panel or moving to another item keeps it (Remove from this page, the x on
 * a photo, a layout that does not match the photo count).
 */
export interface PanelUndo {
  message: string
  run: (ctx: PanelUndoContext) => void | Promise<void>
}

/**
 * An Undo that puts an item's fields back as they were: through the draft
 * when the item is open in the panel (so the panel shows it at once), else
 * straight to book_items (last save wins, as for any save).
 */
export function undoFields(itemId: string, before: Partial<BookItem>, message: string): PanelUndo {
  return {
    message,
    run: ({ draft, editingId }) => {
      if (editingId === itemId && draft.current) draft.edit((f) => ({ ...f, ...before }))
      else draft.updateItems.mutate({ ids: [itemId], patch: before })
    },
  }
}
