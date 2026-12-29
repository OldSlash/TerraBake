# visual-acceptance Specification

## Purpose

Makes "the city looks right" a repeatable check: fixed views of known landmarks,
screenshots taken by a program, automatic image checks, written rules for judging each
picture, and a record of the verdicts with every change that alters the picture.

## Requirements

### Requirement: Named views from the data

Each area SHALL have named views in `viewer/views.json`: an `overview` of the whole box
from the south-east at a 45° tilt, and one view per landmark of its checklist. A view
SHALL record the landmark's name and Overture id as found in the fetched data, and its
target SHALL lie inside the area's box.

#### Scenario: Target inside the box

- **WHEN** the views file is checked by its test
- **THEN** every view's target lies inside its area's box and names a landmark found in
  the data

### Requirement: Screenshot tool

`node viewer/tools/shoot.mjs` SHALL start an installed Chromium-based browser without a
window, at a viewport of 1600 × 1000 and scale 1, open each requested view, wait for the
ready mark up to a time limit, and save a PNG named after area and view. It SHALL record
console errors, the on-screen counters, the time from navigation to the ready mark and
the WebGL renderer used.

#### Scenario: All views

- **WHEN** `node viewer/tools/shoot.mjs --all` runs with the repository served
- **THEN** one PNG per named view of every baked area is written under
  `data/screens/<run>/`, with a `shots.json` listing each file, its SHA-256, the errors
  and the counters

#### Scenario: Page fails

- **WHEN** a page sets its mark to failed or does not become ready in time
- **THEN** the tool records the error for that view, continues with the next, and exits
  with code 1 at the end

### Requirement: Automatic image checks

The tool SHALL fail a screenshot that is blank (too few distinct colours, or one colour
over 95 % of the pixels), or that differs from a second shot of the same view taken after
a reload. It SHALL record the SHA-256 of the file each shot was taken from.

#### Scenario: Blank frame

- **WHEN** a view renders only the background colour
- **THEN** the tool marks that screenshot as failing the blank check

#### Scenario: Same picture twice

- **WHEN** the same view is shot twice with a reload in between
- **THEN** the two images are pixel-identical, or the view fails the repeat check

#### Scenario: File of each shot

- **WHEN** a run has finished
- **THEN** `shots.json` gives for every shot the SHA-256 of the city file it shows, and of
  the terrain file when terrain was on

### Requirement: Every screenshot is looked at

Each screenshot SHALL be looked at by the reviewer and judged against the general checks
and its area's items. A picture SHALL NOT be passed from counters, code or automatic
checks alone.

#### Scenario: Verdict per view

- **WHEN** a change's visual acceptance is complete
- **THEN** every view of every area has a verdict, pass, fail or known issue, written by
  someone who looked at its screenshot

### Requirement: General checks

Every view SHALL be judged against these checks; a check that does not apply yet is
marked "n/a": something drawn; no text over the map besides the counters; the right
file's hash in the record; no flicker; no seams; buildings standing right; plausible
heights; holes open; clean box edges; layers lining up; continuous ribbons; drawing
order; same picture twice; landmark in place; no errors.

#### Scenario: Floating building

- **WHEN** a screenshot shows a building hovering above the ground or sunk into it
- **THEN** the view fails "buildings standing right"

#### Scenario: Filled courtyard

- **WHEN** a screenshot shows a courtyard or island filled where the data has a hole
- **THEN** the view fails "holes open"

#### Scenario: Flicker

- **WHEN** a screenshot shows striped or speckled patterns where two flat surfaces meet
- **THEN** the view fails "no flicker"

#### Scenario: Landmark off centre

- **WHEN** a named view does not show its landmark in the middle third of the frame
- **THEN** the view fails "landmark in place", which points at the projection or origin

#### Scenario: Implausible heights

- **WHEN** a needle rises far above the area's tallest known building, or a district
  with measured heights shows uniform boxes
- **THEN** the view fails "plausible heights"

#### Scenario: Credit over the map

- **WHEN** a screenshot shows a credit line, a licence link or a file hash
- **THEN** the view fails "no text over the map besides the counters"

### Requirement: Building items per area

With buildings drawn, the views SHALL show: in Tokyo, towers of varied height at
Marunouchi and small houses kept apart in the dense district; in Boston, varied measured
heights in the financial district and rows with their gaps in Back Bay; in Bangkok, the
old town's low buildings coloured as fallback heights in the height-source colouring; in
Kamikōchi, almost no buildings; in every overview, nothing outside the box.

