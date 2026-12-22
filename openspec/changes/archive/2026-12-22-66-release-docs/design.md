# Design

## Context

Read on `main` (8c0d80b), from a read-only review of every tracked Markdown file against the
tree and against `citybake --help` and `citybake-dev`'s usage:

- The three archives ship `native/START.md` (desktop), `native/USAGE.md` (baker) and
  `reader/README.md` (reader); no other document of `docs/` is in them, so a link from those
  files to `docs/` does not resolve for an archive's user.
- `tools/package-native.ps1` stages the baker's and (`-Reader`) the reader's folder;
  `tools/package-desktop.ps1` stages the desktop folder and its ZIP. The ZIPs of the other two
  and `SHA256SUMS.txt` were made by hand for the release check: each folder packed with .NET's
  `ZipFile` with the `UseBackslash` switch off (Windows PowerShell 5.1 otherwise writes
  backslashes), the digests written as `<sha256>  <name>`.
- `native/tests/GameReaderSmoke.cs` reads `anchors`, `mixed`, `graph`, `empty` and `damaged`
  `.city.parquet` from a folder it is given, and two golden files by relative path; the test
  `reader_jobs` (`devkit/tests/runs.rs`) builds four of these in a temporary folder that it
  deletes; no tool of the repository writes that folder.
- About 125 backticked code names in `docs/terrain.md`, `bake-layers.md`, `tiles.md`,
  `geometry.md`, `join.md`, `bake.md`, `reports.md`, `bake-server.md`, `configuration.md`,
  `city-file.md` and `fetch.md` occur in no tracked source file.
- `bake.toml` has an `[extras]` section of nine keys that `docs/configuration.md` does not list.

## Goals / Non-Goals

**Goals:**

- Every file an archive ships tells its user what that archive holds and how to start.
- A contributor can make the three archives and their checksums from `docs/native.md` alone.
- The topic documents name only what the tree holds and describe the current state.

**Non-Goals:**

- A tool that writes the managed reader test's inputs.
- Rewriting the dated reports or the archived OpenSpec changes.

## Decisions

### The shipped files stand alone

`native/USAGE.md` and `reader/README.md` say in a few lines what an archive's user needs
(`native/USAGE.md`: the two DLLs, the verification depths `--verify full|fast|crc`, the
`[extras]` keys) instead of linking `docs/`, which the archive does not hold. Alternative
rejected: links to the repository's documents, which resolve only for someone who has the
repository.

### The archive steps in `docs/native.md`, as commands

The "Build and package" section gets the release steps as the commands the release check ran:
build order (client before workspace), the three staging commands into `releases/`, the
packing of the two folders with forward-slash entry names, and `SHA256SUMS.txt`;
`docs/interim-release.md` points there. Alternative rejected: a new packing script in `tools/`,
a change to tooling that this documents-only change does not need.

### The managed programs described where contributors look

`reader/README.md` drops the sentence on `citybake-dev fixtures` and says its examples read any
city file they are given. `docs/testing.md` says how the C# programs of `native/tests/` are
compiled (`csc` of .NET Framework 4, `/platform:x64`, beside the wrapper of the package) and run,
what each takes, and that the input folder of `GameReaderSmoke.cs` (anchors, mixed, graph,
empty, damaged) has no tool that writes it.

### Code names: the Rust name or none

Each backticked name that occurs in no tracked source file is replaced by the Rust module or
function that does the work, found by reading the module the paragraph describes, or the
parenthesis is dropped when the sentence reads without it. Names of settings keys, files,
commands and report keys are checked against the settings files, the help texts and
`testdata/expected/`. A small check lists the backticked names of `docs/*.md` (not
`docs/reports/`) that occur nowhere in the tracked source, settings or test data; it must list
none but the names left on purpose (keys, file names), each written down.

### Behaviour described from the code

The stop of a run (`docs/bake-server.md`) is described as the baker does it: a cancellation the
steps check in the server's own process, no child process to kill. The report's `memory` fields
(`docs/bake.md`, `docs/reports.md`) are those `native/report.rs` and `native/join.rs` write.
`docs/configuration.md` lists `[extras]` with its nine keys and loses its stray fragment;
`docs/packages.md` lists every flag `citybake --help` gives for `fetch` and `publish`;
`docs/city-file.md` opens with what the file is, the history of the choice left to its report.

### README in the order a newcomer reads

`README.md` opens with what the project is, keeps both licences and the credit line form near
the top (the `licensing` spec asks for them there), lists every check (`docs/testing.md` for
the full list) and every settings file, `world.toml` included.

### The archives made again from the documented steps

After the change is merged, the three archives are made from `main` by following the new
section of `docs/native.md` word for word, which checks that section.

## Risks / Trade-offs

- [A replaced code name points to the wrong Rust function] → each replacement is read in the
  module it names; the check of names lists what is left.
- [The topic documents' prose holds other stale rules the review did not read line by line] →
  out of this change's reach; named in "not tested".
- [Archives made again differ in bytes from the checked ones] → only the three shipped documents
  change in them; the code is the code the release check ran on.
