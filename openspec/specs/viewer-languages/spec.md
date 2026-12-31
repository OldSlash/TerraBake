# viewer-languages Specification

## Purpose

The languages of the viewer and its bake panel: which there are, where their words stand, how a page finds its language, how a person chooses one, and what keeps the translations whole and in their places.

## Requirements

### Requirement: Languages of the interface

The viewer SHALL offer its interface in English, Bulgarian, Croatian, Czech, Danish, Dutch, Finnish, French,
German, Greek, Hungarian, Italian, Polish, Portuguese, Romanian, Russian, Slovak, Spanish, Swedish, Brazilian
Portuguese, Simplified Chinese, Traditional Chinese, Japanese, Korean and Thai.

#### Scenario: Map in German

- **WHEN** a map is opened in German
- **THEN** the bar over it, its sheets and hints, the names of the road classes, the way back and the text
  shown while it loads are German, and the page's `lang` is `de`

#### Scenario: Bake panel in Japanese

- **WHEN** the bake panel is opened in Japanese
- **THEN** its buttons, labels, hints, states of a run and the help of every setting are Japanese

### Requirement: Words in files of their own

Every text of the interface SHALL come from a JSON file, one for each language, and the languages with the
names they have in themselves from another. A page SHALL load the words of its own language alone.

#### Scenario: A word corrected

- **WHEN** a text in the German file is changed and the page loaded again in German
- **THEN** the new text stands on the page, with no other file changed

#### Scenario: A language added

- **WHEN** a whole file of words and its line in the list of languages are added
- **THEN** the language can be chosen and given in the address, with no code changed

### Requirement: Language from the address

`lang` in the address SHALL give the language of the page, whatever is set or kept elsewhere, in upper or lower
case. A language the viewer does not have SHALL give English without an error. The links of the page to maps,
folders and the bake panel SHALL carry `lang` on.

#### Scenario: Opened by a website

- **WHEN** a page opens the viewer with `&lang=pt-BR`
- **THEN** the interface is in Brazilian Portuguese, also where the browser asks for German

#### Scenario: Regional form

- **WHEN** the address holds `&lang=de-AT`, `&lang=zh-TW` or `&lang=zh-CN`
- **THEN** the page is in German, in Traditional Chinese or in Simplified Chinese

#### Scenario: Unknown language

- **WHEN** the address holds `&lang=xx`
- **THEN** the page is English, no error is shown, and the map opens

#### Scenario: From the list to a map

- **WHEN** the list of maps is open with `lang=fr` and a map is opened from it, and then left again
- **THEN** the map and the list are French, and both addresses hold `lang=fr`

### Requirement: No language setting with the address

With `lang` in the address the page SHALL show no button for the language and SHALL neither read nor write a
kept choice.

#### Scenario: Another language was chosen before

- **WHEN** Polish is kept on this computer and a map is opened with `&lang=it`
- **THEN** the page is Italian, shows no language button, and Polish is still kept afterwards

### Requirement: Language found by itself

Without `lang` the page SHALL take the language kept on this computer, or else the first of the browser's
languages that the viewer has, or else English.

#### Scenario: First start

- **WHEN** nothing was chosen yet and the browser asks for Hungarian before English
- **THEN** the page is Hungarian

#### Scenario: Nothing fits

- **WHEN** nothing was chosen and the browser asks for Icelandic alone
- **THEN** the page is English

### Requirement: Language chosen on the page

Without `lang` the list of maps, the bake panel and a map SHALL each have a button that offers every language
by the name it has in itself. What is chosen SHALL apply at once and to every page opened later.

#### Scenario: Chosen over a map

- **WHEN** another language is chosen while a map is open
- **THEN** the interface changes to it, and the map stays as it is: it is not loaded again, and the camera, the
  look and what is switched on or off stay

#### Scenario: Unsaved work in the panel

- **WHEN** another language is chosen in the bake panel while settings or tiles are changed and not yet used
- **THEN** the panel asks first, and without a yes nothing changes

### Requirement: Choice kept in a JSON file

Under `terrabake serve` and in the desktop client the chosen language SHALL be kept in a JSON file in the data
folder. Under a server that cannot keep it, it SHALL be kept in the browser.

#### Scenario: Started again

- **WHEN** Korean is chosen, the program closed and started again, also with another browser
- **THEN** the page is Korean, and `data/viewer.json` holds `"language": "ko"`

#### Scenario: Static file server

- **WHEN** a language is chosen under a static file server without `/api/`
- **THEN** it holds for later pages in the same browser, and no error is shown

#### Scenario: Damaged file

- **WHEN** `data/viewer.json` is no JSON or names a language the viewer does not have
- **THEN** the language is found as if nothing had been chosen, and the page works

### Requirement: Pictures independent of the computer

With `?still=1` the page SHALL be English unless `lang` is given, and SHALL show no language button.

#### Scenario: Picture on a German computer

- **WHEN** a named view is shot with `?still=1` in a browser set to German
- **THEN** no pixel differs from the picture of the same view in a browser set to English

### Requirement: Messages in the language of the page

Every error SHALL be told in the language of the page: what a person typed, chose or dropped, a wrong address, what
cannot be read or does not belong together, and every refusal of the server. The inner reason why a file is damaged, or
why the system refused something, SHALL be shown as it is under such a sentence.

#### Scenario: Latitude out of range

- **WHEN** 95 is typed as latitude in the Spanish panel
- **THEN** the field says in Spanish that it lies outside −90 to 90

#### Scenario: Refusal of the server

- **WHEN** the margin is set too small in the Polish panel and the run is checked
- **THEN** the fields it is about say in Polish what the margin has to cover, with the three values

#### Scenario: Folder that cannot be reached

- **WHEN** the list is opened in Korean with a folder on a server that does not answer
- **THEN** the page says so in Korean, naming the folder

#### Scenario: Damaged map

- **WHEN** a city file with a damaged row group is opened in French
- **THEN** the page says in French that the map cannot be opened, with the reader's reason in English under it,
  and `window.viewerState.error` holds that reason unchanged

### Requirement: Whole translations

The tests SHALL fail when a language lacks a text, has one that English does not have, has an empty one, lacks a
name or number put into one, or lacks a plural form its language needs, and SHALL name the language and the
text. They SHALL fail when a setting, an option or a rule of the bake or a code of the server has no text.

#### Scenario: A lost number

- **WHEN** a translation of "{count} tiles" has no `{count}`
- **THEN** the tests fail naming the language and the text

#### Scenario: A new setting

- **WHEN** a setting is added to the description the server gives and no words are added for it
- **THEN** the tests fail naming the setting, and the panel shows the server's own help for it meanwhile

### Requirement: Words in their places

In every language no text SHALL be cut off, reach out of its button or box, or lie over another, and no control
SHALL leave the window. This is measured by a tool on the list of maps, a map with each of its sheets open and
the bake panel, in windows 375, 768, 1280 and 1920 pixels wide.

#### Scenario: Longest words on a telephone

- **WHEN** a map with terrain, water, snow and roads is opened 375 pixels wide in each of the languages
- **THEN** every tool of the bar has its whole name inside its button, and the tool that measures finds nothing

#### Scenario: Smallest window of the desktop client

- **WHEN** the bake panel is opened at 800 × 540 in each of the languages
- **THEN** every button of the panel can be reached and read