#### Scenario: Dense houses kept apart

- **WHEN** the Tokyo `dense-houses` view is judged
- **THEN** individual small houses are distinguishable and not merged into one block

### Requirement: Regression against accepted views

When a later change shoots views with `?layers=` limited to the layers an earlier change
drew, the images SHALL be compared pixel by pixel, over the whole picture, with that
change's accepted screenshots, and any difference SHALL be explained in the record or
counted as a failure.

#### Scenario: Unexplained difference

- **WHEN** a buildings-only view differs from its accepted image and the change did not
  touch buildings
- **THEN** the view fails regression

#### Scenario: Whole picture compared

- **WHEN** a view differs from its accepted image only in its bottom rows
- **THEN** the view fails regression like any other difference

### Requirement: The record

Each change with visual acceptance SHALL write `acceptance.md` in its change folder with
one row per view of every area: area, view, layers, failed checks, area items, verdict,
screenshot name and SHA-256, and a note. Screenshots stay out of git.

#### Scenario: Record complete

- **WHEN** a change's `acceptance.md` is read
- **THEN** it has one row per named view of every area, each with a verdict

### Requirement: Road and rail items per area

With roads and rail drawn, the views SHALL show: in Bangkok, the river bridges and Rama
VIII Bridge raised as continuous decks, the elevated rail above Sukhumvit Road, stacked
expressway lanes; in Tokyo, the rail hub with underground lines not drawn and the
expressway raised and stacked; in Osaka, the bridges of Nakanoshima and Dotonbori raised;
in Kamikōchi, trails as thin ribbons and Kappa Bridge raised; in Boston, the Charles
River bridges raised.

#### Scenario: Bridge deck continuous

- **WHEN** the Bangkok `rama8-bridge` view is judged
- **THEN** the bridge is one raised deck from bank to bank with no gap or step at its
  span ends

#### Scenario: Tunnel hidden

- **WHEN** the Tokyo `tokyo-station` view is judged
- **THEN** lines known to run underground there are not drawn

### Requirement: Roads between buildings

With buildings and roads drawn, ribbons SHALL run between buildings, not through them,
except where a bridge, tunnel or passage explains it.

#### Scenario: Road through a block

- **WHEN** a ground-level road runs through the middle of buildings with no bridge,
  tunnel or passage
- **THEN** the view fails "layers lining up"

### Requirement: Water items per area

With water drawn, the views SHALL show: in Bangkok, the river as one continuous surface
under its bridges and Khlong Saen Saep as a continuous line; in Tokyo, the palace moats
with islands and inner edges open; in Osaka, Nakanoshima as an island between two rivers
and the castle moats around the keep grounds; in Kamikōchi, the Azusa River, Taisho Pond
and the streams; in Boston, the Charles River under its bridges and the pond in the
Common.

#### Scenario: Seamless river

- **WHEN** the Bangkok `overview` is judged
- **THEN** the river shows no line or gap across it anywhere in the box

### Requirement: Water and banks line up

Water SHALL not cover streets or buildings, and bridges SHALL cross water where the
views show rivers and moats.

#### Scenario: Water over a street

- **WHEN** water is drawn over a street that runs along a bank
- **THEN** the view fails "layers lining up"

### Requirement: Green items per area

With green areas drawn, the views SHALL show: in Tokyo, the palace grounds and gardens
green inside the moats; in Osaka, the castle park green around the keep; in Kamikōchi,
forest over most of the box with trees in forest only and none on trails; in Boston, the
Common and the Public Garden green; in Bangkok, Lumphini Park green in the overview.

#### Scenario: Forest between trails

- **WHEN** the Kamikōchi `forest-trails` view is judged
- **THEN** trees stand on both sides of the trail and none on it

#### Scenario: Trees only in forest

- **WHEN** any view shows trees
- **THEN** every tree stands on a forest surface, none on water, park lawns or buildings

### Requirement: Height items per area

With roads and rail drawn, the views SHALL show: in Tokyo, the Inner Circular Route coming
off its deck into the Chiyoda tunnel at Chidorigafuchi with no deck end in the air, the
three levels of the Edobashi junction stacked apart, and the route along Hama-rikyu Gardens
moving between tunnel, ground and deck without a step; in Osaka, the Hanshin decks at
Minatomachi coming down into their tunnel, the Yodogawa-Sagan Line at its portal, and the
Keihan Nakanoshima Line descending into its tunnel.

