# Design

## Context

See proposal.md for the reason. What shapes the approach:

- `terrabake serve` answers one request after another on one thread; the desktop client calls the same
  routes without a socket (`DesktopPanel`). What the server can do, both can.
- The base map is the model for data fetched once for the panel: a settings file, a command, a folder with a
  manifest under `data/`, a run of a single step without an area (`BASE` in `native/panel.rs`), a button in
  the panel while it is missing.
- The page asks its own server alone, apart from the tiles of the map's detail.
- The words of the page stand in 24 files under `viewer/words/`; a test holds them to the same keys.

Measured on `cities500.zip` of GeoNames of 2026-12-27 (13 972 472 bytes; 41 930 349 unpacked) and
`admin1CodesASCII.txt` (149 456 bytes), with throwaway programs on this machine:

- 238 033 places, 72 of them abandoned, destroyed or historical; 246 country codes, all of two letters;
  every row has 19 columns; 522 places have no region with a name.
- The names of a place stand in one column without their languages, among them codes of airports (`BKK`) and
  transcriptions by machine that begin with a small letter (`swldw`).
- 42 095 places share name and country with another, up to 56 of one name; 11 142 still do with the region.
- A trial in Rust reads the unpacked file in 0.03 s, builds the search in 0.44 s and answers a text in 6 to
  8 ms, all 237 961 towns and 1 010 000 names gone through one by one. Each name kept as a
  text of its own takes about 62 MB (computed from their lengths); laid in one text, as built, the server
  keeps 36 MB more.

## Goals / Non-Goals

**Goals:** a town by any of its names within a keystroke; nothing told to another site; no new dependency.

**Non-Goals:** an index faster than going through the names; a search that forgives typing errors; the search
as part of the library's interface for a game.

## Decisions

### 1. The server searches, not the page

7 ms a text leaves nothing to gain by an index. Considered:

- **The page reads the whole list and searches it.** A trial in Node took 1.6 s to prepare it and 487 MB for
  the process, against 0.44 s and at most 62 MB in the server.
- **Files cut by the first letters, searched by the page.** Needed where there is no server; here there is
  one, and it would be some thousands of files to write and keep.
- **A search service on the network.** It would learn what is looked for, and the panel would need it.

The list is read at the first search and kept in memory with the manifest's time of the fetch; when that
has changed, it is read again, so a run that fetched it is enough and nothing is started anew. The first
search after a start takes the 0.44 s and the unpacking and hashing of 14 MB on top.

### 2. A command and a settings file of its own

`towns.toml` and `terrabake fetch-towns`, not two more files in `basemap.toml`. GeoNames makes its files anew
every day under the same address and gives them no version, while the base map's folder is named after a
version and kept whole: with the towns in it, renewing them would fetch 35 MB of maps again, and every base
map fetched so far would count as incomplete. The folder is `data/towns/<source>/`; the manifest's
`ETag`, `Last-Modified` and time of the fetch say which edition it is. `--force` renews it, staged beside the
old folder and put in its place when complete, as `web::staging` and `web::publish` do already.

The panel's single step `fetch-basemap` becomes one of two that run alone. Where the code asks `== BASE` it asks
whether the step is one of these, and each names its settings file and its folder.

### 3. The archive is kept as it came and read by our own code

GeoNames offers the towns only as a ZIP with one file in it. `flate2` and `crc32fast` are in the build; what
is missing is the reading of the ZIP's directory: the end record, one entry, method 8, its sizes and CRC-32.
That is some 40 lines, against a new crate. Anything else than one deflated file without encryption is
refused. The archive stays as fetched (14 MB, not 42), so its SHA-256 is that of the source.

### 4. Names are folded alike in the list and in the text typed

One function in the server folds both, so the page sends the text as it was typed: small letters, letters with
accents to the letter without, and nothing between them, so that "stoke on trent" is Stoke-on-Trent and
"laquila" is L'Aquila. The standard library has no decomposition of letters.
Considered: the crate `unicode-normalization`, a new dependency with one more behind it; or a table of our
own. In the names there are 256 Latin, 33 Greek and 27 Cyrillic letters that decompose and some 30 Latin
ones that do not (ł, ø, ß, đ, æ), so a table of one line for each plain letter is short, and a test goes
through it. Combining marks that stand alone are dropped. Kana keep their marks (が is not か); Korean
syllables are taken apart by arithmetic, the last consonant into the same letter as a first one, so that
whatever stands in the field while a syllable is typed begins the whole name.

