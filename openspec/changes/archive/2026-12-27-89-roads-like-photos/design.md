# Design

## Context

See `proposal.md` for why, and `docs/road-construction-rules.md` for the cases (D1 to D6 on decks, G0 to G5 on the ground), how
each is recognised and what it falls back to. What the code does today:

- `fitRoads` of `viewer/road-room.js` already draws a roadway and the walk beside it as one deck, over a gap of up to 3.5 m
  (`BRIDGE_GAP`) and a difference in height of up to 1.5 m (`LEVEL`). At Tenjinbashi the gap is about 5 m, because the roadway is
  7 m wide in place of some 16 m; on Boston University Bridge the heights differ by 4.9 m and more. So the bake's widths and
  heights are what is wrong there, and the viewer's joining is mostly in place.
- `native/network.rs` turns the segment's width rules into width spans (kind 4), and gives a walk on a bridge a height of its own,
  which it holds while the road beside it comes down at its grade.
- `viewer/joints.js` cuts lines where they meet, two by two, and has no surface for a junction. It works on the ground and off it.
- The road graph is an option of the bake and off, so the viewer finds meeting points by place and height.
- A height must come out the same in every chunk: it may depend on the network within the margin only, and the heights use all of the
  3 000 m now (twice `reach_m` and `held_m`).

The number of lanes: the infrastructure rows of subtype bridge that are lines are copies of the roads on bridges and carry
OpenStreetMap's tags. In Osaka, Boston and Bangkok all 3 285 rows of the larger road classes with lanes name a record that a
segment names too, and the segment's sources give the stretch it covers. Lanes are known on 91, 94 and 50 % of the length of road
bridges there, 81 % in Tokyo and 62 % in Kamikōchi; outlines of bridges hold 13, 28, 22, 19 and 0 % of it.

## Goals / Non-Goals

**Goals:** places that look roughly like their photographs; cases that are told apart by the data; each stage of use by itself.

**Non-Goals:** one algorithm for everything; likeness in detail; the most cases covered. A case that costs much and helps few places
is left as it is and written down.

## Decisions

### 1. The photograph decides, the rules are a draft

`docs/road-construction-rules.md` was written before anything was built. While building, a rule is judged at its places:

1. Build it in the plainest form and look at its places beside their pictures.
2. Where it does not help, find out why. After three or four repairs, each a new idea about the cause, that did not help: change
   the rule, narrow it to the places it is right for, or drop it.
3. Write down in `acceptance.md` the rule, the place, what was seen and what was decided, and correct the document and the specs of
   this change to what is built.

A dropped rule is no failure of the change. A place that is worse than before is one.

Holding on to the rules as written was the alternative. They rest on 18 places, their thresholds are starting values, and one of
their statements had to be corrected on reading the code.

### 2. Special cases are allowed, and what they must be

Interchanges above all are not brought under one rule. A special case is taken when all four hold:

- it recognises its places from the data: class, level, flags, lanes, shape, what lies around, and never a name, an id or a
  coordinate;
- its places look clearly more like their pictures, on the tuned places and on the kept ones;
- no other place gets worse;
- it is small: a branch or a function of its own beside the general way, not conditions scattered through it. `acceptance.md` gives
  for each its lines of code and at how many places of the five areas it applies.

There is no limit in numbers. Many lines for a handful of places speak against it; few lines for a landmark speak for it.

### 3. Widths and heights in the bake, shapes in the viewer

Widths and heights are data: a game needs the same. They go into the columns that exist, so the format stays and no reader changes.
More width spans add bytes; they are measured per area.

Outlines of decks and junctions are made in the viewer from the lines, as the joints are now, and add no bytes. Storing them would be
a change of the format, which is decided only with its bytes measured on the five areas; this change does not ask for that. The new
code works on plain arrays and does not know three.js, so that it can move later.

What needs the outline of a bridge itself, the round plaza of Ebisubashi (`34.6691, 135.5013`), needs the bridge areas in the file.
They are an option of the bake (`[infrastructure] types`). With them a joined city file is 1.4 to 1.7 % larger, and the place shows its plaza; whether they
go into the files as shipped is the owner's decision, and without it the place stays partly like.

### 4. Width from lanes before the stated width

In Boston a stated width is the width of the street: over 589 rows with both, the median is 10.1 m a lane. So on bridges the lanes come
first, and a stated width counts only up to `widest_lane_m` a lane (5.5 m to start with). Lane width 3.25 m, as the markings have it,
shoulder 0.5 m on either side.

