/**
 * What the file writers make, read back by ffmpeg: node --experimental-strip-types src/studio/export/test.mjs
 * With "speed" as an argument it only measures how long a frame takes.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Worker as Thread } from 'node:worker_threads'
import { inflateSync } from 'node:zlib'
import { avcc, Mp4 } from './mp4.ts'
import { png } from './png.ts'
import { Pool } from './pool.ts'
import { prores } from './prores.ts'
import { disk, folder, memory } from './sink.ts'
import { Webm } from './webm.ts'
import { crc, Zip } from './zip.ts'

// Firefox tells its parameter sets with the first byte twice; the frame has them right.
{
  const hex = (s) => Uint8Array.from(s.split(' '), (x) => parseInt(x, 16)), sps = '67 64 0 28 ac 2c', pps = '68 ce 3c 30'
  const frame = hex(`0 0 0 2 9 10 0 0 0 6 ${sps} 0 0 0 4 ${pps} 0 0 0 2 65 1`), right = hex(`1 64 0 28 ff e1 0 6 ${sps} 1 0 4 ${pps} fd f8 f8 0`)
  assert.deepEqual(avcc(hex(`1 64 0 28 3 1 0 7 67 ${sps} 1 0 5 68 ${pps}`), frame), right)
  assert.equal(avcc(right, frame), right)
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'export-test-')).replaceAll('\\', '/')
const at = (name) => `${dir}/${name}`

// ---- Other programs, at most four at a time

let free = 4
const queue = []
async function run(program, args, input) {
  if (!free) await new Promise((r) => queue.push(r)); else free--
  try {
    return await new Promise((done, fail) => {
      const p = spawn(program, args), out = [], err = []
      p.stdout.on('data', (d) => out.push(d)); p.stderr.on('data', (d) => err.push(d))
      p.on('error', fail); p.on('close', (code) => { const e = Buffer.concat(err).toString().trim(); if (code) fail(new Error(`${program} ${args.join(' ')}\n${e.slice(0, 1500)}`)); else done({ out: Buffer.concat(out), err: e }) })
      p.stdin.on('error', () => {}); p.stdin.end(input)
    })
  } finally { const next = queue.shift(); if (next) next(); else free++ }
}
const ffmpeg = async (...args) => (await run('ffmpeg', ['-v', 'error', '-y', '-threads', '2', ...args])).out
const probe = async (file) => JSON.parse((await run('ffprobe', ['-v', 'error', '-count_packets', '-show_streams', '-show_format', '-of', 'json', at(file)])).out)
/** Everything can be decoded, and there is nothing to complain about. */
const silent = async (file) => assert.equal((await run('ffmpeg', ['-v', 'warning', '-threads', '2', '-i', at(file), '-f', 'null', '-'])).err, '', file)
/** The time and a hash of every picture. */
const frames = async (file, format, ...before) => (await ffmpeg(...before, '-i', at(file), '-map', '0:v', '-pix_fmt', format, '-fps_mode', 'passthrough', '-f', 'framemd5', '-')).toString().split('\n').filter((l) => l && l[0] !== '#').map((l) => { const c = l.split(',').map((s) => s.trim()); return `${c[2]} ${c[5]}` })
const sound = async (file) => ffmpeg('-i', at(file), '-map', '0:a', '-f', 's16le', '-')
/** Waits for every one before it tells of the first that failed, so that nothing is still at work on a file. */
const all = async (jobs) => { for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') throw r.reason }
const save = async (file, blob) => fs.writeFileSync(at(file), Buffer.from(await blob.arrayBuffer()))

// ---- Taking files apart, to put them together again

/** The boxes between two places of an MP4, by name; of several with one name, a list. */
function boxes(b, from = 0, to = b.length) {
  const out = {}
  while (from < to) {
    let size = b.readUInt32BE(from), start = from + 8
    const name = b.toString('latin1', from + 4, from + 8)
    if (size === 1) { size = Number(b.readBigUInt64BE(start)); start += 8 }
    ;(out[name] ??= []).push([start, from + size]); from += size
  }
  return out
}
/** All tracks of an MP4: what was given to the writer, as far as it can be seen. */
function unmp4(b) {
  const inside = (r, name) => boxes(b, ...r)[name]?.[0], u32s = (r, skip = 4) => { const out = []; for (let i = r[0] + skip; i + 4 <= r[1]; i += 4) out.push(b.readUInt32BE(i)); return out }
  const spread = (r) => { const v = u32s(r, 8), out = []; for (let i = 0; i < v.length; i += 2) for (let k = 0; k < v[i]; k++) out.push(v[i + 1]); return out }
  return boxes(b, ...boxes(b).moov[0]).trak.map((trak) => {
    const mdia = inside(trak, 'mdia'), stbl = inside(inside(mdia, 'minf'), 'stbl'), t = boxes(b, ...stbl), scale = b.readUInt32BE(inside(mdia, 'mdhd')[0] + 12), video = b.toString('latin1', inside(mdia, 'hdlr')[0] + 8, inside(mdia, 'hdlr')[0] + 12) === 'vide'
    const [codec, [entry]] = Object.entries(boxes(b, t.stsd[0][0] + 8, t.stsd[0][1]))[0], [one, , ...many] = u32s(t.stsz[0]), sizes = one ? Array(many.length).fill(one) : many
    const groups = u32s(t.stsc[0], 8), far = !!t.co64, places = far ? u32s(t.co64[0], 8).reduce((a, x, i, v) => (i & 1 ? [...a, v[i - 1] * 2 ** 32 + x] : a), []) : u32s(t.stco[0], 8)
    const steps = spread(t.stts[0]), late = t.ctts ? spread(t.ctts[0]) : [], keys = t.stss && new Set(u32s(t.stss[0], 8)), edits = inside(trak, 'edts')
    let k = 0
    const chunks = places.map((at, i) => { let g = 0; while (g + 3 < groups.length && groups[g + 3] <= i + 1) g += 3; return { at, n: groups[g + 1] } })
    const samples = codec === 'sowt' ? [] : chunks.flatMap(({ at, n }) => Array.from({ length: n }, () => { const data = new Uint8Array(b.subarray(at, at + sizes[k])); at += sizes[k]; return { data, step: steps[k], shift: (late[k] ?? 0) / steps[k], key: !keys || keys.has(++k) || (k = k, false), k: keys ? k : ++k } }))
    const extra = boxes(b, entry[0] + (video ? 78 : 28), entry[1]), raw = (r) => r && new Uint8Array(b.subarray(...r))
    let description = raw((extra.avcC ?? extra.hvcC ?? extra.av1C)?.[0])
    // The settings of AAC sit in the fifth kind of tag; those of Opus have their numbers the other way round.
    if (extra.esds) { const r = raw(extra.esds[0]); let i = 4; while (r[i] !== 5) { const tag = r[i++]; while (r[i++] > 127); i += tag === 3 ? 3 : 13 } let n = r[++i]; while (n > 127) n = r[++i]; description = r.slice(i + 1, i + 1 + n) }
    if (extra.dOps) { const d = raw(extra.dOps[0]); description = Uint8Array.from([...Buffer.from('OpusHead'), 1, d[1], d[3], d[2], d[7], d[6], d[5], d[4], d[9], d[8], d[10]]) }
    return { codec, scale, samples, chunks, description, extra, start: edits ? u32s(inside(edits, 'elst'), 8)[1] : 0, far }
  })
}
/** The elements between two places of a WebM file, as a list of [name, start, end]. */
function elements(b, from = 0, to = b.length) {
  const out = []
  while (from < to) {
    const a = Math.clz32(b[from]) - 23, id = b.readUIntBE(from, a), n = Math.clz32(b[from + a]) - 23
    let size = b[from + a] & ((1 << (8 - n)) - 1)
    for (let i = 1; i < n; i++) size = size * 256 + b[from + a + i]
    const start = from + a + n, end = Math.min(to, start + size)
    out.push([id, start, end, from]); from = end
  }
  return out
}
function unwebm(b) {
  const inside = (r, id) => elements(b, r[1], r[2]).filter((e) => e[0] === id), raw = (e) => e && new Uint8Array(b.subarray(e[1], e[2])), number = (e) => b.readUIntBE(e[1], e[2] - e[1])
  const segment = elements(b).find((e) => e[0] === 0x18538067), top = elements(b, segment[1], segment[2]), descriptions = {}, blocks = []
  for (const t of inside(top.find((e) => e[0] === 0x1654ae6b), 0xae)) descriptions[number(inside(t, 0xd7)[0])] = raw(inside(t, 0x63a2)[0])
  for (const c of top.filter((e) => e[0] === 0x1f43b675)) {
    const start = number(inside(c, 0xe7)[0])
    for (const e of elements(b, c[1], c[2])) if (e[0] === 0xa3 || e[0] === 0xa0) {
      const at = e[0] === 0xa3 ? e : inside(e, 0xa1)[0], more = e[0] === 0xa0 && inside(e, 0x75a1)[0]
      blocks.push({ track: b[at[1]] & 127, t: start + b.readInt16BE(at[1] + 1), key: e[0] === 0xa3 ? b[at[1] + 3] > 127 : !inside(e, 0xfb).length, data: new Uint8Array(b.subarray(at[1] + 4, at[2])), alpha: more ? raw(inside(inside(more, 0xa6)[0], 0xa5)[0]) : undefined })
    }
  }
  return { segment, top, descriptions, blocks, inside, number }
}

// ---- Pictures

/** Always the same noise. */
const dice = (s = 7) => () => (s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0, (s >>> 0) / 2 ** 32)
const PATCHES = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1], [0, 0, 0], [0.05, 0.05, 0.08], [1, 0.8, 0.2], [0.3, 0.6, 0.9]]
/** `kind`: a dark sky with noise and stars; coloured shapes as sharp as text; thin bright lines on black; flat patches of 64 by 64; noise and nothing else; the same with black below; one colour; a sky with the app's own film grain, which all colours share, and the same grain on black. */
function draw(kind, w, h, deep = false) {
  const px = new (deep ? Uint16Array : Uint8Array)(w * h * 4), most = deep ? 65535 : 255, r = dice()
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    let c = [0, 0, 0]
    if (kind === 'sky') {
      const g = Math.exp(-((x - w / 2) ** 2 + (y - h / 2) ** 2) / (w * w * 0.08)), n = () => ((r() - 0.5) * 2) / 255
      c = (x * 3 + y * 5) % 971 === 0 ? [0.9, 0.9, 1] : [0.02 + 0.16 * g + n(), 0.02 + 0.1 * g + n(), 0.04 + 0.22 * g + n()]
    } else if (kind === 'shapes') {
      // Lines of letters, strokes two pixels wide, over the middle of the picture.
      const cell = ((x >> 4) * 7 + (y >> 4) * 13) % 5, ink = (y >> 4) % 4 === 1 && x > w / 4 && x < (w * 3) / 4 && (((x >> 1) * 5 + (y >> 1) * 3) ^ ((x >> 3) * (y >> 3))) % 7 < 2
      c = ink ? [[1, 0.9, 0.6], [0.3, 0.8, 1], [1, 1, 1], [1, 0.4, 0.2], [0.6, 1, 0.5]][cell] : [0.02, 0.03, 0.06]
    } else if (kind === 'lines') {
      const d = Math.abs(((x * 2 + y * 3) % 211) - 105) / 3.6, e = Math.abs(Math.hypot(x - w / 2, y - h / 2) - h / 3), a = Math.max(0, 1 - d), b = Math.exp(-e * e)
      c = [0.3 * a + b, 0.8 * a + 0.7 * b, a + 0.2 * b]
    } else if (kind === 'patches') c = PATCHES[((x >> 6) + (y >> 6) * 3) % 8]
    else if (kind === 'flat') c = [0.2, 0.4, 0.6]
    else if (kind === 'film' || kind === 'dust') {
      const g = kind === 'film' ? Math.exp(-((x - w / 2) ** 2 + (y - h / 2) ** 2) / (w * w * 0.05)) : 0, n = (r() - 0.5) * 0.016
      c = [0.2 * g + n, 0.12 * g + n, 0.3 * g + n].map((v) => (kind === 'film' ? v + 0.012 : v))
    } else if (kind === 'noise' || y < h * 0.6) c = [r(), r(), r()]
    for (let k = 0; k < 3; k++) px[i + k] = Math.round(Math.max(0, Math.min(1, c[k])) * most)
    px[i + 3] = Math.round((x < w / 3 ? 1 : x < w / 2 ? 0 : Math.min(1, (x - w / 2) / (w / 3))) * most)
  }
  return px
}
const psnr = (sum, n, peak) => 10 * Math.log10((peak * peak * n) / Math.max(sum, 1e-9))

