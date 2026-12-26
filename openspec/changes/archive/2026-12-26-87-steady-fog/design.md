# Design

## Context

Each look had its own fog, with near and far limits that were multiples of the distance between the
camera and its target. None became whole: the model look stopped at 94 %. Meshes are selected in cells
by the camera's frustum (`selectView`), so a nearer far plane alone leaves out what lies behind it.

## Goals / Non-Goals

**Goals:** fog that stays while one zooms in; nothing drawn behind it; a way to turn it off.

**Non-Goals:** a lighter picture of a whole map seen from afar.

## Decisions

**A distance from the camera, 1.5 km, chosen by the owner.** The first half of it is clear, then the fog
closes by a `smoothstep`. Cutting at 8 km was measured first: on maps of 10 km it leaves out 0 to 3 % of
the triangles in views from up to 1.5 km, at 4 km 38 to 43 % from 500 m.

**From afar it goes farther off:** twice the distance to the target and three times the height over the
ground, whichever is more. With less, the target or the ground under the camera lies in the fog. The
height is taken because the target may hang in the air close to a camera that stands high. With the
default the distance begins to matter from 750 m.

**The fog ends in what is behind it.** Otherwise a mountain that is cut off shows as a pale shape before
the sky. The natural and the model look work the colour of the sky out of the line of sight, so their fog
takes the same function. The sky of the plain look is a gradient over the height of the picture; its
materials get that gradient in the place of three.js's fog text (`plainFog`), and where that look has one
colour behind, the fog has it too.

**The far plane is where the fog is whole.** The model and the plain look measure the fog by depth, the
natural one by distance, which is never less than the depth: at the plane it is whole in all three. The
held view, a wider one that a selection is kept for, reached twice as far as the camera; now 1.1 times
and its room to move, and it is given up when the far plane comes nearer by a fifth, or moving the slider
would leave out nothing.

**The edge of the map in the natural look** lies in haze of its own when seen from low, however near it
is. That haze now begins no nearer than the fog.

**The slider goes by equal parts, not by equal metres** (500 m to 20 km), since 500 m more matter at 1 km
and not at 15. Its last twenty-fifth is no fog. Nothing is prepared anew: the next frame draws it.

**`?asis=1` has no fog by itself.** It is there to compare all of two files.

## Risks / Trade-offs

- Mountains behind a city are gone at the default → the slider.
- Over a whole map as much is drawn as before.
