/**
 * What the flat layers are drawn with.
 *
 * Everything is drawn on one 2D canvas in frame units: the short side of the frame is 1080,
 * so a line of 2 is 2 px at 1080p and 4 at 4K. The caller has scaled the context already.
 * Drawing must depend on nothing but its arguments: no clock, no random numbers, no page.
 */
import type { Lanes, Planet, RegionShape } from '../../types.ts'
import type { GridMeta } from '../../galaxy/overlays.ts'
import type { Pose } from '../model.ts'

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type Pic = { image: CanvasImageSource; w: number; h: number }

/** The map as data, and the pictures the layers may use. Lane and route stops index `planets`. */
export type Atlas = {
  planets: Planet[]
  world: (id: number) => Planet | undefined
  lanes: Lanes
  regions: RegionShape[]
  meta: GridMeta
  /** A picture the user added, or one of the app's own by its file name ("logo.webp", "logo-glow.webp"). Null until it has loaded. */
  picture: (src: string) => Pic | null
}

/** The camera, as the flat layers need it, at the moment being drawn. */
export type Sight = {
  /** Frame size in frame units, and device pixels to one of them (for hairlines). */
  W: number; H: number; k: number
  /** Project time, s; and the time since the frame before, or null if this one does not follow on from it (a seek, a cut): whatever eases must then arrive at once. */
  t: number; dt: number | null
  /** A point of the scene in the frame, and how far off it is. Null behind the camera. It may lie outside the frame. */
  see: (x: number, y: number, z: number) => { x: number; y: number; d: number } | null
  /** Where a world stands (y is 0) and its radius, scene units; and how large it is in the frame, frame units, with the floor that keeps far worlds visible. */
  place: (id: number) => { x: number; z: number; r: number } | undefined
  radius: (id: number) => number
  /** Is the middle of a world hidden behind a nearer one? */
  hidden: (id: number) => boolean
  /** The world the camera is beside, if any; how far the camera is from what it looks at; and where from. */
  on: number | null
  pose: Pose
  /** 0..1 inside hyperspace, and of the starlines before it. Names of worlds have no place in either. */
  tunnel: number; streak: number
  /** Kept from frame to frame, for what must ease (which names are up, and how far). Yours to fill; emptied on a new project. */
  memory: Map<string, unknown>
}

/** Where a layer ended up: its middle, size and turn, frame units. For selecting and dragging it in the viewport. */
export type Box = { x: number; y: number; w: number; h: number; rot: number }
