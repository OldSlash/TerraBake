# Design

## Context

- `road_edges` of `native/network.rs` gives every edge its target from its own flags and level, before the lines are joined
  (`connect`). Whether something holds a stretch up is known only after the connectors and the crossings.
- Humps, pins, bounds and ramps work from the targets, and stay as they are.
- A height must come out the same in every chunk. It depends on the network within twice `reach_m`, 2 800 m, and the
  bake reads `margin_m`, 3 000 m, around its tiles. 200 m are left.

What speaks for a deck and what for the ground, along connected runs of stretches with a level above 0 and no bridge flag,
raw data of Bangkok, Tokyo, Osaka and Boston with their margins, km:

| | roads | rail | tram | walks |
|---|---|---|---|---|
| a road or railway on the ground meets it in its middle, no line crosses under it | 25.9 | 55.8 | 0 | 14.0 |
| both | 1.0 | 27.2 | 5.6 | 2.1 |
| a line crosses under it, none on the ground meets it | 2.6 | 50.7 | 0 | 31.4 |
| only water under it, a bridge goes on from it, or it lies in the outline of a bridge | 2.2 | 4.4 | 0 | 11.8 |
| none of these | 15.7 | 139.6 | 0 | 19.9 |

## Goals / Non-Goals

**Goals:** a rule from the network alone, the same in every chunk and at every tile edge.

**Non-Goals:** finding out from pictures or from the terrain where a viaduct stands.

## Decisions

### 1. The ground unless held up

The schema's text calls a level an approximation for drawing, not an elevation. The table says the same: of the rail with
only a level, half has nothing at all that would need a deck.

Keeping every level as a height and taking out trams alone was the alternative; it leaves 26 km of roads and 56 km of rail
that streets on the ground run into.

### 2. What holds it up

A place holds a stretch up where, without a shared connector, a kept line of a lower level that is not in a tunnel crosses it,
or where it joins a bridge above the ground. Between two such places at most `held_m` apart along the line, with no street
between that meets it on the ground, the stretch has the target it has today. At a place that stands alone the
crossing raises it as far as it needs, and it comes down at its grade on both sides, as decks do over a higher crossing now.

`held_m` is 200 m, what the margin leaves: the bake refuses settings where twice `reach_m` and `held_m` pass `margin_m`. A
longer reach would need more raw data around every tile. Task 2.1 measures how much 100, 150 and 200 m keep.

Two places up to 600 m apart (three times `held_m`) hold the stretch up as well where nothing on the ground meets it: a line of
the ground that joins it is what it could come down to, and without one a dip between two bridges is no ramp to anywhere. The
lower ring of a car park with its spiral ramps is such a stretch. For the same reason an end that nothing meets counts there as
the second place: a pier, or a walk that hangs on a bridge over a lake.

### 2a. The railway, not the track

Judged one by one, the tracks of one railway came apart: a street passes under some of them only, or some have a bridge flag, and
one track lay on the ground beside others 6.5 m up, over 15.1 km of track in Tokyo and 8.3 km in Osaka that were even before.
Holding a track up where its neighbour is up (tried first) left the outer tracks down where a siding on the ground joins them.

So the railway is judged. Tracks of one level within 10 m of one another and nearly parallel are one railway, from track to
track, five times at the most. All of them keep the height they have today. Only a road on the ground that meets one of them
brings them down, and then all of them, over the way a track needs to come down (187 m for 6.5 m, `held_m` at the most); beside a
track with a bridge flag they stay up all the same.

A railway of one track is judged the same way. By decision 2 such a track in Osaka came down between two places that hold it up, to
under the top of its bank, and a street was drawn across it (`34.721445, 135.464551`). Sidings that no road meets keep their height
of today by this. A tram runs in streets: only its tracks side by side are judged as a railway, a single one follows decision 2. The
Arakawa line has two tracks, and comes down whole because streets meet it all along; judged one by one its tracks stand on a hump at
a crossing where a street meets only one of them.

This leaves a railway on a bank at 6.5 m over the terrain's bank, as today. The other way, on the ground wherever nothing crosses
under any track, was not taken: neighbouring railways with other levels and sidings would part again.

### 2b. What the look costs, and what pays for it

A target depends on the network within 850 m: 600 m along the line to the place that holds it up, and for that place the roads
200 m along the tracks and 50 m across them. The margin leaves 200 m. The other 650 m come out of the way a deck's bound travels
on from such a stretch, 750 m in place of 1 400 m by rail (26 m of height in place of 49 m); every other bound travels as far as
before. Shortening all bounds was tried and left out: it moved five tunnels and two other lines by up to 1.7 m. On Tokyo, Osaka
and Boston the heights are the same whether 400 or 650 m come out of that way.

### 3. What puts it on the ground

A connector at which the stretch goes through and a line on the ground of another kind, or a street on the ground, meets it,
is a place on the ground: height 0. Walks do not count, since they climb to platforms by stairs the data does not hold.
Where two such places are too near to rise to the crossing between them and come down again at the line's grade, the crossing
is on the ground as well: it is a level crossing whose connector is missing. Both count up to `held_m` from the crossing, so that
they may lie 400 m apart; the Arakawa line, which two lines cross without a connector beside the 42 streets that meet it, needs
348 m for the one at `35.719803, 139.714516`.

### 4. Nothing else moves

The level stays in the file as the order span. Bridges, tunnels, levels below 0 and every stretch at level 0 keep their
heights unless a line laid down here pulled them up. The report counts the metres laid down and the metres held up, so that a
bake says what the rule did.

## Risks / Trade-offs

- [A viaduct without bridge flags and with nothing mapped under it comes down] → it is what the data says; the longest
  stretches laid down are listed per area and looked at (task 3.2).
- [A viaduct of a road or a walk comes down between crossings more than 200 m apart] → the raw data around a tile allows no longer
  look; railways hold together by decision 2a.
- [A railway on a bank stands 6.5 m over it] → as before the change; no place gets worse.
- [A road over water without a bridge flag lies on the water] → 0.4 km of roads and 2.0 km of rail with nothing else under them;
  the bake of the lines does not read water.
- [Every baked file changes] → the old ones are kept under `data/baked-before/85-road-levels/`.
