import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useBookPagination } from '../hooks/useBookPagination'
import { useBookAudiences } from '../hooks/useBookAudiences'
import { BookCoverView, BookDefs, BookPageView } from '../book/layouts'
import { PrintSheets, PrintStyles } from '../book/print'
import { usePrintReady } from '../book/usePrintReady'
import { EffectsTest } from '../book/EffectsTest'
import { buildVersion, knownVersion, MASTER, type AudienceData } from '../book/versions'
import { bookChecks, checkCounts, checkLine, printTitle } from '../book/checks'
import { CheckRow } from '../book/editor/BookCheck'

/**
 * /book/:bookId/print: every page in order, one 7 x 7 in sheet each, for
 * Save as PDF in desktop Chrome. No app chrome. ?test=effects adds a sheet
 * that isolates each visual effect, to check what survives the PDF.
 *
 * ?as= prints one version (Stage 5): an audience id or 'everyone', built
 * exactly as the Preview builds it (the same pages, with the page rule's
 * blank pages), named "Title (Audience)" so the PDF's default file name
 * says which one it is. The book check for that version shows above the
 * sheets (never printed).
 */
export default function BookPrint() {
  const { bookId } = useParams<{ bookId: string }>()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const withTest = params.get('test') === 'effects'
  const asParam = params.get('as')
  const [covers, setCovers] = useState(true)
  const [showList, setShowList] = useState(true)
  const { book, isLoading, error, items, views, pagination, coverData, measured, entryById, photoById, milestoneByEntry, bookTrip, fit } =
    useBookPagination(bookId)
  const aud = useBookAudiences(bookId)
  const audData = useMemo<AudienceData>(
    () => ({ audiences: aud.audiences, photoTags: aud.photoTags, itemAudiences: aud.itemAudiences, itemTexts: aud.itemTexts }),
    [aud.audiences, aud.photoTags, aud.itemAudiences, aud.itemTexts],
  )
  const as = knownVersion(asParam, aud.audiences)
  // A version waits for its audiences, so the master is never readied for print in its place.
  const waiting = !!asParam && asParam !== MASTER && aud.loading
  const version = useMemo(
    () =>
      as !== MASTER && book && items && pagination
        ? buildVersion({ book, items, views, pagination, entryById, photoById, milestoneByEntry, bookTrip, fit }, as, audData)
        : null,
    [as, book, items, views, pagination, entryById, photoById, milestoneByEntry, bookTrip, fit, audData],
  )
  const shown = version?.pagination ?? pagination
  const shownCover = version?.cover ?? coverData
  const name = version?.name ?? null

  // The PDF's default file name is the page title: "Summer 2026 (Krista's family)".
  const title = book ? printTitle(book.title, name) : null
  useEffect(() => {
    if (!title || waiting) return
    const before = document.title
    document.title = title
    return () => {
      document.title = before
    }
  }, [title, waiting])

  const sheets = useMemo(() => {
    if (!shown || !shownCover || waiting) return []
    const { cover, style } = shownCover
    const list: { key: string; node: ReactNode; page?: number; layout?: string }[] = shown.pages.map((p) => ({
      key: `p${p.number}`,
      page: p.number,
      layout: p.layout,
      node: <BookPageView page={p} cover={cover} />,
    }))
    if (covers) {
      list.unshift({ key: 'front', node: <BookCoverView which="front" style={style} cover={cover} /> })
      list.push({ key: 'back', node: <BookCoverView which="back" style={style} cover={cover} /> })
    }
    if (withTest) list.push({ key: 'effects', node: <EffectsTest /> })
    return list
  }, [shown, shownCover, covers, withTest, waiting])

  // The book check for this version, before Print.
  const checks = useMemo(
    () =>
      book && shown
        ? bookChecks({
            as,
            book: version?.book ?? book,
            pagination: shown,
            views: version?.views ?? views,
            masterViews: views,
            gaps: version?.gaps,
            cover: shownCover ?? undefined,
            measured,
            audiences: aud.audiences,
            photoTags: aud.photoTags,
            itemAudiences: aud.itemAudiences,
          })
        : [],
    [as, book, shown, version, views, measured, aud.audiences, aud.photoTags, aud.itemAudiences, shownCover],
  )
  const counts = checkCounts(checks)

  const { ready, failed } = usePrintReady(sheets.length > 0 && measured, sheets)

  if (isLoading || waiting) return <p style={{ padding: 24, fontFamily: 'Inter, sans-serif', color: '#4A5578' }}>Loading the book...</p>
  if (!book) return <p style={{ padding: 24, fontFamily: 'Inter, sans-serif', color: '#4A5578' }}>This book does not exist.</p>
  if (error) return <p style={{ padding: 24, fontFamily: 'Inter, sans-serif', color: '#E0504A' }}>Could not load the book: {error.message}</p>

  const pageCount = shown?.pages.length ?? 0
  const gone = !!asParam && asParam !== MASTER && as === MASTER
  const previewUrl = (page?: number) => {
    const q = new URLSearchParams()
    if (page) q.set('page', String(page))
    if (as !== MASTER) q.set('as', as)
    return `/book/${book.id}/preview${q.toString() ? `?${q}` : ''}`
  }
  const toSheet = (page: number) => document.getElementById(`sheet-p${page}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  return (
    <div data-book-ready={ready ? 'true' : 'false'} data-print-as={as} style={{ minHeight: '100vh', background: '#E6E8EE' }}>
      <PrintStyles />
      <BookDefs />
      <div className="no-print" style={{ position: 'sticky', top: 0, zIndex: 10, background: '#FFFFFF', borderBottom: '1px solid #DDE4F1', fontFamily: 'Inter, sans-serif', color: '#14204A' }}>
        <div style={{ maxWidth: 760, margin: '0 auto', padding: '12px 16px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <button onClick={() => navigate(`/book/${book.id}`)} style={btn(false)}>Back</button>
          <strong style={{ fontSize: 14 }}>{book.title}</strong>
          {name && (
            <span style={{ fontSize: 12, padding: '2px 8px', borderRadius: 999, background: '#EEF0F8' }} data-print-version>
              {name}
            </span>
          )}
          <span style={{ fontSize: 12, color: '#4A5578' }} data-print-count>
            {pageCount} pages{covers ? ' plus covers' : ''}
          </span>
          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={covers} onChange={(e) => setCovers(e.target.checked)} />
            Include covers
          </label>
          <button onClick={() => window.print()} disabled={!ready} style={{ ...btn(true), marginLeft: 'auto', opacity: ready ? 1 : 0.5 }} data-print-button>
            {ready ? 'Print' : 'Getting pages ready...'}
          </button>
          <p style={{ flexBasis: '100%', margin: 0, fontSize: 12, color: '#4A5578' }}>
            Use desktop Chrome. In the print dialog set Margins to None, turn on Background graphics, then Save as PDF
            {title ? ` (it is named "${title}")` : ''}.
            {failed > 0 && <span style={{ color: '#E0504A' }}> {failed} photo{failed === 1 ? '' : 's'} did not load.</span>}
          </p>
          {gone && (
            <p style={{ flexBasis: '100%', margin: 0, fontSize: 12, color: '#B3261E' }} data-print-gone>
              That audience is not in this book any more, so this is the master.
            </p>
          )}
        </div>
      </div>
      <div className="no-print" style={{ maxWidth: 760, margin: '16px auto 0', padding: '0 16px', fontFamily: 'Inter, sans-serif', color: '#14204A' }} data-print-check>
        <div style={{ background: '#FFFFFF', border: '1px solid #DDE4F1', borderRadius: 12, padding: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13 }}>Before you print{name ? ` ${name}` : ''}</strong>
            <span style={{ fontSize: 12, color: counts.fix ? '#B3261E' : '#4A5578' }} data-print-check-summary>
              {checkLine(checks)}
            </span>
            {checks.length > 0 && (
              <button onClick={() => setShowList(!showList)} style={{ ...btn(false), marginLeft: 'auto' }} data-print-check-toggle>
                {showList ? 'Hide the list' : 'Show the list'}
              </button>
            )}
          </div>
          {showList && checks.length > 0 && (
            <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>
              {checks.map((c) => (
                <CheckRow key={c.key} c={c} onGo={toSheet} />
              ))}
            </ul>
          )}
          <p style={{ margin: '8px 0 0', fontSize: 12, color: '#4A5578' }}>
            Fix things in the <Link to={previewUrl()} style={{ color: '#6B5CA5' }}>Preview</Link>
            {as !== MASTER ? ', previewing as this version' : ''}. A page number above scrolls to that sheet.
          </p>
        </div>
      </div>
      <PrintSheets sheets={sheets} />
    </div>
  )
}

function btn(primary: boolean) {
  return {
    padding: '6px 14px',
    borderRadius: 8,
    border: primary ? 'none' : '1px solid #DDE4F1',
    background: primary ? '#6B5CA5' : '#FFFFFF',
    color: primary ? '#FFFFFF' : '#14204A',
    fontSize: 13,
    fontWeight: 500,
    cursor: 'pointer',
  } as const
}
