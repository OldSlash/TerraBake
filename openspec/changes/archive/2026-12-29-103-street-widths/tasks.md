# Tasks

**Acceptance is a comparison with photographs of the real places, of the whole place and not of the mended fault alone.** Do not consult, import or adapt outside implementations. Do not special-case a place.

## 1. Establish the comparison

- [x] 1.1 Create `change/103-street-widths` from the base branch in the project root and verify its tip and a clean `git status` but for OpenSpec changes.
- [x] 1.2 Count over the five areas and one hill town: pieces much wider than the street they belong to, houses on a drawn roadway, one-way roads drawn half as wide as their street. Measure the kerbs of at least 30 carriageways on clear aerial images, keep about half of them and at least six places for the end, and name those that are right today. Include Kenmore Square, McCarthy Highway, Land Boulevard and Commonwealth Avenue Mall in Boston and the house in the fork at Cerro Concepción in Valparaíso.
- [x] 1.3 Take the baseline of all places from above, from the side and at street level.

## 2. Widths

For each rule: a test that fails before and one for what must stay, then the kerbs measured on the aerial images and the places looked at from the side. Keep only what lowers the error and makes no place worse.

- [x] 2.1 Doubt stated widths, too large or too small, by the walks beside the road and its twin carriageway; share the width of a whole street; show islands; keep shared pavement of motorways unbroken.
- [x] 2.2 Decide assumed widths for a whole way between junctions, so that no house stands on the roadway and broad streets are not drawn narrow.
- [x] 2.3 Part the streets around what stands in a fork and lead one width into the other with a taper.
- [x] 2.4 Verify that mouths, corners, wedges, lines, trees and supports of the earlier changes still fit the new edges.

## 3. Verification and delivery

- [x] 3.1 Compare natural, model and plain views with and without terrain, joined and tiled views at seams, and the plain view with the GLB export.
- [x] 3.2 Run the checks of the project for the touched code and require all to pass.
- [x] 3.3 Shoot every named view on terrain, compare it with the baseline and open every picture that differs. Record one row per view in `acceptance.md`.
- [ ] 3.4 (the reader's part is still to be done; Koishikawa is worse) Judge all target and reserved places as the design says, first from the photograph. Have a reader who does not know the change confirm the verdicts. No place may be worse.
- [ ] 3.5 (draws, triangles and bytes are counted; times and memory are still to be measured, and the comparison with `main`) Compare real draws, triangles, frame time, opening time and memory with the state before the change and with `main`. State the load of the machine. Nothing may be over 3 % worse beyond the spread.
- [x] 3.6 Deliver the offline page `data/103-street-widths/before-after.html` with photographs, credits, the full lists and both verdicts, and test it by mouse, touch and arrow keys.
- [x] 3.7 List in `acceptance.md` every fault still seen, every view not taken and every untested case.
