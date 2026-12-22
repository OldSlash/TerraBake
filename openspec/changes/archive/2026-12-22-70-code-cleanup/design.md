# Design

## Context

- `validate_settings` (`native/lib.rs`) fills defaults, refuses unknown keys and checks bounds on
  a `serde_json::Value`, which every module then reads by key. `header_settings` picks the keys
  that go into a file header; the bytes of every tile hang on that JSON.
- `Args` is one `clap` structure with `command` as a string. The command line, the C interface
  (`native/ffi.rs`) and the panel's runs all parse into it.
- `Staging` (`native/web.rs`) removes the partial folder when a fetch ends without being
  published, and a leftover one before the next fetch.

## Goals / Non-Goals

**Goals:**

- A misspelt setting does not compile, and a class is named in one place.
- Not one byte or figure changes in the parts that only move code.

**Non-Goals:**

- Fewer lines for their own sake.

## Decisions

### Types for settings only

`native/settings.rs` holds one structure per settings file. They are read from TOML with unknown
keys refused; bounds and the rules between keys are checked in one function per file, and the
messages keep the key they name now. The header's and the report's settings are written from
the structures by the present functions, and a test compares both with the JSON of the present
code for the shipped files and for a file with every optional key.

The JSON of headers, manifests and reports stays JSON: most of the 251 string keys of
`native/terrain.rs` are of that kind, and typing them would touch every reader for no fault seen.

### Flags checked against a table

A table gives for each command the flags it reads. After parsing, a flag given on the command
line and not in the command's row ends with a usage message and exit code 2 (the C interface and
the panel's runs get the same text as an error). `clap` tells a given flag from a default one.

Alternative rejected: `clap` subcommands with a structure each. It would give the same refusal,
but rewrite every use of `Args` and the grammar the C interface and the recorded runs use.

### One classification

One function takes type, subtype, class, geometry, the land cover's level and the settings, and
returns the layer and kind for the map with the labels for the report. `classify` and `label` are
replaced by it. Where the two tables differ today, the difference is kept and gets a comment that
says what it is; whether it is a fault is written in `acceptance.md` for the owner.

### The terrain file split by moving

Modules `decode`, `sample`, `sources`, `raster`, `bake`, `notice` and `join` under
`native/terrain/`. Only `use` lines and visibility change. It is the last step, so that the diffs
before it can be read.

### Finished types kept

When a type of an area is written, a record with its row count, size, SHA-256 and manifest entry
is written beside it in the partial folder. A fetch that ends with an error or is cancelled then
leaves the partial folder with the finished types; the unfinished type and the work folder are
removed. The folder also holds what the fetch was for: release, source, box, region and the
types' settings.

The next fetch of the area, under the same lock, takes a finished type when all of that is equal
and the file's SHA-256 is right; anything else is removed and fetched again. `--force` starts from
nothing. In a run of several areas a type is read from the bucket for the areas that still lack
it. The final folder is still renamed into place only when it is whole, and its manifest names
the types taken over.

A killed process leaves the same folder, since each record is written after its file.

Alternative rejected: keeping row groups within a type. The largest type of the five test areas
took 95 s; the gain does not pay for the bookkeeping.

## Risks / Trade-offs

- [Typed settings write a header with another number form, 2000 for 2000.0] → the test on the
  header's JSON, and every tile compared by SHA-256.
- [A partial folder stays on the disk after a failure] → the error names it and its size, and a
  later fetch uses or removes it.
- [A change of five parts is long to read] → each part is a task group that builds and passes on
  its own; if one fails twice, it is left out and the others stand.
