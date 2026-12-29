# city-file-format Specification

## Purpose

Defines the city file: one file per baked area that holds the map's layers as integer
geometry in a local grid with their attributes, readable without the tool that wrote it.

## Requirements

### Requirement: Header facts

Every city file SHALL state: the format name and the format version; the
coordinate unit in metres; the block edge in metres and the block grid; the coordinate
system; the area's extent in metres; the box the data was fetched for, in degrees; the
Overture release; the data licence `ODbL-1.0`; the attribution line; the tool name and
version; and the bake settings used.

#### Scenario: Header read

- **WHEN** any city file is read
- **THEN** every fact listed above is present in its header with its value

### Requirement: Units come from the file

A reader SHALL take the coordinate unit, the block edge, the block grid and the
coordinate system from the file's header and SHALL NOT assume default values.

#### Scenario: Unusual unit

- **WHEN** a file written with a unit of 0.25 m is read
- **THEN** coordinates convert to metres with 0.25, and to degrees only through the system
  the header names

### Requirement: Whole features in blocks

No feature SHALL be cut at a block border. Each feature SHALL belong to the block that
holds the centre of its bounding box. A file MAY have one block that covers the whole map
for features larger than a block.

#### Scenario: Feature across a border

- **WHEN** a building straddles the border of two blocks
- **THEN** it is stored once, whole, in the block holding its bounding-box centre

### Requirement: Rings with roles

Polygon features SHALL store their rings with the outer ring counter-clockwise and holes
clockwise in the x-east, y-north frame, the closing vertex not repeated, and each ring's
role, outer or hole, stated explicitly. A feature MAY have several outer rings. The role
table SHALL be 0 outer, 1 hole, 2 line, 3 point; roles 2 and 3 SHALL occur only in the
infrastructure layer, and both readers SHALL refuse them in any other layer, naming the row
group.

#### Scenario: Reader without area arithmetic

- **WHEN** a reader reads a polygon with a hole without computing signed areas
- **THEN** it tells the hole from the outer ring by the stated role

#### Scenario: Line role in the land use layer refused

- **WHEN** a land use row holds a part of role 2
- **THEN** both readers refuse the file, naming the row group

### Requirement: Code tables

Every coded attribute SHALL use a code table defined in this specification, with 0
meaning unknown. A reader SHALL accept a code it does not know and treat it as unknown.

#### Scenario: Unknown code

- **WHEN** a file holds a road class code that the reader's table lacks
- **THEN** the reader returns the feature with that code and does not fail

### Requirement: Forward compatibility

A reader SHALL skip header fields, columns and layers it does not know and SHALL read the
rest of the file.

#### Scenario: Newer column

- **WHEN** a file holds a column added by a later bake
- **THEN** an older reader reads every column it knows and ignores the new one

### Requirement: Integrity

The content of every block SHALL be covered by a checksum that the reader verifies before
using the block.

#### Scenario: One byte changed

- **WHEN** one byte inside a block is changed
- **THEN** reading that block fails with an integrity error naming the block

### Requirement: One kind of error on damaged input

A reader SHALL check every count and size against the bytes that remain before allocating
memory, SHALL refuse sizes above stated limits, and SHALL report any damage with one error
type naming the block where it can. No other kind of error SHALL leave the reader.

#### Scenario: Truncated file

- **WHEN** a valid file is cut short at any byte
- **THEN** reading it raises the format's error type and nothing else

#### Scenario: Absurd count

- **WHEN** a feature count in a block is set to four billion
- **THEN** reading fails with the format's error type before memory for it is allocated

### Requirement: Reader output as flat arrays

The reader SHALL return each block's layers as one array per column, coordinates as
absolute integers, with offset arrays marking where each feature and each ring begins.

#### Scenario: Offsets

- **WHEN** a block with three buildings is read
- **THEN** the feature offset array has four entries and the last equals the number of
  rings

### Requirement: Canonical dump

The canonical dump SHALL print every header field in name order, then every layer in
file order with every feature, ring and vertex, in one fixed text notation: integers in
decimal, floating-point values as the hexadecimal digits of their IEEE 754 binary64 bits,
strings as JSON strings, one line per item, newline-terminated.

#### Scenario: Same file, same dump

- **WHEN** the same file is dumped twice
- **THEN** the two dumps are byte-identical

### Requirement: Layout is one Parquet file

A city file SHALL be one Apache Parquet file, named `<area>.city.parquet`, holding one
table with one row per feature of every layer. Its key-value metadata SHALL hold the
header as one JSON object, UTF-8, under the key `citymap`. A reader SHALL find the header
there and SHALL NOT rely on any other key-value entry.

#### Scenario: Header found

- **WHEN** the file's key-value metadata is read
- **THEN** the entry `citymap` holds a JSON object whose `format` is `citymap` and whose
  `format_version` is 1

### Requirement: Header fields of place and units

The header SHALL hold `format` (string, `citymap`), `format_version` (integer, "Format versions"),
`unit_m` and `block_m` (numbers, metres), `system` (object, see "Coordinate system of the
file"), `extent_m` (west, south, east, north of the area in metres from the system's
origin), `box` (west, south, east, north of the box the data was fetched for, degrees),
`block_min` (the column and row of the first block) and `blocks_x` (integer: columns of
the block grid).

#### Scenario: Conversion to degrees

- **WHEN** a vertex is stored as (x, y)
- **THEN** its longitude and latitude are the inverse of the transverse Mercator that
  `system` names, at x × `unit_m` and y × `unit_m` metres; no stored metres per degree
  take part

#### Scenario: Extent of a test area

- **WHEN** the city file of Tokyo is read
- **THEN** its `extent_m` is [−5000, −5000, 5000, 5000], and its `system` names the
  anchor 139.753, 35.685

### Requirement: Header fields of origin and contents

The header SHALL hold `release`, `license` (`ODbL-1.0`) and `attribution` (strings),
`tool` (object with `name` and `version`), `settings` (object: the bake settings),
`layers` (object: the name and code of each layer present) and `row_groups` (one object
per row group in file order, with the integers `layer`, `block`, `rows`, `start`,
`length` and `crc32`). A reader SHALL ignore header fields it does not know.

#### Scenario: Newer header field

- **WHEN** a header holds a field `lod` that the reader does not know
- **THEN** the reader reads the file and the dump lists the field like any other

### Requirement: Layer codes

The column `layer` SHALL hold the layer's code: 1 `buildings`, 2 `segments` (roads and
rail), 3 `water_areas`, 4 `water_lines`, 5 `green_areas`, 6 `trees`, 7 `walls`,
8 `land_use`, 9 `road_points`, 10 `terrain_points`, 11 `infrastructure`; 0 is unknown. The
header's `layers` object and the dump SHALL use these names. A reader SHALL return rows of a
layer code it does not know as a layer named `layer<code>`.

#### Scenario: Unknown layer

- **WHEN** a file holds rows with layer code 99
- **THEN** the reader returns them as layer `layer99` and reads the rest of the file

### Requirement: Common columns

