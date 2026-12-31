# Galactic Atlas

An interactive 3D map of the Star Wars galaxy, plotted from a printed map. Every world,
border and hyperlane sits where that image prints it, and every world is a planet you
can fly to.

```bash
npm install
npm run dev     # http://localhost:5180
npm test        # 31 checks, no browser needed
npm run build
```

## What is on it

1,472 worlds, stations and nebulae · 10 traced borders · 86 hyperlanes · the 43 named routes.

| Do this | To |
|---|---|
| Click a world, or press `/` and type | Go to it |
| Click a name on a lane beside a world | Take that lane to the next world |
| Hover a colour on the ruler, or click it | Pick a region out, or go to it |
| **Trade routes** | Trace one of the 43 from end to end and list its stops |
| **Display**, or `L` `R` `B` `G` `S` | Names, lanes, borders, grid, stars and dust |
| `V`, `T` | The ship's bridge around the view; passing ships and creatures |
| **Studio** | Make pictures and videos out of the map (see below) |
| `Esc` or the browser's Back | One step back the way you came |
| `H` | The whole galaxy |
| Any key or click during a jump | Skip to the arrival |

Every world, route and region has its own address (`#world/tatooine`), so any view can be linked to.

## The studio

A place for people who make videos: the same engine with a camera, a timeline and an export. It opens from the console or at
`#studio`, about whatever the map was showing, and is only downloaded then (about 100 kB).

- **Start**: thirteen finished compositions (planet profile, where is it, journey, trade route, region, counting number, two worlds,
  hologram briefing, opening crawl, endless loop, cut-out world, lower third, empty). Each fits itself to 16:9, 9:16, 1:1, 4:5, 21:9 or
  any other shape, and is made of ordinary keys and layers that can be changed.
- **Shots**: seventeen camera moves, joined by a cut, a flight, hyperspace, a fade, a whip or a flash. Or take hold of the picture: drag to
  turn, right-drag to move, scroll to zoom, Alt-drag to roll and change the lens. That leaves a key at the playhead.
- **Add**: text, counting numbers, the crawl, callouts on worlds, names, grid letters, routes and paths, lit regions, distances, facts
  cards, five interface frames, the badge, pictures, shapes, and ships and creatures passing.
- **Settings** on the right: every layer of the map, light, lens, hologram, background (space, see-through, any colour), spotlight, colours,
  LUTs, and each world's own surface. A diamond beside a number makes it change over time.
- **Sound**: voice-over and music on the timeline, with waveforms, heard in the preview and mixed into the export.
- **Export**: H.264, H.265 (where the browser can), ProRes 422 HQ, ProRes 4444 with transparency, WebM with transparency, PNG pictures, WAV;
  720p to 8K; motion blur; the scene and the graphics together or apart. Also positions of worlds for After Effects or as a table, the
  camera frame by frame, and titles as subtitles. Snapshots up to 8K as PNG, JPG or WebP.

- **A series**: under Export, "One for each world" makes the open project again for as many worlds as you pick, or for a whole region.
  The camera, callouts, facts and the name in the titles go over to each world (`swap` in `recipes.ts`). It can also start from a template.
- **On a phone** the settings share the lower half with the library and come forward for whatever is tapped.

Projects are saved in the browser as you work. **Copy a link** under Projects puts the whole project, compressed, into the address
after the `#`: nothing is uploaded, and whoever opens it gets a copy of their own. Sounds, pictures and fonts of your own do not fit in a
link; a project saved to a file takes them along. What comes in by either way is checked field by field (`read` in `model.ts`).

**Which file for which program.** Opened and compared with the original in DaVinci Resolve 21, CapCut 9.7 and Blender 4.5; made in Chrome/Edge
and Firefox. Not tried: Premiere, After Effects, Final Cut, Avid, and Safari as the browser.

| For | Take | Good to know |
| --- | --- | --- |
| Any editor, YouTube | H.264 | Needs AAC for the sound, which Firefox cannot make: there you get a MOV with uncompressed sound instead |
| Colour work, best quality | ProRes 422 HQ | Large |
| A layer over other footage | ProRes 4444 | Right in Resolve and CapCut. Blender brightens see-through edges in any ProRes 4444: take WebM or PNG there |
| OBS, websites | WebM | Resolve brightens its see-through edges and does not read its sound |

The whole studio can be driven from the browser console as well:

