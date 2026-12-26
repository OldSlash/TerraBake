# Spec Delta

## ADDED Requirements

### Requirement: Map detail follows the zoom

Below 1 000 km across, measured at the centre of the view, the panel's map SHALL draw roads, railways,
water, parks and woods, borders and place names from detailed tiles, chosen for the width of the view, down
to the narrowest view the map allows. Minor streets and buildings SHALL be drawn once the tiles for the
view hold them. From 1 000 km across on the map SHALL draw the base map alone and ask for no tile.

#### Scenario: From the world to the streets

- **WHEN** the panel is opened without a point and the wheel alone zooms to Tokyo, to 500, 200, 60, 20 and
  5 km across
- **THEN** motorways are drawn at each of these widths, districts are named at 20 km, and minor streets and
  buildings are drawn at 5 km

#### Scenario: Wide view

- **WHEN** the map is moved and zoomed at 1 000 km across or wider
- **THEN** no request leaves this machine

### Requirement: Detail does not depend on a point

What the map draws of the geography SHALL depend on the view and the size of the picture alone, not on how
the view was reached, on a chosen point or on the mode of the panel.

#### Scenario: Click on a detailed map

- **WHEN** the map has settled at 5 km across without a point and is then clicked
- **THEN** the click asks for no tile, and the geography under the area's outline, squares and point is the
  same as before it

#### Scenario: Same view, reached otherwise

- **WHEN** a view is reached by the wheel, by the zoom buttons, by a drag, by "Zoom to selection" or with
  **World grid** switched on
- **THEN** the same tiles are drawn once it has settled

### Requirement: Detail comes while zooming

While the view keeps changing, the geography SHALL be drawn anew for the view of that moment, again and
again, without waiting for a pause: at least every 500 ms as long as a drawing itself takes less, measured
by the count of finished drawings in the page's state during 3 s of steady wheel turning. What has not
arrived yet SHALL be covered by what the map has: the picture before, or the base map. The map SHALL NOT go
blank, and the view SHALL answer the wheel and the drag at once throughout.

#### Scenario: Steady wheel

- **WHEN** the wheel is turned without a pause for 3 s towards Tokyo from 1 000 km across
- **THEN** at least five drawings are finished before the wheel stops

#### Scenario: Slow network

- **WHEN** the tiles of a view take several seconds
- **THEN** the base map stands in their place meanwhile, and each tile that arrives is drawn without waiting
  for the last one

#### Scenario: View left before its tiles arrived

- **WHEN** the view moves on while tiles are on their way
- **THEN** requests for tiles no longer needed are given up, and none of them changes the settled picture

### Requirement: Map without the detail

When the detail cannot be read, the map SHALL keep working on the base map: move, zoom, choose a point and
start a run, as if there were no detail, without a message. It SHALL ask again when the view changes, at
most every 10 s, until the detail is there. A single missing or damaged tile SHALL leave in
its square what the map has, a wider tile or else the base map, and SHALL NOT disturb the others.

#### Scenario: No network

- **WHEN** the panel is used without a network connection and zoomed to 20 km across
- **THEN** the base map is drawn, the line at the bottom reads as it does without any detail, no error or
  message is shown, and a click still sets the point

#### Scenario: Network back

- **WHEN** the connection returns and the view is moved
- **THEN** the detail is drawn without the page being loaded again

### Requirement: Service of the detail in the settings

`detail_tiles` in `viewer/settings.json` SHALL name the service by the link of its TileJSON; as shipped, and
without the key or the file, it is OpenFreeMap's. An empty text SHALL turn the detail off. Any other value
that is no `http` or `https` link SHALL give an error naming the file and the key.

#### Scenario: Detail turned off

- **WHEN** `viewer/settings.json` holds `"detail_tiles": ""` and the map is zoomed to 5 km across
- **THEN** the base map is drawn alone, and no request leaves this machine

#### Scenario: Wrong value

- **WHEN** `detail_tiles` is `5`
- **THEN** the panel shows an error naming `viewer/settings.json` and `detail_tiles`

### Requirement: What the service is told

The page SHALL send the service nothing but the numbers of the squares asked for and what a browser sends
with any request to another site, without cookies.

#### Scenario: Point chosen on a detailed map

- **WHEN** a point is chosen, its area checked and a run started while detailed tiles are drawn
- **THEN** no request to the service holds the point, the area or its name

### Requirement: Credit of the 2D map

The line at the bottom of the panel's map SHALL hold the width across, the source and the hint for the
mouse, and nothing else. The source SHALL be Natural Earth, or while detailed tiles are drawn, in its place,
the credit their service gives in its TileJSON, with its links. Of that credit only text and `http` and
`https` links SHALL reach the page.

#### Scenario: Detail drawn

- **WHEN** detailed tiles of the shipped service are drawn
- **THEN** the line names OpenFreeMap, OpenMapTiles and OpenStreetMap, each with its link, which a browser
  opens in a new tab

#### Scenario: Base map alone

- **WHEN** the view is wider than 1 000 km
- **THEN** the line names Natural Earth alone

## MODIFIED Requirements

### Requirement: Point on the base map

When the base map exists, the panel SHALL draw it in Web Mercator, let it be panned and
zoomed, take the coarse scale when zoomed out, the fine one when zoomed in and detailed tiles over
it when zoomed in further, and set the point where it is clicked. Without a base map the panel SHALL
say so and offer its fetch.

#### Scenario: Click near the palace

- **WHEN** the base map is zoomed to Tokyo and clicked at a place
- **THEN** the point fields hold that place's latitude and longitude, within the size of
  one screen pixel at that zoom

#### Scenario: Click on a street corner

- **WHEN** the map shows streets at 5 km across and a crossing is clicked
- **THEN** the link that opens the point on openstreetmap.org shows the same crossing under its mark

#### Scenario: No base map

- **WHEN** the panel is opened before the base map is fetched
- **THEN** it says that no base map exists and offers a run of `fetch-basemap`
