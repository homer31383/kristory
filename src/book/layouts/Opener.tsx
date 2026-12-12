import { getStorageUrl } from '../../lib/helpers'
import { dateRangeLabel } from './cover'
import { Decor, Dot, Leaf, PageFrame, Photo, Sprig, type LayoutProps } from './parts'
import { FONT, useBookTheme } from '../tokens'
import ChapterPage from './ChapterPage'

/**
 * Opener.dc.html: navy trip chapter opener, always on a right-hand page.
 * Custom chapter dividers use it too, with their own label, title and date
 * (page.opener).
 */
export default function Opener({ page }: LayoutProps) {
  // A chapter page (059) starts from this design and adds its subtitle, intro and "What's next" list.
  if (page.chapterPage) return <ChapterPage page={page} cp={page.chapterPage} />
  return <OpenerPage page={page} />
}

function OpenerPage({ page }: LayoutProps) {
  const { color: COLOR, bg: BG } = useBookTheme()
  const trip = page.trip
  const label = page.opener ? page.opener.label : 'A trip'
  const title = page.opener?.title ?? trip?.title ?? page.chapter
  const dateLine = page.opener ? page.opener.dateLine : trip ? dateRangeLabel(trip.start_date, trip.end_date) : ''
  // The design sets "Greenport" (9 letters) at 118 px across the page; longer names step down to fit.
  const size = title.length <= 9 ? 118 : Math.max(56, Math.round((118 * 9) / title.length))
  return (
    <PageFrame background={BG.navy('50% 45%', '72% 64%')} color={COLOR.cream}>
      <Decor>
        <Sprig x={560} y={112} r={28} s={1.2} color={COLOR.coral} fill />
        <Leaf x={610} y={190} r={-36} color={COLOR.teal} />
        <Sprig x={68} y={636} r={-20} s={1.1} color={COLOR.cream} fill />
        <Leaf x={130} y={640} r={54} color={COLOR.gold} />
        <Dot x={500} y={96} color={COLOR.cream} />
        <Dot x={620} y={620} color={COLOR.coral} />
      </Decor>
      <div style={{ position: 'relative', height: '100%', boxSizing: 'border-box', padding: '52px 52px 52px 52px', display: 'flex', flexDirection: 'column' }}>
        <p data-region="heading" style={{ margin: '0 0 6px 0', minHeight: 15, fontSize: 12, letterSpacing: '0.3em', textTransform: 'uppercase', color: COLOR.goldLabel, fontWeight: 600 }}>{label}</p>
        <h1 data-region="heading" style={{ margin: 0, fontFamily: FONT.script, fontWeight: 400, fontSize: size, lineHeight: 1.05, color: COLOR.cream }}>{title}</h1>
        <p data-region="heading" style={{ margin: '0 0 26px 0', minHeight: 28, fontStyle: 'italic', fontSize: 19, color: COLOR.creamSoft }}>
          {dateLine}
        </p>
        {page.photos[0] ? (
          <Photo photo={page.photos[0]} width={568} height={340} style={{ borderRadius: 2 }} />
        ) : trip?.cover_photo_path ? (
          <img src={getStorageUrl(trip.cover_photo_path)} alt="" width={568} height={340} style={{ display: 'block', width: 568, height: 340, objectFit: 'cover', borderRadius: 2 }} />
        ) : null}
      </div>
    </PageFrame>
  )
}
