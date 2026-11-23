# Acceptance: 10 proof-of-concept wrap-up

Run on 2026-11-23 on the development machine (Windows 11, Intel Core Ultra 9 275HX,
NVIDIA GeForce RTX 5090 Laptop GPU, Python 3.14.4, Node 24.14), on the branch
`change/10-poc-wrap-up`, made from `change/09-bake-green-areas`, with Overture release
2026-11-18.0. Screenshots in Microsoft Edge 158.0.4370.33 without a window.

## Checks (task 6.1)

| Check | Exit code | Output |
|---|---|---|
| `ruff format --check` | 0 | 160 files already formatted |
| `ruff check` | 0 | All checks passed! |
| `pyright` | 0 | 0 errors, 0 warnings, 0 informations |
| `pytest` | 0 | 388 passed, none skipped: every real-data test ran |
| `node --test "viewer/**/*.test.mjs"` | 0 | 65 passed |

## Clean run (tasks 2.1 to 2.3)

The baked files of change 09 were moved aside and all five areas baked again from their
raw files: every bake exited 0 and every report adds up. The new files were byte-equal to
those of change 09.

The run showed one fault: every file's header stated zstd level 8, while `bake.toml` sets
19. Change 09 had reused the name of the level variable for the land cover level in the
settings parser, so the land cover level (8) became the compression level. Fixed in
`citybake/settings.py`, with a test that the green settings leave the format settings
alone. All five areas were baked again (now 5 % smaller for Kamikōchi and 14 to 16 % for
the cities), baked a second time to check that they are reproducible (byte-equal), and
the conformance check passed for the six golden and five baked files.

| Area | File bytes before the fix | after | SHA-256 after |
|---|---:|---:|---|
| Bangkok | 4 467 116 | 3 746 253 | `119920e6…6187c25` |
| Tokyo | 5 906 090 | 4 984 996 | `c029e318…decd31e` |
| Osaka | 6 653 507 | 5 608 179 | `c2e16dbf…2bf756` |
| Kamikōchi | 241 422 | 229 629 | `b1906d37…c7b24b0d` |
| Boston | 3 138 756 | 2 688 530 | `cc9f7d53…24425cfe2` |

## Final visual acceptance (tasks 3.1 to 3.3)

Every named view was shot with every layer, against the accepted images of change 09,
and with the layer sets of changes 06, 07 and 08 against theirs. All 4 × 28 shots passed
the automatic checks with no console error. Above the credit strip 0 pixels differ in
every view of every set; below it only the hash differs (1 977 to 2 136 pixels against
09). Before the fix the 28 full shots were pixel-identical to the accepted images of 09
including the strip.

The 28 final pictures were looked at on one contact sheet (five columns, a quarter of
the size); each is the same picture, above its strip, as the one judged at full or half
size in change 09. The images of the final run are kept in `data/screens/accepted/10/`
and, for the report, on the owner's machine; none is in git.

