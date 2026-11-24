# Acceptance: 17 credit and notice

Measured on 2026-11-24 on the owner's Windows 11 machine, branch
`change/17-credit-and-notice`, release `2026-11-18.0`.

The change was applied right after change 16 (`16-fetch-retries`), whose work was not yet
committed, so its branch stands on the commit of change 16 (`7344881`, itself on `main`
at `262df56`) instead of on `main`; the two touch different code.

## Viewer (task 2.1)

Checked in a browser on the Tokyo file, view `palace-moats`, 1024 × 768:

- Without `?still=1`: the strip is hidden (`display: none`), the button "ⓘ" sits in the
  bottom-right corner (28 × 28 px, 8 px from the edges), and nothing else covers the map.
  Pressing it shows the strip with the credit line, the ODbL link and the SHA-256
  (`aria-expanded` true); the strip text stops short of the button. Pressing again hides
  it.
- With `?still=1`: the strip is shown from the start, padding as before, the button is
  not shown.
- No error on the page. A first load right after the edit took the old `index.html` from
  the browser's cache with the new `main.js` and failed; after the cache was refreshed it
  did not recur.

## Bake (task 5.1)

All five areas baked again with `citybake bake --all` (92 s). The SHA-256 of every city
file in `data/baked/` is unchanged:

| File | SHA-256 (first 12) | Same |
|---|---|---|
| bangkok | 803f1b92f964 | yes |
| boston | 6969da245c3d | yes |
| kamikochi | 356a1e5e3650 | yes |
| osaka | 52e64aedb660 | yes |
| tokyo | b6e6ed64b8b1 | yes |
| bay-coast | f48f581302d1 | yes, not baked again |
| danang | 6179b6b84691 | yes, not baked again |

The five new notices end with "How this file was made:" and three lines: the tool and its
source, the settings, the credits page; none holds the old summary. `bay-coast` and
`danang` have no area file in `areas/`, so `--all` does not bake them and their notices
keep the old text until they are baked again.

## Screenshots (task 5.2)

`node viewer/tools/shoot.mjs --all --run 17/all --compare data/screens/accepted/15`: 36
views, 0 failed, every automatic check passed, no console error, the strip's top at row
934 in every view. Against the accepted images of change 15: 0 differing pixels in every
view, above the strip and in all. Every picture was looked at (three contact sheets of
twelve views each).

| View | Drawn | Credit and hash in the strip | Button absent | Same as accepted |
|---|---|---|---|---|
| bangkok-overview | yes | yes | yes | 0 px |
| bangkok-river-bridges | yes | yes | yes | 0 px |
| bangkok-rama8-bridge | yes | yes | yes | 0 px |
| bangkok-elevated-rail | yes | yes | yes | 0 px |
| bangkok-expressway | yes | yes | yes | 0 px |
| bangkok-canals | yes | yes | yes | 0 px |
| bangkok-old-town | yes | yes | yes | 0 px |
| tokyo-overview | yes | yes | yes | 0 px |
| tokyo-palace-moats | yes | yes | yes | 0 px |
| tokyo-tokyo-station | yes | yes | yes | 0 px |
| tokyo-shuto-expressway | yes | yes | yes | 0 px |
| tokyo-marunouchi-towers | yes | yes | yes | 0 px |
| tokyo-chidorigafuchi-portal | yes | yes | yes | 0 px |
| tokyo-hama-rikyu-expressway | yes | yes | yes | 0 px |
| tokyo-palace-walls | yes | yes | yes | 0 px |
| tokyo-aoyama | yes | yes | yes | 0 px |
| tokyo-dense-houses | yes | yes | yes | 0 px |
| osaka-overview | yes | yes | yes | 0 px |
| osaka-nakanoshima | yes | yes | yes | 0 px |
| osaka-castle-moats | yes | yes | yes | 0 px |
| osaka-dotonbori | yes | yes | yes | 0 px |
| osaka-castle-walls | yes | yes | yes | 0 px |
| osaka-minatomachi | yes | yes | yes | 0 px |
| osaka-yodogawa-portal | yes | yes | yes | 0 px |
| osaka-nakanoshima-line | yes | yes | yes | 0 px |
| osaka-west-waterfront | yes | yes | yes | 0 px |
| kamikochi-overview | yes | yes | yes | 0 px |
| kamikochi-kappa-bridge | yes | yes | yes | 0 px |
| kamikochi-taisho-pond | yes | yes | yes | 0 px |
| kamikochi-forest-trails | yes | yes | yes | 0 px |
| kamikochi-streams | yes | yes | yes | 0 px |
| boston-overview | yes | yes | yes | 0 px |
| boston-financial-district | yes | yes | yes | 0 px |
| boston-boston-common | yes | yes | yes | 0 px |
| boston-charles-river | yes | yes | yes | 0 px |
| boston-back-bay | yes | yes | yes | 0 px |

## Checks (task 5.3)

| Check | Result |
|---|---|
| `ruff format --check` | exit 0, 222 files already formatted |
| `ruff check` | exit 0 |
| `pyright` | exit 0, 0 errors |
| `pytest` | exit 0, 551 passed |
| `node --test "viewer/**/*.test.mjs"` | exit 0, 94 passed |

## Not tested

- The button on a screen other than 1024 × 768, by keyboard or by touch.
- Browsers other than the installed Edge or Chrome and the Chromium browser used for the
  check above.
- Linux.
- A game showing the credit: out of scope.
- The notices of `bay-coast` and `danang`, which were not baked again.
