# Proposal

## Why

The documents have grown too large to read when needed. `docs/ARCHITECTURE.md` is one file
of about 2 450 lines that mixes the overview with every detail, repeats much of the specs and
records history: dates of changes, change numbers, decisions later replaced. `AGENTS.md`
holds rules that a session rarely needs next to those it always needs. Some algorithms of
the bake and of the drawing are described only in part or not at all.

Problems solved:

- A reader cannot get the whole picture of the project without reading thousands of lines.
- Detail is found by searching one huge file instead of following a link.
- History in the documents (when and in which change something was done) is noise: git and
  the OpenSpec archive already hold it.
- An algorithm the code uses but no document states cannot be checked or rewritten from the
  documents.

## What Changes

- `docs/ARCHITECTURE.md` becomes a short overview: what the project is, its parts, how data
  flows from fetch to bake to viewer, and a link to the document of each topic. The detail
  moves into topic documents of their own (for example the file formats, geometry, the bake,
  tiles and join, terrain, fetch, the bake server and runs, configuration, errors and
  reports, testing, the viewer). Where a topic document would repeat a spec, it gives the
  idea and links the spec.
- Every document stays small: the overview about 150 lines, no other document over about
  400 lines (line count of the file).
- The documents describe the current state only: no dates of changes, no change numbers, no
  decision marked as replaced. The table of dated decisions goes away; the reasons that
  still hold move into the topic they explain, without dates. A measured number keeps what
  it was measured on (area, release, machine).
- The algorithms the bake and the viewer use (the bake's geometric steps, heights, tiles,
  join, terrain; the viewer's meshes, drawing order, terrain draping, markings, trees and
  the like) are each described where none is yet: what it does, its steps, its parameters,
  where it lives in the code.
- `README.md` is brought up to date (what the project does now, its layers, tiles and
  terrain, where to read on) and links the overview.
- `AGENTS.md` keeps only what every session needs; everything else moves into the local
  documents it links, which git ignores. Those local documents lose their history too, and
  the rules of `AGENTS.md` that name `docs/ARCHITECTURE.md` follow the new layout.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. This change rewrites documents only; no requirement of any spec changes
(`skip_specs: true`).

## Impact

- Documents: `docs/ARCHITECTURE.md`, new topic documents under `docs/`, `README.md`,
  `AGENTS.md` and the local documents it links.
- Open changes: `42-infrastructure` edits `docs/ARCHITECTURE.md` and is not yet committed,
  so this change starts after it is merged into `lean-bake`. The tasks of
  `40-terrain-spacing` that name sections of `docs/ARCHITECTURE.md` are pointed at the new
  documents.
- No code, test, setting or file format changes.

## Out of scope

- Code, tests, settings, file formats and baked data.
- The requirements of the specs in `openspec/specs/`; specs are not split or rewritten.
- The measurement reports in `docs/reports/`: they stay records of what was measured.
- The OpenSpec archive and git history, which keep the history the documents drop.
