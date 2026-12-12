import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useBookItems, useDeleteCustomItem, useMoveBookItems, useUpdateBookItems } from '../../hooks/useBooks'
import { cropsOf, withCrop, withoutCrops } from '../editing'
import type { CropValue } from '../crop'
import type { BookItemPatch } from '../itemWrites'
import type { KeyMove } from '../reorder'
import { canonJson, editedIds, freeze, markDeleted, openSession, recordMine, snapshotOf, track, type Session, type Snapshot } from './baseline'
import type { BookItem } from '../../types'

/**
 * What the editor changes; include and done save at once, outside the
 * draft, and so does sort_key when a custom page's date moves it.
 */
export type Fields = Pick<
  BookItem,
  | 'photo_ids'
  | 'hero_photo_id'
  | 'hidden_text'
  | 'text_copy'
  | 'page_layouts'
  | 'page_breaks'
  | 'seg_captions'
  | 'photo_sizes'
  | 'page_colors'
  | 'left_out'
  | 'heading_title'
  | 'heading_date'
  | 'heading_hide_date'
  | 'heading_source_hash'
  | 'layout_override'
  | 'caption_override'
  | 'custom_date'
  | 'custom_title'
  | 'custom_show_date'
  | 'custom_author'
  | 'custom_body'
  | 'chapter_page'
  | 'page_sizes'
  | 'pin_side'
>

export const fieldsOf = (i: BookItem): Fields => ({
  photo_ids: i.photo_ids,
  hero_photo_id: i.hero_photo_id,
  hidden_text: i.hidden_text,
  text_copy: i.text_copy ?? [],
  page_layouts: i.page_layouts ?? [],
  page_breaks: i.page_breaks ?? [],
  seg_captions: i.seg_captions ?? [],
  photo_sizes: i.photo_sizes ?? [],
  page_colors: i.page_colors ?? [],
  left_out: i.left_out ?? [],
  heading_title: i.heading_title ?? null,
  heading_date: i.heading_date ?? null,
  heading_hide_date: i.heading_hide_date ?? false,
  heading_source_hash: i.heading_source_hash ?? null,
  layout_override: i.layout_override,
  caption_override: i.caption_override,
  custom_date: i.custom_date,
  custom_title: i.custom_title,
  custom_show_date: i.custom_show_date ?? true,
  custom_author: i.custom_author,
  custom_body: i.custom_body,
  pin_side: i.pin_side ?? null,
  // A chapter page (059). Rows read before 059 have no such column, so nothing is sent for it and saves still work.
  ...('chapter_page' in i ? { chapter_page: i.chapter_page ?? null } : {}),
  // 060: only for rows that have the column, so saves work before it runs.
  ...('page_sizes' in i ? { page_sizes: i.page_sizes ?? [] } : {}),
})

export const SAVE_DEBOUNCE_MS = 700

/** The value a JSON string holds, the same object for as long as the string is the same. */
export function useParsed<T>(json: string | null): T | null {
  return useMemo(() => (json ? (JSON.parse(json) as T) : null), [json])
}

interface Draft {
  /** The item this draft belongs to; a draft for another item is ignored. */
  id: string
  fields: Fields
  /** What was last saved (or loaded) as JSON (keys sorted, canonJson): the draft is dirty when it differs. */
  base: string
}

/**
 * One book item's unsaved changes, for the
 * preview's edit panel. The draft starts as the saved row and only splits off
 * on the first edit. It saves 700 ms after the last change, when the page is
 * hidden, when `itemId` changes and when the screen closes; last save wins.
 * When someone else saves the same item meanwhile, `theirs` is true until
 * loadTheirs() or keepMine().
 *
 * `structural` is the draft without its crops and photo sizes (pass it to
 * useBookPagination, so a crop or size drag does not repaginate the book);
 * `crops` and `sizes` are applied to this item's pages afterwards
 * (applyCrops(), applySizes()).
 *
 * `baseline` (src/book/editor/baseline.ts) is the page's state when the
 * panel opened on it, for Accept and Revert page edits: a new one each time
 * `itemId` changes (Previous, Next, Entry 1 or 2, closing and opening),
 * except when a move emptied and deleted this item and carried the page
 * over (carryTo). Every write here records what it saved (writeOther and
 * deleteItem also give other items a baseline first), so Revert can tell
 * this panel's saves from someone else's.
 */
