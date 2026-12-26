# Design

## Context

See proposal.md for the reason. What shapes the approach:

- The viewer has no build step: static modules, loaded together by a list in `index.html`, so that a map is on the
  screen soon. `LOOKS`, `FLOWS`, the road names and the layer names of a GLB are constants made when a module is
  read, before any file could have come.
- The pure modules (`point.js`, `form.js`, `area.js`, `files.js`) word their own errors and are tested under Node,
  with tests that look at the English text.
- The bar over a map holds up to seven tools in one row on a telephone, some 50 px each at 375 px (from
  `controls.css`: 8 px of padding on both sides, equal shares).
- The page cannot write a file. `terrabake serve` and the desktop client answer the same API from the same code
  (`Api::respond` in `native/panel.rs`), and write under the data folder only.
- Counted in the code: about 45 texts in `controls.js`, 25 in the list of maps, 130 in `panel.js`, 50 messages in the
  pure modules, 20 elsewhere, and 100 of the server's description (81 settings, 11 options, 8 rules; 4 296
  characters of help). About 370 in all, an estimate until the English file is written.

## Goals / Non-Goals

**Goals:** the map as soon on the screen as before; a translation that cannot lose a text unnoticed; the website able
to hand over a language with one parameter.

**Non-Goals:** a library for translations; words of the command line and the logs.

## Decisions

### 1. One flat JSON file for each language, in `viewer/words/`

`words/<code>.json` maps a key to a text: `"map.snow.above": "Snow above"`. A value put into a text stands in braces
(`{count}`); a text that depends on a number is an object by plural form (`one`, `few`, `many`, `other`), chosen with
the browser's own `Intl.PluralRules`. `words/languages.json` maps the codes to the names of the languages in
themselves, in the order they are offered. The codes are those of the website, read in its list: `de`, `pt`, `pt-BR`,
`zh-Hant` and so on, with `zh-Hans` and `ru` added.

Sentences are whole. "Roads", "Rail" and "Roads & Rail: which are drawn" are texts of their own, since the pieces cannot
be put together in the other languages.

Considered: JSON imported as a module (a browser that does not know import attributes would then load nothing at
all of the viewer); English in the code with translations beside it (two places for one text, and the owner wants
the words out of the code).

### 2. The words are asked for before the modules

The script at the head of `index.html` asks for them beside the map's files, through the same `window.early` that the
map's files use. With `lang` in the address that is one request at once; without it the kept choice is asked for
first. A new module `language.js` finds the language, waits for the words and gives `say(key, values)`; the list and the panel
wait for it. A map does not: `terrabake serve` answers one request after another, and with the map's file asked for and
not yet read it sends no words (seen: the page stood still). The backdrop stands in the first frame, its line of text empty
until the words are there, and the map's file is read meanwhile. A text asked for before the words are there, an error for
one, keeps its key and values and is worded when it is told.

Constants with words become keys, and the words are looked up when a control is made. If the words cannot be loaded,
English is tried; if that fails too, the page says so and opens the map all the same.

Threads get no words: none of their modules writes on the page, and what goes wrong in one reaches the page as key and values.

### 3. Which language

`lang` of the address, else (with `still=1`) English, else the kept choice, else `navigator.languages`, else English. A
code is matched whole first, then by its first part. Chinese is matched by script: `zh-Hant`, `zh-TW`, `zh-HK` and
`zh-MO` are Traditional, every other `zh` Simplified. `params.js` refuses wrong values of other parameters with an
error; not here, because a page that hands over a language must never lose the map by it.

`still=1` is English because its pictures hold the counters, are compared pixel by pixel, and the browser the tools
start takes its languages from the system (read in `tools/shoot.mjs`: no language is given to it).

### 4. `lang` in the address is the switch for the button

One parameter does both: whoever hands over the language owns the choice. A second one that only hides the button was
considered; a page that wants it hidden has a language to give, so it would never be used alone.

The builders of addresses (`mapAddress`, `listAddress`, `panelSearch`, and the places in `main.js`, `maps.js` and
`shell.js` that write an address by hand) make the query anew each time, and would lose `lang`. They pass through one
function that carries it on.

### 5. The choice is kept in `data/viewer.json`, through the API

`GET` and `PUT /api/viewer` read and write `{"language": "ko"}`, written through a temporary file as the server writes
areas and presets. `viewer/settings.json` was considered: it is a file of the repository and of the package, so a choice
would show as a change in git and be lost with the next package, and the server writes under the data folder only.
Without the API the browser's own storage keeps it, as it keeps the last look.

