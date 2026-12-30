# Building roads, junctions and bridges: rules by case

One algorithm does not fit every road. This document says how the cases are told apart, which construction
each case gets, and what stays as the lines of the data give it. The rules were judged at 64 places in Osaka,
Boston, Bangkok, Tokyo, Kobe, Kamikōchi and Valparaíso beside photographs, aerial images and the source data (sections 6 and 7).

How the heights are made is in [bake-layers.md](bake-layers.md), how things are drawn in
[viewer-drawing.md](viewer-drawing.md). Shares of the data were counted on the fetched files of Overture
release 2026-11-18.0; thresholds were chosen from pictures.

## How to use these rules

**The place in the photograph decides, not the rule.**

- **A rule that does not work is changed or dropped,** and this document corrected in the same change.
- **Do not force every situation under one rule,** above all not interchanges. Two simple constructions that
  each fit their places are better than one that nearly fits all.
- **A special case is welcome** when it clearly improves its places, leaves the others as they were and stays
  small. It recognises its places by what the data says, never by a name, an id or a coordinate.
- **Roughly alike is the goal.** A sidewalk is part of its bridge and not a small bridge of its own, a crossing
  is one surface, supports stand where one expects them. No railing pattern, lamp or stone is modelled.

## 1. What a photograph shows and the lines do not

1. **A bridge is one slab;** the data has a line for the road, for each sidewalk and for each track.
2. **Its lines have one height.** Solved line by line the walks of a bridge come to lie metres above or below
   the road.
3. **Width is the weakest input.** A one-way road of five lanes and a ramp of one lane have the same class.
4. **A junction is a surface of its own** with rounded corners, and no lane line runs through it.
5. **Supports follow the structure, not a step.** Over a river the spans are far longer than on land.

## 2. Width

### On a bridge: in the bake

The first source that holds:

1. **Lanes** times 3.25 m and 0.5 m on either side. The transportation theme has no lanes, but the
   infrastructure theme holds a copy of every bridge line with its tags, and both name the source record, so the
   join needs no geometry.
2. **Stated width**, when the lanes are not known or it gives at most 5.5 m a lane. In Boston it usually
   describes the whole street: over 589 bridge rows with both values the median is 10.1 m a lane.
3. **Class width**, halved for one-way roads.

The width goes on for 30 m on the ground beyond the bridge, where the drawing leads one width into the other;
else the deck would end in a step.

The outline of a bridge says how wide a deck is with the strip between its two carriageways, but often ends in the middle of a viaduct, where nothing
changes on the road. The joined file carries that width on to the next junction (`glb/src/deck_widths.rs`): on the Leverett Circle Connector in Boston
12.5 m each way over the river and beyond it, where the lanes alone gave 7.5 m and an aerial image shows one bend without a step. A viaduct
more than twice as long as the wide stretch keeps the width of its lanes. Where the lanes change, the drawing leads one width into the other over up to
40 m: a shorter way reads as a notch in the parapet.

| Share of road bridge length | Osaka | Boston | Bangkok | Tokyo | Kamikōchi |
|---|---|---|---|---|---|
| with a lane count | 91 % | 94 % | 50 % | 81 % | 62 % |
| inside a bridge outline | 13 % | 28 % | 22 % | 19 % | 0 % |

### On the ground: in the joined file

