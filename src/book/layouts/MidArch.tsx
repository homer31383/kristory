import { Decor, Folio, Leaf, PageFrame, Photo, Sprig, useCaptionPx, type LayoutProps } from './parts'
import { balance, scriptDate } from './style'
import { FONT, useBookTheme } from '../tokens'

/** MidArch.dc.html: mid blue, one arch-cropped portrait, script pull quote. */
export default function MidArch({ page }: LayoutProps) {
  const { color: COLOR, bg: BG } = useBookTheme()
  // Page caption size (060).
  const capPx = useCaptionPx(40)
  const sep = ' · '
  return (
    <PageFrame background={BG.mid} color={COLOR.ivory}>
      <Decor>
        <Sprig x={62} y={600} r={-14} s={1} color={COLOR.ivory} />
        <Leaf x={618} y={160} r={34} color={COLOR.coralPale} />
      </Decor>
      <div style={{ position: 'relative', height: '100%', boxSizing: 'border-box', padding: '52px 60px 40px 60px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div style={{ position: 'relative', width: 250, height: 330 }}>
          <div style={{ position: 'absolute', left: -8, top: -8, width: 266, height: 346, boxSizing: 'border-box', border: `1.5px solid ${COLOR.gold}`, borderRadius: '133px 133px 4px 4px' }} />
          <Photo photo={page.photos[0]} width={250} height={330} style={{ borderRadius: '125px 125px 2px 2px', position: 'relative' }} />
        </div>
        <p data-region="page-caption" style={{ margin: '34px 0 0 0', fontFamily: FONT.script, fontSize: capPx, lineHeight: 1.2, textAlign: 'center', color: COLOR.ivory, ...balance }}>
          {page.quote}
        </p>
        <p data-region="heading" style={{ margin: '12px 0 0 0', fontSize: 12, letterSpacing: '0.22em', textTransform: 'uppercase', color: COLOR.goldPale, fontWeight: 600 }}>
          {archLine(page.heading?.trim() || (page.dateLine != null ? page.dateLine.trim() : scriptDate(page.entryDate)), page.chapter, sep)}
        </p>
        <Folio page={page} color={COLOR.folioMid} align="center" />
      </div>
    </PageFrame>
  )
}

/** "August 12 · Greenport"; a part that is empty or repeats the other (a titled page in its own chapter) is left out. */
function archLine(first: string, chapter: string, sep: string): string {
  const parts = [first, chapter].filter(Boolean)
  if (parts.length === 2 && parts[0].toLowerCase() === parts[1].toLowerCase()) parts.pop()
  return parts.join(sep)
}
