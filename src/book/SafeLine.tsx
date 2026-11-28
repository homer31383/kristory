import { BINDING_PX, SAFE_PX, bindingEdge, type PageSide } from './edge'

const P = 672
const LINE = '#E8327C'
const BINDING = '#1F9BD1'

/**
 * Edge safety's guide over a page or cover drawn at 672 px (screen only,
 * never printed): the area outside the 0.25 in safe line tinted, the line
 * dashed, and on interior pages a dotted line 0.5 in from the binding, where
 * photos stop. It takes no taps.
 */
export function SafeLine({ side }: { side?: PageSide | null }) {
  const b = side ? bindingEdge(side) : null
  const x = b === 'left' ? BINDING_PX : P - BINDING_PX
  const s = SAFE_PX
  return (
    <svg
      data-safe-line=""
      aria-hidden="true"
      width={P}
      height={P}
      viewBox={`0 0 ${P} ${P}`}
      style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}
    >
      <path d={`M0 0H${P}V${P}H0Z M${s} ${s}V${P - s}H${P - s}V${s}Z`} fill={LINE} fillOpacity={0.12} fillRule="evenodd" />
      <rect x={s} y={s} width={P - 2 * s} height={P - 2 * s} fill="none" stroke={LINE} strokeWidth={2} strokeDasharray="8 5" />
      {b && <line x1={x} y1={s} x2={x} y2={P - s} stroke={BINDING} strokeWidth={2} strokeDasharray="2 5" />}
    </svg>
  )
}
