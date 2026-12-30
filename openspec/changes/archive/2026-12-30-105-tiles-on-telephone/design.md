# Design

## Context

- A set no wider than the window (10 000 m, `DEFAULT_WINDOW_M`) is loaded whole; a larger one by the tiles around the camera's target, chosen anew when that
  has moved a quarter of the window. All layers of the loaded tiles are merged into one, so a set is drawn as one map.
- The bytes of a joined map leave the page once all looks are worked out and are read again for a switch that needs them (`letGo` of `viewer/source.js`,
  `lacks` of `viewer/pool.js`). Those of a set stay.
- `viewer/tools/memory.mjs` builds its address from the name of a joined file and always asks for terrain.
- The merge of lines that enhanced tiles have in pieces costs a set no more than the merge without them; what is left of the difference lies in the
  steps that draw corrected roads, which a joined map has as well.

## Goals / Non-Goals

**Goals:** a lower peak while a set opens, moves on and rests, drawn light; no slower opening; the same pictures in full.

**Non-Goals:** a target in megabytes or seconds. The project sets none: a result is compared with what was before on this machine.

## Decisions

- **Measure first, then choose.** The first task gives the peak of every phase and what holds it. A repair that is not aimed at a measured share is not made.
  If one of the ideas below turns out to save nothing, it is dropped and the numbers say so.
- **Files read again.** Letting go of the bytes is safe only if a tile baked anew meanwhile is noticed, as it is for a joined map: the set is then opened anew,
  never mixed from old and new tiles.
- **Moving on.** Tiles in both windows are not fetched or read twice where their rows are still held. Which parts of the old map can go before the new one is
  whole is found by measuring. The old picture stays until the new one is there: an empty screen is no way to save memory.
- **The window drawn light.** A smaller window is a loss of far view, so it is weighed by pictures from a height as well as by megabytes. The fog is whole at
  1.5 km from the camera for a low view, which leaves much of a window of 10 km unseen there. The value is taken from the measurements, and a set that is
  small enough today to be loaded whole stays so if the saving is within the spread.

## Risks / Trade-offs

- A smaller window is chosen anew more often → the time of a move and the number of moves on one flight are counted together.
- Single runs of the memory tool lie up to 60 MB apart → before and after are run in turn, at least three times each, on an idle machine, and medians compared.
- The Bangkok set of 100 km has no terrain → it shows moving on; the Bangkok set of 10 km shows terrain.
