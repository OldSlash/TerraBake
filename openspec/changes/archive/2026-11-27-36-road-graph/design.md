# Design: 36 road graph

## Context

See `proposal.md` for why. What the code does today:

- `citybake.layers.segments` places span boundaries, then hands every line of a chunk's
  network to `citybake.heights.set_heights`. There `_graph` joins vertices into nodes
  through each segment's `connectors` (connector id and position `at`): each connector goes
  to the vertex nearest its position along the line, and the vertices of one connector
  become one node. The result carries coordinates (with inserted ramp ends), spans,
  `new_index` and heights; the connectors are not handed on.
- `_finish` in `segments.py` marks protected vertices (part ends, span ends, check
  vertices, slope changes), simplifies between them and maps the spans' vertex indices to
  the kept vertices.
- `citybake.tiles.cut` cuts each line at tile borders and trims the list columns of
  `LINE_LISTS` (`spans`, `zs`) to each piece; `citybake.tiles.tiling._ordered` puts a tile's
  rows into the writer's order; `citybake.tiles.join` and `citybake_cli.join` join pieces
  by key and distance and carry spans and heights along.
- The readers (`citymap.reader`, `viewer/reader.js`) know each layer's columns from a table
  and check spans and heights; the dump prints list columns generically, attributes sorted
  by name.
- `BakeSettings.header_dict` writes every setting but `[tiles]` and `[output]` into each
  tile header, so a new setting changes every tile's bytes unless it is left out of the
  header when it has its default value.

## Goals / Non-Goals

**Goals:** a graph a reader can build from one tile, from a set of tiles or from a joined
file without the raw data; the same bytes as today with the graph off; the same graph from
tiles and from the joined file.

**Non-Goals:** a structure for fast routing; drawing the graph; stored edge lengths.

## Decisions

### 1. Inside the city file, not in a file beside it

Measured before this change on the five test areas' tile sets (the table in
`proposal.md`): inside the file +3.22 MB (10.0 % of the city files, 2.9 % of the whole
sets), in a graph file beside each tile +7.54 MB (23.4 %, 6.8 %), +8.81 MB with each edge
naming its segment row. A file beside the tile repeats the header (licence, credit, system,
tile: about 2.2 kB a tile), needs its own node coordinates, and adds the cut points as
nodes; it would also have to reference rows of the city file, which change with every bake.
Inside the file the graph reuses the stored vertices and rides on the machinery spans
already use.

### 2. Node numbers per file, keys only inside the bake

Measured the same way: a node number per file costs +10.0 % of the city files, a 64-bit key
per node reference +17.5 % (random keys barely compress). Inside the bake, before a tile's
order is known, each reference carries the connector's 64-bit key, the first 8 bytes of the
SHA-256 of its id as `line_key` takes them. `_ordered` turns the keys of a tile into numbers
from 0 by first appearance in the tile's order and drops the keys, so a tile's numbers
depend only on its own rows.

### 3. Edges and lengths are not stored

An edge is the stretch between two consecutive nodes of a row's part; its length is the
length of its stored vertices and its direction comes from `oneway`. Storing the lengths
too was measured at +14.6 % against +10.0 %, for numbers a reader computes exactly from the
vertices in the same file.

### 4. The node's vertex is the one the height rules chose

`set_heights` hands on, per line, each connector's id and the index of its vertex in the
output coordinates: the vertex `_graph` chose (after any humps were placed) mapped through
the ramp-end insertion; the segment layer turns the ids into keys. So the graph's nodes are the nodes the heights were solved on.
Placing connectors again from `at` with the span placement was the alternative; it could
choose another vertex than the heights did. Read: every connector compared in the data
report lies on a vertex (up to 2 000 segments per area); the report counts connectors
farther than one unit from their vertex as a check.

### 5. Node vertices protected like span ends

