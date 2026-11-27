import type { CoverData } from './cover'
import { Decor, Leaf, PageFrame, Sprig } from './parts'
import { balance } from './style'
import { useBookTheme } from '../tokens'

/**
 * The dedication, on page 3 when the book has one. No design file: it is
 * the Title page's white ground and sprigs with the text centered in
 * italics, smaller as it gets longer. Line breaks are kept.
 */
export default function Dedication({ cover }: { cover: CoverData }) {
  const { color: COLOR } = useBookTheme()
  const n = cover.dedication.length
  const size = n <= 120 ? 22 : n <= 300 ? 19 : 16
  return (
    <PageFrame background={COLOR.white} color={COLOR.ink}>
      <Decor>
        <Sprig x={336} y={150} r={-6} s={0.9} color={COLOR.coral} fill />
        <Leaf x={372} y={176} r={58} s={0.8} color={COLOR.teal} />
      </Decor>
      <div style={{ position: 'relative', height: '100%', boxSizing: 'border-box', padding: '200px 96px 96px 96px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <p style={{ margin: 0, fontStyle: 'italic', fontSize: size, lineHeight: 1.55, textAlign: 'center', whiteSpace: 'pre-line', color: COLOR.ink, ...balance }}>
          {cover.dedication}
        </p>
      </div>
    </PageFrame>
  )
}
