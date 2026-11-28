import { useEffect, useMemo, useRef, useState } from 'react'
import { useBookItems, useUpdateBookItems } from '../../hooks/useBooks'
import { cropsOf, withCrop, withoutCrops } from '../editing'
import type { CropValue } from '../crop'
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
>

export const fieldsOf = (i: BookItem): Fields => ({
  photo_ids: i.photo_ids,
  hero_photo_id: i.hero_photo_id,
  hidden_text: i.hidden_text,
  text_copy: i.text_copy ?? [],
  page_layouts: i.page_layouts ?? [],
  page_breaks: i.page_breaks ?? [],
  seg_captions: i.seg_captions ?? [],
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
  /** What was last saved (or loaded) as JSON: the draft is dirty when it differs. */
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
 * `structural` is the draft without its crops (pass it to useBookPagination,
 * so a crop drag does not repaginate the book) and `crops` are applied to
 * this item's pages afterwards.
 */
export function useItemDraft(bookId: string, itemId: string | null) {
  const updateItems = useUpdateBookItems(bookId)
  const itemsQ = useBookItems(bookId)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  const saved = (itemId && itemsQ.data?.find((i) => i.id === itemId)) || null
  const mine = draft && draft.id === itemId ? draft : null
  const current = mine?.fields ?? (saved ? fieldsOf(saved) : null)
  const savedJson = saved ? JSON.stringify(fieldsOf(saved)) : null
  const fieldsJson = current ? JSON.stringify(current) : null
  const baseJson = mine?.base ?? savedJson
  const theirs = !!mine && !saveError && savedJson !== baseJson && savedJson !== fieldsJson

  const edit = (fn: (f: Fields) => Fields) => {
    if (!itemId || !current || !savedJson) return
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
      updateItems.mutate({ ids: [id], patch: f }, { onError: (e) => setSaveError((e as Error).message) })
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

  const structJson = saved && current ? JSON.stringify(withoutCrops({ ...saved, ...current })) : null
  const structural = useParsed<BookItem>(structJson)
  const slots = useParsed<BookItem['photo_ids']>(current ? JSON.stringify(current.photo_ids) : null)
  const crops = useMemo(() => cropsOf(slots ?? []), [slots])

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
      const fields = fn(current)
      const json = JSON.stringify(fields)
      setDraft({ id: itemId, fields, base: json })
      setSaveError(null)
      try {
        await updateItems.mutateAsync({ ids: [itemId], patch: fields })
      } catch (e) {
        setSaveError((e as Error).message)
        throw e
      }
    },
    /** Include and done save at once, outside the draft. */
    setFlag: (patch: Partial<Pick<BookItem, 'included' | 'done'>>) => itemId && updateItems.mutate({ ids: [itemId], patch }),
  }
}

export type ItemDraft = ReturnType<typeof useItemDraft>
