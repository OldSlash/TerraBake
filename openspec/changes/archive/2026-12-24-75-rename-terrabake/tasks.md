# Tasks

## 1. Branch and reference

- [x] 1.1 Create `change/75-rename-terrabake` from `main` while no other change is in work; check
  that `git log -1` shows the tip of `main` and `git status` lists nothing but uncommitted OpenSpec
  changes.
- [x] 1.2 Bake the five test areas with terrain from their kept fetches with the program of before,
  in point mode and in grid mode, into `data/75/before/`. Verify that every command exits 0.

## 2. The code

- [x] 2.1 Rename the crates, programs and libraries in the manifests, the three lock files and the
  Rust code, with the environment variables, the name sent with requests and the temporary folders.
  Verify that the workspace, the reader and the client build with `--locked` and that no version in
  a lock file changed.
- [x] 2.2 Rename the C headers, function prefixes and the C# wrappers with the test programs in
  `native/tests/`. Verify with the tests of the C interface in `cargo test`, and that the managed
  programs of `docs/testing.md` build and pass.
- [x] 2.3 Rename the client, its launcher and its page's address. Verify that
  `TerraBake.exe --self-test` passes from a staged package in a folder of its own.
- [x] 2.4 Rename the viewer's title, bar, storage keys, the server's answer it looks for, and the
  tools' names. Verify with `node --test "viewer/**/*.test.mjs"`, and look at a picture of the page
  of maps, of a map and of the bake panel.
- [x] 2.5 Change the tool's name in baked files and record the fixtures of `testdata/` again; add one
  city file baked under the old name as a fixture that the reader and the viewer read. Verify by
  reading the difference of the recorded dumps and reports: names, sizes and hashes only.
- [x] 2.6 Rename the archives and what the scripts in `tools/` stage. Verify that the three archives
  are made as the documents say and that a search of their contents finds no old name.

## 3. The words

- [x] 3.1 Bring `README.md` to the new name with its one line, then the documents outside
  `docs/reports/`, the settings files' comments, `DATA-LICENSE.md`, `licences.toml` and
  `THIRD-PARTY-NOTICES.md`. Verify that every command shown in `README.md` runs as written.
- [x] 3.2 Replace the names in the main specs, rename the folder `citybake-cli` to `terrabake-cli`,
  and correct any open change. Verify with `openspec validate --all --strict` that nothing fails
  that did not fail before, and by reading the difference that only names changed.
- [x] 3.3 Bring `AGENTS.md`, the documents it names and the agents' own files to the new name.
  Verify by a search for the old names in them.
- [x] 3.4 Write the test against old names with its list of exceptions. Verify that it passes, and
  that it fails once with an old name put into a document.

## 4. Real data

- [x] 4.1 Move `data/baked/` to `data/baked-before/75-rename-terrabake/` and bake the areas of
  `areas/` and `data/areas-extra/` that lay in it again, with their terrain and joins; keep the old
  files until the owner accepts the change. Verify that every area opened before opens in the viewer.
- [x] 4.2 Bake the five test areas in both tile modes into `data/75/after/` and compare the canonical
  dump of every file with that of `data/75/before/`, the tool's name left out. Write the number of
  files and the bytes added per area into `acceptance.md`. Verify that nothing else differs.

## 5. Verification

- [x] 5.1 Run once, when the code is final, all the checks `AGENTS.md` names; all exit 0.
- [x] 5.2 List in `acceptance.md` what was not tested: at least the libraries inside a game engine,
  trade mark registers, and Linux (postponed by the project's rules).

## Workflow follow-up

- The owner renames the repository on GitHub; then set the new address of `origin`.
- The owner renames the project's folder and corrects the paths other projects hold to it.
