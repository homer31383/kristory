import type { CoverData } from './cover'
import type { BookPage } from '../paginate'
import { PageFrame, Leaf, Sprig } from './parts'
import { balance } from './style'
import { TitleBlock, TitleByline, TitleDecor } from './Title'
import { BookThemeContext, useBookTheme } from '../tokens'
import { PageLookContext, frontMatterLook } from '../pageColor'
import { TD, dedicationPx } from '../frontMatter'
import { scaledPx } from '../textSize'

/**
 * "Title and dedication on one page" (061, frontMatter.ts): the title page
 * (Title.dc.html) with its title block as it sets it, then the dedication
 * page's sprig and leaf as a small ornament, then the dedication, smaller,
 * in italics, centered (line breaks kept) at the book's caption size (060),
 * and the byline at the foot. In the page's color when one is picked.
 */
function SharedPage({ page, cover }: { page: BookPage; cover: CoverData }) {
  const { color: COLOR } = useBookTheme()
  const px = scaledPx(dedicationPx(cover.dedication), page.captionSize ?? 1)
  return (
    <PageFrame background={COLOR.white} color={COLOR.ink}>
      <TitleDecor />
      <div style={{ position: 'relative', height: '100%', boxSizing: 'border-box', padding: `${TD.top}px ${TD.side}px ${TD.bottom}px ${TD.side}px`, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <TitleBlock cover={cover} />
        <svg aria-hidden="true" viewBox="290 120 100 80" width="100" height={TD.ornament - TD.ornamentTop} style={{ flexShrink: 0, overflow: 'visible', marginTop: TD.ornamentTop }} data-region="dedication-ornament">
          <Sprig x={336} y={150} r={-6} s={0.9} color={COLOR.coral} fill />
          <Leaf x={372} y={176} r={58} s={0.8} color={COLOR.teal} />
        </svg>
        <p
          data-region="dedication"
          style={{ margin: 0, padding: `0 ${TD.dedSide - TD.side}px`, fontStyle: 'italic', fontSize: px, lineHeight: TD.lineHeight, textAlign: 'center', whiteSpace: 'pre-line', color: COLOR.ink, ...balance }}
        >
          {cover.dedication}
        </p>
        <TitleByline cover={cover} />
      </div>
    </PageFrame>
  )
}

export default function TitleDedication({ page, cover }: { page: BookPage; cover: CoverData }) {
  const theme = useBookTheme()
  const look = frontMatterLook(theme, page.color)
  if (!look) return <SharedPage page={page} cover={cover} />
  return (
    <BookThemeContext.Provider value={look.theme}>
      <PageLookContext.Provider value={look.look}>
        <SharedPage page={page} cover={cover} />
      </PageLookContext.Provider>
    </BookThemeContext.Provider>
  )
}