```js
const { recipes, ground, store } = studio, id = (n) => ground.planets.find((p) => p.name === n).id
for (const n of ['Hoth', 'Naboo']) {
  store.open(recipes.start(recipes.TEMPLATES[0], store.project, ground, { id: id(n), to: null, route: 1, region: 'Core' }))
  const file = await studio.film({ as: 'h264', w: 1920, h: 1080 }) // a Blob; also studio.still(seconds, { w, h })
}
```

How it works (`src/studio`):

- `model.ts` is the project: plain data, asked about any moment in any order. The inspector's rows come from its lists, so a new field
  there appears by itself. `camera.ts` turns keys and a time into a view; `recipes.ts` holds the templates, shots and looks.
- `stage.ts` borrows the map's engine (`lend` in `galaxy/scene.ts`) and puts every part of it in the state one moment calls for, with nothing
  eased or remembered. The same time always gives the same picture, so preview, snapshot and export agree. Whatever looks random in the
  engine comes from `galaxy/dice.ts` for that reason.
- `film.ts` adds up several moments of each exported frame as light, each a part of a pixel off: motion blur and smooth edges at once. Then
  glow, colour and grain are applied to the sum, as film is developed.
- `gfx/` draws the flat layers on one 2D canvas, in units of a 1080th of the frame's short side, so 4K is the same picture, only sharper.
- `render.ts` makes the files; `export/` writes them without any library: MP4 and MOV, WebM, ProRes (a small WebAssembly encoder on several
  workers), PNG and ZIP. `npm run test:files` checks those against ffmpeg.
- `player.ts` runs the preview at up to 72 frames a second, in step with the sound. If the machine cannot keep up it gets coarser, not slower.
- The moving stills in the library are printed by `npm run stills` with `npm run dev` on. Do that after changing a template, a shot or a look.

On an RTX 3060 laptop, 1080p with light motion blur exports at 15 to 30 frames a second, depending on the shot and the format, and 4K at about 6. A laptop's built-in Intel chip makes the same 1080p file at about 3.

## For agents: the MCP server

