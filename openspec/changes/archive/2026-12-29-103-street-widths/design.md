# Design

## Context

Widths on the ground are stated by the source or assumed by class. Two earlier trials failed: a width taken from the next bridge left gaps on motorways that are one broad pavement, and widths cut piece by piece at every house made single pieces of a street narrow.

## Goals / Non-Goals

A street is as wide as its photograph shows to about 1.5 m on either side, even from junction to junction. The stored value stays as it is.

## Decisions

### What tells the width

71 carriageways of Boston, Tokyo and Osaka were measured on aerial images before any rule was written. The kerb lies 1.6 m inside the line of a mapped walk (median of 63 sides): that line is the best witness. The pieces of the street that go on are a weak one, since in 16 of 20 cases a neighbour states the same wrong width. The class alone is wrong by 4.1 m on average, the drawing of before by 5.4 m.

A first estimate halves the error (2.0 m on average, 25 of 39 places within 1.5 m a side): the walk line on either side; else the distance to the twin carriageway, shared; else two thirds of the stated width, at most 1.7 class widths for a one-way road; else the class width. Houses are the upper limit. It is the starting point, not the result; its constants were read off the same places.

### Where it fails

- A motorway shares its pavement with a ramp or a lane more: the unbroken pavement stays, whatever the width of a line. No width is taken from a motorway where that opens a gap the image does not show.
- A broad verge between kerb and walk: the kerb is not at the walk.
- A broad street with neither a walk nor a twin, as most small streets of Tokyo, Osaka and Bangkok: there the class width holds, and gives way to houses.

### Evenly along the way

The width of a street is decided for a whole way between two junctions, never for one piece: where houses stand in it, it moves over and narrows, down to a least width of its class. A house whose outline covers the middle line of a road without a mark for a passage is listed, not cut.

### Forks and tapers

In a fork the two streets part around what stands between them. A change of width is led over some metres for every metre of difference.

### How a place is judged

Read the photograph first and write down, before any drawing is opened: at every crossing what is above and what beneath, what joins and what does not, the lanes, islands, walks, railings and supports. Then judge the final drawing at full size, from above and from the side, item by item, also what the change did not touch. A wrong shape of the place (over or under, joined or apart, a plank or wall across a road, a support where none is) makes it "not like", whatever else improved. Lay the drawn edges over an aerial photograph where there is one. A second reader who does not know the change lists the differences from the photograph and the drawing alone.

## Risks / Trade-offs

Class widths hold for tens of thousands of streets. The error of the kerbs is measured on the 71 carriageways before and after, 32 of them kept for the end; 17 are right before and may not get worse.

## Migration Plan

No file changes.
