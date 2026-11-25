# Design: 22 viewer folder browser

## Context

See `proposal.md` for why. What the approach rests on, read on 2026-11-24:

- `viewer/main.js` builds a map once in `main()`: one renderer, listeners on `window`
  (keys for flight, resize, drag and drop) and a `requestAnimationFrame` loop. Nothing
  tears this down again. It reads `?file=` with `fetch`, so the file's link is already
  taken relative to the page or as a full link to any server. It fetches `views.json`
  beside itself (`new URL('./views.json', import.meta.url)`) and takes a missing one as
  empty.
- The terrain and markings switches change the page's address and load it again
  (`window.location.assign`). A map has to have an address for them to work; a dropped
  file already loses them.
- `viewer/tools/shoot.mjs` opens every view with `still=1` added to the address.
- `viewer/index.html` places the counters at the top left with the legend below them,
  the "Roads and rail" panel at the top right, the "ⓘ" button at the bottom right and the
  credit strip along the bottom.
- Python 3.14.4's `http.server` (the installed standard library, `list_directory`,
  `do_HEAD`, `send_head` and `end_headers`): a folder without an `index.html` is answered
  with an HTML page holding one `<li><a href="…">` per entry, every entry including names
  that start with a dot, the name URL-quoted, a folder's name with a trailing `/`, sorted
  without regard to case. A folder asked for without the trailing `/` is answered with a
  301 to the address with it. A `HEAD` request for a file is answered with its size in
  `Content-Length` and no body. No answer carries `Access-Control-Allow-Origin`, so pages
  of other sites cannot read its files.

## Goals / Non-Goals

**Goals:**

- The data comes from links only: a folder of files on any web server, the one that
  serves the viewer or another. Nothing reads the local disk, and nothing in the viewer
  names a host, a port or a path from a server's root.
- The list and the way back are plain addresses, so everything the viewer does with an
  address (the switches, the screenshot tool, a link in a note) keeps working.
- Nothing changes in screenshots.
- The pure parts (reading a listing, building links) are tested under Node like the rest
  of the viewer.

**Non-Goals:**

- Tearing a map down in place and building the next one in the same page.
- Supporting each static server's listing format by name.
- Making a server that refuses other sites read its files; that is its owner's setting.

## Decisions

### The list comes from a folder link

The page fetches the folder's link and takes the links from the answer, like a browser
showing a folder listing.

- Rejected: the browser's folder dialog (`<input type="file" webkitdirectory>`). It reads
  the local disk, which the owner ruled out, and gives files without a link; read in
  `main.js`, the terrain and markings switches load the page again by address and would
  lose the file.
- Rejected: an index file written by the bake next to the city files. It needs a change
  to the bake, which this change leaves alone, and goes stale for files copied in by
  hand.

### Links kept in the form they were given

