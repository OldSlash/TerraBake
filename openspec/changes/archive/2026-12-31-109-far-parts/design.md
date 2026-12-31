# Design

## Decisions

### 1. By the distance from the central meridian, not by the box of the region

The first idea was to leave out every part whose box does not meet the region read. It changes maps that
bake today: a building of several parts is stored whole in the tile of its middle, and its area counts whole
against the least area, so a part 11 m outside the region matters; an invalid polygon is repaired with all
its parts; and beside the 180th meridian a part a few metres away has a longitude of the other sign.

What fails is the projection, so the rule asks what the projection depends on: the distance from the
central meridian. A part is left out when every point is more than 60° of a great circle or 90° of
longitude off the meridian and all points lie on one side of it. The series fails from about 85° on; 60°
leaves room for a part some 25° wide. The sine of the difference of longitudes is right across the 180th
meridian.

### 2. Not by the check of the range

Leaving out the parts that fail the check would keep every byte of every map that bakes today, the
wrong ones too: 1 067 towns have a far island over them and pass the check.

### 3. The sine at 90°

`project` takes the arc sine of a product that is 1 at 90° of longitude and may round to a little more. It
is held to 1; any other value keeps its bits.

### 4. Lines stay as they are

In the 37 fetched areas no line of several parts is wider than 1°, and the longest line spans 70° of
longitude. A line in one part cannot be left out by parts.
