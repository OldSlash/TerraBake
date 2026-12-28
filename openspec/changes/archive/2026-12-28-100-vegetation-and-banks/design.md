# Design

## Context

Individual trees and forest templates follow different placement rules. Shorelines and land cover can share a narrow boundary that changes appearance with distance.

## Goals / Non-Goals

Keep trunks away from travelled surfaces while retaining planted islands, paths and genuine narrow banks. Work from local data, project code, synthetic tests and licensed photographs. Keep rules independent of other implementations and individual locations.

## Decisions

### Trunks and competing surfaces

The viewer tests tree positions and separately controls the visibility of distant detail. Check the trunk position against occupied ground at its level. Clearing every overhanging crown would remove legitimate trees beside a path. Follow a bank while panning and zooming across a tile seam. A single still image can miss alternating surfaces and abrupt disappearance.

A mapped tree is a real tree, and the photographs show it at the edge of the walk, a few metres beside the place a drawn roadway covers. So it moves to the nearest free place, at most 6 m, and is left out only where there is none. Template trees stand for no real tree and are left out. The places are worked out once in whole units of the file, in one step that all looks read, so that a map gives the same trees each time, joined or tiled, and the export can hold the same rule.

A median between two carriageways that both state the width of the whole street offers no free place. There the row of trees is the better witness, and the stated width ends before it. The line of such a carriageway is often not in its middle, so trees on one side do not say where the other kerb lies. Laid over aerial photographs, that kerb lies about halfway between as far as on the side of the trees and as far as the stated width and the walk allow; the line moves over accordingly.

### Car parks below the ground

The source puts underground car parks on a level below 0, and the bake drew them over the park above. They keep only what lies beside parks, grass and woods. Dropping every area below level 0 was tried and withdrawn: the level is only an order of drawing for plazas and platforms, and real paving was lost.

### Independent visual acceptance

The existing comparison tool embeds photographs, captions and verdicts in one HTML file. Capture the baseline from the starting state of this change. Keep camera, data selection, image size, lighting, look and layers fixed within each pair. Include a planted island, a path through trees and a narrow wooded bank across a tile edge. Use the page to judge trunk positions, planted islands and continuity of real banks and paths against the real places.

Apply the existing photographic review method. List three to six distinct visible facts per place in advance. Reserve at least six places for the final review, counting each location once across all views. Rate each fact before and after as "yes", "partly" or "no". A place is "like" if no fact is "no" and at most one is "partly". Explain each "partly like" verdict. Reject "not like", missing evidence or a regression. Retain a rule only if a photographed example visibly improves.

## Risks / Trade-offs

Removing all small strips can erase a real shore. Verify the bank against photographs, then compare moving views with the same camera path across tiles and the joined file. Use a comparable photograph when an angle or a changed layout obscures the evidence.

## Migration Plan

The format stays; the land use of a few tiles changes, so the areas are baked again and the old files are kept in `data/baked-before/100-vegetation-and-banks/` until the change is accepted. Test each rule separately. Narrow or withdraw a failed rule and repeat the affected checks. Keep images outside git and deliver this change's own offline before/after curtain at `data/100-vegetation-and-banks/before-after.html`.
