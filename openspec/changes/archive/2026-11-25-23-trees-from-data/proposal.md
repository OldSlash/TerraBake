# Proposal: 23 trees from data

## Why

The city file carries two things about trees, and both are the wrong way round.

- **Template trees are a drawing rule written into the format.** Every header holds
  `tree_spacing` (200 units, from `[green] tree_spacing_m = 20.0` in `bake.toml`), and the
  format spec holds the rule by which every reader must place trees in forest on that
  grid. The grid is a choice of the program that draws the map, not a fact of the data: a
  game may want another density, another pattern or no template trees at all, and today a
  different density means baking every area again.
- **The trees the data has never reach the file.** `land` holds trees mapped one by one
  as points (6 496 to 13 033 per city, none in Kamikōchi; `AGENTS.md`), but the bake writes
  them only when `[green] single_trees` is true, and it is false. Every baked file drops
  them as "single tree".
- The tests keep a second copy of the viewer's tree rule in Python
  (`tests/tree_rule.py`) only to check that the viewer places the trees the format
  prescribes.

The owner decided on 2026-11-25: the grid of template trees leaves the format and becomes
a setting of the viewer, placed in the map's own coordinates; trees mapped in the data are
written as the `trees` layer whenever the data has them; `single_trees` and
`tree_spacing_m` go; the Python copy of the rule goes and the viewer keeps its rule and
its own tests. This is the first change of the tile map line of work (`AGENTS.md`, Git
flow), on the branch `tile-map`.

What the layer costs, measured on 2026-11-25 on the owner's machine: the `trees` layer
baked by `citybake.layers.trees` at `935f1da` from the raw files of release `2026-11-18.0`,
added to each city file baked on 2026-11-24, and the file encoded with
`citymap.city_bytes` with and without it:

| Area | Tree points in `land` | Written | Outside the box | Bytes added |
|---|---|---|---|---|
| Bangkok | 13 033 | 13 032 | 1 | 100 305 (2.3 %) |
| Tokyo | 6 998 | 6 996 | 2 | 100 983 (1.8 %) |
| Osaka | 6 496 | 6 496 | 0 | 95 091 (1.5 %) |
| Kamikōchi | 0 | 0 | 0 | 12 (an empty layer in the header) |
| Boston | 12 808 | 12 807 | 1 | 102 994 (3.2 %) |
| Kobe (a local area) | 1 239 | 1 239 | 0 | 37 991 (1.9 %) |

The layer's bake took 0.01 to 0.02 s per area in the same run.

Problems this solves:

- A drawing rule and its parameter bind every reader of the format to one look.
- A change of tree density needs a new bake of every area.
- The data's mapped trees are dropped from every file.
- A second implementation of a viewer rule lives in the Python tests.

## What Changes

- **BREAKING (format):** the header field `tree_spacing` goes, and with it the format
  spec's requirements on the tree spacing, the placement rule and trees in forest. The
  format keeps `format_version` 0 (`AGENTS.md`: the file formats have no versions yet);
  the spec, the golden files `green` and `land_use` and both readers' tests change, and
  the areas are baked again.
- The `trees` layer (code 6) is baked by every bake that includes it, which every bake
  does unless `--layers` leaves it out: each point of `land` with subtype tree inside the
  box, one vertex each. An area whose data has no tree points (Kamikōchi) gets the layer
  with no features.
- `[green] single_trees` and `[green] tree_spacing_m` go from `bake.toml`, from the
  settings and from the header's `settings`. A `[green]` table that names them, or any
  other key it does not know, stops the bake with an error naming the key.
- The green layer no longer counts mapped trees as dropped ("single tree"): it skips them
  as it skips every row it does not take. Its report loses the "single trees" figure; the
  tree layer's own figures and accounting count them.
- The viewer takes the grid of template trees from `&treestep=<metres>` (20 m by default,
  a whole number of the file's coordinate units), counted from the file's coordinate
  origin, and no longer reads it from the file. The placement rule moves unchanged from
  the format spec into the viewer spec, stated for cells west and south of the origin
  too. With the default step the trees stand exactly where they stand today.
- `tests/tree_rule.py` and `tests/test_trees.py` go. The viewer's tests pin the candidates
  of a few cells, negative ones among them, as numbers taken from the rule before this
  change.
- The old city files move to `data/baked-before/23-trees-from-data/` and the five test
  areas and Kobe are baked again; the terrain files stay.
- `docs/ARCHITECTURE.md` and `AGENTS.md` (the line "Trees are never stored in the file"
  becomes: template trees are never stored; trees mapped in the data are the `trees`
  layer).

Out of scope:

- drawing the mapped trees in the viewer (the layer is read, dumped and counted; how it is
  drawn is a later choice);
- template trees in parks, along streets or beside mapped trees;
- any attribute of a mapped tree beyond its position (species, height, crown);
- trees in `land` mapped as anything other than points;
- the placement rule itself, the tree's look and its clearances (roads, water, buildings,
  open land use), which stay as they are;
- `--treestep` in the screenshot tool;
- the projection and the tiles, which the next changes of the line take on.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `city-file-format`: no tree spacing in the header and no tree placement rule; the tree
  point layer is not tied to a setting.
- `bake-green-areas`: mapped trees always their own layer, skipped by the green layer; no
  tree settings in `[green]`.
- `bake-report`: the green figures lose single trees; the tree layer gets its figures.
- `viewer`: the grid step of template trees from `?treestep=`; the placement rule and the
  forest test moved here from the format.

## Impact

- Code: `src/citybake/settings.py`, `src/citybake/pipeline.py` (header),
  `src/citybake/layers/trees.py`, `src/citybake/layers/__init__.py` and
  `src/citybake_cli/bake.py` (no switch for the layer), `src/citybake/layers/green_areas.py`,
  `bake.toml`; `viewer/params.js`, `viewer/main.js`, `viewer/green.js`.
- Tests: `tests/test_trees.py` and `tests/tree_rule.py` removed; `tests/test_green.py`,
  `tests/test_citymap.py`, `tests/golden_cities.py`; `testdata/golden/green.*` and
  `testdata/golden/land_use.*`; `viewer/green.test.mjs`, `viewer/landuse.test.mjs`,
  `viewer/params.test.mjs`.
- Size: about 95 to 103 KB more per city file with mapped trees (measured above); the
  header loses a few bytes.
- Pictures: none should change, since the viewer does not draw the new layer and its
  default grid equals the old one; the screenshots are compared with the newest accepted
  sets.
- Docs: `docs/ARCHITECTURE.md` (green, trees, the bake, the format, the configuration, the
  viewer, the decisions), `AGENTS.md`.
- Order: the first change of the line; change `24-anchor-projection` is written before
  this one is applied and touches none of the requirements this change modifies or
  removes. Independent of change 20 (`20-no-credit-on-screen`), planned and not applied:
  if 20 is applied first, the comparisons of this change's pictures follow its rules.