#### Scenario: No step at a ramp

- **WHEN** a view of a deck and its approach is judged
- **THEN** the approach rises over a visible length, with no wall-like step at the deck's
  end, or the ramp is one the report lists as made steeper

### Requirement: Views of decks and tunnels

Tokyo SHALL have the named views `chidorigafuchi-portal` and `hama-rikyu-expressway`, and
Osaka the views `minatomachi`, `yodogawa-portal` and `nakanoshima-line`, each found by a
landmark name in the fetched data as the other views are, aimed where the deck meets the
tunnel.

#### Scenario: Portal in frame

- **WHEN** the Tokyo `chidorigafuchi-portal` view is shot
- **THEN** the place where the Inner Circular Route's deck meets its tunnel lies in the
  middle third of the frame

### Requirement: Bridge and tunnel items per area

With roads and rail drawn, the views SHALL show: in Tokyo, the Edobashi decks as shaded
bodies on piers with the two carriageways side by side, the Inner Circular Route at
Chidorigafuchi going down into a trench and a portal with the ground closed beyond it, and
no indoor footway on the streets around Tokyo Station; in Osaka, the Hanshin decks at
Minatomachi ending in a portal, the Keihan Nakanoshima Line entering its portal, and the
Dotonbori bridges as bodies.

#### Scenario: Portal seen

- **WHEN** the Tokyo `chidorigafuchi-portal` view is judged
- **THEN** a trench with walls and a dark portal is visible where the deck meets the
  tunnel, and nothing of the tunnel shows beyond it

#### Scenario: Carriageways apart

- **WHEN** the Tokyo `shuto-expressway` view is judged
- **THEN** parallel carriageways show as two decks with a gap or a shared edge, not as one
  overlapping band with ragged edges

### Requirement: Wall items per area

With walls drawn, the views SHALL show: in Tokyo, the palace's walls along the moats
around the East Gardens and at Chidorigafuchi, as continuous as the data maps them, and
low garden walls elsewhere; in Osaka, the castle's walls around the keep grounds. No wall
SHALL stand in water or cross a street, except where the data puts it there. Walls are as
tall as the data or their kind's default makes them, whatever stands next to them.

#### Scenario: Palace walls continuous

- **WHEN** the Tokyo `palace-walls` view is judged
- **THEN** the walls along the moats run without gaps the data does not have, and stand at
  the water's edge

### Requirement: Views of walls

Tokyo SHALL have the named view `palace-walls`, centred on the East Gardens of the
Imperial Palace, and Osaka the view `castle-walls`, centred on the keep grounds of Osaka
Castle, each found by a landmark name in the fetched data as the other views are.

#### Scenario: Walls in frame

- **WHEN** the Osaka `castle-walls` view is shot
- **THEN** walls along at least two sides of the keep grounds are in the frame

### Requirement: Land use items per area

With land use drawn, the views SHALL show: in Tokyo, Aoyama Cemetery in the cemetery colour
with the school grounds and pitches around it in theirs; in Osaka, the baseball ground in
Osaka Castle Park in the sport colour, and the parking and industrial land the data holds
in the `west-waterfront` view in theirs. No template tree SHALL stand on a pitch,
playground, plaza or parking lot, and land use SHALL NOT cover water.

#### Scenario: Cemetery by its colour

- **WHEN** the Tokyo `aoyama` view is judged
- **THEN** the cemetery shows in its own colour, apart from the parks and schools around it

### Requirement: View of land use

Tokyo SHALL have the named view `aoyama`, centred on Aoyama Cemetery, found by its name in
the fetched data as the other views are.

#### Scenario: Cemetery in frame

- **WHEN** the Tokyo `aoyama` view is shot
- **THEN** the cemetery lies in the middle third of the frame

### Requirement: Screenshots with terrain

`node viewer/tools/shoot.mjs --terrain` SHALL open every requested view with `&terrain=1`
and record in `shots.json` that terrain was on and which terrain file was loaded (its
SHA-256), or, for a tile set, the set's `set.json` (its SHA-256) and the number of terrain
tiles the page loaded.

#### Scenario: All views with terrain

