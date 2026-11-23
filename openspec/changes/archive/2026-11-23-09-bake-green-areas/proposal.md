# Proposal: 09 bake green areas

## Why

Without green areas every park is bare ground: the Imperial Palace grounds, Boston Common
and the forest of the mountain area would show nothing. The owner decided that forest is
drawn schematically, like the buildings: template trees placed by a fixed rule inside
forest polygons, never stored in the file, and that parks and grass are baked as well.
Forest exists twice in Overture, from two unrelated sources; change 02 compared them and
the owner chose.

## What Changes

- The green layer of the bake: parks and grass from `land_use` and `land`, forest from
  the source chosen after change 02, merged per kind, clipped, simplified, kept with a
  kind code; forest of `land_cover` taken at its finest level only.
- Single trees mapped one by one: baked as a point layer if the owner decided so after
  change 02, otherwise dropped and counted.
- The green layer, its kind table, the optional tree point layer and the rule that places
  template trees, in the format spec. The rule uses integer arithmetic only, so every
  reader places the same trees.
- The credit of the land cover data, which owes its own line, through the attribution
  table.
- Green figures in the bake report.
- The viewer draws green areas in their place in the drawing order and places template
  trees in forest by the rule, as instances of one mesh, leaving out trees that stand on
  a road or trail ribbon.
- Visual acceptance with green items per area, and regression of earlier views.

Out of scope: terrain and elevation, tree species, seasons, other land use.

## Capabilities

### New Capabilities

- `bake-green-areas`: the rules that turn Overture parks, grass and forest into the
  green layer, and single trees into the optional point layer.

### Modified Capabilities

- `city-file-format`: adds the green layer, its kind table, the tree point layer and the
  tree placement rule.
- `bake-report`: adds green figures.
- `licensing`: adds the land cover credit.
- `viewer`: adds green areas and template trees.
- `visual-acceptance`: adds the green items per area.

## Impact

- New code: `citybake.layers.green`; green and tree drawing in the viewer.
- City files grow by one or two layers; golden files gain green areas and a tree grid
  case.
- Problems solved: bare ground where parks and forest are; trees that would differ from
  one load or reader to the next.
