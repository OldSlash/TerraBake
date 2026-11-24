## ADDED Requirements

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
