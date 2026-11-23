// The drawing order of the viewer's meshes (three.js renderOrder). Flat layers write no
// depth, so this order alone decides what shows where they overlap: the trench openings
// into the stencil buffer, the ground, the base kinds of land use, park and grass, forest,
// the surface kinds of land use, water, the ground ribbons of roads and rail, the ghost
// tunnels; then everything that stands up, with the depth buffer.
export const ORDER = {
  openings: -1,
  ground: 0,
  landUseBase: 0.5,
  green: 1,
  forest: 2,
  landUseSurface: 2.5,
  water: 3,
  ribbons: 10,
  ghosts: 50,
  raised: 100,
  buildings: 100
}
