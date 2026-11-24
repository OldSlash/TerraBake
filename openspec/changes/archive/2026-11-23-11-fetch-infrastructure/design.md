# Design

## Context

See proposal.md for why. The fetch reads each type once per run with pyarrow (row groups
chosen by the `bbox` statistics against the boxes of the run), then DuckDB writes each
area's file from a local work file with the type's SQL file. A type is one entry in the
fetch's type table plus one `sql/fetch_<type>.sql`. Adding a type means fetching every
type of the area again, from the release current then, so that all layers come from one
release. The tests use synthetic releases in the bucket's layout with the column types
of the real schema for the columns the tool reads.

Read on 2026-11-23 from the release files: `connectors` is a list of
`{connector_id: string, at: double}`; `access_restrictions` is a list of
`{access_type, when: {during, heading, using, recognized, mode, vehicle}, between}`; the
infrastructure type has `id`, `geometry`, `bbox`, `sources`, `names`, `level`,
`wikidata`, `source_tags`, `subtype`, `class`, `height`, `surface`, `version`. Every
infrastructure feature in the Tokyo and Osaka boxes names OpenStreetMap as its only
source, a dataset the attribution table already holds.

## Goals / Non-Goals

**Goals:**
- The raw data the changes 12, 14 and 15 read, from one release for every type.
- The numbers those changes rest on, measured on the fetched files.

**Non-Goals:**
- Any change to the bake, the format or the viewer.

## Decisions

### Infrastructure as a whole type

The whole type is fetched, not only the classes the planned changes use. The fetch
filters rows by box only, like every other type; a class filter would make the raw file
depend on today's plans. Measured with the fetch's own reading code on the Tokyo and
Osaka boxes: 70 769 and 60 880 rows, 7.7 and 9.3 s, 45.0 and 51.7 MB read, raw files of
7.8 and 6.7 MB. Alternative: a class filter in the SQL, rejected for the reason above.

### JSON copies, not new parsing

`connectors`, `access_restrictions` and the `source_tags` map of land use get JSON text
copies like the other nested columns the bake reads, so the bake keeps reading raw files
with the same code and needs no reader of nested Arrow structures. Read in the bake's raw
reader: it turns each column into a NumPy array and parses nested values only from their
JSON text copies.

### One-way as the inspection counts it

A road is one-way when one of its access restrictions denies access with heading
`backward` and no mode, vehicle, time or range condition. On the release of 2026-11-18
this pattern holds for 336 of Tokyo's 339 motorway segments; the inspection records the
count per class so that change 12 can rely on it.

### Walls along moats

Measured on the local plane of the box: the length of each wall class inside a 5 m
buffer of the union of water polygons of class `moat`. Read on the release of 2026-11-18:
Tokyo retaining walls 3.4 km and city walls 0.9 km, Osaka retaining walls 4.7 km. The
distance of 5 m is a setting of the inspection query, not a fact of the data.

## Risks / Trade-offs

- [A newer release is current when the change runs] → every area moves to it; the bake is
  run again and the screenshots are compared with the accepted ones of change 10; any
  difference is explained in `acceptance.md` and the images are accepted again.
- [The same release] → the city files baked from the new fetch must be byte-identical to
  the ones before it, since the bake reads none of the new columns; a difference is a
  failure to explain.
- [Older releases leave the bucket] → the raw files of `2026-11-18.0` are kept until the new
  fetch is complete, as the fetch already does (no partial result, `--force` only).
