# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/18-terrain-file`. Changes 16 and 17 are not merged yet,
  so the branch starts from `change/17-credit-and-notice`, stacked as 17 was on 16; verify
  `git log -1` shows the tip of `change/17-credit-and-notice` and `git status` lists
  nothing changed besides the OpenSpec changes not yet committed.

## 2. Dependency and probe

- [x] 2.1 Ask the owner to approve Pillow 13.0.0 (licence MIT-CMU) as a runtime dependency of
  the command line and MIT-CMU in the allowed licences; stop here until the answer; verify
  the answer and its date are recorded in `acceptance.md`.
- [x] 2.2 Pin Pillow in `pyproject.toml`, install it into `.venv/`, rewrite
  `requirements-lock.txt`, add MIT-CMU to the allowed list in `licences.toml`, list every
  library named in the licence file of the installed wheel with its licence and reason,
  and add them to `THIRD-PARTY-NOTICES.md`; stop and ask the owner if any is offered only
  under a copyleft licence; verify the scenarios "The image decoder passes" and "Bundled
  libraries listed".
- [x] 2.3 Probe on real data into `data/raw/_probe/terrain/`: read GSI's terms of use for the
  tile service; fetch a few tiles of every GSI level over Tokyo, Osaka and Kamikōchi and a
  few Mapterhorn tiles over Boston and Bangkok, and the coverage index; decode them and
  confirm GSI's formula and no-data value, Terrarium's formula, that heights over flat
  water are constant in the WebP tiles, the zooms present, and the coverage index's
  source ids over each of the five boxes; verify the findings, with date and area, are in
  `acceptance.md` and the facts the code relies on are in the facts section of
  `AGENTS.md`.

## 3. Terrain file format

- [x] 3.1 Write the terrain format in `citymap` (types, writer, reader with the footer checks
  shared with the city file, canonical dump); verify with tests the scenarios "Header
  read", "Grid over a 10 km box", "Height read back", "Last block narrower", "Decoding a
  block", "Point over the sea", "Point counts add up", "Source index out of range" and
  "Damaged block found".
- [x] 3.2 Add golden terrain files with hand-written dumps to `testdata/golden/`: one
  assembled byte by byte from the spec without the writer, one written by the writer
  covering every header field, a negative height, a point of source 0, two sources and a
  narrower last block; derive the damaged variants; verify "Golden terrain file reads as
  written", "Truncated terrain file" and that a change of the writer's bytes fails a test.
- [x] 3.3 Write `viewer/terrain.js` from the spec and let `viewer/tools/dump.mjs`, `citybake
  dump` and `citybake stats` recognise terrain files by their header key; extend
  `tests/test_conformance.py` to terrain files; verify "Terrain file read under Node",
  "Damaged terrain file", "Same dump from both readers" and "Baked terrain files checked"
  with `pytest` and `node --test`.
- [x] 3.4 Describe the terrain file in the format, library and testing sections of
  `docs/ARCHITECTURE.md`; verify it links only to files in git.

## 4. Terrain fetch

- [x] 4.1 Add `terrain.toml` (providers with coverage boxes, addresses, levels and zooms; grid
  settings; requests at a time) and its checks; verify "Unknown key" and a refused
  negative spacing.
- [x] 4.2 Add `citybake fetch-terrain` with the choice of provider by box, the partial folder,
  the manifest and retries with `[retries]` of `fetch.toml`; test against a local HTTP
  server started by the tests on 127.0.0.1 with synthetic tiles; verify "Area in Japan",
  "Area outside Japan", "No provider covers the box", "Manifest matches the files",
  "Failure halfway", "Server busy once" and "Request headers".
- [x] 4.3 Fetch GSI's levels with 404 recorded as absent; verify "Level absent over the box"
  on the local server.
- [x] 4.4 Fetch Mapterhorn's tiles with the coarser tile on 404, and read the coverage index
  with the project's PMTiles reader; verify "Only a coarse source over the area" and
  "Sources over Boston" on a coverage index the test builds.
- [x] 4.5 Describe the terrain fetch in the fetch and configuration sections of
  `docs/ARCHITECTURE.md` and add the command to `AGENTS.md`; verify the documented
  command's `--help` matches.

## 5. Terrain bake

