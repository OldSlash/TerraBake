# Looks of the viewer in a GLB: verification

Windows x64, release build, the five joined maps on terrain with the mapped trees.

## Results

- **Plain export.** By default, with `--small` and with `--editable`: the SHA-256 of all 15 files of the five areas is that of the exporter before the change.
- **Threads.** One and eight threads give the same bytes: a flat golden map, one on terrain, and a tile of Boston and of Kamikōchi, natural grouped and model editable (`glb/tests/looks.rs`).
- **Houses.** 1,024 houses by lot, drawn by the viewer's shaders for the model look, the natural one and that on a map of mountains: kind of front and what the roof carries are the same for all, the colours within one step of 255.
- **Khronos validator.** No error and no warning on both looks of the five areas, on the editable model of Boston, on editable tiles of Boston and Tokyo in both looks, on the small form of Kamikōchi in both looks and on Kamikōchi with `--trees` in the natural look.
- **Editing.** On tile `0_0` of Tokyo in three.js with its own loader alone, in both looks: house `buildings_301` was lifted by 25 m and painted red; its windows and roof went with it, the place and the colours of `buildings_302` beside it stayed, and no two meshes share geometry.
- **Cost.** Grouped, natural adds 73.5 to 100.3 % to the GLB and model 33.9 to 91.5 %; editable 71.0 to 110.4 % and 32.7 to 49.1 %. The export takes 15 to 25 % and 10 to 20 % longer. All numbers are in [docs/glb.md](../../../../docs/glb.md#looks).
- **Interfaces.** The C flags and their refusals are tested in the crate; the C# smoke test passes with both looks.

## Views

Every view was drawn in three.js with nothing but its own loader, a sky light and a sun, from the camera of the viewer's picture without haze, and
judged beside that. All 104 pairs were looked at side by side at a fifth of their size, those marked *large* at a third or a half. "Good": the same houses, fronts, roads, ground and water are recognised at once; light, shadow and sky differ.

| Area | View | Natural | Model |
|---|---|---|---|
| Boston | overview | good | good |
| Boston | financial-district | good | good |
| Boston | boston-common | good | good |
| Boston | charles-river | good | good |
| Boston | back-bay | good, looked at large | good, looked at large |
| Boston | markings | good, looked at large | good, looked at large |
| Boston | seam-river | good | good |
| Boston | seam-harbour | good | good |
| Boston | hill-corner | good | good |
| Kamikōchi | overview | good, looked at large | good, looked at large |
| Kamikōchi | kappa-bridge | good, looked at large; forest without its trees, soft edges of rock | good, looked at large; forest without its trees |
| Kamikōchi | taisho-pond | good; forest without its trees, soft edges of rock | good; forest without its trees |
| Kamikōchi | forest-trails | good; forest without its trees | good; forest without its trees |
| Kamikōchi | streams | good, looked at large; forest without its trees, soft edges of rock | good; forest without its trees |
| Kamikōchi | slope-road | good; forest without its trees, soft edges of rock | good, looked at large; forest without its trees |
| Kamikōchi | seam-switchback | good; forest without its trees, soft edges of rock | good; forest without its trees |
| Kamikōchi | slope-corner | good, looked at large; forest without its trees, soft edges of rock | good; forest without its trees |
| Tokyo | overview | good | good |
| Tokyo | palace-moats | good, looked at large | good |
| Tokyo | tokyo-station | good, looked at large | good, looked at large |
| Tokyo | shuto-expressway | good, looked at large | good |
| Tokyo | marunouchi-towers | good | good |
| Tokyo | chidorigafuchi-portal | good | good |
| Tokyo | hama-rikyu-expressway | good | good |
| Tokyo | palace-walls | good | good |
| Tokyo | aoyama | good | good |
| Tokyo | dense-houses | good, looked at large | good, looked at large |
| Tokyo | markings | good | good |
| Tokyo | viaduct-edge | good, looked at large | good, looked at large |
| Tokyo | seam-expressway | good | good |
| Osaka | overview | good | good |
| Osaka | nakanoshima | good | good |
| Osaka | castle-moats | good | good |
| Osaka | dotonbori | good | good |
| Osaka | castle-walls | good, looked at large | good |
| Osaka | minatomachi | good | good, looked at large |
| Osaka | yodogawa-portal | good | good |
| Osaka | nakanoshima-line | good | good, looked at large |
| Osaka | west-waterfront | good | good, looked at large |
| Osaka | markings | good, looked at large | good |
| Osaka | viaduct-edge | good | good |
| Osaka | seam-river | good | good |
| Bangkok | overview | good | good |
| Bangkok | river-bridges | good, looked at large | good |
| Bangkok | rama8-bridge | good | good |
| Bangkok | elevated-rail | good | good, looked at large |
| Bangkok | markings | good | good |
| Bangkok | expressway | good, looked at large | good |
| Bangkok | canals | good | good, looked at large |
| Bangkok | viaduct-edge | good | good |
| Bangkok | old-town | good | good |
| Bangkok | seam-river | good | good |

In `&shapes=1` of the viewer: `back-bay` in both looks, one with two layers switched off, `kappa-bridge` in the natural look with template trees, and `back-bay` of a plain GLB, which looks as before.

## What differs from the viewer

- No shadows, no shade between houses, no haze and no mirror of the sky: façades of glass and walls away from the sun are darker.
- Forests are thinner with `--trees` (a tree every 20 m for one every 7.6 m) and a plain surface without it.
- Rock, loose rock and snow go over softly, over 20 m; in the viewer their edge is sharp.
- Left out in the natural look: machine rooms, hatches and roof lights, pavements beside the roads; in both looks the light line on top of the walls. Ground without houses beside large rail yards is greener than in the viewer.
- Dashes of lanes begin at the start of a road, and lane lines are as wide as the texture of their number of lanes makes them.
- On decks a short way between two junctions keeps its lines, which the viewer leaves out there.

## Not tested

- Blender, Unity, Godot, Unreal and every other program but three.js. Blender is not on this machine. Vertex colours are confirmed by documentation for Unity's glTFast alone.
- Linux. The rules use no library function whose last digit may differ, but the bytes were compared on Windows only.
- Template trees with `--editable` in a look on a whole mountain map: each tree then has its own geometry, 116 or 265 vertices in the natural look, and the file becomes very large.
- The colours of the ground, the water and the trees are held to the viewer by eye alone.
