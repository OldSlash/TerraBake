# Acceptance

Measured on this machine on GeoNames' files of 2026-12-27, in Chrome without a window, on the final code. The
pictures stay out of git:

```powershell
node viewer/tools/shoot-panel.mjs --towns
```

## The list

| | |
|---|---:|
| Downloaded | 14.1 MB in 4 s |
| Towns lived in | 237 961 |
| Countries and territories | 246 |
| First search after a start, over HTTP | 0.8 s |
| The next ones | 15 to 26 ms |
| Memory the server keeps for it | 36 MB |
| Memory at the peak, while it is read | 113 MB |

The largest town of each of the 246 countries was searched by its name. With its country given all are found.
Without it 242 stand among the eight offered; four of small islands do not, for larger towns have the same
name: Downtown, Kingston, Victoria and Georgetown.

## The checks of the spec

All 22 of `--towns` passed, begun in a data folder with a base map and no list of towns.

| Check | Told |
|---|---|
| Missing list fetched by its button | there after 4.1 s, no new start of the page or the server |
| "bang", "バンコ", "방콕" | Bangkok first |
| "банг" | Bangkok second, after Bengaluru, which begins so too and is larger |
| "munch" | Munich, then Münchenstein |
| "bled", "lodz", "stoke on trent" | Bled, Łódź and Stoke-on-Trent first |
| "san fr" | San Francisco, then Quito |
| "boston, united k" | towns of the United Kingdom alone |
| "springfield" | eight lines, no two the same; two of Pennsylvania with their positions |
| "zzqqzz" | said that no town begins so, with the other ways to a point |
| The source under the list | GeoNames and CC BY 4.0, each with its link |
| Two arrows and Enter | the second town |
| Enter with none marked | the first town |
| Escape | list closed, text and point as they were |
| A town pressed | point, fields and address at 42.35843, −71.05977; the map there, 26 km across |
| World grid | the map there, 37 km across; the point and the selected region as before |
| An area that is read only | the map there; the point and the address as before |
| Accessibility tree | a combobox, open, with the marked line as an option; the focus in the field |
| Requests to other sites | none, with the detail of the map off |

A search asked by the page while the server still reads the list shows "Searching…" until the answer is there.

## Pictures

Every one opened.

| Picture | Looks |
|---|---|
| English, "bang", 1 280 and 375 wide | eight lines, at 375 six and the rest by scrolling; the source in sight |
| German, "münch", both widths | countries in German, regions as the source has them (Bavaria) |
| Japanese, "東京", both widths | one line, the country in Japanese |
| Bulgarian, "бост", both widths | countries in Bulgarian, nothing cut off |
| "springfield", 1 600 wide | the positions whole on a second line |
| Without a list, 1 600 wide | field off, the text and the button under it |
| Desktop client, "boston" | as in the browser |

`check-words.mjs --pages panel` found nothing cut off or covered in 24 languages at five widths, with the list
and without it (840 pages each).

## The desktop client

Staged by `tools/package-desktop.ps1` and started from another folder: it offered the download, had the list
after 4.1 s, and Boston chosen by Enter set the point and moved the map, 24 km across. The new module of the viewer
has to be known to git for the package to hold it.

## The world grid beside a grid of 1 km

With the `set.json` of this machine's `data/baked/grid` (1 km), strokes of the left button, Paint, brush of 32 px:

| Across | Before | Now |
|---|---|---|
| The world, 3 865 km, 428 km | painted | painted |
| 49 km | nothing | 4 squares |
| 37 km, at Boston, chosen by its name | nothing | 2 squares, and Erase takes them out |
| Under the button | "true", and no bake could start | no error, the button bakes them |

The output folder shown is `world-4000m`. With the 1 km folder named by hand the panel says which file differs and in
what. No tile was baked into the new folder.

## The project's checks

`cargo fmt --check`, clippy, the 993 tests of the viewer and the two Node tests of the native program pass, and
`cargo test --workspace` before the folder of the world grid was changed. After it the tests of the library and
`devkit/tests/runs.rs`, which cover it, ran again and pass.

## Not tested

- Other browsers than Chrome and the client's WebView2, a real telephone, a real screen reader.
- The words by people who grew up with the languages.
- Typing with an input method for Chinese, Japanese or Korean: the signs were put in whole, the states of a
  Korean syllable in the tests of the search alone.
- The same bytes and the build on Linux.
- A bake from a town chosen: the point is the same as one typed, and no code of the bake was touched.
