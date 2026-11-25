# Proposal: 22 viewer folder browser

## Why

The viewer opens a map only from its address: `?file=` with the city file's link has to
be typed for every map, and the page without `?file=` shows nothing but a hint to drop a
file. The owner asked on 2026-11-24 for a small way to move between maps: open a folder of
files by its link, pick a map from it, and leave the map again. The viewer is a web page,
so the folder is any folder a web server lists, on this machine or elsewhere; the viewer
is tied neither to the local disk nor to a fixed address. It is a tool for looking at the
bake, so this is kept as small as it can be.

Problems this solves:

- Every map has to be opened by typing its link into the address.
- The page does not show which maps a folder holds, or which of them have a terrain file
  beside them, without looking into the folder by other means.
- Going from one map to another means editing the address by hand.

## What Changes

- Without `?file=`, the page lists a folder of files given by its link: the link in a
  new `?dir=` parameter, or one typed into a field on the page. The link may be relative
  to the viewer page or a full link to any web server that lists the folder and lets the
  page read it. Without `?dir=` the page lists the default folder, set in a new settings
  file `viewer/settings.json` (`default_dir`). As shipped it is `../data/baked/`,
  relative to the viewer page: the folder `citybake bake` writes to, when the repository
  root is served.
- The list is read from the folder listing the server gives (`python -m http.server`
  gives one). It holds a link up to the parent folder, the subfolders, and every city file
  (`*.city.parquet`) with its size and, when a terrain file lies beside it, a second link
  that opens it with terrain.
- Every entry is a link to the viewer's own address for it, keeping the folder link's
  form: relative stays relative, full stays full. The viewer adds no host, port or path of
  its own. The browser's back and forward buttons and new tabs work as on any page.
- While a map is shown, a button in the top-left corner and the Escape key lead back to
  the list of the folder the map's link points into.
- In screenshot mode (`?still=1`) the button is not drawn and nothing else moves, so every
  screenshot stays as it is.
- Dropping a file onto the page keeps working, now on the list.

Out of scope:

- reading the local disk: no folder or file dialog of the browser (a file from elsewhere
  is still opened by dropping it);
- showing anything read from inside the files (area name, layers, counts) in the list;
- carrying view options (terrain, markings, layers, hidden classes) from one map to the
  list or to the next map;
- switching maps without loading the page again;
- servers that give no folder listing, listing formats other than one link per entry, and
  servers that do not let other sites read their files (their owner has to allow it);
- opening a terrain file on its own;
- the credit strip and its button, the screenshot tool and the links in
  `viewer/views.json`, the city file format and the bake (all unchanged).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: a folder list from any folder link when no file is named, a way back from a
  map to the list, and a file chosen from the list as a third way of loading one.

## Impact

- Code: `viewer/index.html`, `viewer/main.js`, `viewer/params.js` (`?dir=`), a new
  settings file `viewer/settings.json`, a new `viewer/folders.js` (reading a folder listing and building the links, no browser API)
  with its tests in `viewer/folders.test.mjs`, and `viewer/params.test.mjs`.
- Docs: the viewer part of `docs/ARCHITECTURE.md`.
- Pictures: none change; screenshots are taken with `?still=1`, where the new button is
  not drawn.
- No new library, no version change.
