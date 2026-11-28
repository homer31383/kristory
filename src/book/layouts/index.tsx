import type { ComponentType } from 'react'
import type { LayoutId } from '../catalog'
import type { BookPage } from '../paginate'
import type { LayoutProps } from './parts'
import type { CoverData } from './cover'
import { PageContext } from './measure'
import { matTone } from '../catalog'
import { captionPlace } from '../captions'
import { AuthorMarksContext, BookThemeContext, bookTheme, type CoverStyle } from '../tokens'
import BandText from './BandText'
import BackCover from './BackCover'
import BackScript from './BackScript'
import Blank from './Blank'
import Dedication from './Dedication'
import CoverScript from './CoverScript'
import FullBleed from './FullBleed'
import GridDay from './GridDay'
import Main from './Main'
import MidArch from './MidArch'
import Milestone from './Milestone'
import NavyFrame from './NavyFrame'
import NavyPanel from './NavyPanel'
import NavyTop from './NavyTop'
import NavyTrio from './NavyTrio'
import Opener from './Opener'
import PhotoDay from './PhotoDay'
import SplitDay from './SplitDay'
import TextDay from './TextDay'
import Title from './Title'
import TwoAuthors from './TwoAuthors'
import TwoQuiet from './TwoQuiet'
import WhiteMosaic from './WhiteMosaic'
import { WhiteFive, WhiteSix } from './WhiteGrid'

export { BookDefs } from './BookDefs'
export type { CoverData } from './cover'

/** Interior layouts that render from a page alone. */
const PAGE_COMPONENTS: Partial<Record<LayoutId, ComponentType<LayoutProps>>> = {
  opener: Opener,
  blank: Blank,
  'two-quiet': TwoQuiet,
  'text-day': TextDay,
  'photo-day': PhotoDay,
  'two-authors': TwoAuthors,
  milestone: Milestone,
  'full-bleed': FullBleed,
  'band-text': BandText,
  'grid-day': GridDay,
  'split-day': SplitDay,
  'navy-top': NavyTop,
  'navy-frame': NavyFrame,
  'navy-trio': NavyTrio,
  'mid-arch': MidArch,
  'white-mosaic': WhiteMosaic,
  'white-five': WhiteFive,
  'white-six': WhiteSix,
  'navy-panel': NavyPanel,
}

/** The page with each captioned photo told where its caption goes (captionPlace()). */
function withCaptionPlaces(page: BookPage): BookPage {
  if (!page.photos.some((p) => p.caption)) return page
  return { ...page, photos: page.photos.map((p, i) => (p.caption ? { ...p, captionAt: captionPlace(page.layout, i) } : p)) }
}

/** One interior page at 672 x 672 px. */
export function BookPageView({ page, cover }: { page: BookPage; cover: CoverData }) {
  const Component = PAGE_COMPONENTS[page.layout] ?? Blank
  return (
    <BookThemeContext.Provider value={bookTheme(cover.theme)}>
      <AuthorMarksContext.Provider value={cover.marks}>
      {page.layout === 'title' ? (
        <Title cover={cover} />
      ) : page.layout === 'dedication' ? (
        <Dedication cover={cover} />
      ) : (
        <PageContext.Provider value={{ textScale: page.textScale ?? 1, mat: matTone(page.layout) }}>
          <Component page={withCaptionPlaces(page)} />
        </PageContext.Provider>
      )}
      </AuthorMarksContext.Provider>
    </BookThemeContext.Provider>
  )
}

export type { CoverStyle } from '../tokens'

/** The front or back cover, in option A (Main, BackCover) or B (CoverScript, BackScript). */
export function BookCoverView({ which, style, cover }: { which: 'front' | 'back'; style: CoverStyle; cover: CoverData }) {
  const view =
    style === 'a'
      ? which === 'front' ? <Main cover={cover} /> : <BackCover cover={cover} />
      : which === 'front' ? <CoverScript cover={cover} /> : <BackScript cover={cover} />
  return (
    <BookThemeContext.Provider value={bookTheme(cover.theme)}>
      <AuthorMarksContext.Provider value={cover.marks}>{view}</AuthorMarksContext.Provider>
    </BookThemeContext.Provider>
  )
}
