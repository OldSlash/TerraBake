# Design

## Context

See proposal.md for why. Today (`docs/ARCHITECTURE.md`, Geometry, Bake, Terrain, Data and
formats):

- `citybake.projection.LocalProjection.for_box` takes the WGS84 radii at the box centre's
  latitude and maps every vertex by x = (λ − west) · m_x, y = (φ − south) · m_y. The header
  states `origin`, `m_per_degree` and `box`; the viewer turns a camera in degrees into
  metres with the same two numbers and matches a terrain file by `origin`, `m_per_degree`
  and `box`.
- Every layer clips to the box on that plane, [0, width] × [0, height]. Blocks of 2 km are
  counted from the corner (`citybake.blocks`, negative centres clamped to column 0).
- The terrain grid has points at i · 5 m, j · 5 m from the corner, mapped back to degrees
  by the plane's affine inverse and then to Web Mercator pixels with `np.tan` and
  `np.arcsinh`; its blocks are counted from its first point.
- The bake reads the fetch's box from the manifest, not the area file; area files hold a
  name and a box, refused above 50 km a side.

### Where degrees become metres, or a function outside IEEE 754's five reaches a file

Found by reading the modules of the bake, terrain and viewer paths and by `grep` over `src/`,
`tools/`, `experiments/` and `viewer/` for `math.`, `np.` transcendental functions,
`hypot`, `dist`, `**`, `LocalProjection`, `origin`, `m_per_degree` and `box` (2026-11-25;
line numbers at `935f1da`, before change 23).

