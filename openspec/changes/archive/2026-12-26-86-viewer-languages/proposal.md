# Proposal

## Why

The viewer, its list of maps and the bake panel speak English alone. A website that shows maps in the
viewer stands in 22 languages already, and the buttons over the map are English in all of them; whoever
runs the program on their own computer has no choice either.

The problems this solves:

- There is no way to tell the viewer a language, neither from the page that opens it nor by hand.
- The words stand in the code: a translation would mean editing modules, and some are put together from
  pieces ("Roads" + " & " + "Rail" + ": which are drawn") that no other language can follow.
- The server answers a refusal with a finished English sentence, which no page can put into another language,
  and finds the settings a refusal is about by searching that sentence for their names.

## What Changes

- The interface in 24 languages: the 22 of the website (English, Bulgarian, Croatian, Czech, Danish,
  Dutch, Finnish, French, German, Greek, Hungarian, Italian, Polish, Portuguese, Romanian, Slovak,
  Spanish, Swedish, Brazilian Portuguese, Traditional Chinese, Japanese, Korean), Simplified Chinese and
  Russian.
- Every word of the interface comes from a JSON file, one for each language, beside the viewer. Another
  language is another file and a line in the list of languages; no code changes.
- **On one's own computer** (`terrabake serve` and the desktop client): a button with a globe on the list
  of maps, in the bake panel and over a map. What is chosen there is kept in a JSON file in the data
  folder. Before anything is chosen, the language is the browser's or the system's own.
- **Opened by another page**: `&lang=de` in the address gives the language. Then there is no language
  button, and no setting is read or written. A language the viewer does not have gives English, without
  an error.
- Translated are: the bar over a map with its sheets and hints, the names of the road and rail classes, the
  list of maps, loading, the whole bake panel with the help of every setting, and the errors: what a person
  typed, chose or dropped, a wrong address, maps, folders and terrain that cannot be read or do not belong
  together, and every refusal of the server.
- **BREAKING** for whoever reads the API: a refusal is a code with its values and the settings it is about, and no
  longer a sentence. The page words it. The command line and the logs say what they said before, in English.
- In English stay the logs and what the commands print, the names of settings, files and steps, and the inner
  reason why a file is damaged or the system refused something. Over such a reason stands a sentence in the
  chosen language.
- Pictures taken with `&still=1` stay English unless the address names a language, so that the tools
  that compare pictures see no difference between computers.

Out of scope: the bake, the fetch, the file formats and the command line; languages written from right to
left; the six official languages of the European Union the website does not have either (Estonian, Irish,
Latvian, Lithuanian, Maltese, Slovenian); names of places on the maps and credit lines; the message box
of the desktop client when it cannot start; the documents; the website itself.

## Capabilities

### New Capabilities

- `viewer-languages`: the languages of the viewer, where their words stand, how the language of a page is
  found, chosen and kept, and what holds the translations whole and in their places

### Modified Capabilities

- `bake-server`: a refusal is a code with values, not a sentence; the settings of the viewer that are kept on
  this computer are read and written through the API; the check gives the figures of the size warning
- `bake-panel`: the size warning and the server's refusals are worded by the page, in its language

## Impact

- `viewer/`: a new folder `words/` with the JSON files; a new module that finds the language and gives the
  words; every module that writes on the page (`controls.js`, `maps.js`, `shell.js`, `panel.js`,
  `form.js`, `point.js`, `area.js`, `files.js`, `glb.js`, `motion.js`, `main.js`, `folders.js`,
  `index.html`), the styles where longer words need room, and the tests.
- `native/panel.rs` and `native/panel/`, `native/settings.rs`, `native/areas.rs`, `native/estimate.rs`: the codes of the
  refusals, one address of the API and the figures of the warning. The checks refuse what they refused, with the
  same words on the command line; nothing that a bake writes changes.
- A new file `viewer.json` in the data folder, made when a language is chosen.
- A new tool in `viewer/tools/` that looks for words that do not fit; the package scripts take the new
  folder along.
- Documents: `docs/viewer.md`, `docs/viewer-panel.md`, `docs/bake-server.md`, `docs/configuration.md`,
  `docs/testing.md`.
- No new dependency, no change of a version, no request to another site. A page loads one more small file:
  the words of its language.
