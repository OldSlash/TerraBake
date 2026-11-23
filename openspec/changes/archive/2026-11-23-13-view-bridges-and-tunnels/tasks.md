# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/13-view-bridges-and-tunnels` from `main` after
  `change/12-bake-road-heights` is merged; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. Ribbons

- [x] 2.1 Draw one-way segments at half their class width; verify with `node --test` on a
  golden segment pair that two one-way carriageways 12 m apart do not overlap.
- [x] 2.2 Put all ground ribbons into one geometry sorted by (level, class rank) and all
  raised and sunken stretches into one more, with the class switches and `?hide=`
  rebuilding the index buffers; verify with `node --test` the triangle order of the
  scenario "Lower level drawn first" and that hiding a class removes exactly its
  triangles.
- [x] 2.3 Leave out indoor and covered stretches unless `?indoor=1` or the switch adds them;
  parse `?indoor=` and `?tunnels=` in `params.js`; verify with `node --test`.

## 3. Bodies and piers

- [x] 3.1 Build deck bodies (top, sides, underside, parapets) with the deck thickness from the
  header's height settings, and sides to the ground for raised stretches without a bridge
  span; draw them with the buildings' flat-shaded material; verify with `node --test` the
  vertex heights of a golden deck and of a ramp.
- [x] 3.2 Place piers by the rule and draw them as one instanced mesh; verify with
  `node --test` the positions on a golden deck, that a pier on a lower ribbon is left out,
  and that two runs give the same piers.

## 4. Below the ground

- [x] 4.1 Make the ground write depth with its polygon offset except where the openings of
  the sunken stretches, drawn before it into the stencil buffer, mark it; verify with
  `node --test` that a sunken stretch gets an opening strip at height 0 over its floor and
  a tunnel stretch none, and by looking at the portal views from a low angle.
- [x] 4.2 Draw trenches with walls and portals at tunnel-span ends next to a sunken stretch;
  verify with `node --test` on a golden segment that runs into a tunnel that one portal is
  built at the tunnel span's first vertex.
- [x] 4.3 Draw tunnel stretches as translucent ribbons when switched on; verify by looking at
  the Tokyo `tokyo-station` view with `?tunnels=1`.
- [x] 4.4 Update the viewer section of `docs/ARCHITECTURE.md` (drawing order, ground depth,
  bodies, the pier rule, switches) and its decisions table; verify it links only to files
  in git.

## 5. Pictures

- [x] 5.1 Shoot every view; verify the automatic checks pass and that images differ from
  `data/screens/accepted/12/` only where roads and rail are drawn, each difference
  explained in `acceptance.md`.
- [x] 5.2 Shoot the Tokyo and Osaka overviews with `?layers=segments`; verify the counters
  show at most five draw calls, and record draw calls, triangles, geometry bytes and the
  time to ready of every overview against change 12.
- [x] 5.3 Look at every screenshot and judge it against the general checks, the existing
  items, the height items and the bridge and tunnel items, from a low angle as well as from
  the named views where a portal or a deck is in question; verify one row per view in
  `acceptance.md`.
- [x] 5.4 Fix failures and re-shoot until every view passes or is a recorded known issue;
  copy the accepted images to `data/screens/accepted/13/`; verify one image per view.

## 6. Verification

- [x] 6.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 6.2 List in `acceptance.md` what was not tested (at least: Linux; browsers other than
  the one the screenshot tool found; frame rates on a weaker GPU; piers against real pier
  positions; Bangkok, Kamikōchi and Boston judged only by the existing items).

## 7. Fixes after the first review

- [x] 7.1 Draw rail decks without parapets; verify with `node --test` "Tracks side by side".
- [x] 7.2 Draw raised footway, path, cycleway and steps stretches as thin decks without
  sides to the ground; verify with `node --test` "Stairs of a footbridge" and that a road
  ramp still has sides to the ground.
- [x] 7.3 Re-shoot every view against the accepted images and look at the footbridges, the
  entrances and the rail viaducts the owner named, from low angles; update
  `acceptance.md` and `docs/ARCHITECTURE.md`.

## Workflow follow-up

- The owner looks at the screenshots before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/13-view-bridges-and-tunnels` into `main`.
