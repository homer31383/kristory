import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useUser } from '../../hooks/useUser'
import { fetchItemsByIds, writeSteps } from '../itemWrites'
import { afterRevert, afterUndo, applySteps, canonJson, planRevert, undoSteps, type RevertPlan, type RevertStep, type Session, type Step } from './baseline'
import type { ItemDraft } from './useItemDraft'
import type { BookItem } from '../../types'

/** The confirmation Revert page edits shows before it writes. */
export interface RevertAsk {
  itemId: string
  plan: RevertPlan
  /** Asked again: someone saved this page while the question was open. */
  again: boolean
}

/** What Undo of a revert puts back: the first `done` steps (all of them unless a write failed). */
export interface RevertUndo {
  itemId: string
  steps: RevertStep[]
  done: number
  /** The session before the revert, so another person's changes are still told apart after Undo. */
  pre: Session
}

const message = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e))
const conflictKey = (plan: RevertPlan) => canonJson(plan.conflicts.map((c) => [c.id, c.field, c.now]))

/**
 * Accept and Revert page edits for the page open in the preview panel.
 * Accept saves anything pending, makes the page as it is now the new
 * baseline and ticks Done (it never clears it). Revert saves anything
 * pending, reads every item this page changed fresh from book_items (a read
 * only), asks (listing what goes back and what someone else changed since
 * the baseline), then writes the baseline back to book_items only, one item
 * at a time, and offers Undo for 8 seconds. Nothing here writes a journal
 * table.
 */
export function usePageEdits(bookId: string, draft: ItemDraft) {
  const queryClient = useQueryClient()
  const { user } = useUser()
  const userId = user?.id ?? null
  const [ask, setAsk] = useState<RevertAsk | null>(null)
  const [busy, setBusy] = useState<'reading' | 'reverting' | 'accepting' | 'undoing' | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [undo, setUndo] = useState<RevertUndo | null>(null)
  const itemId = draft.baseline.session?.itemId ?? null
  const key = ['book-items', bookId]
  const clearUndo = useCallback(() => setUndo(null), [])

  /** Saves what is pending, then reads every tracked item as saved now. */
  const read = async () => {
    await draft.baseline.flush()
    const s = draft.baseline.current()
    if (!s?.tracked) return null
    const fresh = await fetchItemsByIds(supabase, Object.keys(s.tracked))
    return { s, plan: planRevert(s, fresh) }
  }
  const putInCache = async (steps: Step[], now: string) => {
    await queryClient.cancelQueries({ queryKey: key })
    queryClient.setQueryData<BookItem[]>(key, (old) => (old ? applySteps(old, steps, userId, now) : old))
  }
  const nothing = 'Nothing to revert: this page is as it was when you opened it.'

  const start = async () => {
    setNote(null)
    setBusy('reading')
    try {
      const r = await read()
      if (!r || r.plan.steps.length === 0) {
        setNote(nothing)
        void queryClient.invalidateQueries({ queryKey: key })
        return
      }
      setAsk({ itemId: r.s.itemId, plan: r.plan, again: false })
    } catch (e) {
      setNote(`Could not read this page: ${message(e)}`)
    } finally {
      setBusy(null)
    }
  }

  const confirm = async () => {
    const asked = ask && ask.itemId === itemId ? ask : null
    if (!asked) return
    setNote(null)
    setBusy('reverting')
    try {
      const r = await read()
      if (!r || r.plan.steps.length === 0) {
        setAsk(null)
        setNote(nothing)
        return
      }
      // Someone saved this page while the question was open: ask again with what would now be lost.
      if (conflictKey(r.plan) !== conflictKey(asked.plan)) {
        setAsk({ itemId: r.s.itemId, plan: r.plan, again: true })
        return
      }
      const now = new Date().toISOString()
      const steps = r.plan.steps.map((x) => x.do)
      const { done, error } = await writeSteps(supabase, steps, userId, now)
      const written = steps.slice(0, done)
      await putInCache(written, now)
      // Still on the same page: its baseline stays, and the draft goes so it shows as saved.
      if (draft.baseline.current()?.itemId === r.s.itemId) draft.baseline.replace(afterRevert(r.s, written), true)
      setAsk(null)
      if (done > 0) setUndo({ itemId: r.s.itemId, steps: r.plan.steps, done, pre: r.s })
      if (error) setNote(`Could not revert everything: ${message(error)}.${done > 0 ? ' Undo puts back what was changed.' : ''}`)
    } catch (e) {
      setNote(`Could not revert: ${message(e)}`)
    } finally {
      setBusy(null)
      void queryClient.invalidateQueries({ queryKey: key })
    }
  }

  const undoRevert = async (u: RevertUndo) => {
    setNote(null)
    setBusy('undoing')
    try {
      await draft.baseline.flush()
      const steps = undoSteps(u.steps, u.done)
      const now = new Date().toISOString()
      const { done, error } = await writeSteps(supabase, steps, userId, now)
      const written = steps.slice(0, done)
      await putInCache(written, now)
      const s = draft.baseline.current()
      if (s && s.itemId === u.itemId) draft.baseline.replace(afterUndo(s, u.pre, written), true)
      else draft.dropDraft(written.map((w) => w.id))
      if (error) setNote(`Could not undo everything: ${message(error)}`)
    } catch (e) {
      setNote(`Could not undo: ${message(e)}`)
    } finally {
      setBusy(null)
      void queryClient.invalidateQueries({ queryKey: key })
    }
  }

  const accept = async () => {
    setNote(null)
    setBusy('accepting')
    try {
      await draft.baseline.flush()
      if (draft.baseline.current()) draft.baseline.reset()
      if (draft.saved && !draft.saved.done) draft.setFlag({ done: true })
      setAsk(null)
      setUndo(null)
    } finally {
      setBusy(null)
    }
  }

  return {
    edited: draft.baseline.edited,
    busy,
    /** The open question, for this page only. */
    ask: ask && ask.itemId === itemId ? ask : null,
    note,
    undo,
    start: () => void start(),
    confirm: () => void confirm(),
    cancel: () => setAsk(null),
    accept: () => void accept(),
    undoRevert: (u: RevertUndo) => void undoRevert(u),
    clearUndo,
    clearNote: () => setNote(null),
  }
}

export type PageEdits = ReturnType<typeof usePageEdits>
