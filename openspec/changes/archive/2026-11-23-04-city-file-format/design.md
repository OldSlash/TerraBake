# Design

## Context

See proposal.md for why. Change 03 measured a container of our own against Parquet with
our schema and recommended one by a fixed rule; the owner chose. This design is written
before that choice, so it states what holds for both forms and what each form needs.
Task 2.1 fixes the chosen form.

## Goals / Non-Goals

**Goals:**
- A specification complete enough that a reader can be written from it alone.
- Two readers written from it, in two languages, agreeing byte for byte on the dump.
- Damaged input handled by one error type in both readers.

**Non-Goals:**
- The columns of each layer; layers are specified by the changes that bake them.
- Performance work beyond what change 03 measured.

## Decisions

### Order of work: the layout is written and accepted first

The format-neutral requirements of the spec are written now. The layout of the chosen
form is added to the spec as ADDED requirements in task 2.1, right after the branch is
created, reviewed against the
change 03 report, and accepted by the owner before the writer is written. Reason: the
plan's rule that the format text comes before any code that writes it.

### If a container of our own is chosen

Magic, format version, header length, the JSON header, a binary block table (layer, block
position, feature count, stored size, raw size, CRC-32), then blocks back to back; each
offset is the sum of the sizes before it. Inside a block, length-prefixed columns, so a
reader can skip a column. Varints are unsigned 32-bit with at most five bytes; signed
values are zigzag. The variant of coordinate steps and their restart rule are those the
change 03 numbers favoured. zstd frames carry their content size, use no dictionary and
no long-distance mode, at a level of at most 19, so that `fzstd` can read them. The
header carries its own CRC-32.

### If Parquet with our schema is chosen

One Parquet file; the header facts as key-value metadata under one key, as JSON; one row
group per block; one row per feature with list columns for rings, roles and coordinates;
the encodings change 03 favoured; zstd at the measured level. Integrity: the writer
stores in the metadata a CRC-32 per row group over the row group's column chunks as
written, and the reader checks it before decoding the row group. Parquet's own page
checksums are written too if pyarrow offers them; reading does not rely on them because
the browser reader does not verify them.

### One error type in each reader

Python: `CityFileError(CitymapError)` with the block index when known. JavaScript: a
`CityFileError` class. Each reader wraps every lower-level failure (struct unpacking,
decompression, array allocation, Parquet decoding) at the point where it happens.

### Limits

A stated maximum for header size (1 MiB), block count (1 000 000), features per block
(10 000 000), vertices per block (100 000 000) and raw block size (1 GiB); any count is
also checked against the bytes that remain. The limits are part of the spec.

### Canonical dump notation

Header fields sorted by name, then `layer <name>`, then one line per feature with its
attributes, one per ring with its role, one per vertex as two integers. Floating-point
values as the 16 hexadecimal digits of their binary64 bits, because Python and JavaScript
print shortest decimal forms differently (for example `1e-05` against `0.00001`).

### The JavaScript reader

An ES module, `viewer/reader.js`, taking an `ArrayBuffer` and returning typed arrays per
column; it uses no Node-only and no browser-only API. `fzstd` is copied into
`viewer/vendor/fzstd/` from its npm package 0.1.1 with its licence; for Parquet also
`hyparquet`, `hyparquet-compressors` and `hysnappy`. Each folder gets a small
`source.json` (name, version, npm URL, licence). Tests use `node:test`, so no package
manager is needed.

### Golden files

One tiny golden file is assembled byte by byte in a test from the spec, not by the
writer, so the writer cannot define the format by accident. The others are written by the
writer from cities built by hand in the test code; each has a dump written by hand.

### Randomized tests

`random.Random(seed)` with fixed seeds generates cities (feature counts, ring shapes,
holes, multipolygons, codes) for write-and-read-back, and damaged variants for the error
rule; the JavaScript tests do the same with a small seeded generator. A failing seed is
printed so the case can be replayed.

## Risks / Trade-offs

- [`fzstd` is unmaintained and misreads some frames] → the writer keeps to the frame
  limits above, and the conformance check runs on every golden and baked file.
- [Parquet decoding in the browser is slow on the dense areas] → measured in change 06;
  if it is, the viewer reads one block at a time.
- [The hand-written dumps contain a mistake] → the golden file assembled from the spec
  is checked against its dump by both readers; a mistake shows as a disagreement.