| Area | View | Layers | Failed checks | Area items | Verdict | Screenshot (name, SHA-256 prefix) | Note |
|---|---|---|---|---|---|---|---|
| bangkok | overview | all | none | all items of the area met (as judged in 06 to 09) | pass | `bangkok-overview.png` 5b0daff90f35d377… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| bangkok | river-bridges | all | none | all items of the area met (as judged in 06 to 09) | pass | `bangkok-river-bridges.png` 72419fe33d522c8f… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| bangkok | rama8-bridge | all | none | all items of the area met (as judged in 06 to 09) | pass | `bangkok-rama8-bridge.png` d985cea6bf1af477… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| bangkok | elevated-rail | all | none | all items of the area met (as judged in 06 to 09) | pass | `bangkok-elevated-rail.png` 642ce3ba143ccec9… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| bangkok | expressway | all | none | stacked lanes not in frame | known issue (owner) | `bangkok-expressway.png` a792f56626a0fd2c… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| bangkok | canals | all | none | all items of the area met (as judged in 06 to 09) | pass | `bangkok-canals.png` 03e152fb690f5cbb… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| bangkok | old-town | all | none | all items of the area met (as judged in 06 to 09) | pass | `bangkok-old-town.png` dcd2cf5ef275443a… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| tokyo | overview | all | none | all items of the area met (as judged in 06 to 09) | pass | `tokyo-overview.png` b9bd33da3772a0f7… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| tokyo | palace-moats | all | none | all items of the area met (as judged in 06 to 09) | pass | `tokyo-palace-moats.png` d06bdc5e138a6125… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| tokyo | tokyo-station | all | none | all items of the area met (as judged in 06 to 09) | pass | `tokyo-tokyo-station.png` 6d2f648d349c7e5b… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| tokyo | shuto-expressway | all | none | all items of the area met (as judged in 06 to 09) | pass | `tokyo-shuto-expressway.png` fb155a27e6e45f08… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| tokyo | marunouchi-towers | all | none | all items of the area met (as judged in 06 to 09) | pass | `tokyo-marunouchi-towers.png` 3a6fc977d826a3ba… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| tokyo | dense-houses | all | none | all items of the area met (as judged in 06 to 09) | pass | `tokyo-dense-houses.png` dd08f76191c59bbd… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| osaka | overview | all | none | all items of the area met (as judged in 06 to 09) | pass | `osaka-overview.png` e42de16d199dfab7… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| osaka | nakanoshima | all | none | all items of the area met (as judged in 06 to 09) | pass | `osaka-nakanoshima.png` 032c4789b770aeeb… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| osaka | castle-moats | all | none | all items of the area met (as judged in 06 to 09) | pass | `osaka-castle-moats.png` 2aec821b84b8f93f… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| osaka | dotonbori | all | none | all items of the area met (as judged in 06 to 09) | pass | `osaka-dotonbori.png` e3091f9b6efc3493… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| osaka | west-waterfront | all | none | all items of the area met (as judged in 06 to 09) | pass | `osaka-west-waterfront.png` 326ddde39330fa08… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| kamikochi | overview | all | none | all items of the area met (as judged in 06 to 09) | pass | `kamikochi-overview.png` 57ffc92b649d35d3… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| kamikochi | kappa-bridge | all | none | all items of the area met (as judged in 06 to 09) | pass | `kamikochi-kappa-bridge.png` a531feb031af6809… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| kamikochi | taisho-pond | all | none | all items of the area met (as judged in 06 to 09) | pass | `kamikochi-taisho-pond.png` f5073f93ce2d55a8… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| kamikochi | forest-trails | all | none | all items of the area met (as judged in 06 to 09) | pass | `kamikochi-forest-trails.png` b405b7360a3a7954… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| kamikochi | streams | all | none | all items of the area met (as judged in 06 to 09) | pass | `kamikochi-streams.png` caafb4e2ed6a0dc2… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| boston | overview | all | none | all items of the area met (as judged in 06 to 09) | pass | `boston-overview.png` facb5b296a145b11… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| boston | financial-district | all | none | all items of the area met (as judged in 06 to 09) | pass | `boston-financial-district.png` 99ce6e4b67c3b85c… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| boston | boston-common | all | none | all items of the area met (as judged in 06 to 09) | pass | `boston-boston-common.png` 4c555f1aa2f1758c… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| boston | charles-river | all | none | all items of the area met (as judged in 06 to 09) | pass | `boston-charles-river.png` ffc739df6914c5f5… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |
| boston | back-bay | all | none | all items of the area met (as judged in 06 to 09) | pass | `boston-back-bay.png` a802950fa80517bf… | 0 pixels differ above the strip from the accepted image of 09; looked at on a contact sheet. |

## Numbers and report (tasks 4.1 to 5.3)

The numbers of `docs/reports/POC-result.md` were taken from the five bake reports of the
final bake and from `shots.json` of the final run by one script, and the frame rates
from six one-second samples at each overview. The Tokyo bake was profiled with
`cProfile` (80 % of 18.8 s in Python-level functions under the profiler); the profile is
kept with the local data, not in git. The share was taken over the whole bake: the
profiler does not split it by step, which the task asked for. The report links only to
files in git; its 28 images stay out of git, and it gives the commands that make them. `docs/ARCHITECTURE.md` and the
status in `README.md` are updated.

## Not tested (task 6.3)

- Linux, and any other machine; browsers other than Edge 158; a windowed browser.
- Releases other than 2026-11-18.0; areas other than the five.
- Python's share of time per bake step (only over the whole bake).
- The forest sources not chosen, the `trees` layer and the failed merge on real data.
