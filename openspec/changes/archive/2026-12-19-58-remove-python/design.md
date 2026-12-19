# Design

## Context

Read on the tree of `feature/python-to-rust` (this machine):

- The native crate compiles in, with `include_str!`, `src/citybake_cli/sql/fetch_*.sql`,
  `place_key.sql`, `inspect.sql`, `src/citybake_cli/attribution.toml` and
  `src/citybake_cli/terrain_sources.toml` (`native/acquire.rs`, `analysis.rs`,
  `elevation.rs`, `terrain.rs`, `model.rs`, `panel/preview.rs`).
- 217 tracked `.py` files: `src/` (the Python packages), `tests/`, `tools/` (five tools, which
  `57-rust-test-suite` ports), `experiments/` (four benches). `native/tests/` holds none once
  57 is merged.
- The main specs name the command `citybake` on 62 lines of 17 capabilities and
  `citybake-rs` on none; 41 tracked files name `citybake-rs`, of them 11 in archived changes.
- The Python packages run nothing the native distribution needs: no tracked PowerShell
  script, Rust file or Node module starts Python (searched for `python`, `.venv`, `.py`).

## Goals / Non-Goals

**Goals:**

- No tracked Python file, no check that needs Python, no requirement that names a second
  baker.
- The native program carries the name the specifications use.

**Non-Goals:**

- Changing what a bake writes: no map file of the five test areas changes.
- Editing archived changes: they are records of what was done and keep their text.

## Decisions

### `resources/` for the shared files

The twelve SQL files go to `resources/sql/` and the two tables to `resources/` under their
names; the `include_str!` paths change, nothing else. Alternative rejected: `native/`, as
the owner asked for a folder that belongs to no implementation.

### The program is named `citybake`

`[[bin]] name` becomes `citybake`; `native/main.rs` prints `citybake: ` before an error; the
messages that tell the user what to run name `citybake`; the package, `START.md`,
`USAGE.md`, `measure-native.ps1` and the Node tests use the new name. Read before deciding:
the specs name `citybake` on 62 lines and `citybake-rs` on none, so keeping `citybake-rs`
would mean restating 62 lines for no behaviour. The DLL `citybake_native.dll`, the C ABI,
the managed wrapper, the reader and the report's tool identity `citybake-native` keep their
names, so a game and the map files see no change.

### Specs restated in place

Each requirement that compares with the reference states the rule itself: the rule is read
from `docs/native.md`, which describes the native baker's behaviour today (for example the
grades and `reach_m` above 0, a deck thinner than `deck_thickness_m` as light, the six
decimals of a knee's distance). Requirements are renamed and modified in place, so the
history of each stays in its capability; OpenSpec keeps the names of their scenarios, which
are kept and given new content. `native-byte-parity` keeps its name; its Purpose in
`openspec/specs/` is rewritten when the change is archived, as OpenSpec leaves a Purpose to
the main spec.

### A static file server without `/api/`

The scenarios that used `python -m http.server` to show the viewer under a server that is
not the bake server now name any static file server without `/api/`; the screenshot tool
and the viewer's tests use `citybake serve`, which answers outside `/api/` as a static file
server. Alternative rejected: a Node static server in `viewer/tools/`, a new tool for one
scenario.

### The licence check on crates

A test of `devkit` runs `cargo metadata` and `cargo tree` on the three manifests for the
Windows target, runtime crates only, and applies the allowed list as
`tools/package-native.ps1` applies it at staging (read: its lines 44–66). Library files the
package holds beside the crates (DuckDB, GEOS, Arrow and Parquet until `59` and `60`) stay
listed by hand in `licences.toml`. The Python packages and their bundled components leave
`licences.toml` and `THIRD-PARTY-NOTICES.md`.

### Documents and comments

Topic documents name the native modules and the `citybake` commands where they named
Python modules and commands; a document that only described a Python module is folded into
the topic it served or removed. Reports are records of past runs: their text stays, and a
link to a removed file becomes plain text, so no link breaks. Code comments that say "as the
reference does" or name a removed file state the rule; comments that name a Python format
the files follow (float text as Python's `repr` writes it, `math.fsum`, `round`) keep naming
it, since the bytes follow that form.

### The owner's rules

`AGENTS.md` is updated as the owner ordered: "Python first" becomes Rust only, a bake
compared with the native baker's own earlier files; the cross-platform rule asks for crates
and libraries that build for Windows and Linux instead of wheels; the checks are the Rust
checks and the Node tests; `.venv/` leaves the install rule. The command reference that
`AGENTS.md` links follows.

## Risks / Trade-offs

- [A document keeps a Python command] → after the edit, tracked files outside
  `openspec/changes/archive/` and `docs/reports/` are searched for `python`, `.venv`,
  `pytest`, `ruff`, `pyright`, `src/`, `citymap.`, `citybake.`, `citybake_cli` and
  `citybake-rs`; each hit left is listed with its reason in `acceptance.md`.
- [The rename breaks a caller] → the DLL and its exports keep their names; the only callers
  of the program are the package, the Node tests, the scripts in `tools/` and the
  documents, all changed here.
- [The specs lose a rule in the restatement] → every scenario name is kept, and each
  restated requirement is checked against `docs/native.md` and the test suite's cases.