- [x] 5.1 Add `src/citybake_cli/terrain_sources.toml` with GSI's levels and the Mapterhorn
  sources the probe found over the five boxes, each with credit, licence, kind, datum and
  the page it follows; verify "Unknown elevation source stops the terrain bake" ("New
  source in Mapterhorn") and "Tokyo's credit".
- [x] 5.2 Decode the stored tiles with Pillow in the command line and build the grid in
  `citybake` (back to longitude and latitude, Web Mercator pixels, bilinear over four
  pixels with data, levels in order, rounding halves away from zero, source per point);
  verify "Gap in the finest level", "Pixels decoded by the provider's rule" and "Harbour
  water" on synthetic tiles.
- [x] 5.3 Add `citybake bake-terrain` writing the terrain file, notice and report; verify
  "Tile changed after the fetch", "No terrain fetched", "Spacing that does not divide the
  block", "Counts add up", "Terrain notice complete", "Bangkok's surface model marked" (on
  a synthetic manifest) and "Two bakes".
- [x] 5.4 Describe the terrain bake in the bake section of `docs/ARCHITECTURE.md` with its
  decisions in the table, state terrain files in `DATA-LICENSE.md`, and add the command to
  `AGENTS.md`; verify "Statement covers terrain" and that the docs link only to files in
  git.

## 6. Terrain of the five areas

- [x] 6.1 Run `citybake fetch-terrain --all`; verify each area's folder and manifest, and
  record per area the provider, tiles stored and absent per level and zoom, bytes, time
  and retries in `acceptance.md`.
- [x] 6.2 Run `citybake bake-terrain --all`; verify the conformance check on every terrain
  file, and record per area the sources and their points, points without data, lowest and
  highest height, the file size at 5 m, the sizes at 2 m and 10 m, and on Tokyo and
  Kamikōchi the size with and without row differences; if the differences do not make
  the file smaller, revise the format spec with the owner before going on.

## 7. Viewer

- [x] 7.1 Parse `?terrain=` and `?terrainstep=` and add the terrain switch; verify with
  `node --test` the parsing of both and the refusal of a step that is not a multiple of
  the file's spacing.
- [x] 7.2 Load the terrain file and compare `origin`, `m_per_degree` and `box` with the city
  file; verify "Terrain file missing" and "Terrain of another area" in the page and the
  matching rule with `node --test`.
- [x] 7.3 Build the ground mesh from the grid and write the pure function that cuts flat
  triangles along it; verify with `node --test` that every output vertex lies on the
  ground surface, that the cut keeps each triangle's area, and "River on a slope" on a
  synthetic slope.
- [x] 7.4 Stand buildings, walls, trees and piers on the ground and give raised and sunken
  runs their straight base; verify with `node --test` "Building on a slope" and "Bridge
  over a valley".
- [x] 7.5 Put view and camera targets on the ground; verify "View in the mountains" with
  `node --test` on the camera placement.
- [x] 7.6 Add `--terrain` to `viewer/tools/shoot.mjs` and the terrain file's SHA-256 to
  `shots.json`; verify with `node --test` the option parsing and the URL it builds.
- [x] 7.7 Describe the drape in the viewer section of `docs/ARCHITECTURE.md` with its
  decisions in the table, and the shooting command in `AGENTS.md`; verify the docs link
  only to files in git.

## 8. Pictures

- [x] 8.1 Shoot every view without terrain with `--compare data/screens/accepted/15`;
  verify "Flat views unchanged" and "No terrain asked for".
- [x] 8.2 Shoot every view with `--terrain --run 18/terrain`; look at every picture and judge
  it against the general checks and the terrain items; verify one row per view in
  `acceptance.md` and the per-area figures of "Record complete".
- [x] 8.3 Change the drape only where pictures ask for it, re-shoot until every view passes or
  is a recorded known issue, and copy the accepted terrain images to
  `data/screens/accepted/18/`; verify one image per view.

## 9. Verification

- [x] 9.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 9.2 List in `acceptance.md` what was not tested (at least: Linux; providers other than
  GSI and Mapterhorn; areas whose box crosses a provider's edge; the Survey Act reading
  beyond GSI's tile list; vertical datums compared against each other).

## 10. Tunnel mouths as anchors (update of 2026-11-24)

- [x] 10.1 Anchor road and rail bases at tunnel mouths, take a part's ends as anchors only
  outside a tunnel, hold the outermost anchor's height beyond it and fall back to the ends
  when a part has none; verify with `node --test` "Line cut at the map's edge inside a
  tunnel" and that "Bridge over a valley" still passes.
- [x] 10.2 Update the drape's base rule in the viewer section and the decisions table of
  `docs/ARCHITECTURE.md`; verify the docs link only to files in git.
- [x] 10.3 Shoot every view with `--terrain --compare data/screens/accepted/18`; look at every
  view that differs, judge it as in 8.2, and look at the Shinkansen at Shin-Kobe in a
  local bake of Kobe; record both in `acceptance.md` and copy the accepted images.
- [x] 10.4 Run the five checks of 9.1 again and record them in `acceptance.md`.

## Workflow follow-up

- The owner looks at the screenshots before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/18-terrain-file` into `main`.
