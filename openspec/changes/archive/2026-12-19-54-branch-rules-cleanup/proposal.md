# Proposal

## Why

The branch `feature/python-to-rust` brought tracked files that do not follow the rules of
`AGENTS.md`, and one measurement those rules ask for before a format is extended was not
made. They are put right before the branch goes into `main`.

Problems the change solves (counted with `git grep` on the branch after
`46-native-bake-fixes`):

- **Documents in another language.** Eight reports under `docs/reports/` are not written in
  English (`landscape-viewer.md`, `map-performance.ru.md`, `standalone-decisions.md`,
  `tokyo-roads-relief.md`, `tokyo-startup-optimized.md`, `tokyo-viewer-lighting.md`,
  `viewer-visibility.md`, `world-studio-decisions.md`), and `README.md` links one of them as
  such. Everything in the project is English.
- **Tracked files name what is not in git.** Three reports and `native/tests/plan.py` give
  commands under `.tools/task-queue/`, which is ignored, and one report names a branch of a
  coding tool.
- **Samples in Cyrillic.** `native/tests.rs` (a file name) and
  `native/tests/extras_parity.py` (a street and a place name) hold sample text in Cyrillic;
  samples use neutral places.
- **The cost of the optional fields.** The companion file of a tile holds up to nine fields.
  Its cost was measured for five of them and on Kamikōchi alone (349 862 bytes over 100
  tiles, 21.8 % of the city bytes, in `docs/reports/game-map-data.md`); the rule asks for
  bytes and percent on the five test areas, for the file and for the whole set, for each
  option. For the four newer fields nothing was measured.
- **The four newer fields are not in the contract.** `docs/game-map-data.md` lists five
  fields with their bits and payloads; `building_names`, `speed_limits`,
  `prohibited_transitions` and `operating_status` are described only in
  `docs/interim-release.md`, without their bits.

## What Changes

- The eight reports are rewritten in English with the numbers they hold, nothing measured
  anew, and the link in `README.md` loses its note on the language. The file
  `map-performance.ru.md` is renamed without `.ru`.
- The commands under `.tools/task-queue/` are replaced by the commands of tracked scripts
  that do the same, and the branch name is taken out.
- The Cyrillic samples are replaced by samples in Latin letters and in Japanese, which the
  tests already use, so that text outside ASCII is still tested.
- The cost of each of the nine fields and of all together is measured on the five test
  areas and recorded in `docs/reports/game-map-data.md`.
- The contract table of `docs/game-map-data.md` lists the nine fields with their bits and
  payloads.

No requirement changes: the fields' behaviour is in `game-tile-extras` and
`map-publication` already.

Out of scope: the authors of the branch's commits; the `version` field of the companion
file, which the owner decides against the rule that formats have no versions; the
PowerShell scripts of the build; a build for Linux; `viewer/world-land.bin`, whose origin
`docs/world.md` gives.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None.

## Impact

- `docs/reports/` (eight files, one renamed), `README.md`, `docs/game-map-data.md`,
  `docs/reports/game-map-data.md`, three reports' command lines, `native/tests/plan.py`,
  `native/tests.rs`, `native/tests/extras_parity.py`.
- Bakes of the five test areas with the optional fields on, into a data folder of this
  change (ignored).
- No code of either baker changes.
