import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { Planet } from '../types.ts'
import type { Galaxy } from '../galaxy/scene.ts'
import type { Exit } from '../data/network.ts'
import { Decode } from './parts.tsx'

type Props = { list: { exit: Exit; to: Planet }[]; galaxy: Galaxy | null; onGo: (p: Planet) => void }

/**
 * The next worlds along each lane, named on the lane itself.
 * The scene places them every frame; this only owns the buttons. They come after the
 * screens have been built (Wings.tsx), so that arriving does not take one long frame.
 */
export default function Exits({ list, galaxy, onGo }: Props) {
  const box = useRef<HTMLDivElement>(null), [up, setUp] = useState(false)
  useEffect(() => { const t = setTimeout(() => setUp(true), 200); return () => clearTimeout(t) }, [])
  useLayoutEffect(() => {
    if (!up) return
    const els = [...(box.current?.children ?? [])] as HTMLElement[]
    galaxy?.setExits(list.map((w, i) => ({ exit: w.exit, id: w.to.id, el: els[i] })))
    return () => galaxy?.setExits([])
  }, [list, galaxy, up])
  if (!up) return null
  return (
    <div className="exits" ref={box} role="group" aria-label="One jump away">
      {list.map((w, i) => (
        <button key={w.to.id} style={{ visibility: 'hidden', '--i': i } as CSSProperties} onClick={() => onGo(w.to)}>
          <span><Decode text={w.to.name} delay={720 + i * 90} step={22} /></span>
        </button>
      ))}
    </div>
  )
}
