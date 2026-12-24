# Design

See proposal.md for what is wrong.

## Context

- A segment is drawn by itself (`segmentPart` of `segments.js`): a strip on the ground, a body with
  sides, underside and parapets when raised, a trench when sunken. Inside a segment the edges are
  mitred; at its ends they are cut straight across.
- On the ground all strips are one draw in the order of level and class, so an overlap shows the higher
  class and does not blink. Raised bodies use the depth buffer, so an overlap at one height does.
- The three looks share the strips and draw them by different widths (`roads.js`); the natural and the
  model look draw roads as wide as they have room (`road-room.js`), and share their bridges.
- A file can hold the graph of the network (`node_vertex` and `node` of its segments), but it is off by
  default and the areas baked here are without it. Meeting points therefore have to be found by equal
  places of vertices. With terrain the heights of two rows at one place may differ (`docs/bake-layers.md`).

## Goals / Non-Goals

**Goals:** what the data joins looks joined, in all looks, from the data alone, wherever that is better than
before; no more memory, no fewer frames.

**Non-Goals:** the shape of a real junction with kerb radii and islands; a bake with the graph as a
condition.

## Decisions

**Meeting points by place and height.** While a map is prepared, a table of the ends of all segments,
and of the vertices they end on, by their whole-number place in the file, with the height, the
direction, the width and the class of each. Two ends belong together when the place is the same and the
heights differ by less than a step would show. When a file holds the graph, its nodes are used instead.
To be measured first: how many ends of the five areas find a partner by place, how many lie on a
vertex of another segment, and how many end on the middle of an edge, where the bake dropped the
vertex.

**On the ground: ends reach on.** The end of a strip becomes a round or mitred cap as wide as the strip,
under what it meets. The order of the draw already puts the wider road on top, so nothing has to be cut.
Chosen over computing the outline of every junction: the caps cost a few triangles, need no polygon
arithmetic, and look the same for flat colours.

**Decks: one outline.** Where decks meet, a cap would be a second surface at the same height and would
blink. So the ends of the decks at a point are cut along the lines that halve the angles between
neighbours, and the edges between them get no parapet, side or end face. This is the mitre of one
segment, for any number of them. At most as long as the mitre limit allows; beyond it, a straight piece.

**Parapets follow the outline.** They are built from the edges of the joined deck that have no
neighbour, instead of per segment. The bits that already leave a parapet out between two joined
carriageways (`road-room.js`) stay.

**Different widths and looks.** The cut is made for the widths of the natural look and carried to the
others by the way a vertex already carries it. To be checked: a joint where the looks' widths differ
much.

**Only what is better.** The owner looked at a first version that joined everything and kept what had become
better. So each point is judged before it is joined: it needs a fault in the old drawing and a joint that brings
none (`docs/viewer-drawing.md`, "What stays as it is"). It is judged once, for all looks. Railways are left out.

**No memory of its own.** The joints are worked out by the one thread that does the roads. What it holds of the
lines it has passed goes after 64 of them: held for a whole layer it made the heap of that thread grow by some
60 MB over Boston, whose file gives a width to every road.

**The page before and after.** `viewer/tools/compare.mjs` takes a list of addresses and two folders of
the viewer or two sets of pictures, shoots both through the tool that takes the screenshots, and writes
one HTML file with the pictures inside it, under `data/`. A range input moves the curtain, which gives
mouse, touch and keyboard at once. No library.

**The passage.** The recorder of `77-steady-picture` is used for flights over joints. This change
therefore comes after it.

## Risks / Trade-offs

- [Equal places with different meaning, such as a walk under a bridge] → the height decides; the cases
  where it is unclear are listed and looked at.
- [Loading takes longer] → the table is built once per map; the time to open the five areas before and
  after is in the record.
- [A joint looks worse than the straight ends, at very sharp angles] → the limit of the mitre; the
  strips of the sharpest joints are looked at.
- [Accepted pictures change everywhere] → that is the purpose; the page before and after shows it.
