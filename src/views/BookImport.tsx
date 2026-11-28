import { useParams } from 'react-router-dom'
import { useBook, useBookItems } from '../hooks/useBooks'
import ImportFlow from '../book/ImportFlow'

/** /book/:bookId/import: many photos from the device into this book. The flow is src/book/ImportFlow.tsx. */
export default function BookImport() {
  const { bookId } = useParams()
  const { data: book, isLoading } = useBook(bookId)
  const { data: items } = useBookItems(bookId)
  if (isLoading) return <div className="h-40 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--bg-card)' }} />
  if (!book) {
    return (
      <p className="text-sm py-10 text-center" style={{ color: 'var(--text-secondary)' }}>
        This book no longer exists.
      </p>
    )
  }
  return <ImportFlow target={{ kind: 'book', book, items: items ?? [] }} />
}
