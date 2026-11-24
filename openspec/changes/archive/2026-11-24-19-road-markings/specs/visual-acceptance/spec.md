## ADDED Requirements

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
accepted images, and any difference above the credit strip SHALL fail the view.

#### Scenario: Plain views unchanged

- **WHEN** all views are shot without `--markings` and compared with the newest accepted
  set
- **THEN** no view differs above the credit strip
