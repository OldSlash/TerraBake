# Design

## Context

The bake derives every height by rules on the road network. Crossings of two decks at equal levels are counted, not raised. A deck stands 6.5 m per level, however short it is and whatever it crosses. Short deck pieces around a junction each go to bounds of their own.

## Goals / Non-Goals

What passes over in the photograph passes over in the map with room beneath, and a flat crossing is flat. Heights stay a function of the network within the reach the tiles allow, the same in every tile mode and on every system.

## Decisions

### Which line is above

A crossing without a shared connector has an upper and a lower line. The order of evidence: the higher level; a bridge at the very crossing over a line that is none there; of two bridges the one whose span reaches over the other, against one whose span belongs to something else near by (a stream, another road); then the class and the length of the span. The upper line gets the clearance as a hump whose approaches climb at their grade; the lower one is brought down first where only a rule had lifted it.

### Short bridges

A bridge that crosses only water, or nothing the data know, and is not longer than 60 m has no reason to stand 6.5 m high. It lies as low as its road on either side, a decimetre over the ground there, so that it is a deck from bank to bank and does not follow the ground down. A bridge over a road or a railway keeps its height; whether a waterway is one for ships the data do not say, so it does not count. The same holds for a bridge between two junctions that is too short to climb.

### One platform

Deck pieces of one level joined through connectors within a short way are one platform: one height, or one even slope where its ends differ. Walks, cycleways and tracks of that level that cross or meet it lie in it. Stairs keep their climb.

The file alone cannot give that on terrain: every line stood on the ground beneath its own ends, and at Commonwealth Avenue one end lay on the street and the other in the cut of the motorway. So the viewer and the export give decks that hang together over a cut one ground, that of the streets they come down to, and take off again what the file raised them by for a room that the cut has already.

### Beneath a deck and before a tunnel

A line that passes beneath a bridge begins to climb to its own bridge only behind it. The end of that next bridge gives way, as far as its own crossing allows. First it was held at the ground there: that lifted lines that go down into tunnels and made walls, so it is an upper limit now. A deck that goes into a tunnel keeps the room of its last crossing up to there and falls more steeply behind it.

### What only seems to be joined

At five places of the areas the data give a railway on its viaduct and the streets beneath it one connector. The streets climbed to the railway there: a junction of four stood 13 m up in Osaka, its ramps a wall across the street. A walk on a bridge and a street that runs through beneath were parted already; now a railway on a bridge is parted from streets that all lie on the ground there, also where they end. Trams and light railways stay joined, since they run in streets.

### The banks

Low bridges showed what their height had hidden: at one end in eight the bridge is mapped to begin within the cut, where the elevation data have a slope and no wall, and the deck hung down there with the street before it. The bank is carried up to the deck, and beside a water, where the ground is drawn low, it stays high beneath the street.

They also showed waters that are drawn too high. In 68 places of Tokyo, most of them garden ponds and the moats of the palace, the elevation model has kept trees, islands and walls, the level taken from it lay 0.3 to 4.5 m over the banks, and the low bridge went under. The bridge is the better witness: it runs from bank to bank, so the water lies beneath it. Raising the bank instead was not done: it would lift the street and the garden around it to a level that is wrong. The ground beneath such a bridge, where the model has kept a wall, goes down to it too.

### Drawing

A crossing on a bridge is one slab in the photographs, and in the data a cluster of short pieces at every angle, some decimetres apart in height. First each junction got a fan of triangles over its decks and the holes between them a floor. That left shards: pieces over one another, railings in the lanes, slits, rests of lane lines. So the cluster is what is drawn: where roads join on decks the union of their footprints is one surface, slits up to 2.2 m closed, at one height that runs evenly between its exits. Its pieces are not drawn at all. Walks lie on it, tracks run over it, lines begin on the arms, and a railing stands along the outer edge alone. What it encloses with its walks, up to 150 m2, is floor.

The outline comes from a field on a grid of half a metre that says how far a place lies from the nearest edge. A union of polygons with a buffer would give finer corners, but it needs a robust overlay in the viewer, which has none, and the same to the last bit in the export. The field is exact along straight edges, closes slits by the same arithmetic, and gives the heights a place to be evened out. It costs triangles, up to 76 000 an area since even blocks within a surface are drawn as one, and 0.1 to 0.3 s of one thread. It is taken for decks alone: 49 clusters in the five areas. On the ground the pieces lie on one another without steps.

At the south end of Charlesgate what looked like a torn surface was the ground itself: beside the foot of a ramp it lay higher on one side than the road and covered it. It is held down there now, straight on from one point of the ramp to the next as the ramp goes, and only level across where a bank falls between two points: straight on dug a pit into the bank beside Commonwealth Avenue, and level across alone left most feet covered. And a deck whose base runs down a bank to its next anchor stays on the ground at the points where it still has land beneath it.

What this does not mend is a deck that dips between two points behind its foot, since its ground is that of the cut. The main road of Charlesgate does: it hangs together with ramps over 552 m, most of it over land no lower than the streets, and gets no ground of its own. A sheet for a part of such a group would be needed.

### How a place is judged

Read the photograph first and write down, before any drawing is opened: at every crossing what is above and what beneath, what joins and what does not, the lanes, islands, walks, railings and supports. Then judge the final drawing at full size, from above and from the side, item by item, also what the change did not touch. A wrong shape of the place (over or under, joined or apart, a plank or wall across a road, a support where none is) makes it "not like", whatever else improved. Lay the drawn edges over an aerial photograph where there is one. A second reader who does not know the change lists the differences from the photograph and the drawing alone.

## Risks / Trade-offs

A rule that looks at spans may turn a real order round. Count every pair whose order changes and look at a sample against photographs. Ramps close to their joint are no fault and are counted apart.

A bridge without a level says nothing of its height. One level up between road crossings is a guess that mends most; that such a bridge goes over one with a level was tried and taken back, since the two viaducts it lifted in Bangkok are only planned.

Raised decks need ways to climb. Where a junction on the ground lies a few metres from a crossing the room stays too little, as before.

## Migration Plan

The layout of the file stays. The areas are baked again; the files of before are kept in `data/baked-before/102-crossing-heights/`. The cost in bytes is measured on the five areas.
