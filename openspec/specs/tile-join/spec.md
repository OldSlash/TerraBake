# tile-join Specification

## Purpose

Joins the tiles of one coordinate system back into one city file on our side, so that a
reader that wants one file gets the same lines, buildings and points as the tiles hold
and polygons within the simplification tolerance, with credits recomputed.

## Requirements

### Requirement: Join command

`terrabake join <area>... | --all` SHALL join the tiles of an area already baked, from its
point set or from its tiles in its grid strip, into `data/baked/<area>.city.parquet` with
`<area>.NOTICE.txt`, `<area>.report.json` and, with `--ids`, `<area>.ids.tsv`. It SHALL
not change or remove any tile.

#### Scenario: Join after a bake

- **WHEN** Tokyo's point set exists and `terrabake join tokyo` is run
- **THEN** the joined file, its notice and its report exist in `data/baked/` and the set is
  unchanged

#### Scenario: No set

- **WHEN** an area has no tile set
- **THEN** the command exits with code 1, names the area and says to bake it first

### Requirement: Join as part of the bake

With `[output] join = true`, `terrabake bake` SHALL join the set it baked in the same way,
and SHALL afterwards remove the set's city files and the city part of `set.json` unless
`keep_tiles` is true, keeping every other file; the joined file's report then also holds
the set's report.

#### Scenario: Tiles not kept

- **WHEN** an area with no terrain tiles is baked with `join = true` and `keep_tiles =
  false`
- **THEN** `data/baked/<area>.city.parquet` exists, `data/baked/<area>/` does not, and the
  joined report holds the set's accounting

#### Scenario: Terrain tiles stay

- **WHEN** the same bake runs on an area whose set folder holds terrain tiles
- **THEN** the terrain tiles, their notice and report and the terrain part of `set.json`
  stay, and no city tile is left

### Requirement: Data enhanced in the joined file

With `[data_enhancement] enabled = true`, the default, a join SHALL correct the data over the whole
map before the file is encoded and mark the file ("Corrected data" of the city file format): the
widths and places of streets and decks, what stands over a street or ends under a deck, the
mouths of passages, and the mapped trees on ways, in houses and in water. The tiles SHALL keep the
data as they stand. The result SHALL NOT depend on the number of threads or the system. The report
SHALL count what was corrected. With `enabled = false` the joined file SHALL hold the data as the
tiles have them.

#### Scenario: Enhancement on

- **WHEN** a set is joined with the enhancement on, by `terrabake join` or by the bake
- **THEN** both files are the same, their header holds `data_enhancement` true, and no tile changed

#### Scenario: Enhancement off

- **WHEN** the same set is joined with `enabled = false`
- **THEN** the header holds `data_enhancement` false, and lines, buildings and points are those of the tiles

### Requirement: Older maps enhanced afterwards

`terrabake enhance <file>...` SHALL take joined city files of any version that is read whose data are not enhanced and write each under its
own name into another folder, `enhanced` beside it or that of `--out`: the same bytes a join with the enhancement on gives
from the same rows, with copies of the map's terrain, notices and reports, the notice and the report saying what was done. The
given file SHALL stay as it is. It SHALL refuse a tile by itself, a file whose data are enhanced already, and a file that is there already
unless `--force` is given, and SHALL never write over the given one. It SHALL need neither the fetched data nor the tiles.

#### Scenario: Old map

- **WHEN** a map joined without the enhancement is given
- **THEN** the written city file is the one a join of the same tiles with it writes, byte for byte

#### Scenario: Second time

- **WHEN** a map with enhanced data is given
- **THEN** the command fails, saying that they are enhanced already

### Requirement: Sets of tiles enhanced

`terrabake enhance <folder>...` SHALL take the folder of a point set or of the grid and write the set, with the data of every city tile
enhanced, into a folder of the same name in another folder, `enhanced` beside it or that of `--out`, with copies of its terrain tiles and notices; its
`set.json` SHALL hold `data_enhancement` true. The set itself SHALL stay as it is. A line that tiles have in pieces SHALL be corrected as a whole,
so that its pieces meet at the border of two tiles. A set wider than 14 km SHALL be done in windows of 8 km, each with what lies 3 km around it. A set that is enhanced, and one that is there already unless `--force` is
given, SHALL be refused, and so SHALL a join of enhanced tiles.

#### Scenario: Set of an area

- **WHEN** the set of an area is enhanced whose joined map is enhanced too
- **THEN** both have the same houses and trees

#### Scenario: Road across a border

- **WHEN** a road moved to its left is cut by the border of two tiles of one window
- **THEN** both pieces have the same place there

### Requirement: One system only

A join SHALL take tiles of one system, one release, one set of tile header settings and
the tool version that joins them, and SHALL be refused, naming the area and the cause, for
an area whose tiles lie in more than one strip, for a tile whose file or side file is
missing or damaged, and for a set baked by another tool version.

