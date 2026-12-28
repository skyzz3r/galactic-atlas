import { useEffect, useRef } from 'react'
import { EYE, H, LETTERS, RIM, W, travel } from './logo.ts'
import { GLOW, PAD } from './Wordmark.tsx'

/**
 * The opening title. Its letters rise from under you along the plane of the crawl, drawn in light;
 * the plane stands up as they lock together and the border closes round them. The flash of that
 * sets the badge alight, from the lamp outwards, and it cools to metal. Then the whole sails off to
 * become the badge at the head of the map.
 *
 * Each frame the lines are drawn plainly on a canvas, one colour channel each for line, glass and
 * spark. A shader does the light: glow from that picture's own mipmaps, and rays by smearing it
 * away from the lamp. The metal is a render of the badge (scripts/blender/logo.py), with three more
 * lit by one lamp each: blending those is what makes the glints run along the edges.
 */
/** Seconds; and how far the plane leans back at first, in radians. */
const LOCK = 2.4, GO = 4.4, LAND = 5.85, LEAN = 0.86

const LIGHT = `#version 300 es
precision highp float;
uniform sampler2D tex, metal, lamps, halo; uniform vec2 size, org, lamp; uniform float scale, power, shift, lit, show;
out vec4 o;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 px = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y), uv = px / size, p = (px - org) / scale, q = (p + ${PAD}.) / vec2(${W + PAD * 2}, ${H + PAD * 2});
  float n = hash(px);
  vec3 c = texture(tex, uv).rgb;
  float low = clamp(p.y / ${H}, 0., 1.), d = length((p - lamp) * vec2(.58, .78)), near = exp(-d * d / 62000.);
  // How far this spot has come from nothing to metal: the light spreads from the lamp, and takes a second wherever it lands.
  float a = clamp((lit - length((p - lamp) * vec2(.8, 1.1)) / 1150.) / 1.2, 0., 1.), line = 1. - smoothstep(.12, .75, a);
  vec3 gold = mix(vec3(.6, .37, .2), vec3(1., .7, .4), smoothstep(0., .85, low));
  // Glow: the lines again, softer and softer. Four taps each, or the squares of the small pictures show.
  float glow = 0.;
  for (int i = 2; i < 7; i++) {
    float l = max(float(i) + shift, 0.); vec2 e = .5 * exp2(l) / size;
    glow += (textureLod(tex, uv + e, l).r + textureLod(tex, uv - e, l).r + textureLod(tex, uv + vec2(e.x, -e.y), l).r + textureLod(tex, uv + vec2(-e.x, e.y), l).r) * (.155 - .015 * float(i));
  }
  // Rays: what the lamp sees of the letters, dragged outwards from it.
  vec2 to = ((lamp * scale + org) / size - uv) / 28.;
  float rays = 0., w = 1.;
  for (int i = 0; i < 28; i++) { rays += textureLod(tex, uv + to * (float(i) + n), max(2.4 + shift, 0.)).r * w; w *= .945; }
  rays *= exp(-d / 330.) / 9.;
  vec2 f = abs(p - lamp) * .78;
  vec3 col = c.r * (gold * (.62 + .5 * low) + near * power * vec3(1.1, .88, .62)) * line;
  col += c.b * vec3(1.5, 1.38, 1.15);
  col += glow * gold * (.3 + 1.5 * near * power) * line;
  col += rays * power * vec3(1., .66, .36);
  col += power * vec3(1., .6, .3) * (.5 * exp(-d / 80.) + .15 * exp(-d / 330.)) * (1. - .5 * c.g);
  col += power * vec3(1., .78, .5) * .4 * exp(-f.y / 2.6) * exp(-f.x / 240.);
  col = 1. - exp(-1.35 * col);
  // Metal: as it was rendered, plus what the lamp strikes from it where it is now, and the shine of that.
  vec3 at = exp(-pow((vec3(0., .5, 1.) * ${W} - lamp.x) / vec3(620., 430., 620.), vec3(2.))) * power;
  // Nothing outside the picture, or its last pixels smear across the screen.
  vec4 m = textureGrad(metal, q, dFdx(q), dFdy(q)) * step(abs(q.x - .5), .5) * step(abs(q.y - .5), .5);
  float lum = dot(m.rgb, vec3(.3, .59, .11)), struck = dot(max(texture(lamps, q).rgb - .16, 0.), at), shine = dot(textureLod(lamps, q, 3.5).rgb + textureLod(lamps, q, 5.).rgb, at);
  // What shines brightest catches first, the shadows last; all of it comes in glowing and cools.
  float k = smoothstep(0., 1., a * 1.9 - .9 * (1. - sqrt(lum))), heat = smoothstep(0., .3, a) * (1. - a) * (1. - a), body = m.a * smoothstep(.02, .5, a);
  vec3 metalled = m.rgb * k * mix(vec3(1.), vec3(1.5, 1.02, .7), 1. - a) + m.a * heat * (vec3(1.7, .82, .36) * (lum * (.55 + 1.5 * lum) + .04) + vec3(1., .72, .44) * (1.5 * struck + .5 * shine)) + m.a * k * vec3(1., .8, .58) * .7 * struck * lum;
  col = col * (1. - .8 * body) + metalled;
  // Its lights flare as they catch, then settle to the glow the small badge has.
  vec2 g = (p + ${GLOW}.) / vec2(${W + GLOW * 2}, ${H + GLOW * 2});
  col += texture(halo, g).rgb * smoothstep(.15, .6, a) * (1. + 1.6 * (1. - a)) * (1. + .5 * min(power, 1.));
  o = vec4(max(col * show + (n - .5) / 200., 0.), max(body, c.g * .55) * show);
}`