/** The light and the two colours of a picture in 10 bits, as fractions: what ProRes 422 should come close to. */
function yuv(px, w, h) {
  const k = px.BYTES_PER_ELEMENT === 1 ? 255 : 65535, Y = new Float64Array(w * h), cw = (w + 1) >> 1, B = new Float64Array(cw * h), R = new Float64Array(cw * h)
  const rgb = (x, y) => { const i = (y * w + Math.max(0, Math.min(w - 1, x))) * 4; return [px[i] / k, px[i + 1] / k, px[i + 2] / k] }, light = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    Y[y * w + x] = 64 + 876 * light(rgb(x, y))
    if (x & 1) continue
    const a = rgb(x - 1, y), b = rgb(x, y), c = rgb(x + 1, y), m = b.map((v, i) => (a[i] + 2 * v + c[i]) / 4), l = light(m)
    B[y * cw + (x >> 1)] = 512 + (896 * (m[2] - l)) / 1.8556; R[y * cw + (x >> 1)] = 512 + (896 * (m[0] - l)) / 1.5748
  }
  return [Y, B, R]
}

if (process.argv[2] === 'speed') {
  for (const [w, h] of [[1920, 1080], [3840, 2160]]) for (const kind of ['film', 'sky', 'lines']) {
    const px = draw(kind, w, h), line = []
    for (const [name, o] of [['apch', { profile: 'apch' }], ['apcn', { profile: 'apcn' }], ['ap4h', { profile: 'ap4h' }], ['ap4h with alpha', { profile: 'ap4h', alpha: true }]]) {
      const times = []; let size = 0
      for (let i = 0; i < (w > 2000 ? 6 : 14); i++) { const t = performance.now(); size = prores(px, w, h, { alpha: false, fps: 30, ...o }).length; times.push(performance.now() - t) }
      times.sort((a, b) => a - b); line.push(`${name} ${times[0].toFixed(0)} to ${times[times.length >> 1].toFixed(0)} ms, ${((size * 30) / 1e6).toFixed(0)} MB/s`)
    }
    for (const deep of [false, true]) for (const alpha of [false, true]) {
      const own = draw(kind, w, h, deep), times = []; let size = 0
      for (let i = 0; i < (w > 2000 ? 5 : 12); i++) { const t = performance.now(); size = (await png(own, w, h, alpha)).length; times.push(performance.now() - t) }
      times.sort((a, b) => a - b); line.push(`png ${deep ? 16 : 8}-bit ${alpha ? 'RGBA' : 'RGB'} ${times[0].toFixed(0)} to ${times[times.length >> 1].toFixed(0)} ms, ${(size / 1e6).toFixed(1)} MB`)
    }
    console.log(`${w}x${h} ${kind}: ${line.join('; ')}`)
  }
  process.exit()
}

