# Tasks

**Acceptance is a visual comparison with photographs of the real places.** Judge connected deck edges, genuine gaps, lower passages and the approach profile. Deliver this change's own offline HTML file with an interactive before/after curtain.

Develop each rule independently from the project's own data, observations and tests. Do not consult, import or adapt outside implementations. Do not special-case a place.

## 1. Establish the comparison

- [x] 1.1 Create `change/97-bridge-clearance` from `main` in the project root. Verify that `git log -1` shows the tip of `main` and `git status` lists only uncommitted OpenSpec changes.
- [x] 1.2 Select a connected ramp, parallel spans and an oblique crossing viewed from above and below. In `acceptance.md`, identify the defect and expected result, record each photograph's source, author, licence and address and list three to six visible facts per place. Verify the angle shows the feature. Reserve at least six places before tuning and keep them for final review.
- [x] 1.3 Capture this change's baseline once across Bangkok, Tokyo around the Imperial Palace, Osaka, Kamikōchi and Boston. Verify that each pair can use the same data selection, camera, image size, look, lighting, terrain and layers. Preserve native outputs for both tile modes before any bake change.

## 2. Bridges

Trace each defect from source to bake to drawing. For each rule, test the fault and a case that must stay intact, inspect the affected view immediately and update the relevant topic documentation. In `acceptance.md`, record the task number, places, cause and reasons for keeping, narrowing or dropping the rule.

- [x] 2.1 Make connected deck edges meet cleanly at branches. Check for stray end faces, broken barriers and flicker while preserving gaps between independent decks.
- [x] 2.2 Check clearance over the full width of roads, walks and railways. Verify from above and below that supports, deck edges and barriers leave each passage open.
- [x] 2.3 Remove false bumps and dips at bridge approaches. Check the profile from the side and along the road, preserving deck anchors and real changes in grade.

## 3. Verification and delivery

- [x] 3.1 Compare natural, model and plain views with and without terrain. Check joined and tiled views at seams. Where shared geometry changes, resolve unexplained differences between the plain view and GLB export.
- [x] 3.2 If baked bytes can change, compare point sets and grid strips against the previous native bytes in all five areas. Explain each difference and verify repeatable bytes. Run the applicable checks in AGENTS.md for the affected code and require all to pass.
- [x] 3.3 Shoot every named view with `node viewer/tools/shoot.mjs --all --run <run>` and the affected variants. Open every PNG, inspect motion and judge the area checks. Verify one row per view in `acceptance.md`.
- [x] 3.4 Review all target and reserved places against real photographs. Grade each fact before and after. Require a visible improvement for every retained rule, no worse place and an explanation for every partial match. Missing photographs cannot establish acceptance.
- [x] 3.5 Use `viewer/tools/compare.mjs` to deliver `data/97-bridge-clearance/before-after.html` outside git. Check every named pair with before on the left and after on the right. Under each target pair include the real photograph, credit, facts, both verdicts and remaining differences. Open the self-contained file offline, test the curtain by mouse, touch and arrow keys and give the owner its path.
- [x] 3.6 Reconcile the record with the planned views and tasks. List every view not taken, missing photograph, unverified case, rejected trial and untested check in `acceptance.md`. State explicitly when nothing is missing.