- **WHEN** `node viewer/tools/shoot.mjs --all --terrain --run 18/terrain` runs with every
  area's terrain baked
- **THEN** one PNG per named view is written under `data/screens/18/terrain/`, and
  `shots.json` names the terrain file of each

#### Scenario: Set with terrain shot

- **WHEN** a view of Kamikōchi's tile set is shot with `--terrain`
- **THEN** its record in `shots.json` names the set's `set.json` with its SHA-256 and the
  100 terrain tiles the page loaded

### Requirement: Terrain does not change views without it

Every named view shot without terrain after this change SHALL be compared with the newest
accepted images, and any differing pixel of the whole picture SHALL fail the view.

#### Scenario: Flat views unchanged

- **WHEN** all views are shot without `--terrain` and compared with the newest accepted
  set
- **THEN** no view differs from its accepted image

### Requirement: General terrain items

Each view shot with terrain SHALL be judged, besides the general checks, against these
items: no flat layer hidden under the ground or floating over it; no building, wall,
tree or pier floating; every deck meeting the ground at both ends.

#### Scenario: Floating building

- **WHEN** a view with terrain shows a building whose base stands above the ground
- **THEN** the view fails and the record names the building's place

### Requirement: Terrain items per area

Each view shot with terrain SHALL also be judged against its area's item: in Kamikōchi
the valley floor with the Azusa River and Taishō Pond below the mountains on both sides;
in Tokyo the higher ground west of the palace above the low ground east of Tokyo
Station; in Osaka the plateau of Osaka Castle above the low ground to its west; in Boston
Beacon Hill above Back Bay; in Bangkok a nearly flat ground with no building in a pit.

#### Scenario: Valley in Kamikōchi

- **WHEN** the Kamikōchi overview is shot with terrain
- **THEN** the record says whether the river and the pond lie in the valley floor below
  the mountains, and the view fails if they do not

### Requirement: Terrain in the record

The change's `acceptance.md` SHALL hold one row per view shot with terrain, and per area
the provider, the sources used with their point counts, the terrain file's size, and the
time to the ready mark and the triangles drawn with and without terrain; for a tile set
also the number of terrain tiles, their bytes against the joined terrain file, and the
time to the ready mark and the triangles on the set against the joined files.

#### Scenario: Record complete

- **WHEN** `acceptance.md` is read after the terrain views are judged
- **THEN** it has a row for every view and the per-area figures listed above

### Requirement: Screenshots with markings

`node viewer/tools/shoot.mjs --markings` SHALL open every requested view with
`&markings=1` and record in `shots.json` that markings were on.

#### Scenario: All views with markings

- **WHEN** `node viewer/tools/shoot.mjs --all --markings --run 19/markings` runs
- **THEN** one PNG per named view is written under `data/screens/19/markings/`, and
  `shots.json` says markings were on for each

### Requirement: Close views of markings

Each area except Kamikōchi SHALL have a named view `markings` at about 250 m from a
landmark with marked roads and crossings in sight: Harumi-dōri at the Sukiyabashi
crossing in Tokyo, the Dotonbori River in Osaka, Commonwealth Avenue in Boston, and the
BTS Sukhumvit Line at Asok in Bangkok. The distance is the camera's distance to its
target.

#### Scenario: View exists

- **WHEN** `views.json` is read
- **THEN** Tokyo, Osaka, Boston and Bangkok each have a view `markings` whose camera lies
  between 200 and 300 m from its target

### Requirement: Marking items

Each view shot with markings SHALL be judged, besides the general checks, against these
items: lines lie inside their road and follow it through bends; no marking on footways,
rail, tunnels or water; crosswalks across the road at junctions, not along it; stop lines
across the street; no flicker between markings and road; and in the close views, centre
and lane lines readable.

#### Scenario: Crosswalk along a road

- **WHEN** a view shows a crosswalk whose stripes run across the road instead of along it
- **THEN** the view fails and the record names its place

### Requirement: Markings do not change views without them

Every named view shot without markings after this change SHALL be compared with the newest
accepted images, and any differing pixel of the whole picture SHALL fail the view.

#### Scenario: Plain views unchanged

- **WHEN** all views are shot without `--markings` and compared with the newest accepted
  set
- **THEN** no view differs from its accepted image

### Requirement: Close view of a road on a slope

