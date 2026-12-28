/**
 * Packs the shapes in a model with Draco, a tenth of the size, for public/draco to unpack.
 * Its pictures are carried over byte for byte. A model already packed is left alone.
 *
 *   node scripts/pack.mjs stations cruiser drifter yard
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInThisContext } from 'node:vm'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), DRACO = dirname(fileURLToPath(import.meta.resolve('three/examples/jsm/libs/draco/gltf/draco_encoder.js')))
// three ships them as browser scripts: run as such, each leaves its module behind.
globalThis.require = createRequire(import.meta.url); globalThis.__dirname = DRACO
const module = (kind) => runInThisContext(`${readFileSync(join(DRACO, `draco_${kind.toLowerCase()}.js`), 'utf8')};Draco${kind}Module`)()
const D = module('Encoder'), U = await module('Decoder')
const WIDE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, KIND = { 5121: [Uint8Array, 'AddUInt8Attribute'], 5123: [Uint16Array, 'AddUInt16Attribute'], 5125: [Uint32Array], 5126: [Float32Array, 'AddFloatAttribute'] }
/** Bits kept: a 65,000th of a ship's length in place, so nothing moves by a tenth of a pixel at any distance. */
const BITS = { POSITION: 16, NORMAL: 12, TEX_COORD: 14 }

for (const name of process.argv.slice(2)) {
  const file = join(ROOT, 'public', 'models', `${name}.glb`), b = readFileSync(file), n = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n)
  if (g.extensionsUsed?.includes('KHR_draco_mesh_compression')) { console.log(`${name}: packed already`); continue }
  const part = (i) => { const v = g.bufferViews[i], o = v.byteOffset ?? 0; return bin.subarray(o, o + v.byteLength) }
  const read = (i) => { const a = g.accessors[i], T = KIND[a.componentType][0], v = part(a.bufferView), k = WIDE[a.type]; if (g.bufferViews[a.bufferView].byteStride) throw new Error('interleaved'); const o = v.byteOffset + (a.byteOffset ?? 0); return new T(v.buffer.slice(o, o + a.count * k * T.BYTES_PER_ELEMENT)) }
  const out = [], views = [], accessors = [], add = (d) => { views.push({ buffer: 0, byteOffset: out.reduce((s, x) => s + x.length, 0), byteLength: d.length }); out.push(d, Buffer.alloc(-d.length & 3)); return views.length - 1 }
  // Blender's own first cube came along with some.
  const nodes = g.nodes.filter((x) => x.name !== 'Cube'), meshes = nodes.map((x) => g.meshes[x.mesh])
  for (const p of meshes.flatMap((m) => m.primitives)) {
    const e = new D.Encoder(), mb = new D.MeshBuilder(), mesh = new D.Mesh(), idx = read(p.indices), ids = {}
    mb.AddFacesToMesh(mesh, idx.length / 3, Uint32Array.from(idx))
    for (const [k, i] of Object.entries(p.attributes)) { const a = g.accessors[i], what = k.startsWith('TEX') ? 'TEX_COORD' : k.replace(/_\d/, ''); ids[k] = mb[KIND[a.componentType][1]](mesh, D[what], a.count, WIDE[a.type], read(i)); if (BITS[what]) e.SetAttributeQuantization(D[what], BITS[what]) }
    e.SetSpeedOptions(0, 5); e.SetEncodingMethod(D.MESH_EDGEBREAKER_ENCODING)
    const to = new D.DracoInt8Array(), size = e.EncodeMeshToDracoBuffer(mesh, to), d = Buffer.alloc(size); for (let i = 0; i < size; i++) d[i] = to.GetValue(i)
    if (!size) throw new Error(`${name}: could not pack`)
    // How many points it comes back with, for the file has to say.
    const u = new U.Decoder(), back = new U.Mesh(); u.DecodeArrayToMesh(d, size, back)
    const make = (i, count) => { const { bufferView, byteOffset, ...a } = g.accessors[i]; accessors.push({ ...a, count }); return accessors.length - 1 }
    p.indices = make(p.indices, back.num_faces() * 3); for (const k in p.attributes) p.attributes[k] = make(p.attributes[k], back.num_points())
    p.extensions = { ...p.extensions, KHR_draco_mesh_compression: { bufferView: add(d), attributes: ids } }
    for (const x of [to, mesh, mb, e]) D.destroy(x)
    U.destroy(back); U.destroy(u)
  }
  for (const im of g.images ?? []) im.bufferView = add(part(im.bufferView))
  nodes.forEach((x, i) => { x.mesh = i })
  const need = ['KHR_draco_mesh_compression'], body = Buffer.concat(out)
  Object.assign(g, { scene: 0, nodes, meshes, accessors, bufferViews: views, buffers: [{ byteLength: body.length }], scenes: [{ ...g.scenes[0], nodes: nodes.map((_, i) => i) }], extensionsUsed: [...(g.extensionsUsed ?? []), ...need], extensionsRequired: [...(g.extensionsRequired ?? []), ...need] })
  let j = Buffer.from(JSON.stringify(g)); j = Buffer.concat([j, Buffer.alloc(-j.length & 3, ' ')])
  const head = Buffer.alloc(20), mid = Buffer.alloc(8)
  head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + j.length + body.length, 8); head.writeUInt32LE(j.length, 12); head.write('JSON', 16); mid.writeUInt32LE(body.length); mid.write('BIN\0', 4)
  writeFileSync(file, Buffer.concat([head, j, mid, body]))
  console.log(`${name}: ${b.length >> 10} kB to ${(28 + j.length + body.length) >> 10} kB`)
}
