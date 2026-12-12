import type { ComponentType } from 'react'
import type { LayoutId } from '../catalog'
import type { BookPage } from '../paginate'
import type { LayoutProps } from './parts'
import type { CoverData } from './cover'
import { EdgeContext, PageContext } from './measure'
import { matTone } from '../catalog'
import { captionPlace } from '../captions'
import { edgeSafety, labelSpot, pagePhotoPx, pageSlot } from '../edge'
import { AuthorMarksContext, BookThemeContext, bookTheme, type CoverStyle } from '../tokens'
import { PageColorContext, PageLookContext, designColor, pageLook } from '../pageColor'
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
import PhotoTemplate from './PhotoTemplate'
import SplitDay from './SplitDay'
import TextDay from './TextDay'
import Title from './Title'
import TitleDedication from './TitleDedication'
import TwoAuthors from './TwoAuthors'
import TwoQuiet from './TwoQuiet'
import CombinedDays from './CombinedDays'
import WhiteMosaic from './WhiteMosaic'
import { WhiteFive, WhiteSix } from './WhiteGrid'

export { BookDefs } from './BookDefs'
export type { CoverData } from './cover'

/** Interior layouts that render from a page alone. */
const PAGE_COMPONENTS: Partial<Record<LayoutId, ComponentType<LayoutProps>>> = {
  opener: Opener,
  blank: Blank,
  'two-quiet': TwoQuiet,
  // Combined days (051, Stage 2): the photo band, a row per day, or a page the text runs onto (combinedLook.ts).
  'combined-days': CombinedDays,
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
  // The photo templates (2026-11-29): one component, the geometry per layout (catalog.ts, edge.ts, sizes.ts).
  'tall-pair': PhotoTemplate,
  'wide-stack': PhotoTemplate,
  inset: PhotoTemplate,
  'hero-two': PhotoTemplate,
  'three-cols': PhotoTemplate,
  'hero-three': PhotoTemplate,
  'side-strip': PhotoTemplate,
  'two-three': PhotoTemplate,
  'pano-four': PhotoTemplate,
  'grid-six': PhotoTemplate,
  'grid-wide': PhotoTemplate,
  'mosaic-six': PhotoTemplate,
}

/**
 * The page with each captioned photo told where its caption goes
 * (captionPlace()), and a corner label which corner and how far in
 * (labelSpot()), both from where the photo prints under Edge safety.
 */
function withCaptionPlaces(page: BookPage): BookPage {
  if (!page.photos.some((p) => p.caption)) return page
  return {
    ...page,
    photos: page.photos.map((p, i) => {
      if (!p.caption) return p
      const captionAt = captionPlace(page.layout, i, pageSlot(page, i))
      // A corner label moves in under Edge safety; a chip (photo templates) sits at its own spot.
      return captionAt === 'corner' ? { ...p, captionAt, label: labelSpot(page.layout, pagePhotoPx(page, i), page.side, page.edge) } : { ...p, captionAt }
    }),
  }
}

/** One interior page at 672 x 672 px. */
export function BookPageView({ page, cover }: { page: BookPage; cover: CoverData }) {
  const Component = PAGE_COMPONENTS[page.layout] ?? Blank
  const theme = bookTheme(cover.theme)
  // A page color picked for the page (056): the palette moved to that color, its tone, background and mat.
  const colored = pageLook(theme, page)
  return (
    <BookThemeContext.Provider value={colored ? colored.theme : theme}>
      <EdgeContext.Provider value={edgeSafety(page.edge ?? cover.edge)}>
      <AuthorMarksContext.Provider value={cover.marks}>
      {page.layout === 'title' ? (
        <Title cover={cover} />
      ) : page.layout === 'title-dedication' ? (
        <TitleDedication page={page} cover={cover} />
      ) : page.layout === 'dedication' ? (
        <Dedication cover={cover} />
      ) : (
        <PageContext.Provider value={{ textScale: page.textScale ?? 1, mat: colored ? colored.look.mat : matTone(page.layout), empty: page.emptySlots ?? null, textSize: page.textSize, captionSize: page.captionSize }}>
          <PageLookContext.Provider value={colored ? colored.look : null}>
            <PageColorContext.Provider value={colored ? colored.look.color : designColor(page.layout)}>
              <Component page={withCaptionPlaces(page)} />
            </PageColorContext.Provider>
          </PageLookContext.Provider>
        </PageContext.Provider>
      )}
      </AuthorMarksContext.Provider>
      </EdgeContext.Provider>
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
      <EdgeContext.Provider value={edgeSafety(cover.edge)}>
        <AuthorMarksContext.Provider value={cover.marks}>{view}</AuthorMarksContext.Provider>
      </EdgeContext.Provider>
    </BookThemeContext.Provider>
  )
}
