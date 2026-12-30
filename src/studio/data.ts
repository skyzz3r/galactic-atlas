/** What an editor can use besides the picture: where things are in every frame, what the camera did, and the words as subtitles. */
import { cutBetween } from './camera.ts'
import { titleOf, val, type Project, type Spot } from './model.ts'
import type { Stage } from './stage.ts'

/** Worlds that a project has something on: those are worth tracking. */
export function tracked(p: Project, more: number | null): number[] {
  const out = new Set<number>()
  for (const l of p.layers) for (const k of ['at', 'a', 'b']) { const s = l.p[k] as Spot | null | undefined; if (s && 'id' in s) out.add(s.id) }
  for (const k of p.cam) if (k.on != null) out.add(k.on)
  if (more !== null) out.add(more)
  return [...out]
}
type Path = { id: number; name: string; at: ({ x: number; y: number; r: number } | null)[] }
export function follow(s: Stage, p: Project, ids: number[], w: number, fps: number, from: number, to: number): Path[] {
  const n = Math.max(1, Math.round((to - from) * fps)), out: Path[] = ids.map((id) => ({ id, name: s.atlas.world(id)?.name ?? String(id), at: [] })), size = w / s.W
  for (let i = 0; i < n; i++) {
    const k = s.look(p, from + i / fps)
    for (const o of out) { const q = s.parts.at.get(o.id)!, v = k.tunnel > 0 || k.streak > 0.1 ? null : s.see(q.x, 0, q.z); o.at.push(v && { x: v.x * size, y: v.y * size, r: s.across(p, o.id, v.d) * size }) }
  }
  return out
}
const n3 = (v: number) => +v.toFixed(3)
/** Text to paste on a layer in After Effects: its position, frame by frame. */
export const afterEffects = (o: Path, w: number, h: number, fps: number) => ['Adobe After Effects 8.0 Keyframe Data', '', `\tUnits Per Second\t${fps}`, `\tSource Width\t${w}`, `\tSource Height\t${h}`, '\tSource Pixel Aspect Ratio\t1', '\tComp Pixel Aspect Ratio\t1', '', 'Transform\tPosition', '\tFrame\tX pixels\tY pixels\tZ pixels', ...o.at.flatMap((v, i) => (v ? [`\t${i}\t${n3(v.x)}\t${n3(v.y)}\t0`] : [])), '', '', 'End of Keyframe Data', ''].join('\r\n')
export const table = (all: Path[], fps: number, from: number) => ['world,frame,seconds,x,y,radius,on screen', ...all.flatMap((o) => o.at.map((v, i) => `"${o.name.replace(/"/g, '""')}",${i},${n3(from + i / fps)},${v ? `${n3(v.x)},${n3(v.y)},${n3(v.r)},yes` : ',,,no'}`))].join('\n')
export function camera(s: Stage, p: Project, fps: number, from: number, to: number) {
  const n = Math.max(1, Math.round((to - from) * fps))
  return JSON.stringify({ about: 'One entry a frame. Right-handed scene units, y up; one unit is 500 light years, x runs east and z south on the map. fov is vertical, roll in degrees, shift a share of the frame.', fps, width: p.w, height: p.h, frames: Array.from({ length: n }, (_, i) => { const t = from + i / fps, k = s.look(p, t); return { t: n3(t), eye: k.eye.map((v) => +v.toFixed(5)), at: k.at.map((v) => +v.toFixed(5)), fov: n3(k.fov), roll: n3(k.roll), shift: k.shift.map((v) => +v.toFixed(5)), cut: i > 0 && cutBetween(p, t - 1 / fps, t) } }) }, null, 1)
}
const stamp = (t: number) => { const ms = Math.round(t * 1000), z = (v: number, n = 2) => String(v).padStart(n, '0'); return `${z(Math.floor(ms / 3600000))}:${z(Math.floor(ms / 60000) % 60)}:${z(Math.floor(ms / 1000) % 60)},${z(ms % 1000, 3)}` }
/** Every title and callout as an .srt file. */
export function subtitles(p: Project, from: number, to: number, world: (id: number) => string | undefined): string {
  const says = p.layers.filter((l) => !l.off && l.end > from && l.start < to && ['text', 'pin', 'card', 'number', 'crawl'].includes(l.type)).map((l) => ({ a: Math.max(l.start, from) - from, b: Math.min(l.end, to) - from, s: l.type === 'number' ? `${val(l, 'before', l.start)}${(val(l, 'to', l.start) as number).toLocaleString('en-US')}${val(l, 'after', l.start)} ${val(l, 'note', l.start)}`.trim() : l.type === 'text' || l.type === 'crawl' ? String(val(l, 'text', l.start)) : titleOf(l, world).replace(/^\w+: /, '') })).filter((x) => x.s.trim()).sort((x, y) => x.a - y.a)
  return says.map((x, i) => `${i + 1}\n${stamp(x.a)} --> ${stamp(x.b)}\n${x.s}\n`).join('\n')
}