`mcp/` lets any agent that speaks [MCP](https://modelcontextprotocol.io) run the map, the studio and the engine under them, with 30 tools:
look worlds and routes up, use the map and photograph it, build a project from a template or from nothing, set camera, layers, look, sound
and files, look at any frame, and export in every format the studio has. It works on the same project files and links as the studio.

```bash
npm install
claude mcp add galactic-atlas -- node /full/path/to/mcp/server.mjs   # Claude Code; inside this folder .mcp.json does it
```

Other clients take the same command in their settings: `{ "mcpServers": { "galactic-atlas": { "command": "node", "args": ["/full/path/to/mcp/server.mjs"] } } }`.
It needs Node 22 and Edge, Chrome, Brave or Chromium, which it opens out of sight; the `window` tool shows it, so a person can work along.

- For shots the studio has no button for: `script` puts code into every frame (own three.js objects, shaders, camera, drawing on top),
  `camera_path` writes a formula down as ordinary keys, `run_js` reaches the rest. `mcp/examples/shield.js` is one of those.
- **An agent with this server can run code in that browser and write files on your computer**, as it could with a terminal. The browser has a
  profile of its own that is deleted afterwards, and nothing listens beyond this computer.
- `server.mjs` speaks the protocol, serves the app through Vite and holds the browser by a private pipe. `tools.mjs` describes the tools,
  `page.js` does the work in the page, `guide.md` is what the agent reads. No packages were added.
- Scripts enter through `src/studio/extras.ts`. They are never part of a project, so a link from somebody else cannot run anything.
- `npm run test:mcp` goes through it all like an agent would, in about 20 seconds.
- `ATLAS_BROWSER`: path of the browser. `ATLAS_OUT`: where files go, otherwise `output/`. `ATLAS_SHOW=1`: with a window from the start.

## Where each thing comes from

The image is the authority for everything it shows. Nothing else may move or rename a world.

| What | Source | File |
|---|---|---|
| Which worlds, names, positions | Each printed symbol, its caption read by eye | `trace/read/01…09.txt` → `trace/plate-worlds.json` |
| Regions | The printed border lines, traced as polygons; a world is in the innermost one around it | `trace/borders.json` |
| Hyperlanes | The order of worlds read by eye, the exact path followed along the ink | `trace/read/lanes.txt` → `trace/lanes.json` |
| Named routes | The legend's waypoints, solved over the traced lanes; each must pass its own number badge | `trace/routes-legend.json` |
| Climate, terrain, moons, suns | Wookieepedia infoboxes | `trace/lore/lore.json` |
| Diameter, day, year, gravity | `raw-planets.json`; its filler values (0 km, 24 h, 365 d) are dropped | |
| Distance from the Core | Measured on the map at its printed scale, 5,000 light years a square | |

### Known disagreements inside the source

- Five names in the legend's index are not printed on the map: Candovant, Chad, Dhania, Tayron, Wick.
- Two worlds are on the map but not in the index: Velabri and Lamaredd.
- Eyo-Dajuritz is printed twice, in N-10 and Q-10. Both are kept.
- 22 worlds are printed one square or more from where the index lists them. The dot wins; the card says so.
- Two route badges are printed "7". The one between Ring of Kafrene and Alvadorjia is route 6.
- Route 37 is listed as calling at Cadinth, but its line is drawn past it.

## How the look is decided

`scripts/looks.mjs` turns a record into a recipe: surface colours, sea, ice, cloud, city light,
lava, craters, rings. In the data, `look.src` says how it was chosen:

- `canon` (78): worlds seen on screen, matched to how they look there.
- `lore` (785): from the climate and terrain in the world's article.
- `inferred` (552): nothing is recorded, so the appearance is invented. The card says this.

## How it is drawn

- **Planets** (`src/galaxy/planets.ts`): one instanced quad each. The shader intersects a sphere and paints it, so there are no textures to load and no level-of-detail pop.
- **Galaxy** (`src/galaxy/deepsky.ts`): `npm run bake` paints light and dust from above, shaped by the plate's own artwork; the app ray-marches it as a volume.
- **Stations**: modelled by `scripts/blender/stations.py` in headless Blender, occlusion baked into vertex colour.
- **Camera** (`src/galaxy/scene.ts`): every move is a shot. From the map you dive; between neighbours you ride the drawn lane; anywhere else you go through hyperspace (`src/galaxy/lens.ts`): stars stretch into starlines, and the tunnel of cloud opens from the middle of them. The tunnel is shorter from the third jump on.
- **Interface** (`src/ui`): stepped, notched outlines computed to fit whatever they surround (`frame.tsx`), so each is one stroke that can be plotted on. Screens strike like tubes, text arrives in Aurebesh and is translated letter by letter, gauges run up to their reading (`parts.tsx`). The scales at the sides of the view are live: height above the plane on the left, heading on the right (`Hud.tsx`). With reduced motion set, moves are instant and only fades remain.
- **Overlays** (`src/galaxy/overlays.ts`): grid, borders and lanes, as ribbons in the galactic plane.

A few dots are shared by two worlds ("Tatooine & Maldo Kreis"). The first is drawn on the dot and
the other beside it. Worlds whose dots overlap are drawn smaller, never moved.

A frame takes about 9 ms at 2400×1350 on an RTX 3060 laptop, on the map and beside a world. Three things keep it there:

- **Pace**: up to about 100 frames a second while something moves (72 on a 144 Hz screen), about 30 at rest. The volume and the labels are only worked out again when the view changes.
- **Finish** (`src/galaxy/post.ts`): glow, tone mapping, lens and grain in one pass over the picture.
- **Start**: shaders are built in the background before the first frame, and the ships after it, so no move waits for one. Anything slow that comes later (ship textures, the portrait on the home panel) waits in `rest()` until the camera stands still. No see-through CSS gradients on what appears during a flight: a browser new to one stops for a third of a second, so tick marks are dashed lines (`Ticks`) and the shelf's shadow is a picture. Loop bounds in the shaders look unknowable on purpose: Direct3D unrolls any it can count, which takes seconds.

On slower machines the resolution drops by itself, and comes back if dropping it did not help. To measure, run
`(await import("/scripts/bench.js")).default({ moving: true })` in the browser console with `npm run dev` on and the map in view.

## The space around it

- **Sky** (`src/galaxy/sky.ts`): gas, dust and far galaxies, baked once into a cube map. Each region tints and thins it its own way (`MOODS`); the Unknown Regions have storms. The same file holds the two galaxies next door, the Rishi Maze and the far galaxy beyond Seatos, set well outside the grid, and the outer arms that run past it.
- **Life** (`src/galaxy/life.ts`): five kinds of ship on the lanes, traffic and warships at the great worlds, a ring of yards round Kuat, rubble where Alderaan and Hosnian Prime were. On the whole map something passes every minute and a half to three: a fleet, a battle far off, a pod of purrgil. To see one now, type `galaxy.event('fleet')`, `('battle')` or `('pod')` in the browser console. With reduced motion set, ships hold still and nothing passes.
- **Bridge**: off until you switch it on in Display or with `V`. Two renders of the same set, lit by stars and by hyperspace, crossfaded as you jump. The view pushes through the glass when you dive.
- **Light of the screens** (`src/ui/frame.tsx`, `Holo`): haze, fine rows and a spill of light off the outlines, from pictures made by `scripts/holo-images.mjs`. Everything rests once drawn, so the map can still idle.
- **Arriving**: the left screen, the right one and the ways out are built in separate frames (`useLate` in `src/ui/Wings.tsx`). In one, they stopped the picture for 50 ms.

**Warships** go by the side a world took in the Clone Wars (`side` in `planets.json`, from the powers its article
lists): Venators over the Republic's, Munificents over the Separatists'. A world that took neither side, such as
Tatooine or Nar Shaddaa, has none. Where an article lists both sides, only the Separatists' known seats count as theirs (`SEATS` in
`scripts/build-plate.mjs`).