A folder link is taken as given: relative to the viewer page, from the server's root, or
full. Every link the page writes is the folder link with a name appended (a subfolder's
name and `/`, or a file's name), so a relative folder link gives relative links and a
full one full links. The up link drops the folder link's last segment, or adds `../`
when that segment is `.` or `..`; it is left out when the parent, resolved against the
page, is the same folder (the server's root). A missing trailing `/` is added. Addresses
are encoded with `encodeURIComponent`, leaving `/` and `:` as they are so that the
address stays readable (`?dir=../data/baked/` rather than `?dir=..%2Fdata%2Fbaked%2F`);
`URLSearchParams`, which reads the page's address, takes both forms alike (tested).

- Rejected: resolving every link to a full one before writing it. It would put the
  server's host and port into every address, the fixed address the owner asked to avoid,
  and gains nothing: read in `main.js`, `fetch` resolves a relative link against the page
  in any case.

### The default folder comes from `viewer/settings.json`

Without `?dir=` the page lists the folder link in `default_dir` of
`viewer/settings.json`, a JSON object fetched beside `main.js` as `views.json` is. The
file is shipped with `../data/baked/`: next to `viewer/`, where `citybake bake` writes,
whatever host, port or path the repository is served under. A missing file (404) or a
missing key falls back to the same `../data/baked/`, a constant in `viewer/folders.js`;
a file that is not a JSON object or a `default_dir` that is not a non-empty string fails
the page with an error naming the file and the key. `parseParams` gives `dir: null` when
`?dir=` is absent.

- Rejected: the default as a constant in the code only. The owner asked for it to be
  set without editing code.
- Rejected: a choice remembered by the browser (`localStorage`). It is per browser and
  per site, invisible in the repository, and lost with the site's data.
- Rejected: a TOML file like `bake.toml`. Read in `viewer/`: the viewer has no TOML
  parser and imports nothing from the Python side; a library for one key is not worth it.
- Rejected: `/data/baked/` as the shipped value, a path from the server's root. Read: the
  viewer loads its own files by relative links (`./vendor/…`, `./views.json`), so it
  works under any path; a root path would break that when the repository is served under
  a path.
- Rejected: no default. The usual start, the repository served on this machine, would
  open on an empty page.

### Another server is read like this one

A full link to another server is fetched the same way. The browser lets the page read
the answer only when that server allows it (`Access-Control-Allow-Origin`); a refusal and
an unreachable server reach the page as the same network error without a reason, so the
error names the link and both causes. `HEAD` is a method the browser sends to another
server without asking first, and `Content-Length` is among the answer headers it lets a
page read; both are confirmed on the second server in task 3.3. For the checks: Python's
`http.server` on a second port serves the refusing case as it is (read above); the
allowing case is the same server with `Access-Control-Allow-Origin: *` added by a few
lines of Python kept outside the repository.

### Any link in the listing counts, not Python's exact markup

`viewer/folders.js` takes the `href` of every `<a>` in the answer (double or single
quotes), decodes it, and keeps only names directly inside the folder: no `/` except one
at the end, no `?`, `#` or `:`, not starting with a dot. A trailing `/` makes a folder; a
name ending in `.city.parquet` makes a map; a name ending in `.terrain.parquet` marks the
map of the same name as having terrain; everything else is dropped. Repeated names count
once. The page sorts folders and maps by name itself rather than trusting the server's
order. Read: Python's listing is one `<a>` per entry (above); matching its `<li>` markup
exactly would gain nothing and would tie the viewer to one server.

### Sizes by one HEAD request per map

After the list is drawn, the page sends one `HEAD` request per map, in parallel, and
fills in each size as it arrives; the list does not wait for them. A map whose answer has
no readable `Content-Length` shows no size. Read: Python answers `HEAD` with the size and
no body (above). Measured on 2026-11-24 with `ls -l data/baked/*.city.parquet`: eight
city files of 0.3 to 9.9 MB, so fetching the files themselves to learn their size is out
of the question, and eight small requests cost nothing worth measuring.

### Leaving a map loads the list page

The back button and the Escape key load `index.html?dir=<folder>`, where the folder is
the `?file=` link cut after its last `/`, in the form it was given (`./` when it has no
`/`). For a dropped file they load the page without parameters, which lists the default
folder (and shows the settings file's error, if it has one).

- Rejected: tearing the scene down in place (`renderer.dispose()`, every geometry and
  material, every listener). Read in `main.js`: nothing is kept to undo, and a page load
  frees all of it for certain. What a page load costs (the vendor modules come again from
  the server or the browser's cache) was not measured.
- Rejected: `history.back()`. After a terrain or markings switch, back returns to the
  same map without the switch; a map opened from a typed address has no list behind it.

### The back button and screenshot mode

The button ("← Maps") sits in the top-left corner; while it is drawn, the counters move
to its right by a class on the page, and the legend below them stays where it is. With
`?still=1` the button is not drawn and the class is not set, so the page is laid out as
before. Read: the screenshot tool always adds `still=1`, and the top left was the only
corner without a control (above). The Escape key works in every mode; the screenshot
tool presses no keys.

### The list page

With no `?file=`, the page hides the counters, the legend, the class panel and the "ⓘ"
button, and shows the field with the folder link (confirmed with Enter or an "Open"
button, which set `?dir=` to the text as typed), then the list or the error. It keeps the
existing drop handler and sets the mark to `list` once the list is drawn (or `failed`
with the error). A dropped file hides the list and goes on as a dropped file does now.

### Where the code goes

`viewer/folders.js` holds the pure functions (reading a listing, reading the settings
file's text into the default folder, the folder of a file link, a folder link's parent,
the links of the entries, the size text) with no browser API, tested in `viewer/folders.test.mjs` on listing text in the
form Python 3.14 writes, including a quoted name with a space and a dot folder, and on
links that must be dropped (full, with a query, a parent `../`). `viewer/params.js` reads
`?dir=`. `viewer/main.js` and `viewer/index.html` build the list, the field and the
button.

## Risks / Trade-offs

- [Another static server lists folders in another form, or not at all] → the page shows
  an empty list or the server's error, and `?file=` and dropping a file keep working.
  Only Python's `http.server` is tested.
- [A server holding the maps does not let other sites read them] → the error says so;
  the maps can be opened from the server that serves the viewer, or that server's owner
  allows the read.
- [A folder holding an `index.html` (such as `viewer/`) is answered with that page, not
  a listing] → its links are filtered like any other and it lists as a folder without
  maps.
- [The camera is lost when leaving a map] → accepted; named views and `?cam=` return to a
  place.
- [Names with spaces or other characters that need quoting] → names are decoded from the
  listing and encoded again in every link and address; tests cover a quoted name and a
  round trip of `&`, `+`, `%`, `?` and `#`.

## Migration Plan

None. Addresses with `?file=` work as before; only the page without `?file=` changes,
from the drop hint to the list.
