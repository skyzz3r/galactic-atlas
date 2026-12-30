/** Encodes one frame after another, away from the page. */
import { png } from './png.ts'
import { prores, type Profile } from './prores.ts'

export type Job = {
  kind: 'png' | 'prores'
  pixels: Uint8Array | Uint16Array
  w: number; h: number
  alpha: boolean
  profile?: Profile
  fps: number
  /** Rows come bottom first, as WebGL reads them: turn them over. */
  flip: boolean
  /** The pixels are half floats from 0 to 1. */
  half?: boolean
}

function turn(px: Uint8Array | Uint16Array, line: number, h: number) {
  const row = px.slice(0, line)
  for (let a = 0, b = (h - 1) * line; a < b; a += line, b -= line) { row.set(px.subarray(a, a + line)); px.copyWithin(a, b, b + line); px.set(row, b) }
}

onmessage = async ({ data: { kind, pixels, w, h, alpha, profile = 'ap4h', fps, flip, half } }: MessageEvent<Job>) => {
  try {
    if (flip) turn(pixels, w * 4, h)
    const data = kind === 'png' ? await png(pixels, w, h, alpha, half) : prores(pixels, w, h, { profile, alpha, fps, half })
    postMessage({ data }, { transfer: [data.buffer] })
  } catch (e) { postMessage({ error: String(e) }) }
}
