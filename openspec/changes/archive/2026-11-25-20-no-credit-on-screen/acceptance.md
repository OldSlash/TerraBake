# Acceptance: 20 no credit on screen

Measured on 2026-11-25 on the owner's Windows 11 machine, branch
`change/20-no-credit-on-screen`, Edge in the screenshot runs. The city files are those of
change 23 (baked on 2026-11-25), the terrain files those of change 18.

## Branch (tasks 1.1, 1.2)

Changes 18, 19, 21, 22 and 23 were committed and merged before this change was applied.
By the owner's instruction of 2026-11-25 every change created so far goes into
`tile-map`, so the branch was made from the tip of `tile-map` (the merge of change 23,
`d1bcc7a`), not from change 19's branch, which no longer exists. `git status` listed
nothing changed besides the OpenSpec changes not yet committed.

Task 1.2: the change now also modifies "Terrain only on request", "Markings only on
request" and, added by change 21, "Level roads only with terrain" in the viewer spec, and
"Terrain does not change views without it" and "Markings do not change views without
them" in the visual-acceptance spec: their pictures are compared over the whole picture.
`openspec validate 20-no-credit-on-screen --strict` passes.

## Viewer (tasks 2.1, 2.2)

In the in-app browser on Tokyo's file at `palace-moats`, without `?still=1` and with
`?still=1&terrain=1`: no element `#strip` or `#about`, no link on the page, no text
"ODbL", "SHA-256", "Overture", "©" or the terrain credit; the visible buttons are "← Maps"
(only without `?still=1`) and none other besides the hidden folder form's;
`window.viewerState.sha256` holds `890ca31d…6c21` and, with terrain,
`viewerState.terrain` names the terrain file and its sources ("Nothing written over the
map", "Hash for tools"). No console error came from these two loads.

## Screenshot tool (tasks 3.1, 3.2)

The credit-strip check, `creditStripFilled`, the strip's top and the cut comparison are
gone; `--compare` fails a view for any differing pixel. `shots.json` gives per shot the
SHA-256 of the PNG (`sha256`), of the city file the page read (`cityFile`, `citySha256`,
new) and, with terrain, of the terrain file (`terrainFile`, `terrainSha256`): every shot
of the three runs below has `citySha256` ("File of each shot"). `node --test`: 169 tests,
169 passed.

## Pictures (task 4.1)

`node viewer/tools/shoot.mjs --all --run 20/plain`, `--all --terrain --run 20/terrain`
and `--all --markings --run 20/markings`: 41 views each, every one ready, not blank, the
repeat shot identical, no console error.

The one-time comparison with the newest accepted sets (`accepted/21/plain`,
`accepted/21` for terrain, `accepted/21/markings`) used `pixelDifference` above the top
of the strip that each accepted shot records in its `shots.json`: row 934, and row 915
for the terrain views of Bangkok and Boston, whose longer terrain credit made the strip
two lines taller. Above that row, every one of the 123 pictures equals its accepted
image (0 pixels); over the whole picture the plain views differ by 96 549 to 105 600
pixels, all in the bottom rows where the strip was. (Measured above row 934 for all
views, Bangkok's and Boston's terrain views differ by 28 965 to 30 400 pixels, which lie
between rows 915 and 934, under their old strip.)

Every picture was looked at: the bottom 120 rows of all 123 on stacked sheets (the map, or
the sky in the overviews, runs to the bottom edge; no credit, licence or hash text
anywhere), and the markings run in full on contact sheets (the plain and terrain pictures
above the old strip are the ones looked at for change 23). The three sets are kept as
`data/screens/accepted/20/` (terrain), `accepted/20/plain/` and `accepted/20/markings/`,
in the layout of change 21's sets, as the base for later whole-picture comparisons.

Columns: time to ready in ms, plain / terrain / markings; pixels different from the
accepted image above the old strip; text on the picture besides the counters; judged.

| View | Ready (ms) | Above the strip | Text | Judged |
|---|---|---|---|---|
| bangkok-overview | 1709 / 3806 / 1801 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| bangkok-river-bridges | 1593 / 3705 / 1799 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| bangkok-rama8-bridge | 1629 / 3652 / 1719 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| bangkok-elevated-rail | 1726 / 3695 / 1687 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| bangkok-markings | 1623 / 3695 / 1715 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| bangkok-expressway | 1603 / 3687 / 1748 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| bangkok-canals | 1600 / 3676 / 1678 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| bangkok-old-town | 1543 / 3629 / 1673 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| tokyo-overview | 1841 / 3842 / 2049 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| tokyo-palace-moats | 1811 / 3829 / 2006 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| tokyo-tokyo-station | 1788 / 3851 / 2009 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| tokyo-shuto-expressway | 1801 / 3852 / 1996 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| tokyo-marunouchi-towers | 1753 / 3804 / 1997 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| tokyo-chidorigafuchi-portal | 1751 / 3805 / 1958 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| tokyo-hama-rikyu-expressway | 1791 / 3833 / 1978 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| tokyo-palace-walls | 1749 / 3832 / 1956 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| tokyo-aoyama | 1797 / 3792 / 1994 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| tokyo-dense-houses | 1732 / 3856 / 1960 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| tokyo-markings | 1780 / 3936 / 1931 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| osaka-overview | 1899 / 3552 / 2180 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| osaka-nakanoshima | 1867 / 3508 / 2153 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| osaka-castle-moats | 1922 / 3555 / 2114 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| osaka-dotonbori | 1878 / 3519 / 2118 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| osaka-castle-walls | 1880 / 3557 / 2115 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| osaka-minatomachi | 1874 / 3565 / 2148 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| osaka-yodogawa-portal | 1880 / 3488 / 2119 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| osaka-nakanoshima-line | 1881 / 3554 / 2153 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| osaka-west-waterfront | 1867 / 3581 / 2156 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| osaka-markings | 1879 / 3496 / 2133 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| kamikochi-overview | 390 / 1802 / 395 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| kamikochi-kappa-bridge | 385 / 1802 / 389 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| kamikochi-taisho-pond | 387 / 1822 / 393 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| kamikochi-forest-trails | 389 / 1809 / 380 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| kamikochi-streams | 386 / 1856 / 397 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| kamikochi-slope-road | 388 / 1820 / 393 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| boston-overview | 1838 / 4239 / 2187 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| boston-financial-district | 1847 / 4210 / 2210 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| boston-boston-common | 1849 / 4128 / 2258 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| boston-charles-river | 1874 / 4146 / 2250 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| boston-back-bay | 1835 / 4113 / 2200 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |
| boston-markings | 1890 / 4109 / 2205 | 0 / 0 / 0 | none | as accepted above the old strip; map continues to the bottom edge |

## Checks (task 4.2)

- `ruff format --check`: 330 files already formatted, exit 0.
- `ruff check`: all checks passed, exit 0.
- `pyright`: 0 errors, 0 warnings, exit 0.
- `pytest`: 664 passed, exit 0.
- `node --test "viewer/**/*.test.mjs"`: 169 tests, 169 passed, exit 0.

## Not tested (task 4.3)

- Linux.
- Browsers other than the installed Edge (the screenshot runs) and the in-app browser.
- The interactive page's look in a visible window: the pane was hidden, so only the page's
  elements and text were checked there; the screenshot runs show the `?still=1` page.