The data have no kerbs and no lanes. A stated width is often that of the whole street from house to house, some state far too
little, and most roads state none. So a width is worked out from what lies beside the line, each side by itself
(`glb/src/street_widths.rs`, called by the join, [bake-layers.md](bake-layers.md#corrections-of-the-whole-map)), and a line that is not in
the middle of its roadway is moved there. The viewer and the export draw what the file holds.

| What tells of a side | What it says | How sure |
|---|---|---|
| a mapped walk along it, 2 to 16 m off | the kerb lies a fifth of the way before it, at least 1 and at most 2.5 m | left and right of one street agree to 0.4 to 0.9 m in the median |
| the same walk beside the stretch before or behind it that goes straight on, over up to three junctions | the same kerb goes on | right to 0.3 to 0.4 m in the median, 1.3 m in nine of ten; the class alone to 1.4 to 1.7 m |
| another road along it | the way between the two is shared by their classes; towards the other carriageway of its street half of what they lie farther apart than 6 m stays open, up to 2 m | |
| rails along it | it ends before their bed | those nearer than most of its class's half width lie in it |
| a viaduct along it, over 4.5 m higher | it ends 1.8 m before the middle line, where the columns stand | none where the viaduct stands over the lanes |
| a house | it ends 0.4 m before the wall | only where the width is assumed |
| the stairs of an underpass, where a walk goes below | it ends 0.4 m before them, 1.5 m to either side of their beginning | as a house |
| a row of mapped trees | it ends before the trunks | only where it is wider than its class |

- **A stated width no wider than the class is believed,** that of an expressway up to a quarter over it, unless the walks leave one and a half
  times as much room. A wider one is doubted: of it two thirds are roadway, shared with the other carriageway where there is one, no more than
  0.85 of the class's width for a one-way road, 1.2 for a small one, in which cars are parked, and 1.7 for both directions.
- **Where nothing tells, the class does.** A one-way street alone is as wide as 0.8 of its class for both directions, not half: by
  the walks on both its sides a residential one is 5 to 8 m wide in the median in Boston, Tokyo, Osaka and Bangkok, a primary one 10 to 16 m. Ramps and
  motorways keep half.
- **A short stretch goes by its street.** Under 40 m, between the two carriageways of a cross street or two corners, the walks beside a
  stretch are those of the crossing. Where it goes straight on in a longer one, that one's kerbs count.
- **One width from junction to junction.** The lines of a street between two junctions get the mean of their sides, by their length; beside houses all
  of it is as narrow as at its narrowest place.
- **No step over a junction.** Streets that go on in one another share their place at the junction and go over to their own room from there; a roundabout has one inner edge
  all the way round. Each taken by itself, 4344 of the 10 617 places in Boston where a road goes on had a step of more than 0.3 m, and 1329 one of more than a metre.
- **Houses.** A street of an assumed width moves over to where there is room and is made narrower down to 0.43 of its class's width, a
  one-way one to 0.3, and never under 2.5 m. A house that reaches over the middle line by more than a metre is not beside the street but
  on it: neither is changed.
- **Expressways** (motorway, trunk) take no kerb from a walk, for a shoulder and a verge lie between. Where the stated width is doubted they have
  the lanes of their class and 2.2 m of shoulder on the outer side, and a strip of up to 5 m between a motorway and the
  road beside it, or of up to 8 m before its other carriageway, is paved: there photographs show one pavement with a barrier in it.
  One that states a believable width stays as it is.
- **The last stretch before a bridge** keeps the width of the bridge.

A road that turns back beside itself is as narrow as its turns leave it room ([hill-placement-rules.md](hill-placement-rules.md), H3).

Measured on 71 carriageways of aerial images, whose kerbs can be read to 0.3 to 0.6 m in Boston and 0.5 to 1 m in Japan. The values were
found on 39 of them; the 32 others only measured:

| | Carriageways | Off a side | Width off | Within 1.5 m a side |
|---|---|---|---|---|
| By the stated width, the class and the neighbours alone | 71 | 2.7 m | 4.7 m | 27 |
| By these rules, where the values were found | 39 | 1.0 m | 1.5 m | 30 |
| By these rules, on the others | 32 | 1.3 m | 2.1 m | 22 |

What stays wrong: motorways whose stated width nothing confirms (up to 11 m), a street whose walks are mapped in its outer lanes (Koishikawa in Tokyo,
7 m for 13), a one-way street with parked cars on both sides (8 m for 13). On the side without a walk grass may
lie under the roadway by up to 3 m, for the street is taken to be as wide there as on the other. Streets that follow one another over a junction
are unlike more often than by their class alone. There is no open aerial image of Bangkok and Valparaíso, so there nothing is measured.

**What was tried and dropped:**

- *Each piece of a street as narrow as the houses beside it leave it.* Two of 16 places beside aerial images got worse, where
  one piece of a street became narrow. From junction to junction it holds.
- *A side without trees halfway between the trees on the other side and the stated width.* The walks and the other
  carriageway decide that side; of the 17 measured carriageways that were right before one is worse by a metre a side, the others by less than half.
- *Kerbs from the walks beside an expressway.* Memorial Drive in Boston became 13.6 m wide where it states 4.7 m, and its green strips
  went under.
- *The stated width of an expressway doubted as soon as it is over the class.* Storrow Drive in Boston states 11 m, as the image has it, and
  its green median was paved.
- *Strips paved only up to 5 m between the carriageways of a motorway.* On I-90 and I-93 in Boston ground showed for 700 m where the image has
  pavement up to the barrier.
- *The edge of mapped green as a kerb.* Of eight measured carriageways it lies within 0.6 m of the kerb at three and 0.9 to 11 m beyond it at
  five; and the outline of a park often reaches into the street beside it.
- *Other widths for the classes of roads in both directions.* They are right in the median: by the walks a primary road is
  14.8, 12.3, 14.9 and 15.5 m wide in Boston, Tokyo, Osaka and Bangkok, and its class 14 m.
- *Places looked at one by one.* The nearest thing beside a line changes at every drive and crossing, and the edge with it.

**Special case, the ramp of an expressway.** The lanes are known on its bridge alone, and on the ground its class would
be twice as wide. A one-way line of the classes motorway and trunk keeps the width of its nearest bridge where that is
narrower: 42 lines in Boston, 61 in Tokyo, 67 in Osaka, 15 in Bangkok.

## 3. Bridges

### Which lines share a deck

- **A walk and a road** of one level, within 10 degrees of one another and with at most 6 m between their edges,
  over 70 % of the walk's way within 50 m of a place. It is asked place by place, not for a line as a whole,
  so a walk that leaves its bridge does so where it leaves it.
- **By an outline** (an area of the infrastructure type bridge) also over a wider gap, and a walk one level above or
  below its road, if the outline holds no road of the walk's own level and the walk does not lie under the
  middle of the roadway. From such an outline on it goes by its road for 400 m, since outlines often end at the banks.
- **An expressway** has no walk but on the outline of its bridge.
- **Two carriageways** are one deck by an outline alone, with a gap of at most 10 m that no other level crosses. Each is widened
  by half of the gap. Without an outline they stay two bridges: side by side they are as often two as one.
- **One over the other** they are a bridge of two storeys, whatever the outline says.

### One height

- The walks take the height of their road at the nearest place, and stand on the ground their road stands on.
- Of carriageways of one deck and one level the widest gives the height; between two levels the higher one at every place, so that
  none is led down into the ground at its end. Where a road is held on the ground it stays there.
- Where the roads beside a line lie at other heights one after another it goes by none of them.
- Walks that go on from a bridge, up to 80 m, and roads, up to 150 m, come to its height at their grade; a link of at
  most 30 m to a stair is level with it.
- **A level is an order, not a height.** A stretch on a bridge shorter than 30 m whose neighbours at both ends lie lower, a
  deck among them, takes their height, unless it crosses another line. Stairs rise no higher than what they lead to.
- **A bridge that crosses nothing lies as low as its road,** up to 60 m: the bridge of a garden pond, of a brook, of a canal
  between two streets. Photographs show such bridges level with the banks, and an arch at most.
- **Two bridges of one level that cross have an order all the same.** The one that ends right beside the crossing passes over
  something else and lies beneath; else the longer one goes over; of two alike a walk goes over a road and a road over a
  railway. On aerial images the shadows and what hides what bore this out at 19 of 22 places whose order it turned round;
  at one the lower road is hidden and at two nothing can be told.
- **Beneath a deck no ramp begins.** The way up to the next bridge starts behind the one it passes beneath.
- **A crossing of many short pieces up on a bridge is one slab.** Photographs of Commonwealth Avenue in Boston show one paved
  surface, not the pieces of road the data have: the whole is drawn as one, its walks lie on it, tracks run through it, what it encloses is
  paved, lane lines begin on the arms, and the railing stands along the outer edge alone.
- **Where a deck of both directions parts in carriageways** the data have all of them begin at one point in its middle, a neck before the full width. Each
  begins at its own half of the deck and comes back to its line within 60 m, where they part by less than 30 degrees and together are about as wide as it.
- **Beside the foot of a ramp the ground is no higher than the ramp,** as beside a street, and a deck does not dip into the ground
  right behind the street it leaves. Where the land lies over the straight way of a ramp all the same, an embankment, a wall or a tree in the elevation
  data, the ramp is lifted over it, one in ten steep, but for its first and last 4 m.

### Edges

- A parapet stands on the outer edge of a deck. Where a deck goes on, a kerb stands or nothing, and the roadway lies
  0.12 m below its walks.
- An edge is open where another surface joins it, and nothing stands within a surface: where decks that meet lie over one
  another at one height, only the outline of the whole has a parapet. Two bridges side by side that do not meet there keep
  theirs.
- A wall mapped along the edge of a deck and over water is the bridge's parapet and not drawn on the ground.

### Supports

One row for a whole deck, in the middle of its width, never on a road, walk or railway beneath, on the ground, in a trench,
on a ramp or on a lower deck, nor in the edge of one: a support is moved beside it, made narrower, split into two columns
or left out.

- **Along a street the columns stand in its middle**, on the strip between the carriageways, and before and behind a
  crossing on its islands. So it is at Chit Lom, Nana, Asok and Bang Plad in Bangkok, at Hinode in Tokyo, at Tanimachi
  in Osaka and at the McCarthy Overpass in Boston; where no strip lies beneath, as at Minatomachi in Osaka and along the
  Northern Expressway in Boston, they stand beside the road. Where the drawn edges of the two carriageways leave no
  strip, the columns stand on the line between them and either gives way by some decimetres. A raised walk under the
  tracks runs right beside them.
- **A column carries a head** as wide as the deck, wholly beneath it; two columns carry one beam. Where a lane below
  needs the room the head is lower, ends before it or is missing.
- **Closed frames over the whole street are the exception**: under a railway that follows a street whose very middle is
  an underpass, with a carriageway on both sides of it and room for a column right behind both kerbs. Either column
  stands on the walk at the kerb, one thick beam lies over both and the girders on the beam, about every 30 m.
  Photographs show it at Tha Phra and at Sirindhorn in Bangkok, and only there it takes effect on the five test areas.
  No such frame stands under a road, at a ramp beside a deck or at a single crossing, and none has a column on one side
  alone.
- **No long deck hangs bare.** Where a road or a railway would hang over 60 m between two supports, one is looked for a
  little farther along, then off the middle of the deck. An island in the middle of a crossing comes last: at Asok,
  Tanimachi and Minatomachi the span passes over the whole crossing. Above a ramp or an underpass the width beneath is
  what to doubt after that: the file often gives a ramp the width of the whole street. A support then stands inside that
  width but beside the lanes the class of the ramp has, as the photographs of the McCarthy Overpass show it, else at the
  edge of these lanes, and where that has no room either, where it would stand without the ramp. No more of them are
  placed than it takes.
- **Houses.** No support stands in one, and none touches a wall with a corner; one that is looked for as above keeps 2 m
  off. In the street beneath a station that stands above it (viewer-drawing.md) the supports of the tracks go on.
- **Tried and left out:** columns on the wall between the two lanes of an underpass, and no column on a walk at all: the
  photographs of Tha Phra show the opposite of both. Frames above every ramp and trench, up to 14 m beside the deck and
  with a column on one side alone where a house took the other place: they stood before houses in streets whose
  photographs show columns in the middle. Frames for a single crossing, as before Fai Chai in Bangkok, and beams from
  the kerb to the row of the deck beside, as at Kaigan-dori in Tokyo: one place each, and nothing in the data tells
  them.

- Over water they stand at the banks and on islands. A longer way between two of these is divided into equal
  spans of at most 90 m (road), 60 m (railway) or 45 m (walk); over water wider than 300 m, of 45 m.
- On land every 30 m (road), 12 m (railway) or 15 m (walk) along the line; a railway above a street every 30 m too. New
  lines there stand on single columns far apart, on photographs 36 m at Bang Plad and 34 to 37 m at Charan 13 in Bangkok.
  An older viaduct on its own ground stands on many: every 7 to 8 m at Mizumachi in Tokyo, in bays of a few metres at
  Okachimachi. What tells them apart is a carriageway that reaches beneath the deck; the height does not, for the
  levels of the data lift old viaducts as high.

**Where the data name the kind of a bridge** (`bridge:structure` on its line or its outline) **or map its supports**,
these decide:

- **Mapped supports:** the piers stand there and none between them; where a gap is over 2.2 times the usual one, some
  were not mapped.
- **Arch, humpback:** a body with arches of 2.5 times the height of the deck; of stone or from before 1860 at most 30 m.
  No arch over 60 m: side walls and thick piers. Else ribs with posts, from bank to bank where one arch reaches over the
  river.
- **Arches of steel or concrete:** 5 times the height of the deck, always ribs with posts. An arch bridge is of steel where its
  `material` says so or it is from 1920 or later, where another deck runs 2 to 20 m over it, and where it stands higher than 20 m
  over water wider than one and a half arches; none of the last two where the data say stone.
- **Room for an arch:** where the deck stands no more than 1.5 m over the ground or the water there is no arch, but the slab with
  its piers. No opening goes below the water, not even at the lower end of a deck that climbs.
- **Beam:** on land a pier every 2.75 heights, at least the usual step.
- **Suspension, cable-stayed:** none in the water.
- **Truss, or nothing named:** as above. A tag may be wrong: Westminster Bridge is tagged `beam` and stands on seven arches.

Trusses, pylons and cables are not drawn.

## 4. Junctions on the ground

Counted on 61 319 junctions of streets in four areas: 98 % get a surface.

### The surface

Three or more arms of streets that share a connector on the ground. Drives, tracks and walks do not count.

- The arms are sorted by direction. Between two neighbours, where their edges meet, the corner is rounded with a radius
  of 3 to 7 m; arms that part by more than 165 degrees have no corner between them, and two that part by less than 30
  are a fork: the surface is short there and the lane lines go on.
- Every arm comes in along its own line, as it was moved (section 2), and the corners are those of the edges as they are drawn.
- The surface ends square on every arm just beyond its corners, at most 32 m from the middle.
- **Where a street goes straight on with another width or a little aside,** the edge follows the one farther out up to the point and comes over to the
  other in 2 m for every metre. What lies under the surface is not cut.
- It lies over the ends of the roads, in the colour of the road of the highest class, and has no line on it.
- A ramp may begin at a junction: the surface climbs with it.
- **Beside a bridge** that begins within 20 m the surface goes on to its deck, and the corner leaves from the edge of
  the deck: 4 arms in Boston, 19 in Tokyo, 10 in Osaka, 22 in Bangkok.

### Where two streets part

The ground between two that leave a point at a narrow angle is a needle, tens of metres long and under a metre wide. In
photographs it is paved or painted, and the island begins where it is about 1.5 m wide. So the needle is paved up to
there. Two carriageways that run on beside one another keep the strip between them, however narrow, for that is a
median.

### Bends and corners

- A sharp turn is round on its outside, as wide as the street; its inside stays a corner. A bend whose corner stands out
  by less than half a metre stays as it is.
- Two streets that meet at a corner are one street round it when all else that leaves there is of a lower class. Of
  three alike the two that go straight on are.

- A surface reaches along a street only as far as that lies within a metre of the way it begins in: small turns add up over 30 m, and it would
  end beside its street in a square step.

### Lane lines

- They end at the edge of the junction with a whole dash or a whole gap, never with a stub.
- The way between two carriageways and a road of one lane have none.
- A road of both directions has a line along its middle, whole where it has several lanes a side; one of a single direction has dashes alone,
  between as many lanes as its width holds at 3.25 m between two edges of half a metre, as in section 2, two at least.

### Clusters

An arm whose next junction is so near that the two surfaces would leave less than 3 m of road between them is laid out
as far as that. So the crossing of two divided roads becomes one surface.

**The middle of such a crossing is paved.** Four carriageways enclose a piece of ground that is no island in photographs. It is told by its way round:
four ways between junctions, none over 30 m, a corner at each, and at each one of the two streets goes straight on beyond it, as
none does at a roundabout. 27 crossings in Boston, 149 in Tokyo, 102 in Osaka and 45 in Bangkok. Whatever else lies between the roads stays as it is
mapped: green, buildings, platforms and islands.

### Roundabouts and wide streets

Neither has a construction of its own. A ring is a road whose junctions with its arms are rounded like others, which is
enough for it to look like one, and its middle stays what is mapped there. The carriageways of a wide street share their
room (section 2), and a median stays where the data has a gap.

### What keeps the lines alone

- forks up on a bridge whose ways part by less than 30 degrees, where the decks lie over one another as described in viewer-drawing.md;
- junctions in a tunnel, and those where an arm goes down into a trench or climbs by more than 15 %;
- points where the same way leaves twice or the next bend is nearer than half a metre.

## 5. What was tried and left out

- **Ramps as wide as their bridge where the file states the width of the whole street.** Of five places beside aerial images
  two got worse: where many lanes run side by side the ground showed between them.
- **A street over an underpass, laid flat with the road beneath lowered.** Where the crossing exists the elevation data
  has the cut already, and the lower roads lie in it; lowering them again would double it.
- **Forks on viaducts, stacked decks and networks of footbridges as cases of their own.** With the right widths and heights the
  joints of the decks serve them.

And what the data cannot tell:

- **Lanes and kerbs on the ground,** refuges and the paint of turning lanes. How wide a street is stays an estimate (section 2).
- **Real heights.** The clearance and level rules only keep the order right.
- **Railways that are only planned.** Some lie in the data as bridges of the class `unknown` and are drawn as viaducts, as two lines in Bangkok.
- **Bridges the data do not call so.** A stretch off the ground that is no bridge is a ramp with sides down to the ground,
  also where it is a viaduct with a street beneath, as the expressway along Mystic Avenue in Boston.
- **The type of structure** of most bridges, and with it where its supports stand.
- **Plazas on bridges.** An outline wider than its lines is not filled, since the city file does not hold outlines unless the
  infrastructure type `bridge` is baked (1.4 to 1.7 % of a joined city file).

## 6. The places

"Photo" and "aerial" say what a place was compared with. There was no open aerial image for Bangkok.

| Place | Centre (lat, lon) | Compared with | Now | What still differs |
|---|---|---|---|---|
| Tenjinbashi, Osaka | 34.6914, 135.5118 | photo, aerial | like | no arches |
| Tenmabashi, Osaka | 34.6914, 135.5175 | photo, aerial | like | no support in the river |
| Naniwabashi, Osaka | 34.6926, 135.5074 | photo, aerial | like | no arches |
| Minatomachi, Osaka | 34.6680, 135.4957 | photo, aerial | like | no paved wedge with hatching where a ramp leaves |
| Awaza, Osaka | 34.6813, 135.4857 | aerial | like | no paved wedges where the ramps leave |
| Ebisubashi, Osaka | 34.6691, 135.5013 | photo, aerial | partly like | three walks in place of the plaza |
| Honmachi, Osaka | 34.6826, 135.5006 | photo, aerial | like | the main carriageway is narrower than its lanes |
| Umeda, Osaka | 34.7019, 135.4987 | aerial | partly like | footbridges as narrow as a walk, with parapets across |
| Longfellow Bridge, Boston | 42.3616, −71.0752 | photo, aerial | like | no arches |
| Harvard Bridge, Boston | 42.3546, −71.0912 | photo, aerial | like | |
| Zakim Bridge, Boston | 42.3689, −71.0633 | photo, aerial | partly like | a support in the river under the main span; no cables |
| Boston University Bridge | 42.3527, −71.1106 | photo, aerial | like | no arch |
| Charlesgate, Boston | 42.3497, −71.0915 | photo, aerial | like | |
| Kosciuszko Circle, Boston | 42.3214, −71.0516 | aerial | like | some corners are sharp |
| Massachusetts Avenue, Boston | 42.3503, −71.0893 | aerial | like | crosswalks only with the markings switched on |
| Commonwealth Avenue underpass, Boston | 42.3491, −71.0887 | photo | like | the upper street rises by a metre |
| Kenmore Square, Boston | 42.3491, −71.0952 | photo, aerial | partly like | the island with the bus station and the green strip shows; the lane of the buses on it is a grey plaza, the station a plain house |
| Victory Monument, Bangkok | 13.7649, 100.5383 | photo | like | the ring is narrower: its lanes are not known |
| Democracy Monument, Bangkok | 13.7567, 100.5018 | photo | like | |
| 22 July Circle, Bangkok | 13.7422, 100.5141 | photo | like | |
| Rama VIII Bridge, Bangkok | 13.7692, 100.4967 | photo | partly like | supports in the river; no pylon and cables |
| Memorial and Phra Pok Klao Bridges, Bangkok | 13.7391, 100.4980 | photo | like | no truss |
| Taksin Bridge, Bangkok | 13.7187, 100.5130 | photo | like | |
| Asok, Bangkok | 13.7370, 100.5612 | photo | partly like | two narrow carriageways in place of one wide street |
| Cambridge Street, Boston | 42.3587, −71.1239 | aerial | like | one dash has a kink where two lines meet |
| Chelsea Street, Boston | 42.3874, −71.0239 | aerial | partly like | an island cut square instead of round; the loop goes round in straight pieces |
| Corner in Dorchester, Boston | 42.3199, −71.0699 | aerial | like | a wall beside a drive |
| Bend in Allston, Boston | 42.3631, −71.1229 | aerial | like | two short straight pieces for the round |
| Yotsuya 4-chome, Tokyo | 35.6877, 139.7158 | photo, aerial | like | half a dash between the two carriageways |
| Shokuan-dori at the railway, Tokyo | 35.6981, 139.7004 | aerial | like | low walls between the carriageways beneath the railway |
| Shibuya crossing, Tokyo | 35.6595, 139.7005 | photo, aerial | like | crosswalks only with the markings switched on |
| Funatsubashi, Osaka | 34.6894, 135.4852 | photo, aerial | partly like | a metre of water between a walk and the bank; dashes cut at the end of the bridge |
| Chuo-odori at Awaza, Osaka | 34.6818, 135.4967 | photo, aerial | like | the darker end of a ramp shows square on the street |
| Minatogawa Park crossing, Kobe | 34.6789, 135.1667 | photo, aerial | partly like | the elevation data has a pit under the crossing |
| Kama Tunnel junction, Kamikōchi | 36.2238, 137.6130 | photo | like | |
| Monument Avenue, Boston | 42.3757, −71.0614 | photo, aerial | like | |
| Commonwealth Avenue over the Turnpike, Boston | 42.3507, −71.1109 | photo, aerial | partly like | one paved crossing over the motorway with the tracks in it, no step, slit or railing within; a walk between the lanes ends in the roadway, no crosswalks |
| Charlesgate and Boylston Street, Boston | 42.3477, −71.0927 | photo, aerial | partly like | the motorway and the railway run through beneath, both roads come down to the junction; for some metres before it a tongue of ground lies over the outer lane of the main road, whose deck dips there |
| Boylston Street over the Turnpike, Boston | 42.3476, −71.0866 | aerial | partly like | a short step at the mouth of the side street |
| Northern Expressway over the tracks, Boston | 42.3782, −71.0757 | photo | like | square columns |
| McCarthy Overpass, Boston | 42.3786, −71.0893 | photo, aerial | partly like | a ramp as wide as the whole street, so that the few columns beside its lane stand on its pavement |
| Kneeland Street, Boston | 42.3488, −71.0595 | aerial | like | a small opening between the carriageways |
| Charlestown Bridge, Boston | 42.3700, −71.0608 | photo, aerial | like | the carriageways part a little before the bank |
| Columbia Road, Boston | 42.3215, −71.0524 | photo, aerial | like | a wedge of ground between two tracks at one abutment |
| Soldiers Field Road, Boston | 42.3567, −71.1276 | photo, aerial | partly like | the passage beneath the road is not open |
| Tha Phra, Bangkok | 13.7276, 100.4751 | photo | like | one track lies higher than the other, on blocks |
| Kaigan-dori, Tokyo | 35.6485, 139.7588 | photo, aerial | like | the street lies lower than the ground beside it |
| Mejiro-dori, Tokyo | 35.7211, 139.7078 | photo, aerial | like | |
| Hanshin Expressway at Minato, Osaka | 34.6577, 135.4695 | aerial | like | |
| Commonwealth Avenue Mall, Boston | 42.3523, −71.0776 | photo, aerial | like | crosswalks only with the markings switched on |
| Land Boulevard, Boston | 42.3653, −71.0772 | aerial | partly like | the eastern carriageway has two lanes for three |
| McCarthy Highway, Boston | 42.3811, −71.0899 | aerial | partly like | a slit for the median, three lanes for two on the side road |
| Interstate 93 in Somerville, Boston | 42.3888, −71.0803 | aerial | partly like | two carriageways 15 and 9 m wide for 19; no barriers |
| Interstate 93 at South Bay, Boston | 42.3301, −71.0611 | aerial | partly like | 3 to 5 m too wide, no barriers |
| Surface Road, Boston | 42.3598, −71.0570 | aerial | partly like | the median is 4 m wide for 2 |
| Street in Chinatown, Boston | 42.3529, −71.0603 | aerial | partly like | 8 m wide for 11 to 13 |
| Street in Dorchester, Boston | 42.3143, −71.0569 | aerial | like | lines for four lanes, the image has two and parked cars |
| Cerro Concepción, Valparaíso | −33.0414, −71.6293 | photo | partly like | the street is 4 m wide for 5 to 7, its walk is ground |
| Otsuka, Tokyo | 35.7293, 139.7292 | aerial | like | |
| Hibiya-dori, Tokyo | 35.6736, 139.7583 | photo, aerial | partly like | 2 to 3 m too wide, the median paved |
| Koishikawa, Tokyo | 35.7045, 139.7463 | aerial | not like | 7 m wide for 13: the walks are mapped in its outer lanes |
| Ebisu, Tokyo | 35.6482, 139.7289 | aerial | like | the street in the west is too narrow by 2 m |
| Joto, Osaka | 34.6891, 135.5472 | aerial | like | |
| Minato, Osaka | 34.6594, 135.4688 | aerial | like | |

## 7. Photographs

All from [Wikimedia Commons](https://commons.wikimedia.org), by file name. Aerial images:
seamless photo of the Geospatial Information Authority of Japan; MassGIS orthophotos of 2021.

| Place | Files and licence |
|---|---|
| Tenjinbashi | `Tenjinbashi Bridge (Osaka)1.jpg`, `Nakanoshima - panoramio (12).jpg`, `Tenjinmatsuri 2009 Tenjinbashi DSCN7182 20090725.JPG` (licences on their pages) |
| Tenmabashi | `Temmabashi - panoramio (1).jpg` (CC BY-SA 3.0) |
| Minatomachi | `Minatomachi PA - panoramio.jpg` (CC BY-SA 3.0), `Minatomachi 1-chome - panoramio - DVMG.jpg` (CC BY 3.0) |
| Ebisubashi | `Ebisubashi Bridge in 201408.JPG` (CC BY-SA 4.0) |
| Honmachi | `Senbachuo, Chuo Ward, Osaka, Osaka Prefecture 541-0055, Japan - panoramio.jpg` (CC BY-SA 3.0) |
| Longfellow Bridge | `Longfellow bridge, boston.jpg` (CC BY 2.0), `Longfellow Bridge, November 2019.jpg` (CC BY-SA 4.0) |
| Zakim Bridge | `Zakim Bridge Aerial.jpg` (CC BY-SA 4.0) |
| Boston University Bridge | `Boston University Bridge, August 2008.jpg` (CC BY 2.0), `Boston University Bridge eastern sidewalk June 2025.jpg` (CC BY 4.0) |
| Charlesgate | `Bowker Overpass, Boston MA.jpg` (CC BY 3.0), `Bowker Overpass ramps north of Beacon Street, May 2010.jpg` (CC BY 2.0), `Outrigger supports on Bowker Overpass, July 2021.jpg` (CC BY-SA 4.0) |
| Commonwealth Avenue | `Comm Ave under Mass Ave.JPG` (CC BY-SA 3.0) |
| Kenmore Square | `Newly completed Kenmore busway, May 2010.jpg` (CC BY 2.0), `Kenmore Square (26110575383).jpg`, `Kenmore Square (26648206021).jpg` (CC BY-SA 2.0) |
| Commonwealth Avenue Mall | `Commonwealth Avenue (2639441506).jpg` (CC BY 2.0), `Mapillary (BzhoQWT1A1nLF6ZJybvjzQ) (lxmbos6) 2017-10-10 12H40M55S676.jpg` (CC BY-SA 4.0) |
| Cerro Concepción | `Walk around Cerro Concepción - panoramio (5).jpg`, `Walk around Cerro Concepción - panoramio.jpg` (CC BY-SA 3.0), `SAN-VAL-VDM-37 (26448104091).jpg` (CC BY 2.0) |
| Hibiya-dori | `Mapillary (drivephotograph) 2017-11-19 00H37M22S000 (4076708675777054 at ctyV9pOqTHjilIEpB0sh6A).jpg` (CC BY-SA 4.0) |
| Victory Monument | `Victory monument.jpg` (CC BY-SA 4.0), `Victory Monument, Bangkok (8121170240) (2).jpg` (CC BY 2.0) |
| Democracy Monument | `อนุสาวรีย์ประชาธิปไตย-1.jpg` (CC BY-SA 4.0) |
| Rama VIII Bridge | `Rama VIII Bridge spanning the Chao Phraya River in Bangkok.jpg` (CC BY-SA 2.0) |
| Memorial Bridge | `สะพานพระพุทธยอดฟ้า Phra Phuttha Yodfa Bridge (Memorial Bridge) - panoramio.jpg` (CC BY 3.0) |
| Asok | `Thanon Asok Montri at Thanon Sukhumvit crossing.jpg` (CC BY-SA 3.0) |
| Yotsuya | `Yotsuya 4-chome intersection -01.jpg` (CC BY-SA 3.0) |
| Shibuya | `Scramble from above, SHIBUYA SKY (49367161357).jpg` (CC BY-SA 2.0), `Shibuya Crossing, Aerial.jpg` (CC BY 4.0) |
| Funatsubashi | `Funatsubashi Bridge Osaka JPN 001.jpg` (CC BY-SA 3.0) |
| Chuo-odori | `1 Chome Nishihonmachi, Nishi-ku, Ōsaka-shi, Ōsaka-fu 550-0005, Japan - panoramio.jpg` (CC BY-SA 3.0) |
| Minatogawa Park | `Minatogawa Park - panoramio (13).jpg`, `Minatogawa Park - panoramio (4).jpg` (CC BY 3.0) |
| Kama Tunnel | `20171028 KamikochiHwy 1326 (37980041545).jpg` (CC BY-SA 2.0), `Kama-Tunnel in Kamikouchi.JPG` (CC BY-SA 3.0) |
| Monument Avenue | `Breeds Hill from Bunker Hill Monument, June 2017.JPG` (CC BY-SA 3.0) |
| Charlesgate and Boylston Street | `View of Interstate 90 from Charlesgate in Boston.jpg` (CC BY-SA 4.0) |
| Northern Expressway | `Community College station from under I-93, January 2013.jpg`, `Community College station from east of I-93, July 2019.JPG` (CC BY-SA 3.0), `Lower deck of Northern Expressway viaduct, circa 1970s.jpg` (CC BY 2.0) |
| McCarthy Overpass | `McCarthy Overpass at Washington Street, December 2021.jpg`, `Closed Somerville Avenue off-ramp from McCarthy Overpass, July 2021.jpg`, `Closed entrance to McCarthy Overpass tunnel, July 2021.jpg` (CC BY-SA 4.0) |
| Charlestown Bridge | `Charlestown Bridge MA 01.jpg` (public domain) |
| Columbia Road | `Stairs from commuter rail platform at JFK UMass station to Columbia Road, April 2016.JPG` (CC BY-SA 3.0), `Outbound Red Line train approaching JFK UMass December 2025.jpg` (CC BY 4.0) |
| Soldiers Field Road | `Old freight lead from Beacon Park Yard, September 2014.JPG` (CC BY 3.0) |
| Tha Phra | `Tha Phra Intersection.jpg`, `Tha Phra Intersection2.jpg`, `Ratchada-Tha Phra.jpg`, `MRT Ta Phra station (View from Charansanitwong Rd.).jpg`, `Tha Phra intersection, seen on Charan Sanit Wong heading towards Ratchadaphisek road.jpg` (CC BY-SA 4.0) |
| Sirindhorn | `MRT Sirindhorn – Station 1.jpg`, `MRT Sirindhorn – Station 2.jpg`, `MRT Sirindhorn - View from Bang Plad intersection.jpg` (CC BY-SA 4.0) |
| Bang Plad, Bang Khun Non, Charan 13, Fai Chai | `MRT Bang Plad - Charansanitwong road.jpg`, `MRT Bang Khun Non – Charansanitwong road.jpg`, `MRT Charan 13 – Charansanitwong road.jpg`, `MRT Charan 13 – Phanitchayakan Thon Buri juction.jpg`, `Thanon Charan Sanit awong 2019-2-23.jpg` (CC BY-SA 4.0) |
| Chit Lom, Nana, Ratchadamri | `Bangkok Skytrain BTS 1.jpg`, `Bangkok Skytrain BTS 2.jpg`, `Estación Nana del Skytrain BTS de Bangkok 03.jpg` (CC BY-SA 4.0), `BTS Viaduct.JPG` (CC BY 2.5) |
| Mizumachi | `東京ミズマチ20250719-P1070500.jpg` (CC BY 4.0) |
| Okachimachi | `JRE Okachimachi Station north exit.jpg` (CC BY-SA 3.0) |
| Kaigan-dori | `Tokyo Route 316 -02.jpg` (CC BY-SA 3.0) |
| Mejiro-dori | `Kawamura High School01.jpg` (CC BY-SA 3.0) |
| Pathum Wan | `Siam Piwat Tower.jpg`, `National Stadium BTS Station (2021).jpg` (CC BY-SA 4.0) |