Kamikōchi SHALL have a named view `slope-road` at about 300 m from 上高地公園線 where it
climbs along the side of the Azusa gorge north of the Kama tunnel, with the road and the
slope it is cut into in sight. The distance is the camera's distance to its target.

#### Scenario: View exists

- **WHEN** `views.json` is read
- **THEN** Kamikōchi has a view `slope-road` whose camera lies between 250 and 350 m from
  its target

### Requirement: Road items on slopes

Each view shot with terrain SHALL be judged, besides the general checks and the terrain
items, against these items: roads and rail on slopes level across their width; ribbon
edges straight along the road, not zigzagging along the ground's triangles; no road hidden
by the slope it lies on; cut and fill faces where a road leaves the ground, none standing
in the open where the road lies on it; decks meeting the roads at their ends; markings on
the roads they belong to.

#### Scenario: Road leaning with the hill

- **WHEN** a view with terrain shows a road on a slope whose uphill edge lies higher than
  its downhill edge by the slope of the hill
- **THEN** the view fails and the record names its place

### Requirement: Terrain views compared after the change

Every named view shot with terrain after this change SHALL be compared with the accepted
terrain images of change 18, every view that differs SHALL be looked at, and its record
SHALL say what changed.

#### Scenario: Flat city with terrain

- **WHEN** a view of Tokyo is shot with terrain before and after this change
- **THEN** the record names the difference, such as ribbon edges no longer cut along the
  ground's triangles, and the view passes only if the roads still lie where they did

### Requirement: Views on tile corners

Each test area SHALL have named views aimed at a corner of its 1 000 m tiles where a
landmark crosses a tile border, written by `terrabake-dev views` from the fetched data:
Tokyo `seam-expressway` (the Inner Circular Route), Boston `seam-river` (the Charles
River) and `seam-harbour` (Fort Point Channel), Bangkok `seam-river` (the Chao Phraya),
Osaka `seam-river` (the Dojima River) and Kamikōchi `seam-switchback` (a switchback
trail), each recording its landmark as the other views do.

#### Scenario: Corner views exist

- **WHEN** `views.json` is read by its test
- **THEN** the target of each of these views, projected with its area's system, lies
  within 0.1 m of a corner of the area's 1 000 m tiles that is shared by four of its tiles,
  and its camera lies between 550 and 650 m from its target

#### Scenario: Landmark across a border

- **WHEN** the landmark of a corner view is read from the fetched data by its test
- **THEN** it crosses a tile border less than 500 m from the view's corner

### Requirement: Screenshots of tile sets

`node viewer/tools/shoot.mjs --set` SHALL shoot each requested view on its area's tile
set, the `set` that `viewer/views.json` names for the area, skipping areas without a baked
set, under the same picture names as without it; `--tiles` SHALL open each view with
`&tiles=1`. For a set, `shots.json` SHALL record the link of `set.json`, its SHA-256 and
the tiles loaded, and `--compare` SHALL leave out the counters box as well as the credit
strip.

#### Scenario: Views of the sets

- **WHEN** `node viewer/tools/shoot.mjs --all --set --run 27/set` runs with the sets of
  the test areas baked
- **THEN** one PNG per named view is written under `data/screens/27/set/`, and
  `shots.json` names each view's `set.json`, its SHA-256 and its 100 tiles

#### Scenario: Compared with the joined file's shots

- **WHEN** the same run is given `--compare data/screens/27/joined`
- **THEN** each record counts the pixels that differ from the joined file's picture of the
  same name outside the credit strip and the counters box, and any such pixel fails the
  view

### Requirement: Tile sets against joined files

Every named view of every test area SHALL be shot on its tile set and on its joined file,
plain, with markings and in the height-source colouring, and each set's picture compared
with its joined file's. A pixel that differs outside the credit strip and the counters box,
or a difference in draw calls, SHALL fail the view until its cause is found and removed.

#### Scenario: Difference along a border

- **WHEN** a set's picture differs from its joined file's along a tile border
- **THEN** the view fails, and the record names the border, the layer and the cause

### Requirement: Seam items

Each view of a set SHALL be judged, besides the general checks and its area's items, on
its pictures with and without `&tiles=1`: no line, gap, step or overlap along a tile
border; ribbons, markings, water lines and walls continuous across it; no portal, end face
or cap at a border; decks and trenches continuous across it; buildings that reach past
their tile whole and once; trees continuous, none on a neighbouring tile's road or
building; the borders where the view's corner puts them.

