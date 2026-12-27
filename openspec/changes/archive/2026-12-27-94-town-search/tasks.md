# Tasks

## 1. Branch and the list

- [x] 1.1 Create `change/94-town-search` from `main`; check that `git log -1` shows the tip of `main` and
  `git status` lists nothing but uncommitted OpenSpec changes and the untracked files that were there before.
- [x] 1.2 `native/towns.rs`: read a ZIP with one deflated file (design, decision 3), the towns and the regions,
  with the checks of the spec. Verify with unit tests on archives the tests make: a good one, one cut off, one
  with a wrong CRC, one with two files, a page of HTML, a row with a latitude of 91, one without a name.
- [x] 1.3 `towns.toml` and `terrabake fetch-towns` beside `fetch-basemap` (`native/web/`, `native/lib.rs`), with the
  manifest of the spec. Verify with a test in `devkit/tests/network.rs` against a local server: the first
  fetch, a second without a request, `--force`, a failed second file, a failed renewal that leaves the old
  list, an unknown key; and in `devkit/tests/process.rs` that a second writer is refused.
- [x] 1.4 `docs/configuration.md`, `docs/packages.md`, `docs/data-layout.md`, `docs/native.md`, `native/USAGE.md`,
  `README.md` and the list of commands that `AGENTS.md` links name the command, its settings and its folder;
  `tools/package-native.ps1` copies `towns.toml`. Verify by the test of the commands in `native/tests.rs` with
  the new one in its list, and by running the documented command once against the real source.

## 2. The search

- [x] 2.1 Fold a name (design, decision 4). Verify with unit tests: every line of the table, a combining mark
  alone, hyphens and apostrophes, half a Korean syllable, kana that keep their marks.
- [x] 2.2 Find and order the towns (design, decision 5), by countries where they are given. Verify with a test on
  a small list with the cases of the spec: `bang`, `банг`, `バンコ`, `방콕`, `munch`, `san fr`, `bled`, `lodz`,
  `stoke on trent`, a place given up, a country without a region's name, at most eight.
- [x] 2.3 `GET /api/towns`, the list read at the first search and again after a new fetch; no list, and a
  damaged one, answered as the spec says. Verify with a test in `devkit/tests/runs.rs`.
- [x] 2.4 `fetch-towns` as a second step that runs alone, in the check, the run, its record and
  `GET /api/info`. Verify with tests beside those of the base map's run, which stay as they are.
- [x] 2.5 `docs/bake-server.md`: the route, the step, the list and how it is searched. Verify that every route
  and step the code knows stands there.

## 3. The field

- [x] 3.1 `viewer/towns.js`: from which letter on it asks, the name and the country typed, the text of a
  suggestion, two that read the same, the keys, an answer that comes late. Verify with
  `viewer/towns.test.mjs`, the country's name in English and in another language among the cases.
- [x] 3.2 The field and its list in `panel.js` and `panel.css`: mouse, finger and keyboard, the choice in Point,
  in World grid and for an area that is read only, the download where the list is missing, the credit with its
  links. Verify with 4.1.
- [x] 3.3 The new words in the 24 files under `viewer/words/`. Verify with `viewer/language.test.mjs`, and with
  `viewer/tools/check-words.mjs --pages panel` that they fit.
- [x] 3.4 `docs/viewer-panel.md` describes the field and its module; `DATA-LICENSE.md` says what the list is,
  its licence, and that nothing of it enters a baked file. Verify by reading both against the code.

## 4. In the browser

- [x] 4.1 A check in `viewer/tools/shoot-panel.mjs` (`--towns`) that types with real keys under the bake server:
  the scenarios of the spec for choosing, by mouse and by keyboard, in Point and in World grid, Escape, nothing
  found, a list missing and fetched by its button, the active line in the accessibility tree, and no request
  to another site for the search. Verify that it exits 0 and write its numbers into `acceptance.md`.
- [x] 4.2 Pictures of the open list in English, German, Japanese and Bulgarian at 1 280 x 800 and 375 x 812, of
  the field without a list and of "springfield". Open every one, write a row for each into `acceptance.md`:
  nothing cut off, nothing covered, names and countries readable.
- [x] 4.3 On the real list, write into `acceptance.md`: the towns and countries found, the time of the first
  search and of the next ones, the memory of the server before and after, and the order for the texts of the
  spec. Verify that every country code of the source has a town that is found by its name.
- [x] 4.4 In the desktop client: fetch the list by its button, find a town and choose it. Verify that the point
  and the map follow.

## 5. The world grid beside a grid of another edge

- [x] 5.1 The folder of the world grid (design, decision 10) and the reason shown in the panel. Verify with a test in
  `devkit/tests/runs.rs`, and in the browser on `data/baked` with its 1 km grid: a stroke of the left button at
  some 40 km across selects squares; a folder named by hand that differs is told with its reason.

## 6. Verification

- [x] 6.1 Run once, when the code is final, the checks `AGENTS.md` names for `native/`, `devkit/` and `viewer/`;
  they exit 0. No bake is compared: no code of the fetch of map data, the bake or a file format is touched.
- [x] 6.2 List in `acceptance.md` what was not tested: at least other browsers than the one the tools start, a
  real telephone, a real screen reader, words read by people who grew up with the languages, and Linux.

## Workflow follow-up

- Commit, merge and archive when the owner says so.
