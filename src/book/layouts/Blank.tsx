import { PageFrame } from './parts'
import { useBookTheme } from '../tokens'

/** A blank page, added for side rules and an even page count. Not in the design files. */
export default function Blank() {
  const { color: COLOR } = useBookTheme()
  return <PageFrame background={COLOR.white} color={COLOR.ink}>{null}</PageFrame>
}