#### Scenario: Area across a strip border

- **WHEN** an area baked in grid mode has tiles in strips 139 and 140
- **THEN** `terrabake join` exits with code 1 naming both strips and writes nothing

#### Scenario: Tile changed since baking

- **WHEN** a tile of a set was changed after the bake
- **THEN** `terrabake join` exits with code 1 naming the tile and writes nothing

### Requirement: Buildings and points copied

Buildings, road points, trees, terrain points and infrastructure features SHALL be copied
from their tiles unchanged; in the joined file every terrain point lies in the whole-map
block, and an infrastructure feature in the block owning the centre of its box, or the
whole-map block when it is larger than a block.

#### Scenario: Buildings of a set

- **WHEN** a set is joined
- **THEN** the joined file holds every building of every tile once, with the same vertices
  and columns

#### Scenario: Terrain points of a set

- **WHEN** a set holding terrain points in several tiles is joined
- **THEN** the joined file holds each once, with its kind and `zs`, in the whole-map block

#### Scenario: Infrastructure of a set

- **WHEN** a set baked with `types = ["power"]` is joined
- **THEN** the joined file holds every power feature of every tile once, whole, with its
  kind and height

### Requirement: Line pieces joined

Pieces of one key SHALL be taken in order of distance, pieces of equal distance in the
order that continues the row; where a piece ends on a cut and the
next starts on it at the same point, they SHALL be joined, dropping a point added by the
cut (code 1), keeping a vertex on the border once (code 2), dropping spans of that vertex
alone and merging equal spans that meet there. A line joined at every cut SHALL lose its
key and distance.

#### Scenario: Road across three tiles

- **WHEN** a road with a bridge span cut into three pieces in three tiles of a set is joined
- **THEN** the joined file holds it as one row without key or distance, with the same
  vertices, spans and heights as the road before cutting

#### Scenario: Bridge starting on a border

- **WHEN** a bridge span begins at a vertex of a road lying on a border between two tiles
- **THEN** the joined road holds that vertex once, the bridge span from it, and no span of
  one vertex

#### Scenario: Line leaving the set

- **WHEN** a river crosses the set's outer border twice, leaving and coming back
- **THEN** the joined file holds two rows with the same key, each with the distance of its
  first piece and its cut codes at the outer border

### Requirement: Parts rebuilt

Where a piece ends at its line's own end and the next piece of the key starts at its own
start with a distance at least the piece's distance plus its drawn length less 1 dm, both
SHALL go into one row as separate parts, so that a line of several parts joined at every
cut equals the line before cutting. A part lying wholly outside the set between two parts
inside it is not seen: the parts on both sides go into one row.

#### Scenario: Water line of two parts

- **WHEN** a water line of two parts, each crossing a tile border, is joined
- **THEN** the joined file holds one row with two parts equal to the line before cutting

### Requirement: Polygons merged along tile borders

Pieces of one layer and kind that share an edge on a tile border SHALL be merged into one
polygon on the unit grid, then cleaned, validated and wound like every polygon. Their
vertices SHALL be kept, and edges on the set's outer border SHALL stay.

#### Scenario: Lake across four tiles

- **WHEN** a lake covers the corner shared by four tiles of a set
- **THEN** the joined file holds one water polygon with no edge on the four tiles' inner
  borders

#### Scenario: Forest at the set's border

- **WHEN** a forest goes on past the set's outer border
- **THEN** its joined polygon keeps its edges along that border

### Requirement: Joined polygons within the tolerance

Every joined polygon layer SHALL lie, per kind, within the layer's tolerance plus one
unit's diagonal (1 m water, 2 m green and land use, plus 0.15 m at 0.1 m) of the same kind's
polygons rounded and merged but not simplified, as the Hausdorff distance both ways between
the filled shapes on the set's extent. A gap narrower than the tolerance may close.

#### Scenario: Polygons against the unsimplified ones

- **WHEN** the joined water, green and land use polygons of a test area are compared with
  that area's unsimplified merged polygons of each kind
- **THEN** every distance stays within the bound, and the report of the test names the
  largest per kind

### Requirement: Same result at every tile size

Joining an area baked at 500 m, 1 000 m and 2 000 m SHALL give the same buildings, road
points and trees, and the same lines with the same vertices, spans, heights, columns and
distances.

#### Scenario: Three tile sizes on real data

- **WHEN** an area of 4 × 4 km around each test area's anchor and Kobe's is baked from its
  fetch at 500 m, 1 000 m and 2 000 m and each set is joined
- **THEN** the three joined files hold equal buildings, points and lines by that rule, and
  their polygons meet "Joined polygons within the tolerance"

### Requirement: Credits of the joined file recomputed

The joined file's attribution and notice SHALL be built from the joined features: each
joined feature credits every dataset its pieces credit, counted under the first source of
its piece of smallest Overture id, as the tiles' side files give them.

