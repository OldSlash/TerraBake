# Design

## Context

See proposal.md for why. Today:

- `src/citybake/pipeline.py` writes `tree_spacing` into every header as
  `round(settings.green.tree_spacing_m / settings.unit_m)`, 200 with the shipped
  `bake.toml`. The format spec ("Tree spacing in the header", "Tree placement rule",
  "Trees in forest only", "Green kind and tree spacing key") makes every reader place the
  same trees from it.
- `viewer/main.js` draws template trees only when the header holds a whole `tree_spacing`
  above 0, and `viewer/green.js` places them: grid cells counted from (0, 0), today the
  box's south-west corner, a hash of 32-bit integer operations, the even-odd rule over the
  forest's rings, then the viewer's clearances (ribbons, water, buildings, the open land
  use kinds).
- `src/citybake/layers/trees.py` is switched by `[green] single_trees` (false in
  `bake.toml`) through `enabled(settings)`, the only layer with such a switch
  (`citybake.layers.is_enabled`, called by the pipeline and by `citybake_cli.bake` for the
  default layer list). When it is off, `green_areas` counts every tree point as dropped
  ("single tree"); when it is on, `trees` writes them and `green_areas` counts 0.
- `[green]` in `src/citybake/settings.py` refuses wrong values but not unknown keys, unlike
  `[heights]` and `[walls]`.
- `tests/tree_rule.py` is a Python copy of the rule; `tests/test_trees.py` compares it with
  the viewer under Node on 100 × 100 cells and on the golden forest.

## Goals / Non-Goals

**Goals:**
- No drawing rule and no viewer parameter in the format; the data's mapped trees in every
  file that includes the layer.
- The viewer's pictures unchanged with its default grid.
- A grid that depends only on the file's coordinates, so files that share a coordinate
  system get one continuous grid.

**Non-Goals:**
- Drawing the mapped trees; a new tree rule; tiles.

## Decisions

### The grid is the viewer's, counted from the file's coordinate origin

The step comes from `?treestep=` in metres; the viewer turns it into S = step / unit
coordinate units of the file and places cell (i, j) from the file's own (0, 0), the
"map's own coordinates" of the owner's decision. Read: `placeTrees` in `viewer/green.js`
already counts cells from (0, 0) (`Math.floor(x0 / spacing)`), so only the source of S
changes. Files that share a coordinate system share the grid, which the later tile changes
of this line need. Alternatives considered: keeping `tree_spacing` in the header as a hint
that readers may override (rejected: a hint still ties a viewer choice to the bake and to
every file); counting cells from each forest polygon's corner (rejected: the trees would
jump when a polygon's outline changes).

### Default 20 m, so nothing moves

The viewer's default is 20 m. Read: `bake.toml` sets `tree_spacing_m = 20.0`, the unit is
0.1 m and every baked header holds 200; with the same S and the same origin the candidates
are the same, so every picture without and with terrain must equal its accepted image
(checked with `--compare`, task 5.3). A file baked before this change keeps its
`tree_spacing`; the viewer ignores it, and with the default the result is the same.

### The step must be a whole number of units

A step that is not a number above 0 or not a whole number of the file's units fails the
page with an error naming `treestep`. The candidate rule is in integers, so S must be one.
Read: `checkTerrainStep` in `viewer/params.js` refuses a ground step that is not a whole
multiple of the terrain file's spacing, with the same tolerance of 1e-9 of the step for
the division. Alternative considered: rounding to the nearest unit (rejected: the trees
would be placed on a grid other than the one asked for, silently).

### The rule unchanged, stated for negative cells

The hash, the candidate position, the forest test and the size factor move word for word
from the format spec into the viewer spec; the products are stated modulo 2³² so that cells
west and south of the origin are defined (coordinates below 0 exist today for buildings
that reach past the box's edge, and the next changes of the line count coordinates from an
anchor inside the area). Computed on 2026-11-25 with both `tests/tree_rule.py` and
`viewer/green.js` at S = 200: cell (3, 5) at (728, 1060), (−1, 0) at (−200, 20), (−1, −1)
at (−143, −127), (−7, 12) at (−1392, 2442), (100, −100) at (20144, −19924); the two agree,
so `Math.imul` and `>>> 0` already give the products modulo 2³² for negative cells.

