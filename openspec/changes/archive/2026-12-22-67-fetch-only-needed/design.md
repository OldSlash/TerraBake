# Design

## Context

Read in `native/acquire.rs`: `scan` lists a type's files, reads all their footers 12 at a time,
and takes the row groups whose `bbox` statistics meet a region. `fetch` runs it for the ten
`TYPES` one after another. The world planner calls the same `scan` with no region, because it
needs every row group of the release.

Read in the catalogue of release 2026-12-16.0
(`https://stac.overturemaps.org/<release>/<theme>/<type>/collection.json`):

- `extent.spatial.bbox` holds the whole type's box first, then one box per file; the `item`
  links stand in the same order and end in the file's number (`00206/00206.json`), which is
  the number in the file's name (`part-00206-…`). `building_part`, with one file, has one box
  only.
- The ten collections take about 210 KB.
- Against the 961 cached footers: 957 boxes are equal to the box of the file's row groups. The
  other four are `land_cover` files whose footers reach ±180.0002° where the catalogue stops
  at ±180°.

## Goals / Non-Goals

**Goals:**

- The first fetch of a release reads the footers of the files it needs, not of all files.
- The same rows, in the same order, in every raw file that is written.

**Non-Goals:**

- A faster world plan.
- Trusting the catalogue where it can be seen to be wrong.

## Decisions

### A file is left out only on a complete, matching catalogue

The collection's address comes from `--catalog`: its last part replaced by
`<release>/<theme>/<type>/collection.json`, for a web address and for a local path alike. A
type's boxes are used only when there is one box per listed file and every listed file's number
is found once among the links. A box is widened by 0.001° before the test, five times the
largest difference seen (0.0002°).

For every footer that is read, the row groups' box must lie inside the file's widened box. If
one does not, the type's catalogue is not trusted and all its footers are read. This cannot
see a wrong box of a file that was left out; it does catch a catalogue that is wrong as a whole.

Any other case (no collection, another layout, counts that differ, a network error after the
catalogue's retries) falls back to reading every footer. The plan file of the type and the
manifest say which way was taken and how many files were left out.

A local `--source` folder does not use the catalogue: its footers cost no download.

Alternative rejected: a footer index of our own, kept beside the cache. It would save the
parsing on later fetches but not the first 873 MB; with the boxes a later fetch parses about
20 MB, so there is little left to save.

### The first file's footer is always read

The work file takes its schema and key-value metadata from the first listed file, and a type
without a row in the region still gets an empty file with the right columns. The first listed
file is therefore read whatever its box.

### Types by need

A type is fetched when the bake reads it (`TYPES` of `native/model.rs`), when it is `place` and
the bake settings turn `places` or `operating_status` on, or when `[types] extra` of
`fetch.toml` names it. The fetch already takes the bake settings (`--bake-settings`), so the
panel's runs need nothing new. An existing fetch that lacks a wanted type stops with the
present message, naming the type and `--force`; one that has more types than wanted is kept.

Alternative rejected: always leaving `place` out. The setting would then fail on the first bake
with places for a reason the user cannot see in the bake settings.

### Limits in `[download]`

| Key | Default | Bounds |
|---|---|---|
| `footers_at_a_time` | 12 | 1 to 64 |
| `groups_at_a_time` | 8 | 1 to 64 |
| `batch_mib` | 32 | 1 to 1024 |
| `sort_memory_mb` | 384 | 128 or more |
| `sort_memory_retry_mb` | 768 | not below `sort_memory_mb` |
| `region` | `us-west-2` | lower-case letters, digits and hyphens |

The defaults are the values in the code, so a missing file or key changes nothing. The row
group size of the raw files (16 384) and the 64 KiB first read of a footer stay in the code:
the first is part of what a raw file is, the second has no effect a user could want.

## Risks / Trade-offs

- [A wrong box in the catalogue would drop data without a message] → the checks above, and the
  number of files left out in the plan and the manifest.
- [A tool that reads `connector.parquet` of a new fetch does not find it] → only `inspect` reads
  it in this repository; `[types] extra` brings it back.
- [The network's speed changes from hour to hour] → the comparison counts bytes and requests;
  seconds are recorded but decide nothing.
