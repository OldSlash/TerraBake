# Design

## Context

Read on the tree of `feature/python-to-rust` (this machine):

- `native/arrow_writer.rs` is the only writer of Parquet in the baker: `Writer::new(schema,
  level)`, `push(batch)` (returns the file's bytes so far), `finish(metadata, consume)`. Its
  callers: `native/codec.rs` (the city and terrain encoder, `Some(level)`; the source tables,
  `None`), `native/extras.rs` (optional fields, `Some(level)`) and a test in `native/tests.rs`.
  The encoder takes each row group's `start`, `length` and CRC-32 from the bytes `push`
  returns.
- `native/arrow_bridge.cpp` (82 lines) sets, for map files: ZSTD at the given level, no
  dictionary, PLAIN, page checksums, one row group per batch; for source tables PyArrow's
  defaults (dictionary on, ZSTD at the default level, row groups of 1 048 576 rows); for both:
  no page index, the Arrow schema stored, one key-value pair added at close.
- `city-file-format` and `terrain-file-format` state ZSTD at `settings.zstd_level`, no
  dictionary, PLAIN for values and RLE for levels, and the format's own CRC-32 per row group;
  they state no page checksum and no writer. `docs/city-file.md` says the writer also writes
  Parquet's page checksums, which the browser's reader does not check.
- The `parquet` crate 57.3.3 in the local registry (features `arrow`, `zstd`, `snap`, `crc`
  already enabled) offers `ArrowWriter` with `WriterProperties`: `set_compression`,
  `set_dictionary_enabled`, `set_encoding`, `set_statistics_enabled`,
  `set_offset_index_disabled`, `set_max_row_group_size`, `set_created_by`; its writer has no
  page checksum (no CRC on the write side, read in `file/writer.rs`, `column/writer/mod.rs`
  and `file/properties.rs`). `zstd-sys` 2.2.0 is already in `Cargo.lock`.
- `dumpbin /dependents`: `citybake.exe` and `citybake_native.dll` name `MSVCP140.dll`,
  `VCRUNTIME140.dll`, `VCRUNTIME140_1.dll`; `arrow.dll` and `parquet.dll` name the wheel's
  renamed runtime files and `VCRUNTIME140*.dll`; `duckdb.dll` names only Windows libraries
  (`KERNEL32`, `WS2_32`, `RstrtMgr`). The baker's package holds none of the Microsoft files
  under their own names; the desktop package copies three from Visual Studio's redistributable
  folder. The client's launcher is already built with `+crt-static`.
- `testdata/` holds 61 committed Parquet files, 25 of them city and terrain files in
  `testdata/golden/` beside 28 canonical dumps; the reader's and the viewer's tests read them.
  `testdata/expected/` holds the bake cases' recorded outputs.

## Goals / Non-Goals

**Goals:**

- No file from a Python package, and no Microsoft runtime file, in the build or the packages.
- The same decoded content in every file the baker writes.

**Non-Goals:**

- The same bytes as before: they cannot be, and the formats do not ask for them.
- Page checksums: the formats carry their own CRC-32 per row group.

## Decisions

### `ArrowWriter` of the `parquet` crate behind the same interface

`Writer` keeps its three calls; inside, an `ArrowWriter` writes into an in-memory buffer, and
each `push` writes its batch and closes its row group, so the encoder's offsets and CRC-32s
come from the same place as before. Map files: ZSTD at the level, dictionary off, PLAIN,
statistics per column chunk, no page index. Source tables: dictionary on, ZSTD at the crate's
default level, row groups of 1 048 576 rows (the crate's default). Both store the Arrow schema
and add the one key-value pair at close. Alternatives rejected: Arrow C++ built from source,
which keeps a C++ library, its toolchain and its runtime, for no gain now that no other writer
must be matched; Arrow C++ from another distribution (conda, vcpkg), which is another
package ecosystem the owner's rule excludes.

### `parquet` 60.2.0, for its compressor

With 57.3.3 the point bake of the five test areas took 342.6 s against 15.4 s with Arrow C++,
the grid bake 421.1 s against 17.9 s and the Kamikōchi join 52.2 s against 3.4 s: its
`ZSTDCodec::compress` builds a new `zstd::Encoder` at level 19, with no size given, for every
page. The released source of 60.2.0 keeps one `zstd::bulk::Compressor` per codec and
compresses each page with its size known. The owner chose that release; `parquet` and the
`arrow-*` crates it takes move to 60.2.0 together in every lock file of the project.
Alternatives rejected: a patched copy of 57.3.3 kept in the repository, third-party source to
carry and re-patch; staying on 57.3.3, which the owner does not take at that speed.

### Page checksums dropped

The crate writes none; the formats' own CRC-32 per row group, checked by every reader before a
group is decoded, stays. `docs/city-file.md` loses its sentence on page checksums. Read: the
formats' "Row group checksum" requirements and the crate's writer.

### Static C runtime for the Rust code

`.cargo/config.toml` sets `-C target-feature=+crt-static` for `x86_64-pc-windows-msvc`, so
`citybake.exe`, `citybake_native.dll`, the reader's DLL and the client's DLL carry the C
runtime and need no `VCRUNTIME140.dll`. Read: after Arrow C++ leaves, the only C++ in the
build is gone and `VCRUNTIME140.dll` remains only through Rust's default dynamic runtime; the
launcher already links it statically. The desktop package stops copying Microsoft's files when
`dumpbin` shows that no packaged file names them. Alternative rejected: shipping Visual
Studio's `vcruntime140.dll` beside the program, a Microsoft file to hand on and credit for
nothing gained.

### Content compared, not bytes

Every file's bytes change. The five test areas are baked with the steps of the bakes of
`60-rust-geometry` (`data/60/final.ps1`: point mode with terrain, grid mode, grid mode from
split fetches, with their joins) into `data/63/final-*`, and every city and terrain file is
compared with `data/60/final-*` by its canonical dump from both readers (`citybake dump` and
`node viewer/tools/dump.mjs`); source tables and optional-field companions by their decoded
rows; `set.json`, notices and reports by their keys, of which only hashes, sizes and run
figures may differ. Sizes of every kind of file and of each set are written beside the old
ones, in bytes and percent, as the project's rule on costs asks.

### Test data written again, its dumps as the proof

`citybake-dev fixtures` writes the committed fixtures again; every committed `.dump` under
`testdata/` must stay unchanged while the `.parquet` beside it changes. The bake cases'
outputs are recorded again with `CITYBAKE_RECORD=1`; their differences must be hashes and sizes
only.

## Risks / Trade-offs

- [A reader refuses something the new writer writes] → the reader's tests, the viewer's tests
  and the Node dump of every file of the five areas read the new files; a refusal stops the
  change.
- [The header rewrite of the seams step (`codec::set_seams`) does not keep a footer of the new
  writer whole] → the seams cases of the test suite and the grid strips' `citybake-dev seams`
  check it.
- [Files grow, or bakes slow down] → sizes and times are measured and written beside the old
  ones; no target is set.
- [The static runtime changes a result] → none of the baker's arithmetic goes through the C
  runtime's math (the geometry runs on the project's own code); the dumps of 5.1 show it.