Every row SHALL have the required columns `layer` (INT32, logical INT 8, the layer code),
`block` (INT32, the block index, -1 for the whole-map block), `kind` (INT32, logical
INT 16, 0 unknown), `x0`, `y0` (INT32, the first vertex in units from the system's
origin), `part_sizes` (LIST of INT32, vertices per part), `part_roles` (LIST of INT32,
logical INT 8: 0 outer ring or line part, 1 hole) and `xs`, `ys` (LIST of INT32, each
vertex minus `x0`, `y0`).

#### Scenario: Absolute coordinates

- **WHEN** a feature has `x0` 1200 and `xs` [0, 35, 35]
- **THEN** its vertices' x are 1200, 1235 and 1235

### Requirement: Column consistency

Lists SHALL be Parquet's three-level LIST with required elements. `part_sizes` and
`part_roles` SHALL have the same length, the sum of `part_sizes` SHALL equal the length
of `xs` and of `ys`, and the first element of `xs` and `ys` SHALL be 0. Columns a layer
adds SHALL be optional and null in rows of other layers.

#### Scenario: Sizes do not add up

- **WHEN** a row's `part_sizes` add up to 7 and its `xs` has 6 values
- **THEN** the reader fails with its format error naming the row group

### Requirement: Row groups and order

Each row group SHALL hold the rows of one layer and one block. Row groups SHALL follow
the order of layer codes, and within a layer the blocks along the Morton curve of their
column and row, the whole-map block last; rows within a block SHALL follow the Morton
curve of the centre of their bounding box, ties broken by the Overture id. The header's
`row_groups` SHALL list the row groups in file order with their layer, block and row
count.

#### Scenario: Row group listing agrees

- **WHEN** a reader compares the header's `row_groups` with the file's row groups
- **THEN** they agree in number, order and row counts, or the file is damaged

### Requirement: Encoding and compression

Every column chunk SHALL be compressed with ZSTD at the level stated in
`settings.zstd_level` (at most 19), written without dictionary, with PLAIN encoding for
values and RLE for repetition and definition levels. A reader SHALL accept any encoding
and compression the Parquet format defines that its Parquet library supports.

#### Scenario: Default settings

- **WHEN** a file is written with the default settings
- **THEN** its unit is 0.1 m, its block edge 2 000 m and its zstd level 19

### Requirement: Row group checksum

For each row group the header SHALL hold `start`, the file offset of its first column
chunk, `length`, the total stored size of its column chunks, and `crc32`, the CRC-32
(IEEE 802.3, as computed by zlib) of the file's bytes from `start` for `length` bytes. A
reader SHALL check that `start` and `length` agree with the file's own column chunk
metadata and that the checksum matches before decoding the row group.

#### Scenario: Changed byte in a column chunk

- **WHEN** one byte of a row group's column chunks is changed
- **THEN** the reader fails with its format error naming that row group's layer and block

### Requirement: Limits

A reader SHALL refuse a header larger than 1 MiB, more than 1 000 000 row groups, more
than 10 000 000 rows in a row group, more than 100 000 000 list values in one column of
a row group, and a row group whose uncompressed size exceeds 1 GiB, before decoding it.

#### Scenario: Oversized header

- **WHEN** the `citymap` entry is 2 MiB long
- **THEN** the reader fails with its format error before parsing it

### Requirement: Dump header lines

The canonical dump SHALL start with the line `citymap-dump 0`, followed by one line
`header <path> <value>` for each leaf of the header, sorted by path. The path joins object
keys and list indices with `.`; an empty object or list is a leaf written `{}` or `[]`.
Every line of the dump ends with a newline.

#### Scenario: Nested header field

- **WHEN** the header's `tool` is `{"name": "terrabake", "version": "0.1.0"}`
- **THEN** the dump holds the lines `header tool.name "terrabake"` and
  `header tool.version "0.1.0"`

### Requirement: Dump feature lines

After the header the dump SHALL hold, for each layer in order of code,
`layer <name> <code> <features>`; for each feature `feature <index> block <block> kind
<kind>`, then `attr <column> <value>` per layer column the reader knows, sorted by name,
then per part `part outer <n>`, `part hole <n>`, `part line <n>` or `part point <n>` by its
role, followed by n lines `vertex <x> <y>` in absolute units.

#### Scenario: One square

- **WHEN** a file holds one building with one outer ring of four vertices
- **THEN** its dump ends with `part outer 4` followed by four `vertex` lines

#### Scenario: Point part

- **WHEN** a file holds a power tower at (500, 700)
- **THEN** its dump holds `part point 1` followed by `vertex 500 700`

### Requirement: Dump values