| # | Place | What it does | Reaches | In this change |
|---|---|---|---|---|
| 1 | `src/citybake/projection.py` 41–79 | the plane's constants with `math.radians`, `sin`, `cos`, `sqrt`, `** 1.5`; affine `forward`, `forward_coords`, `inverse` | every vertex; header `origin`, `m_per_degree` | the transverse Mercator on our math |
| 2 | `src/citybake/geometry.py` 119–144, 515 | `decode_and_project`, `map_box_m`, `inside_by_box_centre`, `clip_to_box`, the polygon and line paths | every polygon and line layer, the clip region | new projection; the extent as clip region; densifying |
| 3 | `layers/buildings.py` 232, `water.py` 167, `green_areas.py` 110, `land_use.py` 141, `road_points.py` 127–133, `trees.py` 38–45, `segments.py` 182, 279–298 | layers that project and clip against `width_m` and `height_m` themselves | vertices, kept features | same |
| 4 | `layers/segments.py` 229 | exact positions of checked span boundaries, projected | report (`placement_error_m`) | new projection |
| 5 | `src/citybake/spans.py` 158–171 `edge_lengths` | `np.radians`, `np.sin`, `np.cos`, `np.sqrt`, `w**3` (NumPy's power), `np.hypot` | where span boundaries are inserted | our math |
| 6 | `spans.py` 174–207 `geodesic_lengths`, `exact_position` | `geographiclib` (Python's `math` inside) | report only | kept as the reference; left out of the byte comparison |
| 7 | `spans.py` 244–250 `place_boundaries` | `math.dist` | which vertex a boundary takes | our norm |
| 8 | `src/citybake/heights.py` 216, 247, 827–828 | `np.hypot` | lengths, grades, the heights `zs` | our norm |
| 9 | `layers/segments.py` 552 `_slope_changes` | `np.hypot` | protected vertices, so kept vertices | our norm |
| 10 | `layers/segments.py` 459, 664; `layers/walls.py` 73 | `np.hypot` | report (grades, placement error, wall lengths) | our norm |
| 11 | `layers/water.py` 117, 128, 131 | NumPy `.sum()` of float areas | report | a sum in a fixed order |
| 12 | `src/citybake/pipeline.py` 147–149, 205–220 | blocks across the box's width; `origin`, `m_per_degree`, `box` | header, block indices | `system`, `extent_m`, `block_min` |
| 13 | `src/citybake/blocks.py` 59–88 | blocks counted from the corner | block index, row group order | counted from the origin |
| 14 | `src/citybake/terrain.py` 25–31 `tile_xy` | `math.radians`, `math.tan`, `math.asinh`, `math.pi` | which tiles are fetched | our math |
| 15 | `terrain.py` 34–44 `tile_range` | `LocalProjection.for_box` for the margin | which tiles are fetched | our math |
| 16 | `terrain.py` 47–56, 160–162 `pixel_position` | `np.radians`, `np.tan`, `np.arcsinh`, `np.pi` | sampled heights, source per point | our math |
| 17 | `terrain.py` 123–142 `build_grid` | grid from the corner, affine inverse | terrain heights | grid from the origin, inverse projection |
| 18 | `src/citybake_cli/terrain_bake.py` 155–156, 220–224 | `LocalProjection.for_box`; `origin`, `m_per_degree`, `box` | terrain header | `system`, `extent_m`, `box` |
| 19 | `src/citybake_cli/areas.py` 29–36 `side_lengths_m` | `math.radians`, `sin`, `cos`, `sqrt`, `** 1.5` | the 50 km refusal; now also the default size | our projection |
| 20 | `src/citybake_cli/bake.py` 152–154, 208–212 | km² from `box` and `m_per_degree`; the box in the notice | report, `citybake stats`, notice | from `extent_m`; anchor and size in the notice |
| 21 | `src/citybake_cli/inspect_data.py` 66–98, 186–195 (127) | its own plane (`math.radians`, `sin`, `cos`, `sqrt`, `** 1.5`), `np.hypot`; `geographiclib` | `inspection.json` | the area's projection; `geographiclib` stays the reference |
| 22 | `tools/find_views.py` 196–207, 252–267 | `math.cos(math.radians(...))`, 111 320 and 110 600 m per degree, `math.hypot` | `viewer/views.json` (targets, distances) | the area's projection |
| 23 | `experiments/format-bench/inputs.py` 140, `bench.py` 152–153 | `LocalProjection`; old header fields | the measurement's inputs | new projection and header |
| 24 | `src/citymap/schema.py` 229–235; `src/citymap/terrain.py` 59–62, 114–148 | required header fields; terrain grid and blocks from the first point | both formats | new fields |
| 25 | `viewer/params.js` 39–44, 125–136; `viewer/main.js` 550–553, 687–689 | terrain matching; camera from `origin` and `m_per_degree`; ground and default camera from `box` | drawing only | `viewer/projection.js`, `system`, `extent_m` |
| 26 | `viewer/drape.js` 18–80 | terrain grid from (0, 0) | drawing only | from `first_point` |
| 27 | GEOS through Shapely: `simplify`, `intersection`, `union_all`, `make_valid`, `area`, `is_simple` | floating point inside GEOS | every polygon and line | unchanged; the Windows and Linux check catches a difference |

The viewer's own drawing math (`Math.hypot`, `Math.atan2` and others in `segments.js`,
`markings.js`, `drape.js`) reaches no file and stays.

## Goals / Non-Goals

**Goals:**
- One system per area, from its anchor, the same in the city file and the terrain file.
- No result on the way to a baked file that depends on a C library, NumPy's loops or the
  CPU; a check on a second system that proves it for one area.
- Files that still read, draw and compare in the viewer as before, apart from the moved
  geometry.

**Non-Goals:**
- Tiles, strips, joining, the fetch with a margin, the warning that replaces the 50 km
  refusal.
- A correctly rounded math library; our functions need to be the same everywhere, and
  close, not exact.

## Decisions

### Our own math, from the five correctly rounded operations

A module `citybake.ieeemath` gives `sin`, `cos`, `tan`, `atan`, `atan2`, `asin`, `exp`,
`log`, `sinh`, `cosh`, `tanh`, `asinh`, `atanh` and `norm` (√(x² + y²)) on NumPy arrays,
a single number being a 0-d array, so there is one code path. Only these operations are
used: `+`, `−`, `×`, `÷`, `sqrt`, `abs`, `floor`, `where`, comparisons, `frexp` and
`ldexp` (exact), and integer arithmetic. Argument reduction is fixed: sine and cosine by
multiples of π/2 with π/2 split into three parts (Cody and Waite), arctangent to
|x| ≤ tan(π/12) by the identities of 1/x and of the sum of angles, exponent by multiples
of ln 2 split into two parts and `ldexp`, logarithm by `frexp` and the series of
atanh((m − 1)/(m + 1)). Polynomials are evaluated by Horner's rule with their coefficients
as decimal literals, which Python parses to the same double everywhere. The hyperbolic
functions come from `exp` with a series for small arguments, the inverse ones from `log`
with a series for small arguments; `asin(x)` is `atan2(x, √(1 − x²))`. No `np.dot`,
`np.polyval`, `np.einsum` or reductions, which may fuse or reorder operations.

Read: IEEE 754 fixes the result of addition, subtraction, multiplication, division and
square root to the correctly rounded one; Python's float operations and NumPy's
element-wise `add`, `subtract`, `multiply`, `divide` and `sqrt` are those operations, and
CPython evaluates `a * b + c` as two of them, never fused. The functions of `math` and
NumPy's `sin`, `cos`, `tan`, `arcsinh`, `power` and `hypot` are not covered by that rule.
Alternatives considered: a correctly rounded library as a dependency (none is in the
stack, and the owner's decision asks for our own); keeping `math` and checking the bits on
two systems only (rejected: the C libraries differ by design, so the check would fail or
pass by luck).

Tests: each function against `math` on 10 000 seeded inputs over the range the bake uses
it in, within 4 units in the last place; the SHA-256 of the result bits of 100 000 seeded
inputs per function and for the projection, recorded once and checked on every run, so
that the Linux run of `pytest` checks the bits too; and a test that reads the modules of
the bake path with Python's `ast` and fails on any call of `math`'s or NumPy's
transcendental functions, `hypot`, `dist`, `pow`, `np.power`, `np.dot`, `np.polyval` or a
`**` whose exponent is not an integer literal (the way the import-direction test reads
imports).

### The transverse Mercator of EPSG method 9807, in Krüger's fourth-order series

The forward projection follows EPSG Guidance Note 7-2 for method 9807: Q = asinh(tan φ) −
e · atanh(e sin φ), β = atan(sinh Q), η₀ = atanh(cos β sin Δλ), ξ₀ = asin(sin β cosh η₀),
then ξ and η by the four terms h₁ … h₄ in n, E = B · η, N = B · ξ − M₀, with M₀ the same
northing of the anchor. The inverse takes the four terms h′₁ … h′₄, β′ = asin(sin ξ′ /
cosh η′), Q′ = asinh(tan β′), then Q″ = Q′ + e · atanh(e tanh Q″) a fixed eight times and
φ = atan(sinh Q″), Δλ = asin(tanh η′ / cos β′). The multiple angles sin 2kξ, cosh 2kη come
from the angle-addition recurrence of sin 2ξ, cos 2ξ, sinh 2η and cosh 2η, which needs only
the five operations. The core takes the ellipsoid, the scale and the false easting and
northing as arguments, so that the worked example of the guidance note can be a test
whatever ellipsoid and scale it uses; the bake always passes WGS84, 1 and 0. The anchor's
constants (M₀, B, the h terms) are computed with the same functions when the projection is
built.

Computed on 2026-11-25 on the owner's machine with a throwaway script that evaluates these
formulas on Python's `math` ("the sketch" from here on; not the implementation): the
fourth-order series stays within 0.2 µm of the sixth-order one within 2° of the central
meridian up to 80° latitude, so the shorter form costs nothing; the round trip is exact to
1.4e-14°; each iteration for Q″ shrinks its error by about e² ≈ 0.0067, so eight leave it
far below one unit in the last place. Alternatives considered: the sixth-order series of
Karney (2011) (more terms for no measurable gain); an iteration until the change stops
(the same result here, but a fixed count is simpler to reason about on two systems).

Tests: the guidance note's worked example for method 9807, its numbers copied into the
test with the note named, within 1 mm; 1 000 seeded pairs per test area against
`geographiclib` within 1 µm per metre (computed with the sketch: 0.29 to 0.30 µm); pairs
50 km east of Bangkok's anchor within 3.2 cm per km (the scale error there, x² / 2R², is
3.1 cm per km); a point 1 000 m up the meridian within 1 mm.

### Anchor and size in the area files; the fetch keeps the box

`areas/*.toml` gain `anchor` and `size_m`. The five test areas and Kobe (its area file is
local) get the box's centre, written as the decimal the box's comment names (for example
139.753, 35.685), and `size_m = [10000, 10000]`: the area files say the box is "5 km to each
side of the centre", and the owner decided that they keep 10 × 10 km. Computed with the
sketch: the boxes measure 9 993 to 10 009 m through their centres (their degrees were
rounded to four places), and the 10 km areas reach past their boxes by 0 (Osaka), 1.2
(Kobe), 3.2 (Boston), 4.3 (Bangkok), 6.0 (Tokyo) and 6.3 m (Kamikōchi) at most. A feature
lying wholly in that strip is not in the fetch; any feature whose box reaches into the
fetched box is. The fetch still takes `box`, so the raw data of release `2026-11-18.0`
stays valid; fetching the area with a margin is change 26. The bake reads the anchor and
size from the area file (`--areas-dir` as today) and reports the strip's width. Without
`anchor` and `size_m`, the box's centre and its width and height through it, rounded to
whole metres, are taken, so a local area file with a box only keeps working. An anchor
outside the box is refused, as a sign of a typing error. Alternatives considered: sizes of
the boxes as measured (9 993 × 10 008 m for Tokyo; rejected: not the 10 km the files
intend); a new fetch with wider boxes (rejected: it is change 26's, and a fetch now may
bring a newer release than the files of change 23).

### Coordinates from the anchor

x and y are counted from the anchor and are negative west and south of it: ±50 000 units
for a 10 km area, far inside the 32-bit columns. Measured on 2026-11-25 on the owner's
machine on the files of 2026-11-24, re-encoded with `citymap.city_bytes` at `935f1da` with
their coordinates moved to the box's centre and their blocks unchanged: −0.07 % (Kobe) to
+0.16 % (Osaka) in size, so the sign costs nothing.

### Blocks counted from the anchor

A feature's block is column ⌊x / B⌋, row ⌊y / B⌋ of its bounding-box centre, with Python's
floor division on integers; `block_min` is the block of the extent's south-west corner and
the index (r − r₀) · `blocks_x` + (c − c₀); the order is the Morton curve of (c − c₀,
r − r₀), inside a block that of the centre's offset from the block's corner; the whole-map
block stays. A 10 km area around its anchor spans columns −3 to 2 with 2 km blocks: six
instead of five, the outer ones half wide.

Measured on 2026-11-25 on the owner's machine (the files of 2026-11-24, re-encoded at
`935f1da` with their coordinates moved to the box's centre and their blocks counted from
it): with 2 km blocks +3.0 % (Tokyo), +1.8 % (Osaka), +10.1 % (Kamikōchi), +5.7 % (Boston),
+4.0 % (Bangkok), +6.1 % (Kobe). The cost is the extra row groups: Tokyo's report gives
341 379 bytes outside the column chunks for its 223 row groups, about 1.5 KB each. The same emulation with 2.5 km blocks gave −2.3 to −20.8 %, with
5 km −8.1 to −55.4 %. The block edge is the setting `[format] block_m`; this change keeps
2 km, which the owner decided on, and the owner may choose another from these numbers (2 km
and 5 km are whole multiples of the 500 m and 1 km tiles the next changes plan; 2.5 km is
not a multiple of 1 km). Alternative considered: blocks counted from the extent's corner
(rejected: the owner's decision; blocks would not line up with tiles or another area).

### The header names the system

`system` is an object: `projection` `transverse-mercator`, `ellipsoid` `WGS84`,
`longitude_of_origin`, `latitude_of_origin`, `scale_factor` 1; `extent_m` is the area in
metres from the origin; `box` stays as the box the data was fetched for; `block_min` and
`blocks_x` give the block grid. Two files belong to one system when their `system` objects
are equal. Alternatives considered: an EPSG code (a transverse Mercator at an arbitrary
anchor has none); a WKT or PROJ string (every reader would need a parser, and it invites
converting vertices on load, which the owner ruled out); keeping `origin` and
`m_per_degree` beside the new fields (they describe a plane the file no longer uses).

### Long edges densified in degrees

An edge longer than 1 000 m, measured with the ellipsoid edge length of our math, is cut
into ⌈L / 1 000 m⌉ equal pieces by linear interpolation in degrees, after decoding and
before projecting, for every line and ring of every layer (one helper in
`citybake.geometry`). Computed with the sketch for Tokyo: a straight edge in degrees bends
by 1.41 cm over 1 km, 8.8 to 9.4 cm over 2.5 km and 1.4 to 1.5 m over 10 km once projected.
The new vertices are not protected: simplification keeps them where the bend exceeds the
layer's tolerance (from about 8 km of edge at 1 m) and removes them where it does not. For
segments the lengths that place span boundaries are measured along the densified line;
computed with `geographiclib`, the length along a line straight in degrees differs from the
geodesic between its ends by 0.008 mm over 2.5 km, 0.6 mm over 10 km and 12.7 mm over
27.7 km, all below the 0.1 m unit. Alternative
considered: `shapely.segmentize` (it measures in degrees, not metres).

### Span placement, heights and every norm on our math

`edge_lengths` keeps its formula (the two radii of curvature at the edge's middle
latitude, which the tests already hold within 1e-6 of `geographiclib`; read in
`src/citybake/spans.py` and `docs/ARCHITECTURE.md`) on our `sin`, `cos` and `sqrt`, with
`w * w * w` for `w**3`. `np.hypot` and `math.dist` in `heights.py`, `spans.py`,
`layers/segments.py` and `layers/walls.py` become `ieeemath.norm`. `geographiclib` stays
the reference for the report's check of span boundaries, the tests and the inspection's
range check: it measures, and its figure is left out of the byte comparison. The water
areas of the report are summed with `math.fsum`, which is exactly rounded and so does not
depend on the order NumPy chooses.

### Terrain on the same system

The terrain grid takes `extent_m` from the area: points at whole multiples of `cell_m` from
the origin, from `first_point` = (⌊west / cell⌋, ⌊south / cell⌋) to the first multiple on
or past the east and north edges, so a 10 km area at 5 m has 2 001 × 2 001 points as
today. Its blocks are counted from the origin like the city file's, so a 2 km terrain block
and a 2 km city block cover the same ground, as they do today when both start at the
corner. Each point goes to degrees by our inverse projection, then to its Web Mercator pixel
by gy = (½ − atanh(sin φ) / 2π) · 2^z · size − ½ on our `atanh` and `sin` (atanh(sin φ) is
asinh(tan φ)), and the Mapterhorn source tile at zoom 12 by the same function; the fetch's
`tile_xy` and `tile_range` use the same functions, and the fetch still covers the box with
its margin (`terrain-fetch` is unchanged). The terrain bake stops when a point needs a tile
the fetch neither stored nor recorded as absent; the areas reach at most 6.3 m past their
boxes (above) and the fetch's margin is 50 m, so the fetches of 2026-11-24 still cover them,
which that check confirms. Alternatives considered: keeping the terrain blocks from the
grid's first point (rejected: the terrain and city block grids would no longer line up);
fetching terrain again (not needed, per the margin).

### The viewer converts only the camera

`viewer/projection.js` is a JavaScript copy of the forward projection with the same series
on JavaScript's `Math` functions: it converts the target of `?cam=` and of the named views,
which reach no file, so a last-bit difference moves a camera by nanometres. A Node test
compares it with numbers printed by the Python projection for Tokyo's box corners within
1 mm. The viewer matches a terrain file by `system` and `extent_m`, draws the ground over
`extent_m`, aims the default camera at its centre, builds the terrain mesh from
`first_point`, and refuses a file without `system`. Alternative considered: a copy of our
own math in JavaScript (rejected: nothing the viewer computes reaches a file, and two
copies would have to be kept in step).

### The inspection and the view finder measure in the area's projection

`inspect_data.LocalPlane` and the scaled degrees of `tools/find_views.py` are replaced by
the area's projection from `citybake.projection`, so the code has one way from degrees to
metres. The inspection still clips to the fetched box (in degrees, then projects), as its
figures describe the fetched data. The overview's distance comes from `size_m`. The named
views are written again; their test is unchanged.

### The check on Windows and Linux

Tokyo is baked on both systems from the same raw files, area file and settings: the city
file and the terrain file, with their notices and the id file. A small tool,
`tools/compare_bakes.py`, compares two folders: the SHA-256 of each file, and for the
reports the JSON without `steps_seconds`, `total_seconds`, `memory` and
`placement_error_m`, which hold the run's times, memory peaks and the `geographiclib`
check. It names the first file that differs, and for a city or terrain file the first line
of the canonical dumps that differs. Tokyo is taken because it holds every layer, decks,
ramps and tunnels, and terrain from GSI. Linux: WSL is not installed on this machine
(`wsl --list` answered so on 2026-11-25) and no other Linux is known here, so setting one
up (WSL 2 with a distribution and Python 3.14, a few GB, system-wide; an estimate) is
explained to the owner and confirmed before anything is installed; the Python packages
come from
`requirements-lock.txt`, which has wheels for Python 3.14 on Linux (`AGENTS.md`). If a file
differs, the cause is found from the dump; if it is GEOS, the change stops and is revised
with the owner along the owner's fallback: clipping at edges in our own integer code, and
GEOS's overlay on a fixed grid of 0.1 m.

### Old files out of the way, then everything baked again

As `AGENTS.md` asks: the city and terrain files of the five test areas and Kobe, with
their reports, notices and id files, move to `data/baked-before/24-anchor-projection/` and
stay until the owner accepts the change; then every area and its terrain are baked again,
the named views written again and every view shot again.

## Risks / Trade-offs

- [Our functions are slower than one multiplication per vertex] → estimate: some hundred
  array operations per vertex, a few seconds per area for a few million vertices and the
  terrain's four million points; the bake and terrain bake times are measured against
  change 23's.
- [An error in a series or a reduction] → the tests against `math`, the guidance note's
  example and `geographiclib` catch it before any bake.
- [GEOS gives other bits on Linux] → the check names the first differing feature; the
  change is revised with the owner as above.
- [The files grow by 1.8 to 10.1 % from the extra blocks] → measured; the block edge is a
  setting the owner can change.
- [Features lying wholly in the strip of up to 6.3 m past a box are missing] → counted in
  the report as the strip's width; the fetch with a margin (change 26) closes it.
- [The owner does not approve a Linux install] → the check cannot run; the change records
  that and the owner decides whether to accept it untested on Linux.
- [Every picture changes] → geometry moves by up to about 3.6 m at the corners of Boston's
  area (computed as 5 km · tan φ₀ · Δφ, the old plane's stretch there), and template trees
  stand on a grid counted from the anchor; every view is looked at and the record explains
  the differences, as the regression requirement of `visual-acceptance` asks; the new
  images become the accepted set that later comparisons start from.
- [Python patch versions differ between the two systems] → float operations and `json`'s
  shortest repr of floats do not depend on them; the check would show it.

## Migration Plan

1. Move the old files as above. 2. Add `anchor` and `size_m` to the area files. 3. Bake
every area and its terrain, write the views, shoot. The viewer refuses files baked before
this change with an error naming `system`. Rolling back is restoring the moved files, the
area files and the branch.

## Open Questions

- Whether the owner wants another block edge than 2 km, given the sizes measured above.
  It changes a setting, not this change's specs or tasks.
