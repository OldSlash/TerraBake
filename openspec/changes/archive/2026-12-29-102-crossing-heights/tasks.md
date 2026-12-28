# Tasks

**Acceptance is a comparison with photographs of the real places, of the whole place and not of the mended fault alone.** Do not consult, import or adapt outside implementations. Do not special-case a place.

## 1. Establish the comparison

- [x] 1.1 Create `change/102-crossing-heights` from the base branch in the project root and verify its tip and a clean `git status` but for OpenSpec changes.
- [x] 1.2 Count over the five areas: bridges with too little room above a road, railway or walk, ramps near their joint apart; roads that rise like a wall; walks that hop over a road of their level, stairs apart; junctions made of deck pieces at several heights. Choose targets from them, among them Charlesgate and Commonwealth Avenue over the Turnpike in Boston, and reserve at least six other places. Write the full list of what each photograph shows before any drawing is opened.
- [x] 1.3 Keep the sets, joined files and grid strips of before, and take the baseline of all places from above, from the side and from beneath.

## 2. Heights and junctions

For each rule: a test that fails before and one for what must stay, then the affected places at once beside their photographs. Keep only what is better and nowhere worse.

- [x] 2.1 Decide which of two crossing lines is above and keep them apart by the full clearance. Look at a sample of every kind of pair whose order or height changes.
- [x] 2.2 Let short bridges over water lie as low as their road.
- [x] 2.3 Give joined deck pieces of one level one platform and lay walks, cycleways and tracks of that level into it.
- [x] 2.4 Spread a wall in a road along its approach.
- [x] 2.5 Draw a junction on a deck as one surface with a railing along its outer edge, in every look and in the GLB export.

## 3. Verification and delivery

- [x] 3.1 Compare natural, model and plain views with and without terrain, joined and tiled views at seams, and the plain view with the GLB export.
- [x] 3.2 Compare the point sets and the grid strips with the files of before, explain every kind of difference, give the cost in bytes for the five areas and verify that a second bake gives the same bytes. Run the checks of the project for the touched code and require all to pass.
- [x] 3.3 Shoot every named view on terrain, compare it with the baseline and open every picture that differs. Record one row per view in `acceptance.md`.
- [ ] 3.4 (the reader's part is done for changes 96 to 104 together) Judge all target and reserved places as the design says, first from the photograph. Have a reader who does not know the change confirm the verdicts. No place may be worse.
- [ ] 3.5 (times and memory are measured for changes 102 to 104 together) Compare real draws, triangles, frame time, opening time and memory with the state before the change and with `main`. State the load of the machine. Nothing may be over 3 % worse beyond the spread.
- [x] 3.6 Deliver the offline page `data/102-crossing-heights/before-after.html` with photographs, credits, the full lists and both verdicts, and test it by mouse, touch and arrow keys.
- [x] 3.7 List in `acceptance.md` every fault still seen, every view not taken and every untested case.
