/**
 * The one way to open an item for editing: the preview at that item's page
 * with the edit panel open (?edit=<item id>), optionally on a given page and
 * with a photo selected. The preview finds the page itself when none is given.
 */
export function previewEditUrl(bookId: string, itemId: string, opts: { page?: number | null; photo?: string | null } = {}) {
  const q = new URLSearchParams()
  if (opts.page) q.set('page', String(opts.page))
  q.set('edit', itemId)
  if (opts.photo) q.set('photo', opts.photo)
  return `/book/${bookId}/preview?${q.toString()}`
}
