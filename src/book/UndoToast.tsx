import { useEffect } from 'react'

/** How long an Undo stays on screen. */
export const UNDO_MS = 8000

/**
 * A short "done, Undo" bar at the bottom of the screen. It closes itself
 * after UNDO_MS; `onUndo` puts the earlier state back (a normal save, so last
 * save wins as for any edit).
 */
export function UndoToast({
  message,
  onUndo,
  onDone,
  raised = false,
}: {
  message: string
  onUndo: () => void
  onDone: () => void
  /** Sits higher, above a bar fixed at the bottom of the screen. */
  raised?: boolean
}) {
  useEffect(() => {
    const t = setTimeout(onDone, UNDO_MS)
    return () => clearTimeout(t)
  }, [message, onDone])
  return (
    <div
      className="fixed left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg text-sm"
      style={{ bottom: raised ? 'calc(7.5rem + env(safe-area-inset-bottom))' : 'max(1.5rem, env(safe-area-inset-bottom))', backgroundColor: 'var(--text-primary)', color: 'var(--bg-card)' }}
      role="status"
    >
      <span>{message}</span>
      <button
        onClick={() => {
          onUndo()
          onDone()
        }}
        className="font-semibold cursor-pointer px-2 py-1"
        style={{ color: 'var(--accent)' }}
      >
        Undo
      </button>
    </div>
  )
}