In the dump a number that is an integer below 2^53 in absolute value SHALL be written in
decimal; any other number as `f64:` and the 16 lower-case hexadecimal digits of its IEEE
754 binary64 bits, most significant first; a string as a JSON string escaping only `"`,
`\` and characters below U+0020 (`\b \f \n \r \t`, others `\u00xx`); and `true`,
`false`, `null` as such. The column `line_key` SHALL be written in decimal at any size.

#### Scenario: Float in the header

- **WHEN** the header holds `unit_m` 0.1
- **THEN** the dump holds the line `header unit_m f64:3fb999999999999a`

#### Scenario: Key in the dump

- **WHEN** a piece's key is 18351268143890333129
- **THEN** the dump holds the line `attr line_key 18351268143890333129`, not an `f64:`
  value

### Requirement: Building layer

A city file SHALL have a layer named `buildings` holding, per feature: its rings with
roles, its height and lower height in decimetres as unsigned integers, its height source
code, its group code and its parts flag.

#### Scenario: Building read back

- **WHEN** a building of height 12.0 m from floors, lower height 0, group residential,
  without parts is written and read
- **THEN** the reader returns height 120, lower height 0, the source code for floors, the
  residential group code and the flag false

### Requirement: Building columns

The building layer (code 1) SHALL add four optional columns: `height_dm` and
`min_height_dm` (INT32, logical unsigned INT 16, decimetres), `height_source` (INT32,
logical unsigned INT 8) and `has_parts` (BOOLEAN). Its group code SHALL be the common
column `kind`. The dump SHALL print them as `attr` lines, `has_parts` as `true` or
`false`.

#### Scenario: Building in the dump

- **WHEN** a building of height 12.0 m from floors is dumped
- **THEN** its lines include `attr height_dm 120` and `attr height_source 2`

### Requirement: Height source codes

The height source code table SHALL be: 0 unknown, 1 measured height, 2 floors, 3 class
default, 4 fallback.

#### Scenario: Fallback code

- **WHEN** a building got the 6 m fallback height
- **THEN** its height source code is 4

### Requirement: Building group codes

The building group code table SHALL be: 0 unknown, 1 residential, 2 commercial, 3
industrial, 4 civic and education, 5 religious, 6 transport, 7 agricultural, 8 outbuilding
(garage, shed, roof), 9 other.

#### Scenario: Code table in both readers

- **WHEN** a building with group code 6 is dumped by both readers
- **THEN** both print the code 6

### Requirement: Segment layer

A city file SHALL have a layer named `segments` holding, per feature: its parts with
their vertices, its kind (1 road, 2 rail), its class code, its subclass code, its spans,
each with a kind code, a value, and the first and last vertex index counted over the
feature's vertices, the height of each vertex in decimetres or none when every vertex lies
on the ground, and its one-way flag.

#### Scenario: Segment read back

- **WHEN** a rail segment with one bridge span over vertices 2 to 5 is written and read
- **THEN** both readers return kind 2, the rail class code, and one span of kind bridge
  from vertex 2 to vertex 5

#### Scenario: Heights read back

- **WHEN** a road segment of four vertices with heights 0, 33, 65, 65 and the one-way flag
  set is written and read
- **THEN** both readers return the heights 0, 33, 65, 65 and the flag true

### Requirement: Span kinds

The span kind code table SHALL be: 1 bridge (no value), 2 tunnel (no value), 3 order
(value: the drawing level, signed), 4 width (value: decimetres), 5 indoor (no value),
6 covered (no value), 7 structure (value: what a bridge is built as), 8 beside (value: on
which sides of an edge the deck goes on: 1 left, 2 right, and 4 or 8 more where a walk or
rails lie there), 9 corrected width (value: decimetres), 10 shift, 11 east and 12 north
(values: centimetres).
Kinds 8 to 12 SHALL be in a file with enhanced data only ("Corrected data").
A reader SHALL keep and ignore spans of a kind it does not know.

#### Scenario: Negative order

- **WHEN** a span of kind order with value −1 is written and read
- **THEN** both readers return −1

#### Scenario: Indoor span

- **WHEN** a span of kind 5 over vertices 0 to 3 is written and read
- **THEN** both readers return an indoor span from vertex 0 to vertex 3

### Requirement: Road and rail class tables

The specification SHALL hold one code table for road classes and one for rail classes,
taken from the classes Overture documents and change 02 counted, with 0 for unknown and
a separate subclass table that includes the link subclass.

#### Scenario: Link road

- **WHEN** a road segment has the subclass link
- **THEN** it carries the link subclass code from the table

### Requirement: Segment columns

The segment layer (code 2) SHALL add three optional columns: `class` and `subclass`
(INT32, logical unsigned INT 8) and `spans` (LIST of INT32 with required elements). Its
kind code (1 road, 2 rail) SHALL be the common column `kind`, and `class` SHALL be read in
the road or the rail class table by that kind. `spans` SHALL hold four values per span,
in order: kind code, value (0 for kinds without a value), first vertex and last vertex.

#### Scenario: Class by kind

- **WHEN** a segment has kind 2 and class 3
- **THEN** it is a subway, from the rail class table

### Requirement: Spans checked by the readers

A reader SHALL refuse a `spans` list whose length is not a multiple of four, or a span
whose first vertex is negative, after its last vertex, or, of kinds under 8, whose last vertex is not a
vertex of its feature.

#### Scenario: Span outside its feature

- **WHEN** a segment with six vertices holds a span whose last vertex is 6
- **THEN** both readers fail with their format error naming the row group

### Requirement: Dump of a list column

The dump SHALL print a list column as `attr <column>` followed by each value, separated
by single spaces, in stored order; an empty list as `attr <column>` alone.

#### Scenario: Spans in the dump

- **WHEN** a rail segment with one bridge span over vertices 2 to 5 is dumped
- **THEN** its lines include `attr spans 1 0 2 5`

### Requirement: Road class codes

The road class code table SHALL be: 0 unknown, 1 motorway, 2 trunk, 3 primary,
4 secondary, 5 tertiary, 6 residential, 7 living_street, 8 unclassified, 9 service,
10 pedestrian, 11 footway, 12 steps, 13 path, 14 track, 15 cycleway, 16 bridleway. A
class value the table does not hold SHALL be written as 0.

#### Scenario: Footway

- **WHEN** a road segment of class footway is baked
- **THEN** its class code is 11

### Requirement: Rail class codes

The rail class code table SHALL be: 0 unknown, 1 standard_gauge, 2 narrow_gauge,
3 subway, 4 light_rail, 5 monorail, 6 tram, 7 funicular.

#### Scenario: Tram

- **WHEN** a rail segment of class tram is baked
- **THEN** its class code is 6

### Requirement: Subclass codes

The subclass code table SHALL be: 0 none, 1 link, 2 sidewalk, 3 crosswalk,
4 parking_aisle, 5 driveway, 6 alley, 7 cycle_crossing.

#### Scenario: Sidewalk

- **WHEN** a footway with subclass sidewalk is baked
- **THEN** its subclass code is 2

### Requirement: Water polygon layer

A city file SHALL have a layer named `water_areas` holding, per feature, its rings with
roles. Water polygons carry no kind, since they are merged across kinds.

#### Scenario: Island read back

- **WHEN** a water polygon with one island is written and read
- **THEN** both readers return one outer ring and one hole

### Requirement: Water line layer and kind table

A city file SHALL have a layer named `water_lines` holding, per feature, its parts with
their vertices and a kind code from this table: 0 unknown, 1 river, 2 stream, 3 canal,
4 drain, 5 ditch, 6 other.

#### Scenario: Canal read back

- **WHEN** a canal line is written and read
- **THEN** both readers return kind code 3

### Requirement: Water lines are line parts

The water line layer (code 4) SHALL store its lines as parts of role 0 and its kind code
in the common column `kind`; it adds no column of its own besides the four line piece
columns. The water polygon layer (code 3) SHALL store `kind` 0.

#### Scenario: Water dump

- **WHEN** a canal line of a file without the line piece columns is dumped
- **THEN** its feature line ends with `kind 3` and it has no `attr` lines

#### Scenario: Water line in a tile dumped

- **WHEN** a canal line of a tile file is dumped
- **THEN** its feature line ends with `kind 3` and its only `attr` lines are the four line
  piece columns

### Requirement: Green layer and kind table

A city file SHALL have a layer named `green_areas` holding, per feature, its rings with
roles and a kind code: 0 unknown, 1 park, 2 grass, 3 forest.

#### Scenario: Forest read back

- **WHEN** a forest polygon with a clearing is written and read
- **THEN** both readers return kind 3, one outer ring and one hole

### Requirement: Tree point layer

A city file baked with the tree point layer SHALL have a layer named `trees` holding, per
feature, one vertex: the position of a tree mapped one by one in the data. Readers SHALL
accept a file without it.

#### Scenario: Layer absent

- **WHEN** a file has no `trees` layer
- **THEN** both readers read the file and report no tree points

#### Scenario: Trees read back

- **WHEN** a file with two mapped trees is written and read
- **THEN** both readers return a `trees` layer of two features, each with one part of one
  vertex and kind 0

### Requirement: Height and one-way columns

The segment layer (code 2) SHALL add two more optional columns: `zs` (LIST of INT32 with
required elements), one signed height in decimetres per vertex of the feature in vertex
order over all its parts, or empty when every height is 0; and `oneway` (BOOLEAN).

#### Scenario: Segment on the ground

- **WHEN** a segment whose every vertex has height 0 is written
- **THEN** its `zs` list is empty, and both readers return height 0 for every vertex

### Requirement: Format versions

The bake SHALL write city files of version 1, whose header SHALL hold `data_enhancement`, true where the data
of the file are enhanced ("Corrected data") and false in any other. A reader SHALL read version 0 as well, whose data are never
enhanced, and SHALL refuse any other version, naming it, and a file of version 1 whose `data_enhancement` is neither true
nor false. Terrain files keep version 0.

#### Scenario: Older map

- **WHEN** a joined file of version 0 is read
- **THEN** both readers give its rows, and it counts as one whose data are not enhanced

#### Scenario: Newer map

- **WHEN** a file says version 2
- **THEN** both readers refuse it, naming the version

### Requirement: Corrected data

A file whose data are enhanced SHALL hold `data_enhancement` true and what was corrected in the lists below; any other city file
SHALL hold none of these lists.

- Segments: a row SHALL keep the vertices, heights, nodes and spans of kinds 1 to 7 of the data. The
  corrections SHALL stand in `spans` after them, as kinds 8 to 12. Their first and last vertex
  SHALL count the vertices of the line once every edge with a bridge span and without a tunnel span
  whose heights are not both 0 is divided into round(length / 30 m) equal parts, halves rounded up;
  the points between the parts SHALL NOT be stored. For kinds 8 and 9, and for the only span of kind 10 of a line, the range 0 to 0
  SHALL stand for the whole line. A vertex in a span of kind 10 SHALL lie so far to the left of its place in the data,
  square to the way from the vertex before it to the one behind it in its part of the line, in the places of the data;
  between two such spans, which SHALL stand in the order of the line, the shift SHALL go over from the one to the other
  evenly by the length of the way in the data; before the first and behind the last there SHALL be none, and of a vertex in two the later one SHALL
  count. Kinds 11 and 12 SHALL be added to that.
- Buildings: `height_dm` and `min_height_dm` SHALL hold the corrected top and foot. `spans` SHALL be
  empty for a building without a correction, else hold 1 for one that stands over a street
  or ends under a deck, 2 for a station over a street and 0 for any other, and then, for every mouth of a
  passage in its walls, the number of points n, at least 2, the height of its foot over the
  ground and its own height in decimetres, the class of the way (that of a railway plus 100),
  the way into the building as two numbers in thousandths, east and north, and n times x and y in
  millimetres from the building's first vertex.
- Pieces: the spans of a line that a tile has a piece of SHALL count the vertices of that piece.
- Trees: a tree SHALL lie at its corrected place; one without room SHALL be left out. `spans` SHALL
  be empty for a tree that was not moved, else hold how far east and north of it, in units, the place
  lies it is mapped at.

In any other file `spans` SHALL be null in the rows of buildings and trees. A reader SHALL refuse mouths that
are not whole and a tree with another count than two numbers. The dump SHALL print `spans` of a building or a tree only where
it is not null.

#### Scenario: Street beside its place in the data

- **WHEN** a street of two vertices lies 1.5 m to the right of its place in the data and is 8 m wide where the data state 12
- **THEN** its vertices are those of the data and the dump holds `attr spans 4 120 0 1 9 80 0 0 10 -150 0 0`

#### Scenario: Shift that changes along the line

- **WHEN** a line of three vertices, 10 m and 30 m apart, has spans of kind 10 of 200 at vertex 0 and of 0 at vertex 2
- **THEN** its middle vertex is drawn 1.5 m to the left of its place

#### Scenario: Divided deck

- **WHEN** a deck of one edge of 90 m has a span of kind 8 from vertex 2 to vertex 3
- **THEN** the row holds two vertices, both readers return the span, and it holds for the last 30 m

#### Scenario: Moved tree

- **WHEN** a tree stands 0.9 m east and 3.1 m south of where it is mapped
- **THEN** its `spans` are −9 and 31, and those of a tree that was not moved are empty

#### Scenario: Lists of the wrong length

- **WHEN** a mouth lacks its last number, or the list of a tree holds one number
- **THEN** both readers fail with their format error naming the row group

### Requirement: Heights checked by the readers

A reader SHALL refuse a `zs` list that is neither empty nor as long as its feature's
vertex count.

#### Scenario: Heights of the wrong length

- **WHEN** a segment with six vertices holds a `zs` list of five values
- **THEN** both readers fail with their format error naming the row group

### Requirement: Heights and one-way in the dump

The dump SHALL print `zs` like any list column and `oneway` as `attr oneway true` or
`attr oneway false`.

#### Scenario: Deck in the dump

- **WHEN** a one-way segment with heights 0, 65, 65 is dumped
- **THEN** its lines include `attr oneway true` and `attr zs 0 65 65`

### Requirement: Wall layer and kind table

A city file SHALL have a layer named `walls` holding, per feature, its line parts with
their vertices, a kind code from this table: 0 unknown, 1 wall, 2 retaining wall, 3 city
wall, 4 cliff; its height in decimetres; and its height source code from the table the
buildings use. A cliff SHALL have height 0 and height source 0.

#### Scenario: Wall read back

- **WHEN** a retaining wall of height 1.0 m from its class default is written and read
- **THEN** both readers return kind 2, height 10 and height source 3

#### Scenario: Cliff read back

- **WHEN** a cliff line is written and read
- **THEN** both readers return kind 4, height 0 and height source 0

### Requirement: Wall columns

The wall layer (code 7) SHALL store its lines as parts of role 0, its kind in the common
column `kind`, and SHALL use the columns `height_dm` and `height_source` with the same
types as the building layer. The dump SHALL print them as `attr` lines.

#### Scenario: Wall in the dump

- **WHEN** a city wall of height 6.0 m from its class default is dumped
- **THEN** its feature line ends with `kind 3` and its lines include `attr height_dm 60`
  and `attr height_source 3`

### Requirement: Land use layer and kind table

A city file SHALL have a layer named `land_use` holding, per feature, its rings with roles
and a kind code from this table: 0 other, 1 residential, 2 commercial, 3 industrial,
4 education, 5 medical, 6 religious, 7 cemetery, 8 sport, 9 playground, 10 plaza,
11 parking, 12 construction, 13 garden, 14 transport, 15 military, 16 entertainment,
17 agriculture, 18 shrub, 19 sand, 20 wetland, 21 rock, 22 scree, 23 glacier.

#### Scenario: Cemetery read back

- **WHEN** a cemetery polygon with one hole is written and read
- **THEN** both readers return kind 7, one outer ring and one hole

#### Scenario: Glacier read back

- **WHEN** a glacier polygon is written and read
- **THEN** both readers return kind 23

### Requirement: Land use kind in the common column

The land use layer (code 8) SHALL store its kind in the common column `kind` and add no
column of its own.

#### Scenario: Land use in the dump

- **WHEN** a parking polygon is dumped
- **THEN** its feature line ends with `kind 11` and it has no `attr` lines

### Requirement: Road point layer and kind table

When road points are baked, a city file SHALL have a layer named `road_points` holding,
per feature, one vertex and a kind code: 1 crossing, 2 stop, 3 give way; 0 is unknown.
Readers SHALL accept a file without it.

#### Scenario: Layer absent

- **WHEN** a file has no `road_points` layer
- **THEN** both readers read the file and report no road points

### Requirement: Marking column

The road point layer SHALL store its kind in the common column `kind` and add one integer
column `marking`: 0 unknown, 1 none, 2 marked without a stated kind, 3 zebra, 4 ladder,
5 lines, 6 dashes, 7 dots, 8 surface, 9 other. The dump SHALL print it as an `attr` line.

#### Scenario: Zebra in the dump

- **WHEN** a zebra crossing is dumped
- **THEN** its feature line ends with `kind 1` and its lines include `attr marking 3`

#### Scenario: Unknown marking code read

- **WHEN** a road point has marking 12
- **THEN** both readers return 12 and the dump prints `attr marking 12`

### Requirement: Green and tree point columns

The green layer (code 5) SHALL store its kind in the common column `kind` and add no
column of its own; the tree point layer (code 6) SHALL store one part of one vertex per
tree and kind 0, and add no column of its own but the list of "Corrected data". The header
SHALL hold no tree spacing.

#### Scenario: Tree in the dump

- **WHEN** a file with one mapped tree at (2600, 100) in block 0 is dumped
- **THEN** its `trees` layer holds the lines `feature 0 block 0 kind 0`, `part outer 1` and
  `vertex 2600 100`, and no `attr` line

#### Scenario: Header without tree spacing

- **WHEN** a city file baked after this change is dumped
- **THEN** no line of the dump starts with `header tree_spacing`

### Requirement: Integer coordinates from the system's origin

Geometry SHALL be stored as integer multiples of the coordinate unit, x east and y north,
counted from the origin of the file's coordinate system. Coordinates west or south of the
origin SHALL be negative. A reader SHALL NOT convert them to another system.

#### Scenario: Vertex at the anchor

- **WHEN** a vertex lies at the area's anchor
- **THEN** it is stored as (0, 0)

#### Scenario: Vertex south-west of the anchor

- **WHEN** a vertex lies 120.0 m west and 35.5 m south of the anchor in the file's system,
  with a unit of 0.1 m
- **THEN** it is stored as (−1200, −355)

### Requirement: Coordinate system of the file

`system` SHALL hold `projection` (`transverse-mercator`, EPSG method 9807), `ellipsoid`
(`WGS84`: a = 6 378 137 m, 1/f = 298.257223563), `longitude_of_origin` and
`latitude_of_origin` (degrees: the natural origin, the area's anchor) and `scale_factor`
(1). The system SHALL have no false easting or northing: x is the easting and y the
northing from the natural origin.

#### Scenario: Point on the central meridian

- **WHEN** a point on the meridian of `longitude_of_origin`, 1 000 m north of the origin
  along the meridian, is baked with a unit of 0.1 m
- **THEN** it is stored as (0, 10000)

#### Scenario: Same system twice

- **WHEN** two files are baked from area files with the same anchor
- **THEN** their `system` objects are equal field by field

### Requirement: Block grid from the system's origin

Blocks SHALL be squares of `block_m` counted from the system's origin: a feature's block
has column c = ⌊x / B⌋ and row r = ⌊y / B⌋ of its bounding-box centre in units, B being
the block edge in units. With `block_min` = (c₀, r₀), the block of the extent's south-west
corner, its index SHALL be (r − r₀) · `blocks_x` + (c − c₀). Row groups SHALL follow the
Morton curve of (c − c₀, r − r₀).

#### Scenario: Blocks of a 10 km area

- **WHEN** an area of 10 × 10 km around its anchor is baked with blocks of 2 km
- **THEN** `block_min` is [−3, −3] and `blocks_x` is 6, and a building whose box centre
  lies at (−4 999, 4 999) m has block column −3, row 2 and index 30

### Requirement: Tile files

A tile file SHALL be a city file holding one tile. Its header SHALL hold a `tile` object:
`mode` (`point` or `grid`), `strip` (an integer, grid mode only), `size_m` (the tile edge
in metres), `i` and `j` (integers) and `corner` (the tile's south-west corner in units: i
and j times the edge). Coordinates SHALL be counted from the system's origin as in every
city file, so that a reader places a tile by its coordinates alone.

#### Scenario: Tile header read

- **WHEN** the point-mode tile (−2, 3) of 1 000 m written with a unit of 0.1 m is read
- **THEN** its header holds `tile.mode` `point`, `tile.size_m` 1000, `tile.i` −2,
  `tile.j` 3 and `tile.corner` [−20000, 30000]

#### Scenario: Grid tile header read

- **WHEN** a grid-mode tile of strip 139 is read
- **THEN** its header holds `tile.mode` `grid` and `tile.strip` 139, and its system
  fields give the central meridian 139.5° and an origin on the equator

#### Scenario: Coordinates from the origin

- **WHEN** a vertex lies at the south-west corner of tile (−2, 3) of 1 000 m
- **THEN** it is stored as (−20000, 30000), not as (0, 0)

### Requirement: One block per tile file

A tile file SHALL hold one block, index 0, that is the tile: `block_m` SHALL be the tile
edge, `block_min` [i, j], `blocks_x` 1 and `extent_m` the tile's square in metres, and the
file SHALL have no whole-map block. Every feature of the tile SHALL be in block 0, a
building reaching past the tile included.

#### Scenario: Building wider than the tile

- **WHEN** a tile holds a building wider than the tile
- **THEN** the building is in block 0

### Requirement: Tile header independent of the area

A tile file's header SHALL hold nothing that depends on the area it was baked for: no
`area` field, and as `box` the smallest box in degrees that holds the tile's four corners,
computed with the inverse of the file's system.

#### Scenario: Same header from two areas

- **WHEN** the same grid tile is written while tiling two different areas of the same
  release with the same settings and tool
- **THEN** the two headers are equal

### Requirement: Tile header checked

A reader SHALL refuse a tile file whose `tile.mode` is neither `point` nor `grid`, whose
grid tile has no integer `strip`, whose edge is not a whole number of units, or whose
`corner` is not i and j times the edge in units.

#### Scenario: Corner that disagrees

- **WHEN** a tile file's header gives `i` 2 and a corner x other than twice the edge in
  units
- **THEN** both readers fail with their format error

### Requirement: Line piece columns

The segment, water line and wall layers (codes 2, 4 and 7) MAY add four columns:
`line_key` (INT64, logical unsigned INT 64), `piece_start_dm` (INT32, logical unsigned
INT 32), `cut_start` and `cut_end` (INT32, logical unsigned INT 8). A tile file SHALL hold
all four in every line layer it has; a line layer without them SHALL be read as lines that
were not cut.

#### Scenario: Area file without the columns

- **WHEN** a file baked for one area holds segments without these columns
- **THEN** both readers read every segment as a line that was not cut

#### Scenario: Columns in a tile

- **WHEN** a tile file holds water lines
- **THEN** its water line rows carry all four columns

### Requirement: Meaning of the line piece columns

`line_key` and `piece_start_dm` SHALL be null on a line that was not cut, and set on every
piece of a cut line: the line's key and the position of the piece's first vertex along
the line before simplification and rounding, from the line's start, in decimetres.
`cut_start` and `cut_end` SHALL code what ends at the piece's first and last vertex: 0 the
line's own end, 1 a cut at an added point, 2 a cut at a vertex of the line.

#### Scenario: Piece read back

- **WHEN** a road piece with key 15387582661660835866, distance 5 000 dm, cut start 1 and
  cut end 0 is written and read
- **THEN** both readers return exactly those four values

#### Scenario: Uncut line in a tile read back

- **WHEN** a wall in a tile file that was not cut is read
- **THEN** both readers return a null key, a null distance and both cut codes 0

### Requirement: Line pieces checked by the readers

A reader SHALL refuse a row in which exactly one of `line_key` and `piece_start_dm` is
null, and SHALL read `line_key` as an unsigned 64-bit integer without passing it through
floating point.

#### Scenario: Key without a distance

- **WHEN** a row holds a key and a null distance
- **THEN** both readers fail with their format error naming the row group

#### Scenario: Key above 2^63

- **WHEN** a piece's key is 18351268143890333129
- **THEN** both readers return exactly that integer

### Requirement: Spans of one vertex at a cut end

A span whose first and last vertex are the same SHALL lie at a cut end of code 2 and SHALL
mean that a span of its kind and value begins or ends exactly at that vertex: inside the
piece when the piece also holds a longer span of that kind and value reaching the vertex,
otherwise in the neighbouring tile. Readers SHALL return it like any span.

#### Scenario: Tunnel beginning on the border

- **WHEN** a piece ends at a cut of code 2 and holds a tunnel span of its last vertex
  alone and no longer tunnel span reaching that vertex
- **THEN** the tunnel begins exactly at that vertex, in the neighbouring tile

### Requirement: Border edges of polygons in tile files

In a tile file, an edge of a polygon of the water, green or land use layers whose two ends
lie on the same border line of the tile (x equal to the corner's x or to it plus the edge
in units, or y likewise) SHALL be the tile's border, not a shore or an outline. No column
marks it.

#### Scenario: Border edge found

- **WHEN** a reader finds an edge of a water polygon with both ends on the tile's east
  border line
- **THEN** it takes the edge for the tile's border

### Requirement: Line pieces in the dump

The dump SHALL print the four line piece columns like other layer columns, as `attr`
lines in name order, a null as `null`.

#### Scenario: Piece in the dump

- **WHEN** a piece with key 4099652992400148496, distance 5 000 dm, cut start 1 and cut
  end 0 is dumped
- **THEN** its lines include `attr cut_end 0`, `attr cut_start 1`,
  `attr line_key 4099652992400148496` and `attr piece_start_dm 5000`

#### Scenario: Uncut line in a tile dumped

- **WHEN** a line of a tile file that was not cut is dumped
- **THEN** its lines include `attr line_key null` and `attr piece_start_dm null`

### Requirement: Extent of a tile file

A tile file's `extent_m` SHALL be its tile's square in metres from the system's origin:
[i·n, j·n, (i+1)·n, (j+1)·n] for edge n, whatever features reach past it. A reader SHALL
refuse a tile file whose `extent_m` is not that square.

#### Scenario: Extent of a tile

- **WHEN** the point-mode tile (−2, 3) of 1 000 m is read
- **THEN** its `extent_m` is [−2000, 3000, −1000, 4000]

#### Scenario: Extent that disagrees

- **WHEN** a tile file's header gives tile (0, 0) of 1 000 m and `extent_m`
  [0, 0, 2000, 1000]
- **THEN** both readers fail with their format error

### Requirement: Joined files

A file joined from tiles SHALL hold no `tile` object and SHALL hold `tile_grid`: `mode`
(`point` or `grid`), `strip` (an integer, grid mode only) and `size_m` (the tile edge in
metres, a whole number of units). Its `extent_m` SHALL lie on tile borders and its
`block_m` SHALL be a whole number of tile edges.

#### Scenario: Joined header read

- **WHEN** the joined file of Tokyo's 1 000 m point set is read
- **THEN** its header holds `tile_grid.mode` `point` and `tile_grid.size_m` 1000, no
  `tile`, and `extent_m` [−5000, −5000, 5000, 5000]

### Requirement: Joined header checked

A reader SHALL refuse a file that holds both `tile` and `tile_grid`, a `tile_grid` whose
mode is neither `point` nor `grid`, a grid one without an integer `strip`, an edge that is
not a whole number of units, an `extent_m` off the tile borders, or a `block_m` that is not
a whole number of tile edges.

#### Scenario: Both objects

- **WHEN** a header holds a `tile` object and a `tile_grid` object
- **THEN** both readers fail with their format error

#### Scenario: Blocks across tiles

- **WHEN** a joined file's `tile_grid.size_m` is 1500 and its `block_m` 2000
- **THEN** both readers fail with their format error

### Requirement: Border edges of polygons in joined files

In a joined file, an edge of a polygon of the water, green or land use layers whose two
ends lie on the same tile grid line (x or y a whole multiple of the tile edge in units)
SHALL be the border of the set, not a shore or an outline. No column marks it.

#### Scenario: Forest at the set's border

- **WHEN** a reader finds an edge of a forest polygon of a joined file with both ends at
  x = 50000 and a tile edge of 10 000 units
- **THEN** it takes the edge for the set's border

### Requirement: Line pieces in joined files

A joined file SHALL hold the four line piece columns in every line layer it has: a line
joined at every cut, or never cut, with a null key and distance and both cut codes 0; a
line still cut at the set's border with its key, the distance of its first vertex and its
cut codes.

#### Scenario: Line cut at the set's border

- **WHEN** a road of a joined file leaves the set at its east border
- **THEN** both readers return its key, its distance and `cut_end` 1 or 2

#### Scenario: Line joined at every cut

- **WHEN** a road that crossed two inner borders is read from a joined file
- **THEN** both readers return a null key and distance and both cut codes 0

### Requirement: Graph columns

The segment layer (code 2) SHALL hold both or neither of two optional list columns,
`node_vertex` and `node` (LIST of INT32 with required elements). Per row they SHALL have the
same length:
the k-th node of the row lies on vertex `node_vertex[k]`, counted over the row's vertices
as span vertices are, and has the number `node[k]` in the file.

#### Scenario: Graph read back

- **WHEN** a road of five vertices with nodes 0, 1, 2 on vertices 0, 2, 4 is written and
  read
- **THEN** both readers return `node_vertex` 0 2 4 and `node` 0 1 2

#### Scenario: File without a graph

- **WHEN** a file's segment layer has neither column
- **THEN** both readers return the layer without them and without an error

### Requirement: Graph columns checked by the readers

A reader SHALL refuse a segment layer with only one of the two columns, a row whose two
lists differ in length, a `node_vertex` list that is not strictly increasing or holds an
index that is not a vertex of its row, and a negative node number.

#### Scenario: Node off its row

- **WHEN** a segment with six vertices holds a node on vertex 6
- **THEN** both readers fail with their format error naming the row group

#### Scenario: One column alone

- **WHEN** a segment layer has `node_vertex` and no `node`
- **THEN** both readers fail with their format error naming the row group

### Requirement: Node numbers checked by the readers

A reader SHALL refuse a file whose node numbers, read row by row in file order and within
a row in stored order, do not first appear as 0, 1, 2 and so on without a gap.

#### Scenario: Gap in the numbers

- **WHEN** the first row of a file holds the nodes 0 and 2 and no row holds 1 before them
- **THEN** both readers fail with their format error

### Requirement: Graph in the dump

The dump SHALL print the two columns as list columns, `attr node_vertex` and `attr node`
with their values in stored order.

#### Scenario: Nodes in the dump

- **WHEN** a road with nodes 0, 1, 2 on vertices 0, 2, 4 is dumped
- **THEN** its lines include `attr node 0 1 2` and `attr node_vertex 0 2 4`

### Requirement: Ground anchors of a road or rail line

A ground anchor of a part of a road or rail line SHALL be a vertex whose height is 0, a
tunnel mouth (a vertex between an edge inside a tunnel span and one outside it), or the
part's first or last vertex when the edge at it lies outside a tunnel span. A part with none
of these SHALL have its first and last vertex as anchors.

#### Scenario: Bridge between two roads on the ground

- **WHEN** a road at height 0 rises onto a bridge of height 65 and comes down to height 0
- **THEN** its anchors are its first and last vertex and every vertex at height 0, and no
  vertex of the bridge is one

#### Scenario: Line ending inside a tunnel

- **WHEN** a rail line on the ground enters a tunnel at vertex 4 and ends inside the tunnel
  at vertex 9, its heights below 0 from vertex 5 on
- **THEN** vertex 4 is an anchor and vertex 9 is not

### Requirement: The line the anchors are taken on

The ground anchors of a cut line SHALL be those of the line the tiles in the output folder
hold: the pieces of one key joined at their cut points, where a point the cut added between
two pieces is not a vertex, and a cut end at the edge of those tiles that needs an anchor is
no anchor of the third kind.

#### Scenario: Tunnel all the way

- **WHEN** a rail line lies in a tunnel from its first vertex to its last, crossing two tile
  borders, and all three tiles are baked
- **THEN** its anchors are its first and last vertex

#### Scenario: Ramp at the edge of the baked tiles

- **WHEN** a ramp is cut off the ground at the border of the baked tiles and the tiles beyond
  are not baked
- **THEN** the cut end is no anchor of the line

### Requirement: Cut ends that need an anchor

A cut end (code 1 or 2) of a segment row SHALL need an anchor when its height is not 0.

#### Scenario: Deck cut at a border

- **WHEN** a piece of a deck at height 65 starts at a cut of code 1
- **THEN** its start needs an anchor

#### Scenario: Road on the ground across a border

- **WHEN** a piece starts at a point the cut added at height 0
- **THEN** its start needs no anchor

### Requirement: Anchors beyond cut ends in the header

A file whose segment layer holds a cut end that needs an anchor SHALL hold the header field
`cut_anchors`, a list of integers, three per such cut end, in the file order of the rows and
within a row the start before the end. A file without such a cut end SHALL NOT hold the
field.

#### Scenario: Two pieces off the ground

- **WHEN** a tile holds a bridge piece cut at both ends at height 65, and after it a ramp
  piece whose start is cut at height 20 and whose end is the line's own
- **THEN** `cut_anchors` holds nine integers: the bridge's start, the bridge's end, then the
  ramp's start

#### Scenario: Cut ends on the ground only

- **WHEN** no cut end of a tile's segment pieces needs an anchor
- **THEN** its header holds no `cut_anchors` and the file has the bytes it had before this
  field existed

### Requirement: Meaning of a cut anchor

The three integers of a cut end SHALL be the distance in centimetres, rounded half away from
zero, from the cut point to the nearest ground anchor of its line at or beyond the cut,
measured along the line's stored vertices; and that anchor's x and y less the cut point's, in
the file's units. When the line holds no anchor at or beyond the cut, they SHALL be −1, 0 and
0.

#### Scenario: Deck crossing a border

- **WHEN** a deck is cut at a border 420.0 m along the line before the vertex at height 0
  where it lands in the next tile, which lies 300.0 m east and 293.9 m north of the cut
  point, in units of 0.1 m
- **THEN** the cut end's three integers are 42000, 3000 and 2939

#### Scenario: Line leaving the baked tiles

- **WHEN** a viaduct leaves the baked tiles off the ground at the area's east border and its
  line holds no anchor east of the cut
- **THEN** the cut end's three integers are −1, 0 and 0

#### Scenario: Line running into a tunnel to its end

- **WHEN** a piece's end is cut inside a tunnel and the line holds anchors before the cut but
  none between the cut and its own end inside the tunnel
- **THEN** the cut end's three integers are −1, 0 and 0

### Requirement: Rows of lines without a ground anchor

A file SHALL hold the header field `anchorless_rows`, the numbers in ascending order of the
segment rows that have a cut end and an end of their own and whose line holds no ground
anchor but its first and last vertex, when it has such a row, and SHALL NOT hold it
otherwise. A reader SHALL take the own ends of a listed row as ground anchors.

#### Scenario: Tunnel piece with its own end

- **WHEN** a tile holds the first piece of a line that lies in a tunnel all the way, its
  start the line's own and its end cut, as row 7 of its segment layer
- **THEN** `anchorless_rows` holds 7, and the row's first vertex is an anchor

#### Scenario: Middle piece of a tunnel

- **WHEN** a tile holds a piece of that line cut at both ends
- **THEN** the row is not listed, and its two cut ends hold the line's first and last vertex
  as their anchors

### Requirement: Cut anchors checked by the readers

A reader SHALL refuse a file whose `cut_anchors` is not a list of integers, holds three
integers for a different number of cut ends than the segment layer has that need an anchor,
holds a distance below −1, or holds −1 with a point other than 0, 0; and a file holding the
field without any cut end that needs an anchor.

#### Scenario: One cut end too few

- **WHEN** a tile has four cut ends that need an anchor and its `cut_anchors` holds nine
  integers
- **THEN** both readers fail with their format error naming `cut_anchors`

#### Scenario: Field without a cut end

- **WHEN** a file without any cut end that needs an anchor holds `cut_anchors` with three
  integers
- **THEN** both readers fail with their format error naming `cut_anchors`

#### Scenario: Anchors in the dump

- **WHEN** a tile with one cut end that needs an anchor, the anchor 42000, 3000, 2939, and
  the listed row 7 is dumped
- **THEN** its dump holds the lines `header cut_anchors.0 42000`, `header cut_anchors.1 3000`,
  `header cut_anchors.2 2939` and `header anchorless_rows.0 7`

### Requirement: Anchorless rows checked by the readers

A reader SHALL refuse a file whose `anchorless_rows` is not a list of integers in ascending
order without repeats, or names a row the segment layer does not hold, one without a cut end
or one without an end of its own.

#### Scenario: Listed row cut at both ends

- **WHEN** `anchorless_rows` names a row whose start and end are both cut
- **THEN** both readers fail with their format error naming `anchorless_rows`

#### Scenario: Rows out of order

- **WHEN** `anchorless_rows` holds 9 and then 7
- **THEN** both readers fail with their format error naming `anchorless_rows`

### Requirement: Cut anchors in joined files

A joined file SHALL hold `cut_anchors` for the cut ends left at the set's border, in its own
file order, each with the integers of the tile piece whose cut end it is, and
`anchorless_rows` for its rows built from listed pieces that have a cut end and an end of
their own; a cut the join closes SHALL have none.

#### Scenario: Viaduct leaving the set

- **WHEN** a viaduct crosses two inner borders of a set and leaves it at the east border
  at height 80
- **THEN** the joined file holds one row of it whose end is cut, and `cut_anchors` holds
  the three integers of the east tile's piece for that end and none for the inner cuts

### Requirement: Terrain point layer and kind table

When terrain points are baked, a city file SHALL have a layer named `terrain_points`
holding, per feature, one part of one vertex and a kind code from this table: 0 other,
1 peak, 2 saddle, 3 volcano, 4 hill, 5 cliff, 6 cave entrance, 7 rock. Readers SHALL accept
a file without it.

#### Scenario: Layer absent

- **WHEN** a file has no `terrain_points` layer
- **THEN** both readers read the file and report no terrain points

#### Scenario: Peak read back

- **WHEN** a peak at (1200, −300) with the elevation 3 190 m is written and read
- **THEN** both readers return kind 1, one part of one vertex at (1200, −300) and `zs`
  [31900]

### Requirement: Terrain point columns

The terrain point layer (code 10) SHALL store its kind in the common column `kind` and the
stated elevation in the list column `zs` (the type the segment layer uses), one value in
decimetres above sea level or none, and add no other column. Both readers SHALL refuse a
terrain point row whose `zs` holds more than one value, naming the row group. The dump SHALL
print `zs` as any list column.

#### Scenario: Two elevations refused

- **WHEN** a terrain point row holds `zs` [31900, 31800]
- **THEN** both readers refuse the file, naming the row group

#### Scenario: Terrain point in the dump

- **WHEN** a saddle without an elevation is dumped
- **THEN** its feature line ends with `kind 2` and it prints an empty `zs`

### Requirement: Terrain points in the whole-map block

In a file that has a whole-map block, every terrain point SHALL lie in it, whatever block
holds its vertex; a tile file holds its terrain points in its one block.

#### Scenario: Points far apart

- **WHEN** a joined file holds two peaks in different 2 km blocks
- **THEN** both lie in the whole-map block, in one row group

### Requirement: Infrastructure layer

When infrastructure is baked, a city file SHALL have a layer named `infrastructure` (code
11) holding, per feature, either one part of one vertex of role point, or one or more parts
of role line, or rings with roles outer and hole; its class code in the common column
`kind`; and its height in decimetres in `height_dm` (the type the building layer uses), 0
when not stated. It SHALL add no other column. Readers SHALL accept a file without it.

#### Scenario: Layer absent

- **WHEN** a file has no `infrastructure` layer
- **THEN** both readers read the file and report no infrastructure

#### Scenario: Power tower read back

- **WHEN** a power tower at (500, 700) of height 42.0 m is written and read
- **THEN** both readers return kind 88, one part of role point with the one vertex
  (500, 700), and `height_dm` 420

### Requirement: Infrastructure class table

The infrastructure class table SHALL give every code one type and one class, a type's
first code being its "other" code; its codes SHALL be those of the requirements that follow,
from 1 to 145. 0 is unknown, and a reader SHALL return a code the table does not hold as it
is.

#### Scenario: Type of a code

- **WHEN** a reader meets kind 116
- **THEN** its table names the class platform of the type transit

#### Scenario: Code past the table

- **WHEN** a reader meets kind 200 in the infrastructure layer
- **THEN** it returns 200 and reads the rest of the file

### Requirement: Aerialway and airport codes

The codes SHALL be: `aerialway` 1 other, 2 aerialway_station, 3 cable_car, 4 chair_lift,
5 pylon, 6 zip_line; `airport` 7 other, 8 airport, 9 airport_gate, 10 apron, 11 helipad,
12 heliport, 13 international_airport, 14 runway, 15 seaplane_airport, 16 stopway,
17 taxilane, 18 taxiway.

#### Scenario: Cable car

- **WHEN** a cable car line is baked
- **THEN** its kind is 3

### Requirement: Barrier codes

The codes SHALL be: `barrier` 19 other, 20 barrier, 21 block, 22 bollard, 23 bump_gate,
24 cable_barrier, 25 chain, 26 cycle_barrier, 27 ditch, 28 entrance, 29 fence,
30 full-height_turnstile, 31 gate, 32 guard_rail, 33 hampshire_gate, 34 handrail, 35 hedge,
36 height_restrictor, 37 jersey_barrier, 38 kerb, 39 lift_gate, 40 planter, 41 sally_port,
42 stile, 43 swing_gate, 44 toll_booth.

#### Scenario: Fence

- **WHEN** a fence is baked
- **THEN** its kind is 29

### Requirement: Bridge, communication, emergency and manhole codes

The codes SHALL be: `bridge` 45 other, 46 aqueduct, 47 boardwalk, 48 bridge,
49 bridge_support, 50 cantilever, 51 covered, 52 movable, 53 trestle, 54 viaduct;
`communication` 55 other, 56 communication_line, 57 communication_tower,
58 mobile_phone_tower; `emergency` 59 other, 60 fire_hydrant; `manhole` 61 other, 62 drain,
63 manhole, 64 sewer.

#### Scenario: Bridge outline

- **WHEN** a bridge outline of class bridge is baked
- **THEN** its kind is 48

### Requirement: Pedestrian, pier and power codes

The codes SHALL be: `pedestrian` 65 other, 66 artwork, 67 atm, 68 bench, 69 information,
70 pedestrian_crossing, 71 post_box, 72 toilets, 73 vending_machine, 74 viewpoint; `pier`
75 other, 76 pier; `power` 77 other, 78 cable, 79 catenary_mast, 80 connection,
81 generator, 82 insulator, 83 minor_line, 84 plant, 85 portal, 86 power_line,
87 power_pole, 88 power_tower, 89 substation, 90 switch, 91 terminal, 92 transformer.

#### Scenario: Power line

- **WHEN** a power line is baked
- **THEN** its kind is 86

### Requirement: Quay, recreation and tower codes

The codes SHALL be: `quay` 93 other, 94 quay; `recreation` 95 other, 96 camp_site,
97 roller_coaster; `tower` 98 other, 99 bell_tower, 100 defensive, 101 lighting,
102 minaret, 103 observation, 104 siren, 105 watchtower.

#### Scenario: Bell tower

- **WHEN** a bell tower is baked
- **THEN** its kind is 99

### Requirement: Transit codes

The codes SHALL be: `transit` 106 other, 107 bicycle_parking, 108 bicycle_rental,
109 bus_station, 110 bus_stop, 111 ferry_terminal, 112 motorcycle_parking, 113 parking,
114 parking_entrance, 115 parking_space, 116 platform, 117 railway_halt,
118 railway_station, 119 stop_position, 120 subway_station.

#### Scenario: Bus stop

- **WHEN** a bus stop is baked
- **THEN** its kind is 110

### Requirement: Transportation, utility, waste and water codes

The codes SHALL be: `transportation` 121 other, 122 charging_station, 123 milestone,
124 motorway_junction, 125 street_cabinet, 126 street_lamp, 127 traffic_signals; `utility`
128 other, 129 gasometer, 130 pipeline, 131 reservoir_covered, 132 silo, 133 storage_tank,
134 utility_pole, 135 water_tower; `waste_management` 136 other, 137 recycling,
138 waste_basket, 139 waste_disposal; `water` 140 other, 141 breakwater, 142 dam,
143 drinking_water, 144 fountain, 145 weir.

#### Scenario: Weir

- **WHEN** a weir line is baked
- **THEN** its kind is 145

### Requirement: One geometry per infrastructure row

Both readers SHALL refuse an infrastructure row whose parts mix roles of different
geometries (point with line or ring, line with ring), a point row with more than one part or
a point part with other than one vertex, and a line part with fewer than two vertices,
naming the row group.

#### Scenario: Point and line in one row refused

- **WHEN** an infrastructure row holds a part of role point and a part of role line
- **THEN** both readers refuse the file, naming the row group
