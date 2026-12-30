# Tasks

**Acceptance is a visual comparison with photographs of the real places.** Develop each rule independently from the project's own data, observations and tests. Do not consult,
import or adapt outside implementations. Do not special-case a place.

## 1. Establish the comparison

- [x] 1.1 Create `change/106-natural-landscape` from the base branch in the project root. Verify that `git log -1` shows the base's tip and `git status` lists only uncommitted OpenSpec changes.
- [x] 1.2 Choose at least twelve places: steep faces, scree and overlapping ridges in the Hotaka range, the valley floor of Kamikōchi with the river, forest edges and slopes, wooded banks, a wide river, a moat and a waterfront with a bridge in the cities. In `acceptance.md` record for each a photograph with source, author, licence and address, and three to six visible facts. Reserve a third of the places before tuning.
- [x] 1.3 Take the pictures of these places and of the named views before any change, and measure the frame time on both graphics, the opening and the memory, in full and drawn light, for Kamikōchi, Tokyo and Bangkok. Verify that before and after can use the same camera, size and files.

## 2. The parts, one after another

After each part look at its places at once, then in a flight; keep it, narrow it or drop it, with the reason in `acceptance.md`; measure what it costs; update the drawing document.

- [x] 2.1 Mountains: broken rock without a hatching that repeats, scree by the ground above it and with stones in it, a gradual change into grass, meadows of one family of greens on both sides of a ridge. Verify that no border runs along the triangles of the terrain and that nothing sparkles in a flight.
- [x] 2.2 Ridges: light from the side and haze. Verify that the river and the paths of the valley are as clear from above as before, and that the fog and its slider are unchanged.
- [x] 2.3 Forests: groups of one kind in place of an even mixture, clearings, uneven edges, a mix that changes with height and slope. Verify by a test that the same trees stand on every opening, from a joined file and from its tiles, and that mapped trees and the template trees of `?treestep=` are where they were.
- [x] 2.4 Water and banks: see first what the margin, the channel and the shadow of a bridge look like now on a wide river, a moat and a stream, then improve what does not read. Verify that the shoreline is clear on narrow streams too, and that no seam shows at a tile border.
- [x] 2.5 Soft shadows where trees and walls meet the ground. Verify that none lies on water or on a deck above.
- [x] 2.6 Reflections: the same waterfront without, with a tint of the sky and with what stands on the bank, still and in a flight past bridge piers. Choose by the pictures and the cost, and remove the code of what is not chosen.

## 3. Verification and delivery

- [x] 3.1 Repeat the measurements of 1.3. Verify that opening, frame time and memory are not above those of before beyond the spread; where a part costs more, say how much and what it gives, and leave it out drawn light.
- [x] 3.2 Shoot every named view with `node viewer/tools/shoot.mjs --all --run <run>`, open every PNG and judge it against the `visual-acceptance` spec, one row per view. Verify that the plain and the model look are unchanged.
- [x] 3.3 Judge all target and reserved places against their photographs, before and after. Verify that every part that is kept makes a place visibly better and none worse. A missing photograph cannot establish acceptance.
- [x] 3.4 Deliver `data/106-natural-landscape/before-after.html` outside git with `viewer/tools/compare.mjs`: every pair with a curtain, the photograph with its credit, the facts, both verdicts and what still differs. Verify that it opens offline and the curtain works by mouse, touch and keys.
- [x] 3.5 Run the project's checks for what changed. List in `acceptance.md` every view not taken, every dropped trial and everything not checked.
