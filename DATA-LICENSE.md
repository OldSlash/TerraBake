# Data licence

*This is a statement of how the project treats map data, not legal advice.*

## The code

The source code in this repository is under the MIT licence; see [LICENSE](LICENSE).

## Files baked from map data

Every city file the tool bakes from [Overture Maps](https://overturemaps.org/) data is a
database derived from that data. It is under the **Open Database License (ODbL) 1.0**,
https://opendatacommons.org/licenses/odbl/1-0/, whether or not it is ever published.

- Its credit line is not written by hand. The tool builds it from the source datasets
  named in the data's own `sources`, as found in the features the file keeps, worded as
  Overture's attribution page words each dataset (https://docs.overturemaps.org/attribution/).
  The line names the Overture release the data came from.
- The credit line and the licence identifier `ODbL-1.0` are written into the header of
  every city file.
- Next to every city file the tool writes `<area>.NOTICE.txt`: the ODbL notice with its
  link, each source dataset with its licence and feature count, the Overture release, the
  map box, and how the file was made (tool name and version, settings, where the source
  of the tool is).
- A city file is never encrypted or locked: any Parquet reader opens it. Whoever hands a
  city file on, for example inside a game, hands it on in that open form with its
  `<area>.NOTICE.txt` next to it.
- Whoever shows a map drawn from a baked file to other people gives its credit line and
  that the data is under ODbL where those people look for credits: in a corner of the
  map, on a start or credits screen, or in a menu.

Some source datasets carry their own licence next to ODbL, for example CC BY 4.0. Their
credit is part of the line the tool builds.

## Tiles and tile sets

The tool bakes an area as a set of tiles (`data/baked/<area>/`, or grid tiles shared by
every area in `data/baked/grid/<strip>/`). Every tile (`<i>_<j>.city.parquet`) is a
database under ODbL 1.0 on its own.

- Each tile carries its own credit line, built from the sources of its own features, and the
  licence identifier `ODbL-1.0` in its header; the side file beside each tile
  (`<i>_<j>.sources.parquet`) names the sources of each of its features.
- A set is handed on with its `NOTICE.txt` and `set.json`. The notice holds the ODbL notice
  with its link, each source dataset with its licence and the features it is the source of
  in the tiles, the Overture release, the box of the fetched data, and how the tiles were
  made. The grid tiles of all areas have one `NOTICE.txt` and one `set.json` in
  `data/baked/grid/`: the notice credits every release and every dataset ever baked into the
  grid, with its licence and credit, and counts no feature, since tiles of different
  releases may lie side by side and each tile's header says which release it comes from.
- A tile handed on alone goes with the notice of its set (or of the grid).
- Everything said above of a city file holds for a tile: it is never encrypted or locked,
  and whoever shows a map drawn from tiles gives the credit lines of the tiles shown.

## Terrain files

A terrain file holds ground heights only: a terrain tile (`<i>_<j>.terrain.parquet` beside
the city tile of the same tile) or a joined terrain file (`<area>.terrain.parquet` beside
the joined city file). It is made from elevation tiles (the Geospatial Information
Authority of Japan's for areas in Japan, Mapterhorn's elsewhere), not from Overture data,
and holds no Overture or OpenStreetMap data. It is a separate database beside the city
file, and each of its elevation sources keeps its own licence.

- Its header lists every source of its own points with its licence, its credit and the
  grid points it gave, and holds a credit line built from those credits. The credits are
  not written by hand: they come from one table in the tool,
  `resources/terrain_sources.toml`, worded as each producer asks (GSI's terms of
  use, the U.S. Geological Survey's credit page, the licence of the Copernicus DEM, the
  Environment Agency's page of its LIDAR terrain model of England), with the page each
  wording follows.
- Beside a point set's `set.json` the tool writes `terrain.NOTICE.txt`, covering every
  terrain tile of the set, and beside a joined terrain file `<area>.terrain.NOTICE.txt`:
  each source with its licence, credit, kind and point count (each point counted once), anything
  else its licence asks (for the Copernicus DEM: the sentence that the Copernicus
  organisations incur no liability, and that later users are bound by the same
  obligations), the provider and the date of the fetch, the tiles and the area's box, and
  how the files were made. The terrain tiles of the grid have one `terrain.NOTICE.txt` in
  `data/baked/grid/` for all strips, crediting every source of its `set.json` with no point
  count. A terrain tile is handed on with its set's terrain notice, a joined terrain file
  with its own notice next to it.
- A map shown with terrain credits the city files' sources and the terrain files' sources,
  where the people who see it look for credits.

## GLB files

A GLB made by `terrabake-glb` or its library ([docs/glb.md](docs/glb.md)) holds the data of a city
file, and of its terrain file when one is given, in another form.

- It is under ODbL 1.0 as the city file is, and its heights keep the licences of their elevation
  sources. All that is said above of a city file and of a terrain file holds for it.
- The credit lines of both files stand in the GLB (`asset.copyright`) as those files give them,
  with the licence of each and the sources of the heights beside them.
- Beside `<name>.glb` the program writes `<name>.glb.NOTICE.txt` and, for a map on terrain,
  `<name>.glb.terrain.NOTICE.txt`; the library hands both over with the GLB. A GLB is handed on with
  its notices.
- Whoever puts a GLB into another file or a scene of a game keeps these duties for the data in it.

## The list of towns

The bake panel finds a town by its name in a list of [GeoNames](https://www.geonames.org), which
`terrabake fetch-towns` or the panel's button downloads. It is under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and the panel names both under the towns it
offers. Nothing of it enters a city file, a terrain file or an area's name: a town chosen gives a
position alone. No package holds the list; whoever hands it on names GeoNames and the licence.

## Commercial use

The files may go into a commercial product, under the duties above. The tool ships every
licence and credit with the data it bakes (headers and notice files); the product that
shows the data shows the credits, where its users look for credits (a credits screen or a
menu is enough; the map itself need not carry them).

- City files, tiles and GLB files: ODbL 1.0 allows commercial use; the files are handed on open
  with their notices, as said above.
- Terrain from the Environment Agency's LIDAR terrain model of England (source
  `ukengland`): the Open Government Licence v3.0 allows commercial use, also inside a
  product. Its duties: the Environment Agency's credit, where possible a link to the
  licence, and no suggestion of official status or endorsement. It asks no share-alike.
- Terrain through Mapterhorn: Mapterhorn states the licences of its sources, but none of
  its own for the tiles it makes from them, and nothing about commercial use of those tiles.
  Before a commercial release that ships terrain from Mapterhorn's tiles, either get
  Mapterhorn's confirmation in writing or take the heights from the sources themselves.
- Every other elevation source keeps the licence its entry in
  `resources/terrain_sources.toml` names; check it before a commercial release that
  ships it.

## No map data in this repository

This repository holds no map data. Raw extracts and baked files are written to `data/`,
which git ignores. The project's test files are synthetic: made up in code or by hand,
they hold no ODbL data.
