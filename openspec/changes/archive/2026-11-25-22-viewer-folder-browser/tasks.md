# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/22-viewer-folder-browser` from `main`; verify
  `git log -1` shows the tip of `main` and `git status` lists nothing changed besides the
  OpenSpec changes not yet committed.

## 2. Folder listing and links

- [x] 2.1 Write `viewer/folders.js` with no browser API: read a folder listing into
  folders and maps (each map with its terrain mark), keeping only names directly inside
  the folder, dropping dot names, other files and repeated links, sorted by name; the
  links of the entries in the folder link's form; the parent of a folder link; the folder
  of a file link; the default folder `../data/baked/`; the size text in MiB. Verify with
  `viewer/folders.test.mjs` under `node --test "viewer/**/*.test.mjs"` on listing text in
  the form Python 3.14's `http.server` writes: "Other files left out", "One map with
  terrain", "Size of a map", "Up from a folder", a name with a space, links that must be
  dropped (full, with a query, `../`), single-quoted links and a repeated link; and on
  links: `../data/baked/` gives `../data/baked/tokyo.city.parquet` and the parent
  `../data/`, `../` gives the parent `../../`, `https://maps.example.org/baked/` gives full
  links, `/` and `https://maps.example.org/` have no parent, and the folder of
  `tokyo.city.parquet` is `./`.
- [x] 2.2 Add `viewer/settings.json` with `{"default_dir": "../data/baked/"}` and, in
  `viewer/folders.js`, the reading of its text into the default folder. Verify with
  `node --test` that no file and a file without the key give `../data/baked/`, that a
  full link is kept, and that text that is not a JSON object and `{"default_dir": 5}` give
  errors naming `viewer/settings.json` (and `default_dir` for the second).
- [x] 2.3 Read `?dir=` in `viewer/params.js` (`null` when absent, a missing trailing `/`
  added, the link otherwise kept as given). Verify with `node --test` that `?dir=../data`
  gives `../data/`, that a full link is kept, and that the updated defaults test of
  `viewer/params.test.mjs` passes.
- [x] 2.4 Add `folders.js` and `settings.json` to the file list of the viewer part of
  `docs/ARCHITECTURE.md`; verify the text links only to files in git.

## 3. List page

- [x] 3.1 In `viewer/index.html` and `viewer/main.js`, without `?file=`: show the field
  with the folder link, fetch the folder, show the up link, the folders and the maps with
  their terrain links, then fill in sizes from one `HEAD` request per map; hide the
  counters, legend, class panel and "ⓘ" button; keep the drop; set the mark to `list` or
  `failed`. Verify in a browser on `python -m http.server` at the repository root:
  "Default folder", "Default folder changed", "No settings file", "Broken settings file"
  (each with `viewer/settings.json` changed for the check and restored after), "Another
  folder", "Link to another folder" (the address and the field
  after Enter), "Choosing a map", "Choosing a map with terrain", "Missing folder",
  "Folder without maps" (on an empty folder made under `data/` for the check and removed
  after), "File dropped onto the list", no link on the list naming a host (read with a
  script), and no errors in the console.
- [x] 3.2 Serve the folder that holds the repository on a second port, bound to
  `127.0.0.1`, so that the viewer lies under a path; verify "Repository served under a
  path"; stop that server.
- [x] 3.3 With a few lines of Python kept outside the repository, serve `data/baked/` on a
  second port with `Access-Control-Allow-Origin: *` added to every answer; verify "Server
  that lets the page read" (with sizes shown), "Map on another server" (with and without
  its terrain link) and "Back from a map on another server". Serve the same folder with
  plain `python -m http.server` on that port and verify "Server that refuses"; then stop
  it and verify the same scenario for a server that cannot be reached. Record in
  `acceptance.md` whether the sizes were readable across servers.
- [x] 3.4 Describe the list page, the field, `?dir=` and `viewer/settings.json` in the
  viewer part of `docs/ARCHITECTURE.md`; verify that `http://localhost:8000/viewer/` opens
  the list of the default folder.

## 4. Back to the list

- [x] 4.1 Add the button "← Maps" in the top-left corner and the Escape key, leading to
  the list of the folder the `?file=` link points into, in its form (the default folder
  for a dropped file); while the button is drawn the counters sit to its right; with
  `?still=1` it is not drawn and nothing moves. Verify in the browser "Back by the button"
  (Tokyo with `&terrain=1&markings=1`), "Back by the Escape key", "Back from a dropped
  file", "Button beside the counters" (the two boxes, read with a script, do not overlap),
  and that with `?still=1` there is no button and the counters' box is where it is on
  `main`.
- [x] 4.2 Describe the button and the Escape key in the viewer part of
  `docs/ARCHITECTURE.md`; verify it states that the button is not drawn with `?still=1`.

## 5. Verification

- [x] 5.1 Serve the repository and run
  `node viewer/tools/shoot.mjs --all --run 22/plain --compare data/screens/accepted/19/plain`;
  verify "Screenshots unchanged": every view passes the automatic checks and `--compare`.
  Look at the list page of `../data/baked/` and at a map with the button in the browser,
  and record in `acceptance.md`, as text only, one row per view and what the list page and
  the button look like.
- [x] 5.2 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 5.3 List in `acceptance.md` what was not tested (at least: Linux; static servers
  other than Python's `http.server`; servers on another machine, since the second server
  ran on this one; browsers other than the installed Edge or Chrome; folder names with
  characters other than spaces that need quoting; shots with `--terrain` and
  `--markings`, since the button is never drawn in screenshot mode).

## Workflow follow-up

- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/22-viewer-folder-browser` into `main`.
