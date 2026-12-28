import { spawn } from 'node:child_process'
const P = 'C:/Users/notsk/OneDrive/Documents/SWGalaxyMap', F = 'C:/Users/notsk/AppData/Local/Temp/claude/s/403276640663/scratchpad/film'
// One encoder per clip, so clips can be drawn side by side.
const enc = new Map(), arg = (q) => Object.fromEntries(new URL(q.url, 'http://x').searchParams)
export default {
  root: F, publicDir: P + '/public', cacheDir: F + '/.vite', logLevel: 'warn',
  resolve: { alias: { '@': P + '/src', three: P + '/node_modules/three' }, dedupe: ['three'] },
  server: { port: 5188, strictPort: true, hmr: false, watch: { ignored: ['**/out/**', '**/ui/**', '**/vo/**', '**/.vite/**', P + '/**'] }, fs: { allow: [P, F] } },
  optimizeDeps: { noDiscovery: true, include: [] },
  plugins: [{ name: 'reel', configureServer(s) {
    // /begin starts ffmpeg, /frame feeds it raw pictures, /end closes the file.
    s.middlewares.use('/begin', (q, r) => { const a = arg(q), e = { log: '', n: 0, size: a.w * a.h * 4 }; enc.set(a.name, e)
      const ff = e.ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${a.w}x${a.h}`, '-r', a.fps, '-i', '-', '-vf', 'vflip,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', a.preset || 'medium', '-threads', '6', '-rc-lookahead', '20', '-crf', a.crf || '15', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-g', '30', `${F}/out/${a.name}.mp4`], { stdio: ['pipe', 'ignore', 'pipe'] })
      ff.stderr.on('data', (d) => { e.log += d }); ff.stdin.on('error', () => {}); r.end('ok') })
    // A picture counts only once it is here in full, and only once, so a dropped request can simply be sent again.
    s.middlewares.use('/frame', async (q, r) => { const { name, i } = arg(q), e = enc.get(name), b = []; try { for await (const c of q) b.push(c) } catch { return }
      const px = Buffer.concat(b); if (px.length !== e.size || +i > e.n) { r.statusCode = 400; return r.end() }
      if (+i === e.n) { e.n++; if (!e.ff.stdin.write(px)) await new Promise((k) => e.ff.stdin.once('drain', k)) } r.end('ok') })
    s.middlewares.use('/end', (q, r) => { const e = enc.get(arg(q).name); e.ff.on('close', (c) => r.end(`${c} ${e.log}`)); e.ff.stdin.end() })
  } }],
}