// ---- Tests

const report = []
const tests = {
  async 'ProRes: quality, size, tags'() {
    const cases = [
      ['apch', 'sky', 1078, 606, 30], ['apch', 'shapes', 1080, 1350, 23.976], ['apch', 'lines', 1078, 606, 29.97], ['apch', 'noise', 640, 360, 25], ['apcn', 'sky', 1078, 606, 59.94], ['apcn', 'lines', 333, 187, 60],
      ['ap4h', 'sky', 1078, 606, 24], ['ap4h', 'shapes', 1080, 1350, 30], ['ap4h', 'lines', 333, 187, 50], ['ap4h', 'sky', 1078, 606, 29.97, true, true], ['ap4h', 'shapes', 335, 189, 30, true], ['ap4h', 'sky', 16, 8, 30, true], ['ap4h', 'patches', 512, 384, 30, true], ['apch', 'patches', 512, 384, 30], ['apcn', 'patches', 512, 384, 30],
    ]
    await all(cases.map(async ([profile, kind, w, h, fps, alpha = false, deep = false], i) => {
      const file = `p${i}.mov`, px = draw(kind, w, h, deep), sink = memory('video/quicktime'), mov = new Mp4(sink, 'mov', { codec: profile, w, h, fps })
      const frame = prores(px, w, h, { profile, alpha, fps })
      for (let k = 0; k < 3; k++) await mov.video(frame, { key: true })
      await save(file, await mov.finish())
      await silent(file)
      const { streams: [s] } = await probe(file), exact = { 23.976: '24000/1001', 29.97: '30000/1001', 59.94: '60000/1001' }[fps] ?? `${fps}/1`, [n, d] = exact.split('/')
      assert.deepEqual([s.codec_name, s.codec_tag_string, s.profile, s.width, s.height, s.r_frame_rate, s.avg_frame_rate, s.nb_frames, s.nb_read_packets, s.field_order, s.sample_aspect_ratio], ['prores', profile, { apch: 'HQ', apcn: 'Standard', ap4h: '4444' }[profile], w, h, exact, exact, '3', '3', 'progressive', '1:1'])
      assert.deepEqual([s.color_range, s.color_space, s.color_transfer, s.color_primaries], ['tv', 'bt709', 'bt709', 'bt709'])
      assert(Math.abs(s.duration - (3 * d) / n) < 1e-5, `lasts ${s.duration}`)
      assert.equal(/^yuva/.test(s.pix_fmt), alpha)

      const kilobytes = (frame.length / 1024).toFixed(0)
      if (kind === 'noise') { const most = (1828 * Math.ceil(w / 16) * Math.ceil(h / 16)) / 8; assert(frame.length < most, `noise takes ${kilobytes} KB`); return }
      if (kind === 'patches' || profile === 'ap4h') {
        // As any program would show it: nobody tells the converter which colours these are. The alpha is read apart, as the converter would multiply the colours by it.
        const read = async (how, format) => { const raw = await ffmpeg('-i', at(file), '-frames:v', '1', '-vf', how, '-pix_fmt', format, '-f', 'rawvideo', '-'); return new Uint16Array(raw.buffer, raw.byteOffset, raw.length / 2) }
        const v = await read(`format=${s.pix_fmt.replace('yuva', 'yuv')},zscale=matrix=gbr:range=full`, 'gbrp16le'), cover = alpha && await read('alphaextract', 'gray16le'), k = deep ? 1 : 257, n = w * h
        let sum = 0, seen = 0, off = 0
        for (let i = 0; i < n; i++) {
          const x = i % w & 63, y = (i / w) & 63
          if (alpha) seen = Math.max(seen, Math.abs(cover[i] - px[i * 4 + 3] * k) / 257)
          for (const [c, plane] of [[0, 2], [1, 0], [2, 1]]) { const e = Math.abs(v[plane * n + i] - px[i * 4 + c] * k) / 257; sum += e * e; if (x > 7 && x < 56 && y > 7 && y < 56) off = Math.max(off, e) }
        }
        assert(seen <= 1, `alpha off by ${seen}`)
        if (kind === 'patches') { assert(off < 0.5, `${profile} colours off by ${off}`); report.push(`${profile} patches: colours within ${off.toFixed(2)} of 255`); return }
        const q = psnr(sum, w * h * 3, 255); report.push(`${profile} ${kind} ${w}x${h}${alpha ? ' alpha' : ''}: ${q.toFixed(1)} dB, ${kilobytes} KB${alpha ? `, alpha within ${seen.toFixed(2)}` : ''}`)
        assert(q > 45, `${kind}: ${q} dB`)
      } else {
        const raw = await ffmpeg('-i', at(file), '-frames:v', '1', '-pix_fmt', 'yuv422p10le', '-f', 'rawvideo', '-'), v = new Uint16Array(raw.buffer, raw.byteOffset, raw.length / 2), planes = yuv(px, w, h), q = []
        let i = 0
        for (const p of planes) { let sum = 0; for (const x of p) sum += (x - v[i++]) ** 2; q.push(psnr(sum, p.length, 1023)) }
        report.push(`${profile} ${kind} ${w}x${h}: ${q.map((x) => x.toFixed(1)).join(' / ')} dB, ${kilobytes} KB`)
        assert(Math.min(...q) > (profile === 'apch' ? 45 : 40), `${profile} ${kind}: ${q}`)
      }
    }))
  },
}

