import { useContext } from 'react'
import { focalOf } from '../faceCrop'
import { CHAPTER, chapterGeometry, moreLine, rowDate, type ChapterPageView, type ChapterRow } from '../chapterPage'
import { PhotoSourceContext } from './measure'
import { Decor, Dot, Leaf, PageFrame, Photo, Sprig } from './parts'
import { thumbTurnStyle } from '../rotate'
import { photoUrl } from './style'
import type { BookPage } from '../paginate'
import { FONT, alpha, useBookTheme } from '../tokens'

/**
 * A chapter page (059, src/book/chapterPage.ts), built on Opener.dc.html:
 * the opener's navy page, sprigs, 52 px margins and script title, the
 * subtitle in the opener's italic date line, then the optional photo, the
 * intro and the "What's next" list. Colors come from the theme's navy roles
 * (cream, creamSoft, goldLabel, gold), so a page color (056) moves them as it
 * moves the opener's. The geometry is chapterGeometry()'s, so the panel and
 * the check count the same rows as print.
 */
export default function ChapterPage({ page, cp }: { page: BookPage; cp: ChapterPageView }) {
  const { color: COLOR, bg: BG } = useBookTheme()
  const photo = page.photos[0]
  const g = chapterGeometry(cp, !!photo)
  const rows = cp.list ? cp.rows.slice(0, g.shown) : []
  const colWidth = g.columns === 2 ? (CHAPTER.width - CHAPTER.colGap) / 2 : CHAPTER.width
  const columns: ChapterRow[][] = g.columns === 2 ? [rows.slice(0, g.perColumn), rows.slice(g.perColumn)] : [rows]
  const rule = alpha(COLOR.cream, 0.3)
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
      <div data-chapter-page style={{ position: 'relative', height: '100%', boxSizing: 'border-box', padding: CHAPTER.pad, display: 'flex', flexDirection: 'column' }}>
        <p style={{ margin: '0 0 6px 0', minHeight: 15, fontSize: 12, letterSpacing: '0.3em', textTransform: 'uppercase', color: COLOR.goldLabel, fontWeight: 600 }} />
        <h1
          data-region="heading"
          style={{ margin: 0, height: g.titleHeight, fontFamily: FONT.script, fontWeight: 400, fontSize: g.title.size, lineHeight: 1.05, color: COLOR.cream }}
        >
          {g.title.lines.map((line, i) => (
            <span key={i} style={{ display: 'block', whiteSpace: 'nowrap' }}>
              {line}
            </span>
          ))}
        </h1>
        <p
          data-region="heading"
          data-chapter-subtitle
          style={{ margin: `0 0 ${g.subtitleGap}px 0`, height: CHAPTER.subtitle, fontStyle: 'italic', fontSize: 19, color: COLOR.creamSoft, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
        >
          {cp.subtitle}
        </p>
        {photo && g.photoHeight > 0 && (
          <div style={{ marginBottom: 18 }}>
            <Photo photo={photo} width={CHAPTER.width} height={g.photoHeight} style={{ borderRadius: 2 }} />
          </div>
        )}
        {g.introLines > 0 && (
          <div
            data-chapter-intro
            style={{ marginBottom: 16, height: g.introLines * CHAPTER.introLine, overflow: 'hidden', fontSize: CHAPTER.introSize, lineHeight: `${CHAPTER.introLine}px`, color: COLOR.cream }}
          >
            {cp.intro.split('\n').map((para, i) => (
              <p key={i} style={{ margin: 0 }}>
                {para}
              </p>
            ))}
          </div>
        )}
        {cp.list && cp.rows.length > 0 && (
          <div data-chapter-list>
            <p style={{ margin: 0, height: CHAPTER.listHead, boxSizing: 'border-box', fontSize: 11, letterSpacing: '0.3em', textTransform: 'uppercase', color: COLOR.goldLabel, fontWeight: 600, borderBottom: `1px solid ${rule}` }}>
              What's next
            </p>
            <div style={{ display: 'flex', gap: CHAPTER.colGap }}>
              {columns.map((col, c) => (
                <div key={c} style={{ width: colWidth }}>
                  {col.map((row) => (
                    <Row key={row.key} row={row} thumbs={cp.thumbs} height={g.rowHeight} width={colWidth} rule={rule} />
                  ))}
                  {c === columns.length - 1 && g.more > 0 && (
                    <div data-chapter-more style={{ height: g.rowHeight, display: 'flex', alignItems: 'center', fontStyle: 'italic', fontSize: 14, color: COLOR.creamSoft }}>
                      {moreLine(g.more)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </PageFrame>
  )
}

function Row({ row, thumbs, height, width, rule }: { row: ChapterRow; thumbs: boolean; height: number; width: number; rule: string }) {
  const { color: COLOR } = useBookTheme()
  const source = useContext(PhotoSourceContext)
  const size = CHAPTER.thumb
  const date = row.date ? rowDate(row.date) : ''
  const label = row.label
  const focal = row.photo ? focalOf(row.photo, size, size) : null
  const ellipsis = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const
  return (
    <div data-chapter-row={row.key} style={{ height, width, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 12, borderBottom: `1px solid ${rule}` }}>
      {thumbs && (
        <div style={{ width: size, height: size, flexShrink: 0, borderRadius: 2, overflow: 'hidden', background: alpha(COLOR.cream, 0.15) }}>
          {row.photo && focal && (
            <img
              src={photoUrl(row.photo.photo, source)}
              alt=""
              width={size}
              height={size}
              decoding="async"
              style={{ display: 'block', width: size, height: size, objectFit: 'cover', objectPosition: `${focal.focalX * 100}% ${focal.focalY * 100}%`, ...thumbTurnStyle(row.photo.photo.turn) }}
            />
          )}
        </div>
      )}
      {thumbs ? (
        <div style={{ minWidth: 0, flex: 1 }}>
          {date && <div style={{ ...ellipsis, fontStyle: 'italic', fontSize: 14, lineHeight: '18px', color: COLOR.gold }}>{date}</div>}
          {label && <div style={{ ...ellipsis, fontSize: 15, lineHeight: '20px', color: COLOR.cream }}>{label}</div>}
        </div>
      ) : (
        <>
          {date && <span style={{ flexShrink: 0, fontStyle: 'italic', fontSize: 14, color: COLOR.gold }}>{date}</span>}
          {label && <span style={{ ...ellipsis, minWidth: 0, fontSize: 15, color: COLOR.cream }}>{label}</span>}
        </>
      )}
    </div>
  )
}