An outline is the exact source where it holds one road and its walks: Tenjinbashi's is 22.1 m wide and the bridge 22 m. It is used in
the bake to say which lines belong together. The width of an outline is not shared out: the lanes leave a gap to the walks that the drawing closes.
Only between two carriageways of one outline is a strip of up to 10 m closed, by widening both.

The stretches without lanes keep what they have. The lanes are not carried on past the bridge, since where the number changes the data does
not say; the width is, for 30 m, so that the deck does not end in a step.

### 5. Which lines share a bridge

A walk and the nearest road of the same level that runs beside it (within 10 degrees, over 70 % of the walk, at most 6 m between their
edges, all in the settings). It is asked at places 5 m apart, over 50 m of the walk around each and not over its whole length: a line may be longer than the margin,
and a chunk that holds a part of it would decide otherwise. An outline that holds both allows a wider gap and a level next to the road's.
Two carriageways are never brought together without an outline: Phra Pok Klao Bridge in Bangkok is two roadways with a park between them. With one they have one height, of
those of one level that of the widest, and between two levels the higher at every place: led by the wider one alone, a carriageway of the Zakim Bridge went into the
ground at its end.

The walks take the road's height at the nearest point after the road's heights are settled, so the look along the network does not
grow but for the width of the bridge. What the few metres and the length of a walk need is taken out of the way a deck's bound
travels on from there, as the railways' rule does, so that the margin stays. Task 3.4 proves it with chunks of two sizes.

### 6. Junctions on the ground by a surface of their own

`docs/road-construction-rules.md` gives the plain junction (87.9 % of 430 829 in the five areas): the arms end square, and one polygon
goes round through their ends and the corners between them. The polygon lies over the ends of the roads, whose ribbons and cuts stay as they are: so no
seam can open, a junction without a sound polygon is simply one without it, and all looks share its points.

The union of the strips, its corners rounded, was the second way, for clusters and where the first fails. It is not built: an arm whose next junction is
near is laid out as far as that, by which the surfaces of a cluster join, and what stays without one lies on decks and in tunnels.

On decks `joints.js` stays. D3, D4 and D6 got no case of their own: with the right widths and heights Tenmabashi, Minatomachi and the Bowker Overpass came out
right by the joints, and for the footbridges of Umeda nothing in the data says that they are broader than a walk. A ring and a wide street got none either: what they
lacked was the room between carriageways and the surfaces at their junctions.

### 7. Stages

A bake (widths, heights), B bridges as one deck, C junctions on the ground, D the special cases. A stage begins when the one before
it is judged. If a stage does not get its places to look better, it is taken out again, whole, and the change is finished without it.

A comes first because it mends the worst faults without new shapes, and because every outline hangs on the widths.

### 8. Acceptance by photographs

The places, their pictures and the features looked for are in `acceptance.md`, written before the work, with the verdict of today.
Six more places are chosen before the work and kept for the end of each stage, so that a rule does not only fit the places it was
made on.

Pictures come from open sources: Wikimedia Commons by the coordinates or by the category a bridge names in its tags, the seamless
photo of the Geospatial Information Authority of Japan, MassGIS orthophotos. For Bangkok no open aerial image fine enough was found;
free satellite images of 10 m show no road's shape. There photographs decide, and widths on the ground are named as uncertain. The
pictures are kept below `data/` with their source, author and licence.

A shot from straight above is taken with a tilt of 1: with 0 the page does not keep the heading.

`viewer/tools/compare.mjs` gets, for each view, pictures of the real place to show beneath the pair, with their credit, the features
and the verdict. A page of its own was the alternative; the curtain, the looks and the filters are there already.

The verdict is the reviewer's own, by looking. A counter may say where to look, never that a place is right.

## Risks / Trade-offs

- [A rule fits the 18 places and spoils others] → the kept places, every named view, and the judge of `viewer/judge.js`, which stays.
- [Wider bridge roads meet narrow roads on the ground: a step at each end] → the taper that exists for a change of width; the ends of
  Tenjinbashi and Minatomachi are features of their places.
- [A walk that follows its road's height loses its stairs' height] → stairs climb to the walk's new height; Tenjinbashi has four.
- [The street over an underpass is told by the room to climb, which needs a look along the network] → dropped: the elevation data has the cut
  already, and the lower road lies in it.
- [Many special cases make the code grow as the joints did] → decision 2 with its lines of code, and a stage can be taken out whole.
- [Opening a map takes longer] → time and memory before and after; over a tenth more, the cause is looked for.
- [The GLB export has its own code for roads and must show the same] → each stage is brought over once it is judged, not while it is
  still being tried.
- [Every baked file changes] → the old ones are kept under `data/baked-before/89-roads-like-photos/`.