/** Two and a half seconds of moving picture and a tone, made by ffmpeg. */
const source = (file, ...how) => ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30000/1001:d=2.5', '-f', 'lavfi', '-i', 'sine=440:r=48000:d=2.5,aformat=channel_layouts=stereo', ...how, at(file))
/** Reads an MP4 and writes it again, the sound all at once and before the picture, or after it. */
async function remux(from, to, { kind = 'mp4', codecString, first = true, mark = false, plain = false } = {}) {
  const [v, a] = unmp4(fs.readFileSync(at(from))), out = new Mp4(memory('video/mp4'), kind, { codec: v.codec, w: 320, h: 180, fps: 29.97, codecString }, { codec: a.codec, rate: 48000, channels: 2, delay: a.codec === 'mp4a' ? a.start : undefined })
  const speak = () => { for (const s of a.samples) void out.audio(s.data, s.step) }
  if (first) speak()
  const shift = (s) => (plain ? s.shift - v.start / 1001 : s.shift)
  for (const s of v.samples) await out.video(mark ? Uint8Array.from([0x12, 0, ...s.data]) : s.data, { key: s.key, shift: shift(s) })
  if (!first) speak()
  if (v.description && !codecString) out.describe('video', v.description)
  out.describe('audio', a.description)
  await save(to, await out.finish())
  return [v, a]
}
/** The same pictures at the same times, and the same sound. */
async function same(a, b, format = 'yuv420p', ...before) {
  const [x, y, s, t] = await Promise.all([frames(a, format, ...before), frames(b, format, ...before), sound(a), sound(b), silent(b)])
  assert(x.length > 70); assert.deepEqual(y, x, `pictures of ${b}`)
  // Only ffmpeg's own WebM says where in its last packet the sound ends.
  assert(s.length > 400000 && t.length - s.length < (b.endsWith('webm') ? 4000 : 1)); assert(s.equals(t.subarray(0, s.length)), `sound of ${b}: ${t.length} bytes, not ${s.length}`)
}
Object.assign(tests, {
  async 'MP4: H.264 with B-frames, AAC'() {
    await source('h264.mp4', '-c:v', 'libx264', '-bf', '3', '-g', '24', '-pix_fmt', 'yuv420p', '-c:a', 'aac')
    // Once as the file says it, all shown later than decoded; once with pictures that would have to be shown before.
    const [[v]] = await Promise.all([remux('h264.mp4', 'h264-a.mp4'), remux('h264.mp4', 'h264-b.mov', { kind: 'mov', plain: true, first: false })])
    assert(v.samples.some((s) => s.shift > 2)); assert.equal(v.start, 2002)
    await Promise.all([same('h264.mp4', 'h264-a.mp4'), same('h264.mp4', 'h264-b.mov')])
    const { streams: [s, a], format } = await probe('h264-a.mp4')
    assert.deepEqual([s.codec_tag_string, s.r_frame_rate, s.avg_frame_rate, s.nb_frames, s.has_b_frames, s.start_time, s.color_range, s.color_space, s.sample_aspect_ratio], ['avc1', '30000/1001', '30000/1001', '75', 2, '0.000000', 'tv', 'bt709', '1:1'])
    assert.deepEqual([a.codec_name, a.profile, a.sample_rate, a.channels, a.start_time], ['aac', 'LC', '48000', 2, '0.000000'])
    assert(Math.abs(format.duration - 2.5025) < 0.001, format.duration)
    // The two lie side by side, although all of the sound came first.
    const [p, q] = unmp4(fs.readFileSync(at('h264-a.mp4')))
    assert.deepEqual(p.chunks.map((c) => c.n), [15, 15, 15, 15, 15])
    p.chunks.forEach((c, i) => assert(c.at < q.chunks[i].at && (i === 4 || q.chunks[i].at < p.chunks[i + 1].at)))
  },
  async 'MP4: HEVC, AAC'() {
    await source('hevc.mp4', '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error:pools=2', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-c:a', 'aac')
    await remux('hevc.mp4', 'hevc-a.mp4'); await same('hevc.mp4', 'hevc-a.mp4')
    const { streams: [s] } = await probe('hevc-a.mp4'); assert.deepEqual([s.codec_name, s.codec_tag_string, s.nb_frames], ['hevc', 'hvc1', '75'])
  },
  async 'MP4 and WebM: AV1, Opus'() {
    await source('av1.mp4', '-c:v', 'libsvtav1', '-preset', '12', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'libopus')
    // Without a description it is made from the codec string and the first frame. (What ffmpeg writes there differs a little from the header in its own frames, so it is the frame that counts.)
    const [v, a] = await remux('av1.mp4', 'av1-a.mp4', { codecString: 'av01.0.00M.08', mark: true }), [mine] = unmp4(fs.readFileSync(at('av1-a.mp4')))
    assert.deepEqual([mine.description[0], mine.description[1] >> 5, mine.description[2]], [v.description[0], v.description[1] >> 5, v.description[2]])
    assert(mine.description.length > 10 && Buffer.from(v.samples[0].data).indexOf(mine.description.slice(4)) === 0)
    assert.deepEqual(mine.samples[0].data, v.samples[0].data)
    await same('av1.mp4', 'av1-a.mp4')
    const web = new Webm(memory('video/webm'), { codec: 'V_AV1', w: 320, h: 180, fps: 29.97, alpha: false, codecString: 'av01.0.00M.08' }, { rate: 48000, channels: 2, description: a.description })
    let t = 0
    for (const s of a.samples) { void web.audio(s.data, t); t += s.step / 48 }
    for (const [i, s] of v.samples.entries()) await web.video(s.data, { key: s.key, t: (i * 1001) / 30 })
    await save('av1.webm', await web.finish()); await silent('av1.webm')
    const hashes = async (f) => (await frames(f, 'yuv420p')).map((l) => l.split(' ')[1])
    assert.deepEqual(await hashes('av1.webm'), await hashes('av1.mp4'))
  },
  async 'MP4: VP9, Opus'() {
    await source('vp9.mp4', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '600k', '-pix_fmt', 'yuv420p', '-c:a', 'libopus')
    const [v] = await remux('vp9.mp4', 'vp9-a.mp4', { codecString: 'vp09.00.11.08' }), [mine] = unmp4(fs.readFileSync(at('vp9-a.mp4')))
    await same('vp9.mp4', 'vp9-a.mp4')
    assert.equal(Buffer.from(fs.readFileSync(at('vp9-a.mp4')).subarray(...mine.extra.vpcC[0])).toString('hex'), '01000000000b8201010100' + '00'); assert(v.extra.vpcC)
    const { streams: [s] } = await probe('vp9-a.mp4'); assert.deepEqual([s.codec_tag_string, s.color_primaries, s.nb_frames], ['vp09', 'bt709', '75'])
  },
  async 'WebM: VP9 with alpha, Opus'() {
    await ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=2.5,format=yuva420p,fade=in:0:60:alpha=1', '-f', 'lavfi', '-i', 'sine=440:r=48000:d=2.5,aformat=channel_layouts=stereo', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '600k', '-g', '30', '-auto-alt-ref', '0', '-c:a', 'libopus', at('alpha.webm'))
    const from = unwebm(fs.readFileSync(at('alpha.webm'))), web = new Webm(memory('video/webm'), { codec: 'V_VP9', w: 320, h: 180, fps: 30, alpha: true }, { rate: 48000, channels: 2, description: from.descriptions[2] })
    assert(from.blocks.some((b) => b.alpha))
    // All the sound first: the file must have it where it belongs.
    for (const b of from.blocks) if (b.track === 2) void web.audio(b.data, b.t)
    for (const b of from.blocks) if (b.track === 1) await web.video(b.data, b)
    await save('alpha-a.webm', await web.finish())
    await same('alpha.webm', 'alpha-a.webm', 'yuva420p', '-c:v', 'libvpx-vp9')
    const { streams: [s, a], format } = await probe('alpha-a.webm')
    assert.deepEqual([s.codec_name, s.tags?.alpha_mode ?? s.tags?.ALPHA_MODE, s.r_frame_rate, s.color_range, s.color_space, s.color_transfer, s.color_primaries, s.nb_read_packets, a.codec_name], ['vp9', '1', '30/1', 'tv', 'bt709', 'bt709', 'bt709', '75', 'opus'])
    assert(Math.abs(format.duration - 2.5) < 0.002, format.duration)
    const b = fs.readFileSync(at('alpha-a.webm')), { segment, top, blocks, inside, number } = unwebm(b), ids = [0x114d9b74, 0x1549a966, 0x1654ae6b, 0x1f43b675, 0x1f43b675, 0x1f43b675, 0x1c53bb6b]
    assert.deepEqual(top.map((e) => e[0]), ids); assert.equal(segment[2], b.length)
    assert.equal(Number(b.readBigUInt64BE(segment[1] - 8) & 0xffffffffffffffn), b.length - segment[1])
    for (const e of inside(top[0], 0x4dbb)) { const [id, place] = [number(inside(e, 0x53ab)[0]), Number(b.readBigUInt64BE(inside(e, 0x53ac)[0][1]))]; assert(top.some((x) => x[0] === id && x[3] - segment[1] === place)) }
    const cues = inside(top[6], 0xbb).map((e) => { const c = inside(e, 0xb7)[0]; return [number(inside(e, 0xb3)[0]), number(inside(c, 0xf1)[0])] })
    assert.deepEqual(cues, top.slice(3, 6).map((e, i) => [i * 1000, e[3] - segment[1]]))
    blocks.forEach((x, i) => assert(!i || x.t >= blocks[i - 1].t, 'in the order of time'))
  },
  async 'MOV: ProRes with PCM; MP4: sound alone'() {
    const w = 320, h = 180, r = dice(), pcm = Int16Array.from({ length: 48000 * 2 * 2 }, () => (r() - 0.5) * 65000), bytes = new Uint8Array(pcm.buffer), frame = prores(draw('sky', w, h), w, h, { profile: 'apch', alpha: false, fps: 24 })
    const mov = new Mp4(memory('video/quicktime'), 'mov', { codec: 'apch', w, h, fps: 24 }, { codec: 'sowt', rate: 48000, channels: 2 })
    // One long piece, and one of an odd length.
    void mov.audio(bytes.subarray(0, 4 * 70001), 70001); void mov.audio(bytes.subarray(4 * 70001), 96000 - 70001)
    for (let i = 0; i < 48; i++) await mov.video(frame, { key: true })
    await save('pcm.mov', await mov.finish()); await silent('pcm.mov')
    assert(Buffer.from(bytes).equals(await sound('pcm.mov')))
    const { streams: [s, a], format } = await probe('pcm.mov'), tracks = unmp4(fs.readFileSync(at('pcm.mov')))
    assert.deepEqual([s.nb_frames, a.codec_name, a.codec_tag_string, a.channel_layout, a.duration, format.duration], ['48', 'pcm_s16le', 'sowt', 'stereo', '2.000000', '2.000000'])
    assert.deepEqual(tracks.map((t) => t.chunks.map((c) => c.n)), [[12, 12, 12, 12], [24000, 24000, 24000, 24000]])

    await ffmpeg('-f', 'lavfi', '-i', 'sine=440:r=48000:d=2,aformat=channel_layouts=stereo', '-c:a', 'aac', at('tone.mp4'))
    const [t] = unmp4(fs.readFileSync(at('tone.mp4'))), alone = new Mp4(memory('audio/mp4'), 'mp4', null, { codec: 'mp4a', rate: 48000, channels: 2, delay: t.start, description: t.description })
    for (const s of t.samples) await alone.audio(s.data, s.step)
    await save('alone.mp4', await alone.finish()); await silent('alone.mp4')
    assert((await sound('alone.mp4')).equals(await sound('tone.mp4')))
  },
  async 'MP4 over 4 GB'() {
    // Two "frames" of three gigabytes, of which there is only the length.
    const huge = { length: 3e9, slice: () => new Uint8Array(1024) }, got = [], patches = []
    const out = new Mp4({ write: (d) => void got.push(d), patch: (at, d) => void patches.push([at, d]), close: async () => null, abort: async () => {} }, 'mov', { codec: 'apch', w: 64, h: 64, fps: 1 })
    await out.video(huge, { key: true }); await out.video(huge, { key: true }); await out.finish()
    const moov = Buffer.from(got.at(-1)), body = got[0].length, [t] = unmp4(moov)
    assert(t.far); assert.deepEqual(t.chunks, [{ at: body + 16, n: 1 }, { at: body + 16 + 3e9, n: 1 }])
    assert.deepEqual([patches[0][0], Number(Buffer.from(patches[0][1]).readBigUInt64BE())], [body + 8, 6e9 + 16])
  },
  async PNG() {
    // Taken apart here, down to the pixels. zlib checks its own sum, and every chunk has one.
    const read = (f, w, h, step) => {
      const b = Buffer.from(f), parts = [], line = w * step, out = Buffer.alloc(h * line)
      for (let i = 8, n; i < b.length; i += 12 + n) { n = b.readUInt32BE(i); assert.equal(b.readUInt32BE(i + 8 + n), crc(b.subarray(i + 4, i + 8 + n))); if (b.toString('latin1', i + 4, i + 8) === 'IDAT') parts.push(b.subarray(i + 8, i + 8 + n)) }
      const d = inflateSync(Buffer.concat(parts)); assert.equal(d.length, h * (line + 1))
      for (let y = 0; y < h; y++) for (let x = 0, kind = d[y * (line + 1)], o = y * line; x < line; x++, o++) {
        const l = x < step ? 0 : out[o - step], u = y ? out[o - line] : 0, c = x < step || !y ? 0 : out[o - line - step], g = l + u - c, [i, j, k] = [l, u, c].map((v) => Math.abs(g - v))
        out[o] = d[y * (line + 1) + 1 + x] + [0, l, u, (l + u) >> 1, i <= j && i <= k ? l : j <= k ? u : c][kind]
      }
      return { out, own: parts[0][1] === 1 }
    }
    const want = (px, alpha) => { const v = alpha ? px : px.filter((_, i) => (i & 3) !== 3), b = Buffer.from(v.slice().buffer); return px.BYTES_PER_ELEMENT === 2 ? b.swap16() : b }
    let own = 0, count = 0
    for (const [w, h] of [[1, 1], [1, 5], [3, 1], [2, 2], [7, 3], [101, 67], [640, 361]]) for (const kind of ['noise', 'half', 'flat', 'film', 'dust', 'lines']) for (const deep of [false, true]) for (const alpha of [false, true]) {
      const px = draw(kind, w, h, deep), got = read(await png(px.slice(), w, h, alpha), w, h, (alpha ? 4 : 3) * (deep ? 2 : 1))
      assert(got.out.equals(want(px, alpha)), `${kind} ${w}x${h} ${deep} ${alpha}`); count++; own += got.own
      if (w > 600 && kind !== 'half') assert.equal(got.own, !['flat', 'lines'].includes(kind), `${kind} ${w}x${h} taken for the other sort`)
    }
    report.push(`png: ${count} pictures exact, ${own} of them by our own compressor`)
    // And by ffmpeg, which also makes one to compare the size with.
    await all(['film', 'dust', 'sky', 'noise', 'lines'].flatMap((kind) => [false, true].flatMap((deep) => [false, true].map(async (alpha) => {
      const w = 641, h = 361, px = draw(kind, w, h, deep), f = await png(px.slice(), w, h, alpha), file = `${kind}${deep}${alpha}.png`, format = `${alpha ? 'rgba' : 'rgb'}${deep ? (alpha ? '64be' : '48be') : alpha ? '' : '24'}`
      fs.writeFileSync(at(file), f);
      assert((await ffmpeg('-err_detect', 'crccheck+explode', '-i', at(file), '-pix_fmt', format, '-f', 'rawvideo', '-')).equals(want(px, alpha)))
      if (kind === 'lines') return
      const { out } = await run('ffmpeg', ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', format, '-s', `${w}x${h}`, '-i', '-', '-c:v', 'png', '-pred', 'mixed', '-f', 'image2pipe', '-'], want(px, alpha))
      report.push(`png ${kind} ${format}: ${(f.length / out.length).toFixed(2)} of zlib's size`)
      // An alpha that changes from pixel to pixel leaves fewer of them alike.
      assert(f.length < (alpha ? 1.15 : 1.1) * out.length, `${file}: ${f.length} bytes, zlib ${out.length}`)
    }))))
    // Half floats: 0, 1, a half, a quarter, the smallest there is, minus 1, infinity, 2, not a number.
    const px = Uint16Array.of(0, 0x3c00, 0x3800, 0x3400, 1, 0xbc00, 0x7c00, 0x4000, 0x7e00, 0, 0, 0)
    fs.writeFileSync(at('half.png'), await png(px, 3, 1, true, true))
    const raw = await ffmpeg('-i', at('half.png'), '-pix_fmt', 'rgba64le', '-f', 'rawvideo', '-')
    assert.deepEqual([...new Uint16Array(raw.buffer, raw.byteOffset, 12)], [0, 65535, 32768, 16384, 0, 0, 65535, 65535, 0, 0, 0, 0])
  },
  async ZIP() {
    // Windows brings a tar that reads ZIP, and checks the sums.
    const tar = `${process.env.SystemRoot}/System32/tar.exe`, one = draw('noise', 40, 40), zip = new Zip(memory('application/zip'))
    await zip.file('frames/0001.png', one); await zip.file('Étoile.txt', new Uint8Array(0)); await zip.file('last.bin', one.subarray(0, 5))
    await save('a.zip', await zip.finish())
    assert.equal(crc(new TextEncoder().encode('123456789')), 0xcbf43926)
    assert((await run(tar, ['-xOf', at('a.zip'), 'frames/0001.png'])).out.equals(Buffer.from(one.buffer)))
    const list = await run('powershell', ['-NoProfile', '-Command', `Add-Type -A System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::OpenRead('${at('a.zip')}').Entries | % { $_.FullName.Length.ToString() + ' ' + $_.Length }`])
    assert.deepEqual(list.out.toString().trim().split(/\r?\n/), ['15 6400', '10 0', '8 5'])
    // More files than fit the old form.
    const many = new Zip(memory('application/zip')), none = new Uint8Array(1)
    for (let i = 0; i < 66000; i++) void many.file(`${i}`, none)
    await save('many.zip', await many.finish())
    const names = (await run(tar, ['-tf', at('many.zip')])).out.toString().trim().split(/\r?\n/)
    assert.deepEqual([names.length, names.at(-1)], [66000, '65999'])
    // Over 4 GB, again with a length only.
    const got = [], far = new Zip({ write: (d) => void got.push(d), patch() {}, close: async () => null, abort: async () => {} })
    far.at = 5e9; await far.file('x', none); await far.finish()
    const end = Buffer.concat(got), dir = end.indexOf('PK\x01\x02', 0, 'latin1'), z = end.indexOf('PK\x06\x06', 0, 'latin1'), l = end.indexOf('PK\x06\x07', 0, 'latin1')
    assert.deepEqual([end.readUInt32LE(dir + 42), end.readUInt16LE(dir + 30), end.readUInt16LE(dir + 47), Number(end.readBigUInt64LE(dir + 51))], [0xffffffff, 12, 1, 5e9])
    assert.deepEqual([Number(end.readBigUInt64LE(z + 24)), Number(end.readBigUInt64LE(z + 48)), Number(end.readBigUInt64LE(l + 8)), end.readUInt32LE(l + 24 + 12) > 0], [1, 5e9 + dir, 5e9 + z, true])
    assert.equal(end.readUInt32LE(l + 20 + 16), 0xffffffff)
  },
  async 'Pool: in order, upside down, half floats'() {
    globalThis.Worker = class {
      constructor(url) {
        this.thread = new Thread("const { parentPort: p, workerData: d } = require('node:worker_threads'); globalThis.onmessage = null; globalThis.postMessage = (x, o) => p.postMessage(x, o?.transfer); import(d).then(() => p.on('message', (data) => onmessage({ data })))", { eval: true, workerData: url.href })
        this.thread.on('message', (data) => this.onmessage({ data })); this.thread.on('error', (e) => this.onerror(e))
      }
      postMessage(x, transfer) { this.thread.postMessage(x, transfer) }
      terminate() { this.thread.terminate() }
    }
    const pool = new Pool(3), order = [], w = 200, h = 101, base = { w, h, alpha: true, fps: 30, flip: false }, upside = (px) => { const out = px.slice(); for (let y = 0; y < h; y++) out.set(px.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4); return out }
    const half = Uint16Array.from({ length: w * h * 4 }, (_, i) => (i * 7) % 0x3c01), whole = half.slice(), sky = draw('sky', w, h), big = draw('noise', 900, 900)
    const { integers } = await import('./prores.ts'); integers(whole)
    const jobs = [
      pool.run({ ...base, kind: 'png', pixels: big, w: 900, h: 900 }), pool.run({ ...base, kind: 'prores', profile: 'ap4h', pixels: upside(sky), flip: true }), pool.run({ ...base, kind: 'png', pixels: half.slice(), half: true }),
      pool.run({ ...base, kind: 'prores', profile: 'none', pixels: sky.slice() }).catch((e) => e), pool.run({ ...base, kind: 'prores', pixels: null }).catch((e) => e), pool.run({ ...base, kind: 'prores', profile: 'ap4h', pixels: half.slice(), half: true }),
    ].map((p, i) => p.then((x) => { order.push(i); return x }))
    assert.equal(pool.busy, 6)
    const [, b, c, d, f, e] = await Promise.all(jobs)
    assert.deepEqual(order, [0, 1, 2, 3, 4, 5]); assert.equal(pool.busy, 0); assert(d instanceof Error && f instanceof Error)
    assert.deepEqual(b, prores(sky, w, h, { profile: 'ap4h', alpha: true, fps: 30 })); assert.deepEqual(c, await png(whole, w, h, true)); assert.deepEqual(e, prores(whole, w, h, { profile: 'ap4h', alpha: true, fps: 30 }))
    const late = pool.run({ ...base, kind: 'png', pixels: sky }); pool.close(); await assert.rejects(late, /closed/)
  },
  async Sinks() {
    // Pieces of all sizes, and changes to what is long gone and to what is still waiting.
    const r = dice(), pieces = [10, 3e6, 2e6, 9e6, 1, 5e6, 100].map((n) => Uint8Array.from({ length: n }, () => r() * 256)), want = Buffer.concat(pieces), file = { data: Buffer.alloc(want.length), async write({ position, data }) { await null; this.data.set(data, position) }, async close() { this.closed = true } }
    const sinks = [memory('x/y'), await disk({ createWritable: async () => file })]
    for (const s of sinks) { for (const p of pieces) void s.write(p); await s.patch(4, Uint8Array.of(1, 2, 3)); await s.patch(want.length - 50, Uint8Array.of(9, 9)) }
    want.set([1, 2, 3], 4); want.set([9, 9], want.length - 50)
    const [blob, none] = await Promise.all(sinks.map((s) => s.close()))
    assert(Buffer.from(await blob.arrayBuffer()).equals(want)); assert.equal(blob.type, 'x/y'); assert.equal(none, null); assert(file.closed && file.data.equals(want))
    const names = new Map(), f = await folder({ getFileHandle: async (n) => ({ createWritable: async () => ({ write: async (d) => void names.set(n, d), close: async () => {} }) }), removeEntry: async (n) => void names.delete(n) })
    await f.file('1.png', pieces[0]); assert.equal(names.get('1.png'), pieces[0]); await f.abort(); assert.equal(names.size, 0)
  },
})

const only = process.argv[2], began = performance.now()
let failed = 0
await Promise.all(Object.entries(tests).filter(([name]) => !only || name.includes(only)).map(async ([name, test]) => {
  try { await test(); console.log(`ok   ${name}`) } catch (e) { failed++; console.log(`FAIL ${name}\n${e.stack}`) }
}))
fs.rmSync(dir, { recursive: true, force: true })
console.log(`${report.join('\n')}\n${failed ? `${failed} failed` : 'all good'} after ${((performance.now() - began) / 1000).toFixed(1)} s`)
process.exitCode = failed ? 1 : 0
