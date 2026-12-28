/**
 * Where a frame's time goes. In the dev server's console, with a view at rest:
 *
 *   (await import('/scripts/bench.js')).default()
 *
 * GPU ms per pass and per scene object (timer queries), CPU ms for the frame's own code.
 * Medians: a laptop GPU changes clock from one second to the next.
 */
const med = (a) => { a.sort((x, y) => x - y); return a.length ? +a[a.length >> 1].toFixed(2) : 0 }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

export default async function bench({ n = 24, objects = false, moving = false } = {}) {
  const g = globalThis.galaxy, gl = g.renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), log = {}, open = []
  const undo = []
  const read = async () => {
    for (let k = 0; k < 200 && open.length; k++) {
      await wait(4)
      const bad = ext && gl.getParameter(ext.GPU_DISJOINT_EXT)
      while (open.length && gl.getQueryParameter(open[0].q, gl.QUERY_RESULT_AVAILABLE)) { const { q, name } = open.shift(); if (!bad) (log[name] ??= []).push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q) }
    }
  }
  const start = (name) => { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); open.push({ q, name }) }, stop = () => gl.endQuery(ext.TIME_ELAPSED_EXT)
  const wrap = (o, key, name) => { const f = o[key], own = Object.hasOwn(o, key); o[key] = function (...a) { start(name); try { return f.apply(this, a) } finally { stop() } }; undo.push(() => { if (own) o[key] = f; else delete o[key] }) }

  g.running = false
  await wait(200)
  // A laptop GPU idles at a third of its speed: work it for a moment so it is measured awake.
  for (const px = new Uint8Array(4), t = performance.now(); performance.now() - t < 2000;) { g.volume.was?.fill(0); g.frame(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) }
  const tick = (i) => { if (moving) { const c = g.camera.position, t = g.controls.target, a = 0.002, x = c.x - t.x, z = c.z - t.z; c.x = t.x + x * Math.cos(a) - z * Math.sin(a); c.z = t.z + x * Math.sin(a) + z * Math.cos(a); g.camera.lookAt(t) } const t0 = performance.now(); g.frame(0.016); (log.cpu ??= []).push(performance.now() - t0) }

  // Whole frames first, on their own: splitting a frame into queries costs time itself.
  for (let i = 0; i < n; i++) { start('frame'); tick(i); stop(); await read() }
  if (objects) {
    g.scene.traverse((o) => { if (!o.isMesh && !o.isPoints && !o.isSprite) return; const b = o.onBeforeRender, a = o.onAfterRender, name = `obj ${o.renderOrder} ${o.name || o.geometry?.type || o.type}`; o.onBeforeRender = () => start(name); o.onAfterRender = stop; undo.push(() => { o.onBeforeRender = b; o.onAfterRender = a }) })
  } else {
    wrap(g.volume, 'render', 'volume')
    if (g.post) for (const k of ['view', 'glow', 'finish']) wrap(g.post, k, k)
    else g.composer.passes.forEach((p, i) => wrap(p, 'render', `pass ${i} ${p.constructor.name}`))
  }
  for (let i = 0; i < n; i++) { tick(i); await read() }
  undo.forEach((f) => f())
  g.running = true; g.loop()
  const el = g.renderer.domElement, out = Object.fromEntries(Object.entries(log).map(([k, v]) => [k, med(v)]))
  return { size: `${el.width}x${el.height}`, calls: g.renderer.info.render.calls, ...out }
}
