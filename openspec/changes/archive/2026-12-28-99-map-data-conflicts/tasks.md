# Tasks

**Acceptance is a visual comparison with photographs of the real places.** Judge relative heights, building outlines and open passages at each level. Deliver this change's own offline HTML file with an interactive before/after curtain.

Develop each rule independently from the project's own data, observations and tests. Do not consult, import or adapt outside implementations. Do not special-case a place.

## 1. Establish the comparison

- [x] 1.1 Create `change/99-map-data-conflicts` from `main` in the project root. Verify that `git log -1` shows the tip of `main` and `git status` lists only uncommitted OpenSpec changes.
- [x] 1.2 Select a suspected height outlier, a real covered passage and a building close to a bridge. In `acceptance.md`, identify the defect and expected result, record each photograph's source, author, licence and address and list three to six visible facts per place. Verify the angle shows the feature. Reserve at least six places before tuning and keep them for final review.
- [x] 1.3 Capture this change's baseline once across Bangkok, Tokyo around the Imperial Palace, Osaka, Kamikōchi and Boston. Verify that each pair can use the same data selection, camera, image size, look, lighting, terrain and layers. Preserve native outputs for both tile modes before any bake change.

## 2. Uncertain map data

Trace each defect from source to bake to drawing. For each rule, test the fault and a case that must stay intact, inspect the affected view immediately and update the relevant topic documentation. In `acceptance.md`, record the task number, places, cause and reasons for keeping, narrowing or dropping the rule.

- [x] 2.1 Test whether comparable neighbours help identify implausible default heights. Hide known heights in a sample and compare estimates with the hidden values, the current fallback and photographs. Record where the estimate fails and verify that recorded heights and their sources stay unchanged.
- [x] 2.2 Resolve false overlaps between streets and buildings. Check inferred widths first and verify that real entrances, covered passages and tunnels survive.
- [x] 2.3 Separate buildings from bridge structures where the evidence supports it. Check that no inferred support pierces a roof and no real building is removed on the strength of a plan overlap.

## 3. Verification and delivery

- [x] 3.1 Compare natural, model and plain views with and without terrain. Check joined and tiled views at seams. Where shared geometry changes, resolve unexplained differences between the plain view and GLB export.
- [x] 3.2 If baked bytes can change, compare point sets and grid strips against the previous native bytes in all five areas. Explain each difference and verify repeatable bytes. Run the applicable checks in AGENTS.md for the affected code and require all to pass.
- [x] 3.3 Shoot every named view with `node viewer/tools/shoot.mjs --all --run <run>` and the affected variants. Open every PNG, inspect motion and judge the area checks. Verify one row per view in `acceptance.md`.
- [x] 3.4 Review all target and reserved places against real photographs. Grade each fact before and after. Require a visible improvement for every retained rule, no worse place and an explanation for every partial match. Missing photographs cannot establish acceptance.
- [x] 3.5 Use `viewer/tools/compare.mjs` to deliver `data/99-map-data-conflicts/before-after.html` outside git. Check every named pair with before on the left and after on the right. Under each target pair include the real photograph, credit, facts, both verdicts and remaining differences. Open the self-contained file offline, test the curtain by mouse, touch and arrow keys and give the owner its path.
- [x] 3.6 Reconcile the record with the planned views and tasks. List every view not taken, missing photograph, unverified case, rejected trial and untested check in `acceptance.md`. State explicitly when nothing is missing.