#### Scenario: Counts of a joined file

- **WHEN** the notice of a joined file is read
- **THEN** its counts per dataset add up to the joined file's features per layer, and its
  credit line names exactly the datasets of the set's tiles

### Requirement: Blocks of the joined file

The joined file SHALL take `[format] block_m` of the set's settings, its blocks counted
from the system's origin and lined up with the tiles, a whole-map block for features larger
than a block, and as `extent_m` the smallest rectangle of whole tiles holding the set.

#### Scenario: Joined test area

- **WHEN** the 1 000 m set of a 10 × 10 km test area is joined with blocks of 2 000 m
- **THEN** the joined file's `extent_m` is [−5000, −5000, 5000, 5000], `block_min` is
  [−3, −3] and `blocks_x` is 6

### Requirement: Join report

The joined file's report SHALL give per layer the features of the tiles, the features
written, the pieces joined and the polygons merged, the sizes as for any city file, and
the time and memory peaks of the join.

#### Scenario: Pieces accounted for

- **WHEN** the join report of a set is read
- **THEN** for every line layer the pieces in the tiles minus the pieces joined away equal
  the rows written

### Requirement: Join in bounded memory

The join SHALL read the tiles one at a time, SHALL keep in memory only the pieces of the
groups whose last tile is not read yet, besides what decides which pieces belong together,
and SHALL write the joined file block by block. Its report SHALL give the most pieces kept
waiting at once. The joined file, its notice, its id file and its report but for run
figures SHALL NOT depend on this.

#### Scenario: Same joined files as before

- **WHEN** the sets of each test area and Kobe are joined by this change's code and by the
  code before it, with and without `--ids`
- **THEN** every joined file, notice and id file has the same SHA-256, and the reports are
  equal once their run times and memory figures are left out

#### Scenario: Bangkok 100 × 100 km joined

- **WHEN** the 100 × 100 km point set around Bangkok's anchor is joined
- **THEN** the join finishes on the owner's machine, and its report gives the process's
  peak memory and the most pieces kept waiting

#### Scenario: A river through many tiles

- **WHEN** a synthetic set holds a line cut into pieces in twenty tiles of one column and a
  lake merged from four tiles
- **THEN** the joined file equals the one joined with every tile in memory, and the most
  pieces kept waiting is at most the river's and the lake's pieces together

### Requirement: Nodes joined

The join SHALL carry every node of the pieces into the joined rows, at the vertex that
holds it there. A node held by both pieces at a joint SHALL be held once. Nodes of
different tiles on one tile grid line at the same x and y SHALL become one node, whatever
their heights;
every other node SHALL stay apart. The joined file SHALL number its nodes anew, from 0 in
the order they first appear in it.

#### Scenario: Road across three tiles with a junction on a border

- **WHEN** a road cut into three pieces has a connector on a border vertex where a side
  road in the other tile ends, and the set is joined
- **THEN** the joined road holds that node once, the side road holds the same number on
  its end, and the file's numbers run from 0 without a gap

#### Scenario: Set without a graph

- **WHEN** a set baked with the graph off is joined
- **THEN** the joined file has no graph columns and the same bytes as a join before this
  change

### Requirement: Cut anchors joined

The join SHALL write into the joined file's `cut_anchors` the three integers of every cut
end that needs an anchor and is left at the set's border, taken from the tile whose piece it
is, in the joined file's order, and none for a cut it closes; and into its `anchorless_rows`
its rows built from listed pieces that have a cut end and an end of their own.

#### Scenario: Line leaving and coming back

- **WHEN** a viaduct leaves the set at its east border at height 80 and comes back across
  it farther north
- **THEN** the joined file holds two rows of its key, and `cut_anchors` holds the integers of
  the leaving end and of the returning start, in the rows' order

#### Scenario: Tunnel leaving the set

- **WHEN** a rail line in a tunnel all the way starts inside the set and leaves it at its
  border
- **THEN** the joined file lists its row in `anchorless_rows`, and its cut end holds its own
  cut point at distance 0 as its anchor

#### Scenario: Set without cut ends that need an anchor

- **WHEN** no piece of a set has a cut end that needs an anchor
- **THEN** the joined file holds neither field and has the bytes the join gave before this
  change

### Requirement: Tiles of a join

A point join SHALL take every city tile of the set's folder. A grid join SHALL take the
tiles of the area's outline, from its area file, with the tile edge of the grid's
`set.json`, and SHALL stop, naming the tile, when one is missing. Neither SHALL join a
point set whose `set.json` has no city part.

#### Scenario: Grid tile missing
- **WHEN** one tile of an area's outline is removed from its strip and the area is joined
- **THEN** the command exits with code 1 naming the tile and writes nothing

#### Scenario: Move stopped halfway
- **WHEN** a point set bake was stopped while its files moved into place and the area is
  joined
- **THEN** the command exits with code 1 and says to bake the area again
