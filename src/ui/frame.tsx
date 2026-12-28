import { useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'

/**
 * The hull everything is mounted in: stepped, notched outlines, drawn to fit.
 *
 * Each shape is computed from the real size of what it surrounds, so a notch is the
 * same notch on a key and on a screen, and every outline is one stroke that can be
 * plotted on from nothing.
 */
type Pt = [number, number, number?]

/** A polygon with softened corners; a point may carry its own radius. */
export function trace(p: Pt[], r = 3, closed = true) {
  const n = p.length
  let d = ''
  for (let i = 0; i < n; i++) {
    const c = p[i]
    if (!closed && (i === 0 || i === n - 1)) { d += `${i ? 'L' : 'M'}${c[0].toFixed(1)} ${c[1].toFixed(1)}`; continue }
    const a = p[(i + n - 1) % n], b = p[(i + 1) % n], la = Math.hypot(a[0] - c[0], a[1] - c[1]) || 1, lb = Math.hypot(b[0] - c[0], b[1] - c[1]) || 1, k = Math.min(c[2] ?? r, la / 2, lb / 2)
    const s = [c[0] + ((a[0] - c[0]) * k) / la, c[1] + ((a[1] - c[1]) * k) / la], e = [c[0] + ((b[0] - c[0]) * k) / lb, c[1] + ((b[1] - c[1]) * k) / lb]
    d += `${i ? 'L' : 'M'}${s[0].toFixed(1)} ${s[1].toFixed(1)}Q${c[0].toFixed(1)} ${c[1].toFixed(1)} ${e[0].toFixed(1)} ${e[1].toFixed(1)}`
  }
  return d + (closed ? 'Z' : '')
}

type Cut = { line: string; heavy?: string }
export type ShapeName = keyof typeof SHAPES
const SHAPES = {
  /** A databank tile: index tab, long left step, one great round corner. */
  slab: (w: number, h: number): Cut => {
    const t = 28, y0 = h * 0.40, y1 = h * 0.74
    return {
      line: trace([[0, 0], [104, 0], [104 + t, t], [w - 16, t], [w, t + 16], [w, h, 46], [16, h], [0, h - 16], [0, y1], [7, y1 - 7], [7, y0], [0, y0 - 7]]),
      heavy: `M2.5 ${y1 - 14}V${y0 + 6}`,
    }
  },
  /** A readout screen: stepped on every side, with a tray let into its foot. */
  screen: (w: number, h: number): Cut => {
    const c = 13, f = 15
    return {
      line: trace([[c, 0], [w * 0.36, 0], [w * 0.36 + 7, 7], [w * 0.66, 7], [w * 0.66 + 7, 0], [w - c, 0], [w, c], [w, h * 0.4], [w - 7, h * 0.4 + 7], [w - 7, h * 0.7], [w, h * 0.7 + 7], [w, h - f - c], [w - c, h - f], [w * 0.76, h - f], [w * 0.76 - f, h], [w * 0.3, h], [w * 0.3 - f, h - f], [c, h - f], [0, h - f - c], [0, h * 0.56], [6, h * 0.56 - 6], [6, h * 0.3], [0, h * 0.3 - 6], [0, c]]),
      heavy: `M0 ${Math.min(84, h * 0.24)}V${c}L${c} 0H${w * 0.26}M${w} ${h * 0.82}V${h - f - c}L${w - c} ${h - f}H${w * 0.83}`,
    }
  },
  /** The console's chassis, raised in the middle over the main control. */
  chassis: (w: number, h: number): Cut => ({
    line: trace([[22, 9], [w * 0.29, 9], [w * 0.29 + 9, 0], [w * 0.71 - 9, 0], [w * 0.71, 9], [w - 22, 9], [w, 31], [w, h - 13], [w - 13, h], [w * 0.62, h], [w * 0.62 - 6, h - 6], [w * 0.38 + 6, h - 6], [w * 0.38, h], [13, h], [0, h - 13], [0, 31]]),
    heavy: `M0 ${h - 26}V31L22 9H${w * 0.075}M${w} ${h - 26}V31L${w - 22} 9H${w * 0.925}`,
  }),
  cap: (w: number, h: number): Cut => {
    const c = 10
    return { line: trace([[c, 0], [w, 0], [w, h - c], [w - c, h], [w * 0.64, h], [w * 0.64 - 4, h - 4], [w * 0.36 + 4, h - 4], [w * 0.36, h], [0, h], [0, c]], 2) }
  },
  /** A track that points the way it runs. */
  arrow: (w: number, h: number): Cut => {
    const n = h * 0.44
    return { line: trace([[0, 0], [w - n, 0], [w, h / 2], [w - n, h], [0, h], [0, h * 0.74], [4, h * 0.74 - 4], [4, h * 0.26 + 4], [0, h * 0.26]], 2) }
  },
  tab: (w: number, h: number): Cut => ({ line: trace([[0, 0], [w - h * 0.5, 0], [w, h * 0.5], [w, h], [12, h], [0, h - 12]], 2) }),
}

export function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null), [box, set] = useState<[number, number]>([0, 0])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // offsetWidth, not the client rect: a frame must not chase its own transitions.
    const read = () => set((b) => (b[0] === el.offsetWidth && b[1] === el.offsetHeight ? b : [el.offsetWidth, el.offsetHeight]))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, box] as const
}