#### Scenario: Portal at a border

- **WHEN** a picture of a set shows a dark portal or a wall end face where a road, trench
  or wall crosses a tile border
- **THEN** the view fails and the record names the place

#### Scenario: Dashes broken at a border

- **WHEN** a picture of a set with markings shows a centre line whose dashes start anew at
  a tile border
- **THEN** the view fails and the record names the place

### Requirement: Tile sets in the record

The change's `acceptance.md` SHALL hold one row per view of every test area for its set
and its joined file, with the differing pixels and, for both, the tiles loaded, draw
calls, triangles, geometry bytes and time to the ready mark; per area the set's tiles and
bytes against the joined file; for a set larger than the window, the tiles held, draw
calls, triangles, geometry and frame time where it was looked at, and the time to load new
tiles.

#### Scenario: Record complete

- **WHEN** `acceptance.md` is read after the sets are judged
- **THEN** it has a row for every view on its set and on its joined file, and the per-area
  figures listed above

#### Scenario: Local areas by address

- **WHEN** Kobe's set and the 100 × 100 km Bangkok set are looked at
- **THEN** the record gives the address of every view looked at, its verdict against the
  seam items, and for the Bangkok set the figures listed above

### Requirement: Views on tile corners with terrain

Kamikōchi SHALL have the named view `slope-corner` and Boston the view `hill-corner`,
aimed at the corner of the set's tiles nearest to the target of `slope-road` and of
`boston-common`, from about 500 m, so that four terrain tiles meet in the middle of the
frame. The distance is the camera's distance to its target.

#### Scenario: Corner views exist

- **WHEN** `views.json` is read by its test
- **THEN** the targets of `slope-corner` and `hill-corner`, projected with their area's
  system, lie within 0.1 m of a corner of the set's tiles, and each camera lies between
  450 and 550 m from its target

### Requirement: Terrain seam items

Each view shot with terrain on a tile set SHALL be judged, besides the general checks, the
terrain items and the road items on slopes, against these items: no gap along a tile edge;
no line or step in the ground's shade along a tile edge; flat layers continuous across it;
roads and rail level on both sides of it with no step; decks and trenches straight across
it; buildings reaching into a neighbouring tile standing on its ground.

#### Scenario: Line in the shade

- **WHEN** a view with terrain shows a lighter or darker line along a tile edge
- **THEN** the view fails and the record names the edge

#### Scenario: Deck dipping at a tile edge

- **WHEN** a view with terrain shows a deck that bends down toward the ground where it
  crosses a tile edge
- **THEN** the view fails and the record names the place

### Requirement: Sets with terrain against joined files

Every named view shot with terrain on a tile set SHALL also be shot on the set's joined
city and terrain files. Every view whose two pictures differ SHALL be looked at, and the
record SHALL say what differs and why.

#### Scenario: Same ground both ways

- **WHEN** the Kamikōchi overview is shot with terrain on the set and on the joined files
- **THEN** the record names every difference, and the view fails if the ground or its shade
  differs along a tile edge

### Requirement: Flights looked through

A change to what the viewer draws SHALL be judged on flights as well as on pictures: each test area
in each look, with the camera moving forward, sideways, turning, rising and zooming, near the ground
and from afar. Each flight SHALL be recorded frame by frame, at the steps of slow motion and at the
speed the page itself moves.

#### Scenario: Blinking that no picture shows

- **WHEN** every screenshot of a view passes and a wall changes its colour from frame to frame while
  the camera moves
- **THEN** the flight fails "no flicker" and the place is named in the record

### Requirement: Marked places looked at

Every place the recorder marks, and every fifth frame of each flight, SHALL be looked at by someone
who did not write the fix; a flight SHALL NOT pass from the recorder's numbers alone.

#### Scenario: A place marked and judged

- **WHEN** the recorder marks a square of 40 × 40 pixels in which the same pixel blinks in more than
  2 of 40 frames
- **THEN** its enlarged strip is looked at and the record says what it shows and whether it is put
  right

### Requirement: Nothing of a recording is kept

Frames, videos and strips SHALL be deleted once they have been judged. What stays of them is the
record in `acceptance.md`: numbers and words.

#### Scenario: After the acceptance

