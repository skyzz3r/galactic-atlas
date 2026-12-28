/** Web images from the renders of scripts/blender/logo.py. Argument: the folder they are in. */
import sharp from 'sharp'
const dir = process.argv[2] ?? 'scripts/blender/out'
await sharp(`${dir}/base.png`).webp({ quality: 88, alphaQuality: 95 }).toFile('public/img/logo-metal.webp')
await sharp(`${dir}/base.png`).resize(654).webp({ quality: 90, alphaQuality: 95 }).toFile('public/img/logo.webp')
// Three lamps in one picture: red is the one on the left, green below, blue on the right.
const grey = await Promise.all(['left', 'below', 'right'].map((n) => sharp(`${dir}/${n}.png`).flatten({ background: '#000' }).resize(1536).greyscale().raw().toBuffer({ resolveWithObject: true })))
const { width, height } = grey[0].info, rgb = Buffer.alloc(width * height * 3)
grey.forEach(({ data }, c) => { for (let i = 0; i < width * height; i++) rgb[i * 3 + c] = data[i] })
// The glow of what burns brightest, for laying over the badge. It reaches 150 units past it on every side (GLOW in src/ui/Wordmark.tsx).
{
  const { data, info } = await sharp(`${dir}/base.png`).raw().toBuffer({ resolveWithObject: true }), k = 0.5, u = info.width / 1551.3, E = 150, w = Math.round(1851.3 * k), h = Math.round((info.height / u + 2 * E) * k), hot = new Float32Array(w * h)
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const i = (y * info.width + x) * 4, l = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]
    if (l > 222) hot[Math.floor((y / u + E) * k) * w + Math.floor((x / u + E) * k)] += (((l - 222) / 33) ** 2 * data[i + 3]) / 255 * (k / u) ** 2
  }
  /** Gaussian blur, `sx` by `sy` drawing units. */
  const blur = (src, sx, sy) => [[sx * k, 1, w], [sy * k, w, h]].reduce((a, [s, step, n]) => {
    const r = Math.ceil(s * 3), kernel = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s))), sum = kernel.reduce((p, q) => p + q), out = new Float32Array(w * h)
    for (let i = 0; i < a.length; i++) { const at = step === 1 ? i % w : Math.floor(i / w); let v = 0; for (let j = Math.max(-r, -at); j <= Math.min(r, n - 1 - at); j++) v += a[i + j * step] * kernel[j + r]; out[i] = v / sum }
    return out
  }, src)
  // Close in it is nearly white; further out it is the orange of the metal; and a thin flare lies across it.
  const layers = [[blur(hot, 4, 4), 1.6, [1, 0.9, 0.72]], [blur(hot, 14, 14), 6.5, [1, 0.72, 0.42]], [blur(hot, 42, 42), 13, [1, 0.55, 0.24]], [blur(hot, 60, 2.2), 7, [1, 0.8, 0.55]]], glow = Buffer.alloc(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    const c = [0, 1, 2].map((ch) => 1 - Math.exp(-layers.reduce((s, [a, gain, tint]) => s + a[i] * gain * tint[ch], 0))), m = Math.max(...c, 1 / 255)
    c.forEach((v, ch) => { glow[i * 4 + ch] = (255 * v) / m }); glow[i * 4 + 3] = 255 * m
  }
  await sharp(glow, { raw: { width: w, height: h, channels: 4 } }).webp({ quality: 82, alphaQuality: 90 }).toFile('public/img/logo-glow.webp')
}
await sharp(rgb, { raw: { width, height, channels: 3 } }).webp({ quality: 86, smartSubsample: true }).toFile('public/img/logo-lamps.webp')
