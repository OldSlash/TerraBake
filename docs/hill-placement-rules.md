# Houses, streets and water on hills: rules by case

How houses, streets, banks and water sit on sloping ground in the viewer and in the GLB export, and why. The rules
rest on 28 hillside places compared with photographs (section 5) and on counts over eleven baked maps.

How things are drawn is in [viewer-drawing.md](viewer-drawing.md), section "Terrain". Bridges, junctions and widths of
roads are in [road-construction-rules.md](road-construction-rules.md).

**These rules are a starting point, not the truth**, in the same way as the road rules
([How to use these rules](road-construction-rules.md#how-to-use-these-rules)): the photograph decides, a rule that does
not work is changed or dropped, not everything is forced under one rule, a small special case that helps its places is
welcome, and a rough likeness is enough.

**Start value** marks a threshold chosen to begin with, to be tuned on pictures. All of them stand in `SHAPE`
(`viewer/shape.js`), `HOUSE` (`viewer/houses.js`) and `LEVEL` (`viewer/drape.js`), and again in `glb/src/rules.rs`.

## 1. What the photographs show

1. **A house on a slope keeps its storeys.** Its foot goes down to the low side, and on the high side at least one
   storey stands above the street. The roof is level. Its rows of windows are level too, and under the lowest one stands a
   blank base, often of stone, that grows down the slope from nothing to at most about a storey. Where there is room for more,
   the front to the low side has a storey more, with windows.
2. **Houses climb a street in steps.** Each has its own floor and roof line. No row leans.
3. **A street is level across and even along**, and its sidewalks climb with it.
4. **Between a street and the ground beside it** there is a short slope or a stone wall, and often nothing at all. In a
   town the street runs from house front to house front.
5. **A hairpin road lies on ledges**, one above another, with the hillside between them.
6. **Water is level.** A stream falls and never climbs.

## 2. What goes wrong without rules

Three things, counted on the drawn ground. "Without": a house at the lowest ground under its corners with the height of
the file above that, streets and water on the terrain file as it is, the ground a mesh with a point every 20 m.

**Houses sink into the hill.** Where the ground rises by more than the height of a house, the hill swallows it, and a
wedge of roof is left.

| Map | Ground rises under a house by, median / 1 in 10 | Roof below the ground on the high side, without / by the rules | Less than 2.5 m above it, without / by the rules |
|---|---|---|---|
| Positano | 5.2 / 12.7 m | 47 / 0 % | 72 / 9 % |
| Monaco | 2.7 / 7.1 m | 14.5 / 0 % | 37.5 / 2.5 % |
| Porto | 1.6 / 5.3 m | 7 / 0 % | 21 / 2 % |
| Toledo | 2.0 / 5.5 m | 7 / 0 % | 24 / 3 % |
| Lisbon, centre | 2.3 / 6.3 m | 7 / 0 % | 19 / 0.7 % |
| Valparaíso | 2.3 / 4.7 m | 3.5 / 0 % | 23 / 0.1 % |
| Kobe | 0.7 / 2.5 m | 1.1 / 0 % | 5 / 0.1 % |
| Boston | 0.6 / 1.8 m | 0.1 / 0 % | 1.8 / 0.5 % |
| Tokyo | 0.2 / 1.2 m | 0.2 / 0 % | 1.4 / 0.1 % |

In five of these maps most houses have no known height and get 6 m (Lisbon, Porto, Positano, Monaco and Valparaíso), and
in Kobe nine in ten. Stated heights do not save the others: in Positano their median is 2.9 m, and three in four such
houses are lower than the rise beneath them.

**Two grounds.** The terrain file has a point every 5 m, the drawn mesh one every 20 m. Where the two disagree, a street
gets banks and walls the place does not have, on Beacon Hill for example, or lies in a ditch.

| Street line against the drawn ground, 1 place in 10 worse than | without | by the rules |
|---|---|---|
| Porto | 1.28 m | 0.61 m |
| Lisbon, centre | 1.05 m | 0.45 m |
| Kobe | 1.26 m | 0.48 m |
| Tokyo | 0.40 m | 0.24 m |
| Boston | 0.36 m | 0.28 m |
| Kamikōchi | 2.13 m | 2.03 m |
| Positano | 1.43 m | 1.47 m |

The count takes in stairs and paths, which shape nothing (H3); most ways of the last two maps are such.

A finer mesh alone makes it worse. Elevation models guess the ground beneath houses, and the guess is often a mound: with
5 m one comes through a roof beside Rua da Bica, and houses at Guindais are buried deeper. It is also dear.

**Water climbs** when it is laid on the ground like a carpet. In Porto the elevation model has kept something of the
bridge, and the Douro rises to it in cones 45 m high.

## 3. Rules

### H1. One ground for everything

One shaped ground is worked out when a map is opened, and everything is placed on it: streets, houses, water and what
lies between. The terrain file stays as it is.

- **Beneath a street** the ground takes the street's height over its whole width and 2.5 m to each side, for its walks. Over
  6 m farther out it goes back to its own height. Of two streets close to one another the nearer one counts.
- **The mesh is laid through the streets.** Its points, one every 20 m, give way until it lies at their height. Only a
  square in which it still leaves a street by more than 0.3 m, or that lies along a bank higher than 1 m, is cut into
  squares of 10 m. With 5 m the pictures were no better, Kobe and Porto drew a third more triangles.
- **Flat country is left alone.** Where 96 of 100 heights of a square of 2 km lie within 16 m, only the water is shaped:
  the bumps of such a place come from the elevation model. All of Bangkok is flat in this sense, and most of Osaka.
- **Beneath a house the ground stays as it is.** A mound the model has there lifts the roof above it (H2). Lowering the ground
  to the foot of the house tears a pit along its uphill wall, for the points of the file are 5 m apart.
- A map drawn light, for a telephone, has no finer squares.

### H2. A house on a slope

- **Foot:** the lowest ground along the whole outline, looked at every 10 m and at every corner.
- **Roof:** level, and so high that a storey (2.5 m) shows above the highest ground along the outline and beneath the house,
  or all of it when the house is lower than that.
- **What the height counts from:** a height that is known counts from the foot. One that the file only assumes (the class of
  the building or nothing says how high it is) counts from the middle between the lowest and the highest ground, once
  that rises by more than 2 m: nobody measured it, and the fronts then show about the storeys the photographs show.
- **A bridge is no hill:** ground within 8 m of a deck does not count as the highest, for an elevation model may have
  kept the bridge as a ridge.
- **Rows of houses** need nothing more: each outline has its own foot, so they climb in steps.
- **Base:** where the slope makes a house higher over its foot than the file says, the wall has as many storeys with windows
  as there is room for, counted from the roof down. What is left under the lowest one, of what the slope has added, is a base
  without windows, less than a storey high: of stone in the natural look, a shade darker in the model look. Each look counts
  with its own storeys, 2.8 to 5 m high by the kind of the house. The plain look, and with it the GLB, has no windows and no
  base. On level ground, and where a known height clears the hill by itself, nothing is added and there is none.
- Its kind of front and of roof is that of the height in the file.

**Special case, a building that climbs in steps.** Where the ground rises by more than 12 m under one outline and the
building is less than half as high as that, one level roof makes a tower of eight to twelve storeys. Such a building is
cut across the slope into two to five houses, each of which climbs about 6 m and is at least 6 m deep. It is one house in
nine in Positano, one in a hundred in Porto, one in Boston and none in Osaka.

- A cut parts the building only where it runs inside it: a yard, closed or open to one side, stays open, and no wall crosses it.
- Where two of the houses meet, the higher one alone has a wall, down to the roof of the lower one and behind it.
- A piece less than 1.5 m wide on the mean is no house of its own: it goes with the neighbour it hangs on most. Only a
  building thin all over, a wall for example, keeps such pieces.

### H3. A street on a slope

- **Level across.**
- **Even along:** its height is that of the terrain, evened out over 20 m to each side, so that small bumps of the elevation
  model do not show. A real crest stays, a little rounder.
- **Its walks belong to it:** they lie on the ground it has shaped.
- **Where streets meet** they have one height. A side street comes into one that climbs with both its corners at the
  height the road has there, one higher than the other, and is level across again some metres farther on. A street too
  short for that keeps its own height.
- **Stairs, paths and trails shape nothing.** They climb by themselves, whatever the ground does.

**Special case, humps and pits at a bridge.** An elevation model may have kept a part of a bridge, and the street or the tracks
beneath climb into its underside; or it has the cutting beneath a road that the map does not call a bridge, and the
road drops into it. Within 150 m of the place where a deck begins, and beneath one, a hump or a pit is taken out when both its
sides are steeper than 1 in 5, it is at least 1.5 m high or deep and at most 160 m wide, as is that of a crossing on a wide bridge: from one rim to the other the way goes
straight on. No street is built so, while a real crest or an underpass has longer sides. Where another way runs over the hump
evenly, at 30 degrees to it or more, it stays: a railway on its bank would else drop into the street that passes beneath, for the map has both on the
ground there. A track beside another, whose line begins on the same hump, does not hold it. The bridge
stays where it stands: its ends keep their height.

**Special case, the bank before a bridge.** The end of a bridge is seldom mapped to the metre, and elevation data have no
walls but slopes: the last metres of the street before a bridge then lie on the slope of the cut, and tied to the
ground there the deck would hang down at that end. So a way that falls by more than 1 in 10 within the last 25 m before a
deck, by a metre or more, and does not fall so before, goes on at the height at which it began to: the ground beneath it is
raised as an abutment is. This holds for streets, rails and walks. Not where another street lies more than a metre lower beside it
there, which the bank would cover; and a way that falls for longer is a slope. Beneath the last 25 m of a street before a deck the
bank beside a water stands at the height of the street (H5 lowers it elsewhere), and the ground is drawn through the street there
in flat country too: else the shadow of the deck would fall on the low ground and be painted across the road.

**Special case, a bridge over a cut.** Where the elevation data have the cut that a bridge crosses, the bridge does not climb over it a
second time: it lies as level as its streets, and only as much higher as the room beneath asks for where the cut is not deep enough.

**Special case, a road that turns back beside itself.** In the turns of a mountain pass two stretches of one road lie nearer to
one another than its class is wide, and the wall of the upper one would stand on the lower one. Such a road is as narrow as
its turns leave it room with a metre for a wall on both sides, over its whole length, but at least half as wide as its class:
at Stelvio 6.9 m for 12 m. Two stretches count when 60 m of road or more lie between them. That is 3 of 135 roads at Stelvio,
9 of 72 182 in Tokyo and none in Kamikōchi.

### H4. Between a street and the ground

- **Mostly nothing:** the ground itself is the slope, over the 6 m of H1.
- **No wall stands in a mouth**, where another street, a drive or a walk comes in.
- **A step of 0.5 m or more** that is left beside a street is closed by an upright wall. In the natural look it is of light grey
  stone in courses.
- **Beside a path, a flight of stairs or a track** the natural and the model look draw a wall from 3 m on only: nobody builds
  one across a lawn. The plain look and the GLB draw it from 0.5 m on, so that a path in a cut can be seen.
- **In a hairpin** each turn has its own height, and a wall stands between two that lie close together. No bank of the upper
  one covers the lower one.

### H5. Water

- **A water that no line of the file runs in** is level: at a height that a quarter of the points inside its outline lie
  below. The outline itself is no guide, for it runs over quays and piers.
- **Any other** is followed front by front, 40 m each, from its lowest place upstream. Each front is level, and none lies above
  one farther up. If all of them lie within 2 m, the water is level as a whole. One level for a connected water is wrong: in
  Tokyo the bay and a river that rises by some 15 m are one.
- **None lies below** the height that 5 of 100 of its points lie below, for a dock pumped dry pulls no harbour down.
- **No water stands over a bridge** that lies as low as its road. Such a bridge runs from bank to bank, so that the water
  is lower than both: where it would lie higher than the deck it lies 0.3 m beneath it, and with it all that is farther down.
  Elevation models keep the trees and the islands of a garden pond and the walls of a moat, some 2 to 7 m above the water.
  Nor does the ground beneath such a bridge stand over it.
- **The last metres of a ramp**, up to 1.5 m high, show: the drawn ground is laid through them as through a street.
- **The banks** lie at the level of the water for 5 m and rise to their own height over 10 m more; what an elevation
  model has kept of a bridge goes with that.
- **Streams that are lines** lie on the ground as it is, and some climb a little. Most of their rises are culverts that pass
  under a hill, where ground lowered to the stream would be a trench of up to 89 m.
- **Streets and bridges do not read the level of the water**, so that the ends of a bridge stay where they are.

### H6. Stairs

A flight of stairs is painted with treads across the way in the natural look, until a tread is smaller than a pixel. It
tells stairs from a ramp up to some 250 m away. From the side a flight is still smooth.

## 4. What the rules cannot know

- **The real height of most houses**, and what a stated height was measured from.
- **The ground beneath houses.** Every elevation model guesses it.
- **Terraces, garden walls and cellars** the data does not have.
- **Rows drawn as one outline.** A row of terraced hotels in Positano is one building of 92 m in the data; it climbs in
  steps, which are longer than the real ones.
- **Coarse elevation.** Valparaíso has only a 30 m model of the surface, roofs and trees included, and Positano a 10 m one.
  There a place is judged by its general shape.

## 5. The places

| Place | Centre (lat, lon) | What the photographs show | What still differs |
|---|---|---|---|
| Rua da Bica, Lisbon | 38.7091, −9.1467 | houses step up on both sides of a straight, even street; several storeys everywhere; at the upper end one to three metres of blank wall under the lowest windows | two rows of windows for three to five storeys |
| Alfama, Lisbon | 38.7115, −9.1300 | dense roofs in steps down to the river, three to five storeys | two rows of windows; large low outlines at the castle hill |
| Guindais, Porto | 41.1415, −8.6090 | houses in terraces beside a stairway; funicular on its own slope below the wall | garden walls and terraces |
| Dom Luís I Bridge, Porto | 41.1399, −8.6094 | level river; one deck above, one below | the arch of the bridge |
| Positano | 40.6275, 14.4840 | houses of two to five storeys above one another on a steep slope | little hillside between the houses; one outline for a row of hotels |
| Cerro Alegre, Valparaíso | −33.0425, −71.6285 | steep, even streets; house fronts taller on the low side | most fronts show one row of windows; houses stand apart from the street |
| Beacon Hill, Boston | 42.3587, −71.0675 | streets climb evenly from front to front; sidewalks climb with them | nothing of the slope |
| Bunker Hill, Boston | 42.3763, −71.0608 | streets run down from the square on all sides; rows of houses in steps | the square hardly stands out above its streets |
| Kitano, Kobe | 34.7015, 135.1900 | stairs and garden walls between houses on a slope | the garden walls |
| Stelvio Pass | 46.5305, 10.4560 | hairpins on ledges, low walls, hillside between the turns | at the lowest turn walls and hardly any hillside between the stretches; the parapets |
| Geiranger | 62.0950, 7.2150 | level fjord; road in bends down to it; houses on small terraces | the terraces under the houses |
| Ribeira, Porto | 41.1412, −8.6128 | rows of houses rise behind one another from the quay to the cathedral, four to six storeys at the river | two to four storeys at the river |
| Copp's Hill, Boston | 42.3668, −71.0560 | a burying ground on one smooth green rise; an even street between brick fronts | nothing of the slope |
| Atago Hill, Tokyo | 35.6649, 139.7488 | one straight flight of stairs up a steep wooded hill above the street | the trees of the hill; low houses at its foot |

These show the base of a house and the cuts of a building that climbs in steps:

| Place | Centre (lat, lon) | What the photographs show | What still differs |
|---|---|---|---|
| French House, Kobe | 34.7010, 135.1911 | a base of stone that grows down the street to some 2 m, two whole rows of windows above it | the houses stand off the pavement |
| Cerro Concepción, Valparaíso | −33.0412, −71.6295 | a blank band under the lowest windows that grows downhill | rough stone for grey plaster |
| São Bento station, Porto | 41.1455, −8.6095 | tracks and platforms run between two side wings, nothing stands across them | the glass roof of the hall |
| Building with yards, Meguro, Tokyo | 35.6428, 139.7041 | open yards between wings whose roofs lie at several heights | the real roofs step wing by wing |
| Long block, Akasaka, Tokyo | 35.6773, 139.7376 | one front along a bend, nothing beside it on the hollow side | one roof, not two |
| Block of flats, Shinohara, Kobe | 34.7261, 135.2291 | even rows of balconies over a blank base one to two storeys high | a base of half a metre |
| Stairs in Hiroo, Tokyo | 35.6533, 139.7163 | a blank wall beside the lower part of the stairs, storeys with windows above it | a lower base |
| Embassy at Kurayamizaka, Tokyo | 35.6560, 139.7323 | a blank brick wall that grows as the street falls | a storey with windows in its place |
| Somerville High School, Boston | 42.3868, −71.0957 | five to six rows of windows over a plain base at the low end | three rows of high windows |
| Hotakadake-sansō, Kamikōchi | 36.2936, 137.6476 | two whole rows of windows above a terrace of stone | a base in the place of the terrace |
| Street in Cerro Alegre, Valparaíso | −33.0418, −71.6290 | two whole rows of windows over a plain base that grows downhill | the houses stand apart |
| Terraced block, Tarumi, Kobe | 34.7438, 135.1526 | a long wing that bends, nothing in the open beside it | steps along the slope, not at the joints |
| Convent of la Concepción Francisca, Toledo | 39.8604, −4.0193 | wings with roofs at several heights | too many windows; the tower |
| Buda Castle, Budapest | 47.4960, 19.0396 | a great open court between the wings, one line of roofs over a blank base | five steps, no base |

Copp's Hill, Ribeira, Atago Hill and the last nine tune no rule: they are looked at when one changes, as places nobody
had in mind.

Toledo and Monaco were counted but no photograph found shows the slope well enough to judge them.

### Photographs

From [Wikimedia Commons](https://commons.wikimedia.org), by file name, where nothing else is said.

| Place | Files and licence |
|---|---|
| Rua da Bica | `A descer a Bica.jpg` (CC BY-SA 3.0), `Elevador da Bica de lado.jpg` (CC BY-SA 2.0) |
| Alfama | `View across Alfama from the Miradouro de Santa Luzia 02.jpg` (CC BY-SA 4.0), `Alfama (47525488311).jpg` (CC BY 2.0) |
| Guindais | `Funicular, Fortifications, and Flats A Panoramic View of Porto's Riverside Charm (55247070845).jpg`, `A Bird's-Eye View of Porto's Ribeira District with its Iconic Red-Tiled Roofs and Extensive Stairways (55246883373).jpg` (CC BY 4.0), `Escadas dos Guindáis, Oporto (17130683043).jpg` (CC BY 2.0) |
| Dom Luís I Bridge | `Ponte Luiz I (43982953624).jpg` (CC BY-SA 2.0), `Dom Luis I bridge from Jardim do Morro (1).jpg`, `Dom Luis I bridge from east.JPG` (CC BY-SA 4.0), `Puente Don Luis I, Oporto, Portugal, 2012-05-09, DD 13.JPG` (CC BY-SA 3.0) |
| Positano | `Positano Colorful Buildings - panoramio.jpg` (CC BY-SA 3.0), `Positano, Italy (Unsplash).jpg` (CC0) |
| Cerro Alegre | `Walk around Cerro Concepción - panoramio.jpg`, `Walk around Cerro Concepción - panoramio (5).jpg` (CC BY-SA 3.0) |
| Beacon Hill | `Walnut Street - panoramio.jpg` (CC BY-SA 3.0), `Acorn Street (Boston) 1 2019-11-28.jpg` (CC BY-SA 4.0) |
| Bunker Hill | `Breeds Hill from Bunker Hill Monument, June 2017.JPG`, `Bunker Hill from Bunker Hill Monument, June 2017.JPG` (CC BY-SA 3.0) |
| Kitano | `View of Thomas House from Kitanozaka Street.JPG`, `Path near Kitano Temman Shrine.JPG` (CC BY-SA 4.0) |
| Stelvio Pass | `Stelvio Pass Bolzano side 1.jpg` (CC BY-SA 4.0), `Silnice na Passo Stelvio - Itálie - panoramio.jpg` (CC BY 3.0) |
| Geiranger | `View to Geiranger from Flydalsjuvet, 2013 June.jpg` (CC BY-SA 3.0), `Geiranger 01.jpg` (CC BY-SA 2.0) |
| Ribeira | `Ribeira Aerial.jpg`, `Ribeira from Dom Luis I bridge (1).jpg` (CC BY-SA 4.0) |
| Copp's Hill | `Copp's Hill Burying Ground I - panoramio.jpg`, `Copp's Hill Burial Ground.jpg` (CC BY-SA 3.0), `2017 Old North Church from Hull Street.jpg` (CC BY-SA 4.0) |
| Atago Hill | `Stairs to Atago Shrine 愛宕神社 - panoramio.jpg` (CC BY 3.0), `Atago Shrine against the tall buildings of Tokyo.jpg` (CC BY 4.0) |
| French House | `French House in Kitano-cho, Kobe.jpg` (CC BY-SA 4.0) |
| Cerro Concepción | as for Cerro Alegre |
| São Bento | `Estação de São Bento, 2008.11.25 (5003673325).jpg` (CC BY-SA 2.0) |
| Shinohara | `六甲の集合住宅 - panoramio.jpg` (CC BY 3.0) |
| Hiroo | `Trap in een woonstraat in Hiroo 3-chōme, -19 januari 2025 16：45.jpg` (CC0) |
| Kurayamizaka | `Embassy of Austria, Tokyo.jpg` (CC BY 2.0) |
| Somerville High School | `New building of Somerville High School, December 2021.JPG` (CC BY-SA 4.0), `Somerville High School from Community Path July 2025.jpg` (CC BY 4.0) |
| Hotakadake-sansō | `Hotakadake-sanso 01.jpg` (CC BY 3.0) |
| Street in Cerro Alegre | `SAN-VAL-VDM-37 (26448104091).jpg` (CC BY 2.0) |
| Toledo | `The rooftops of an old city - Flickr - Pedro Nuno Caetano.jpg` (CC BY 2.0), `Convento de la Concepción. Toledo.jpg` (CC BY 3.0) |
| Buda Castle | `Buda Castle (Royal Palace) from across the Danube, Budapest (2025).jpg` (CC BY-SA 4.0), `Statue of Architecture, National Széchényi Library, Royal Palace, 2016 Budapest.jpg` (CC BY-SA 3.0) |

Meguro, Akasaka and Tarumi: aerial images of the Geospatial Information Authority of Japan
([seamless photo](https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto)).
