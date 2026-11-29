# Spec Delta

## ADDED Requirements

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
