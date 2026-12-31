/** Projects and the pictures, sounds and fonts they use, kept in this browser; and as one file that can be moved elsewhere. */
import { get, set, drop } from '../data/store.ts'
import { read, STYLE, uid, type Project } from './model.ts'

export type Entry = { id: string; name: string; at: number; dur: number; w: number; h: number; thumb?: string }
const INDEX = 'studio:index', P = (id: string) => `studio:project:${id}`, A = (id: string) => `studio:asset:${id}`

export const entries = async (): Promise<Entry[]> => { try { return ((await get<Entry[]>(INDEX)) ?? []).sort((a, b) => b.at - a.at) } catch { return [] } }
/** One write at a time, or two saves at once would each put back the other's old list. */
let turn: Promise<unknown> = Promise.resolve()
const after = <T,>(f: () => Promise<T>) => { const r = turn.then(f); turn = r.catch(() => {}); return r }
export const save = (p: Project, thumb?: string) => after(async () => {
  await set(P(p.id), p)
  const all = await entries(), was = all.find((e) => e.id === p.id)
  await set(INDEX, [{ id: p.id, name: p.name, at: Date.now(), dur: p.dur, w: p.w, h: p.h, thumb: thumb ?? was?.thumb }, ...all.filter((e) => e.id !== p.id)])
})
export const load = async (id: string) => { const p = await get<unknown>(P(id)); return p ? read(p) : null }
export const remove = (id: string) => after(async () => { await drop(P(id)); await set(INDEX, (await entries()).filter((e) => e.id !== id)) })

/** The last project made about each thing on the map, so that opening the studio there again goes on with it. */
const LAST = 'studio-last', lasts = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(LAST) ?? '{}') as Record<string, string> } catch { return {} } }
export const lastOf = (about: string) => lasts()[about]
export function remember(about: string, id: string) { try { localStorage.setItem(LAST, JSON.stringify({ ...lasts(), [about]: id })) } catch { /* it will start afresh */ } }

export const isOwn = (src: string) => /^[a-z0-9]{6,12}$/.test(src)
export async function keep(file: Blob): Promise<string> { const id = uid(); await set(A(id), file); return id }
export const asset = (id: string) => get<Blob>(A(id)).catch(() => undefined)
/** Every asset a project mentions. */
export const assetsOf = (p: Project) => [...new Set([...p.sounds.map((s) => s.src), ...(p.style.lut ? [p.style.lut] : []), ...p.layers.flatMap((l) => [l.p.src, ...(typeof l.p.font === 'string' && l.p.font.startsWith('own:') ? [l.p.font.split(':')[1]] : [])])].filter((x): x is string => typeof x === 'string' && isOwn(x)))]

// -- as a link: all of it is in the address after the #, which a browser never sends anywhere ----------

const LINK = '#studio=', MOST = 4 << 20
export const isLink = (hash: string) => hash.startsWith(LINK)
/** The part of the address that holds a project. The visitor's own files are too large for one and stay behind. */
export async function toLink(p: Project): Promise<string> {
  const style = Object.fromEntries(Object.entries(p.style).filter(([k, v]) => k !== 'lut' && JSON.stringify(v) !== JSON.stringify(STYLE[k as keyof typeof STYLE])))
  const layers = p.layers.map(({ id: _, name, p: f, ...l }) => ({ ...l, ...(name ? { name } : {}), p: Object.fromEntries(Object.entries(f).filter(([k, v]) => !(k === 'src' && isOwn(String(v))) && !(k === 'font' && String(v).startsWith('own:')))) }))
  const { id: _, sounds: __, ...rest } = p, text = JSON.stringify({ ...rest, style, layers }, (_k, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v))
  const b = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
  let s = ''
  for (const x of b) s += String.fromCharCode(x)
  return LINK + btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
/** Read one back, as a project of its own. */
export async function fromLink(hash: string): Promise<Project> {
  let raw: unknown
  try {
    const s = atob(/^[\w-]+/.exec(hash.slice(LINK.length))![0].replaceAll('-', '+').replaceAll('_', '/')), from = new Blob([Uint8Array.from(s, (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts: Uint8Array<ArrayBuffer>[] = []
    // A few bytes can unpack to gigabytes.
    for (let n = 0; ;) { const { done, value } = await from.read(); if (done) break; if ((n += value.length) > MOST) { void from.cancel(); throw new Error('too large') } parts.push(value) }
    raw = JSON.parse(await new Blob(parts).text())
  } catch { throw new Error('This link is broken or was cut short. Ask for it again, or for the project as a file.') }
  return { ...read(raw), id: uid() }
}

const url = (b: Blob) => new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result as string); r.onerror = () => fail(r.error); r.readAsDataURL(b) })
/** The project with everything in it, as a file. */
export async function pack(p: Project): Promise<Blob> {
  const assets: Record<string, string> = {}
  for (const id of assetsOf(p)) { const b = await asset(id); if (b) assets[id] = await url(b) }
  return new Blob([JSON.stringify({ app: 'galactic-atlas-studio', project: p, assets })], { type: 'application/json' })
}
/** Read such a file back in, as a project of its own. */
export async function unpack(file: Blob): Promise<Project> {
  let raw: { project?: unknown; assets?: Record<string, string> }
  try { raw = JSON.parse(await file.text()) } catch { throw new Error('This file is not a studio project.') }
  const p = read(raw?.project)
  for (const [id, data] of Object.entries(raw.assets ?? {})) if (isOwn(id) && typeof data === 'string' && data.startsWith('data:')) await set(A(id), await (await fetch(data)).blob())
  return { ...p, id: uid() }
}