- **WHEN** a change's flights have been judged
- **THEN** the folder of the recorder is empty and git lists no picture and no video

### Requirement: Joints judged near by

Where roads and rail are drawn, joints SHALL be judged from near by in each test area: end to end at
an angle, side street into street, fork, change of width, deck into deck, deck into ramp, walk into
road, walk into deck, rail into its bridge, and a joint on a slope.

#### Scenario: Kind of joint missing in an area

- **WHEN** an area has no joint of one kind
- **THEN** the record says so in place of a verdict

### Requirement: Before and after under a curtain

A change that alters the picture SHALL give the owner one page in HTML that shows, view by view, the
picture before and the picture after in the same place, with a curtain that is drawn across by mouse,
finger and keyboard. The page SHALL open from the disk without a server and without the network, and
SHALL stay out of git.

#### Scenario: Owner compares a joint

- **WHEN** the owner opens the page and draws the curtain over a view
- **THEN** the left of the curtain shows the picture before, the right the picture after, both of the
  same camera and size, with the name of the view

#### Scenario: Only the page stays

- **WHEN** the page is made
- **THEN** the pictures are inside it, and all others made on the way are deleted

### Requirement: Street openings and corners judged against photographs

For corrections to junctions and bends, the reviewer SHALL compare matched before and after views with licensed photographs of the real places. Check street mouths, kerbs, paint and boundaries of real islands where visible. Each retained rule SHALL visibly improve a documented fault without making any reviewed place worse. A missing or obstructed photograph SHALL NOT establish acceptance.

#### Scenario: Island inside a junction

- **WHEN** a cleaner junction covers a planted island visible in the photograph
- **THEN** the correction fails even if stray lines have disappeared

#### Scenario: Separate offline report for junctions and bends

- **WHEN** the owner reviews this change from disk without a network or server
- **THEN** its own self-contained HTML page shows each named pair from the same camera at the same size, with a curtain controlled by mouse, touch or arrow keys, before on the left and after on the right
- **AND** each target pair has the real photograph, source, author, licence, address, visible facts, both verdicts and remaining differences beneath it

#### Scenario: Unfair comparison of junctions and bends

- **WHEN** a different viewpoint, lighting or layer setting hides a defect in the after image
- **THEN** the reviewer rejects the pair and repeats the capture under matching conditions

### Requirement: Bridge connections and clearance judged against photographs

For corrections to bridges and approaches, the reviewer SHALL compare matched before and after views with licensed photographs of the real places. Check connected deck edges, genuine gaps, lower passages and the approach profile where visible. Each retained rule SHALL visibly improve a documented fault without making any reviewed place worse. A missing or obstructed photograph SHALL NOT establish acceptance.

#### Scenario: Two spans beside a ramp

- **WHEN** a photograph shows an open gap between spans and a connected ramp
- **THEN** the record assesses the real gap and the continuous connection separately

#### Scenario: Separate offline report for bridges and approaches

- **WHEN** the owner reviews this change from disk without a network or server
- **THEN** its own self-contained HTML page shows each named pair from the same camera at the same size, with a curtain controlled by mouse, touch or arrow keys, before on the left and after on the right
- **AND** each target pair has the real photograph, source, author, licence, address, visible facts, both verdicts and remaining differences beneath it

#### Scenario: Unfair comparison of bridges and approaches

- **WHEN** a different viewpoint, lighting or layer setting hides a defect in the after image
- **THEN** the reviewer rejects the pair and repeats the capture under matching conditions

### Requirement: Hillside bases and roof steps judged against photographs

For corrections to buildings on slopes, the reviewer SHALL compare matched before and after views with licensed photographs of the real places. Check ground contact, occupied floors, roof steps and continuity around courtyards where visible. Each retained rule SHALL visibly improve a documented fault without making any reviewed place worse. A missing or obstructed photograph SHALL NOT establish acceptance.

#### Scenario: Downhill face hidden

- **WHEN** a roof is visible but the photograph hides the downhill wall
- **THEN** the roof can be judged but the base remains unverified until a suitable photograph is found

#### Scenario: Separate offline report for buildings on slopes

- **WHEN** the owner reviews this change from disk without a network or server
- **THEN** its own self-contained HTML page shows each named pair from the same camera at the same size, with a curtain controlled by mouse, touch or arrow keys, before on the left and after on the right
- **AND** each target pair has the real photograph, source, author, licence, address, visible facts, both verdicts and remaining differences beneath it

