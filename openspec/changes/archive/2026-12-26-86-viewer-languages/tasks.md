# Tasks

## 1. Branch and the way to the words

- [x] 1.1 Create `change/86-viewer-languages` from `main`; check that `git log -1` shows the tip of `main` and
  `git status` lists nothing but uncommitted OpenSpec changes.
- [x] 1.2 `viewer/language.js` and `viewer/words/languages.json`: find the language, load its words, `say` with values and
  plural forms, numbers (design, decisions 1 to 3 and 9). Verify with `viewer/language.test.mjs`: every scenario of the
  spec about the address, the browser's languages and `still=1`; regional forms of Chinese and Portuguese; an unknown and
  a damaged choice; a failed load.
- [x] 1.3 `index.html` asks for the words at its head and lists the new module. Verify with `preload.test.mjs`, and in the
  browser that the backdrop of a map stands in the first frame.

## 2. The words out of the code

- [x] 2.1 `words/en.json` with the texts of the bar, the list of maps, loading, GLBs and files; `controls.js`, `maps.js`,
  `shell.js`, `folders.js`, `motion.js`, `glb.js`, `files.js`, `params.js`, `tiles.js`, `source.js` and `main.js` take them from
  there, errors included, with the translated sentence over a reader's reason. Verify that the tests pass and that the pages read in English as before.
- [x] 2.2 The same for `panel.js`, `form.js`, `point.js`, `area.js`, `regions.js` and `world.js`, with the help of the settings, the
  options and the rules by their paths. Verify with the tests, and with one that holds the help equal to
  `testdata/viewer/settings.json`.
- [x] 2.3 A test that finds English left in the code: texts written on the page by the modules above that do not go through
  `say`. Verify that it fails on a text put there on purpose.
- [x] 2.4 `lang` carried on by every link of the page. Verify with tests of the builders of addresses, and in the browser from the
  list to a map and back, and to the panel.

## 3. The choice

- [x] 3.1 `GET` and `PUT /api/viewer` in `native/panel.rs`, and the figures of the size warning in the check. Verify with tests
  of the native panel for each scenario of the `bake-server` delta, and that the recorded outputs of the bakes are untouched
  in git.
- [x] 3.2 Refusals as codes (design, decision 8): the error type, every place that can refuse a request of the API with its code,
  values and paths, the page's texts for them. Verify with tests: each scenario of the modified requirement; every code has a text
  with exactly its values; the sentences on the command line are as before (the tests of the settings hold them).
- [x] 3.3 The button in the top bar and over a map, kept through the API or in the browser; the bar over a map made anew in the
  new language; the question in the panel. Verify in the browser: each scenario of the spec, under `terrabake serve`, under a
  static file server, and with `lang` (no button, `data/viewer.json` unchanged).
- [x] 3.4 The size warning and the warning about extras worded by the page. Verify with a test against the line in the same answer.

## 4. The translations

- [x] 4.1 The 23 other languages in `viewer/words/`, saved one by one. Verify with a test for whole translations: keys, names in
  braces, plural forms, nothing empty.
- [x] 4.2 Read each file once more against English for meaning in its place (a button, a state, a hint), for one word for one thing
  throughout, and for the words the website uses for the same things. Verify that every correction is in the files.

## 5. In their places

- [x] 5.1 `viewer/tools/check-words.mjs` (design, decision 10) with tests of its measuring. Verify that it finds a text made too long on
  purpose, and one laid over another.
- [x] 5.2 Run it over 24 languages at 375, 768, 1280 and 1920 px, and the panel also at 800 × 540: the list, a map with terrain,
  water, snow and roads with each sheet open, the panel with every fold open and with a run shown. Mend the styles or the
  words until it finds nothing.
- [x] 5.3 Open the pictures named in decision 10 and write a row for each into `acceptance.md`: nothing cut off, nothing over another,
  the right letters for Japanese and both kinds of Chinese.
- [x] 5.4 Compare the named views with `?still=1` before and after, in a browser set to German: no pixel differs. Compare the time
  until Tokyo is ready before and after, five times each; more than 50 ms longer in the median is mended.

## 6. Documents and packages

- [x] 6.1 `docs/viewer.md` (the languages, `lang`, how to add a language or change a text), `docs/viewer-panel.md`,
  `docs/bake-server.md`, `docs/configuration.md` (`data/viewer.json`), `docs/testing.md` (the tool). Verify that no document still
  describes a text as part of the code.
- [x] 6.2 `tools/package-desktop.ps1` checks for the words. Verify by staging the desktop package once, running its hidden check, and
  choosing a language in its window that is still there after a new start.

## 7. Verification

- [x] 7.1 Run once, when the code is final: `cargo fmt --check`, clippy, the tests of the native crate, those of
  `devkit/` that call the API, and `node --test "viewer/**/*.test.mjs"`; all exit 0. The baking cases, the reader and the GLB export are not
  due: no code that computes or writes a baked file is touched, which the diff shows.
- [x] 7.2 List in `acceptance.md` what was not tested: at least readers who grew up with the languages, other browsers than the one the
  tools start, a real telephone, screen readers, and Linux.
