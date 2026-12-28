import { H, LETTERS, RIM, W } from './logo.ts'

/** The badge at its small size: the finished metal (scripts/blender/logo.py), with the drawing over it for the spark. The opening title is Title.tsx. */
export const PAD = 8
/** How far the glow of its lights reaches past the badge's picture (scripts/logo-images.mjs). */
export const GLOW = 150 + PAD
const lines = [RIM.outer, RIM.inner, ...LETTERS.map((l) => l.d)].map((d, i) => <path key={i} className="ln" d={d} pathLength={1} style={{ '--i': i } as React.CSSProperties} />)

export default function Wordmark({ className = '' }: { className?: string }) {
  return (
    <svg className={`logo ${className}`} viewBox={`${-PAD} ${-PAD} ${W + PAD * 2} ${H + PAD * 2}`} role="img" aria-label="Galactic Atlas" fill="none" strokeLinejoin="round">
      <image className="face" href="/img/logo.webp" x={-PAD} y={-PAD} width={W + PAD * 2} height={H + PAD * 2} />
      <image className="shine" href="/img/logo-glow.webp" x={-GLOW} y={-GLOW} width={W + GLOW * 2} height={H + GLOW * 2} />
      <g className="edge" stroke="#e6bf98" strokeWidth="7">{lines}</g>
      <g className="glint" stroke="#fff6e8" strokeWidth="11">{lines}</g>
    </svg>
  )
}
