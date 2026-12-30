# Proposal

## Why

A set of tiles is the only way to look at an area too large for one file, and a telephone is where memory runs out first. Drawn light, a set
is loaded with the same window of 10 km as on a computer, and it keeps the bytes of its files for as long as it is open, which a joined map
lets go of. When the view moves on, the old map stays until the new one is built, so that for a moment both may lie in memory. The tool that
measures memory opens joined maps alone and refuses a set without terrain, so nobody sees any of this.

First readings on this machine, drawn light, the greatest memory of an opening, two or three runs each and so only a direction:

| Map | Terrain | Peak, MB |
|---|---|---|
| Bangkok, 10 km, joined | yes | 524, 559 |
| Bangkok, 10 km, 100 tiles, data enhanced | yes | 600, 614, 633 |
| Bangkok, 100 km, 121 of 10 000 tiles held, data enhanced | none | 510, 522 |
| the same, as baked | none | 495, 518 |

The same area thus takes some 70 MB more from its tiles than from one file. In full, Tokyo opens from enhanced tiles in 2.99 s and from tiles as baked in 2.80 s, 6.6 %
more; the joined map loses 2.7 %. What a move to the next window takes has never been measured.

## What Changes

- The memory tool and the timing of an opening take a set of tiles, with or without terrain, and measure a move to the next window as well.
- A set lets go of the bytes of its tiles once nothing is left to work out, as a joined map does, and reads them again when they are needed.
- Moving on over a large set, drawn light, holds as little of the old and the new map at once as it can, without an empty picture between them.
- Drawn light, a set is loaded with a window that suits a telephone, if the measurements show that a smaller one is worth what it leaves out. `?window=` still wins.
- What a set with enhanced data costs more than the same set without them, in time and in memory, is made smaller where a cause is found.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer` — The memory of a set of tiles: what is let go of, what is held while the view moves on, how much is loaded drawn light, and how it is measured.

## Impact

`viewer/` and its tools and tests, and the topic documents of the viewer. No baked file, no format, no dependency and no setting of the bake changes.

### Out of scope

The bake of tiles, a coarser level of tiles for far away, terrain for the Bangkok set of 100 km, and the GLB export. A map drawn in full keeps its pictures and its window.
