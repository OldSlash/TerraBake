# Tasks

## 1. Branch

- [x] 1.1 Once `42-infrastructure` is merged into `lean-bake`, create `change/43-docs-layout`
  from `lean-bake`; check that `git log -1` shows the tip of `lean-bake` and `git status`
  lists nothing but uncommitted OpenSpec changes.

## 2. Architecture overview and topic documents

- [x] 2.1 Choose the topic documents and their names from the content of
  `docs/ARCHITECTURE.md`, and write the list into the overview before moving text.
- [x] 2.2 Move the detail into the topic documents and cut `docs/ARCHITECTURE.md` down to the
  overview (what the project is, its parts, the data flow, a link per topic); where a topic
  repeats a spec, keep the idea and link the spec. Verify: nothing of the old file is lost
  except history and text a linked spec already states, the overview is about 150 lines and
  no topic document is over about 400 lines, and every relative link resolves.

## 3. No history

- [x] 3.1 Remove dates of changes, change numbers and replaced decisions from the tracked
  documents; turn the reasons of the decision table that still hold into text of their
  topic, without dates. Verify with a search for dates and change numbers: what remains is
  a release id or the conditions of a measurement.

## 4. Algorithms

- [x] 4.1 Find the algorithms of the bake and of the viewer that no document describes, or
  describes only in part, and describe each in its topic document: what it does, its
  steps, its parameters, where it is in the code. Verify that every function or module
  named exists.

## 5. General project documents

- [x] 5.1 Bring `README.md` up to date with what the project does now and link the overview;
  verify that every command it shows runs as written.

## 6. AGENTS.md and the local documents

- [x] 6.1 Cut `AGENTS.md` down to what every session needs and move the rest into the local
  documents it links; remove history from those documents; point every rule that names
  `docs/ARCHITECTURE.md` at the new layout. Verify that `AGENTS.md` keeps every rule it
  had, here or behind a link, and that `git status` shows none of these local files.
- [x] 6.2 Point the tasks of `40-terrain-spacing` that name sections of
  `docs/ARCHITECTURE.md` at the new documents.

## 7. Verification

- [x] 7.1 Run the five checks named in `AGENTS.md`; all exit 0.
- [x] 7.2 List in the change what was not tested.

## Not tested

- The install commands of `README.md` (`py -3.14 -m venv`, `pip install`, `npm install`) were
  not run, so as not to replace the working environment; `fetch` was not run (network). The
  commands `fetch`, `bake`, `join`, `fetch-terrain`, `bake-terrain` and `serve` were checked
  against their `--help` only, and the static server command was started and answered for
  the viewer page. The page was not opened on a baked file: no `tokyo` file is baked here.
- The measured numbers in the documents (draw calls, Kobe's slopes, Bangkok's seams and
  chunk times, Tokyo's overhangs, the size figures of the decisions) were kept as recorded and
  not measured again; a few have no release or machine to tie them to and say so.
- Behaviour inside `panel.js` and `form.js` was checked against the code for the constants
  and names only; the per-test details in `docs/testing.md` were checked at the level of
  test modules, their docstrings and constants.
- Algorithm descriptions were written from reading the code; no run compared them with
  output. Names of functions and modules were each searched for in the code.
- Not measured, not drawn: no bake, picture or acceptance view was made, since no code and no
  drawn output changes.
- The documents in `docs/poc/` and the measurement reports in `docs/reports/` were not
  changed; `docs/reports/` keeps its dates, as the proposal says.
- Code comments that disagree with the documents were left alone (see below).

Found, not changed (code is out of scope):

- `viewer/drape.js` names `citybake.tiles.cut.ground_anchors`; the function is in
  `citybake.tiles.seams`. `viewer/markings.js` mentions a change number.
- The comment of `spans.edge_lengths` says 1e-7 where the documents say 1e-6; the comment of
  `FlatGeometry` says "units east of the south-west corner".
- The size warning's estimate source string in `citybake_cli/warning.py` prints measurement
  dates.
- `bake_polygons`, `bake_lines`, `clip_to_extent`, `inside_by_box_centre` and
  `simplify_protected` in `citybake.geometry` are called by no layer (a search of `src/`
  finds only their definitions and uses inside the module; the first, second and last are
  called by tests).
