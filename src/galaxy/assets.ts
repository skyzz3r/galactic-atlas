/**
 * Models and pictures on their way in, without ever stopping the page.
 * Pictures are decoded off to the side, then sent to the graphics card in strips: a whole one takes up to a tenth of a second.
 */
import * as THREE from 'three'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

export const models = new GLTFLoader().setPath(`${import.meta.env.BASE_URL}models/`).setDRACOLoader(new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`).setWorkerLimit(1))

/** A picture from public/, ready to send. */
export async function picture(file: string, srgb = false) {
  const r = await fetch(import.meta.env.BASE_URL + file)
  if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`)
  // Not r.blob(): on a file index.html preloads that is still on its way, Edge and Chrome fail it.
  const blob = new Blob([await r.arrayBuffer()]), w = new Worker(new URL('./decode.ts', import.meta.url), { type: 'module' })
  const image = await new Promise<ImageBitmap | null>((done) => { w.onmessage = (e) => done(e.data); w.onerror = () => done(null); w.postMessage(blob) })
  w.terminate()
  if (!image) throw new Error(`${file}: not a picture`)
  const t = new THREE.Texture(image)
  // Turned over while it was decoded: the card cannot do that to a bitmap.
  t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true
  return { t, blob }
}

/**
 * Without questions to the card: each waits until it has done all it was given, ten milliseconds or more.
 * three asks what the unpacking settings were, to put them back (they are always zero), and in what type a target can be read, which for half floats it then ignores.
 */
export function unasked<T>(r: THREE.WebGLRenderer, work: () => T): T {
  const gl = r.getContext() as { getParameter?: unknown }
  gl.getParameter = () => 0
  try { return work() } finally { delete gl.getParameter }
}

/** Pixels in a strip: about two milliseconds. */
const STRIP = 1 << 19
/** `turn` settles when the next strip may go; false if nobody wants it any more. */
export async function send(r: THREE.WebGLRenderer, t: THREE.Texture, turn: () => Promise<boolean>) {
  const { width: w, height: h } = t.image as ImageBitmap, rows = Math.max(1, Math.floor(STRIP / w)), from = new THREE.Texture(t.image), mips = t.generateMipmaps && t.minFilter !== THREE.LinearFilter && t.minFilter !== THREE.NearestFilter, box = new THREE.Box2(), at = new THREE.Vector2()
  if (!(await turn())) return
  // Without its data only the room for it is made. Given a list of sizes, three makes room for as many; told to make them itself, it would do so at once, out of nothing.
  if (mips) t.mipmaps = Array(Math.floor(Math.log2(Math.max(w, h))) + 1).fill(t.image)
  t.source.dataReady = false; r.initTexture(t); t.source.dataReady = true
  t.mipmaps = []
  for (let y = 0; y < h; y += rows) {
    if (!(await turn())) break
    // The smaller sizes are made from the whole of it, so with the last strip.
    t.generateMipmaps = mips && y + rows >= h
    unasked(r, () => r.copyTextureToTexture(from, t, box.set(at.set(0, y), new THREE.Vector2(w, Math.min(h, y + rows))), at))
  }
  t.generateMipmaps = mips
}
