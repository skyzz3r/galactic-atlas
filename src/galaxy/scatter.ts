/** Throws the disc's stars down in proportion to the light of its picture. A worker, for it takes a tenth of a second. */

/** `d` is that picture, N by N, RGBA; `tint` the colours of stars, from amber to blue. */
export type Ask = { d: Uint8ClampedArray; N: number; half: number; core: [number, number, number]; count: number; tint: [number, number, number][] }

onmessage = ({ data: { d, N, half, core, count, tint } }: MessageEvent<Ask>) => {
  const cdf = new Float64Array(N * N), p = new Float32Array(count * 3), c = new Float32Array(count * 4); let s = 0
  for (let i = 0; i < N * N; i++) { const l = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 765; s += l * Math.sqrt(l); cdf[i] = s }
  for (let k = 0; k < count; k++) {
    const u = Math.random() * s; let a = 0, b = N * N - 1
    while (a < b) { const m = (a + b) >> 1; if (cdf[m] < u) a = m + 1; else b = m }
    const x = (((a % N) + Math.random()) / N - 0.5) * 2 * half, z = ((((a / N) | 0) + Math.random()) / N - 0.5) * 2 * half, r = Math.hypot(x, z) / 106
    const h = 0.7 + 0.9 * r + 6 * Math.exp(-r * r * 52), y = -Math.log(1 - Math.random() * 0.999) * h * (Math.random() < 0.5 ? -1 : 1) * 0.75
    const blue = d[a * 4 + 2] / (d[a * 4] + d[a * 4 + 2] + 1), t = tint[Math.max(0, Math.min(5, Math.floor((blue - 0.42) * 14 + Math.random() * 3.4)))], m = 0.22 + 1.5 * Math.pow(Math.random(), 7)
    p.set([core[0] + x, y, core[2] + z], k * 3); c.set([t[0] * m, t[1] * m, t[2] * m, 0.018 + 0.055 * Math.pow(Math.random(), 6)], k * 4)
  }
  postMessage([p, c], { transfer: [p.buffer, c.buffer] })
}