Left out of the names: those of Latin letters that begin small, and codes of three or four capitals. The name
the list puts first always counts. No alphabet is left out, so Thai and Arabic names are found as well.

### 5. The order

The number of people, times 10 for a name typed whole, times 0.2 for a name other than the one shown. By people
alone Quito ("San Francisco de Quito", 2.8 million) stands before San Francisco; whole names strictly first
would put a village called Bang before Bangkok; shown names strictly first, Münchenstein before Munich. In the
trial 0.3 still left Quito before San Francisco with the source's present numbers, and 0.2 gave the order the
spec asks for in all its cases. A place without a number of people counts as one person. The cases are held by a
test on a small list made for it, with the numbers of people that decide them.

### 6. The country comes from the browser

The server gives the two letters; the page names the country with `Intl.DisplayNames` in its language, so no
list of countries is kept here and none can leave one out. For "boston, united k" the page finds the
countries whose name in English or in its language begins so and sends their letters as `countries`; the
server only compares letters.

### 7. The region always stands in a suggestion

"Boston · Massachusetts, United States". Showing it only where two towns share a name would need the whole
list to decide it. Where two of the towns offered still read the same, the page adds the position of
each, by the function that shows the point.

### 8. A field above the map's own ways to a point

The field stands at the top of the panel, under the choice of Point and World grid, seen without opening
anything; coordinates and links stay in their fold. It is a combobox of the page's own (the pattern of ARIA:
the focus stays in the field, `aria-activedescendant` names the marked line). A `<datalist>` cannot do it:
the browser drops options that do not look like the text, so "банг" could not offer "Bangkok". The field
keeps its text and its list when the rest of the panel is drawn anew.

A choice calls the panel's `setPoint`, so address, check and map follow as for a point typed. In World grid and
for an area that is read only, the map alone moves, to some 30 km across. A request waits 120 ms after the last
letter, and an answer to an older text is dropped.

### 9. What the licence asks

The files are under CC BY 4.0. They stay on the computer of whoever fetched them, and no package holds them;
the suggestions name the source and its licence with links all the same. A point taken from a town is a
latitude and a longitude like one clicked. The town's name goes nowhere: naming the area after it would write
the list's data into area files, which is why it is out of scope. `DATA-LICENSE.md` says so.

The desktop package does not bring the list: it would grow from 38.8 MB by about 14, and would hand the data
on. Baking needs the network in any case, and the button fetches it there too.

### 10. The folder of the world grid

The point bakes of `bake.toml` write a grid of 1 km tiles into `data/baked/grid`, and the world grid begins with
the 4 km of `world.toml` in the same folder, though one grid has one edge. Any other edge already goes to
`data/baked/world-<edge>m`. The configured edge now does so too when the grid in `data/baked` has another. Considered:
starting with the edge of the grid that is there, which would make the edge depend on what was baked last; and
asking for a folder, which stops whoever only wants to paint. A folder named by hand is still refused when its
grid differs, and the panel says why.

## Risks / Trade-offs

- [The source changes its files' form] → The fetch refuses what does not fit, naming the file; the list
  fetched before stays.
- [The first search blocks the server for about half a second] → It happens once after a start, while the
  field shows that it searches; a run goes on in its own thread.
- [A town is listed twice or lies wrong in the source] → `fetch-towns --force` brings a newer edition.
- [A visitor types "Мюнхен" and reads "Munich"] → The country stands beside it in their language. The names by
  language are in another file of the source (over 200 MB), not taken here.
- [The numbers of people change with an edition and with them the order] → The factors are held by a test with
  numbers of its own; a real edition is looked at when the change is accepted.
- [A second step that runs alone in the code of runs] → One list of them, read wherever `BASE` is asked for
  today; the tests of the base map's run stay as they are.