**Ships on the lanes** are listed in `src/galaxy/traffic.ts` by their real length: CR90 corvette 150 m, Hammerhead 117 m,
GR-75 transport 90 m, U-55 loadlifter 22.6 m, Nu shuttle 18.9 m. That one number sets the rest. A ship is as common as it
is short, so for every CR90 there are about eight Nu shuttles; it is drawn by the square root of its length, which keeps the order
but not the full 8 to 1; and the short ones are faster.

| Model | By | Licence |
|---|---|---|
| [Venator Class Star Destroyer](https://sketchfab.com/3d-models/venator-class-star-destroyer-ff65cd3c27234615a3b68088f67e99e4) | ForkyForklift | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [General Grievous Munificent Ship](https://sketchfab.com/3d-models/general-grievous-munificent-ship-7348997beef0429dbd87038ef2d46622) | Cpt.Kirk | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Star Wars: GR-75 Medium Transport](https://sketchfab.com/3d-models/star-wars-gr-75-medium-transport-071b158d02c044ee9b431aeb28b85b6a) | Daniel (DanielAndersson) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [U-55 Loadlifter TLJ Resistance Transport](https://sketchfab.com/3d-models/u-55-loadlifter-tlj-resistance-transport-a2ba853ccabc45418a5f213c5b4b6516) | Blue-Six6 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), but see below |
| [Nu-Class Shuttle](https://sketchfab.com/3d-models/nu-class-shuttle-starwars-cw-acef1a618d36439397c9408cf33d7230) | eemil (EmilSc) | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): not for commercial use |
| [Hammerhead Corvette, Tabletop Scale](https://www.thingiverse.com/thing:2976952) | Snickett | CC BY-NC: not for commercial use |
| [Star Wars; CR90 Corvette](https://sketchfab.com/3d-models/star-wars-cr90-corvette-6356d19e87494ad8b6f55d0f0e9ec8a7) | Heataker | Sketchfab Free Standard |

Because of the Nu and the Hammerhead, the map as it stands may not be used commercially. The U-55's page says the model was
taken from the game Star Wars Battlefront II, so its uploader may not have had the right to license it: replace it before publishing.

The two warships are changed for the map by `capital.py`. The Venator goes from 402,000 triangles to 134,000 and keeps its maker's
textures, laid out on one sheet; the Munificent gains relief, wear and lights. Their meshes are packed with Draco, which
`public/draco` unpacks (copied from `node_modules/three/examples/jsm/libs/draco/gltf`).

The ships on the lanes go through `traffic.py`. Each is wrapped in one closed skin (the Nu is only thinned), cut to between 6,000 and 24,000
triangles, and given the look of the original as one sheet of images. The Hammerhead and the U-55 came without
textures and are painted there first.

Most of these licences ask for credit wherever the ships are shown, so keep the line at the foot of the Display panel.

The purrgil go through `purrgil.py`: 298,000 triangles become 30,000, the folds that costs are baked back in, and the
skeleton and swim loop stay. Each swims from its own point in the loop, the big ones slower.

The shipyard and the bridge are original designs made for this map, not copies of ones from
the films. They are built and textured by scripts in `scripts/blender`:

| Script | Makes |
|---|---|
| `purrgil.py` | The purrgil, from `scripts/blender/source/purrgil.blend` (not in git) |
| `yard.py` | One bay of the shipyard ring |
| `capital.py` | The Venator and the Munificent, from downloads in `scripts/blender/source` |
| `traffic.py` | The five ships on the lanes, from downloads in the same folder |
| `bridge.py` | The two bridge renders, turned into web images by `scripts/bridge-images.mjs` (which also draws the shelf's shadow) |
| `logo.py` | The badge in metal, turned into web images by `scripts/logo-images.mjs`, which also makes the glow of its lights (see Logo) |

`npm run models` rebuilds the shipyard in headless Blender 4.5. Then pack its
shape, a tenth of the size: `node scripts/pack.mjs yard` (`stations` too, if it was rebuilt).
The others need their downloads first, then `npm run models -- venator munificent cr90 hammerhead gr75 u55 nu purrgil`.
`bridge.py` is run from inside Blender.

## Re-running the pipeline

`npm run trace && npm run build-data && npm test`. To correct a name, edit `trace/read/*.txt`
(`npm run sheet -- x0 y0 x1 y1 out.png` prints a crop with the symbol ids). To correct a lane, edit
`trace/read/lanes.txt`. World ids are kept in `trace/ids.json` so saved studio projects survive a rebuild.

## Fonts

| Face | Used for | Shipped? |
|---|---|---|
| ITC Serif Gothic | Titles, keys, readings | Yes, but all rights reserved (Adobe, ITC): see below |
| Aurebesh (Neale Davidson) | Script accents and text before it is translated | No, all rights reserved. Read from this computer; elsewhere it is left out |
| Libre Franklin, Sofia Sans Extra Condensed | Body text, region names on the map | Yes, SIL Open Font License |

The three `serif-gothic` files in `public/fonts` were made from the desktop fonts installed on this computer. A desktop licence
usually does not cover a public website: buy a web licence before opening the site to everyone, or delete the files, and titles
fall back to Libre Franklin.

## Loading and smoothness

The title starts as soon as the sky behind it can be drawn; the rest is built behind it and joins piece by piece, and the
title's camera waits at its halfway point if the map is not whole by then. Ships load one after another once the camera rests.

- Shaders are built off to the side before a thing is first shown (`ripe` in `scene.ts`): put anything new into `unripe` or `kept`.
- Pictures are decoded in a worker and go to the graphics card in strips (`assets.ts`). It relies on three r180: check it when three is updated.
- Read a file that `index.html` preloads with `arrayBuffer()` or `json()`, never `blob()`: while it is still on its way, Edge and Chrome fail that, and only on slow connections.
- World names fade by hand (`fade` in `scene.ts`), because hundreds of css transitions a move cost more than the rest of the frame.
- Fixed gradients in `index.css` are small pictures, printed by `scripts/ticks.mjs`: a browser stops to build a shader for each css one.

## Deployment

Hosted on Vercel as the project `galactic-atlas`. It is public: Vercel's login is off (Project settings, Deployment Protection).
Vercel builds the site itself, from a commit that is on GitHub:

```bash
vercel link --yes --project galactic-atlas   # once
rm -f .env.local                             # a token the line above leaves there
git push && vercel deploy --prod
```

Build settings and cache rules are in `vercel.json`. Still to settle, as the site is public: the title font's web licence (Fonts) and the U-55 model (Ships).

## Logo

The badge is a vector in `src/ui/logo.ts`, traced from the finished artwork and drawn clean; no font is involved.
`public/logo.svg` is the same drawing for use elsewhere, and a check fails if the two differ. `Title.tsx` plays it as
the opening title, once per browser tab: the letters rise along the plane of the crawl and lock, the border closes round
them, the badge catches light from the lamp outwards, its brightest spots flare, and it cools to metal and sails to the top. `Wordmark.tsx` is the small badge there. To see the title again, open the map in a
new tab. Its length must match `opening()` in `src/galaxy/scene.ts`.

The metal is a render. After changing the drawing, make it again (about a minute):

```
blender -b -P scripts/blender/logo.py -- scripts/blender/out
node scripts/logo-images.mjs
```
