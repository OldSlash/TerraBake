# Proposal: 04 city file format

## Why

After change 03 the owner has chosen the format from measured numbers. The bake, the
viewer and any later reader all depend on one exact description of it; without that, the
first reader written becomes the definition and a second reader cannot be written from
the text. This change writes the format down, builds the Python writer and reader from
that text, and builds a second, independent reader in JavaScript from the same text, so
that the description is tested by two implementations from the start.

## What Changes

- The capability `city-file-format`, holding what any city file is, whichever form was
  chosen: the header facts, units stored in the file, whole features, ring roles, code
  tables, forward compatibility, integrity, the error rule, the reader's output and the
  canonical dump.
- **First, after the owner's choice (task 2.1):** the byte-level or schema-level layout
  of the chosen form, added to the same capability and accepted by the owner before any
  code is written on it. The prototype of the form not chosen is deleted.
- `citymap`: writer, reader into flat arrays, canonical dump, one error type for damaged
  input; `citybake dump <file>` prints the dump.
- Golden files in `testdata/`: small synthetic cities with hand-written dumps, and
  damaged variants of them.
- `viewer/reader.js`, the independent reader, written from the spec alone, running in a
  browser and under Node, with `viewer/tools/dump.mjs` printing the same canonical dump;
  `fzstd` and, for Parquet, `hyparquet` with its compressors, kept as copies in
  `viewer/vendor/` with their licences.
- The conformance check: both readers give byte-identical dumps for every golden file
  and every baked file present.
- `node --test "viewer/**/*.test.mjs"` joins the project's checks, and the licences of the copied
  JavaScript libraries are checked like the Python ones.

Out of scope: any bake rule beyond what change 03 built, the layers' own columns (each
layer's change adds them), drawing anything.

## Capabilities

### New Capabilities

- `city-file-format`: what a city file holds and how it is read, independent of any
  implementation.
- `format-conformance`: the independent reader, the canonical dump of both readers, the
  golden files and the check that the two agree.

### Modified Capabilities

- `project-checks`: the viewer's tests join the checks, and copied JavaScript libraries
  join the licence check. (Introduced by change 01; this change adds requirements.)

## Impact

- New code: `src/citymap/`, `viewer/reader.js`, `viewer/tools/dump.mjs`, `viewer/vendor/`.
- New tracked files: `testdata/` golden files and dumps.
- New copied libraries: `fzstd` 0.1.1 (MIT); for Parquet also `hyparquet` 1.33.1,
  `hyparquet-compressors` 1.1.3 and `hysnappy` 1.1.1 (all MIT).
- Problems solved: a format defined by one implementation; no proof that a second
  reader can be written from the description; no defined behaviour on damaged files.