The server does not know the languages: it takes any short code, and the page passes over one it does not have. So a new
language needs no new program.

### 6. The button is a list of the browser's own

A globe, and beside it the name of the language where there is room, over a `<select>` with the names. The browser's own
list opens inside the window at every size, works by touch and keyboard, and needs no code that places it. In the bar at
the top of the list and of the panel it stands at the right; over a map in the upper right corner, "New area here" to
its left. No flags: Portuguese, Chinese and English have several.

Over a map the bar is made anew with the new words and set as it was; the map is not touched, because loading a large one
again takes seconds and a dropped file could not be found again. The list and the panel are loaded anew, which their
addresses allow. What the address of the panel does not hold (changed settings, painted tiles) would be lost, so it asks
first.

### 7. Texts of the server

- The help of a setting, an option and a rule: the page has a text for each by its path (`help.bake.tiles.margin_m`), and
  shows the server's own where it has none. A test holds the English texts equal to `testdata/viewer/settings.json`, the
  server's recorded answer, so a changed help is noticed.
- The size warning is one finished English line. The check gives its figures in its place, from the same estimate, and the
  page words them; the commands print the line as before. Taking the numbers out of the line with a pattern was considered: it would break with the wording.
- States of a run (`done`, `failed`, …) are words of the page; the steps are the names of commands and stay.

### 8. Refusals are codes

The server answers `{"code": "margin", "values": {"margin": 2000, "reach": 1400, "held": 200}, "paths": [...]}`, and the page has the
text `refusal.margin`. In the Rust code a refusal is an error of its own type, which holds the status, the code, the values, the
paths and the English sentence. The command line and the logs print the sentence, as before; the API gives everything but the
sentence. It goes through the layers as any other error does, so a check in `settings.rs` stays one check for both.

Read in the code: some 150 places can refuse a request. They come down to far fewer codes: what a person can put right has a code of
its own; a request the page never makes (an unknown field, a list in the place of a number) shares `request`. What comes from the
system or a library (a full disk, a locked file) is `internal` with its reason, since such a text cannot be translated and without it
nobody could find the cause.

The paths stand in the refusal. Today they are found by searching the sentence for the names of all settings, which ties the panel to
the English words. A test lists every code with its values and holds them against `words/en.json`, so that a code without a text fails.

Considered: the sentence beside the code (the page would go on showing it wherever a text is missing, and nobody would notice); codes
made from the sentence by patterns (breaks with the wording).

What a step of a run says when it fails is the output of a command, kept in the run's record beside its log, and stays English; the panel
says in its own language which step failed.

Errors of the viewer are told the same way: the modules that find them give a key and values. The checks of the file readers, some 200
sentences about the inside of a file, share one text, "the file is damaged or is no map", with the reader's reason under it.

### 9. Numbers and units

Numbers are written with `Intl.NumberFormat` in the page's language; English keeps the forms it has now. Fields that are typed
into keep the decimal point, because the server and the area files take it. Units with a form of their own in a language are
texts (`{n} km`). Coordinates keep N, E, S and W: O is east in German and west in French.

### 10. Fitting

For the tools of the bar a translation takes the short usual word, which fits 50 px; the hint on the button has the full one.
Elsewhere the boxes give way: the fills of the world grid take two rows where they need them, the counters stand under the
buttons on a narrow window, and there the button of the languages is the globe alone.

A tool `viewer/tools/check-words.mjs` opens the pages in the installed browser as the other picture tools do, and for every
language and width finds texts wider or higher than their box or broken inside a word, boxes that overlap and controls outside
the window. It takes pictures too. It measures all 24 languages in five windows; the pictures of the longest and of the widest letters (German,
Finnish, Greek, Hungarian, Russian, Japanese, Traditional Chinese) are looked at one by one, and of every other language one
map and one panel.

### 11. Tests that look at English

The tests of the pure modules load `words/en.json` from the disk through one small helper. Under Node without words `say`
gives the key, so a test that forgets the helper fails visibly.

## Risks / Trade-offs

- [Nobody who grew up with these languages has read the translations] → said in the report; a correction is one line in one file.
- [A changed English text leaves the others behind] → no test can tell; `docs/viewer.md` says to change all of them.
- [One more request before the bar is there] → asked for beside the map, a few KB; the time until the map is ready is measured
  before and after on Tokyo.
- [A website that shows the viewer without `lang` gets the button] → it has to pass `lang`; said in `docs/viewer.md`.
- [The desktop client's own check reads the page] → it finds controls by their place and id, not by their words; it is run once.