#### Scenario: Unfair comparison of buildings on slopes

- **WHEN** a different viewpoint, lighting or layer setting hides a defect in the after image
- **THEN** the reviewer rejects the pair and repeats the capture under matching conditions

### Requirement: Apparent conflicts in map data judged against photographs

For corrections to suspected data errors, the reviewer SHALL compare matched before and after views with licensed photographs of the real places. Check relative heights, building outlines and open passages at each level where visible. Each retained rule SHALL visibly improve a documented fault without making any reviewed place worse. A missing or obstructed photograph SHALL NOT establish acceptance.

#### Scenario: A passage looks like an overlap

- **WHEN** the photograph shows a passage through a building whose footprint overlaps a street
- **THEN** a result that removes the building or blocks the opening fails regardless of the overlap count

#### Scenario: Separate offline report for suspected data errors

- **WHEN** the owner reviews this change from disk without a network or server
- **THEN** its own self-contained HTML page shows each named pair from the same camera at the same size, with a curtain controlled by mouse, touch or arrow keys, before on the left and after on the right
- **AND** each target pair has the real photograph, source, author, licence, address, visible facts, both verdicts and remaining differences beneath it

#### Scenario: Unfair comparison of suspected data errors

- **WHEN** a different viewpoint, lighting or layer setting hides a defect in the after image
- **THEN** the reviewer rejects the pair and repeats the capture under matching conditions

### Requirement: Planted edges and narrow banks judged against photographs

For corrections to vegetation and shorelines, the reviewer SHALL compare matched before and after views with licensed photographs of the real places. Check trunk positions, planted islands and continuity of real banks and paths where visible. Each retained rule SHALL visibly improve a documented fault without making any reviewed place worse. A missing or obstructed photograph SHALL NOT establish acceptance.

#### Scenario: Bank visible in a still view

- **WHEN** the bank matches the photograph in a still frame but flickers or disappears during a slow pan while still resolvable
- **THEN** the correction fails the motion check and the remaining defect is recorded

#### Scenario: Separate offline report for vegetation and shorelines

- **WHEN** the owner reviews this change from disk without a network or server
- **THEN** its own self-contained HTML page shows each named pair from the same camera at the same size, with a curtain controlled by mouse, touch or arrow keys, before on the left and after on the right
- **AND** each target pair has the real photograph, source, author, licence, address, visible facts, both verdicts and remaining differences beneath it

#### Scenario: Unfair comparison of vegetation and shorelines

- **WHEN** a different viewpoint, lighting or layer setting hides a defect in the after image
- **THEN** the reviewer rejects the pair and repeats the capture under matching conditions

### Requirement: Supports judged against photographs of several cities

For corrections to inferred supports, the reviewer SHALL list what the photograph shows of the whole place before opening the drawing and SHALL judge the drawing against that list from above and from the side. A wrong shape of the place SHALL make the verdict "not like" even where the fault of the change is mended. A reader who does not know the change SHALL confirm the verdict.

#### Scenario: One photograph is no rule

- **WHEN** one street stands on frames because an underpass is its middle and the photographs of other streets in the city show single columns
- **THEN** frames are an exception for such streets alone, and not the rule for the city or for every ramp

### Requirement: Crossings judged as whole places

For corrections to the heights of crossings, the reviewer SHALL list what the photograph shows of the whole place before opening the drawing and SHALL judge the drawing against that list from above and from the side. A wrong shape of the place SHALL make the verdict "not like" even where the fault of the change is mended. A reader who does not know the change SHALL confirm the verdict.

#### Scenario: Motorway through an overpass

- **WHEN** the railings of an overpass are mended but the motorway beneath still cuts through its deck
- **THEN** the place is "not like" its photograph

### Requirement: Widths judged on aerial photographs

For corrections to the width of streets, the reviewer SHALL list what the photograph shows of the whole place before opening the drawing and SHALL judge the drawing against that list from above and from the side. A wrong shape of the place SHALL make the verdict "not like" even where the fault of the change is mended. A reader who does not know the change SHALL confirm the verdict.

#### Scenario: Median shown, carriageway too narrow

- **WHEN** an island shows again but the carriageway beside it is drawn 8 m wide where the aerial image shows 11 m
- **THEN** the record names the remaining error and the width is not called right
