# Tasks

**Acceptance is a comparison with photographs of the real places, of the whole place and not of the mended fault alone.** Do not consult, import or adapt outside implementations. Do not special-case a place.

## 1. Establish the comparison

- [x] 1.1 Create `change/104-median-piers` from the base branch in the project root and verify its tip and a clean `git status` but for OpenSpec changes.
- [x] 1.2 Collect photographs of elevated railways and roads in Bangkok, Tokyo, Osaka and Boston that show where the supports stand, at least twelve places, six of them reserved. Write down for each: one column or two, on the median, the walk or beside the road, the shape of the head. Say what the rule is in each city and where it differs.
- [x] 1.3 Count supports, frames, columns on walks and the longest ways without a support, and take the baseline from beneath and from the side.

## 2. Supports

For each rule: a test that fails before and one for what must stay, then the places at once beside their photographs.

- [x] 2.1 Keep decks on columns in the strip between the carriageways and on islands; stand a railway on a row of closed frames only where a trench with lanes is the very middle of the street it follows, with a carriageway and room behind the kerb on both sides. List every place of the five areas where that takes effect and what bears it out.
- [x] 2.2 Give the columns a head under the deck.
- [x] 2.3 Build frames that carry the deck, with the thickness of the photographs; remove all others: under road decks, at ramps beside a deck, at single crossings, on one side alone.
- [x] 2.4 Verify that no deck is barer than before and that the tracks, ramps and lanes cleared before stay free.
- [x] 2.5 Stand rails above a street as far apart as the photographs show, on their own ground as before, told apart by the data alone.
- [x] 2.6 Bring the time of placing the supports back to that before the change as far as it goes, with every support the same.

## 3. Verification and delivery

- [x] 3.1 Compare natural, model and plain views with and without terrain, joined and tiled views at seams, and the plain view with the GLB export.
- [x] 3.2 Run the checks of the project for the touched code and require all to pass.
- [ ] 3.3 Shoot every named view on terrain, compare it with the baseline and open every picture that differs. Record one row per view in `acceptance.md`. (Done so far: the natural look on terrain, before and now, with a row for each view that shows another support. Left: the full round after the merge with the other change.)
- [ ] 3.4 Judge all target and reserved places as the design says, first from the photograph. Have a reader who does not know the change confirm the verdicts. No place may be worse. (Done so far: the first verdict of all places. Left: the second reader.)
- [ ] 3.5 Compare real draws, triangles, frame time, opening time and memory with the state before the change and with `main`. State the load of the machine. Nothing may be over 3 % worse beyond the spread. (Done so far: real draws, triangles, vertices and buffers. Left: frame time, opening time and memory after the merge.)
- [ ] 3.6 Deliver the offline page `data/104-median-piers/before-after.html` with photographs, credits, the full lists and both verdicts, and test it by mouse, touch and arrow keys. (Done so far: the page with the first verdict, tested. Left: the second verdict.)
- [x] 3.7 List in `acceptance.md` every fault still seen, every view not taken and every untested case.
