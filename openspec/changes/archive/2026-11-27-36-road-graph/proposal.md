# Proposal: 36 road graph

## Why

The bake already knows how roads and rail connect: Overture's segments name their
connectors, and the height rules join the segments' vertices into nodes through them. That
knowledge is thrown away after the heights, and it cannot be rebuilt from a city file:
coordinates do not show that a bridge is not joined to the road below it, that a side road
joins a segment in its middle, or where an end moved when the line was simplified or cut.
A game needs the graph for its logic and for the look (lining up roads at junctions), and
without it would have to read raw Overture data. About half of the segments have connectors
inside them (Tokyo's fetch: 123 536 of 254 928), so a segment is a chain of graph edges, not
one edge; simplification removes many of those vertices (Tokyo's tiles: 71 417 of 230 142
node references fall on no vertex), so the graph cannot be found in the stored lines either.

## What Changes

1. **A road graph, optional.** A bake setting, `[segments] graph`, off by default. With it
   off, the bake writes the same bytes as before this change. With it on, every node of the
   road and rail network is kept: a node is a connector, a point where segments meet; an
   edge is the stretch of a segment between two neighbouring nodes on it, with its length
   along the stored line and its direction (one way when the segment is one-way).
2. **Inside the city file, as two list columns of the segment layer.** `node_vertex` gives
   the index of each node's vertex in the row, `node` the node's number in the file. Numbers
   are dense from 0, in the order the nodes first appear in the file, so the same graph
   gives the same bytes. Edges are not stored: they are the stretches between consecutive
   nodes of a row; lengths come from the stored vertices, the direction from `oneway`.
3. **Node vertices kept.** The vertex each connector is joined to by the height rules is
   protected through simplification, as span ends are, so the graph and the heights agree
   and every node lies on a stored vertex.
4. **Tiles and the join.** A node lying on a tile border is a vertex of the pieces on both
   sides; across tiles it is identified by its x and y on the shared border, which the
   bake checks to be unique. The join renumbers the nodes of the joined
   file and makes one node of each such pair.
5. **Readers, dump, golden files.** Both readers read and check the columns; the dump prints
   them; a golden file and damaged variants cover them.
6. **Measured.** The size each area gains with the graph on, per tile set and per joined
   file, and the bake time with it on and off.

What it costs, measured before this change by writing the graph into the tile sets of the
five test areas (release 2026-11-18.0, 100 tiles of 1 km each, the current build, this
machine) with the project's own writer, against the city files and the whole set of each
area (every file in its folder, terrain included):

| Option | Five areas | Of the city files | Of the whole sets |
|---|---:|---:|---:|
| Inside the file, node numbers per file (this change) | +3.22 MB | +10.0 % | +2.9 % |
| Inside the file, edge lengths stored too | +4.70 MB | +14.6 % | +4.3 % |
| Inside the file, a 64-bit key per node reference | +5.65 MB | +17.5 % | +5.1 % |
| A graph file beside each tile (nodes and edges) | +7.54 MB | +23.4 % | +6.8 % |
| The same, each edge naming its segment row | +8.81 MB | +27.3 % | +8.0 % |

Per area, inside the file: Bangkok +0.62 MB (8.7 % / 2.6 %), Tokyo +0.94 MB (10.9 % / 3.1 %),
Osaka +0.78 MB (8.5 % / 2.4 %), Kamikōchi +0.11 MB (7.8 % / 1.8 %), Boston +0.78 MB
(13.1 % / 4.3 %). A file beside each tile costs more because every file carries its own
header (system, tile, licence and credit, about 2.2 kB a tile), its nodes need their own
coordinates, and the cut points at tile borders become extra nodes. About 40 % of the
in-file cost is the node vertices that simplification removes today.

## Capabilities

### New Capabilities

- `road-graph`: what the graph is, when it is baked, how nodes and edges are found from the
  data, how nodes are numbered and identified across tiles, and what the bake checks.

### Modified Capabilities

- `city-file-format`: the segment layer gains the optional columns `node_vertex` and
  `node`, their checks in the readers and their dump.
- `bake-segments`: with the graph on, node vertices survive simplification.
- `tile-grid`: node references are trimmed to each piece; a node on a cut vertex is in both
  pieces.
- `tile-join`: the joined file's nodes are renumbered and the pairs on tile borders made
  one.
- `format-conformance`: a golden file with a graph and damaged variants of it.
- `bake-report`: graph figures per set.

## Impact

- Code: `src/citybake/heights.py` (the vertex of each connector handed on),
  `src/citybake/layers/segments.py`, `src/citybake/settings.py`, `src/citybake/tiles/cut.py`,
  `src/citybake/tiles/tiling.py`, `src/citybake/tiles/join.py`, `src/citybake_cli/join.py`,
  `src/citymap/schema.py`, `src/citymap/reader.py`, `viewer/reader.js`; tests and the golden
  files in `testdata/golden/`.
- Settings: `bake.toml` gains `[segments] graph = false`.
- Files: unchanged with the graph off. With it on, the segment layer holds the two columns
  and more vertices, and the tile header's settings name the graph.
- The branch: `change/36-road-graph` from `lean-bake`, the current base, merged back into
  it.

## Out of scope

- Anything a router would add on top: turn restrictions, speeds, access by mode of travel,
  weights. The graph is points and connections with a length and a direction.
- The viewer: it reads the columns and draws nothing new; its merged dump of a tile set
  leaves the graph out.
- Building use (the fine class of a building), places and names.
- A node layer of its own, or node attributes beyond the vertex's position and height.
- The Linux check, which stays postponed.
