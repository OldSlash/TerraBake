# Acceptance

Seen and measured on this machine (Windows 11, the installed Chromium-based browser without a window), under
`terrabake serve`.

## Words in their places (5.2)

`node viewer/tools/check-words.mjs`: 24 languages in windows 375 × 812, 768 × 1024, 800 × 540, 1280 × 800 and
1920 × 1080; the list, Kamikochi with terrain and Boston's tile set with each of their sheets, the panel with every fold
and setting open, a run shown, the check, a refusal, each kind of outline and the world grid. 1800 pages, no fault in the
last run. What it found on the way and what was done:

| Found | Mended by |
|---|---|
| Counters under the buttons of the corner at 375 px, in every language | the counters stand below them |
| Two buttons of the languages, one over the other, on the list | one alone |
| Hint of the field for a pasted point longer than the field, in every language | it stands under the field |
| The table of a run's steps broke words | its columns take their width from the words |
| Fills of the world grid and marks on the settings broke words (Finnish, Hungarian, Greek, Bulgarian, Russian) | they take a second line |
| The bar at the top wider than 375 px (Hungarian) | the globe alone there |
| Names of tools too wide for 50 px, or read as one word with the next (Hungarian, Greek, Spanish, both Portuguese, Bulgarian) | shorter words |

## Pictures looked at (5.3)

Nothing cut off, nothing over another, the right letters. A sheet is caught while it fades in on some of them.

| Language | Pages |
|---|---|
| German | list, map with snow and roads, tile set, panel, settings, world grid, refusal |
| Finnish | list, map with roads, refusal at 375 px |
| Greek | map, world grid at 375 px; panel and refusal at 800 × 540; settings with marks |
| Hungarian | list, map with water, check at 375 px; world grid at 800 × 540 |
| Russian | list, map, water, roads, box at 375 px; map with roads and settings at 1280 px |
| Japanese | list, roads, settings at 375 px; snow and world grid at 1280 px |
| Traditional Chinese | water and world grid at 375 px; polygon at 800 × 540 |
| Simplified Chinese | list and box at 1280 px; roads at 375 px; refusal at 800 × 540 |
| Korean | panel, refusal and tile set with roads at 800 × 540; roads at 375 px |
| Bulgarian | map with roads at 375 px |
| English, Croatian, Czech, Danish, Dutch, French, Italian, Polish, both Portuguese, Romanian, Slovak, Spanish, Swedish | map with roads at 375 px, panel at 800 × 540 (Slovak and Swedish: a refusal) |

## Pictures and time before and after (5.4)

In a browser that asks for German, `?still=1` is English. Boston's tile set and Bangkok's GLB: no pixel differs from the page
before. Tokyo's `palace-moats` and Kamikochi in the model look differ by up to 35 and 16 789 of 1 600 000 pixels, which is
the noise of these two views: the page before differs from itself by up to 11 and 16 505, the new one from itself by up to 8
and 12 737.

Time until Tokyo is ready, nine times each in turns: median 1511 ms before, 1476 ms after.

## In the browser (3.3)

| Scenario | Seen |
|---|---|
| First start, browser asks for Hungarian; for Icelandic alone | Hungarian, no file made; English |
| Korean chosen over Kamikochi | bar and counters Korean, camera and switched-off trees as before, no file loaded again, `viewer.json` holds `ko`, the next page is Korean |
| `lang=fr`: list, map, back | French, no button, every link carries `lang=fr`, `viewer.json` unchanged |
| `lang=zh-TW`, `zh-CN`, `de-AT`, `xx` | Traditional, Simplified, German, English |
| Latitude 95 in Spanish; margin 2000 in Polish; check in Dutch | each told in its language, the margin with its three values on its three fields |
| Damaged city file in French; folder that cannot be reached in Korean | a sentence in the language, the reader's reason in English under it; the folder named |
| Changed setting, then another language in the panel | the panel asks; without a yes nothing changes |
| Static file server, Greek chosen | kept in the browser, no error |

## Desktop package (6.2)

Staged once with the new files listed for git: the words of all 24 languages are in it and its hidden check passes. In
its window Japanese was chosen; after closing and starting again the window is Japanese.

## Checks (7.1)

`cargo fmt --check` and clippy without a warning; the native crate 87 tests, the API and the size warning in `devkit/` 2, its
names and stops 15; `viewer/**/*.test.mjs` 908 tests; `shoot-panel.mjs --check` 7 of 7. All pass. The baking cases, the
reader and the GLB export were not run: no code that computes or writes a baked file is touched.

## Not tested (7.2)

- No one who grew up with one of the languages has read it.
- Other browsers than the installed one, a real telephone, screen readers, and Linux.
- The words of refusals and errors one by one on the page: a test holds that each has its text and values, a few were seen.
- The website, which has to hand over `&lang=`.
