import { supabase } from '../lib/supabase'
import type { BookPhotoRow } from '../types'

const BUCKET = 'kristory-photos'

const chunk = <T>(arr: T[], size: number): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

/**
 * Removes book photo files (display, print and thumbnail copies) that no
 * book_photos row uses any more. Call it after the rows are deleted. A
 * duplicated book shares its files with the original, so a file goes only
 * when its last row is gone. Used by Delete book and by an import's Remove
 * these. Failures are logged, never thrown: the rows are already deleted and
 * a stray file is harmless; when the check itself fails nothing is removed.
 */
export async function removeUnreferencedFiles(photos: Pick<BookPhotoRow, 'path' | 'print_path' | 'thumb_path'>[]): Promise<void> {
  const paths = [...new Set(photos.map((p) => p.path))]
  if (paths.length === 0) return
  try {
    const still = new Set<string>()
    for (const part of chunk(paths, 150)) {
      const { data, error } = await supabase.from('book_photos').select('path').in('path', part)
      if (error) throw error
      for (const r of (data ?? []) as { path: string }[]) still.add(r.path)
    }
    const files = photos
      .filter((p) => !still.has(p.path))
      .flatMap((p) => [p.path, p.print_path, p.thumb_path].filter((x): x is string => !!x))
    for (const part of chunk([...new Set(files)], 100)) {
      const { error } = await supabase.storage.from(BUCKET).remove(part)
      if (error) throw error
    }
  } catch (err) {
    console.error('[book] Could not remove book photo files:', err)
  }
}
