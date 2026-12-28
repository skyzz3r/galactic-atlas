/** Shrink the two bridge renders (scripts/blender/bridge.py) for the app, keeping their clear windows. */
import sharp from 'sharp'
for (const f of ['bridge', 'bridge-jump']) await sharp(`scripts/blender/out/${f}.png`).resize({ width: 2400 }).webp({ quality: 82, alphaQuality: 90 }).toFile(`public/img/${f}.webp`)
// The shadow on the shelf: an oval 48% wide and 84% high about (50%, 62%), solid to 62% of the way out, then fading.
const W = 512, H = 128, shade = Buffer.alloc(W * H * 4)
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) shade.set([2, 3, 5, Math.round(240 * Math.min(1, Math.max(0, (1 - Math.hypot(((x + 0.5) / W - 0.5) / 0.48, ((y + 0.5) / H - 0.62) / 0.84)) / 0.38)))], (y * W + x) * 4)
await sharp(shade, { raw: { width: W, height: H, channels: 4 } }).webp({ lossless: true, exact: true }).toFile('public/img/shade.webp')
const a = await sharp('public/img/bridge.webp').flatten({ background: '#234' }).resize(900).png().toBuffer(), b = await sharp('public/img/bridge-jump.webp').flatten({ background: '#234' }).resize(900).png().toBuffer()
if (process.argv[2]) await sharp({ create: { width: 900, height: 1014, channels: 3, background: '#000' } }).composite([{ input: a, left: 0, top: 0 }, { input: b, left: 0, top: 508 }]).png().toFile(process.argv[2])
