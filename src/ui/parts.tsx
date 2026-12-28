import { Fragment, useId, type CSSProperties } from 'react'

const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s) }

/**
 * Text that arrives in Aurebesh and is translated, letter by letter.
 *
 * Each letter keeps the width of its Latin form throughout, so nothing shifts while it
 * resolves. Assistive tech reads the plain text and none of the machinery.
 */
export function Decode({ text, delay = 0, step = 34 }: { text: string; delay?: number; step?: number }) {
  let i = 0
  return (
    <>
      <span className="sr">{text}</span>
      <span className="decode" aria-hidden>
        {text.split(' ').map((word, w) => (
          // A real space between words, so a line can break there and start flush.
          <Fragment key={w}>{w > 0 && ' '}<span className="word">
            {[...word].map((c, k) => { const d = delay + i * step + hash(i++ + text.length) * 130; return <i key={k} data-c={/[a-z0-9]/i.test(c) ? c : ''} style={{ '--d': `${d | 0}ms` } as CSSProperties}><b>{c}</b></i> })}
          </span></Fragment>
        ))}
      </span>
    </>
  )
}

/** Running Aurebesh, for texture. It says what it seems to, but nobody has to read it. */
export const Aure = ({ children, className = '' }: { children: string; className?: string }) => <span className={`aure ${className}`} aria-hidden>{children}</span>

/** A gauge: a ring of ticks lit up to the reading. */
export function Dial({ part, value, unit, label, order = 0 }: { part: number; value: string; unit: string; label: string; order?: number }) {
  const id = useId(), f = Math.max(0.02, Math.min(1, part))
  return (
    <div className="dial" style={{ '--f': f, '--o': order } as CSSProperties}>
      <svg viewBox="-50 -50 100 100" aria-hidden>
        <mask id={id}><circle className="sweep" r="39" fill="none" stroke="#fff" strokeWidth="14" pathLength={1} transform="rotate(-90)" /></mask>
        <circle className="ticks" r="39" fill="none" strokeWidth="9" strokeDasharray="2.2 2.88" transform="rotate(-90)" />
        <circle className="ticks lit" r="39" fill="none" strokeWidth="9" strokeDasharray="2.2 2.88" transform="rotate(-90)" mask={`url(#${id})`} />
        <circle className="inner" r="29.5" fill="none" strokeWidth="3" strokeDasharray="1.1 3.533" />
        <path className="mark" d="M0 -48.500 l3.600 -6 h-7.200z" transform={`rotate(${f * 360}) translate(0 3)`} />
      </svg>
      <p><b>{value}</b><small>{unit}</small></p>
      <span>{label}</span>
    </div>
  )
}

/** Suns filled, moons on their orbits: a world's company at a glance. */
export function Orrery({ suns, moons }: { suns: number; moons: number }) {
  const s = Math.min(3, suns), m = Math.min(6, moons)
  return (
    <div className="dial orrery" style={{ '--o': 1 } as CSSProperties}>
      <svg viewBox="-50 -50 100 100" aria-hidden>
        {Array.from({ length: s }, (_, i) => <circle key={i} className="sun" r={11 - s} cx={(i - (s - 1) / 2) * 15} cy={0} />)}
        {Array.from({ length: m }, (_, i) => { const r = 24 + (i * 20) / Math.max(1, m - 1 || 1); return <g key={i} className="orbit" style={{ '--t': `${9 + i * 4}s`, '--a': `${hash(i + m) * -30}s` } as CSSProperties}><circle r={r} fill="none" /><circle className="moon" r={2.6} cx={r} /></g> })}
      </svg>
      <span>{suns ? `${suns} ${suns === 1 ? 'sun' : 'suns'}` : ''}{suns && moons ? ', ' : ''}{moons ? `${moons} ${moons === 1 ? 'moon' : 'moons'}` : ''}</span>
    </div>
  )
}

/** The block cipher that runs along Imperial headers. */
export function Blocks({ seed = 1, n = 9 }: { seed?: number; n?: number }) {
  let x = 0
  const out = []
  for (let i = 0; i < n; i++) {
    const k = hash(seed * 31 + i), w = 5 + Math.floor(hash(seed * 17 + i * 3) * 3) * 3, red = hash(seed * 7 + i * 5) > 0.74, y = Math.floor(k * 3)
    out.push(y === 0 ? <rect key={i} x={x} width={w} height={12} /> : y === 1 ? <g key={i}><rect x={x} width={w} height={5} /><rect x={x} y={7} width={w} height={5} /></g> : <g key={i}><rect x={x} width={w} height={3} /><rect x={x} y={5} width={w} height={7} className={red ? 'red' : ''} /></g>)
    if (red && y !== 2) out.push(<rect key={`r${i}`} x={x + 1.5} y={3} width={w - 3} height={6} className="red" />)
    x += w + 2.5
  }
  return <svg className="blocks" width={x} height={12} aria-hidden>{out}</svg>
}

/** A row of tick marks, dashed in CSS. A line, not a repeating-linear-gradient(): see-through, that stops a new browser for a third of a second. */
export const Ticks = () => <svg className="ticks" aria-hidden><path d="M0 0H999" /></svg>

export const Triangles = ({ n = 6 }: { n?: number }) => (
  <svg className="tris" width={n * 11 + 6} height={11} aria-hidden>{Array.from({ length: n }, (_, i) => <path key={i} className="tri" d={i % 2 ? `M${i * 11 + 1} 1h13l-6.500 9z` : `M${i * 11 + 1} 10h13l-6.500 -9z`} style={{ '--i': i } as CSSProperties} />)}</svg>
)
