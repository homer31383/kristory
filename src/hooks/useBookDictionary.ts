import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useUser } from './useUser'
import type { BookDictionaryWord } from '../types'

/**
 * The spelling words Proofread accepts (047, book_dictionary): the
 * household's own words (book_id null, "Add to dictionary") and this book's
 * ignored ones ("Ignore"). The only table these hooks touch is
 * book_dictionary.
 */
export function useBookDictionary(bookId: string | undefined) {
  return useQuery({
    queryKey: ['book-dictionary', bookId],
    // The id goes into a PostgREST or() filter: never send one with filter syntax (, . : parentheses) in it.
    enabled: !!bookId && /^[\w-]+$/.test(bookId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('book_dictionary')
        .select('id, word, book_id, added_by, created_at')
        .or(`book_id.is.null,book_id.eq.${bookId}`)
        .order('word')
      if (error) throw error
      return (data ?? []) as BookDictionaryWord[]
    },
  })
}

/** How a word is stored: lowercase, straight apostrophe, no possessive 's. */
export function dictionaryWord(word: string): string {
  const w = word.replace(/\u2019/g, "'").toLowerCase().trim()
  // Remy's is stored as remy (the checker accepts the possessive of a known word); it's stays it's.
  return w.endsWith("'s") && w.length > 4 ? w.slice(0, -2) : w
}

/** "Ignore" (scope 'book': this book only) or "Add to dictionary" (scope 'household': every book). */
export function useAddDictionaryWord(bookId: string) {
  const queryClient = useQueryClient()
  const { user } = useUser()
  const key = ['book-dictionary', bookId]
  return useMutation({
    mutationFn: async ({ word, scope }: { word: string; scope: 'book' | 'household' }) => {
      const row = { word: dictionaryWord(word), book_id: scope === 'book' ? bookId : null, added_by: user?.id ?? null }
      const { data, error } = await supabase.from('book_dictionary').insert(row).select('id, word, book_id, added_by, created_at').single()
      // Already there (the other person added it first): nothing to do.
      if (error && error.code === '23505') return null
      if (error) throw error
      return data as BookDictionaryWord
    },
    onMutate: async ({ word, scope }) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<BookDictionaryWord[]>(key)
      const temp: BookDictionaryWord = {
        id: `pending-${word}`,
        word: dictionaryWord(word),
        book_id: scope === 'book' ? bookId : null,
        added_by: user?.id ?? null,
        created_at: new Date().toISOString(),
      }
      queryClient.setQueryData<BookDictionaryWord[]>(key, (old) => [...(old ?? []), temp])
      return { previous }
    },
    onError: (err, _vars, ctx) => {
      console.error('[book] Could not save the word:', err)
      if (ctx?.previous) queryClient.setQueryData(key, ctx.previous)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  })
}

/** Takes a word out of the household dictionary or this book's ignored words. */
export function useRemoveDictionaryWord(bookId: string) {
  const queryClient = useQueryClient()
  const key = ['book-dictionary', bookId]
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('book_dictionary').delete().eq('id', id)
      if (error) throw error
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<BookDictionaryWord[]>(key)
      queryClient.setQueryData<BookDictionaryWord[]>(key, (old) => old?.filter((w) => w.id !== id))
      return { previous }
    },
    onError: (err, _id, ctx) => {
      console.error('[book] Could not remove the word:', err)
      if (ctx?.previous) queryClient.setQueryData(key, ctx.previous)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  })
}
