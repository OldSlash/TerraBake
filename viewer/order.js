// The drawing order of the viewer's meshes (three.js renderOrder). Flat layers write no
// depth, so this order alone decides what shows where they overlap: the trench openings
// into the stencil buffer, what fills them behind their trenches, the ground, the base kinds of land use, park and grass, forest,
// the surface kinds of land use, the cliff bands, water, the flat structures of the infrastructure
// layer (bridge outlines, piers, quays, platforms), the ground ribbons of roads and rail, the road
// markings on them, the ghost tunnels; then everything that stands up, with the depth
// buffer (deck markings with it, pushed toward the camera by polygon offset).
export const ORDER = {
  openings: -1,
  pits: -0.4,
  ground: 0,
  landUseBase: 0.5,
  green: 1,
  forest: 2,
  landUseSurface: 2.5,
  cliffs: 2.75,
  water: 3,
  infrastructure: 3.5,
  ribbons: 10,
  markings: 11,
  ghosts: 50,
  raised: 100,
  decks: 100.2, // and walls: what may be thinner than a pixel, blended over what stands behind it
  buildings: 100
}