With the graph on, `_finish` marks every node vertex protected and maps the node references
to the kept vertices as it maps span ends. With the graph off nothing is marked, so
simplification keeps what it keeps today. About 40 % of the measured cost is these kept
vertices (Tokyo's tiles: 236 395 to 307 812 segment vertices when the removed node vertices
were put back; an estimate of the bake's own figure, which protection may make slightly
different).

### 6. Pieces and tiles

`LINE_LISTS` gains `node_vertex` and the internal key list. `_cut_feature` maps node vertices
to kept positions as it maps span ends and gives each piece the nodes from its first to its
last vertex, counted from the first; a node on a border vertex (code 2) falls in both
pieces; added points never hold a node. Whole rows keep theirs.

### 7. A node on a tile border is identified by x and y

Inside a tile a node is its number. A node held by two tiles lies on their shared grid line
with the same integer x and y in both, since both use one system. Not by its height: the
first bake identified it by x, y and height, and the comparison of every set's tile graph
with its joined file then failed in five areas, because the height rules may give the rows
meeting at one node different heights there (a footway kept on the ground where a road's
ramp has risen, a portal), so one node had two heights. Measured on the five areas' tile
sets with x and y: 13 to 27 such points per area, none holding two distinct connectors.
The alternatives were a reference into the neighbouring tile's numbering, which would make a
tile's bytes depend on its neighbours though tiles are baked in separate chunks and
processes, and a 64-bit key per node (decision 2). The bake guarantees the rule: before
cutting, it collects every node vertex of the chunk's whole network on a grid line and
stops when two keys share x and y, or when two ids share a key. The network a chunk reads
reaches past its tiles, so a border with the next chunk is seen with the lines of both
sides. A connector the data puts on slightly different points of two segments stays one
node at two points (three in the five areas and Kobe, 0.1 to 2.0 m apart, none on a grid
line).

### 8. Join

`citybake.tiles.join` carries node references like spans: shifted by the row's vertex offset
of each piece, a node on a joint held once, indices mapped through the kept vertices. The
joined file numbers its nodes as it writes rows in order: a node's identity is its tile and
number, or its x and y when it lies on a grid line; the first appearance takes the
next number. `citybake_cli.join` writes blocks in file order, so one map from identity to
number, about 100 000 entries for an area of 10 × 10 km, does it in the existing passes.

### 9. Readers and the viewer

Both readers add the two columns to the segment layer's table as list columns and check
them per row group (lengths, order, range, sign) and per file (numbers by first
appearance). The viewer draws nothing from them; its merge of a tile set (`tiles.js`, and
`dump.mjs --merged`) leaves the two columns out, so `tests/test_viewer_sets.py` compares
what is drawn as before. The graph of a set against its joined file is checked in Python.

### 10. The setting

`[segments] graph`, a boolean, false when left out. `header_dict` adds `graph: true` to
the segment settings only when it is true; written as `graph: false` it would change every
tile's bytes with the graph off. A grid strip already refuses tiles of two header settings,
so it holds tiles all with or all without the graph.

### 11. Same bytes on every system

Nothing new goes through a sine, a logarithm or a norm on the way to a file: the keys come
from SHA-256, the numbers from the order, the vertices from the existing placement. The
lengths a reader computes are not stored.

## Risks / Trade-offs

- [More vertices with the graph on change the drawn lines] → they lie on the line within
  the simplification tolerance; every view is shot with the graph on and compared with the
  shots from before the change, and every differing view is looked at.
- [Two connectors in one place on a border in an area not yet baked] → the bake stops and
  names the place; the owner decides. None on the five areas.
- [The join's map from node identity to number] → about 100 000 entries per area of
  10 × 10 km; its peak is recorded in the join report's memory figures.
- [Report figures counted twice across chunks] → nodes are counted by key, once per set;
  nodes on grid lines once per point.

## Migration Plan

None for files: `format_version` stays 0, the graph is off by default and files baked
without it keep their bytes. The golden files gain a graph file and a tile with a border
node; the existing golden files keep their bytes.
