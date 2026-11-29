import { useParams } from 'react-router-dom'
import { useBook, useBookEntries, useBookItems } from '../hooks/useBooks'
import ImportFlow from '../book/ImportFlow'

/** /book/:bookId/import: many photos from the device into this book. The flow is src/book/ImportFlow.tsx. */
export default function BookImport() {
  const { bookId } = useParams()
  const { data: book, isLoading } = useBook(bookId)
  const { data: items } = useBookItems(bookId)
  // The entries the book shows, so photos taken on their days can join their pages.
  const entriesQ = useBookEntries(book)
  if (isLoading || (book && entriesQ.isLoading)) return <div className="h-40 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--bg-card)' }} />
  if (!book) {
    return (
      <p className="text-sm py-10 text-center" style={{ color: 'var(--text-secondary)' }}>
        This book no longer exists.
      </p>
    )
  }
  const entries = entriesQ.data ? entriesQ.data.map((e) => ({ id: e.id, entry_date: e.entry_date })) : null
  return <ImportFlow target={{ kind: 'book', book, items: items ?? [], entries }} />
}
