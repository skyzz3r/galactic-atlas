# Making films with the Galactic Atlas

A 3D map of the Star Wars galaxy (1,472 worlds, 43 named trade routes, 10 regions) with a film studio in it. You run both.
One project is open at a time. Every change is a step that `undo` takes back. Nothing is kept when the server ends unless you
call `project_save` or `film_export`.

## The usual way

1. `find` and `facts`: who and what it is about. Names work everywhere an id does.
2. `project_new` with a template. It comes finished; every key and layer in it can be changed.
3. `shot_add`, `camera`, `layer_set`, `look` to make it your own.
4. `see` with six to twelve `times`. Look for titles over bright worlds, things cut off, empty stretches. `frame_info` measures.
5. `film_export`, then check the file.

A film of ten seconds at 1080p takes about half a minute. For a quick draft: `width` 960 and `moments` 1.

## Space and units

- The galaxy lies flat: x runs east, z south, y up. One unit is 500 light years. The galaxy is about 200 units across.
- A world is about 0.33 in radius. Beside a world the camera is 1 to 3 units away; `distance` 262 shows the whole galaxy.
- In the frame, places are percent of its width and height. Sizes are frame units: the short side is 1080, whatever it is exported at.
- Times are seconds. Keys in `scene`, `gain` and the camera count from the start of the project; keys in the `fields` of a layer count
  from the start of the layer.

## Camera

A key says where the camera stands and how it got there:

```json
{ "keys": [
  { "t": 0, "galaxy": true },
  { "t": 5, "world": "Tatooine", "fill": 0.5, "ease": "flow" },
  { "t": 9, "world": "Tatooine", "fill": 0.6, "turn": 40, "height": 12, "ease": "soft" },
  { "t": 13, "world": "Hoth", "via": "jump" },
  { "t": 17, "world": "Hoth", "turn": 30 } ] }
```

- `turn` is from the lit side of the world; `azimuth` is an exact bearing. `turn` 145 or so shows its night side.
- `ease` belongs to the key it leaves. `flow` runs through a key without stopping. `linear` is for even turns.
- `via: "jump"` is hyperspace. Give it 3 to 5 seconds. `lanes` flies along the hyperlanes between two worlds.
- At a world with a side in the Clone Wars a warship stands guard, and traffic runs on the lanes: `ships` in `scene` turns that off.

## Layers

`catalog` with `part: "layers"` lists the types, and with `of` the fields of one. Later layers lie on top.

- `text`, `number` (counts up), `crawl` (the opening crawl)
- `pin` (callout on a world), `labels` (names), `path` (a route or lanes, `draw` 0 to 1 draws it), `region`, `measure`, `marks`
- `card` (facts filled in by themselves), `hud`, `logo`, `image`, `shape`
- `event`: `fly` (a ship passes), `fleet`, `battle`, `pod` (purrgil). It enters by the camera of the moment it starts, so start it when the
  camera is already where it should be seen, not on the wide shot before.

```json
{ "type": "text", "start": 1, "seconds": 4, "in": { "k": "rise", "d": 0.8 }, "out": "fade",
  "fields": { "text": "Hoth", "size": 150, "x": 7, "y": 80, "align": "left", "alpha": [{ "t": 0, "v": 0 }, { "t": 1, "v": 1 }] } }
```

Fonts: `Serif Gothic` for titles, `Libre Franklin` for small text, `Sofia Sans Extra Condensed`, or the name of any font on this computer. Others through
`file_add`.

## Picture

`look` takes a ready look, numbers of the picture and the style. The ones used most: `exposure` (stops), `bloom`, `dof` with `focus`, `streak`,
`grain`, `vignette`, `bars` (1 is cinema), `sx` and `sy` (move the subject aside, in percent), `shake`, `cover` (fade to colour), `others` (dims
worlds outside the spotlight), `lanes`, `names`, `grid`. For a transparent background: `style: { "back": "clear" }`, then ProRes 4444 or WebM.
With `map: "space"` there are no lines at all.

## Beyond the studio: `script`

The body of an async function with `THREE` and `lib`, that returns what should take part in every frame:

```js
const w = lib.world('Tatooine')                       // { id, x, y, z, r, at: [x, y, z], name, … }
const ring = new THREE.Mesh(new THREE.TorusGeometry(w.r * 2, 0.006, 12, 200), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.2, 0.3) }))
ring.position.set(...w.at)
return {
  // Give back only what differs: eye and at, roll, fov, s (numbers of the picture).
  camera: (k) => ({ roll: Math.sin(k.t) * 6, s: { exposure: 0.4 * Math.sin(k.t * 2) } }),
  // root is a group in the scene that is yours. It goes when the script goes.
  frame: ({ root, t }) => { if (!ring.parent) root.add(ring); ring.rotation.set(Math.PI / 2 + 0.3, t * 0.8, 0) },
  // A 2D canvas over everything, in frame units. sight.see(x, y, z) says where a place is in the frame.
  draw: (ctx, sight) => { const p = sight.see(...w.at); if (p) { ctx.strokeStyle = '#ffd21f'; ctx.lineWidth = 3; ctx.strokeRect(p.x - 90, p.y - 90, 180, 180) } },
}
```

- **Work everything out from the time.** Frames are drawn several times for motion blur and in any order. No counting up, no `Math.random()`,
  no clocks: `Math.sin(i * 127.1)` makes fine scatter. Make objects once, before `return`; only move them in `frame`.
- `k` has `t`, `clock`, `eye`, `at`, `roll`, `fov`, `on` (id of the world it is beside) and `s`. To cut, list the moments in `cuts: [4, 9]`.
- Colours are light: values over 1 glow. `MeshBasicMaterial` and shaders need no lamp; for `MeshStandardMaterial` add lights to `root`.
- `lib` has `world(name)`, `route(name)` and `lanes_between(a, b, …)` (both give `{ length, at(u) }` for u 0 to 1), `pose({ world, fill, turn … })` with
  `eyeOf(pose)`, `ease(k, name)`, `mix(a, b, k)`, `texture(id)`, `glb(id)` (its `.scene` is the model) and `asset(id)` for files from `file_add`, `planets`, `lanes`, `regions`, `studio`, `galaxy`.
- In `frame`, `stage.parts` is all the map is made of: `scene`, `camera`, `renderer`, `batch` (worlds), `lanes`, `borders`, `sky`, `volume`, `life`, `post`.
- `mcp/examples/shield.js` is a finished one to learn from: a planetary shield with its own shader, camera and reading.
  Try it on a project about Scarif with `script { name: "shield", file: "mcp/examples/shield.js", at: 4 }`.
- Scripts are not saved in projects and links. Keep the code in a file and pass `file`. For a camera that should live in the project, use
  `camera_path`: the same kind of formula, written down as ordinary keys.

`run_js` is for looking around and for one-off work, for example
`return lib.planets.filter(p => p.look?.t === 1).map(p => p.name)`, or `return await lib.studio.still(3, { w: 800, h: 450 })`, which comes back as an image.

## Files

Bare names go to the output folder that `status` tells. H.264 suits everything that is watched, ProRes 422 HQ and 4444 editors, WebM the web.
For a series, `film_export` with `worlds: ["Hoth", "Naboo", "Endor"]` makes the same film about each.
`track` gives an editor what it needs to fix things to worlds.