const clamp = (x: number) => Math.min(1, Math.max(0, x))
const mix = (a: number, b: number, k: number) => a + (b - a) * k
const smooth = (a: number, b: number, x: number) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k) }

function build(gl: WebGL2RenderingContext) {
  const prog = gl.createProgram()!
  for (const [kind, src] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }'], [gl.FRAGMENT_SHADER, LIGHT]] as const) {
    const s = gl.createShader(kind)!
    gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s)
  }
  gl.linkProgram(prog)
  return prog
}

function play(cv: HTMLCanvasElement) {
  const gl = cv.getContext('webgl2', { alpha: true, antialias: false }), flat = document.createElement('canvas'), pen = flat.getContext('2d', { alpha: false })!
  if (!gl) return () => {}
  const prog = build(gl)
  gl.useProgram(prog)
  const set = (name: string, ...v: number[]) => { const at = gl.getUniformLocation(prog, name); if (v.length > 1) gl.uniform2f(at, v[0], v[1]); else gl.uniform1f(at, v[0]) }
  const upload = (unit: number, from: TexImageSource) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from); gl.generateMipmap(gl.TEXTURE_2D) }
  for (const [unit, name] of ['tex', 'metal', 'lamps', 'halo'].entries()) {
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.uniform1i(gl.getUniformLocation(prog, name), unit)
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  }
  let gone = false
  warm().then((all) => { if (!gone) all.forEach((img, i) => upload(i + 1, img)) }, () => {})

  // Letters are redrawn from their steps. The border is also a row of dots about 7 apart, counted from
  // the middle of its foot, to be traced both ways from there. (getPointAtLength takes 300 ms for it.)
  const read = (d: string) => {
    const steps = [...d.matchAll(/([MLCZ])([^MLCZ]*)/g)].map(([, op, n]) => ({ op, n: n.split(' ').map(Number) })), dots: number[][] = []
    let first = [0, 0], a = first, length = 0
    for (const { op, n } of steps) {
      const z = op === 'Z' ? first : n.slice(-2), [bx, by, cx, cy] = op === 'C' ? n : [mix(a[0], z[0], 1 / 3), mix(a[1], z[1], 1 / 3), mix(a[0], z[0], 2 / 3), mix(a[1], z[1], 2 / 3)]
      if (op === 'M') first = z
      else for (let i = 1, m = Math.ceil(Math.hypot(z[0] - a[0], z[1] - a[1]) / 7); i <= m; i++) {
        const t = i / m, s = 1 - t, p = [bx, by].map((b, k) => s ** 3 * a[k] + 3 * s * s * t * b + 3 * s * t * t * [cx, cy][k] + t ** 3 * z[k])
        length += Math.hypot(...p.map((v, k) => v - (dots.at(-1) ?? first)[k])); dots.push(p)
      }
      a = z
    }
    return { steps, dots, length }
  }
  const letters = LETTERS.map((l) => ({ ...l, ...read(l.d), wait: l.row ? 0.42 + l.out * 0.12 : l.out * 0.08 }))
  const rim = [RIM.outer, RIM.inner].map((d) => {
    const { steps, dots } = read(d), off = dots.map(([x, y]) => Math.hypot(x - W / 2, y - H)), from = off.indexOf(Math.min(...off))
    return { steps, dots: [...dots.slice(from), ...dots.slice(0, from)] }
  })

  function frame(t: number) {
    const q = Math.min(devicePixelRatio, 2400 / innerWidth), w = Math.round(innerWidth * q), h = Math.round(innerHeight * q)
    if (cv.width !== w || cv.height !== h) { cv.width = flat.width = w; cv.height = flat.height = h; gl!.viewport(0, 0, w, h) }
    // It sails straight away from you, so it shrinks fast and then slowly, and lands on the badge.
    const full = Math.min((0.8 * w) / W, (0.54 * h) / H) * mix(0.93, 1.03, clamp(t / GO)), mark = document.querySelector('.mark .logo')!.getBoundingClientRect(), small = (mark.width * q) / (W + PAD * 2)
    const u = clamp((t - GO) / (LAND - GO)), away = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) ** 2, scale = full / (1 + (full / small - 1) * away), left = (scale - small) / (full - small)
    const ox = mix(mark.left * q + PAD * small, (w - W * full) / 2, left), oy = mix(mark.top * q + PAD * small, (h - H * full) / 2, left)

    pen.setTransform(1, 0, 0, 1, 0, 0)
    pen.globalCompositeOperation = 'source-over'; pen.fillStyle = '#000'; pen.fillRect(0, 0, w, h); pen.globalCompositeOperation = 'lighter'
    pen.lineJoin = 'round'
    const tilt = LEAN * (1 - smooth(0.7, LOCK, t))
    const seen = (steps: { op: string; n: number[] }[], q = 0, path = new Path2D()) => {
      const at = (x: number, y: number): [number, number] => { const [a, b] = travel(x, y, tilt, q); return [ox + a * scale, oy + b * scale] }
      for (const { op, n } of steps) {
        if (op === 'M') path.moveTo(...at(n[0], n[1]))
        else if (op === 'L') path.lineTo(...at(n[0], n[1]))
        else if (op === 'C') path.bezierCurveTo(...at(n[0], n[1]), ...at(n[2], n[3]), ...at(n[4], n[5]))
        else path.closePath()
      }
      return path
    }
    const line = Math.max(6.4 * scale, 1.15 * q), shut = smooth(LOCK - 1.25, LOCK + 0.05, t), solid = smooth(LOCK - 0.35, LOCK + 0.1, t)
    if (solid) {
      pen.fillStyle = `rgb(0 ${190 * solid} 0)`; pen.fill(seen(rim[0].steps))
    }
    if (shut) for (const { steps, dots } of rim) {
      const reach = Math.round((shut * dots.length) / 2), run = (a: number, b: number) => { pen.beginPath(); for (let i = a; i <= b; i++) { const [px, py] = dots.at(i % dots.length)!, [x, y] = travel(px, py, tilt); pen.lineTo(ox + x * scale, oy + y * scale) } pen.stroke() }
      pen.strokeStyle = '#f00'; pen.lineWidth = line
      if (shut === 1) pen.stroke(seen(steps)); else { run(-reach, reach); pen.strokeStyle = '#00f'; run(-reach, Math.min(0, 26 - reach)); run(Math.max(0, reach - 26), reach) }
    }
    for (const l of letters) {
      const k = 1 - clamp((t - l.wait) / 1.95), slide = (H - l.foot + (0.96 * EYE) / Math.sin(LEAN)) * k ** 3.2, path = seen(l.steps, slide)
      pen.fillStyle = '#0f0'; pen.fill(path, 'evenodd')
      pen.save(); pen.clip(path, 'evenodd')
      // Clipped to the letter, half of each stroke shows: the hairlines between letters stay open.
      const grown = Math.min(5, 1 / Math.max(0.02, 1 + ((H - l.foot + 100 - slide) * Math.sin(tilt)) / EYE))
      pen.strokeStyle = '#f00'; pen.lineWidth = 2 * line * grown; pen.stroke(path)
      const run = (t - LOCK - l.out * 0.05 + 0.15) / 1.15
      if (run > 0 && run < 1) { const len = l.length * scale; pen.strokeStyle = '#00f'; pen.setLineDash([len * 0.13, len]); pen.lineDashOffset = len * (0.13 - 1.13 * (1 - (1 - run) ** 2)); pen.stroke(path) }
      pen.restore()
    }

    upload(0, flat)
    set('size', w, h); set('org', ox, oy); set('scale', scale); set('shift', Math.log2(scale * 1.28)); set('show', smooth(0, 0.35, t))
    // The lamp crosses behind the foot of the letters, flares as they lock, sinks as the metal cools, and goes out as it leaves.
    set('lamp', mix(-330, 1250, 1 - (1 - clamp(t / 5.6)) ** 1.8), H - 16)
    set('power', (0.55 * smooth(0.3, 1.8, t) + 0.45 * smooth(LOCK - 0.5, LOCK, t) + 0.9 * smooth(LOCK - 0.3, LOCK, t) * (1 - smooth(LOCK, LOCK + 0.9, t))) * mix(1, 0.3, smooth(LOCK + 0.7, GO, t)) * (1 - smooth(0.1, 0.8, 1 - left)))
    set('lit', t - LOCK + 0.08)
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
  }

  // The scene behind takes 0.2 s to wake on its first frames. The clock starts after them.
  // With reduced motion opening() in scene.ts goes straight to the map, and this is never seen.
  let n = 0, from = 0
  const loop = (now: number) => { if (n++ < 4) from = now; frame((now - from) / 1000); id = requestAnimationFrame(loop) }
  let id = requestAnimationFrame(loop)
  return () => { gone = true; pictures = undefined; cancelAnimationFrame(id); setTimeout(() => gl.getExtension('WEBGL_lose_context')?.loseContext(), 3000) /* it takes a frame, and this one is the landing */ }
}

/** Its pictures, fetched and decoded off the main thread. Called early, while the first line is up, or the title stutters. */
let pictures: Promise<ImageBitmap[]> | undefined
export const warm = () => { rehearse(); return (pictures ??= Promise.all(['metal', 'lamps', 'glow'].map(async (n) => createImageBitmap(await (await fetch(`/img/logo-${n}.webp`)).blob(), { premultiplyAlpha: 'premultiply' })))) }
/** Its shader too, on a canvas nobody sees: the browser keeps what it has built, so play() need not wait a third of a second for it. */
function rehearse() {
  if (pictures) return
  const gl = document.createElement('canvas').getContext('webgl2'), done = gl?.getExtension('KHR_parallel_shader_compile')
  if (!gl || !done) return
  const prog = build(gl), look = () => { if (gl.getProgramParameter(prog, done.COMPLETION_STATUS_KHR)) gl.getExtension('WEBGL_lose_context')?.loseContext(); else setTimeout(look, 30) }
  look()
}

export default function Title() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => play(ref.current!), [])
  return <canvas ref={ref} className="title" role="img" aria-label="Galactic Atlas" />
}
