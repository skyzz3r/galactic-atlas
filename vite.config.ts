import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

let base = '/'

export default defineConfig({
  plugins: [
    react(),
    // The scene is a file of its own, which the page would only learn of once it has run the first: name it in the page, with what it needs, and all come together.
    { name: 'scene-early', configResolved: (c) => { base = c.base }, transformIndexHtml: { order: 'post', handler: (_, { bundle, chunk }) => { const scene = Object.values(bundle ?? {}).find((f) => f.type === 'chunk' && f.name === 'scene'); return scene?.type === 'chunk' ? [scene.fileName, ...scene.imports].filter((f) => f !== chunk?.fileName).map((f) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, fetchpriority: 'low', href: base + f } })) : [] } } },
  ],
  server: { port: 5180 },
  build: { target: 'es2022' },
})