### The Python copy goes; the viewer's tests keep fixed numbers

`tests/tree_rule.py` and `tests/test_trees.py` are deleted, as the owner decided. Before
they go, the candidates of a set of cells (the five above, (0, 0), and the same cells at
S = 37, a step that is not a power of ten) are printed from the Python copy and written
into `viewer/green.test.mjs` as literal numbers, so that a change of the viewer's rule
still fails a test. The even-odd test in `tests/test_trees.py` goes with the copy; the
viewer's tests already cover the clearing and the clearances.

### Mapped trees always, no switch

The `trees` module loses `enabled`, and since it is the only layer with a switch, the
registry's `is_enabled` hook goes with its two callers; a later layer that needs one adds
it back. Read: `grep` over `src/` finds `enabled` only in `layers/trees.py`,
`layers/__init__.py`, `pipeline.py` and `citybake_cli/bake.py`. `--layers` still chooses
the layers, as for every other layer. Alternative considered: keeping `single_trees` with
the default true (rejected by the owner's decision: the setting goes).

### The green layer skips tree points without counting them

`kinds_of` stops marking tree points, and the drop reason "single tree" and the figure
`single_trees` go. Each layer's accounting adds up on its own (read = written + dropped,
`bake-report`), and the tree layer now reads, writes and drops these points itself;
counting them in the green layer too would report as dropped what the file holds. The
green layer already skips rows it does not take without counting them ("Sources by
kind"). Alternative considered: a green figure of tree points seen (rejected: the tree
layer's own `mapped_points` figure says the same).

### An empty layer where the data has no trees

An area without tree points gets the `trees` layer with no features. Read: the pipeline
appends every baked layer and `citymap.city_bytes` lists it in `layers` with no row group;
measured on Kamikōchi (proposal) the header grows by 12 bytes. Other layers already behave
so in areas without their features. Alternative considered: leaving an empty layer out of
the file (rejected: one rule for all layers, and a reader can tell "baked, none found"
from "not baked").

### Unknown keys in `[green]` are refused

`[green]` refuses any key but `forest_source` and `land_cover_level`, as `[heights]` and
`[walls]` already refuse unknown keys (read in `src/citybake/settings.py`). Without it a
leftover `single_trees = false` would be ignored silently while it seems to switch trees
off.

### Old files out of the way, then a new bake

As `AGENTS.md` asks for a format change: the city files of the five test areas and Kobe,
with their reports, notices and id files, move into `data/baked-before/23-trees-from-data/`
before the new bake, and stay until the owner accepts the change; the terrain files stay
in `data/baked/` (their format and their `origin`, `m_per_degree` and `box` do not
change), so the pictures with terrain can be taken.

## Risks / Trade-offs

- [A reader outside this repository relies on `tree_spacing`] → none is known; the viewer
  was the only one, and readers skip header fields they do not know.
- [The writer's bytes for the golden files `green` and `land_use` change] → they are
  written again and their dumps edited by hand, as for any format change; the test that
  catches changed writer bytes keeps guarding every other golden file.
- [The files grow by about 95 to 103 KB per city] → measured (proposal); the owner chose
  to keep the data's trees.
- [Nobody looks at the mapped trees, since the viewer does not draw them] → the dump,
  `citybake stats`, the report and the conformance check read them; drawing them is left
  to a later change.
- [A tree point on the box's edge] → kept, as today (the layer keeps points on the box's
  edges); which tile owns a point is decided in the tile changes of this line.

## Migration Plan

Move the old city files as above, bake again, compare the pictures. The viewer still reads
files baked before this change (it ignores their `tree_spacing` and places the same trees
with its default). Rolling back is restoring the moved files and the branch.
