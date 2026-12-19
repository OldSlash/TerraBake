# Proposal

## Why

`46-native-bake-fixes` changed how both bakers fetch and bake terrain, and checked it on
synthetic fetches only, because no terrain fetch on this machine reaches the cases it
changed.

Problems the change solves (from the bakes and fetches of 46 on this machine):

- No terrain fetch has a stored tile beside an absent one at its finest zoom. The coarser
  tiles a fetch now stores along such an edge, and the heights a bake then gives the points
  beside it, were seen only on a synthetic Mapterhorn server, where a fetch by the old rule
  left 2 412 of 161 604 points without data and one by the new rule left none.
- In grid mode only Bangkok's terrain fetch holds the elevation tiles its grid tiles need;
  for Boston, Kamikōchi, Osaka and Tokyo both bakers stop. So the terrain of four of the
  five test areas was never baked in grid mode by either baker.
- An anchor taken from another area's terrain tile, the terrain tiles of another area
  brought up to date, and the anchors of a joined terrain file were compared between the
  bakers on fixtures only: no two areas with terrain share a strip here, and every terrain
  report of a test area gives 0 for both counters.

## What Changes

- The terrain of the five test areas is fetched again for their grid tiles by both bakers,
  into a data folder of this change, and the two fetches are compared.
- City and terrain of the five areas are baked in grid mode by both bakers and compared.
- Osaka and the local extra area Kobe, which share strip 135, are baked with their terrain
  in both orders by both bakers and compared.
- An area with an edge at Mapterhorn's finest zoom is found with the provider's coverage
  index, fetched and baked by both bakers, and its terrain views are shot and judged.

No requirement changes. A difference the comparisons find is recorded; it is fixed here
when the fix is a few lines in one place, and named for a change of its own otherwise.

Out of scope: terrain in a world run, and the fixes of `49-native-join-differences` and
`50-native-terrain-differences`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None.

## Impact

- Downloads of elevation tiles from GSI and Mapterhorn, into a data folder of this change
  (ignored); their count and bytes are recorded.
- `acceptance.md` of this change; native or reference code only where a difference is small
  enough to fix here.
