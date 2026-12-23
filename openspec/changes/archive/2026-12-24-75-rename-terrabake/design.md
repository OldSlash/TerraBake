# Design

## Context

See proposal.md for the names. What shapes the approach, read in the code and the specs:

- The name reaches baked files in one place, `producer` of `native/lib.rs`: the header's `tool`,
  `set.json` and the notices. `tool` of the same file names the program in reports and manifests.
- No reader compares the name. The join, the companion files and the publication compare the
  tool's **version** only, which does not change here.
- Two places compare whole tools or whole bytes: the terrain bake refuses to add to a grid whose
  terrain was made by another `tool`, and a city bake stops when a grid tile of the same release,
  settings and version has other bytes. Both would meet a grid baked under the old name.
- The fetch goes on from a broken one only when its recorded purpose, the tool included, is equal.
- Fixtures under `testdata/` hold the name in their headers, dumps and recorded SHA-256.

## Goals / Non-Goals

**Goals:**

- After the change a search for an old name finds only what is allowed to keep it, and a test says so.
- The files' content is proven equal but for the name.

**Non-Goals:**

- Aliases. No second program, library or header under an old name is kept: no release has been
  published, and the one program known to read the project's files reads them by their format.
- Any other clean-up in the files touched.

## Decisions

### 1. The formats keep `citymap` and `cityterrain`

They name formats and not the project. A reader finds the header by them, so another name would make
every baked file and every reader outside the repository stop at once. The names of the files'
endings and of the canonical dump stay for the same reason.

### 2. The name in baked files changes, and the areas are baked again

Keeping `citybake` there would save the bake and leave the old name in every file handed on. The
new one costs one byte per city and terrain file (measured places: 200 per set of 100 tiles). Files
baked before stay readable. A grid folder does not mix: the old `data/baked/` is moved to
`data/baked-before/75-rename-terrabake/` and the areas are baked into an empty one. The comparison
of decision 5 uses the moved files.

Teaching the grid's two checks to take the old name as equal was weighed and left out: it would be
code for one day.

### 3. The C and C# names change with the libraries

`cb_` and `wm_` stand for the old names, and a caller has to load a library of another name anyway.
`tb_` and `tbr_` stand for the baker and the reader, apart so that a program can load both. In C#
the class would be `TerraBake.TerraBake`, which C# reads badly, since a class then hides its own
namespace; it becomes `TerraBake.Baker`. The functions, their order and their arguments stay, and so
does the number the ABI version functions return.

### 4. The main specs are edited in place

21 main specs name a program, a file or an archive. A delta has to repeat every requirement it
touches in full, with all its scenarios, which would bury a change of words in hundreds of
unchanged lines. No requirement asks for anything else afterwards, so the names are replaced in the
main specs in this change, and the delta holds only what is new: `project-name`. The folder
`citybake-cli` becomes `terrabake-cli`. An OpenSpec change that is open at the time gets the new
names too.

### 5. The proof

- The repository's own fixtures are recorded again, and the difference is read: only names, sizes
  and hashes may differ.
- The five test areas are baked before and after from the same fetches, in both tile modes, and the
  canonical dumps are compared with the tool's name left out. A comparison by hash cannot do it,
  since every file differs by the name.

### 6. The test against old names

A test in `devkit/tests/` reads the files git tracks and searches them, letter case aside, for
`citybake`, `worldmaps`, `3dmap` and the prefixes `cb_` and `wm_` before a function's name. Allowed
are the archive of OpenSpec, `docs/reports/`, the spec `project-name`, vendored libraries, and one
fixture baked under the old name that shows such a file stays readable. Without this the old names
come back with the first branch that was begun before.

### 7. What is stored under the old names

The viewer's keys in the browser's storage and the client's own address change; what lay under the
old ones is not carried over. It is the look last chosen, the camera's place in a tab and pictures
the viewer draws again by itself. Run records, fetches and settings do not depend on the name, but
for a broken fetch, which starts again.

### 8. Names that differ in case alone

Windows takes `TerraBake.exe` and `terrabake.exe` for one name, and the archives of the desktop client
and of the baker too. The names stay as chosen. The launcher is built as `target/release/launcher.exe` and
gets its name when it is staged, since under its own it would replace the baker; the desktop archive is
made in `releases/desktop/`. Who downloads both archives has to keep them apart.

## Risks / Trade-offs

- [A replacement hits a word that has to stay] → the formats' names contain none of the names
  searched for; the replacement goes by the table of the proposal, group by group, and the tests run
  after each group.
- [Branches begun before conflict in nearly every file] → the change starts when no other change is
  in work, and the test of decision 6 catches what a later merge brings back.
- [A script outside the repository starts `citybake`] → it stops at once with a missing file; the
  report of the change names the new command.
- [The name is taken as a trade mark somewhere] → not searched; the owner decides whether to look
  before a public release.

## Migration Plan

1. Merge the change.
2. The owner renames the repository on GitHub; GitHub forwards the old address. The local remote
   gets the new one.
3. The owner renames the project's folder when no session or program uses it, and corrects the
   paths that other projects hold.

Going back is a revert of the one commit and the old `data/baked/`.