/** The big shapes glow: a haze and fine rows of light inside, and a spill off the edges, most from the heavy parts. */
const LIT: ShapeName[] = ['slab', 'screen', 'chassis']
/** What they are filled with. On the page once; the pictures are from scripts/holo-images.mjs. */
export const Holo = () => (
  <svg className="holo" width="0" height="0" aria-hidden>
    <pattern id="rows" width="8" height="3" patternUnits="userSpaceOnUse"><path d="M0 0.5H8" stroke="#bfe4ff" strokeOpacity="0.085" shapeRendering="crispEdges" /></pattern>
    {['ice', 'gold'].map((n) => <pattern key={n} id={`haze-${n}`} width="1" height="1" patternContentUnits="objectBoundingBox"><image href={`/img/haze-${n}.webp`} width="1" height="1" preserveAspectRatio="none" /></pattern>)}
  </svg>
)

/** Fills its positioned parent. The parent's data-open decides whether it is drawn. */
export function Frame({ shape, children }: { shape: ShapeName; children?: ReactNode }) {
  const [ref, [w, h]] = useBox<HTMLSpanElement>()
  const c = w > 8 && h > 8 ? SHAPES[shape](w, h) : null
  return (
    <span className={`frame ${shape}`} ref={ref} aria-hidden>
      {c && (
        <svg width={w} height={h}>
          <path className="fill" d={c.line} />
          {LIT.includes(shape) && <g className="light"><path d={c.line} fill={`url(#haze-${shape === 'slab' ? 'gold' : 'ice'})`} /><path d={c.line} fill="url(#rows)" /><path className="spill" d={c.line} /><path className="spill far" d={c.line} />{c.heavy && <><path className="spill hot" d={c.heavy} /><path className="spill hot far" d={c.heavy} /></>}</g>}
          <path className="line" d={c.line} pathLength={1} />
          {c.heavy && <path className="heavy" d={c.heavy} />}
          {children}
        </svg>
      )}
    </span>
  )
}

type KeyProps = ButtonHTMLAttributes<HTMLButtonElement> & { icon?: ReactNode; label: string; hint?: string; lamps?: boolean }
/** A console key: notched cap, a row of lamps, and light that floods up from its foot. */
export function Key({ icon, label, hint, lamps = true, className = '', ...rest }: KeyProps) {
  return (
    <button className={`key ${className}`} {...rest}>
      <Frame shape="cap" />
      <span className="face">{icon && <svg viewBox="0 0 18 18" aria-hidden>{icon}</svg>}<span>{label}</span>{hint && <kbd>{hint}</kbd>}</span>
      {lamps && <span className="lamps" aria-hidden>{[0, 1, 2, 3].map((i) => <i key={i} className="lamp" />)}</span>}
    </button>
  )
}
