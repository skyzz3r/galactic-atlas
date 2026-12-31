/**
 * What the interface has no button for: code that takes part in every frame, in the preview, in
 * stills and in films alike. The MCP server (mcp/) puts them in; so can the browser console.
 *
 * They are never part of a project, so opening somebody's link cannot run anything. Like the rest of
 * the studio they may be asked for any moment in any order, several times a frame: what they do must
 * follow from the time they are given and from nothing else.
 */
import type { Group } from 'three'
import type { Take } from './camera.ts'
import type { Ctx, Sight } from './gfx/types.ts'
import type { Project } from './model.ts'
import type { Stage } from './stage.ts'

export type Extra = {
  /** Change the camera or any number of the picture. Give back what differs: `eye` and `at`, or `pose`, `roll`, `fov`, `on`, `s: { exposure: 1 }`. */
  camera?: (k: Take, p: Project) => (Partial<Omit<Take, 's'>> & { s?: Record<string, number> }) | void
  /** Moments at which that camera cuts, so that no motion blur runs across. */
  cuts?: number[]
  /** Once for every moment drawn, after the map is set. `root` is a group in the scene for its own things. */
  frame?: (o: { root: Group; k: Take; t: number; p: Project; stage: Stage }) => void
  /** Over the flat layers, in frame units: the short side is 1080. */
  draw?: (ctx: Ctx, sight: Sight, p: Project) => void
  end?: () => void
}
export const extras = new Map<string, Extra>()
