import { useParams } from 'react-router-dom'
import { useBook, useBookEntries, useBookItems, useBookPhotos } from '../hooks/useBooks'
import PlaceTray from '../book/PlaceTray'

/** /book/:bookId/place-tray: "Place tray photos on their days". The screen is src/book/PlaceTray.tsx. */
export default function BookPlaceTray() {
  const { bookId } = useParams()
  const { data: book, isLoading } = useBook(bookId)
  const itemsQ = useBookItems(bookId)
  const photosQ = useBookPhotos(bookId)
  const entriesQ = useBookEntries(book)
  if (isLoading || (book && (itemsQ.isLoading || photosQ.isLoading || entriesQ.isLoading))) {
    return <div className="h-40 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--bg-card)' }} />
  }
  if (!book) {
    return (
      <p className="text-sm py-10 text-center" style={{ color: 'var(--text-secondary)' }}>
        This book no longer exists.
      </p>
    )
  }
  if (!itemsQ.data || !photosQ.data) {
    return (
      <p className="text-sm py-10 text-center" style={{ color: 'var(--text-secondary)' }}>
        Could not read this book's pages and photos.{' '}
        <button onClick={() => void Promise.all([itemsQ.refetch(), photosQ.refetch()])} className="underline cursor-pointer">
          Try again
        </button>
      </p>
    )
  }
  const entries = entriesQ.data ? entriesQ.data.map((e) => ({ id: e.id, entry_date: e.entry_date })) : null
  return <PlaceTray book={book} items={itemsQ.data} rows={photosQ.data} entries={entries} />
}