export function useItemDraft(bookId: string, itemId: string | null) {
  const updateItems = useUpdateBookItems(bookId)
  const deleteCustom = useDeleteCustomItem(bookId)
  const moveItems = useMoveBookItems(bookId)
  const itemsQ = useBookItems(bookId)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  const saved = (itemId && itemsQ.data?.find((i) => i.id === itemId)) || null
  const mine = draft && draft.id === itemId ? draft : null
  const current = mine?.fields ?? (saved ? fieldsOf(saved) : null)
  // Keys sorted: jsonb hands objects back with their keys reordered, which is not a change.
  const savedJson = saved ? canonJson(fieldsOf(saved)) : null
  const fieldsJson = current ? canonJson(current) : null
  const baseJson = mine?.base ?? savedJson
  const theirs = !!mine && !saveError && savedJson !== baseJson && savedJson !== fieldsJson

  // The page's baseline (Accept and Revert page edits). The ref is read by async code, the state renders.
  const sessionRef = useRef<Session | null>(null)
  const [session, setSessionState] = useState<Session | null>(null)
  const setSession = (next: Session | null) => {
    sessionRef.current = next
    setSessionState(next)
  }
  const updateSession = (fn: (s: Session) => Session) => {
    if (sessionRef.current) setSession(fn(sessionRef.current))
  }
  // Opening the panel on an item is a new baseline, unless a move carried the page over to it.
  // A draft with nothing unsaved is dropped, so the page opens as saved.
  useLayoutEffect(() => {
    const s = sessionRef.current
    setSession(itemId && s?.carryTo === itemId ? { ...s, itemId, carryTo: null } : itemId ? openSession(itemId) : null)
    setDraft((d) => (d && d.id === itemId && canonJson(d.fields) === d.base ? null : d))
  }, [itemId])
  const active = session && session.itemId === itemId ? session : null
  /** The first change fixes the baseline at what the panel shows. */
  const freezeNow = () => {
    const s = sessionRef.current
    if (!s || s.tracked || !saved || !current || s.itemId !== saved.id) return
    updateSession((x) => freeze(x, saved, { ...snapshotOf(saved), ...current }))
  }
  const noteSaved = (id: string, patch: Partial<BookItem>) => updateSession((x) => recordMine(x, id, patch))
  // Saves in flight, so Accept and Revert can wait for them.
  const inflight = useRef(new Set<Promise<unknown>>())
  const inFlight = <T,>(p: Promise<T>) => {
    inflight.current.add(p)
    void p.then(
      () => inflight.current.delete(p),
      () => inflight.current.delete(p),
    )
    return p
  }

  const edit = (fn: (f: Fields) => Fields) => {
    if (!itemId || !current || !savedJson) return
    freezeNow()
    setDraft((d) => {
      const prev = d && d.id === itemId ? d : null
      return { id: itemId, fields: fn(prev?.fields ?? current), base: prev?.base ?? savedJson }
    })
  }

  // Autosave, debounced; whatever is pending saves when the item changes or the screen closes.
  const latest = useRef({ id: itemId, fieldsJson, baseJson, current })
  useEffect(() => {
    latest.current = { id: itemId, fieldsJson, baseJson, current }
  })
  const save = useRef(() => {})
  useEffect(() => {
    save.current = () => {
      const { id, fieldsJson: json, baseJson: b, current: f } = latest.current
      if (!id || !f || !json || json === b) return
      setDraft((d) => (d && d.id === id ? { ...d, base: json } : d))
      setSaveError(null)
      void inFlight(updateItems.mutateAsync({ ids: [id], patch: f })).then(
        () => noteSaved(id, f),
        (e) => setSaveError((e as Error).message),
      )
    }
  })
  useEffect(() => {
    if (!mine || fieldsJson === baseJson) return
    const t = setTimeout(() => save.current(), SAVE_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [mine, fieldsJson, baseJson])
  // Runs on the way out of an item, with that item's last values (cleanups run before latest updates).
  useEffect(() => () => save.current(), [itemId])
  useEffect(() => {
    const flush = () => document.visibilityState === 'hidden' && save.current()
    document.addEventListener('visibilitychange', flush)
    return () => document.removeEventListener('visibilitychange', flush)
  }, [])

  /** An item's state now: the panel's item with its unsaved draft. Null when it is gone. */
  const nowOf = (id: string): Snapshot | null => {
    const row = itemsQ.data?.find((i) => i.id === id)
    if (!row) return null
    return id === itemId && current ? { ...snapshotOf(row), ...current } : snapshotOf(row)
  }
  const editedList = useMemo(
    () => editedIds(active, nowOf),
    // nowOf reads the items and the draft (fieldsJson).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, itemsQ.data, fieldsJson, itemId],
  )

  // Crops and photo sizes (049) are applied to the item's pages after pagination, so a drag never repaginates.
  const structJson = saved && current ? JSON.stringify({ ...withoutCrops({ ...saved, ...current }), photo_sizes: [] }) : null
  const structural = useParsed<BookItem>(structJson)
  const slots = useParsed<BookItem['photo_ids']>(current ? JSON.stringify(current.photo_ids) : null)
  const crops = useMemo(() => cropsOf(slots ?? []), [slots])
  const sizes = useParsed<BookItem['photo_sizes']>(current ? JSON.stringify(current.photo_sizes ?? []) : null)

  return {
    itemsQ,
    updateItems,
    saved,
    current,
    edit,
    theirs,
    saveError,
    savedJson,
    structural,
    crops,
    /** The draft's photo sizes (049): apply them to the item's pages with applySizes(), as crops with applyCrops(). */
    sizes: sizes ?? [],
    setCrop: (photoId: string, crop: CropValue) =>
      edit((f) => ({ ...f, photo_ids: f.photo_ids.map((s) => (s.photo_id === photoId ? withCrop(s, crop) : s)) })),
    loadTheirs: () => setDraft(null),
    keepMine: () => setDraft((d) => (d && savedJson ? { ...d, base: savedJson } : d)),
    retry: () => {
      setSaveError(null)
      setDraft((d) => (d && savedJson ? { ...d, base: savedJson } : d))
    },
    /**
     * Applies a change and saves it at once (not after the debounce), for
     * changes that also write another item: both are saved before anything
     * emptied is deleted. Rejects when the save fails.
     */
    commit: async (fn: (f: Fields) => Fields) => {
      if (!itemId || !current) return
      freezeNow()
      const fields = fn(current)
      const json = canonJson(fields)
      setDraft({ id: itemId, fields, base: json })
      setSaveError(null)
      try {
        await inFlight(updateItems.mutateAsync({ ids: [itemId], patch: fields }))
        noteSaved(itemId, fields)
      } catch (e) {
        setSaveError((e as Error).message)
        throw e
      }
    },
    /** Include and done save at once, outside the draft. Include is part of the baseline; Done never is. */
    setFlag: (patch: Partial<Pick<BookItem, 'included' | 'done'>>) => {
      if (!itemId) return
      const id = itemId
      if ('included' in patch) freezeNow()
      void inFlight(updateItems.mutateAsync({ ids: [id], patch })).then(
        () => noteSaved(id, patch),
        () => {},
      )
    },
    /**
     * Saves a patch on other items (or this item's sort_key) for this page,
     * at once: a photo moved onto the neighbouring entry, custom pages
     * renumbered by a date change. Each item gets a baseline first, so
     * Revert page edits puts it back too. Rejects when the save fails.
     */
    writeOther: async (ids: string[], patch: BookItemPatch) => {
      freezeNow()
      updateSession((x) => track(x, (itemsQ.data ?? []).filter((i) => ids.includes(i.id))))
      await inFlight(updateItems.mutateAsync({ ids, patch }))
      for (const id of ids) noteSaved(id, patch)
    },
    /**
     * Moves this item in the book (Position in the book): new sort_key values,
     * this item's and any its move renumbers, all shown at once and saved
     * one at a time (sort_key alone). Each item gets a baseline first, so
     * Revert page edits puts the order back. Rejects when a save fails (the
     * previous order comes back).
     */
    writeKeys: async (moves: KeyMove[]) => {
      if (moves.length === 0) return
      freezeNow()
      const ids = new Set(moves.map((m) => m.id))
      updateSession((x) => track(x, (itemsQ.data ?? []).filter((i) => ids.has(i.id))))
      await inFlight(moveItems.mutateAsync(moves))
      for (const m of moves) noteSaved(m.id, { sort_key: m.sort_key })
    },
    /** Deletes a photo page this page's move or merge emptied; Revert page edits makes it again. */
    deleteItem: async (id: string) => {
      freezeNow()
      updateSession((x) => track(x, (itemsQ.data ?? []).filter((i) => i.id === id)))
      await inFlight(deleteCustom.mutateAsync(id))
      updateSession((x) => markDeleted(x, id))
    },
    /** Drops the draft when it belongs to one of these items (they were just written), so it shows as saved. */
    dropDraft: (ids: string[]) => setDraft((d) => (d && ids.includes(d.id) ? null : d)),
    /** This item was emptied and deleted: the panel moves to `id` and the page's baseline goes with it. */
    carryTo: (id: string) => updateSession((x) => ({ ...x, carryTo: id })),
    baseline: {
      /** The page's baseline; null before it is set. */
      session: active,
      /** The items that differ from the baseline now. */
      editedIds: editedList,
      edited: editedList.length > 0,
      /** The latest session, for async code. */
      current: () => (sessionRef.current && sessionRef.current.itemId === itemId ? sessionRef.current : null),
      /** Saves whatever is pending and waits for every save in flight. */
      flush: async () => {
        save.current()
        await Promise.allSettled([...inflight.current])
      },
      /** A new session (after Accept, Revert or Undo); `dropDraft` drops this item's draft so it shows as saved. */
      replace: (next: Session | null, dropDraft = false) => {
        setSession(next)
        if (dropDraft) setDraft(null)
        setSaveError(null)
      },
      /** Starts again from the saved row (Accept). */
      reset: () => {
        if (itemId) setSession(openSession(itemId))
      },
    },
  }
}

export type ItemDraft = ReturnType<typeof useItemDraft>
