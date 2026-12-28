// Rebuilds the ship, creature and shipyard models: `npm run models`, or `npm run models -- yard`.
// The rest are built only when named: they start from downloads (see capital.py and traffic.py).
import { spawnSync } from 'node:child_process'

const BLENDER = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 4.5/blender.exe'
const names = process.argv.slice(2), from = { venator: 'capital', munificent: 'capital', cr90: 'traffic', hammerhead: 'traffic', gr75: 'traffic', u55: 'traffic', nu: 'traffic' }
for (const n of names.length ? names : ['cruiser', 'drifter', 'yard']) {
  const r = spawnSync(BLENDER, ['-b', '--python-exit-code', '1', '-P', `scripts/blender/${from[n] ?? n}.py`, '--', n], { stdio: 'inherit' })
  if (r.status) process.exit(r.status)
}
